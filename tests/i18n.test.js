import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DICT, getT, localizeFitError } from '../src/i18n.js';
import { fitCalibrationCurve, calculateUnknownSample } from '../src/math.js';
import { PRESETS } from '../src/presets.js';
import { renderScientificChartSVG } from '../src/charts.js';
import { buildCSVReport, buildMarkdownReport } from '../src/exporter.js';

describe('Bilingual i18n (ZH / EN)', () => {
  it('has identical key sets across zh and en dictionaries', () => {
    const zhKeys = Object.keys(DICT.zh).sort();
    const enKeys = Object.keys(DICT.en).sort();
    assert.deepEqual(enKeys, zhKeys);
  });

  it('renders English SVG chart and English Markdown/CSV reports cleanly', () => {
    const p = PRESETS.uvvis;
    const fit = fitCalibrationCurve(p.points, 'linear');
    const summaries = p.samples.map((s, idx) => ({
      name: p.en.sampleNames[idx],
      result: calculateUnknownSample(fit, s.signals, Number(s.dilutionFactor)),
    }));

    const svg = renderScientificChartSVG(fit, {
      lang: 'en',
      method: p.en.method,
      xLabel: p.en.xLabel,
      xUnit: p.xUnit,
      yLabel: p.en.yLabel,
      yUnit: p.yUnit,
      showCI95: true,
      showUnknown: true,
      unknownSummaries: summaries,
    });
    assert.ok(svg.includes('Residual Plot'));
    assert.ok(svg.includes('95% CI'));
    assert.ok(svg.includes('Standards'));

    const md = buildMarkdownReport(
      { ...p, lang: 'en', method: p.en.method, xLabel: p.en.xLabel, yLabel: p.en.yLabel },
      fit,
      summaries
    );
    assert.ok(md.includes('ChemCurve Calibration Analysis Report'));
    assert.ok(md.includes('## 1. Regression Parameters'));

    const csv = buildCSVReport(
      { ...p, lang: 'en', method: p.en.method, xLabel: p.en.xLabel, yLabel: p.en.yLabel },
      fit,
      summaries
    );
    assert.ok(csv.includes('ChemCurve Calibration Analysis Report'));

    const localizedErr = localizeFitError('1/x 加权回归要求所有有效浓度 > 0', 'en');
    assert.ok(localizedErr.includes('Weighted regression'));
    assert.equal(getT('en').modelLinear, 'Linear');
  });
});
