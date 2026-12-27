/**
 * Realistic Analytical Chemistry Calibration Curve Presets (Bilingual ZH/EN, Multi-sample)
 */

export const PRESETS = {
  uvvis: {
    id: 'uvvis',
    shortName: 'UV-Vis 测铁标曲',
    method: '邻二氮菲分光光度法 (UV-Vis, λ = 510 nm, 1 cm 比色皿)',
    xLabel: 'Fe²⁺ 浓度',
    xUnit: 'mg/L',
    yLabel: '吸光度',
    yUnit: 'Abs',
    en: {
      shortName: 'UV-Vis Fe²⁺ Assay',
      method: '1,10-Phenanthroline Spectrophotometry (UV-Vis, λ = 510 nm, 1 cm)',
      xLabel: 'Fe²⁺ Concentration',
      yLabel: 'Absorbance',
      sampleNames: ['Cooling Water #A-03', 'QC Spike #QC-01'],
    },
    model: 'linear',
    weighting: 'none',
    forceOrigin: false,
    points: [
      { x: 0.0, y: 0.003, enabled: true },
      { x: 0.5, y: 0.104, enabled: true },
      { x: 1.0, y: 0.197, enabled: true },
      { x: 2.0, y: 0.398, enabled: true },
      { x: 3.0, y: 0.588, enabled: true },
      { x: 4.0, y: 0.789, enabled: true },
      { x: 5.0, y: 0.980, enabled: true },
    ],
    samples: [
      {
        name: '工业循环水样 #A-03',
        dilutionFactor: '5',
        signals: ['0.452', '0.456', '0.449'],
      },
      {
        name: '质控参考样 QC-01',
        dilutionFactor: '2',
        signals: ['0.591', '0.587', '0.594'],
      },
    ],
  },
  hplc: {
    id: 'hplc',
    shortName: 'HPLC 咖啡因标曲',
    method: '反相高效液相色谱 (RP-HPLC, C18, 272 nm, 进样 10 μL)',
    xLabel: '咖啡因浓度',
    xUnit: 'μg/mL',
    yLabel: '峰面积',
    yUnit: 'mAU·s',
    en: {
      shortName: 'HPLC Caffeine Assay',
      method: 'Reversed-Phase HPLC (C18, 272 nm, 10 μL Injection)',
      xLabel: 'Caffeine Concentration',
      yLabel: 'Peak Area',
      sampleNames: ['Green Tea Extract #T-12', 'Oolong Tea Extract #T-15'],
    },
    model: 'linear',
    weighting: '1/x',
    forceOrigin: false,
    points: [
      { x: 1.0, y: 48.2, enabled: true },
      { x: 5.0, y: 241.5, enabled: true },
      { x: 10.0, y: 485.1, enabled: true },
      { x: 25.0, y: 1210.4, enabled: true },
      { x: 50.0, y: 2418.9, enabled: true },
      { x: 100.0, y: 4825.6, enabled: true },
      { x: 200.0, y: 9598.4, enabled: true },
    ],
    samples: [
      {
        name: '绿茶提取液 #T-12',
        dilutionFactor: '10',
        signals: ['1842.5', '1856.1', '1839.8'],
      },
      {
        name: '乌龙茶提取液 #T-15',
        dilutionFactor: '5',
        signals: ['1124.2', '1118.6', '1131.0'],
      },
    ],
  },
};
