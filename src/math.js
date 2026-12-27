/**
 * ChemCurve Core Analytical Chemistry & Regression Math Engine (v2)
 *
 * Implements:
 * - Ordinary Least Squares (OLS) & Weighted Least Squares (WLS: 1/x, 1/x²)
 * - Linear (y = ax + b) & Quadratic (y = ax² + bx + c) regression
 * - Optional Force-Through-Zero (y = ax or y = ax² + bx)
 * - Exact Student-t 95% Confidence Band for mean fitted response
 * - Goodness-of-fit statistics (R², Pearson r / Multiple R, s_{y/x}, SE_a, SE_b)
 * - ICH Q2(R1) regression-based LOD & LOQ reference estimates (3.3*s_{y/x}/S, 10*s_{y/x}/S)
 * - Residual diagnostics with ±2·s_{y/x} suspect outlier flagging
 * - Multi-sample unknown back-calculation with dilution factor, SD (n-1), and RSD%
 */

const EPSILON = 1e-12;

/**
 * Exact two-tailed 95% Student-t critical values t_{0.975, df} for df = 1..30.
 */
const T_CRIT_95 = [
  0, // unused index 0
  12.7062, 4.3027, 3.1824, 2.7764, 2.5706,
  2.4469, 2.3646, 2.3060, 2.2622, 2.2281,
  2.2010, 2.1788, 2.1604, 2.1448, 2.1314,
  2.1199, 2.1098, 2.1009, 2.0930, 2.0860,
  2.0796, 2.0739, 2.0687, 2.0639, 2.0595,
  2.0555, 2.0518, 2.0484, 2.0452, 2.0423,
];

export function getTCritical95(df) {
  if (!Number.isFinite(df) || df < 1) return null;
  if (df <= 30) return T_CRIT_95[Math.round(df)];
  // Accurate approximation for df > 30
  return 1.95996 + 2.372 / df + 2.82 / (df * df);
}

/**
 * Solve a k x k linear system A * x = b and optionally compute A^{-1}
 * using Gauss-Jordan elimination with partial pivoting.
 */
