import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseCalibrationText, parseSignalList } from '../src/parser.js';

describe('parseCalibrationText', () => {
  it('parses CSV with header row', () => {
    const csv = `Concentration (mg/L),Absorbance (Abs)
0.0,0.002
1.0,0.198
2.0,0.395`;
    const res = parseCalibrationText(csv);
    assert.deepEqual(res.detectedHeaders, ['Concentration (mg/L)', 'Absorbance (Abs)']);
    assert.equal(res.points.length, 3);
    assert.equal(res.points[1].x, 1.0);
    assert.equal(res.points[1].y, 0.198);
    assert.equal(res.skippedRows, 0);
  });

  it('parses Excel TSV paste with CRLF and optional enabled column', () => {
    const tsv = '0\t0.001\ttrue\r\n1\t0.201\tfalse\r\n2\t0.402\t1\r\n';
    const res = parseCalibrationText(tsv);
    assert.equal(res.points.length, 3);
    assert.equal(res.points[0].enabled, true);
    assert.equal(res.points[1].enabled, false);
    assert.equal(res.points[2].enabled, true);
  });

  it('parses whitespace-separated rows and skips comments/blank lines', () => {
    const text = `
      # UV-Vis test
      0.5   0.105
      1.5   0.312
      bad_row_only_one_col
      2.5   0.520
    `;
    const res = parseCalibrationText(text);
    assert.equal(res.points.length, 3);
    assert.equal(res.skippedRows, 1);
  });
});

describe('parseSignalList', () => {
  it('parses comma, newline, and space separated replicates', () => {
    const vals = parseSignalList('0.452, 0.456\n0.449\t0.451');
    assert.deepEqual(vals, [0.452, 0.456, 0.449, 0.451]);
  });
});
