/**
 * ChemCurve Publication-Grade Interactive SVG Chart Engine (v2)
 * - Combined Calibration Curve + Residual Plot
 * - 95% Student-t Confidence Band
 * - ±2·s(y/x) Residual Outlier Warning Lines
 * - Multi-sample Unknown Mean Projections
 * - Interactive Click-to-Exclude Points & Crosshair Tooltip Data
 * - Pure SVG & 3x High-DPI PNG Export
 */

import { formatNum, formatEquation } from './math.js';
import { getT, localizeFitError } from './i18n.js';

const FONT_SANS =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
const FONT_MONO =
  '"JetBrains Mono", "Cascadia Code", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace';

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function computeNiceScale(minVal, maxVal, tickCount = 5) {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return { min: 0, max: 1, step: 0.25, ticks: [0, 0.25, 0.5, 0.75, 1] };
  }
  if (minVal === maxVal) {
    const delta = minVal === 0 ? 1 : Math.abs(minVal) * 0.2;
    minVal -= delta;
    maxVal += delta;
  }

  const rawRange = maxVal - minVal;
  const roughStep = rawRange / Math.max(2, tickCount - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;

  let niceNorm;
  if (norm <= 1.2) niceNorm = 1;
  else if (norm <= 2.5) niceNorm = 2;
  else if (norm <= 5.5) niceNorm = 5;
  else niceNorm = 10;

  const step = niceNorm * mag;
  const niceMin = Math.floor(minVal / step) * step;
  const niceMax = Math.ceil(maxVal / step) * step;

  const ticks = [];
  const count = Math.round((niceMax - niceMin) / step);
  for (let i = 0; i <= Math.min(count, 16); i++) {
    const val = niceMin + i * step;
    ticks.push(Math.abs(val) < step * 1e-9 ? 0 : val);
  }

  return { min: niceMin, max: niceMax, step, ticks };
}

function formatTick(val, step) {
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e5 || (abs > 0 && abs < 1e-3)) {
    return val.toExponential(1);
  }
  const decimals = step < 1 ? Math.min(4, Math.ceil(-Math.log10(step))) : 0;
  return Number(val.toFixed(decimals)).toString();
}

function getWeightingLabel(weighting, forceOrigin, t) {
  const wText =
    weighting === '1/x'
      ? 'WLS (1/x)'
      : weighting === '1/x2'
      ? 'WLS (1/x²)'
      : 'OLS';
  return forceOrigin ? `${wText} · ${t.kpiOriginTag}` : wText;
}

/**
 * Render the combined Calibration Curve + Residuals Plot as an SVG string.
 *
 * @param {object} fit - Result from fitCalibrationCurve
 * @param {object} meta - { lang, method, xLabel, xUnit, yLabel, yUnit, showUnknown, showCI95, unknownSummaries }
 * @returns {string} Standalone SVG markup
 */
