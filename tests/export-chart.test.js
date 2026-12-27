import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fitCalibrationCurve, calculateUnknownSample } from '../src/math.js';
import { PRESETS } from '../src/presets.js';
import { renderScientificChartSVG } from '../src/charts.js';
import { buildCSVReport, buildMarkdownReport } from '../src/exporter.js';

describe('Chart SVG Renderer & Report Exporters (v2)', () => {
  it('renders standalone SVG with 95% CI band, ±2s lines, equation, R², and residuals plot', () => {
    const p = PRESETS.uvvis;
    const fit = fitCalibrationCurve(p.points, 'linear');
    const summaries = p.samples.map((s) => ({
      name: s.name,
      result: calculateUnknownSample(fit, s.signals, Number(s.dilutionFactor)),
    }));
    const svg = renderScientificChartSVG(fit, {
      method: p.method,
      xLabel: p.xLabel,
      xUnit: p.xUnit,
      yLabel: p.yLabel,
      yUnit: p.yUnit,
      showUnknown: true,
      showCI95: true,
      unknownSummaries: summaries,
    });

    assert.ok(svg.startsWith('<svg '));
    assert.ok(svg.endsWith('</svg>'));
    assert.ok(svg.includes('R² ='));
    assert.ok(svg.includes('95% 置信带'));
    assert.ok(svg.includes('±2·s(y/x)'));
    assert.ok(svg.includes('残差分布图'));
    assert.ok(svg.includes('chart-point'));
  });

  it('builds valid multi-sample UTF-8 BOM CSV and Markdown reports', () => {
    const p = PRESETS.hplc;
    const fit = fitCalibrationCurve(p.points, 'quadratic', { weighting: '1/x' });
    const summaries = p.samples.map((s) => ({
      name: s.name,
      result: calculateUnknownSample(fit, s.signals, Number(s.dilutionFactor)),
    }));

    const csv = buildCSVReport(p, fit, summaries);
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes('ChemCurve 标准曲线分析报告'));
    assert.ok(csv.includes('未知样品反算汇总'));
    assert.ok(csv.includes('绿茶提取液 #T-12'));
    assert.ok(csv.includes('乌龙茶提取液 #T-15'));

    const md = buildMarkdownReport(p, fit, summaries);
    assert.ok(md.includes('# ChemCurve 标准曲线分析报告'));
    assert.ok(md.includes('加权 1/x'));
    assert.ok(md.includes('## 3. 未知样品反算汇总'));
    assert.ok(md.includes('乌龙茶提取液 #T-15'));
  });
});
