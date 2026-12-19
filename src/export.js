// What a component gives when its `download` button is clicked: a CSV or an Excel file of its rows, a PNG of
// its chart. `toCsv`, `toTable`, `sanitizeCsv`, `fileName` and `pngBytes` are pure (browser + Node). `saveFile`
// needs a document.
//
// A component never saves a file itself: it calls `dashboard.download({ name, type, content })`, and the
// connector decides. In a page it is `saveFile`. In a sandboxed frame the file goes to the Host, which checks
// it first (host-bridge.js).

import { DATE, answerColumn, labelKey, previousColumn, variationColumn } from './answer.js';
import { columnLabel } from './format.js';
import { msg } from './i18n_core.js';
import { displayName } from './query_spec.js';
import { toXlsx } from './xlsx.js';

export const CSV = 'text/csv';
export const PNG = 'image/png';
// The content of an Excel download is the table as JSON, { columns, rows }: whoever saves builds the file
// (in a sandboxed frame, the Host: it never takes a ZIP from the frame)
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// The outputs of a page (src/outputs/): a card as JSON, an email as a message the Host builds (host-bridge.js)
export const JSON_TYPE = 'application/json';
export const EML = 'message/rfc822';
export const EXTENSIONS = { [CSV]: 'csv', [PNG]: 'png', [XLSX]: 'xlsx', [JSON_TYPE]: 'json', [EML]: 'eml' };

// A text cell starting with one of these is run as a formula by a spreadsheet: `=HYPERLINK(...)` in the
// data would send the row it sits in to another server when the file is opened (CSV injection).
const FORMULA = /^[=+\-@\t\r]/;
// A number as toCsv writes it (-12, 1.5e-7): a spreadsheet reads it as a number, never as a formula
const NUMBER = /^-?\d+(\.\d+)?(e[-+]?\d+)?$/i;

// The apostrophe makes a text of what a spreadsheet would run
const guard = (cell) => (FORMULA.test(cell) ? `'${cell}` : cell);
const quote = (cell) => (/[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell);
const MIDNIGHT = /^(\d{4}-\d{2}-\d{2})T00:00:00(\.0+)?Z?$/;

function text(value) {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';  // raw: 1234.5, and -12 stays a number
  }
  if (typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().replace(MIDNIGHT, '$1');
  }
  return quote(guard(typeof value === 'object' ? JSON.stringify(value) : String(value).replace(MIDNIGHT, '$1')));
}

// The headers an answer gives its columns: { column: label }, from the `label` of each entry of its `columns`
export function answerLabels(answer) {
  const columns = Array.isArray(answer?.columns) ? answer.columns : [];
  return Object.fromEntries(columns.filter((column) => column?.name && column.label).map((column) => [column.name, column.label]));
}

const names = (value) => (Array.isArray(value) ? value : value === null || value === undefined || value === '' ? [] : [value]);
const isComparison = (column) => column?.role === 'previous' || column?.role === 'variation';

// The columns of a download, in the order the component shows them: the periods of a time series (`date`, contract
// 2), the dimensions, the attributes, the breakdown, then each measure followed by the columns of its comparison
// (the period compared with, then its variation) that the rows hold. A named query names no column: the ones its
// answer describes, in their order, each comparison after its measure.
// The names come from the query rather than from the order of `columns`: a table shows them in that order, the
// answer may describe more than the component shows, and it lists the comparisons after every measure.
export function exportColumns(answer, spec = {}) {
  const rows = Array.isArray(answer?.rows) ? answer.rows : [];
  const held = (name) => rows.some((row) => row && Object.hasOwn(row, name));
  const declared = [...names(spec?.dimensions), ...names(spec?.attributes), ...names(spec?.breakdown), ...names(spec?.measures)];
  const keys = declared.length
    ? declared
    : (Array.isArray(answer?.columns) ? answer.columns : []).filter((column) => column?.name && !isComparison(column)).map((column) => column.name);
  const time = labelKey(spec) === DATE && (held(DATE) || answerColumn(answer, DATE)) ? [DATE] : [];
  const compared = (name) => [previousColumn(answer, name), variationColumn(answer, name)].filter((column) => column && held(column));
  const columns = [...time, ...keys].flatMap((name) => [name, ...compared(name)]);
  return columns.filter((name, index) => columns.indexOf(name) === index);
}

// The headers of a download: the labels of the answer (answerLabels); the periods of a time series without one read
// as their grain, as on the chart ("Day"); a comparison without one, as its measure and what it is ("Revenue
// (Previous period)", as the sheets of the outputs write it).
export function exportLabels(answer, spec = {}, { lang } = {}) {
  const labels = answerLabels(answer);
  if (labelKey(spec) === DATE && !labels[DATE]) {
    labels[DATE] = columnLabel(answer, DATE, { spec, lang });
  }
  for (const column of Array.isArray(answer?.columns) ? answer.columns : []) {
    if (isComparison(column) && column.name && !column.label && column.of) {
      const word = msg(column.role === 'previous' ? 'chart.comparison' : 'output.change', {}, lang);
      labels[column.name] = `${columnLabel(answer, column.of)} (${word})`;
    }
  }
  return labels;
}

// rows: [{ column: value }], columns: the keys to write, in order.
// labels: { column: header }, as answerLabels gives them; else the alias of the column, or its name.
// Starts with a byte order mark, so that Excel reads the accents.
export function toCsv(rows, columns, { labels = {} } = {}) {
  const lines = [
    columns.map((column) => text(String(labels?.[column] || displayName(column)))),
    ...(rows || []).map((row) => columns.map((column) => text(row?.[column]))),
  ];
  return `﻿${lines.map((cells) => cells.join(',')).join('\r\n')}\r\n`;
}

