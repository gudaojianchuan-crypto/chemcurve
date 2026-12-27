/**
 * ChemCurve Report Exporters (CSV & Markdown, Bilingual ZH/EN, Multi-sample & WLS aware)
 */

import { formatNum, formatEquation } from './math.js';
import { getT } from './i18n.js';

function csvEscape(val) {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function modelDescription(state, lang) {
  const isEn = lang === 'en';
  const base =
    state.model === 'linear'
      ? isEn
        ? 'Linear Regression (y = ax + b)'
        : '一次线性回归 (y = ax + b)'
      : isEn
      ? 'Quadratic Regression (y = ax² + bx + c)'
      : '二次多项式回归 (y = ax² + bx + c)';
  const w =
    state.weighting === '1/x'
      ? isEn
        ? ' · WLS 1/x'
        : ' · 加权 1/x'
      : state.weighting === '1/x2'
      ? isEn
        ? ' · WLS 1/x²'
        : ' · 加权 1/x²'
      : isEn
      ? ' · OLS'
      : ' · 无加权 OLS';
  const orig = state.forceOrigin ? (isEn ? ' · Force Origin' : ' · 强制过原点') : '';
  return `${base}${w}${orig}`;
}

export function buildCSVReport(state, fit, sampleSummaries = []) {
  const lang = state.lang === 'en' ? 'en' : 'zh';
  const t = getT(lang);
  const rows = [];
  const xUnit = state.xUnit ? ` (${state.xUnit})` : '';
  const yUnit = state.yUnit ? ` (${state.yUnit})` : '';

  rows.push([t.reportTitle]);
  rows.push([t.rptTime, new Date().toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN')]);
  rows.push([t.rptMethod, state.method || '—']);
  rows.push([t.rptModel, modelDescription(state, lang)]);
  rows.push([t.rptEq, formatEquation(fit)]);

  if (fit && fit.ok) {
    rows.push(['R²', formatNum(fit.r2, 6)]);
    rows.push([state.model === 'linear' ? t.kpiPearsonR : t.kpiMultipleR, formatNum(fit.r, 6)]);
    if (state.model === 'linear') {
      rows.push([`${t.kpiSlope} a`, formatNum(fit.coefficients.slope, 6)]);
      rows.push([`${t.kpiIntercept} b`, formatNum(fit.coefficients.intercept, 6)]);
    } else {
      rows.push(['a', formatNum(fit.coefficients.a, 6)]);
      rows.push(['b', formatNum(fit.coefficients.b, 6)]);
      rows.push(['c', formatNum(fit.coefficients.c, 6)]);
    }
    rows.push(['s(y/x)', formatNum(fit.syx, 6)]);
    rows.push([`LOD${xUnit}`, formatNum(fit.lod, 4)]);
    rows.push([`LOQ${xUnit}`, formatNum(fit.loq, 4)]);
    rows.push(['n (Active / Total)', `${fit.nActive} / ${fit.nTotal}`]);
  }

  rows.push([]);
  rows.push([
    '#',
    t.rptStatus,
    `${state.xLabel || t.thConcFallback}${xUnit}`,
    `${state.yLabel || t.thSigFallback}${yUnit}`,
    t.thYPred,
    t.thRes,
    t.thRelRes,
  ]);

  if (fit && fit.ok) {
    for (const r of fit.residuals) {
      const statusText = !r.enabled
        ? t.diagExcluded
        : r.isSuspectOutlier
        ? t.diagSuspect
        : t.rptNormal;
      rows.push([
        r.index + 1,
        statusText,
        r.x,
        r.y,
        formatNum(r.yPred, 6),
        formatNum(r.residual, 6),
        r.relResidualPercent !== null ? `${formatNum(r.relResidualPercent, 2)}%` : '—',
      ]);
    }
  }

  const activeSamples = sampleSummaries.filter((s) => s.result?.original?.count > 0);
  if (activeSamples.length > 0) {
    rows.push([]);
    rows.push([t.rptSec3]);
    rows.push([
      t.rptSampleName,
      t.rptDf,
      t.rptReplicates,
      `${t.rptMeasMean}${xUnit}`,
      `${t.rptOrigMean}${xUnit}`,
      `${t.rptSd}${xUnit}`,
      t.rptRsd,
    ]);
    for (const s of activeSamples) {
      const res = s.result;
      rows.push([
        s.name || t.unnamedSample,
        res.dilutionFactor,
        res.original.count,
        formatNum(res.measured.mean, 4),
        formatNum(res.original.mean, 4),
        formatNum(res.original.sd, 4),
        res.original.rsdPercent !== null ? `${formatNum(res.original.rsdPercent, 2)}%` : '—',
      ]);
    }
  }

  return '\uFEFF' + rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');
}

export function buildMarkdownReport(state, fit, sampleSummaries = []) {
  const lang = state.lang === 'en' ? 'en' : 'zh';
  const t = getT(lang);
  const xUnit = state.xUnit ? ` (${state.xUnit})` : '';
  const yUnit = state.yUnit ? ` (${state.yUnit})` : '';
  const lines = [];

  lines.push(`# ${t.reportTitle}`);
  lines.push('');
  lines.push(`- **${t.rptMethod}**: ${state.method || '—'}`);
  lines.push(`- **${t.rptTime}**: ${new Date().toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN')}`);
  lines.push(`- **${t.rptModel}**: ${modelDescription(state, lang)}`);
  lines.push('');

  if (fit && fit.ok) {
    lines.push(`## ${t.rptSec1}`);
    lines.push('');
    lines.push(`| ${t.rptMetric} | ${t.rptValue} |`);
    lines.push(`| :--- | :--- |`);
    lines.push(`| ${t.rptEq} | \`${formatEquation(fit)}\` |`);
    lines.push(`| $R^2$ | \`${formatNum(fit.r2, 6)}\` |`);
    lines.push(`| ${state.model === 'linear' ? t.kpiPearsonR : t.kpiMultipleR} | \`${formatNum(fit.r, 6)}\` |`);
    if (state.model === 'linear') {
      lines.push(`| ${t.kpiSlope} ($a$) | \`${formatNum(fit.coefficients.slope, 6)}\` ${fit.seSlope !== null ? `(± ${formatNum(fit.seSlope, 5)})` : ''} |`);
      lines.push(`| ${t.kpiIntercept} ($b$) | \`${formatNum(fit.coefficients.intercept, 6)}\` ${fit.seIntercept !== null ? `(± ${formatNum(fit.seIntercept, 5)})` : ''} |`);
    } else {
      lines.push(`| $a$ | \`${formatNum(fit.coefficients.a, 6)}\` |`);
      lines.push(`| $b$ | \`${formatNum(fit.coefficients.b, 6)}\` |`);
      lines.push(`| $c$ | \`${formatNum(fit.coefficients.c, 6)}\` |`);
    }
    lines.push(`| $s_{y/x}$ | \`${formatNum(fit.syx, 6)}\` |`);
    lines.push(`| LOD (ICH Q2(R1)) | \`${formatNum(fit.lod, 4)}\` ${state.xUnit || ''} |`);
    lines.push(`| LOQ (ICH Q2(R1)) | \`${formatNum(fit.loq, 4)}\` ${state.xUnit || ''} |`);
    lines.push(`| n | \`${fit.nActive} / ${fit.nTotal}\` |`);
    lines.push('');

    lines.push(`## ${t.rptSec2}`);
    lines.push('');
    lines.push(`| # | ${t.rptStatus} | ${state.xLabel || t.thConcFallback}${xUnit} | ${state.yLabel || t.thSigFallback}${yUnit} | ${t.thYPred} | ${t.thRes} | ${t.thRelRes} |`);
    lines.push(`| :---: | :---: | :---: | :---: | :---: | :---: | :---: |`);
    for (const r of fit.residuals) {
      const rel = r.relResidualPercent !== null ? `${formatNum(r.relResidualPercent, 2)}%` : '—';
      const st = !r.enabled ? `~~${t.diagExcluded}~~` : r.isSuspectOutlier ? t.diagSuspect : t.diagNormal;
      lines.push(
        `| ${r.index + 1} | ${st} | ${r.x} | ${r.y} | ${formatNum(r.yPred, 5)} | ${formatNum(r.residual, 5)} | ${rel} |`
      );
    }
    lines.push('');
  }

  const activeSamples = sampleSummaries.filter((s) => s.result?.original?.count > 0);
  if (activeSamples.length > 0) {
    lines.push(`## ${t.rptSec3}`);
    lines.push('');
    lines.push(`| ${t.rptSampleName} | ${t.rptDf} | ${t.rptReplicates} | ${t.rptMeasMean}${xUnit} | ${t.rptOrigMean}${xUnit} | ${t.rptSd}${xUnit} | ${t.rptRsd} |`);
    lines.push(`| :--- | :---: | :---: | :---: | :---: | :---: | :---: |`);
    for (const s of activeSamples) {
      const res = s.result;
      const rsd = res.original.rsdPercent !== null ? `${formatNum(res.original.rsdPercent, 2)}%` : '—';
      lines.push(
        `| ${s.name || t.unnamedSample} | ${res.dilutionFactor} | ${res.original.count} | ${formatNum(res.measured.mean, 4)} | **${formatNum(res.original.mean, 4)}** | ${formatNum(res.original.sd, 4)} | ${rsd} |`
      );
    }
    lines.push('');
  }

  lines.push(`---`);
  lines.push(`*Generated by [ChemCurve](https://github.com/gudaojianchuan-crypto/chemcurve)*`);
  return lines.join('\n');
}

export function downloadTextFile(content, filename, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
