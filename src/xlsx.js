// An Excel file (.xlsx) of one sheet, written without any library. Pure module: browser and Node 18+.
//
// An .xlsx file is a ZIP of a few XML files. This writer only ever writes values: a text cell is an inline
// string, and no cell has a formula (an <f> element), so "=1+1" in the data stays a text, with no apostrophe.
//
//   const bytes = await toXlsx({ columns: [{ key: 'revenue', label: 'Revenue', format: 'eur' }], rows });

import { currencyOf } from './format.js';

// Excel's limits: a sheet has 1,048,576 rows (one is the header) and 16,384 columns, a cell 32,767 characters
export const MAX_ROWS = 1048575;
export const MAX_COLUMNS = 16384;
export const MAX_CELL_TEXT = 32767;

// The number formats of the components, as Excel writes them
const NAMED = {
  eur: '#,##0.00 "€"',
  pct: '0.0%',
  int: '#,##0',
  dec: '#,##0.00',
};
// A currency (usd, currency:GBP): its symbol when it says one currency only, else its code, and its digits
const SYMBOLS = { EUR: '€', USD: '$', GBP: '£', JPY: '¥', CHF: 'CHF' };
function currencyPattern(code) {
  let digits = 2;
  try {
    digits = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits;
  }
  catch {
    // (a runtime without the data of this currency: two digits)
  }
  return `#,##0${digits ? `.${'0'.repeat(digits)}` : ''} "${SYMBOLS[code] || code}"`;
}
const DATE_FORMAT = 'yyyy-mm-dd';
const DATE_TIME_FORMAT = 'yyyy-mm-dd hh:mm:ss';

// A spreadsheet pattern given to a key figure ('#,##0', '$#,##0.0,"k"'), used as it is. A pattern Excel
// cannot read makes it "repair" the file: only a pattern with a digit placeholder and closed quotes is kept.
export function numberFormat(format) {
  if (typeof format !== 'string' || !format) {
    return null;
  }
  if (Object.hasOwn(NAMED, format)) {
    return NAMED[format];
  }
  const currency = currencyOf(format);
  if (currency) {
    return currencyPattern(currency);
  }
  const ok = format.length <= 100 && /[0#?]/.test(format) && (format.match(/"/g) || []).length % 2 === 0
    && !/[\u0000-\u001f\u007f]/.test(format);
  return ok ? format : null;
}

// Characters XML 1.0 does not allow (control characters, lone halves of a pair) are left out
const INVALID_XML = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu;
const xml = (text) => String(text).replace(INVALID_XML, '').replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
// Excel reads "_x0041_" in a text as the character it codes: "_x" is written "_x005F_x" to stay as it is
const cellText = (text) => xml(Array.from(String(text)).slice(0, MAX_CELL_TEXT).join('').replace(/_x([0-9A-Fa-f]{4})_/g, '_x005F_x$1_'));

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?Z?$/;
const MIDNIGHT = /[T ]00:00(:00(\.0+)?)?Z?$/;
const EPOCH = 25569;  // 1970-01-01 as an Excel date (days since 1899-12-30)

// "2026-03-15" -> 46096, "2026-03-15T12:00:00Z" -> 46096.5. null for anything else.
export function excelDate(text) {
  const match = String(text).match(DATE) || String(text).match(DATE_TIME);
  if (!match) {
    return null;
  }
  const [, year, month, day, hours = 0, minutes = 0, seconds = 0, fraction = '0'] = match;
  const time = Date.UTC(+year, +month - 1, +day, +hours, +minutes, +seconds, Math.round(Number(`0.${fraction}`) * 1000));
  // (Date.UTC accepts the 31st of February: the date must read back as it was written)
  const back = new Date(time);
  if (Number.isNaN(time) || back.getUTCFullYear() !== +year || back.getUTCMonth() !== +month - 1 || back.getUTCDate() !== +day || +year < 1900) {
    return null;
  }
  return time / 86400000 + EPOCH;
}

// What a cell holds: { type: 'n' | 'b' | 's' | 'd' | 't', value }, or null for an empty cell
function cellOf(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'bigint') {
    value = Number.isSafeInteger(Number(value)) ? Number(value) : String(value);
  }
  if (value instanceof Date) {
    value = Number.isNaN(value.getTime()) ? null : value.toISOString();
    if (value === null) {
      return null;
    }
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? { type: 'n', value } : null;
  }
  if (typeof value === 'boolean') {
    return { type: 'b', value };
  }
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  const date = excelDate(text);
  if (date !== null) {
    // (a time of midnight is a day: DuckDB gives a DATE column as "2026-03-15T00:00:00.000Z")
    return { type: DATE.test(text) || MIDNIGHT.test(text) ? 'd' : 't', value: date };
  }
  return { type: 's', value: text };
}