// A value as JSON can carry it to toXlsx: numbers, booleans and texts as they are, a date as "YYYY-MM-DD"
// (or its ISO time), anything else as a text
function tableValue(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'bigint') {
    return Number.isSafeInteger(Number(value)) ? Number(value) : String(value);
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().replace(MIDNIGHT, '$1');
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value).replace(MIDNIGHT, '$1');
}

// The content of an Excel download: the table as JSON, { columns: [{ key, label, format }], rows }.
// Same columns and headers as toCsv; `formats` gives the number format of a column (eur, pct, int, dec, or a
// spreadsheet pattern), by its name or its alias.
export function toTable(rows, columns, { labels = {}, formats = {} } = {}) {
  return JSON.stringify({
    columns: columns.map((column) => {
      const format = formats?.[column] ?? formats?.[displayName(column)];
      return { key: column, label: String(labels?.[column] || displayName(column)), ...(typeof format === 'string' && format ? { format } : {}) };
    }),
    rows: (rows || []).map((row) => Object.fromEntries(columns.map((column) => [column, tableValue(row?.[column])]))),
  });
}

// The same protection, on a CSV written by someone else: the Host of a sandbox cannot trust the frame to have
// used toCsv. Each cell is read (quotes, doubled quotes, commas and line breaks inside quotes), and a cell a
// spreadsheet would run gets its apostrophe, unless it is a number. A file written by toCsv comes out as it
// went in. A quote left open takes the rest of the file as its cell: it is protected all the same.
export function sanitizeCsv(content) {
  const source = String(content);
  const bom = source.startsWith('﻿') ? '﻿' : '';
  const separator = /[,\r\n]/g;
  const out = [];
  let index = bom.length;
  for (;;) {
    // One cell: a quoted part (a doubled quote is a quote), then up to the next comma or line break
    let cell = '';
    if (source[index] === '"') {
      index += 1;
      for (;;) {
        const close = source.indexOf('"', index);
        if (close < 0) {
          cell += source.slice(index);
          index = source.length;
          break;
        }
        cell += source.slice(index, close);
        index = close + 1;
        if (source[index] !== '"') {
          break;
        }
        cell += '"';
        index += 1;
      }
    }
    separator.lastIndex = index;
    const next = separator.exec(source);
    const stop = next ? next.index : source.length;
    cell += source.slice(index, stop);
    index = stop;
    out.push(quote(NUMBER.test(cell) ? cell : guard(cell)));
    if (index >= source.length) {
      break;
    }
    const mark = source.startsWith('\r\n', index) ? '\r\n' : source[index];
    out.push(mark);
    index += mark.length;
    if (index >= source.length && mark !== ',') {
      break;  // the line break that ends the file
    }
  }
  return bom + out.join('');
}

// Names Windows keeps for its devices, whatever the extension: "con.csv" cannot be saved as such
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/;

// "Revenue by région (2026)", "csv" -> "revenue-by-région-2026.csv"
// Letters, digits, "-" and "_" only, 80 characters at most: no path, no second extension, no control or
// invisible character, no name of a device, whoever wrote `text`.
export function fileName(text, extension) {
  const cleaned = String(text ?? '').normalize('NFKC').toLowerCase()
    // (some letters draw nothing, as the Hangul fillers: a name made of them would look empty)
    .replace(/[^\p{L}\p{N}_-]+|\p{Default_Ignorable_Code_Point}+/gu, '-')
    .replace(/-{2,}/g, '-');
  // Cut by character, not by UTF-16 unit: half of a pair is not a character
  const base = Array.from(cleaned).slice(0, 80).join('').replace(/^-+|-+$/g, '');
  const suffix = String(extension ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
  return `${!base || RESERVED.test(base) ? `export${base ? `-${base}` : ''}` : base}${suffix ? `.${suffix}` : ''}`;
}

const PNG_URL = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/;
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, null, null, null, null, 0x49, 0x48, 0x44, 0x52];  // signature, then the IHDR chunk

// The bytes of a `data:image/png;base64,` address, or null when it is anything else: another type, text
// that is not base64, or bytes that are not those of a PNG image.
export function pngBytes(dataUrl) {
  const encoded = typeof dataUrl === 'string' ? dataUrl.match(PNG_URL)?.[1] : null;
  if (!encoded) {
    return null;
  }
  let binary;
  try {
    binary = atob(encoded);
  }
  catch {
    return null;
  }
  if (PNG_START.some((byte, index) => byte !== null && binary.charCodeAt(index) !== byte)) {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

// Saves a file from the page: a Blob, a link with `download`, a click.
// `content` is a string: the text of the file, for a PNG the data URL of the image, for an Excel file the
// table as JSON (toTable), which is built here. Returns a promise: an Excel file takes a moment to compress.
export async function saveFile({ name, type, content }, doc = globalThis.document) {
  let bytes = null;
  if (content instanceof Uint8Array) {
    bytes = content;  // a file already built (an email, by the Host; an output of the page)
  }
  else if (type === PNG) {
    bytes = pngBytes(content);
    if (!bytes) {
      throw new Error('Not a PNG image');
    }
  }
  else if (type === XLSX) {
    bytes = await toXlsx(typeof content === 'string' ? JSON.parse(content) : content);
  }
  const blob = new Blob([bytes || String(content)], { type: bytes ? type : `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = doc.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  doc.body.append(link);
  link.click();
  link.remove();
  // The browser reads the address after the click: it is freed later
  const timer = setTimeout(() => URL.revokeObjectURL(url), 30000);
  timer.unref?.();  // (Node, in the tests)
}
