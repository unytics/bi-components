// The source of dist/bi-components-duckdb.js: the engine of a Host for dashboards written with <source-table> and
// <source-view> (src/connectors/duckdb_host.js). createDuckDBEngine of bi-components-host.js imports this file, next to
// it, the first time an engine loads a dashboard: a Host without <source-table> never downloads it. It can also be
// imported directly (bi-components/duckdb). DuckDB-WASM itself comes from jsDelivr when the first table needs it.
export { createDuckDBEngine, DEFAULT_MAX_BYTES } from './connectors/duckdb_host.js';
