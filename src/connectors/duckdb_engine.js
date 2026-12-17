// The engine of <source-table>: DuckDB-WASM, in a Web Worker of the page, on the files the tables name. Two languages,
// as with a backend: SQL expressions on a table (components with a `table` attribute), and named measures (without
// `table`) when a <source-table measures-file="measures.json"> gives the file of measures that defines them
// (src/connectors/measures_engine.js, the port of the Python engine).
//
// Used by the connector of a page of its own (duckdb-wasm.js, `window.dashboard`), and by the engine of a Host
// (duckdb_host.js, createDuckDBEngine), which answers the frames of embedDashboard: the same code, the same answers.

// Downloaded when the first table or query needs it: the built files (dist/bi-components.js,
// dist/bi-components-host.js) do not carry it, and neither a page without <source-table> nor a frame of
// embedDashboard downloads it.
const DUCKDB_URL = 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.32.0/+esm';
import { compileSQL, applicableFilters, columnsFor } from './sql_compiler.js';
import { loadMeasures, queryMeasures, modelFor } from './measures_engine.js';
import { measuresCapabilities } from '../measures.js';
import { msg } from '../i18n.js';
import { CONTRACT } from '../capabilities.js';
import { fetchWithRetry, readSourceFile } from './source_files.js';


const IDENTIFIER = /^\w+$/;
const NO_MEASURES = 'Named measures need a file of measures: <source-table name="..." url="..." measures-file="measures.json">. Or write SQL expressions with table="...".';

const ARROW_DECIMAL = 7;  // Arrow type ids
const ARROW_DATE = 8;     // dates and (with castTimestampToDate) timestamps: milliseconds since 1970

// A decimal arrives as a 128-bit integer (four 32-bit words) to divide by 10^scale. Going through its
// decimal writing gives the closest number: 0.3, not 0.30000000000000004.
function decimalToNumber(words, scale) {
  let integer = 0n;
  for (let index = words.length - 1; index >= 0; index--) {
    integer = (integer << 32n) | BigInt(words[index] >>> 0);
  }
  integer = BigInt.asIntN(32 * words.length, integer);
  const digits = (integer < 0n ? -integer : integer).toString().padStart(scale + 1, '0');
  const text = scale > 0 ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits;
  return Number(integer < 0n ? `-${text}` : text);
}

// What components and custom scripts receive: numbers, strings, booleans, null, arrays and plain objects.
// Dates are ISO strings ("2026-03-15", or "2026-03-15T13:45:30.123Z" when there is a time).
function toPlainValue(value, type) {
  if (value === null || value === undefined) {
    return null;
  }
  if (type?.typeId === ARROW_DATE || value instanceof Date) {
    const iso = new Date(Number(value)).toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
  }
  if (typeof value === 'bigint') {
    return Number(value);
  }
  if (type?.typeId === ARROW_DECIMAL && typeof value === 'object') {
    return decimalToNumber(value, type.scale);
  }
  if (typeof value === 'object') {
    const children = type?.children || [];
    if (typeof value.toJSON === 'function' && !ArrayBuffer.isView(value) && children.length > 1) {  // struct
      const plain = value.toJSON();
      return Object.fromEntries(children.map((field) => [field.name, toPlainValue(plain[field.name], field.type)]));
    }
    if (typeof value[Symbol.iterator] === 'function') {  // list
      return Array.from(value, (item) => toPlainValue(item, children[0]?.type));
    }
  }
  return value;
}

const isFlat = (records) => (
  Array.isArray(records) && records.length > 0 &&
  records.every((record) => record && typeof record === 'object' && Object.values(record).every((value) => value === null || typeof value !== 'object'))
);

function toCSV(records) {
  const columns = Array.from(new Set(records.flatMap((record) => Object.keys(record))));
  const cell = (value) => (value === null || value === undefined ? '' : `"${String(value).replace(/"/g, '""')}"`);
  return [columns, ...records.map((record) => columns.map((column) => record[column]))].map((row) => row.map(cell).join(',')).join('\n');
}

function timeout(promise, ms, message) {
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}

// The texts of the engine are in the language given (a Host: the one of its dashboards), else the one of the page
const pageMsg = (key, params, lang) => msg(key, params, lang ?? globalThis.document?.documentElement);

