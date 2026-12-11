// The files of <source-table>: their format (attribute, extension, Content-Type, first bytes), gzip, the download
// tried again, and what DuckDB-WASM makes of them (time zones). src/connectors/source_files.js, duckdb-wasm.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import path from 'node:path';
import { detectFormat, fetchWithRetry, formatOfBytes, formatOfContentType, formatOfName, gunzip, parseJSON, readSourceFile } from '../src/connectors/source_files.js';

const QUAKES = readFileSync(new URL('./e2e/data/quakes.csv', import.meta.url));
const PARQUET = readFileSync(new URL('./e2e/data/orders_sample.parquet', import.meta.url));
const bytes = (text) => new TextEncoder().encode(text);

test('format: the extension of the path, .gz included, never a query string', () => {
  assert.deepEqual(formatOfName('data/sales.parquet'), { format: 'parquet', gzip: false });
  assert.deepEqual(formatOfName('https://x.org/dvf75-2025.csv.gz?v=2'), { format: 'csv', gzip: true });
  assert.deepEqual(formatOfName('/a/b.TSV'), { format: 'tsv', gzip: false });
  assert.deepEqual(formatOfName('/a/b.ndjson'), { format: 'json', gzip: false });
  assert.deepEqual(formatOfName('https://ec.europa.eu/eurostat/api/data/nrg_ind_ren/?format=SDMX-CSV'), { format: null, gzip: false });
  assert.deepEqual(formatOfName('https://x.opendatasoft.com/api/explore/v2.1/catalog/datasets/prix/exports/parquet'), { format: null, gzip: false });
  assert.deepEqual(formatOfName('/export.json?x=.csv'), { format: 'json', gzip: false });
});

test('format: the Content-Type, then the first bytes', () => {
  assert.equal(formatOfContentType('application/vnd.sdmx.data+csv; version=2.0.0'), 'csv');
  assert.equal(formatOfContentType('text/csv; charset=utf-8'), 'csv');
  assert.equal(formatOfContentType('text/tab-separated-values'), 'tsv');
  assert.equal(formatOfContentType('application/vnd.apache.parquet'), 'parquet');
  assert.equal(formatOfContentType('application/geo+json'), 'json');
  assert.equal(formatOfContentType('application/octet-stream'), null);
  assert.equal(formatOfContentType(null), null);
  assert.equal(formatOfBytes(PARQUET), 'parquet');
  assert.equal(formatOfBytes(gzipSync(QUAKES)), 'gzip');
  assert.equal(formatOfBytes(bytes('﻿  [{"a": 1}]')), 'json');
  assert.equal(formatOfBytes(bytes('\n{"a": 1}')), 'json');
  assert.equal(formatOfBytes(QUAKES), null);
  assert.equal(formatOfBytes(new Uint8Array()), null);
});

test('format: the attribute first, then the extension, the Content-Type, the bytes, else CSV', () => {
  assert.equal(detectFormat({ format: 'CSV', url: 'a.parquet', bytes: PARQUET }), 'csv');
  assert.equal(detectFormat({ url: 'a.csv', contentType: 'application/json', bytes: bytes('[1]') }), 'csv');
  assert.equal(detectFormat({ url: 'export', contentType: 'application/json', bytes: PARQUET }), 'json');
  assert.equal(detectFormat({ url: 'export', contentType: 'application/octet-stream', bytes: PARQUET }), 'parquet');
  assert.equal(detectFormat({ url: 'export', bytes: bytes('[{"a":1}]') }), 'json');
  // An address without extension, read as JSON up to 1.12, is CSV now when nothing says otherwise
  assert.equal(detectFormat({ url: 'https://x.org/api/data', contentType: 'text/plain', bytes: QUAKES }), 'csv');
  assert.throws(() => detectFormat({ format: 'xlsx', url: 'a.xlsx' }), /format="xlsx": the formats are parquet, csv, tsv, json/);
});

test('gzip: unzipped in the page, and the format read from what it holds', async () => {
  assert.deepEqual(Buffer.from(await gunzip(gzipSync(QUAKES))), QUAKES);
  const served = (body, type) => async () => new Response(body, { headers: type ? { 'content-type': type } : {} });
  const csv = await readSourceFile('quakes.csv.gz', { fetchImpl: served(gzipSync(QUAKES), 'application/gzip') });
  assert.equal(csv.format, 'csv');
  assert.deepEqual(Buffer.from(csv.bytes), QUAKES);
  // .gz alone: the bytes unzipped say JSON
  const json = await readSourceFile('export.gz', { fetchImpl: served(gzipSync(bytes('[{"a":1},{"a":2}]'))) });
  assert.deepEqual(json, { format: 'json', records: [{ a: 1 }, { a: 2 }] });
  const parquet = await readSourceFile('https://x.org/exports/parquet', { fetchImpl: served(PARQUET, 'application/octet-stream') });
  assert.equal(parquet.format, 'parquet');
});

test('JSON lines are read as records', () => {
  assert.deepEqual(parseJSON('{"a":1}\n{"a":2}\n'), [{ a: 1 }, { a: 2 }]);
  assert.deepEqual(parseJSON('{"a":1}'), { a: 1 });
  assert.throws(() => parseJSON('{"a":'));
});

