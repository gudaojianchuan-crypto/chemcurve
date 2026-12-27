/**
 * ChemCurve v2 Main UI Controller (Bilingual ZH / EN)
 */

import {
  fitCalibrationCurve,
  calculateUnknownSample,
  formatNum,
  formatEquation,
} from './math.js';
import { parseCalibrationText } from './parser.js';
import { PRESETS } from './presets.js';
import {
  renderScientificChartSVG,
  downloadSVG,
  downloadPNG,
} from './charts.js';
import {
  buildCSVReport,
  buildMarkdownReport,
  downloadTextFile,
} from './exporter.js';
import { getT, localizeFitError } from './i18n.js';

let nextPointId = 1;
let nextSampleId = 1;

const makePoint = (x = '', y = '', enabled = true) => ({
  id: nextPointId++,
  x: x === '' ? '' : String(x),
  y: y === '' ? '' : String(y),
  enabled,
});

const makeSample = (name = '', dilutionFactor = '1', signals = ['']) => ({
  id: nextSampleId++,
  name: name || `Sample #${nextSampleId - 1}`,
  dilutionFactor: String(dilutionFactor),
  signals: signals.length > 0 ? [...signals] : [''],
});

const savedLang = (() => {
  try {
    return localStorage.getItem('chemcurve_lang') === 'en' ? 'en' : 'zh';
  } catch {
    return 'zh';
  }
})();

const state = {
  lang: savedLang,
  activePreset: 'uvvis',
  method: '',
  xLabel: '浓度',
  xUnit: 'mg/L',
  yLabel: '吸光度',
  yUnit: 'Abs',
  model: 'linear',
  weighting: 'none',
  forceOrigin: false,
  showCI95: true,
  showUnknown: true,
  points: [],
  samples: [],
  activeSampleId: null,
};

let latestFit = null;
let latestSampleSummaries = [];
let latestSvg = '';
let toastTimer = null;

const T = () => getT(state.lang);

// DOM references
const els = {
  langZh: document.getElementById('lang-zh'),
  langEn: document.getElementById('lang-en'),
  btnPresetUvvis: document.getElementById('btn-preset-uvvis'),
  btnPresetHplc: document.getElementById('btn-preset-hplc'),
  methodPill: document.getElementById('method-pill-display'),
  btnToggleSettings: document.getElementById('btn-toggle-settings'),
  settingsDrawer: document.getElementById('settings-drawer'),
  method: document.getElementById('input-method'),
  xLabel: document.getElementById('input-x-label'),
  xUnit: document.getElementById('input-x-unit'),
  yLabel: document.getElementById('input-y-label'),
  yUnit: document.getElementById('input-y-unit'),
  modelLinear: document.getElementById('model-linear'),
  modelQuadratic: document.getElementById('model-quadratic'),
  weightNone: document.getElementById('weight-none'),
  weight1x: document.getElementById('weight-1x'),
  weight1x2: document.getElementById('weight-1x2'),
  toggleForceOrigin: document.getElementById('toggle-force-origin'),
  pointsCountTag: document.getElementById('points-count-tag'),
  thXCol: document.getElementById('th-x-col'),
  thYCol: document.getElementById('th-y-col'),
  calTbody: document.getElementById('calibration-tbody'),
  pasteDrawer: document.getElementById('paste-drawer'),
  pasteTextarea: document.getElementById('paste-textarea'),
  fileCsvInput: document.getElementById('file-csv-input'),
  samplesCountTag: document.getElementById('samples-count-tag'),
  sampleTabs: document.getElementById('sample-tabs'),
  sampleName: document.getElementById('input-sample-name'),
  dilution: document.getElementById('input-dilution'),
  thSampleY: document.getElementById('th-sample-y'),
  thSampleC: document.getElementById('th-sample-c'),
  thSampleOrig: document.getElementById('th-sample-orig'),
  sampleTbody: document.getElementById('sample-tbody'),
  sampleAlert: document.getElementById('sample-alert'),
  statOrigMean: document.getElementById('stat-sample-orig-mean'),
  statRsd: document.getElementById('stat-sample-rsd'),
  statSd: document.getElementById('stat-sample-sd'),
  statMeasMean: document.getElementById('stat-sample-meas-mean'),
  multiSummaryBox: document.getElementById('multi-summary-box'),
  multiSummaryTbody: document.getElementById('multi-summary-tbody'),
  fitStatusTag: document.getElementById('fit-status-tag'),
  kpiModelBadge: document.getElementById('kpi-model-badge'),
  kpiEquation: document.getElementById('kpi-equation'),
  kpiCoeffDetail: document.getElementById('kpi-coeff-detail'),
  kpiR2: document.getElementById('kpi-r2'),
  kpiR: document.getElementById('kpi-r'),
  kpiSyx: document.getElementById('kpi-syx'),
  kpiDf: document.getElementById('kpi-df'),
  kpiLod: document.getElementById('kpi-lod'),
  kpiLoq: document.getElementById('kpi-loq'),
  chartStage: document.getElementById('chart-stage'),
  chartContainer: document.getElementById('chart-container'),
  chartTooltip: document.getElementById('chart-tooltip'),
  toggleShowCI95: document.getElementById('toggle-show-ci95'),
  toggleShowUnknown: document.getElementById('toggle-show-unknown'),
  resThX: document.getElementById('res-th-x'),
  resThY: document.getElementById('res-th-y'),
  residualsTbody: document.getElementById('residuals-tbody'),
  residualsHintTag: document.getElementById('residuals-hint-tag'),
  toast: document.getElementById('toast'),
};

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.remove('show');
  }, 2400);
}

