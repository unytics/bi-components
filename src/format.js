// Value formatting helpers shared by the components. Pure functions (browser + Node).

// Numbers follow `variables.locale`, else the language of the page (<html lang>), else English
const locale = () => globalThis.dashboard?.variables?.locale || globalThis.document?.documentElement?.lang || 'en-US';

export const NAMED_FORMATS = ['eur', 'pct', 'int', 'dec'];

// How a <data-table> draws the cells of a column, after its number format: format="revenue:eur:bar"
export const CELL_FORMATS = ['bar', 'heatmap', 'delta'];

// How a chart draws a measure, after its number format: format="margin_rate:pct:line:right"
// (line: a line over the bars; right: on a second value axis, on the right)
export const SERIES_STYLES = ['line', 'right'];

const DRAWING = [...CELL_FORMATS, ...SERIES_STYLES];

// The `format` attribute of a chart or a table: one format for every measure, one per measure or column, or both.
//   "eur"                               -> { shared: "eur", entries: [] }
//   "eur, margin_rate:pct:line:right"   -> { shared: "eur", entries: [{ column: "margin_rate", format: "pct", draw: ["right", "line"], cell: null }] }
//   "revenue:eur:bar, growth:pct:delta" -> two entries, whose `cell` is "bar" and "delta"
// Each entry is read from the end: a drawing word (bar, heatmap, delta, line, right) is how the column is drawn,
// any other word the number format, in any order; what is left is the column, which may hold a ":". An unknown
// word is taken as a number format, which then writes the number as it is: the validator reports it. A part
// without ":" is the format of every measure.
export function parseFormat(raw) {
  const entries = [];
  let shared = null;
  for (const part of String(raw ?? '').split(',')) {
    if (!part.includes(':')) {
      shared = part.trim() || shared;
      continue;
    }
    const words = part.split(':').map((word) => word.trim());
    let format = null;
    const draw = [];
    while (words.length > 1) {
      const last = words[words.length - 1];
      const lower = last.toLowerCase();
      if (last === '') {
        words.pop();  // revenue::bar
      }
      else if (DRAWING.includes(lower) && !draw.includes(lower)) {
        draw.push(lower);
        words.pop();
      }
      else if (format === null) {
        format = last;
        words.pop();
      }
      else {
        break;
      }
    }
    const column = words.join(':').trim();
    if (column && (format !== null || draw.length)) {
      entries.push({ column, format, draw, cell: draw.find((word) => CELL_FORMATS.includes(word)) ?? null });
    }
  }
  return { shared, entries };
}

// "revenue:eur, margin_rate:pct:line" -> { revenue: "eur", margin_rate: "pct" }. The drawing words are left out.
export function parseFormats(raw) {
  return Object.fromEntries(parseFormat(raw).entries.filter((entry) => entry.format !== null).map((entry) => [entry.column, entry.format]));
}

function numberOptions(format, value, compact) {
  const extra = compact ? { notation: 'compact', maximumFractionDigits: 1 } : {};
  switch (format) {
    case 'eur':
      return { style: 'currency', currency: 'EUR', maximumFractionDigits: Math.abs(value) >= 1000 ? 0 : 2, ...extra };
    case 'pct':
      return { style: 'percent', maximumFractionDigits: 1 };
    case 'int':
      return { maximumFractionDigits: 0, ...extra };
    case 'dec':
      return { minimumFractionDigits: compact ? 0 : 2, maximumFractionDigits: 2, ...extra };
    default:
      return { maximumFractionDigits: Number.isInteger(value) ? 0 : 2, ...extra };
  }
}

// Formats a value for display. `format` is one of eur | pct | int | dec (or empty).
export function formatValue(value, format, { compact = false } = {}) {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  if (value instanceof Date) {
    return value.toISOString().replace('T00:00:00.000Z', '');
  }
  if (typeof value === 'bigint') {
    value = Number(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return '—';
    }
    if (!format && !compact && Number.isInteger(value)) {
      // Historical v1 rendering of raw integers: 1,234,567
      return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }
    return new Intl.NumberFormat(locale(), numberOptions(format, value, compact)).format(value);
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

// 0.042 -> "+4,2 %"
export function formatDelta(ratio) {
  return new Intl.NumberFormat(locale(), { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(ratio);
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

export function slugify(text) {
  return text.replace(/[^\w ]+/g, '').replace(' ', '_');
}

export function titleify(text) {
  return text.replace(/[^\w ]+/g, ' ').toLowerCase().split(' ').map((word) => word.charAt(0).toUpperCase() + word.substring(1)).join(' ');
}

// Variation between a value and its comparison value, read from the first row of a result.
// `meta.comparisons[metric]` names the column holding the comparison value (previous period);
// a `<metric>_variation` column (already a ratio) is also understood.
export function readDelta(row, meta, metric) {
  if (!row) {
    return null;
  }
  const variation = row[`${metric}_variation`];
  if (typeof variation === 'number' && Number.isFinite(variation)) {
    return variation;
  }
  const column = meta?.comparisons?.[metric];
  const previous = column ? row[column] : undefined;
  const value = row[metric];
  if (typeof previous !== 'number' || typeof value !== 'number' || previous === 0) {
    return null;
  }
  return (value - previous) / Math.abs(previous);
}
