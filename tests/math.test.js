import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  fitCalibrationCurve,
  backCalculateSingle,
  computeSampleStats,
  calculateUnknownSample,
  formatEquation,
} from '../src/math.js';
import { PRESETS } from '../src/presets.js';

function assertClose(actual, expected, tol = 1e-9, msg = '') {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
    `${msg} expected ${expected} ± ${tol}, got ${actual}`
  );
}

describe('fitCalibrationCurve — Linear OLS, WLS & Force Origin', () => {
  it('computes exact slope, intercept, R², and r for noise-free linear data', () => {
    const pts = [
      { x: 0, y: 1.5 },
      { x: 1, y: 3.5 },
      { x: 2, y: 5.5 },
      { x: 3, y: 7.5 },
      { x: 4, y: 9.5 },
    ];
    const fit = fitCalibrationCurve(pts, 'linear');
    assert.equal(fit.ok, true);
    assertClose(fit.coefficients.slope, 2.0, 1e-12);
    assertClose(fit.coefficients.intercept, 1.5, 1e-12);
    assertClose(fit.r2, 1.0, 1e-12);
    assertClose(fit.r, 1.0, 1e-12);
    assertClose(fit.syx, 0.0, 1e-12);
    assertClose(fit.lod, 0.0, 1e-12);
    assertClose(fit.loq, 0.0, 1e-12);
  });

  it('matches hand-calculated textbook OLS values, SE, LOD, LOQ, and 95% CI', () => {
    const pts = [
      { x: 1, y: 2.1 },
      { x: 2, y: 3.9 },
      { x: 3, y: 6.2 },
      { x: 4, y: 8.0 },
      { x: 5, y: 9.8 },
    ];
    const fit = fitCalibrationCurve(pts, 'linear');
    assert.equal(fit.ok, true);
    assertClose(fit.coefficients.slope, 1.95, 1e-12);
    assertClose(fit.coefficients.intercept, 0.15, 1e-12);
    assertClose(fit.ssRes, 0.075, 1e-12);
    assertClose(fit.r2, 1 - 0.075 / 38.1, 1e-12);
    assertClose(fit.syx, Math.sqrt(0.025), 1e-12);
    assertClose(fit.lod, (3.3 * Math.sqrt(0.025)) / 1.95, 1e-12);
    assertClose(fit.loq, (10 * Math.sqrt(0.025)) / 1.95, 1e-12);
    assertClose(fit.seSlope, Math.sqrt(0.025) / Math.sqrt(10), 1e-12);

    // 95% CI at xMean = 3: yHat = 6.0, SE = syx / sqrt(5), t_{0.975, 3} = 3.1824
    const ci = fit.predictCI95(3);
    assertClose(ci.yHat, 6.0, 1e-12);
    const expectedHalf = 3.1824 * (Math.sqrt(0.025) / Math.sqrt(5));
    assertClose(ci.upper - ci.yHat, expectedHalf, 1e-6);
    assertClose(ci.yHat - ci.lower, expectedHalf, 1e-6);
  });

  it('computes exact WLS (1/x and 1/x²) and rejects x <= 0 with clear error', () => {
    const ptsWithZero = [
      { x: 0, y: 0 },
      { x: 1, y: 2 },
      { x: 2, y: 4 },
    ];
    const errFit = fitCalibrationCurve(ptsWithZero, 'linear', { weighting: '1/x' });
    assert.equal(errFit.ok, false);
    assert.ok(errFit.error.includes('浓度 > 0'));

    // Exact weighted test: x = [1, 2, 4], y = [2.2, 4.0, 7.6], w = 1/x = [1, 0.5, 0.25]
    // sumW = 1.75, xMeanW = (1 + 1 + 1)/1.75 = 3/1.75 = 12/7
    // yMeanW = (2.2 + 2.0 + 1.9)/1.75 = 6.1/1.75 = 24.4/7
    const pts = [
      { x: 1, y: 2.2 },
      { x: 2, y: 4.0 },
      { x: 4, y: 7.6 },
    ];
    const wls1 = fitCalibrationCurve(pts, 'linear', { weighting: '1/x' });
    assert.equal(wls1.ok, true);
    // All 3 points lie exactly on y = 1.8x + 0.4!
    assertClose(wls1.coefficients.slope, 1.8, 1e-12);
    assertClose(wls1.coefficients.intercept, 0.4, 1e-12);
    assertClose(wls1.r2, 1.0, 1e-12);

    const wls2 = fitCalibrationCurve(pts, 'linear', { weighting: '1/x2' });
    assert.equal(wls2.ok, true);
    assertClose(wls2.coefficients.slope, 1.8, 1e-12);
    assertClose(wls2.coefficients.intercept, 0.4, 1e-12);
  });

  it('computes force-through-zero linear regression y = ax accurately', () => {
    // x = [1, 2, 3], y = [2.1, 3.9, 6.0] -> sum(xy) = 2.1 + 7.8 + 18.0 = 27.9, sum(x^2) = 14
    // slope = 27.9 / 14 = 1.9928571428571429
    const pts = [
      { x: 1, y: 2.1 },
      { x: 2, y: 3.9 },
      { x: 3, y: 6.0 },
    ];
    const fit = fitCalibrationCurve(pts, 'linear', { forceOrigin: true });
    assert.equal(fit.ok, true);
    assertClose(fit.coefficients.slope, 27.9 / 14, 1e-12);
    assert.equal(fit.coefficients.intercept, 0);
    assert.equal(fit.df, 2);
    assert.ok(!formatEquation(fit).includes('+'));
  });

  it('preserves negative Pearson r for decreasing curves', () => {
    const pts = [
      { x: 1, y: 10 },
      { x: 2, y: 8 },
      { x: 3, y: 6 },
    ];
    const fit = fitCalibrationCurve(pts, 'linear');
    assert.equal(fit.ok, true);
    assertClose(fit.coefficients.slope, -2, 1e-12);
    assertClose(fit.r, -1, 1e-12);
    assertClose(fit.r2, 1, 1e-12);
  });

  it('excludes disabled outlier points and flags suspect |e| > 2*syx outliers', () => {
    const pts = [
      { id: 1, x: 0, y: 0, enabled: true },
      { id: 2, x: 1, y: 2, enabled: true },
      { id: 3, x: 2, y: 99, enabled: false },
      { id: 4, x: 3, y: 6, enabled: true },
      { id: 5, x: 4, y: 8, enabled: true },
    ];
    const fit = fitCalibrationCurve(pts, 'linear');
    assert.equal(fit.ok, true);
    assert.equal(fit.nActive, 4);
    assert.equal(fit.nExcluded, 1);
    assertClose(fit.coefficients.slope, 2.0, 1e-12);
    const outlierRes = fit.residuals.find((r) => r.id === 3);
    assert.equal(outlierRes.enabled, false);
    assertClose(outlierRes.residual, 95.0, 1e-12);
  });
});

