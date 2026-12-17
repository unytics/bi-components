// The engine of the example: the file of measures of the examples (../data/measures.json) on ../data/orders.csv,
// in DuckDB, answered as <source-api> and embedDashboard ask: { queries: { id: query } } -> { answers }.
// Your app has its own engine; this one is the engine of the package, on a file.
//
// The queries come from the dashboard, which the model wrote: each one passes sanitizeSpec, then the checks of
// the file of measures (names, not SQL). A real app adds the rights of the signed-in user (rowLevelFilters).
import path from 'node:path';
import { sanitizeSpec } from '../../../../src/connectors/host-bridge.js';
import { loadMeasures, queryMeasures } from '../../../../src/connectors/measures_engine.js';
import { CONTRACT } from '../../../../src/capabilities.js';
import { MEASURES } from './dashboard.mjs';

const MAX_QUERIES = 100;
const model = loadMeasures(MEASURES);

// answerQueries(run): the function of the route, on a database. run(sql) returns the rows.
export function answerQueries(run) {
  return async (queries) => {
    if (!queries || typeof queries !== 'object' || Array.isArray(queries) || Object.keys(queries).length > MAX_QUERIES) {
      throw new Error(`queries is an object of at most ${MAX_QUERIES} queries`);
    }
    const answers = {};
    await Promise.all(Object.entries(queries).map(async ([id, raw]) => {
      try {
        // Every answer says its contract; a query of another one, or of none, is refused by sanitizeSpec
        const { contract, columns, rows, meta } = await queryMeasures(model, sanitizeSpec(raw), run);  // its SQL stays here
        answers[id] = { contract, columns, rows, meta };
      }
      catch (error) {
        answers[id] = { contract: CONTRACT, error: String(error?.message || error).slice(0, 500) };
      }
    }));
    return answers;
  };
}

// The orders in DuckDB (@duckdb/node-api), once per server
let opening = null;
export function openOrders() {
  opening ||= (async () => {
    const { DuckDBInstance } = await import('@duckdb/node-api');
    const connection = await (await DuckDBInstance.create(':memory:')).connect();
    // From the folder of the example, where `npm run dev` runs (a bundled route has no address of its own)
    const csv = path.resolve(process.cwd(), '../data/orders.csv').replace(/'/g, "''");
    await connection.run(`create table orders as select * from read_csv('${csv}', auto_detect = true)`);
    const plain = (value) => (
      typeof value === 'bigint' ? Number(value) :
      value instanceof Date ? value.toISOString().slice(0, 10) :
      value !== null && typeof value === 'object' ? String(value) :
      value
    );
    return async (sql) => (await connection.runAndReadAll(sql)).getRowObjectsJS()
      .map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, plain(value)])));
  })();
  return opening;
}