function getActiveSample() {
  let s = state.samples.find((item) => item.id === state.activeSampleId);
  if (!s && state.samples.length > 0) {
    s = state.samples[0];
    state.activeSampleId = s.id;
  }
  return s;
}

function applyStaticI18n() {
  const t = T();
  document.documentElement.lang = state.lang === 'en' ? 'en' : 'zh-CN';
  document.title = t.pageTitle;

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (typeof t[key] === 'string') {
      el.textContent = t[key];
    }
  });

  els.method.placeholder = t.phMethodTitle;
  els.xLabel.placeholder = t.phXName;
  els.yLabel.placeholder = t.phYName;
  els.sampleName.placeholder = t.phSampleName;

  const isDrawerHidden = els.settingsDrawer.classList.contains('hidden');
  els.btnToggleSettings.textContent = isDrawerHidden
    ? t.btnSettingsOpen
    : t.btnSettingsClose;

  els.langZh.classList.toggle('active', state.lang === 'zh');
  els.langEn.classList.toggle('active', state.lang === 'en');
}

function setLanguage(lang) {
  const next = lang === 'en' ? 'en' : 'zh';
  if (state.lang === next) return;
  const prev = state.lang;
  state.lang = next;
  try {
    localStorage.setItem('chemcurve_lang', next);
  } catch {
    // ignore storage errors
  }

  // If current metadata matches a built-in preset's previous language text, translate it seamlessly
  const p = PRESETS[state.activePreset];
  if (p) {
    const prevMeta = prev === 'en' ? p.en : p;
    const nextMeta = next === 'en' ? p.en : p;
    if (state.method === prevMeta.method) state.method = nextMeta.method;
    if (state.xLabel === prevMeta.xLabel) state.xLabel = nextMeta.xLabel;
    if (state.yLabel === prevMeta.yLabel) state.yLabel = nextMeta.yLabel;

    state.samples.forEach((s, idx) => {
      const prevSampleName = prev === 'en' ? p.en.sampleNames[idx] : p.samples[idx]?.name;
      const nextSampleName = next === 'en' ? p.en.sampleNames[idx] : p.samples[idx]?.name;
      if (prevSampleName && nextSampleName && s.name === prevSampleName) {
        s.name = nextSampleName;
      }
    });
  }

  applyStaticI18n();
  syncControlsFromState();
  renderAll();
}

function loadPreset(presetKey, silent = false) {
  const p = PRESETS[presetKey];
  if (!p) return;
  const isEn = state.lang === 'en';
  state.activePreset = presetKey;
  state.method = isEn ? p.en.method : p.method;
  state.xLabel = isEn ? p.en.xLabel : p.xLabel;
  state.xUnit = p.xUnit;
  state.yLabel = isEn ? p.en.yLabel : p.yLabel;
  state.yUnit = p.yUnit;
  state.model = p.model;
  state.weighting = p.weighting || 'none';
  state.forceOrigin = Boolean(p.forceOrigin);
  state.points = p.points.map((pt) => makePoint(pt.x, pt.y, pt.enabled));
  state.samples = p.samples.map((s, idx) =>
    makeSample(
      isEn && p.en.sampleNames[idx] ? p.en.sampleNames[idx] : s.name,
      s.dilutionFactor,
      s.signals
    )
  );
  state.activeSampleId = state.samples[0]?.id ?? null;

  applyStaticI18n();
  syncControlsFromState();
  renderAll();
  if (!silent) {
    showToast(T().toastPreset(isEn ? p.en.shortName : p.shortName));
  }
}

function syncControlsFromState() {
  const t = T();
  els.btnPresetUvvis.classList.toggle('active', state.activePreset === 'uvvis');
  els.btnPresetHplc.classList.toggle('active', state.activePreset === 'hplc');

  els.method.value = state.method;
  els.methodPill.textContent = state.method || t.unnamedMethod;
  els.xLabel.value = state.xLabel;
  els.xUnit.value = state.xUnit;
  els.yLabel.value = state.yLabel;
  els.yUnit.value = state.yUnit;

  els.modelLinear.classList.toggle('active', state.model === 'linear');
  els.modelQuadratic.classList.toggle('active', state.model === 'quadratic');

  els.weightNone.classList.toggle('active', state.weighting === 'none');
  els.weight1x.classList.toggle('active', state.weighting === '1/x');
  els.weight1x2.classList.toggle('active', state.weighting === '1/x2');

  els.toggleForceOrigin.checked = state.forceOrigin;
  els.toggleShowCI95.checked = state.showCI95;
  els.toggleShowUnknown.checked = state.showUnknown;
}

