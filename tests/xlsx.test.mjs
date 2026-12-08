import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { toXlsx, xlsxFiles, crc32, excelDate, numberFormat, MAX_ROWS, MAX_COLUMNS } from '../src/xlsx.js';
import { toTable, saveFile, XLSX } from '../src/export.js';

// A small reader of ZIP files: { path: text }, from the central directory, each entry checked against its CRC
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50, 'end of central directory');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = {};
  for (let k = 0; k < count; k += 1) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.slice(at + 46, at + 46 + nameLength));
    assert.equal(view.getUint32(offset, true), 0x04034b50, `local header of ${name}`);
    const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    const body = bytes.slice(start, start + packed);
    const data = method === 8 ? new Uint8Array(inflateRawSync(body)) : body;
    assert.ok([0, 8].includes(method));
    assert.equal(data.length, size);
    assert.equal(crc32(data), crc, `CRC of ${name}`);
    files[name] = new TextDecoder().decode(data);
    at += 46 + nameLength;
  }
  return files;
}

// Well formed: one root, every tag closed in order, attributes quoted, no bare & or <
function assertWellFormed(text, name) {
  assert.match(text, /^<\?xml version="1.0" encoding="UTF-8" standalone="yes"\?>/, name);
  const body = text.replace(/^<\?xml[^>]*\?>/, '');
  const stack = [];
  let roots = 0;
  for (const [, close, tagName, , selfClosing] of body.matchAll(/<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>/g)) {
    if (close) {
      assert.equal(stack.pop(), tagName, `${name}: </${tagName}> closes the open element`);
    }
    else {
      if (!stack.length) {
        roots += 1;
      }
      if (!selfClosing) {
        stack.push(tagName);
      }
    }
  }
  assert.deepEqual(stack, [], `${name}: every element is closed`);
  assert.equal(roots, 1, `${name}: one root element`);
  const text_ = body.replace(/<[^>]*>/g, '');
  assert.doesNotMatch(text_, /&(?!amp;|lt;|gt;|quot;|apos;)/, `${name}: every & is an entity`);
}

const sheetOf = async (table) => unzip(await toXlsx(table))['xl/worksheets/sheet1.xml'];
const cells = (sheet) => [...sheet.matchAll(/<c r="([A-Z]+\d+)"([^>]*)>(.*?)<\/c>/g)].map(([, ref, attributes, inner]) => ({ ref, attributes: attributes.trim(), inner }));

test('xlsx: a ZIP of the six files of a workbook, each well formed', async () => {
  const files = unzip(await toXlsx({ columns: [{ key: 'a', label: 'A' }], rows: [{ a: 1 }] }));
  assert.deepEqual(Object.keys(files).sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
  for (const [name, text] of Object.entries(files)) {
    assertWellFormed(text, name);
  }
  assert.match(files['xl/workbook.xml'], /<sheet name="Sheet1" sheetId="1" r:id="rId1"\/>/);
});

test('xlsx: numbers are numbers, "=1+1" and "-12" as text stay texts, booleans are booleans', async () => {
  const sheet = await sheetOf({
    columns: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'c', label: 'C' }, { key: 'd', label: 'D' }],
    rows: [{ a: -12, b: '=1+1', c: true, d: '-12' }, { a: 1234.5, b: '@SUM(A1)', c: false, d: null }],
  });
  assert.doesNotMatch(sheet, /<f>/, 'no formula, ever');
  const [, , , , a2, b2, c2, d2, a3, b3, c3] = cells(sheet);
  assert.deepEqual(a2, { ref: 'A2', attributes: '', inner: '<v>-12</v>' });
  assert.deepEqual(b2, { ref: 'B2', attributes: 't="inlineStr"', inner: '<is><t xml:space="preserve">=1+1</t></is>' });
  assert.deepEqual(c2, { ref: 'C2', attributes: 't="b"', inner: '<v>1</v>' });
  assert.deepEqual(d2, { ref: 'D2', attributes: 't="inlineStr"', inner: '<is><t xml:space="preserve">-12</t></is>' }, 'a text is a text');
  assert.equal(a3.inner, '<v>1234.5</v>');
  assert.equal(b3.inner, '<is><t xml:space="preserve">@SUM(A1)</t></is>');
  assert.equal(c3.inner, '<v>0</v>');
  assert.equal(cells(sheet).length, 11, 'an empty cell is not written');
});