// 0 -> A, 25 -> Z, 26 -> AA
function columnName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

const own = (row, key) => (row && typeof row === 'object' && Object.hasOwn(row, key) ? row[key] : null);

function sheetXml(columns, rows, styleOf) {
  const widths = columns.map((column) => Math.min(60, Math.max(8, Array.from(String(column.label)).length + 2)));
  const lines = [];
  // The header: bold (style 1)
  lines.push(`<row r="1">${columns.map((column, index) => `<c r="${columnName(index)}1" t="inlineStr" s="1"><is><t xml:space="preserve">${cellText(column.label)}</t></is></c>`).join('')}</row>`);
  rows.forEach((row, rowIndex) => {
    const r = rowIndex + 2;
    const cells = [];
    columns.forEach((column, index) => {
      const cell = cellOf(own(row, column.key));
      if (!cell) {
        return;
      }
      const ref = `${columnName(index)}${r}`;
      let length;
      if (cell.type === 'n') {
        const style = styleOf(column.format);
        cells.push(`<c r="${ref}"${style ? ` s="${style}"` : ''}><v>${cell.value}</v></c>`);
        length = String(cell.value).length + 3;
      }
      else if (cell.type === 'b') {
        cells.push(`<c r="${ref}" t="b"><v>${cell.value ? 1 : 0}</v></c>`);
        length = 5;
      }
      else if (cell.type === 'd' || cell.type === 't') {
        cells.push(`<c r="${ref}" s="${styleOf(cell.type === 'd' ? DATE_FORMAT : DATE_TIME_FORMAT)}"><v>${cell.value}</v></c>`);
        length = cell.type === 'd' ? 10 : 19;
      }
      else {
        cells.push(`<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${cellText(cell.value)}</t></is></c>`);
        length = Math.max(...cell.value.split('\n').map((part) => Array.from(part).length));
      }
      widths[index] = Math.min(60, Math.max(widths[index], length + 1));
    });
    lines.push(`<row r="${r}">${cells.join('')}</row>`);
  });
  const last = `${columnName(Math.max(columns.length, 1) - 1)}${rows.length + 1}`;
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    `<dimension ref="A1:${last}"/>`,
    // The first row stays in view when the sheet scrolls
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    '<sheetFormatPr defaultRowHeight="15"/>',
    columns.length ? `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>` : '',
    `<sheetData>${lines.join('')}</sheetData>`,
    '</worksheet>',
  ].join('');
}

function stylesXml(formats) {
  // Style 0: default; 1: the header (bold); then one per number format, from id 164 (the first free one)
  const numFmts = formats.map((code, index) => `<numFmt numFmtId="${164 + index}" formatCode="${xml(code)}"/>`).join('');
  const xfs = formats.map((code, index) => `<xf numFmtId="${164 + index}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('');
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    formats.length ? `<numFmts count="${formats.length}">${numFmts}</numFmts>` : '',
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>',
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>',
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>',
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    `<cellXfs count="${2 + formats.length}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>${xfs}</cellXfs>`,
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
    '</styleSheet>',
  ].join('');
}

// The name of a sheet: 31 characters at most, none of []:*?/\
function sheetName(name) {
  const cleaned = Array.from(String(name ?? '').replace(INVALID_XML, '').replace(/[[\]:*?/\\]/g, ' ').trim()).slice(0, 31).join('').replace(/^'+|'+$/g, '').trim();
  return cleaned || 'Sheet1';
}

