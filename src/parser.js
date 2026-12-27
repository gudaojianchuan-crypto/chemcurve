/**
 * ChemCurve Data Parser
 * Parses pasted Excel (TSV), CSV, semicolon-delimited, or whitespace-delimited tables
 * into calibration point arrays { x, y, enabled }.
 */

/**
 * Parse raw tabular text (CSV / TSV / space-separated) into calibration points.
 * Automatically detects and skips header rows if the first row contains non-numeric text.
 *
 * @param {string} rawText
 * @returns {{ points: Array<{x: number, y: number, enabled: boolean}>, skippedRows: number, detectedHeaders: [string, string] | null }}
 */
export function parseCalibrationText(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return { points: [], skippedRows: 0, detectedHeaders: null };
  }

  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  if (lines.length === 0) {
    return { points: [], skippedRows: 0, detectedHeaders: null };
  }

  const points = [];
  let skippedRows = 0;
  let detectedHeaders = null;

  const splitLine = (line) => {
    if (line.includes('\t')) {
      return line.split('\t').map((s) => s.trim().replace(/^["']|["']$/g, ''));
    }
    if (line.includes(',')) {
      return line.split(',').map((s) => s.trim().replace(/^["']|["']$/g, ''));
    }
    if (line.includes(';')) {
      return line.split(';').map((s) => s.trim().replace(/^["']|["']$/g, ''));
    }
    return line.split(/\s+/).map((s) => s.trim().replace(/^["']|["']$/g, ''));
  };

  for (let i = 0; i < lines.length; i++) {
    const cols = splitLine(lines[i]).filter((c) => c !== '');
    if (cols.length < 2) {
      skippedRows++;
      continue;
    }

    const x = Number(cols[0]);
    const y = Number(cols[1]);

    if (Number.isFinite(x) && Number.isFinite(y)) {
      let enabled = true;
      if (cols.length >= 3) {
        const flag = cols[2].toLowerCase();
        if (flag === 'false' || flag === '0' || flag === 'no' || flag === 'excluded') {
          enabled = false;
        }
      }
      points.push({ x, y, enabled });
    } else {
      if (i === 0 && points.length === 0) {
        detectedHeaders = [cols[0], cols[1]];
      } else {
        skippedRows++;
      }
    }
  }

  return { points, skippedRows, detectedHeaders };
}

/**
 * Parse a string of parallel signal values separated by newline, comma, semicolon, tab, or space.
 *
 * @param {string} rawText
 * @returns {number[]}
 */
export function parseSignalList(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  return rawText
    .split(/[\n\r,;\t\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => Number(s))
    .filter((n) => Number.isFinite(n));
}
