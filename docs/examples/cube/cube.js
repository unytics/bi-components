// The configuration of the Cube server of the example, read by `npm start` (from this folder), by the Docker
// image of docker-compose.yml (which mounts this folder as /cube/conf) and by the image of the Dockerfile (the
// Cube of https://unytics.io/bi-components/examples/cube/). Environment variables override it.
module.exports = {
  // DuckDB in memory: the model reads ../data/orders.csv itself (model/cubes/orders.yml)
  driverFactory: () => ({ type: 'duckdb' }),
  // The secret the tokens are signed with. The example's: set CUBEJS_API_SECRET to your own anywhere else.
  apiSecret: process.env.CUBEJS_API_SECRET || 'dev-secret-for-the-example',
  // No Cube Store: the cache and the queue in memory, enough for one server and no pre-aggregations
  cacheAndQueueDriver: 'memory',
  schemaPath: 'model',
  telemetry: false,
  // Where the REST API is served: /cubejs-api/v1 by default. Behind the site, under its own path
  // (/bi-components/examples/cube-api/v1): CUBE_BASE_PATH=/bi-components/examples/cube-api.
  basePath: process.env.CUBE_BASE_PATH || '/cubejs-api',

  // The pages that may call Cube from a browser (the source-cube element): CORS. The pages of this example (localhost),
  // the site and its previews. Cube refuses the others in the browser; a token is still needed for any query.
  //
  // And "null": the origin of a sandboxed frame (<iframe sandbox="allow-scripts">, no allow-same-origin), where the
  // dashboards of the playground run and ask Cube themselves. Any sandboxed frame or local file sends it: CORS does
  // not stop them, the token does. Leave it out if no frame of yours calls Cube.
  http: {
    cors: {
      origin: [
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
        'https://unytics.io',
        /^https:\/\/([a-z0-9-]+\.)?bi-components-dev(-[a-z0-9]+)?\.pages\.dev$/,
        'null',
      ],
      allowedHeaders: 'authorization,content-type,x-request-id',
      maxAge: 600,
    },
  },

  // Row-level security, applied by Cube to every query: the `countries` of the security context (the claims
  // of the token, which your backend signs) are added as a filter. The page cannot remove it: it would need
  // another token, and only the holder of the secret can sign one.
  //
  // A token without `countries` sees every country: the tokens of the parity tests and of app.py, and the
  // public token of the site. In your own model, refuse a token without the claims you expect.
  queryRewrite: (query, { securityContext }) => {
    const countries = securityContext?.countries;
    if (countries === undefined) {
      return query;
    }
    if (!Array.isArray(countries) || !countries.length || !countries.every((country) => typeof country === 'string')) {
      throw new Error('Access denied: no access to any country');
    }
    query.filters = [...(query.filters || []), { member: 'orders.country', operator: 'equals', values: countries }];
    return query;
  },
};