function solveAndInvert(A, b) {
  const k = A.length;
  const M = A.map((row, i) => [
    ...row,
    b[i],
    ...Array.from({ length: k }, (_, j) => (i === j ? 1 : 0)),
  ]);

  for (let col = 0; col < k; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < k; row++) {
      const absVal = Math.abs(M[row][col]);
      if (absVal > maxVal) {
        maxVal = absVal;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-15) return null;

    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j < 2 * k + 1; j++) {
      M[col][j] /= pivot;
    }

    for (let row = 0; row < k; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j < 2 * k + 1; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  const x = M.map((row) => row[k]);
  const inv = M.map((row) => row.slice(k + 1));
  return { x, inv };
}

/**
 * Fit a calibration curve using linear or quadratic OLS/WLS regression.
 *
 * @param {Array<{id: string|number, x: number, y: number, enabled?: boolean}>} points
 * @param {'linear' | 'quadratic'} model
 * @param {{ weighting?: 'none' | '1/x' | '1/x2', forceOrigin?: boolean }} options
 * @returns {object} Comprehensive fit result or error object
 */
export function fitCalibrationCurve(points, model = 'linear', options = {}) {
  const weighting = options.weighting || 'none';
  const forceOrigin = Boolean(options.forceOrigin);

  if (!Array.isArray(points)) {
    return { ok: false, model, weighting, forceOrigin, error: '无效的数据格式' };
  }

  const normalized = points.map((pt, index) => ({
    id: pt.id ?? index + 1,
    index,
    x: Number(pt.x),
    y: Number(pt.y),
    enabled: pt.enabled !== false,
  }));

  const validAll = normalized.filter(
    (p) => Number.isFinite(p.x) && Number.isFinite(p.y)
  );
  const active = validAll.filter((p) => p.enabled);

  const paramCount =
    model === 'quadratic'
      ? forceOrigin
        ? 2
        : 3
      : forceOrigin
      ? 1
      : 2;

  const minRequired = Math.max(2, paramCount);
  if (active.length < minRequired) {
    return {
      ok: false,
      model,
      weighting,
      forceOrigin,
      nActive: active.length,
      nTotal: validAll.length,
      error:
        model === 'quadratic'
          ? `二次多项式拟合至少需要 ${minRequired} 个有效数据点`
          : '一次线性拟合至少需要 2 个有效数据点',
    };
  }

  const n = active.length;
  const xs = active.map((p) => p.x);
  const ys = active.map((p) => p.y);

  // Compute weights
  const ws = [];
  for (let i = 0; i < n; i++) {
    if (weighting === 'none') {
      ws.push(1);
    } else {
      if (xs[i] <= 0) {
        return {
          ok: false,
          model,
          weighting,
          forceOrigin,
          nActive: n,
          nTotal: validAll.length,
          error: `${weighting} 加权回归要求所有有效浓度 > 0（请取消勾选 x ≤ 0 的空白点，或切换为无加权 OLS）`,
        };
      }
      ws.push(weighting === '1/x' ? 1 / xs[i] : 1 / (xs[i] * xs[i]));
    }
  }

  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const yMin = Math.min(...ys);
  const yMax = Math.max(...ys);

  const uniqueXs = new Set(xs);
  if (model === 'linear' && !forceOrigin && uniqueXs.size < 2) {
    return { ok: false, model, weighting, forceOrigin, error: '有效浓度点必须包含至少 2 个不同的浓度值' };
  }
  if (model === 'quadratic' && uniqueXs.size < (forceOrigin ? 2 : 3)) {
    return { ok: false, model, weighting, forceOrigin, error: '二次多项式拟合需要更多不同的浓度点' };
  }

  const sumW = ws.reduce((acc, w) => acc + w, 0);
  const xMeanW = xs.reduce((acc, x, i) => acc + ws[i] * x, 0) / sumW;
  const yMeanW = ys.reduce((acc, y, i) => acc + ws[i] * y, 0) / sumW;

  let sxxW = 0;
  let syyW = 0;
  let sxyW = 0;
  let sumWxx = 0;
  let sumWxy = 0;

  for (let i = 0; i < n; i++) {
    const w = ws[i];
    const dx = xs[i] - xMeanW;
    const dy = ys[i] - yMeanW;
    sxxW += w * dx * dx;
    syyW += w * dy * dy;
    sxyW += w * dx * dy;
    sumWxx += w * xs[i] * xs[i];
    sumWxy += w * xs[i] * ys[i];
  }

  let coefficients;
  let predict;
  let predictSE = () => null;
  let seSlope = null;
  let seIntercept = null;
  let r = null;

  if (model === 'linear') {
    if (forceOrigin) {
      if (sumWxx <= EPSILON) {
        return { ok: false, model, weighting, forceOrigin, error: '浓度平方和为零，无法过原点拟合' };
      }
      const slope = sumWxy / sumWxx;
      coefficients = { a: slope, b: 0, slope, intercept: 0 };
      predict = (x) => slope * x;
      predictSE = (x, sW) => (sW !== null ? sW * (Math.abs(x) / Math.sqrt(sumWxx)) : null);
    } else {
      if (sxxW <= EPSILON) {
        return { ok: false, model, weighting, forceOrigin, error: '浓度数据方差为零，无法拟合' };
      }
      const slope = sxyW / sxxW;
      const intercept = yMeanW - slope * xMeanW;
      coefficients = { a: slope, b: intercept, slope, intercept };
      predict = (x) => slope * x + intercept;
      predictSE = (x, sW) =>
        sW !== null
          ? sW * Math.sqrt(1 / sumW + ((x - xMeanW) ** 2) / sxxW)
          : null;

      if (syyW > EPSILON) {
        r = sxyW / Math.sqrt(sxxW * syyW);
        r = Math.max(-1, Math.min(1, r));
      } else {
        r = 0;
      }
    }
  } else {
    // Quadratic regression (centered/scaled for numerical stability)
    if (forceOrigin) {
      // y = a x^2 + b x -> scaled t = x / sx
      const sx = Math.sqrt(sumWxx / sumW) || 1;
      let s2 = 0, s3 = 0, s4 = 0, sy1 = 0, sy2 = 0;
      for (let i = 0; i < n; i++) {
        const w = ws[i];
        const t = xs[i] / sx;
        const t2 = t * t;
        s2 += w * t2;
        s3 += w * t2 * t;
        s4 += w * t2 * t2;
        sy1 += w * t * ys[i];
        sy2 += w * t2 * ys[i];
      }
      const solved = solveAndInvert(
        [
          [s2, s3],
          [s3, s4],
        ],
        [sy1, sy2]
      );
      if (!solved) {
        return { ok: false, model, weighting, forceOrigin, error: '矩阵奇异，无法完成二次过原点拟合' };
      }
      const [B, A] = solved.x;
      const a = A / (sx * sx);
      const b = B / sx;
      coefficients = { a, b, c: 0 };
      predict = (x) => a * x * x + b * x;
      const inv = solved.inv;
      predictSE = (x, sW) => {
        if (sW === null) return null;
        const t = x / sx;
        const v = [t, t * t];
        const quad =
          v[0] * (inv[0][0] * v[0] + inv[0][1] * v[1]) +
          v[1] * (inv[1][0] * v[0] + inv[1][1] * v[1]);
        return sW * Math.sqrt(Math.max(0, quad));
      };
    } else {
      const sx = Math.sqrt(sxxW / sumW) || 1;
      let st0 = sumW, st1 = 0, st2 = 0, st3 = 0, st4 = 0;
      let sty0 = 0, sty1 = 0, sty2 = 0;
      for (let i = 0; i < n; i++) {
        const w = ws[i];
        const t = (xs[i] - xMeanW) / sx;
        const t2 = t * t;
        st1 += w * t;
        st2 += w * t2;
        st3 += w * t2 * t;
        st4 += w * t2 * t2;
        sty0 += w * ys[i];
        sty1 += w * t * ys[i];
        sty2 += w * t2 * ys[i];
      }
      const solved = solveAndInvert(
        [
          [st0, st1, st2],
          [st1, st2, st3],
          [st2, st3, st4],
        ],
        [sty0, sty1, sty2]
      );
      if (!solved) {
        return { ok: false, model, weighting, forceOrigin, error: '矩阵奇异，无法完成二次多项式拟合' };
      }
      const [C, B, A] = solved.x;
      const a = A / (sx * sx);
      const b = B / sx - (2 * A * xMeanW) / (sx * sx);
      const c = C - (B * xMeanW) / sx + (A * xMeanW * xMeanW) / (sx * sx);
      coefficients = { a, b, c };
      predict = (x) => a * x * x + b * x + c;
      const inv = solved.inv;
      predictSE = (x, sW) => {
        if (sW === null) return null;
        const t = (x - xMeanW) / sx;
        const v = [1, t, t * t];
        let quad = 0;
        for (let rIdx = 0; rIdx < 3; rIdx++) {
          for (let cIdx = 0; cIdx < 3; cIdx++) {
            quad += v[rIdx] * inv[rIdx][cIdx] * v[cIdx];
          }
        }
        return sW * Math.sqrt(Math.max(0, quad));
      };
    }
  }

  // Compute residuals and weighted / unweighted SS_res
  let ssResUnweighted = 0;
  let ssResWeighted = 0;
  let activeCursor = 0;

  const rawResiduals = validAll.map((pt) => {
    const yPred = predict(pt.x);
    const residual = pt.y - yPred;
    const relResidualPercent =
      Math.abs(yPred) > EPSILON ? (residual / yPred) * 100 : null;
    let weight = 1;
    if (pt.enabled) {
      weight = ws[activeCursor++];
      ssResUnweighted += residual * residual;
      ssResWeighted += weight * residual * residual;
    }
    return {
      id: pt.id,
      index: pt.index,
      x: pt.x,
      y: pt.y,
      enabled: pt.enabled,
      weight,
      yPred,
      residual,
      relResidualPercent,
    };
  });

  const ssTot = syyW;
  let r2;
  if (ssTot > EPSILON) {
    r2 = 1 - ssResWeighted / ssTot;
    if (r2 > 1 && r2 < 1 + 1e-12) r2 = 1;
  } else {
    r2 = ssResWeighted <= EPSILON ? 1 : 0;
  }

  if (r === null) {
    const sign =
      model === 'linear' && coefficients.slope < 0 ? -1 : 1;
    r = r2 >= 0 ? sign * Math.sqrt(r2) : 0;
  }

  const df = n - paramCount;
  const syx = df > 0 ? Math.sqrt(ssResUnweighted / df) : null;
  const sWeighted = df > 0 ? Math.sqrt(ssResWeighted / df) : null;
  const tCrit95 = getTCritical95(df);

  if (model === 'linear' && sWeighted !== null) {
    if (forceOrigin) {
      seSlope = sWeighted / Math.sqrt(sumWxx);
      seIntercept = null;
    } else {
      seSlope = sWeighted / Math.sqrt(sxxW);
      seIntercept = sWeighted * Math.sqrt(1 / sumW + (xMeanW * xMeanW) / sxxW);
    }
  }

  // Flag suspect outliers (|e_i| > 2 * s_{y/x})
  const residuals = rawResiduals.map((row) => {
    const zResidual = syx !== null && syx > EPSILON ? row.residual / syx : null;
    const isSuspectOutlier =
      row.enabled && syx !== null && syx > EPSILON && Math.abs(row.residual) > 2 * syx;
    return {
      ...row,
      zResidual,
      isSuspectOutlier,
    };
  });

  const suspectCount = residuals.filter((row) => row.isSuspectOutlier).length;

  // ICH Q2(R1) regression-based LOD & LOQ reference estimate
  const sensitivity =
    model === 'linear' ? Math.abs(coefficients.slope) : Math.abs(coefficients.b);
  let lod = null;
  let loq = null;
  if (syx !== null && sensitivity > EPSILON) {
    lod = (3.3 * syx) / sensitivity;
    loq = (10 * syx) / sensitivity;
  }

  // 95% confidence band evaluator at any x
  const predictCI95 = (x) => {
    const yHat = predict(x);
    if (tCrit95 === null || sWeighted === null) {
      return { yHat, lower: null, upper: null };
    }
    const se = predictSE(x, sWeighted);
    if (se === null) return { yHat, lower: null, upper: null };
    const halfWidth = tCrit95 * se;
    return { yHat, lower: yHat - halfWidth, upper: yHat + halfWidth };
  };

  return {
    ok: true,
    model,
    weighting,
    forceOrigin,
    nActive: n,
    nTotal: validAll.length,
    nExcluded: validAll.length - n,
    suspectCount,
    df,
    tCrit95,
    coefficients,
    r2,
    r,
    ssRes: ssResUnweighted,
    ssResWeighted,
    ssTot,
    syx,
    sWeighted,
    seSlope,
    seIntercept,
    lod,
    loq,
    xMin,
    xMax,
    yMin,
    yMax,
    xMean: xMeanW,
    yMean: yMeanW,
    residuals,
    predict,
    predictCI95,
  };
}

/**
 * Back-calculate concentration x from an observed instrument signal y.
 */
export function backCalculateSingle(fit, signal) {
  if (!fit || !fit.ok) {
    return { ok: false, x: null, status: 'no_fit', warning: '尚未建立有效标准曲线' };
  }
  const y = Number(signal);
  if (!Number.isFinite(y)) {
    return { ok: false, x: null, status: 'invalid', warning: '无效信号值' };
  }

  let x = null;
  if (fit.model === 'linear') {
    const { slope, intercept } = fit.coefficients;
    if (Math.abs(slope) <= EPSILON) {
      return { ok: false, x: null, status: 'zero_slope', warning: '标准曲线斜率为零' };
    }
    x = (y - intercept) / slope;
  } else {
    const { a, b, c } = fit.coefficients;
    if (Math.abs(a) <= 1e-15) {
      if (Math.abs(b) <= EPSILON) {
        return { ok: false, x: null, status: 'zero_slope', warning: '曲线退化，无法反算' };
      }
      x = (y - c) / b;
    } else {
      const discriminant = b * b - 4 * a * (c - y);
      if (discriminant < 0) {
        return {
          ok: false,
          x: null,
          status: 'no_root',
          warning: '超出二次曲线极值，无实数解',
        };
      }
      const sqrtD = Math.sqrt(discriminant);
      const r1 = (-b + sqrtD) / (2 * a);
      const r2 = (-b - sqrtD) / (2 * a);

      const distToRange = (val) => {
        if (val >= fit.xMin && val <= fit.xMax) return 0;
        return val < fit.xMin ? fit.xMin - val : val - fit.xMax;
      };

      const d1 = distToRange(r1);
      const d2 = distToRange(r2);

      if (d1 === 0 && d2 === 0) {
        const mid = (fit.xMin + fit.xMax) / 2;
        x = Math.abs(r1 - mid) <= Math.abs(r2 - mid) ? r1 : r2;
      } else if (d1 < d2) {
        x = r1;
      } else if (d2 < d1) {
        x = r2;
      } else {
        x = r1 >= 0 ? r1 : r2;
      }
    }
  }

  let status = 'ok';
  let warning = '';
  const tol = Math.max(EPSILON, (fit.xMax - fit.xMin) * 1e-9);
  if (x < fit.xMin - tol) {
    status = 'below_range';
    warning = '低于标准曲线最低浓度（外推）';
  } else if (x > fit.xMax + tol) {
    status = 'above_range';
    warning = '高于标准曲线最高浓度（外推）';
  }

  return { ok: true, x, status, warning };
}

/**
 * Compute mean, sample standard deviation (n-1), and RSD% for an array of finite numbers.
 */
export function computeSampleStats(values) {
  const valid = values.filter((v) => Number.isFinite(v));
  const count = valid.length;
  if (count === 0) {
    return { count: 0, mean: null, sd: null, rsdPercent: null };
  }

  const mean = valid.reduce((acc, v) => acc + v, 0) / count;
  if (count < 2) {
    return { count, mean, sd: null, rsdPercent: null };
  }

  const sumSq = valid.reduce((acc, v) => acc + (v - mean) ** 2, 0);
  const sd = Math.sqrt(sumSq / (count - 1));
  const rsdPercent = Math.abs(mean) > EPSILON ? (sd / Math.abs(mean)) * 100 : null;

  return { count, mean, sd, rsdPercent };
}

/**
 * Back-calculate a set of parallel unknown sample signals with dilution factor.
 */
export function calculateUnknownSample(fit, signals, dilutionFactor = 1) {
  const df = Number(dilutionFactor);
  const validDf = Number.isFinite(df) && df > 0 ? df : 1;

  const items = signals.map((raw, idx) => {
    const trimmed = typeof raw === 'string' ? raw.trim() : raw;
    if (trimmed === '' || trimmed === null || trimmed === undefined) {
      return {
        index: idx + 1,
        signal: null,
        measuredConc: null,
        originalConc: null,
        ok: false,
        status: 'empty',
        warning: '',
      };
    }
    const signal = Number(trimmed);
    const res = backCalculateSingle(fit, signal);
    const measuredConc = res.ok ? res.x : null;
    const originalConc = res.ok ? res.x * validDf : null;
    return {
      index: idx + 1,
      signal: Number.isFinite(signal) ? signal : null,
      measuredConc,
      originalConc,
      ok: res.ok,
      status: res.status,
      warning: res.warning || '',
    };
  });

  const measuredList = items.filter((it) => it.ok).map((it) => it.measuredConc);
  const originalList = items.filter((it) => it.ok).map((it) => it.originalConc);

  const measuredStats = computeSampleStats(measuredList);
  const originalStats = computeSampleStats(originalList);

  const hasExtrapolation = items.some(
    (it) => it.status === 'below_range' || it.status === 'above_range'
  );
  const hasError = items.some(
    (it) => it.status === 'no_root' || it.status === 'invalid'
  );

  return {
    dilutionFactor: validDf,
    items,
    measured: measuredStats,
    original: originalStats,
    hasExtrapolation,
    hasError,
  };
}

/**
 * Format a numeric value cleanly for scientific tables and labels.
 */
export function formatNum(val, digits = 4) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  if (abs === 0) return (0).toFixed(digits);
  if (abs >= 1e6 || (abs > 0 && abs < 1e-4)) {
    return val.toExponential(Math.max(2, digits - 1));
  }
  return val.toFixed(digits);
}

/**
 * Format regression equation as human-readable string.
 */
export function formatEquation(fit) {
  if (!fit || !fit.ok) return '—';
  if (fit.model === 'linear') {
    const { slope, intercept } = fit.coefficients;
    if (fit.forceOrigin) {
      return `y = ${formatNum(slope, 4)}x`;
    }
    const sign = intercept >= 0 ? '+' : '−';
    return `y = ${formatNum(slope, 4)}x ${sign} ${formatNum(Math.abs(intercept), 4)}`;
  }
  const { a, b, c } = fit.coefficients;
  const signB = b >= 0 ? '+' : '−';
  if (fit.forceOrigin) {
    return `y = ${formatNum(a, 5)}x² ${signB} ${formatNum(Math.abs(b), 4)}x`;
  }
  const signC = c >= 0 ? '+' : '−';
  return `y = ${formatNum(a, 5)}x² ${signB} ${formatNum(Math.abs(b), 4)}x ${signC} ${formatNum(Math.abs(c), 4)}`;
}