// Names of sheets, cleaned and made unique ("Countries", "Countries 2"), 31 characters each
export function uniqueSheetNames(names) {
  const used = new Set();
  return names.map((name, index) => {
    const base = sheetName(name ?? `Sheet${index + 1}`);
    let out = base;
    for (let n = 2; used.has(out.toLowerCase()); n += 1) {
      out = `${Array.from(base).slice(0, 31 - String(n).length - 1).join('').trim()} ${n}`;
    }
    used.add(out.toLowerCase());
    return out;
  });
}

// The XML files of the workbook, by their path in the ZIP.
// One sheet: { columns, rows, sheet }. Several: { sheets: [{ name, columns, rows }] }, in order.
export function xlsxFiles({ columns = [], rows = [], sheet, sheets } = {}) {
  const list = Array.isArray(sheets) ? sheets : [{ name: sheet, columns, rows }];
  if (!list.length) {
    throw new Error('An Excel file needs at least one sheet');
  }
  const formats = [];
  const styleOf = (code) => {
    if (!code) {
      return 0;
    }
    if (!formats.includes(code)) {
      formats.push(code);
    }
    return 2 + formats.indexOf(code);
  };
  const names = uniqueSheetNames(list.map((one) => one?.name));
  const sheetTexts = list.map((one) => {
    const oneColumns = one?.columns ?? [];
    const oneRows = one?.rows ?? [];
    if (!Array.isArray(oneColumns) || !Array.isArray(oneRows)) {
      throw new Error('toXlsx needs { columns, rows }, two lists');
    }
    if (oneColumns.length > MAX_COLUMNS || oneRows.length > MAX_ROWS) {
      throw new Error(`An Excel sheet has ${MAX_ROWS + 1} rows and ${MAX_COLUMNS} columns at most`);
    }
    const cleanColumns = oneColumns.map((column) => ({
      key: String(column?.key ?? ''),
      label: String(column?.label ?? column?.key ?? ''),
      format: numberFormat(column?.format),
    }));
    return sheetXml(cleanColumns, oneRows, styleOf);
  });
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const overrides = sheetTexts.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  const files = {
    '[Content_Types].xml': `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((name, index) => `<sheet name="${xml(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': stylesXml(formats),
  };
  sheetTexts.forEach((text, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = text;
  });
  return files;
}


// ---- ZIP ----

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// Deflate (raw), with the compression of the browser or of Node; null when there is none: the file is stored
async function deflate(bytes) {
  if (typeof CompressionStream !== 'function') {
    return null;
  }
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  catch {
    return null;
  }
}

// A ZIP of { path: text }: local headers, then the central directory
export async function zip(files) {
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [path, text] of Object.entries(files)) {
    const name = encoder.encode(path);
    const data = encoder.encode(text);
    const packed = await deflate(data);
    const stored = !packed || packed.length >= data.length;
    const body = stored ? data : packed;
    const crc = crc32(data);
    const header = (signature, size) => {
      const view = new DataView(new ArrayBuffer(size));
      view.setUint32(0, signature, true);
      return view;
    };
    // (time 00:00, date 1980-01-01: the file says nothing of when it was made)
    const local = header(0x04034b50, 30);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);  // names in UTF-8
    local.setUint16(8, stored ? 0 : 8, true);
    local.setUint16(10, 0, true);
    local.setUint16(12, 33, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, body.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    const entry = header(0x02014b50, 46);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, stored ? 0 : 8, true);
    entry.setUint16(12, 0, true);
    entry.setUint16(14, 33, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, body.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, body);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const size = central.reduce((total, part) => total + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, central.length / 2, true);
  end.setUint16(10, central.length / 2, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// { columns: [{ key, label, format }], rows: [{ key: value }] } -> the bytes of an .xlsx file.
// A value is a number cell, a "YYYY-MM-DD" text a date, a boolean a boolean, anything else a text.
export async function toXlsx(table) {
  return zip(xlsxFiles(table));
}