function updateColumnHeaders() {
  const t = T();
  const xUnit = state.xUnit ? ` (${state.xUnit})` : '';
  const yUnit = state.yUnit ? ` (${state.yUnit})` : '';
  const xTitle = `${state.xLabel || t.thConcFallback}${xUnit}`;
  const yTitle = `${state.yLabel || t.thSigFallback}${yUnit}`;

  els.thXCol.textContent = xTitle;
  els.thYCol.textContent = yTitle;
  els.resThX.textContent = xTitle;
  els.resThY.textContent = yTitle;
  els.thSampleY.textContent = `${t.thSigShort}${yUnit}`;
  els.thSampleC.textContent = `${t.thMeasShort}${xUnit}`;
  els.thSampleOrig.textContent = `${t.thOrigShort}${xUnit}`;
}

function togglePointById(pointId) {
  const target = state.points.find((p) => String(p.id) === String(pointId));
  if (!target) return;
  const idx = state.points.indexOf(target) + 1;
  target.enabled = !target.enabled;
  renderCalibrationTable();
  recomputeAndRenderResults();
  showToast(target.enabled ? T().toastRestorePt(idx) : T().toastExcludePt(idx));
}

function renderCalibrationTable() {
  const t = T();
  els.calTbody.innerHTML = '';
  state.points.forEach((pt, idx) => {
    const tr = document.createElement('tr');
    if (!pt.enabled) tr.classList.add('row-excluded');

    const tdCheck = document.createElement('td');
    tdCheck.className = 'center no-strike';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'checkbox';
    cb.checked = pt.enabled;
    cb.title = t.tipTogglePoint(pt.enabled);
    cb.addEventListener('change', () => {
      pt.enabled = cb.checked;
      tr.classList.toggle('row-excluded', !pt.enabled);
      recomputeAndRenderResults();
    });
    tdCheck.appendChild(cb);

    const tdIdx = document.createElement('td');
    tdIdx.className = 'center mono';
    tdIdx.textContent = String(idx + 1);

    const tdX = document.createElement('td');
    tdX.className = 'no-strike';
    const inpX = document.createElement('input');
    inpX.type = 'number';
    inpX.step = 'any';
    inpX.className = 'cell-input';
    inpX.value = pt.x;
    inpX.placeholder = '0.0';
    inpX.addEventListener('input', () => {
      pt.x = inpX.value;
      recomputeAndRenderResults();
    });
    tdX.appendChild(inpX);

    const tdY = document.createElement('td');
    tdY.className = 'no-strike';
    const inpY = document.createElement('input');
    inpY.type = 'number';
    inpY.step = 'any';
    inpY.className = 'cell-input';
    inpY.value = pt.y;
    inpY.placeholder = '0.000';
    inpY.addEventListener('input', () => {
      pt.y = inpY.value;
      recomputeAndRenderResults();
    });
    tdY.appendChild(inpY);

    const tdDel = document.createElement('td');
    tdDel.className = 'center no-strike';
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn';
    delBtn.textContent = '×';
    delBtn.title = t.tipDeletePoint;
    delBtn.addEventListener('click', () => {
      state.points.splice(idx, 1);
      renderCalibrationTable();
      recomputeAndRenderResults();
    });
    tdDel.appendChild(delBtn);

    tr.append(tdCheck, tdIdx, tdX, tdY, tdDel);
    els.calTbody.appendChild(tr);
  });
}

function renderSampleTabs() {
  const t = T();
  els.samplesCountTag.textContent = t.samplesCount(state.samples.length);
  els.sampleTabs.innerHTML = '';

  state.samples.forEach((sample) => {
    const tab = document.createElement('div');
    tab.className = 'sample-tab' + (sample.id === state.activeSampleId ? ' active' : '');
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(sample.id === state.activeSampleId));

    const label = document.createElement('span');
    label.textContent = sample.name || t.unnamedSample;
    tab.appendChild(label);

    if (state.samples.length > 1) {
      const closeBtn = document.createElement('span');
      closeBtn.className = 'sample-tab-close';
      closeBtn.textContent = '×';
      closeBtn.title = t.tipDeleteSample;
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = state.samples.findIndex((s) => s.id === sample.id);
        state.samples.splice(idx, 1);
        if (state.activeSampleId === sample.id) {
          state.activeSampleId = state.samples[0]?.id ?? null;
        }
        renderSampleEditor();
        updateUnknownOutputs();
      });
      tab.appendChild(closeBtn);
    }

    tab.addEventListener('click', () => {
      state.activeSampleId = sample.id;
      renderSampleEditor();
      updateUnknownOutputs();
    });

    els.sampleTabs.appendChild(tab);
  });
}

