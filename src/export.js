// What a component gives when its `download` button is clicked: a CSV of its rows, a PNG of its chart.
// `toCsv`, `sanitizeCsv`, `fileName` and `pngBytes` are pure (browser + Node). `saveFile` needs a document.
//
// A component never saves a file itself: it calls `dashboard.download({ name, type, content })`, and the
// connector decides. In a page it is `saveFile`. In a sandboxed frame the file goes to the Host, which checks
// it first (host-bridge.js).

import { displayName } from './query_spec.js';

export const CSV = 'text/csv';
export const PNG = 'image/png';
export const EXTENSIONS = { [CSV]: 'csv', [PNG]: 'png' };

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

// rows: [{ column: value }], columns: the keys to write, in order.
// labels: { column: header }, as `meta.labels` of an answer; else the alias of the column, or its name.
// Starts with a byte order mark, so that Excel reads the accents.
export function toCsv(rows, columns, { labels = {} } = {}) {
  const lines = [
    columns.map((column) => text(String(labels?.[column] || displayName(column)))),
    ...(rows || []).map((row) => columns.map((column) => text(row?.[column]))),
  ];
  return `﻿${lines.map((cells) => cells.join(',')).join('\r\n')}\r\n`;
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
  const base = [...cleaned].slice(0, 80).join('').replace(/^-+|-+$/g, '');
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
// `content` is a string: the text of the file, or for a PNG the data URL of the image.
export function saveFile({ name, type, content }, doc = globalThis.document) {
  const bytes = type === PNG ? pngBytes(content) : null;
  if (type === PNG && !bytes) {
    throw new Error('Not a PNG image');
  }
  const blob = new Blob([bytes || String(content)], { type: bytes ? PNG : `${type};charset=utf-8` });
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