// Why DuckDB-WASM did not start, for the viewer. In a Claude artifact the page may only connect to itself: the
// engine cannot be downloaded there, whatever the page does.
export function startError(error, win = globalThis, lang = undefined) {
  const claude = win?.claude;
  if (claude && typeof claude === 'object' && !claude.nodeType) {  // (not an element with id="claude")
    return new Error(pageMsg('error.engine_claude', {}, lang));
  }
  return new Error(pageMsg('error.engine_start', { reason: String(error?.message || error || '').trim() || '?' }, lang));
}

// TIMESTAMP WITH TIME ZONE (a CSV in "...Z", some Parquet files) has no ::date nor "- interval" without the ICU
// extension of DuckDB, which DuckDB-WASM does not have: such columns become TIMESTAMP, in UTC, as they are read.
export function withoutTimeZones(from, columns) {
  const zoned = columns.filter((column) => /^TIMESTAMP WITH TIME ZONE$|^TIMESTAMPTZ$/i.test(column.column_type));
  if (!zoned.length) {
    return from;
  }
  const quoted = (name) => `"${String(name).replace(/"/g, '""')}"`;
  return `(select * replace (${zoned.map(({ column_name }) => `${quoted(column_name)}::timestamp as ${quoted(column_name)}`).join(', ')}) from ${from})`;
}


// settings (all optional):
// - lang: the language of its messages ('fr'), else the one of the page
// - db: a DuckDB-WASM database already instantiated (AsyncDuckDB), in place of the one downloaded from jsDelivr
// - fetch: the function that downloads the files of the tables and of the measures (headers of your own)
export class DuckDBEngine {

  constructor({ lang, db, fetch: fetchImpl } = {}) {
    this.lang = lang;
    this.givenDb = db;
    this.fetchImpl = fetchImpl;
    this.files = new Map();    // table -> { file: the name given to DuckDB, bytes: its size }
    // At most this long to start DuckDB-WASM, and to load a table (download and import)
    this.startTimeoutMs = 60000;
    this.loadTimeoutMs = 180000;
    this.sources = new Map();  // name -> { ready: Promise, resolve, loaded, error }
    this.dateColumns = {};
    this.columns = new Map();  // table -> column names (cache)
    this.models = new Map();   // table -> file of measures (loadMeasures), from <source-table measures-file="...">
  }

  // DuckDB-WASM starts with the first table or query that needs it: a page with no <source-table>
  // downloads none of it.
  get started() {
    if (!this.starting) {
      this.starting = this.start();
      this.starting.catch((error) => console.error('DuckDB-WASM failed to start', error));
    }
    return this.starting;
  }

