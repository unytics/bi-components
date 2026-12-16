// DuckDB-WASM in a Host page: the engine that answers the frames of embedDashboard for dashboards written with
// <source-table> and <source-view>, as a page of their own would.
//
//   import { embedDashboard, createDuckDBEngine } from 'bi-components';   // dist/bi-components-host.js
//
//   const engine = createDuckDBEngine();
//   engine.load(html, { base: 'https://example.com/artifacts/sales/' });   // its <source-table> and <source-view>
//   const dashboard = embedDashboard(container, { html, resolveQuery: engine.resolveQuery });
//   // ...another dashboard, in the same page, without reloading it:
//   engine.load(otherHtml, { base });
//   dashboard.load(otherHtml);
//
// DuckDB-WASM starts once, with the first table or query, and is downloaded from jsDelivr then (never in the bundle,
// never in a frame: the frame keeps connect-src 'none'). A table loaded for a dashboard stays loaded: another
// dashboard that declares the same name with the same file (address, format, columns, date column, measures) uses it
// as it is; the same name with another file replaces it. What no dashboard uses any more is dropped past `maxBytes`
// (least recently used first), or when the Host says so (engine.retain(names)).
//
// The engine is the one of a page of its own (duckdb_engine.js): the same download (format, gzip, retries), the same
// time zones, the same SQL, the same named measures, the same messages. A frame is untrusted: its queries reach
// only the tables and views of the last dashboard loaded, and the expressions of table mode only their columns and
// the safe functions (validateTableSpec), as a Host that runs them as they are must.
import { DuckDBEngine } from './duckdb_engine.js';
import { validateTableSpec } from './sql_compiler.js';
import { CONTRACT } from '../capabilities.js';
import { extractSourceTables, extractViews } from '../views.js';

// What the tables no dashboard uses may hold, at most, before the least recently used are dropped: the size of their
// files once unzipped (DuckDB keeps each file in the memory of the page)
export const DEFAULT_MAX_BYTES = 256 * 1024 * 1024;

const IDENTIFIER = /^\w+$/;
const SETTINGS = ['lang', 'db', 'fetch', 'maxBytes', 'timeoutMs'];