test('xlsx: a header row in bold, frozen; columns as wide as their longest text, 60 at most', async () => {
  const files = unzip(await toXlsx({ columns: [{ key: 'a', label: 'Store' }, { key: 'b', label: 'B' }], rows: [{ a: 'x'.repeat(200), b: 1 }] }));
  const sheet = files['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/);
  assert.match(sheet, /<row r="1"><c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Store<\/t><\/is><\/c>/);
  assert.match(files['xl/styles.xml'], /<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"\/>/);
  assert.match(files['xl/styles.xml'], /<font><b\/>/);
  assert.match(sheet, /<cols><col min="1" max="1" width="60" customWidth="1"\/><col min="2" max="2" width="8" customWidth="1"\/><\/cols>/);
  assert.match(sheet, /<dimension ref="A1:B2"\/>/);
});

test('xlsx: dates are dates, with a date format; a time of midnight is a day', async () => {
  assert.equal(excelDate('1970-01-01'), 25569);
  assert.equal(excelDate('2026-03-15'), 46096);
  assert.equal(excelDate('2026-03-15T12:00:00Z'), 46096.5);
  assert.equal(excelDate('2026-02-31'), null, 'not a day');
  assert.equal(excelDate('15/03/2026'), null);
  assert.equal(excelDate('2026-03-15T12:00:00+02:00'), null, 'a time with an offset stays a text');
  const files = unzip(await toXlsx({
    columns: [{ key: 'd', label: 'D' }, { key: 't', label: 'T' }, { key: 'm', label: 'M' }, { key: 'x', label: 'X' }],
    rows: [{ d: '2026-03-15', t: '2026-03-15T13:45:30.500Z', m: '2026-03-15T00:00:00.000Z', x: '2026-02-31' }],
  }));
  const [, , , , d, t, m, x] = cells(files['xl/worksheets/sheet1.xml']);
  const styles = files['xl/styles.xml'];
  const formatOf = (cell) => {
    const style = Number(cell.attributes.match(/s="(\d+)"/)[1]);
    const id = [...styles.match(/<cellXfs[^>]*>(.*)<\/cellXfs>/)[1].matchAll(/<xf numFmtId="(\d+)"/g)][style][1];
    return styles.match(new RegExp(`<numFmt numFmtId="${id}" formatCode="([^"]*)"/>`))[1];
  };
  assert.equal(d.inner, '<v>46096</v>');
  assert.equal(formatOf(d), 'yyyy-mm-dd');
  assert.equal(formatOf(t), 'yyyy-mm-dd hh:mm:ss');
  assert.ok(Math.abs(Number(t.inner.match(/<v>(.*)<\/v>/)[1]) - (46096 + (13 * 3600 + 45 * 60 + 30.5) / 86400)) < 1e-9);
  assert.equal(m.inner, '<v>46096</v>');
  assert.equal(formatOf(m), 'yyyy-mm-dd');
  assert.match(x.attributes, /t="inlineStr"/);
});

test('xlsx: number formats of the components, and a spreadsheet pattern as it is', async () => {
  assert.equal(numberFormat('eur'), '#,##0.00 "€"');
  assert.equal(numberFormat('pct'), '0.0%');
  assert.equal(numberFormat('int'), '#,##0');
  assert.equal(numberFormat('dec'), '#,##0.00');
  assert.equal(numberFormat('$#,##0.0,"k"'), '$#,##0.0,"k"');
  // A currency: its symbol, or its code, with its digits
  assert.equal(numberFormat('usd'), '#,##0.00 "$"');
  assert.equal(numberFormat('currency:JPY'), '#,##0 "¥"');
  assert.equal(numberFormat('chf'), '#,##0.00 "CHF"');
  // What Excel could not read is left out: the file would open with a "repair" message
  for (const format of ['currency:XYZ', 'bar', '#,##0 "€', '', null, 42, 'x'.repeat(101) + '0', '0\u0000']) {
    assert.equal(numberFormat(format), null, String(format));
  }
  const files = unzip(await toXlsx({
    columns: [{ key: 'r', label: 'R', format: 'eur' }, { key: 'p', label: 'P', format: 'pct' }, { key: 'k', label: 'K', format: '<"&">0' }, { key: 'u', label: 'U', format: 'usd' }],
    rows: [{ r: 1, p: 0.5, k: 3, u: 4 }],
  }));
  const styles = files['xl/styles.xml'];
  assertWellFormed(styles, 'styles');
  assert.match(styles, /<numFmt numFmtId="164" formatCode="#,##0.00 &quot;€&quot;"\/>/);
  assert.match(styles, /<numFmt numFmtId="165" formatCode="0.0%"\/>/);
  assert.match(styles, /<numFmt numFmtId="166" formatCode="&lt;&quot;&amp;&quot;&gt;0"\/>/, 'escaped for XML');
  const [, , , , r, p, k, u] = cells(files['xl/worksheets/sheet1.xml']);
  assert.match(styles, /<numFmt numFmtId="167" formatCode="#,##0.00 &quot;\$&quot;"\/>/, 'a currency');
  assert.deepEqual([r.attributes, p.attributes, k.attributes, u.attributes], ['s="2"', 's="3"', 's="4"', 's="5"']);
});

test('xlsx: accents and other scripts as UTF-8; XML characters escaped; what XML cannot hold left out', async () => {
  const files = unzip(await toXlsx({
    columns: [{ key: 'a', label: 'Région <é>' }],
    rows: [{ a: 'Café Zoë & "Fils" 日本 😀' }, { a: 'bell\u0007, half \ud800 pair' }, { a: '_x0041_ stays' }],
  }));
  const sheet = files['xl/worksheets/sheet1.xml'];
  assertWellFormed(sheet, 'sheet');
  assert.match(sheet, />Région &lt;é&gt;</);
  assert.match(sheet, />Café Zoë &amp; &quot;Fils&quot; 日本 😀</);
  assert.match(sheet, />bell, half  pair</);
  assert.match(sheet, />_x005F_x0041_ stays</, 'Excel would read _x0041_ as "A"');
});

test('xlsx: texts are cut at 32,767 characters; the limits of a sheet', async () => {
  const sheet = await sheetOf({ columns: [{ key: 'a', label: 'A' }], rows: [{ a: 'é'.repeat(40000) }] });
  assert.equal(sheet.match(/<t xml:space="preserve">(é+)<\/t>/)[1].length, 32767);
  assert.throws(() => xlsxFiles({ columns: Array.from({ length: MAX_COLUMNS + 1 }, (_, k) => ({ key: `c${k}` })), rows: [] }), /16384 columns/);
  assert.throws(() => xlsxFiles({ columns: [{ key: 'a' }], rows: { length: MAX_ROWS + 1, map() {} } }), /two lists/);
  assert.throws(() => xlsxFiles({ columns: [{ key: 'a' }], rows: new Array(MAX_ROWS + 1) }), /1048576 rows/);
  // A cell is read from the row itself, never from what every object has
  assert.doesNotMatch(await sheetOf({ columns: [{ key: 'constructor' }, { key: 'toString' }], rows: [{}] }), /function/);
});

test('xlsx: stored without compression where the platform has none', async () => {
  const saved = globalThis.CompressionStream;
  globalThis.CompressionStream = undefined;
  try {
    const bytes = await toXlsx({ columns: [{ key: 'a', label: 'A' }], rows: [{ a: 'x' }] });
    const view = new DataView(bytes.buffer);
    assert.equal(view.getUint16(8, true), 0, 'method: stored');
    assert.match(unzip(bytes)['xl/worksheets/sheet1.xml'], />x</);
  }
  finally {
    globalThis.CompressionStream = saved;
  }
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('toTable: the columns of toCsv, with their labels and formats, and values JSON can carry', () => {
  const rows = [{ store: 'Lyon', 'sum(revenue) as Revenue': 10, big: 12345678901234567890n, safe: 12n, day: new Date('2026-03-15T00:00:00Z'), nan: NaN, object: { a: 1 } }];
  const table = JSON.parse(toTable(rows, ['store', 'sum(revenue) as Revenue', 'big', 'safe', 'day', 'nan', 'object', 'missing'], { labels: { store: 'Magasin' }, formats: { Revenue: 'eur', day: null } }));
  assert.deepEqual(table.columns, [
    { key: 'store', label: 'Magasin' }, { key: 'sum(revenue) as Revenue', label: 'Revenue', format: 'eur' }, { key: 'big', label: 'big' },
    { key: 'safe', label: 'safe' }, { key: 'day', label: 'day' }, { key: 'nan', label: 'nan' }, { key: 'object', label: 'object' }, { key: 'missing', label: 'missing' },
  ]);
  assert.deepEqual(table.rows, [{ store: 'Lyon', 'sum(revenue) as Revenue': 10, big: '12345678901234567890', safe: 12, day: '2026-03-15', nan: null, object: '{"a":1}', missing: null }]);
});

test('saveFile: an Excel file is built from its table, in the page', async () => {
  const clicked = [];
  const doc = { body: { append() {} }, createElement: () => ({ click() { clicked.push({ href: this.href, download: this.download }); }, remove() {} }) };
  await saveFile({ name: 'a.xlsx', type: XLSX, content: toTable([{ a: 1 }], ['a']) }, doc);
  const blob = await (await fetch(clicked[0].href)).blob();
  assert.equal(blob.type, XLSX);
  assert.equal(clicked[0].download, 'a.xlsx');
  assert.match(unzip(new Uint8Array(await blob.arrayBuffer()))['xl/worksheets/sheet1.xml'], /<v>1<\/v>/);
});