  // A page whose security policy (a Claude artifact), or whose network, keeps the engine from loading shows why
  // in its components, after at most startTimeoutMs: never a skeleton forever.
  async start() {
    this.startCount = (this.startCount || 0) + 1;
    if (this.givenDb) {
      try {
        this.db = this.givenDb;
        await this.db.open({ query: { castBigIntToDouble: true, castTimestampToDate: true } });
        this.conn = await this.db.connect();
        return;
      }
      catch (error) {
        throw startError(error, globalThis, this.lang);
      }
    }
    let worker;
    let failed;
    const failure = new Promise((_, reject) => {
      failed = reject;
    });
    const steps = (async () => {
      const duckdb = await import(/* webpackIgnore: true */ /* @vite-ignore */ DUCKDB_URL);  // for the browser, not for a bundler of the app
      const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
      // The worker says nothing to the page when its WASM is refused (connect-src): the page asks for it too, and
      // fails at once where the worker would wait forever
      fetch(bundle.mainModule, { method: 'HEAD' }).catch(() => failed(new Error(pageMsg('error.engine_blocked', {}, this.lang))));
      const workerUrl = URL.createObjectURL(
        new Blob([`importScripts("${bundle.mainWorker}");`], { type: 'text/javascript' })
      );
      worker = new Worker(workerUrl);
      // An error of the worker (its script or the WASM refused) is not an answer the engine would ever give
      worker.addEventListener('error', (event) => failed(new Error(event?.message || 'the worker of DuckDB-WASM failed')));
      this.db = new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING), worker);
      await this.db.instantiate(bundle.mainModule, bundle.pthreadWorker);
      // Integers as plain numbers (no BigInt) and timestamps in milliseconds; decimals are converted in toPlainValue
      await this.db.open({ query: { castBigIntToDouble: true, castTimestampToDate: true } });
      URL.revokeObjectURL(workerUrl);
      this.conn = await this.db.connect();
    })();
    const seconds = Math.round(this.startTimeoutMs / 1000);
    try {
      await timeout(Promise.race([steps, failure]), this.startTimeoutMs, pageMsg('error.engine_timeout', { seconds }, this.lang));
    }
    catch (error) {
      worker?.terminate();
      throw startError(error, globalThis, this.lang);
    }
  }

  // Runs raw SQL and returns plain rows (dates as ISO strings, no BigInt).
  async sql(query) {
    return (await this.select(query)).rows;
  }

  // Runs raw SQL: its rows, and the names of its columns from the schema of the result, in their order (also when
  // there is no row). The columns of an answer, for a query that names none (mode named).
  async select(query) {
    await this.started;
    const table = await this.conn.query(query);
    const fields = table.schema.fields;
    const vectors = fields.map((field, index) => table.getChildAt(index));
    const rows = Array.from({ length: table.numRows }, (_, index) => {
      const row = {};
      fields.forEach((field, column) => {
        row[field.name] = toPlainValue(vectors[column].get(index), field.type);
      });
      return row;
    });
    return { rows, columns: fields.map((field) => ({ name: field.name })) };
  }

  async columnsOf(table) {
    if (!this.columns.has(table)) {
      const rows = await this.sql(`select name from pragma_table_info('${table}')`);
      this.columns.set(table, rows.map((row) => row.name));
    }
    return this.columns.get(table);
  }

  source(name) {
    if (!this.sources.has(name)) {
      const source = { loaded: false };
      source.ready = new Promise((resolve) => {
        source.resolve = resolve;
      });
      this.sources.set(name, source);
    }
    return this.sources.get(name);
  }

  async whenSource(name, timeoutMs) {
    if (!IDENTIFIER.test(name || '')) {
      throw new Error(`Invalid table name: ${name}`);
    }
    const source = this.source(name);
    await this.started;  // (an engine that cannot start says so, not that the table is missing)
    await timeout(source.ready, timeoutMs, `Table "${name}" is not available (no <source-table name="${name}"> loaded)`);
    if (source.error) {
      throw source.error;
    }
  }

  // sourceConfig: { name, url | data | sql, columns?, dateColumn?, format?, measures?, force? }
  // - url: Parquet, CSV or JSON file     - data: array of records     - sql: a view over other sources
  // - measures: the file of measures of this table, its address (JSON) or its content (an object)
  async registerSource({ name, url, data, sql, columns, dateColumn, format, measures, force = false }) {
    if (!IDENTIFIER.test(name || '')) {
      throw new Error(`Invalid source name: ${name}`);
    }
    const source = this.source(name);
    if ((source.loading || source.loaded) && !force) {
      return source.ready;
    }
    const reload = source.loaded;
    source.loading = true;
    source.error = undefined;
    if (dateColumn) {
      this.dateColumns[name] = dateColumn;
    }
    try {
      await this.started;
      if (sql) {
        await this.createView(name, sql);
      }
      else {
        const load = async () => {
          const from = await this.registerFile(name, { url, data, format });
          const types = await this.sql(`select column_name, column_type from (describe select * from ${from})`);
          await this.sql(`create or replace view ${name} as select ${columns || '*'} from ${withoutTimeZones(from, types)}`);
        };
        await timeout(load(), this.loadTimeoutMs, pageMsg('error.load_timeout', { name, seconds: Math.round(this.loadTimeoutMs / 1000) }, this.lang));
      }
    }
    catch (error) {
      console.error(`Could not load source "${name}"`, error);
      source.error = error;
    }
    this.models.delete(name);
    if (measures && !source.error) {
      try {
        const file = typeof measures === 'string' ? await (await fetchWithRetry(measures, this.downloadOptions())).json() : measures;
        const label = typeof measures === 'string' ? measures.split('/').pop() : `The measures of ${name}`;
        this.models.set(name, loadMeasures(file, { source: label, defaults: { table: name, time_column: dateColumn } }));
      }
      catch (error) {
        console.error(`Could not load the measures of "${name}"`, error);
        source.error = error;
      }
    }
    this.columns.clear();
    source.loading = false;
    source.loaded = true;
    source.resolve();
    // A view waiting for the tables it reads tries again
    (this.viewWaiters || []).splice(0).forEach((resolve) => resolve());
    this.onSourceReady?.({ name, reload });
    return source.ready;
  }

  // How the files are downloaded: the fetch and the language of the engine, when given
  downloadOptions() {
    return { ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}), ...(this.lang ? { lang: this.lang } : {}) };
  }

  // A source forgotten by its name, at once: a query on the name now waits for the next source of this name, as for a
  // name never loaded. Returns the source forgotten (its view and file stay until drop).
  detach(name) {
    const source = this.sources.get(name);
    this.sources.delete(name);
    return source;
  }

  // Removes what a source left in the database: its view, its file, its measures. detach first, so that no query
  // waits for it.
  async drop(name) {
    if (!IDENTIFIER.test(name || '')) {
      throw new Error(`Invalid source name: ${name}`);
    }
    const file = this.files.get(name);
    this.files.delete(name);
    this.models.delete(name);
    delete this.dateColumns[name];
    this.columns.clear();
    if (!this.starting) {
      return;
    }
    try {
      await this.started;
      await this.sql(`drop view if exists ${name}`);
      if (file) {
        await this.db.dropFile(file.file);
      }
    }
    catch (error) {
      console.error(`Could not drop source "${name}"`, error);
    }
  }

  // The format: `format`, else the extension of the address, else its Content-Type, else its first bytes, else
  // CSV (source_files.js). A gzip file (.csv.gz) is unzipped in the page.
  async registerFile(name, { url, data, format }) {
    if (data && isFlat(data)) {
      // Flat records are loaded as CSV: no need to download the DuckDB JSON extension.
      const text = toCSV(data);
      await this.db.registerFileText(`${name}.csv`, text);
      this.files.set(name, { file: `${name}.csv`, bytes: text.length });
      return `read_csv('${name}.csv', auto_detect=true, header=true)`;
    }
    const file = data ? { format: 'json', records: data } : await readSourceFile(url, { format, ...this.downloadOptions() });
    if (file.format === 'json') {
      // JSON is parsed in the page: APIs returning a single object become a one-row table.
      const records = file.records;
      const text = JSON.stringify(Array.isArray(records) ? records : [records]);
      await this.db.registerFileText(`${name}.json`, text);
      this.files.set(name, { file: `${name}.json`, bytes: text.length });
      return `read_json('${name}.json', auto_detect=true)`;
    }
    await this.db.registerFileBuffer(`${name}.${file.format}`, file.bytes);
    this.files.set(name, { file: `${name}.${file.format}`, bytes: file.bytes.length });
    return file.format === 'parquet' ? `parquet_scan('${name}.parquet')` : `read_csv('${name}.${file.format}', auto_detect=true)`;
  }

  // A view may be declared before the tables it reads: retry each time another source gets ready.
  async createView(name, sql) {
    const self = this.source(name);
    let lastTry = false;
    for (;;) {
      try {
        await this.sql(`create or replace view ${name} as ${sql}`);
        return;
      }
      catch (error) {
        const othersLoading = Array.from(this.sources.values()).some((source) => source !== self && source.loading && !source.waiting);
        if (!othersLoading) {
          if (lastTry) {
            throw error;
          }
          lastTry = true;
          continue;
        }
        self.waiting = true;
        await new Promise((resolve) => {
          this.viewWaiters = [...(this.viewWaiters || []), resolve];
        });
        self.waiting = false;
      }
    }
  }

  // options: { timeoutMs, options } (`options`: the options of the page, <option-filter>, for the params of a file of
  // measures; the connector of a page reads them itself)
  // `models`: the names of the sources whose files of measures may answer (all by default)
  // Every answer says its contract, as an answer of a server does: window.dashboard checks it.
  async query(spec, settings = {}) {
    return { contract: CONTRACT, ...(await this.answer(spec, settings)) };
  }

  async answer(spec, { timeoutMs = 30000, options, models } = {}) {
    if (typeof spec === 'string' || spec?.mode === 'named') {
      // Named query = a source or SQL view declared in the page (<source-view name="...">). A frame of embedDashboard
      // sends it as { mode: 'named', name }.
      const name = typeof spec === 'string' ? spec : spec.name;
      await this.whenSource(name, timeoutMs);
      const { rows, columns } = await this.select(`select * from ${name}`);
      return { columns, rows, meta: {} };
    }
    // describe and tables, the queries of the components of a page with DuckDB-WASM: their columns too, from the
    // schema of the result, as every answer of rows (the data table draws them)
    if (spec.mode === 'tables') {
      return { ...(await this.select('show tables')), meta: {} };
    }
    if (spec.mode === 'semantic') {
      return this.semanticQuery(spec, timeoutMs, options, models);
    }
    if (spec.mode === 'capabilities') {
      return this.capabilities(timeoutMs);
    }
    if (spec.mode !== 'table' && spec.mode !== 'describe') {
      throw new Error(`Unsupported query mode: ${String(spec.mode).slice(0, 50)}`);
    }
    await this.whenSource(spec.table, timeoutMs);
    if (spec.mode === 'describe') {
      return { ...(await this.select(`select name as column_name, type as column_type from pragma_table_info('${spec.table}')`)), meta: {} };
    }
    // A filter set from a chart of another table only applies here if this table has the column.
    const filters = applicableFilters(spec.filters, await this.columnsOf(spec.table));
    const sql = compileSQL({ ...spec, filters }, { dateColumns: this.dateColumns });
    // The columns compileSQL selects, from the same query: `date` for a time series, `bin_width` for the bins this
    // engine computed. compileSQL compares no period: a table query has no columns of a comparison.
    const columns = columnsFor({ ...spec, period_comparison_method: null });
    try {
      return { columns, rows: await this.sql(sql), meta: { sql } };
    }
    catch (error) {
      console.error('ERROR in QUERY\n' + sql);
      throw error;
    }
  }

  // What this engine accepts ({ mode: 'capabilities' }, schema/answer.schema.json): SQL expressions in the dialect
  // of DuckDB on the tables of the page, its views by their name, and the named measures of its files of measures.
  // Asked once the sources of the page have loaded (or the time is out).
  async capabilities(timeoutMs) {
    const started = Date.now();
    while (Array.from(this.sources.values()).some((source) => source.loading) && Date.now() - started < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const files = Array.from(this.models.values()).map((model) => measuresCapabilities(model.data));
    const tables = {};
    for (const [name, source] of this.sources) {
      if (source.loaded && !source.error) {
        tables[name] = await this.columnsOf(name);
      }
    }
    // A name in two files: the first file wins, as modelFor answers it
    const unique = (items) => items.filter((item, index) => items.findIndex((other) => other.name === item.name) === index);
    return {
      capabilities: {
        modes: files.length ? ['semantic', 'table', 'named'] : ['table', 'named'],
        comparisons: files.find((file) => file.comparisons.length)?.comparisons || [],
        dialect: 'duckdb',
        ...(files.length ? {
          dictionary: {
            measures: unique(files.flatMap((file) => file.dictionary.measures)),
            dimensions: unique(files.flatMap((file) => file.dictionary.dimensions)),
          },
        } : {}),
        params: Object.assign({}, ...files.map((file) => file.params)),
        tables,
      },
    };
  }

  // Named measures: answered by the file of measures that has all the names asked, on its table.
  async semanticQuery(spec, timeoutMs, options = undefined, names = undefined) {
    const started = Date.now();
    // The sources of the page load in parallel with the first queries: wait until none is loading and one
    // file of measures is known, or until the time is out.
    for (;;) {
      const loading = Array.from(this.sources.values()).filter((source) => source.loading);
      if (!loading.length && this.models.size) {
        break;
      }
      const failed = Array.from(this.sources.values()).find((source) => source.loaded && source.error && !this.models.size);
      if (!loading.length && failed) {
        throw failed.error;
      }
      // Every table of the page is loaded, and none has a file of measures: waiting longer would change nothing
      const loaded = Array.from(this.sources.values()).some((source) => source.loaded && !source.error);
      if (Date.now() - started > timeoutMs || (!loading.length && loaded && !this.models.size && Date.now() - started > 1000)) {
        throw new Error(NO_MEASURES);
      }
      await (loading.length ? timeout(Promise.race(loading.map((source) => source.ready)), timeoutMs, 'timeout').catch(() => {}) : new Promise((resolve) => setTimeout(resolve, 50)));
    }
    const files = Array.from(this.models).filter(([name]) => !names || names.includes(name)).map(([, file]) => file);
    if (!files.length) {
      throw new Error(NO_MEASURES);
    }
    const model = modelFor(files, spec);
    // The filters of the page are shared by every component: those on a dimension this file does not have
    // come from another table, and do not apply here.
    const filters = Object.fromEntries(Object.entries(spec.filters || {}).filter(([name]) => Object.hasOwn(model.dimensions, name)));
    const { columns, rows, meta, sql } = await queryMeasures(model, { ...spec, filters: Object.keys(filters).length ? filters : null }, (query) => this.sql(query), { options: options || this.options?.() || {} });
    return { columns, rows, meta: { ...meta, sql } };
  }

}