export function renderScientificChartSVG(fit, meta = {}) {
  const lang = meta.lang === 'en' ? 'en' : 'zh';
  const t = getT(lang);
  const width = 820;
  const height = 476;

  if (!fit || !fit.ok) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(t.panelChart)}">
      <rect width="${width}" height="${height}" fill="#FFFFFF"/>
      <rect x="24" y="24" width="${width - 48}" height="${height - 48}" fill="#F8FAFC" stroke="#D9E2EC" stroke-dasharray="4 4" rx="4"/>
      <text x="${width / 2}" y="${height / 2 - 10}" text-anchor="middle" font-family='${FONT_SANS}' font-size="15" font-weight="600" fill="#13294B">${escapeXml(t.chartNoFitTitle)}</text>
      <text x="${width / 2}" y="${height / 2 + 16}" text-anchor="middle" font-family='${FONT_SANS}' font-size="13" fill="#627D98">${escapeXml(localizeFitError(fit?.error, lang) || t.chartNoFitSub)}</text>
    </svg>`;
  }

  const showCI95 = meta.showCI95 !== false && fit.df > 0 && fit.sWeighted !== null;
  const padLeft = 96;
  const padRight = 32;
  const topTitleY = 24;

  // Main Calibration Plot bounds
  const mainTop = 38;
  const mainHeight = 244;
  const mainBottom = mainTop + mainHeight;
  const plotWidth = width - padLeft - padRight;

  // Residuals Plot bounds
  const resTop = mainBottom + 34;
  const resHeight = 102;
  const resBottom = resTop + resHeight;

  const allPts = fit.residuals;
  const activePts = allPts.filter((p) => p.enabled);
  const excludedPts = allPts.filter((p) => !p.enabled);

  const allXs = allPts.map((p) => p.x);
  const xDataMin = Math.min(...allXs);
  const xDataMax = Math.max(...allXs);
  const xSpan = xDataMax - xDataMin || 1;
  const xScale = computeNiceScale(
    xDataMin >= 0 ? Math.max(0, xDataMin - xSpan * 0.04) : xDataMin - xSpan * 0.06,
    xDataMax + xSpan * 0.06,
    6
  );

  const curveSamples = 120;
  const curvePts = [];
  for (let i = 0; i <= curveSamples; i++) {
    const x = xScale.min + ((xScale.max - xScale.min) * i) / curveSamples;
    const ci = showCI95 ? fit.predictCI95(x) : { yHat: fit.predict(x), lower: null, upper: null };
    curvePts.push({ x, y: ci.yHat, lower: ci.lower, upper: ci.upper });
  }

  const observedYs = allPts.map((p) => p.y);
  const allYs = [...observedYs, ...curvePts.map((p) => p.y)];
  const obsYMin = Math.min(...observedYs);
  const yDataMin = Math.min(...allYs);
  const yDataMax = Math.max(...allYs);
  const ySpan = yDataMax - yDataMin || 1;
  const clampYZero = obsYMin >= 0 && yDataMin >= -ySpan * 0.03;
  const yScale = computeNiceScale(
    clampYZero ? 0 : yDataMin - ySpan * 0.06,
    yDataMax + ySpan * 0.1,
    6
  );

  // Symmetric Residual Scale covering both active residuals and ±2*syx warning lines
  const activeAbsRes = activePts.map((p) => Math.abs(p.residual));
  const twoSigma = fit.syx !== null ? 2 * fit.syx : 0;
  const maxActiveRes = Math.max(...activeAbsRes, twoSigma * 1.05, 1e-6);
  const rScale = computeNiceScale(-maxActiveRes * 1.22, maxActiveRes * 1.22, 4);

  const mapX = (x) =>
    padLeft + ((x - xScale.min) / (xScale.max - xScale.min || 1)) * plotWidth;
  const mapY = (y) =>
    mainBottom - ((y - yScale.min) / (yScale.max - yScale.min || 1)) * mainHeight;
  const mapR = (r) =>
    resBottom - ((r - rScale.min) / (rScale.max - rScale.min || 1)) * resHeight;

  const xAxisTitle = meta.xUnit
    ? `${meta.xLabel || t.thConcFallback} (${meta.xUnit})`
    : meta.xLabel || `${t.thConcFallback} (X)`;
  const yAxisTitle = meta.yUnit
    ? `${meta.yLabel || t.thSigFallback} (${meta.yUnit})`
    : meta.yLabel || `${t.thSigFallback} (Y)`;
  const resAxisTitle = meta.yUnit ? `${t.resAxisName} (${meta.yUnit})` : `${t.resAxisName} (Y − Ŷ)`;

  const parts = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="ChemCurve 标准曲线与残差分析图">`
  );
  parts.push(`<rect width="${width}" height="${height}" fill="#FFFFFF"/>`);

  parts.push(`<defs>
    <clipPath id="clip-main">
      <rect x="${padLeft}" y="${mainTop}" width="${plotWidth}" height="${mainHeight}"/>
    </clipPath>
    <clipPath id="clip-res">
      <rect x="${padLeft}" y="${resTop}" width="${plotWidth}" height="${resHeight}"/>
    </clipPath>
  </defs>`);

  // Header Title
  const titleText = meta.method
    ? `${meta.method}`
    : `${t.panelChart} (${fit.model === 'linear' ? t.modelLinear : t.modelQuadratic})`;
  const wBadge = getWeightingLabel(fit.weighting, fit.forceOrigin, t);
  parts.push(
    `<text x="${padLeft}" y="${topTitleY}" font-family='${FONT_SANS}' font-size="13.5" font-weight="600" fill="#102A43">${escapeXml(titleText)}</text>`
  );
  parts.push(
    `<text x="${width - padRight}" y="${topTitleY}" text-anchor="end" font-family='${FONT_MONO}' font-size="10.8" fill="#627D98">${escapeXml(wBadge)} · n=${fit.nActive}${fit.nExcluded > 0 ? ` (${t.chartExcludedTag(fit.nExcluded)})` : ''}</text>`
  );

  // ==================== MAIN CALIBRATION PLOT ====================
  parts.push(
    `<rect x="${padLeft}" y="${mainTop}" width="${plotWidth}" height="${mainHeight}" fill="#FFFFFF" stroke="#BCCCDC" stroke-width="1"/>`
  );

  // Shared Vertical Gridlines & X Ticks
  for (const tx of xScale.ticks) {
    const px = mapX(tx);
    if (px < padLeft - 0.5 || px > padLeft + plotWidth + 0.5) continue;
    parts.push(
      `<line x1="${px.toFixed(2)}" y1="${mainTop}" x2="${px.toFixed(2)}" y2="${mainBottom}" stroke="#EBF0F5" stroke-width="1"/>`
    );
    parts.push(
      `<line x1="${px.toFixed(2)}" y1="${mainBottom}" x2="${px.toFixed(2)}" y2="${mainBottom + 4.5}" stroke="#334E68" stroke-width="1"/>`
    );
    parts.push(
      `<line x1="${px.toFixed(2)}" y1="${resTop}" x2="${px.toFixed(2)}" y2="${resBottom}" stroke="#EBF0F5" stroke-width="1"/>`
    );
    parts.push(
      `<line x1="${px.toFixed(2)}" y1="${resBottom}" x2="${px.toFixed(2)}" y2="${resBottom + 4.5}" stroke="#334E68" stroke-width="1"/>`
    );
    parts.push(
      `<text x="${px.toFixed(2)}" y="${resBottom + 18}" text-anchor="middle" font-family='${FONT_MONO}' font-size="10.8" fill="#334E68">${escapeXml(formatTick(tx, xScale.step))}</text>`
    );
  }

  // Horizontal Gridlines & Y Ticks (Main)
  for (const ty of yScale.ticks) {
    const py = mapY(ty);
    if (py < mainTop - 0.5 || py > mainBottom + 0.5) continue;
    parts.push(
      `<line x1="${padLeft}" y1="${py.toFixed(2)}" x2="${padLeft + plotWidth}" y2="${py.toFixed(2)}" stroke="#EBF0F5" stroke-width="1"/>`
    );
    parts.push(
      `<line x1="${padLeft - 4.5}" y1="${py.toFixed(2)}" x2="${padLeft}" y2="${py.toFixed(2)}" stroke="#334E68" stroke-width="1"/>`
    );
    parts.push(
      `<text x="${padLeft - 9}" y="${(py + 3.5).toFixed(2)}" text-anchor="end" font-family='${FONT_MONO}' font-size="10.8" fill="#334E68">${escapeXml(formatTick(ty, yScale.step))}</text>`
    );
  }

  parts.push(`<g clip-path="url(#clip-main)">`);

  // 95% Confidence Band Ribbon
  if (showCI95 && curvePts.every((p) => Number.isFinite(p.upper) && Number.isFinite(p.lower))) {
    const upperPath = curvePts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${mapX(p.x).toFixed(2)},${mapY(p.upper).toFixed(2)}`)
      .join(' ');
    const lowerReverse = [...curvePts]
      .reverse()
      .map((p) => `L${mapX(p.x).toFixed(2)},${mapY(p.lower).toFixed(2)}`)
      .join(' ');
    const lowerPath = curvePts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${mapX(p.x).toFixed(2)},${mapY(p.lower).toFixed(2)}`)
      .join(' ');

    parts.push(
      `<path d="${upperPath} ${lowerReverse} Z" fill="#13294B" fill-opacity="0.09"/>`
    );
    parts.push(
      `<path d="${upperPath}" fill="none" stroke="#13294B" stroke-opacity="0.28" stroke-width="1" stroke-dasharray="3 3"/>`
    );
    parts.push(
      `<path d="${lowerPath}" fill="none" stroke="#13294B" stroke-opacity="0.28" stroke-width="1" stroke-dasharray="3 3"/>`
    );
  }

  // Fitted Curve Line
  const pathD = curvePts
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${mapX(pt.x).toFixed(2)},${mapY(pt.y).toFixed(2)}`)
    .join(' ');
  parts.push(
    `<path d="${pathD}" fill="none" stroke="#13294B" stroke-width="2.1" stroke-linejoin="round"/>`
  );

  // Unknown Sample Mean Projections (supports multiple samples)
  const validUnknowns =
    meta.showUnknown && Array.isArray(meta.unknownSummaries)
      ? meta.unknownSummaries.filter(
          (u) => u && u.result?.measured?.count > 0 && Number.isFinite(u.result.measured.mean)
        )
      : [];

  for (const u of validUnknowns) {
    const ux = u.result.measured.mean;
    const uy = fit.predict(ux);
    const px = mapX(ux);
    const py = mapY(uy);
    if (px >= padLeft && px <= padLeft + plotWidth && py >= mainTop && py <= mainBottom) {
      parts.push(
        `<line x1="${px.toFixed(2)}" y1="${py.toFixed(2)}" x2="${px.toFixed(2)}" y2="${mainBottom}" stroke="#0F766E" stroke-width="1" stroke-dasharray="3 3" opacity="0.65"/>`
      );
      parts.push(
        `<line x1="${padLeft}" y1="${py.toFixed(2)}" x2="${px.toFixed(2)}" y2="${py.toFixed(2)}" stroke="#0F766E" stroke-width="1" stroke-dasharray="3 3" opacity="0.65"/>`
      );
      parts.push(
        `<polygon class="chart-unknown-marker" data-sample-name="${escapeXml(u.name)}" data-x="${ux}" data-y="${uy}" points="${px.toFixed(2)},${(py - 5.8).toFixed(2)} ${(px + 5.8).toFixed(2)},${py.toFixed(2)} ${px.toFixed(2)},${(py + 5.8).toFixed(2)} ${(px - 5.8).toFixed(2)},${py.toFixed(2)}" fill="#0F766E" stroke="#FFFFFF" stroke-width="1.4"/>`
      );
    }
  }

  // Active Calibration Points (interactive!)
  for (const pt of activePts) {
    const cx = mapX(pt.x).toFixed(2);
    const cy = mapY(pt.y).toFixed(2);
    const ring = pt.isSuspectOutlier
      ? `<circle cx="${cx}" cy="${cy}" r="8" fill="none" stroke="#D97706" stroke-width="1.5" stroke-dasharray="2 2"/>`
      : '';
    parts.push(
      `<g class="chart-point" data-point-id="${pt.id}" style="cursor:pointer">` +
        ring +
        `<circle cx="${cx}" cy="${cy}" r="9" fill="transparent"/>` +
        `<circle class="pt-dot" cx="${cx}" cy="${cy}" r="4.6" fill="${pt.isSuspectOutlier ? '#B45309' : '#13294B'}" stroke="#FFFFFF" stroke-width="1.5"/>` +
        `</g>`
    );
  }

  // Excluded Outlier Points (hollow crimson circle + cross, interactive!)
  for (const pt of excludedPts) {
    const cx = mapX(pt.x);
    const cy = mapY(pt.y);
    parts.push(
      `<g class="chart-point" data-point-id="${pt.id}" style="cursor:pointer">` +
        `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="9" fill="transparent"/>` +
        `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="5" fill="#FFFFFF" stroke="#B91C1C" stroke-width="1.6"/>` +
        `<line x1="${(cx - 3.1).toFixed(2)}" y1="${(cy - 3.1).toFixed(2)}" x2="${(cx + 3.1).toFixed(2)}" y2="${(cy + 3.1).toFixed(2)}" stroke="#B91C1C" stroke-width="1.4"/>` +
        `<line x1="${(cx + 3.1).toFixed(2)}" y1="${(cy - 3.1).toFixed(2)}" x2="${(cx - 3.1).toFixed(2)}" y2="${(cy + 3.1).toFixed(2)}" stroke="#B91C1C" stroke-width="1.4"/>` +
        `</g>`
    );
  }

  parts.push(`</g>`);

  // Main Plot Axes Spines
  parts.push(
    `<line x1="${padLeft}" y1="${mainTop}" x2="${padLeft}" y2="${mainBottom}" stroke="#334E68" stroke-width="1.25"/>`
  );
  parts.push(
    `<line x1="${padLeft}" y1="${mainBottom}" x2="${padLeft + plotWidth}" y2="${mainBottom}" stroke="#334E68" stroke-width="1.25"/>`
  );

  // Main Y-Axis Title
  parts.push(
    `<text x="18" y="${mainTop + mainHeight / 2}" text-anchor="middle" transform="rotate(-90 18 ${mainTop + mainHeight / 2})" font-family='${FONT_SANS}' font-size="12" font-weight="600" fill="#102A43">${escapeXml(yAxisTitle)}</text>`
  );

  // Publication Equation & Statistics Box
  const isNegativeSlope = fit.model === 'linear' && fit.coefficients.slope < 0;
  const boxW = fit.model === 'quadratic' ? 296 : 246;
  const boxH = 54;
  const boxX = isNegativeSlope ? padLeft + plotWidth - boxW - 14 : padLeft + 14;
  const boxY = mainTop + 12;

  const eqText = formatEquation(fit);
  const rLabel = fit.model === 'linear' ? 'r' : 'R';
  const statLine = `R² = ${formatNum(fit.r2, 5)}   ${rLabel} = ${formatNum(fit.r, 5)}`;

  parts.push(
    `<g>` +
      `<rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="3" fill="#FFFFFF" fill-opacity="0.94" stroke="#BCCCDC" stroke-width="1"/>` +
      `<rect x="${boxX}" y="${boxY}" width="3.5" height="${boxH}" rx="1.5" fill="#13294B"/>` +
      `<text x="${boxX + 12}" y="${boxY + 21}" font-family='${FONT_MONO}' font-size="11.5" font-weight="600" fill="#13294B">${escapeXml(eqText)}</text>` +
      `<text x="${boxX + 12}" y="${boxY + 40}" font-family='${FONT_MONO}' font-size="10.8" fill="#334E68">${escapeXml(statLine)}</text>` +
      `</g>`
  );

  // Compact Legend
  const legendItems = [
    { type: 'active', label: t.legendStd },
    { type: 'fit', label: fit.model === 'linear' ? t.legendLinear : t.legendQuad },
  ];
  if (showCI95) legendItems.push({ type: 'ci', label: t.legendCI });
  if (excludedPts.length > 0) legendItems.push({ type: 'excluded', label: t.legendExcluded });
  if (validUnknowns.length > 0) legendItems.push({ type: 'unknown', label: t.legendUnknown });

  let lx = padLeft + plotWidth - 10;
  const ly = mainBottom - 14;
  for (let i = legendItems.length - 1; i >= 0; i--) {
    const item = legendItems[i];
    // Approximate width for CJK vs ASCII characters
    const textW =
      Array.from(item.label).reduce(
        (acc, ch) => acc + (ch.charCodeAt(0) > 255 ? 10.8 : 6.4),
        0
      ) + 10;
    lx -= textW;
    parts.push(
      `<text x="${lx + 15}" y="${ly + 3.5}" font-family='${FONT_SANS}' font-size="10.8" fill="#334E68">${escapeXml(item.label)}</text>`
    );
    if (item.type === 'active') {
      parts.push(`<circle cx="${lx + 6}" cy="${ly}" r="3.6" fill="#13294B"/>`);
    } else if (item.type === 'fit') {
      parts.push(`<line x1="${lx - 1}" y1="${ly}" x2="${lx + 12}" y2="${ly}" stroke="#13294B" stroke-width="2"/>`);
    } else if (item.type === 'ci') {
      parts.push(`<rect x="${lx}" y="${ly - 4}" width="12" height="8" fill="#13294B" fill-opacity="0.16" stroke="#13294B" stroke-opacity="0.35" stroke-width="0.8"/>`);
    } else if (item.type === 'excluded') {
      parts.push(`<circle cx="${lx + 6}" cy="${ly}" r="3.8" fill="#FFFFFF" stroke="#B91C1C" stroke-width="1.4"/>`);
    } else if (item.type === 'unknown') {
      parts.push(`<polygon points="${lx + 6},${ly - 4.4} ${lx + 10.4},${ly} ${lx + 6},${ly + 4.4} ${lx + 1.6},${ly}" fill="#0F766E"/>`);
    }
    lx -= 12;
  }

  // ==================== RESIDUALS PLOT ====================
  parts.push(
    `<text x="${padLeft}" y="${resTop - 9}" font-family='${FONT_SANS}' font-size="11.5" font-weight="600" fill="#334E68">${escapeXml(t.resPlotTitle)}</text>`
  );
  if (fit.syx !== null) {
    parts.push(
      `<text x="${width - padRight}" y="${resTop - 9}" text-anchor="end" font-family='${FONT_MONO}' font-size="10.2" fill="#627D98">${escapeXml(t.resWarningBand(formatNum(twoSigma, 4)))}</text>`
    );
  }
  parts.push(
    `<rect x="${padLeft}" y="${resTop}" width="${plotWidth}" height="${resHeight}" fill="#FFFFFF" stroke="#BCCCDC" stroke-width="1"/>`
  );

  // Safe ±2*syx shaded zone & dashed warning lines
  if (fit.syx !== null && twoSigma > 0) {
    const yPlus2 = Math.max(resTop, Math.min(resBottom, mapR(twoSigma)));
    const yMinus2 = Math.max(resTop, Math.min(resBottom, mapR(-twoSigma)));
    parts.push(
      `<rect x="${padLeft}" y="${yPlus2.toFixed(2)}" width="${plotWidth}" height="${Math.max(0, yMinus2 - yPlus2).toFixed(2)}" fill="#F8FAFC"/>`
    );
    parts.push(
      `<line x1="${padLeft}" y1="${yPlus2.toFixed(2)}" x2="${padLeft + plotWidth}" y2="${yPlus2.toFixed(2)}" stroke="#D97706" stroke-width="1" stroke-dasharray="4 3" opacity="0.7"/>`
    );
    parts.push(
      `<line x1="${padLeft}" y1="${yMinus2.toFixed(2)}" x2="${padLeft + plotWidth}" y2="${yMinus2.toFixed(2)}" stroke="#D97706" stroke-width="1" stroke-dasharray="4 3" opacity="0.7"/>`
    );
    parts.push(
      `<text x="${padLeft + plotWidth - 5}" y="${(yPlus2 - 3).toFixed(2)}" text-anchor="end" font-family='${FONT_MONO}' font-size="9.5" fill="#B45309">+2s</text>`
    );
    parts.push(
      `<text x="${padLeft + plotWidth - 5}" y="${(yMinus2 + 10).toFixed(2)}" text-anchor="end" font-family='${FONT_MONO}' font-size="9.5" fill="#B45309">−2s</text>`
    );
  }

  // Residual Horizontal Gridlines & Ticks
  for (const tr of rScale.ticks) {
    const py = mapR(tr);
    if (py < resTop - 0.5 || py > resBottom + 0.5) continue;
    const isZero = Math.abs(tr) < 1e-12;
    parts.push(
      `<line x1="${padLeft}" y1="${py.toFixed(2)}" x2="${padLeft + plotWidth}" y2="${py.toFixed(2)}" stroke="${isZero ? '#486581' : '#EBF0F5'}" stroke-width="${isZero ? 1.2 : 1}" ${isZero ? 'stroke-dasharray="4 3"' : ''}/>`
    );
    parts.push(
      `<line x1="${padLeft - 4.5}" y1="${py.toFixed(2)}" x2="${padLeft}" y2="${py.toFixed(2)}" stroke="#334E68" stroke-width="1"/>`
    );
    parts.push(
      `<text x="${padLeft - 9}" y="${(py + 3.5).toFixed(2)}" text-anchor="end" font-family='${FONT_MONO}' font-size="10.2" fill="#334E68">${escapeXml(formatTick(tr, rScale.step))}</text>`
    );
  }

  const zeroY = mapR(0);
  parts.push(`<g clip-path="url(#clip-res)">`);
  for (const pt of activePts) {
    const px = mapX(pt.x);
    const py = mapR(pt.residual);
    const color = pt.isSuspectOutlier ? '#B45309' : '#13294B';
    parts.push(
      `<g class="chart-point" data-point-id="${pt.id}" style="cursor:pointer">` +
        `<line x1="${px.toFixed(2)}" y1="${zeroY.toFixed(2)}" x2="${px.toFixed(2)}" y2="${py.toFixed(2)}" stroke="${color}" stroke-width="1.4" opacity="0.65"/>` +
        `<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="8" fill="transparent"/>` +
        `<circle class="pt-dot" cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="3.8" fill="${color}" stroke="#FFFFFF" stroke-width="1"/>` +
        `</g>`
    );
  }
  for (const pt of excludedPts) {
    const px = mapX(pt.x);
    const py = Math.max(resTop + 6, Math.min(resBottom - 6, mapR(pt.residual)));
    parts.push(
      `<g class="chart-point" data-point-id="${pt.id}" style="cursor:pointer">` +
        `<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="8" fill="transparent"/>` +
        `<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="4" fill="#FFFFFF" stroke="#B91C1C" stroke-width="1.4"/>` +
        `</g>`
    );
  }
  parts.push(`</g>`);

  // Residual Axes Spines
  parts.push(
    `<line x1="${padLeft}" y1="${resTop}" x2="${padLeft}" y2="${resBottom}" stroke="#334E68" stroke-width="1.25"/>`
  );
  parts.push(
    `<line x1="${padLeft}" y1="${resBottom}" x2="${padLeft + plotWidth}" y2="${resBottom}" stroke="#334E68" stroke-width="1.25"/>`
  );

  // Residual Y-Axis Title & Shared X-Axis Title
  parts.push(
    `<text x="18" y="${resTop + resHeight / 2}" text-anchor="middle" transform="rotate(-90 18 ${resTop + resHeight / 2})" font-family='${FONT_SANS}' font-size="11.2" font-weight="600" fill="#334E68">${escapeXml(resAxisTitle)}</text>`
  );
  parts.push(
    `<text x="${padLeft + plotWidth / 2}" y="${height - 12}" text-anchor="middle" font-family='${FONT_SANS}' font-size="12.2" font-weight="600" fill="#102A43">${escapeXml(xAxisTitle)}</text>`
  );

  parts.push(`</svg>`);
  return parts.join('\n');
}

export function downloadSVG(svgString, filename = 'chemcurve-chart.svg') {
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadPNG(svgString, filename = 'chemcurve-chart.png', scale = 3) {
  return new Promise((resolve, reject) => {
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || 820;
        const h = img.naturalHeight || 476;
        const canvas = document.createElement('canvas');
        canvas.width = w * scale;
        canvas.height = h * scale;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, w, h);

        canvas.toBlob((blob) => {
          URL.revokeObjectURL(url);
          if (!blob) {
            reject(new Error('PNG 导出失败'));
            return;
          }
          const pngUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
          resolve();
        }, 'image/png');
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}