function renderSampleEditor() {
  const t = T();
  renderSampleTabs();
  const active = getActiveSample();
  if (!active) return;

  els.sampleName.value = active.name;
  els.dilution.value = active.dilutionFactor;
  els.sampleTbody.innerHTML = '';

  active.signals.forEach((sigVal, idx) => {
    const tr = document.createElement('tr');

    const tdIdx = document.createElement('td');
    tdIdx.className = 'center mono';
    tdIdx.textContent = `#${idx + 1}`;

    const tdSig = document.createElement('td');
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.step = 'any';
    inp.className = 'cell-input';
    inp.value = sigVal;
    inp.placeholder = t.phRepInput;
    inp.addEventListener('input', () => {
      active.signals[idx] = inp.value;
      updateUnknownOutputs();
    });
    tdSig.appendChild(inp);

    const tdMeas = document.createElement('td');
    tdMeas.className = 'num';
    tdMeas.dataset.sampleMeas = String(idx);
    tdMeas.textContent = '—';

    const tdOrig = document.createElement('td');
    tdOrig.className = 'num';
    tdOrig.dataset.sampleOrig = String(idx);
    tdOrig.textContent = '—';

    const tdDel = document.createElement('td');
    tdDel.className = 'center';
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn';
    delBtn.textContent = '×';
    delBtn.title = t.tipDeleteRep;
    delBtn.addEventListener('click', () => {
      if (active.signals.length <= 1) {
        active.signals[0] = '';
      } else {
        active.signals.splice(idx, 1);
      }
      renderSampleEditor();
      updateUnknownOutputs();
    });
    tdDel.appendChild(delBtn);

    tr.append(tdIdx, tdSig, tdMeas, tdOrig, tdDel);
    els.sampleTbody.appendChild(tr);
  });
}

function updateUnknownOutputs() {
  const t = T();
  latestSampleSummaries = state.samples.map((sample) => {
    const df = Number(sample.dilutionFactor);
    const result = calculateUnknownSample(
      latestFit,
      sample.signals,
      Number.isFinite(df) && df > 0 ? df : 1
    );
    return { id: sample.id, name: sample.name, result };
  });

  const active = getActiveSample();
  const activeSummary = latestSampleSummaries.find((s) => s.id === active?.id);
  const res = activeSummary?.result;

  if (res) {
    res.items.forEach((it, idx) => {
      const measCell = els.sampleTbody.querySelector(`[data-sample-meas="${idx}"]`);
      const origCell = els.sampleTbody.querySelector(`[data-sample-orig="${idx}"]`);
      if (!measCell || !origCell) return;

      if (it.ok) {
        const warnTag =
          it.status === 'below_range' || it.status === 'above_range'
            ? ` <span class="badge badge-warn">${t.badgeExtrap}</span>`
            : '';
        measCell.innerHTML = `${formatNum(it.measuredConc, 4)}${warnTag}`;
        origCell.textContent = formatNum(it.originalConc, 4);
      } else if (it.status === 'no_root') {
        measCell.innerHTML = `<span class="badge badge-err">${t.badgeNoRoot}</span>`;
        origCell.textContent = '—';
      } else {
        measCell.textContent = '—';
        origCell.textContent = '—';
      }
    });

    const unitSuffix = state.xUnit ? ` ${state.xUnit}` : '';
    const orig = res.original;
    const meas = res.measured;

    els.statOrigMean.textContent =
      orig.mean !== null ? `${formatNum(orig.mean, 4)}${unitSuffix}` : '—';
    els.statMeasMean.textContent =
      meas.mean !== null ? `${formatNum(meas.mean, 4)}${unitSuffix}` : '—';
    els.statSd.textContent =
      orig.sd !== null ? `${formatNum(orig.sd, 4)}${unitSuffix}` : '—';

    if (orig.rsdPercent !== null) {
      const rsdStr = `${formatNum(orig.rsdPercent, 2)}%`;
      const badgeClass =
        orig.rsdPercent <= 2.0
          ? 'badge-ok'
          : orig.rsdPercent <= 5.0
          ? 'badge-warn'
          : 'badge-err';
      els.statRsd.innerHTML = `${rsdStr} <span class="badge ${badgeClass}">${
        orig.rsdPercent <= 2.0
          ? t.rsdExcellent
          : orig.rsdPercent <= 5.0
          ? t.rsdAcceptable
          : t.rsdHigh
      }</span>`;
    } else {
      els.statRsd.textContent = orig.count === 1 ? t.rsdNeed2 : '—';
    }

    if (res.hasError) {
      els.sampleAlert.textContent = t.alertNoRoot;
      els.sampleAlert.className = 'alert-banner error';
    } else if (res.hasExtrapolation) {
      els.sampleAlert.textContent = t.alertExtrap;
      els.sampleAlert.className = 'alert-banner';
    } else {
      els.sampleAlert.className = 'alert-banner hidden';
    }
  }

  if (latestSampleSummaries.length > 1) {
    els.multiSummaryBox.classList.remove('hidden');
    els.multiSummaryTbody.innerHTML = '';
    for (const s of latestSampleSummaries) {
      const tr = document.createElement('tr');
      const r = s.result;
      tr.innerHTML = `
        <td>${s.name || t.unnamedSample}</td>
        <td class="center mono">${r.dilutionFactor}</td>
        <td class="num">${formatNum(r.original.mean, 4)}</td>
        <td class="num">${formatNum(r.original.sd, 4)}</td>
        <td class="num">${r.original.rsdPercent !== null ? `${formatNum(r.original.rsdPercent, 2)}%` : '—'}</td>
      `;
      els.multiSummaryTbody.appendChild(tr);
    }
  } else {
    els.multiSummaryBox.classList.add('hidden');
  }

  renderChart();
}