test('download: tried again after a network error or a 5xx, not after a 4xx', async () => {
  const calls = [];
  const answers = (...list) => async (url) => {
    calls.push(url);
    const next = list.shift();
    if (next === 'network') {
      throw new TypeError('Failed to fetch');
    }
    return new Response('a\n1', { status: next });
  };
  const ok = await fetchWithRetry('data.csv', { fetchImpl: answers('network', 503, 200), delayMs: 1 });
  assert.equal(ok.status, 200);
  assert.equal(calls.length, 3);

  calls.length = 0;
  await assert.rejects(fetchWithRetry('missing.csv', { fetchImpl: answers(404, 200), delayMs: 1, lang: 'en' }), { message: 'Could not download missing.csv: HTTP 404' });
  assert.equal(calls.length, 1);

  calls.length = 0;
  await assert.rejects(fetchWithRetry('data.csv', { fetchImpl: answers(502, 503, 500, 200), delayMs: 1, lang: 'en' }), { message: 'Could not download data.csv: HTTP 500' });
  assert.equal(calls.length, 3);

  // In the language of the page; a network error (CORS included) says so
  await assert.rejects(fetchWithRetry('https://x.org/data.csv', { fetchImpl: answers('network', 'network'), retries: 1, delayMs: 1, lang: 'fr' }),
    { message: 'Impossible de télécharger https://x.org/data.csv : le serveur ne répond pas, ou n\'autorise pas cette page à lire le fichier (CORS)' });
});

test('DuckDB-WASM: an engine that cannot start says why, and in a Claude artifact what to do instead', async () => {
  globalThis.window ??= globalThis;
  const { startError } = await import('../src/connectors/duckdb-wasm.js');
  assert.match(startError(new Error('Refused to connect'), {}).message, /^The data engine of this page \(DuckDB-WASM\) could not start: Refused to connect$/);
  assert.match(startError(new Error('x'), { claude: { use() {} } }).message, /^A Claude artifact cannot run DuckDB-WASM \(<source-table>\).*MCP connector/);
  // An element with id="claude" is no Claude
  assert.match(startError(new Error('x'), { claude: { nodeType: 1 } }).message, /could not start: x/);
});

// DuckDB-WASM in Node, as tests/measures_engine.test.mjs
const require = createRequire(import.meta.url);
let duckdb = null;
let DIST = null;
try {
  duckdb = require('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
  DIST = path.dirname(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs'));
}
catch {
  // skipped below
}

test('time zones: TIMESTAMP WITH TIME ZONE columns become TIMESTAMP (UTC), so ::date and - interval work', { skip: duckdb ? false : 'DuckDB-WASM is not installed: run npm ci' }, async () => {
  globalThis.window ??= globalThis;
  const { withoutTimeZones } = await import('../src/connectors/duckdb-wasm.js');
  const db = await duckdb.createDuckDB({
    mvp: { mainModule: path.join(DIST, 'duckdb-mvp.wasm'), mainWorker: path.join(DIST, 'duckdb-node-mvp.worker.cjs') },
    eh: { mainModule: path.join(DIST, 'duckdb-eh.wasm'), mainWorker: path.join(DIST, 'duckdb-node-eh.worker.cjs') },
  }, new duckdb.VoidLogger(), duckdb.NODE_RUNTIME);
  await db.instantiate();
  db.open({ query: { castBigIntToDouble: true } });
  const connection = db.connect();
  const run = (sql) => connection.query(sql).toArray().map((row) => row.toJSON());
  // The USGS feed, gzip, as the engine gets it: unzipped in the page
  db.registerFileBuffer('quakes.csv', await gunzip(gzipSync(QUAKES)));
  const from = "read_csv('quakes.csv', auto_detect=true)";
  const types = run(`select column_name, column_type from (describe select * from ${from})`);
  assert.equal(types.find((column) => column.column_name === 'time').column_type, 'TIMESTAMP WITH TIME ZONE');
  assert.throws(() => run(`select time::date from ${from}`), /TIMESTAMP WITH TIME ZONE -> DATE/);
  const fixed = withoutTimeZones(from, types);
  assert.match(fixed, /^\(select \* replace \("time"::timestamp as "time", "updated"::timestamp as "updated"\) from read_csv/);
  const rows = run(`select count(*) as n, count(distinct time::date) as days, min(time - interval 1 day)::varchar as before from ${fixed}`);
  assert.equal(Number(rows[0].n), 27);
  assert.equal(Number(rows[0].days), 27);
  assert.equal(rows[0].before, '2026-11-10 23:59:41.092');
  // The columns of the page then read them as any timestamp: date-column="day", columns="*, time::date as day"
  const days = run(`select time::date::varchar as day from ${fixed} order by time desc limit 1`);
  assert.equal(days[0].day, '2026-12-10');
  // A file without time zone is left as it is
  assert.equal(withoutTimeZones(from, [{ column_name: 'd', column_type: 'TIMESTAMP' }]), from);
  connection.close();
});