// settings (all optional):
// - lang: the language of the messages ('fr'), else the one of the Host page; load(html, { lang }) changes it
// - maxBytes: see DEFAULT_MAX_BYTES (Infinity: never drop on its own)
// - timeoutMs: how long a query waits for its table (30 s)
// - fetch: the function that downloads the files (headers of your own); db: a DuckDB-WASM database already
//   instantiated (AsyncDuckDB), in place of the one downloaded from jsDelivr
export function createDuckDBEngine(settings = {}) {
  for (const name of Object.keys(settings)) {
    if (!SETTINGS.includes(name)) {
      throw new Error(`createDuckDBEngine has no "${name}" setting. It takes ${SETTINGS.join(', ')}`);
    }
  }
  const { lang, db, fetch: fetchImpl, maxBytes = DEFAULT_MAX_BYTES, timeoutMs = 30000 } = settings;
  if (!(typeof maxBytes === 'number' && maxBytes >= 0)) {
    throw new Error('maxBytes must be a number of bytes (Infinity: no limit)');
  }
  const core = new DuckDBEngine({ lang, db, fetch: fetchImpl });
  // name -> { kind: 'table' | 'view', key, config, ready, used }
  const entries = new Map();
  let current = [];   // the names of the last dashboard loaded
  let clock = 0;
  let startFailed = false;

  // DuckDB-WASM starts once; after a failure (the network), the next load() tries again
  function started() {
    if (startFailed) {
      core.starting = null;
      startFailed = false;
    }
    const starting = core.started;
    starting.catch(() => {
      if (core.starting === starting) {
        startFailed = true;
      }
    });
    return starting;
  }

  // Forgets a name at once, so that a query on it waits for the next source of this name (a query already waiting for a
  // source not loading yet keeps waiting for the next), then removes what the source left in the database once its
  // registration, if running, is done. `previous`: the entry replaced or removed.
  function release(name, previous) {
    const source = core.sources.get(name);
    if (source && (source.loading || source.loaded)) {
      core.detach(name);
    }
    return Promise.resolve(previous?.ready).catch(() => {}).then(() => core.drop(name));
  }

  function declare(name, kind, config) {
    const key = JSON.stringify([kind, config]);
    const before = entries.get(name);
    const failed = before && core.sources.get(name)?.error;
    clock += 1;
    if (before && before.key === key && !failed) {
      before.used = clock;
      return before;
    }
    const cleared = before ? release(name, before) : Promise.resolve();
    const entry = { kind, key, config, used: clock };
    // (replaced or removed before its turn came: never registered)
    entry.ready = cleared.then(() => (entries.get(name) === entry ? core.registerSource({ name, ...config }) : undefined));
    entries.set(name, entry);
    return entry;
  }

  // Drops the least recently used tables of other dashboards until those left fit in maxBytes; with them, the views
  // of other dashboards (a view may read a table dropped)
  async function evict() {
    const bytes = (name) => core.files.get(name)?.bytes || 0;
    let total = Array.from(entries.keys()).reduce((sum, name) => sum + bytes(name), 0);
    const others = Array.from(entries).filter(([name, entry]) => entry.kind === 'table' && !current.includes(name)).sort(([, a], [, b]) => a.used - b.used);
    const dropped = [];
    for (const [name] of others) {
      if (total <= maxBytes) {
        break;
      }
      total -= bytes(name);
      dropped.push(name);
    }
    if (dropped.length) {
      const views = Array.from(entries).filter(([name, entry]) => entry.kind === 'view' && !current.includes(name)).map(([name]) => name);
      await remove([...dropped, ...views]);
    }
    return dropped;
  }

  function remove(names) {
    return Promise.all(names.map((name) => {
      const entry = entries.get(name);
      entries.delete(name);
      return release(name, entry);
    }));
  }

  // The names a query may reach, or a refusal that says which exist
  function allowed(name, names) {
    if (typeof name !== 'string' || !names.includes(name) || !entries.has(name)) {
      throw new Error(`Table "${String(name).slice(0, 100)}" is not available: the dashboard declares ${names.length ? names.map((known) => `"${known}"`).join(', ') : 'no <source-table>'}`);
    }
  }

  async function query(spec, { names = current, options, timeoutMs: wait = timeoutMs } = {}) {
    if (typeof spec === 'string') {
      spec = { contract: CONTRACT, mode: 'named', name: spec };
    }
    const mode = spec?.mode;
    if (mode === 'named') {
      allowed(spec.name, names);
      return core.query({ contract: spec.contract, mode: 'named', name: spec.name }, { timeoutMs: wait });
    }
    if (mode === 'semantic') {
      return core.query(spec, { timeoutMs: wait, options, models: names });
    }
    if (mode !== 'table') {
      throw new Error(`Unsupported query mode: ${String(mode).slice(0, 50)}`);
    }
    allowed(spec.table, names);
    await core.whenSource(spec.table, wait);
    // The expressions of the frame read the columns of this table only, with safe functions
    validateTableSpec(spec, { [spec.table]: await core.columnsOf(spec.table) });
    return core.query(spec, { timeoutMs: wait });
  }

  const engine = {
    // Reads the <source-table> and <source-view> of a dashboard and loads them (those already loaded with the same
    // file stay as they are). Resolves once every one is ready or failed: { tables, views, errors: [{ name, message }] }.
    // A query does not need to wait for it: it waits for its table. Options: base (the address the files of the
    // dashboard are relative to, the Host page by default), lang (of the messages).
    async load(html, { base = globalThis.document?.baseURI, lang: language } = {}) {
      if (language) {
        core.lang = language;
      }
      const absolute = (url) => {
        try {
          return base ? new URL(url, base).href : url;
        }
        catch {
          return url;
        }
      };
      const { tables } = extractSourceTables(html);
      const { views } = extractViews(html);
      const errors = [];
      const loading = [];
      const names = { tables: [], views: [] };
      for (const table of tables) {
        if (!IDENTIFIER.test(table.name) || !table.url) {
          errors.push({ name: table.name, message: `<source-table name="${table.name.slice(0, 60)}"> needs a name (letters, digits, _) and a url` });
          continue;
        }
        names.tables.push(table.name);
        loading.push([table.name, declare(table.name, 'table', {
          url: absolute(table.url),
          format: table.format || undefined,
          columns: table.columns || undefined,
          dateColumn: table.date_column || undefined,
          measures: table.measures_file ? absolute(table.measures_file) : undefined,
        })]);
      }
      for (const view of views) {
        if (!IDENTIFIER.test(view.name) || !view.sql) {
          errors.push({ name: view.name, message: `<source-view name="${view.name.slice(0, 60)}"> needs a name (letters, digits, _) and one SELECT` });
          continue;
        }
        names.views.push(view.name);
        loading.push([view.name, declare(view.name, 'view', { sql: view.sql, dateColumn: view.date_column || undefined })]);
      }
      current = [...names.tables, ...names.views];
      if (loading.length) {
        started();
      }
      for (const [name, entry] of loading) {
        try {
          await entry.ready;
        }
        catch (error) {
          errors.push({ name, message: error?.message || String(error) });
          continue;
        }
        const failed = core.sources.get(name)?.error;
        if (failed) {
          errors.push({ name, message: failed.message || String(failed) });
        }
      }
      await evict();
      return { ...names, errors };
    },
    // The resolveQuery of embedDashboard: (spec) -> { contract, columns, rows, meta }, on the tables and views of the last dashboard loaded
    resolveQuery: (spec) => query(spec),
    // The same, with options: names (the tables and views it may reach; those of the last load() by default), options
    // (the options of the viewer, dashboard.state.options, for the params of a file of measures), timeoutMs
    query,
    // Keeps these tables and views, drops every other one (their memory is given back)
    retain(names = []) {
      const kept = new Set(names);
      return remove(Array.from(entries.keys()).filter((name) => !kept.has(name)));
    },
    // Raw SQL on the database of the Host: for the Host's own code, never for a frame
    sql: (text) => core.sql(text),
    // What is loaded: [{ name, kind, url, bytes, ready, error }]
    get tables() {
      return Array.from(entries).map(([name, entry]) => {
        const source = core.sources.get(name);
        return {
          name,
          kind: entry.kind,
          ...(entry.config.url ? { url: entry.config.url } : {}),
          bytes: core.files.get(name)?.bytes || 0,
          ready: Boolean(source?.loaded && !source.loading),
          error: source?.error?.message || null,
        };
      });
    },
    // How many times DuckDB-WASM was started (once, unless it failed and a load() tried again)
    get starts() {
      return core.startCount || 0;
    },
  };
  return engine;
}