function renderKPIs() {
  const t = T();
  const fit = latestFit;
  const unitSuffix = state.xUnit ? ` ${state.xUnit}` : '';

  if (!fit || !fit.ok) {
    els.fitStatusTag.textContent = t.statusNoFit;
    els.kpiEquation.textContent = '—';
    els.kpiCoeffDetail.textContent =
      localizeFitError(fit?.error, state.lang) || t.kpiNeedData;
    els.kpiR2.textContent = '—';
    els.kpiR.textContent = '—';
    els.kpiSyx.textContent = '—';
    els.kpiDf.textContent = '—';
    els.kpiLod.textContent = '—';
    els.kpiLoq.textContent = '—';
    return;
  }

  els.fitStatusTag.textContent =
    fit.nExcluded > 0
      ? t.statusValidExcl(fit.nActive, fit.nTotal, fit.nExcluded)
      : t.statusValid(fit.nActive);

  const wLabel =
    fit.weighting === '1/x'
      ? 'WLS 1/x'
      : fit.weighting === '1/x2'
      ? 'WLS 1/x²'
      : 'OLS';
  const mLabel = fit.model === 'linear' ? t.modelLinear : t.modelQuadratic;
  els.kpiModelBadge.textContent = `${wLabel} · ${mLabel}${fit.forceOrigin ? ` · ${t.kpiOriginTag}` : ''}`;
  els.kpiEquation.textContent = formatEquation(fit);

  if (fit.model === 'linear') {
    const seA = fit.seSlope !== null ? ` ± ${formatNum(fit.seSlope, 4)}` : '';
    const seB = fit.seIntercept !== null ? ` ± ${formatNum(fit.seIntercept, 4)}` : '';
    els.kpiCoeffDetail.textContent = fit.forceOrigin
      ? `${t.kpiSlope} a = ${formatNum(fit.coefficients.slope, 5)}${seA}   |   ${t.kpiFixedZero}`
      : `${t.kpiSlope} a = ${formatNum(fit.coefficients.slope, 5)}${seA}   |   ${t.kpiIntercept} b = ${formatNum(fit.coefficients.intercept, 5)}${seB}`;
  } else {
    els.kpiCoeffDetail.textContent = `a = ${formatNum(fit.coefficients.a, 5)}  |  b = ${formatNum(fit.coefficients.b, 5)}  |  c = ${formatNum(fit.coefficients.c, 5)}`;
  }

  els.kpiR2.textContent = formatNum(fit.r2, 5);
  els.kpiR.textContent =
    fit.model === 'linear'
      ? `${t.kpiPearsonR} = ${formatNum(fit.r, 5)}`
      : `${t.kpiMultipleR} = ${formatNum(fit.r, 5)}`;

  els.kpiSyx.textContent = fit.syx !== null ? formatNum(fit.syx, 5) : '—';
  els.kpiDf.textContent = t.kpiDf(fit.df);

  els.kpiLod.textContent =
    fit.lod !== null ? `${formatNum(fit.lod, 4)}${unitSuffix}` : '—';
  els.kpiLoq.textContent =
    fit.loq !== null ? `${formatNum(fit.loq, 4)}${unitSuffix}` : '—';
}