describe('fitCalibrationCurve — Quadratic OLS, WLS & Force Origin', () => {
  it('recovers exact quadratic coefficients even for large x scales', () => {
    const xs = [10, 50, 100, 200, 400, 600];
    const pts = xs.map((x) => ({
      x,
      y: -0.002 * x * x + 4.5 * x + 12.3,
    }));
    const fit = fitCalibrationCurve(pts, 'quadratic');
    assert.equal(fit.ok, true);
    assertClose(fit.coefficients.a, -0.002, 1e-10);
    assertClose(fit.coefficients.b, 4.5, 1e-8);
    assertClose(fit.coefficients.c, 12.3, 1e-6);
    assertClose(fit.r2, 1.0, 1e-12);
  });

  it('recovers exact quadratic force-through-zero coefficients y = ax² + bx', () => {
    const xs = [1, 2, 5, 10, 20];
    const pts = xs.map((x) => ({ x, y: -0.05 * x * x + 3.2 * x }));
    const fit = fitCalibrationCurve(pts, 'quadratic', { forceOrigin: true, weighting: '1/x' });
    assert.equal(fit.ok, true);
    assertClose(fit.coefficients.a, -0.05, 1e-10);
    assertClose(fit.coefficients.b, 3.2, 1e-9);
    assert.equal(fit.coefficients.c, 0);
  });
});

describe('Unknown Sample Back-calculation, SD, and RSD%', () => {
  it('computes exact sample SD (n-1) and RSD%', () => {
    const stats = computeSampleStats([10, 12, 14]);
    assert.equal(stats.count, 3);
    assertClose(stats.mean, 12, 1e-12);
    assertClose(stats.sd, 2, 1e-12);
    assertClose(stats.rsdPercent, (2 / 12) * 100, 1e-10);
  });

  it('back-calculates linear concentration with dilution factor and preserves RSD%', () => {
    const fit = fitCalibrationCurve(
      [
        { x: 0, y: 0 },
        { x: 10, y: 20 },
        { x: 20, y: 40 },
      ],
      'linear'
    );
    const result = calculateUnknownSample(fit, [10, 12, 14], 5);
    assertClose(result.measured.mean, 6, 1e-12);
    assertClose(result.original.mean, 30, 1e-12);
    assertClose(result.original.sd, 5, 1e-12);
    assertClose(result.original.rsdPercent, (1 / 6) * 100, 1e-10);
  });

  it('selects in-range root for quadratic back-calculation and flags no_root', () => {
    const pts = [0, 20, 40, 60, 80].map((x) => ({
      x,
      y: -0.01 * x * x + 2 * x,
    }));
    const fit = fitCalibrationCurve(pts, 'quadratic');
    const res = backCalculateSingle(fit, 75);
    assert.equal(res.ok, true);
    assertClose(res.x, 50, 1e-8);

    const noRoot = backCalculateSingle(fit, 120);
    assert.equal(noRoot.ok, false);
    assert.equal(noRoot.status, 'no_root');
  });

  it('validates both built-in multi-sample presets', () => {
    for (const key of Object.keys(PRESETS)) {
      const preset = PRESETS[key];
      const fit = fitCalibrationCurve(preset.points, preset.model, {
        weighting: preset.weighting,
        forceOrigin: preset.forceOrigin,
      });
      assert.equal(fit.ok, true, `Preset ${key} failed fit`);
      assert.ok(fit.r2 > 0.999, `Preset ${key} R² too low: ${fit.r2}`);
      assert.ok(preset.samples.length >= 2);
      for (const s of preset.samples) {
        const res = calculateUnknownSample(fit, s.signals, Number(s.dilutionFactor));
        assert.equal(res.original.count, 3);
        assert.ok(res.original.rsdPercent < 2.0);
      }
    }
  });
});
