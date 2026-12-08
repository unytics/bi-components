// The configuration of the Cube server of the example, read by `npm start` (from this folder) and by the
// Docker image (docker-compose.yml mounts this folder as /cube/conf). Environment variables override it.
module.exports = {
  // DuckDB in memory: the model reads ../data/orders.csv itself (model/cubes/orders.yml)
  driverFactory: () => ({ type: 'duckdb' }),
  // The secret the tokens are signed with. The example's: set CUBEJS_API_SECRET to your own anywhere else.
  apiSecret: process.env.CUBEJS_API_SECRET || 'dev-secret-for-the-example',
  // No Cube Store: the cache and the queue in memory, enough for one server and no pre-aggregations
  cacheAndQueueDriver: 'memory',
  schemaPath: 'model',
  telemetry: false,
};