function renderResidualsTable() {
  const t = T();
  els.residualsTbody.innerHTML = '';
  if (!latestFit || !latestFit.ok) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 8;
    td.className = 'center';
    td.style.padding = '16px';
    td.style.color = 'var(--text-muted)';
    td.textContent = localizeFitError(latestFit?.error, state.lang) || t.noResData;
    tr.appendChild(td);
    els.residualsTbody.appendChild(tr);
    return;
  }

  els.residualsHintTag.textContent =
    latestFit.suspectCount > 0
      ? t.resHintSuspect(latestFit.suspectCount)
      : t.resHintClean;

  for (const row of latestFit.residuals) {
    const tr = document.createElement('tr');
    if (!row.enabled) tr.classList.add('row-excluded');
    else if (row.isSuspectOutlier) tr.classList.add('row-suspect');

    const tdCb = document.createElement('td');
    tdCb.className = 'center no-strike';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'checkbox';
    cb.checked = row.enabled;
    cb.addEventListener('change', () => togglePointById(row.id));
    tdCb.appendChild(cb);

    const tdIdx = document.createElement('td');
    tdIdx.className = 'center mono';
    tdIdx.textContent = String(row.index + 1);

    const tdX = document.createElement('td');
    tdX.className = 'num';
    tdX.textContent = formatNum(row.x, 4);

    const tdY = document.createElement('td');
    tdY.className = 'num';
    tdY.textContent = formatNum(row.y, 4);

    const tdYPred = document.createElement('td');
    tdYPred.className = 'num';
    tdYPred.textContent = formatNum(row.yPred, 4);

    const tdRes = document.createElement('td');
    tdRes.className = 'num';
    const prefix = row.residual > 0 ? '+' : '';
    tdRes.textContent = `${prefix}${formatNum(row.residual, 5)}`;

    const tdRel = document.createElement('td');
    tdRel.className = 'num';
    tdRel.textContent =
      row.relResidualPercent !== null
        ? `${row.relResidualPercent > 0 ? '+' : ''}${formatNum(row.relResidualPercent, 2)}%`
        : '—';

    const tdDiag = document.createElement('td');
    tdDiag.className = 'center no-strike';
    if (!row.enabled) {
      tdDiag.innerHTML = `<span class="badge badge-err">${t.diagExcluded}</span>`;
    } else if (row.isSuspectOutlier) {
      tdDiag.innerHTML = `<span class="badge badge-warn">${t.diagSuspect}</span>`;
    } else {
      tdDiag.innerHTML = `<span class="badge badge-ok">${t.diagNormal}</span>`;
    }

    tr.append(tdCb, tdIdx, tdX, tdY, tdYPred, tdRes, tdRel, tdDiag);
    els.residualsTbody.appendChild(tr);
  }
}

function bindChartInteractions() {
  const t = T();
  const svg = els.chartContainer.querySelector('svg');
  if (!svg || !latestFit || !latestFit.ok) return;

  const tooltip = els.chartTooltip;
  const stage = els.chartStage;

  const positionTooltip = (evt) => {
    const rect = stage.getBoundingClientRect();
    let left = evt.clientX - rect.left + stage.scrollLeft + 14;
    let top = evt.clientY - rect.top - 12;
    const tipW = tooltip.offsetWidth || 210;
    const tipH = tooltip.offsetHeight || 130;
    if (left + tipW > stage.clientWidth + stage.scrollLeft - 8) {
      left = evt.clientX - rect.left + stage.scrollLeft - tipW - 14;
    }
    if (top + tipH > stage.clientHeight - 6) {
      top = Math.max(6, stage.clientHeight - tipH - 6);
    }
    tooltip.style.left = `${Math.max(6, left)}px`;
    tooltip.style.top = `${Math.max(6, top)}px`;
  };

  svg.querySelectorAll('.chart-point').forEach((g) => {
    const ptId = g.getAttribute('data-point-id');
    const row = latestFit.residuals.find((r) => String(r.id) === String(ptId));
    if (!row) return;

    g.addEventListener('mouseenter', (evt) => {
      const statusBadge = !row.enabled
        ? t.diagExcluded
        : row.isSuspectOutlier
        ? t.diagSuspect
        : t.rptNormal;
      const relStr =
        row.relResidualPercent !== null
          ? `${row.relResidualPercent > 0 ? '+' : ''}${formatNum(row.relResidualPercent, 2)}%`
          : '—';
      tooltip.innerHTML = `
        <div class="tooltip-title"><span>${t.tooltipPtTitle(row.index + 1)}</span><span>${statusBadge}</span></div>
        <div class="tooltip-row"><span>${state.xLabel || t.thConcFallback}</span><span>${formatNum(row.x, 4)} ${state.xUnit || ''}</span></div>
        <div class="tooltip-row"><span>${t.tooltipMeasuredY} ${state.yLabel || 'Y'}</span><span>${formatNum(row.y, 4)} ${state.yUnit || ''}</span></div>
        <div class="tooltip-row"><span>${t.tooltipYPred}</span><span>${formatNum(row.yPred, 4)}</span></div>
        <div class="tooltip-row"><span>${t.tooltipRes}</span><span>${row.residual > 0 ? '+' : ''}${formatNum(row.residual, 5)}</span></div>
        <div class="tooltip-row"><span>${t.tooltipRelRes}</span><span>${relStr}</span></div>
        <div class="tooltip-hint">${row.enabled ? t.tooltipHintExclude : t.tooltipHintRestore}</div>
      `;
      tooltip.classList.add('visible');
      positionTooltip(evt);
    });

    g.addEventListener('mousemove', positionTooltip);
    g.addEventListener('mouseleave', () => tooltip.classList.remove('visible'));
    g.addEventListener('click', () => {
      tooltip.classList.remove('visible');
      togglePointById(ptId);
    });
  });

  svg.querySelectorAll('.chart-unknown-marker').forEach((marker) => {
    const sName = marker.getAttribute('data-sample-name') || t.unnamedSample;
    const ux = Number(marker.getAttribute('data-x'));
    const uy = Number(marker.getAttribute('data-y'));
    marker.style.cursor = 'default';
    marker.addEventListener('mouseenter', (evt) => {
      tooltip.innerHTML = `
        <div class="tooltip-title"><span>${sName}</span><span>${t.tooltipUnknownBadge}</span></div>
        <div class="tooltip-row"><span>${t.tooltipMeasuredConc}</span><span>${formatNum(ux, 4)} ${state.xUnit || ''}</span></div>
        <div class="tooltip-row"><span>${t.tooltipFitSignal}</span><span>${formatNum(uy, 4)} ${state.yUnit || ''}</span></div>
      `;
      tooltip.classList.add('visible');
      positionTooltip(evt);
    });
    marker.addEventListener('mousemove', positionTooltip);
    marker.addEventListener('mouseleave', () => tooltip.classList.remove('visible'));
  });
}

