// Standalone connector: `window.dashboard` powered by DuckDB-WASM, running in a Web Worker
// inside the browser. Everything is static: data files are fetched then queried locally.
//
//   <script type="module" src=".../src/connectors/duckdb-wasm.js"></script>
//   <script type="module" src=".../src/components/source_tables.js"></script>
//   <source-table name="orders" url="orders.parquet"></source-table>      (installs it: there is no default connector)
//
// The engine itself (DuckDB-WASM, the files, the SQL and the named measures) is duckdb_engine.js, which the engine of
// a Host (duckdb_host.js) uses too.
import { createDashboard, installDashboard } from '../dashboard.js';
import { saveFile } from '../export.js';
import { compileSQL, validateTableSpec, validateExpression } from './sql_compiler.js';
import { DuckDBEngine } from './duckdb_engine.js';

export { compileSQL, validateTableSpec, validateExpression };
export { startError, withoutTimeZones } from './duckdb_engine.js';


// One engine and one dashboard for the window: DuckDB-WASM starts once, and its tables stay loaded.
let duckdbDashboard;

function duckdb() {
  if (!duckdbDashboard) {
    const engine = new DuckDBEngine();
    const { dashboard, emit } = createDashboard({
      query: (spec, options) => engine.query(spec, options),
      registerSource: (config) => engine.registerSource(config),
      ready: () => document.dispatchEvent(new CustomEvent('dashboard-rendered')),
      download: (file) => saveFile(file),
      // A link of a table: a new tab, which does not know this page
      open: (url) => { window.open(url, '_blank', 'noopener,noreferrer'); },
    });
    engine.onSourceReady = (detail) => emit('sourcesReady', detail);
    // The options of the page (<option-filter>): those the file of measures names in params are params
    engine.options = () => dashboard.filters.getOptions();
    // Escape hatch for custom scripts: raw SQL on the local database.
    dashboard.sql = (query) => engine.sql(query);
    duckdbDashboard = dashboard;
  }
  return duckdbDashboard;
}

// Called by <source-table>, the only element that installs DuckDB-WASM: it is no connector by default
// (src/connectors/no_source.js). A <source-view> gives its view to whatever connector the page has. A page reached without reloading (instant navigation) may come after a page whose
// <source-api>, <source-cube> or <source-supabase> installed another connector.
export function useDuckDB() {
  if (window.dashboard !== duckdb()) {
    installDashboard(duckdb());
  }
}