function renderChart() {
  els.chartTooltip.classList.remove('visible');
  latestSvg = renderScientificChartSVG(latestFit, {
    lang: state.lang,
    method: state.method,
    xLabel: state.xLabel,
    xUnit: state.xUnit,
    yLabel: state.yLabel,
    yUnit: state.yUnit,
    showCI95: state.showCI95,
    showUnknown: state.showUnknown,
    unknownSummaries: latestSampleSummaries,
  });
  els.chartContainer.innerHTML = latestSvg;
  bindChartInteractions();
}

function recomputeAndRenderResults() {
  const t = T();
  const numericPoints = state.points
    .filter((p) => String(p.x).trim() !== '' && String(p.y).trim() !== '')
    .map((p) => ({
      id: p.id,
      x: Number(p.x),
      y: Number(p.y),
      enabled: p.enabled,
    }));

  const enabledCount = numericPoints.filter((p) => p.enabled).length;
  els.pointsCountTag.textContent =
    enabledCount < numericPoints.length
      ? t.pointsActiveOf(enabledCount, numericPoints.length)
      : t.pointsCount(numericPoints.length);

  latestFit = fitCalibrationCurve(numericPoints, state.model, {
    weighting: state.weighting,
    forceOrigin: state.forceOrigin,
  });

  updateColumnHeaders();
  renderKPIs();
  renderResidualsTable();
  updateUnknownOutputs();
}

function renderAll() {
  renderCalibrationTable();
  renderSampleEditor();
  recomputeAndRenderResults();
}

// ==================== Event Bindings ====================

els.langZh.addEventListener('click', () => setLanguage('zh'));
els.langEn.addEventListener('click', () => setLanguage('en'));

els.btnPresetUvvis.addEventListener('click', () => loadPreset('uvvis'));
els.btnPresetHplc.addEventListener('click', () => loadPreset('hplc'));

els.btnToggleSettings.addEventListener('click', () => {
  const isHidden = els.settingsDrawer.classList.toggle('hidden');
  els.btnToggleSettings.textContent = isHidden
    ? T().btnSettingsOpen
    : T().btnSettingsClose;
});

[
  [els.method, 'method'],
  [els.xLabel, 'xLabel'],
  [els.xUnit, 'xUnit'],
  [els.yLabel, 'yLabel'],
  [els.yUnit, 'yUnit'],
].forEach(([el, key]) => {
  el.addEventListener('input', () => {
    state[key] = el.value;
    if (key === 'method') {
      els.methodPill.textContent = el.value || T().unnamedMethod;
    }
    updateColumnHeaders();
    renderKPIs();
    updateUnknownOutputs();
  });
});

els.sampleName.addEventListener('input', () => {
  const active = getActiveSample();
  if (active) {
    active.name = els.sampleName.value;
    renderSampleTabs();
    updateUnknownOutputs();
  }
});

els.dilution.addEventListener('input', () => {
  const active = getActiveSample();
  if (active) {
    active.dilutionFactor = els.dilution.value;
    updateUnknownOutputs();
  }
});

els.modelLinear.addEventListener('click', () => {
  state.model = 'linear';
  syncControlsFromState();
  recomputeAndRenderResults();
});

els.modelQuadratic.addEventListener('click', () => {
  state.model = 'quadratic';
  syncControlsFromState();
  recomputeAndRenderResults();
});

els.weightNone.addEventListener('click', () => {
  state.weighting = 'none';
  syncControlsFromState();
  recomputeAndRenderResults();
});

els.weight1x.addEventListener('click', () => {
  state.weighting = '1/x';
  syncControlsFromState();
  recomputeAndRenderResults();
});

els.weight1x2.addEventListener('click', () => {
  state.weighting = '1/x2';
  syncControlsFromState();
  recomputeAndRenderResults();
});

els.toggleForceOrigin.addEventListener('change', () => {
  state.forceOrigin = els.toggleForceOrigin.checked;
  recomputeAndRenderResults();
});

els.toggleShowCI95.addEventListener('change', () => {
  state.showCI95 = els.toggleShowCI95.checked;
  renderChart();
});

els.toggleShowUnknown.addEventListener('change', () => {
  state.showUnknown = els.toggleShowUnknown.checked;
  renderChart();
});

document.getElementById('btn-add-row').addEventListener('click', () => {
  state.points.push(makePoint('', '', true));
  renderCalibrationTable();
  const inputs = els.calTbody.querySelectorAll('input[type="number"]');
  if (inputs.length >= 2) inputs[inputs.length - 2].focus();
});

document.getElementById('btn-clear-points').addEventListener('click', () => {
  state.points = [makePoint('', '', true), makePoint('', '', true)];
  renderCalibrationTable();
  recomputeAndRenderResults();
  showToast(T().toastCleared);
});

document.getElementById('btn-toggle-paste').addEventListener('click', () => {
  els.pasteDrawer.classList.toggle('hidden');
  if (!els.pasteDrawer.classList.contains('hidden')) {
    els.pasteTextarea.focus();
  }
});

document.getElementById('btn-cancel-paste').addEventListener('click', () => {
  els.pasteDrawer.classList.add('hidden');
});

document.getElementById('btn-apply-paste').addEventListener('click', () => {
  const parsed = parseCalibrationText(els.pasteTextarea.value);
  if (parsed.points.length === 0) {
    showToast(T().toastNoPasteData);
    return;
  }
  state.points = parsed.points.map((pt) => makePoint(pt.x, pt.y, pt.enabled));
  els.pasteDrawer.classList.add('hidden');
  els.pasteTextarea.value = '';
  renderCalibrationTable();
  recomputeAndRenderResults();
  showToast(T().toastImported(parsed.points.length));
});

document.getElementById('btn-upload-csv').addEventListener('click', () => {
  els.fileCsvInput.value = '';
  els.fileCsvInput.click();
});

els.fileCsvInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const parsed = parseCalibrationText(String(reader.result || ''));
    if (parsed.points.length === 0) {
      showToast(T().toastNoCsvData);
      return;
    }
    state.points = parsed.points.map((pt) => makePoint(pt.x, pt.y, pt.enabled));
    renderCalibrationTable();
    recomputeAndRenderResults();
    showToast(T().toastCsvImported(file.name, parsed.points.length));
  };
  reader.readAsText(file, 'utf-8');
});

document.getElementById('btn-add-sample-group').addEventListener('click', () => {
  const newSample = makeSample(
    `${T().newSamplePrefix}${state.samples.length + 1}`,
    '1',
    ['', '']
  );
  state.samples.push(newSample);
  state.activeSampleId = newSample.id;
  renderSampleEditor();
  updateUnknownOutputs();
  els.sampleName.focus();
});

document.getElementById('btn-add-replicate').addEventListener('click', () => {
  const active = getActiveSample();
  if (!active) return;
  active.signals.push('');
  renderSampleEditor();
  updateUnknownOutputs();
  const inputs = els.sampleTbody.querySelectorAll('input[type="number"]');
  if (inputs.length > 0) inputs[inputs.length - 1].focus();
});

document.getElementById('btn-copy-summary').addEventListener('click', async () => {
  const t = T();
  if (!latestFit || !latestFit.ok) {
    showToast(t.toastNoCopy);
    return;
  }
  const unit = state.xUnit ? ` ${state.xUnit}` : '';
  const summary = [
    `${state.method || 'ChemCurve'}`,
    `${t.rptEq}: ${formatEquation(latestFit)} (${els.kpiModelBadge.textContent})`,
    `R² = ${formatNum(latestFit.r2, 5)}, r = ${formatNum(latestFit.r, 5)}, s(y/x) = ${formatNum(latestFit.syx, 5)}`,
    `LOD = ${formatNum(latestFit.lod, 4)}${unit}, LOQ = ${formatNum(latestFit.loq, 4)}${unit}`,
  ].join('\n');
  try {
    await navigator.clipboard.writeText(summary);
    showToast(t.toastCopied);
  } catch {
    showToast(t.toastCopyFail);
  }
});

// Exports
document.getElementById('btn-export-svg').addEventListener('click', () => {
  if (!latestFit || !latestFit.ok) {
    showToast(T().toastNoChart);
    return;
  }
  downloadSVG(latestSvg, 'chemcurve-calibration.svg');
  showToast(T().toastSvgDone);
});

document.getElementById('btn-export-png').addEventListener('click', async () => {
  if (!latestFit || !latestFit.ok) {
    showToast(T().toastNoChart);
    return;
  }
  try {
    await downloadPNG(latestSvg, 'chemcurve-calibration-3x.png', 3);
    showToast(T().toastPngDone);
  } catch {
    showToast(T().toastPngFail);
  }
});

document.getElementById('btn-export-csv').addEventListener('click', () => {
  const csv = buildCSVReport(state, latestFit, latestSampleSummaries);
  downloadTextFile(csv, 'chemcurve-report.csv', 'text/csv;charset=utf-8');
  showToast(T().toastCsvDone);
});

document.getElementById('btn-export-md').addEventListener('click', () => {
  const md = buildMarkdownReport(state, latestFit, latestSampleSummaries);
  downloadTextFile(md, 'chemcurve-report.md', 'text/markdown;charset=utf-8');
  showToast(T().toastMdDone);
});

// Boot
applyStaticI18n();
loadPreset('uvvis', true);
