// bi-components mcp: an MCP server whose answers are dashboards, drawn in the conversation by clients of MCP Apps
// (Claude, ChatGPT, VS Code...). The tools and the protocol are in src/mcp_server.js; this file reads the options,
// connects the engine, and speaks over stdio or HTTP.
//
//   bi-components mcp --engine https://example.com/api/queries [--header "Authorization: Bearer ..."]
//   bi-components mcp --csv orders.csv [--measures measures.json]       (DuckDB: npx -p @duckdb/node-api)
//   bi-components mcp ... --port 3001                                     (HTTP on /mcp, in place of stdio)
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createDashboardTools, createMcpHandler, tableAnswer, MAX_ROWS } from '../src/mcp_server.js';
import { fetchCapabilities, CONTRACT } from '../src/capabilities.js';
import { loadMeasures, queryMeasures, MeasuresError } from '../src/connectors/measures_engine.js';
import { measuresCapabilities } from '../src/measures.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

export const MCP_USAGE = `Usage: bi-components mcp (--engine <url> | --csv <file.csv>) [options]

An MCP server whose tool show_dashboard draws a dashboard in the conversation (MCP Apps), answered by your engine.
It speaks over the standard input and output, or over HTTP with --port.

The engine, one of:
  --engine <url>                 The endpoint of an engine that follows the contract: one POST of { queries } per
                                 render, answered with { answers }. It is asked { "mode": "capabilities" } once: its
                                 names and tables are given to the model, and each dashboard is checked against them.
  --csv <file.csv>               A CSV file, queried with DuckDB in this process. Several: --csv a.csv --csv b.csv.
                                 name=file.csv gives the name of its table (by default, the name of the file).
                                 Needs @duckdb/node-api: npx -p bi-components -p @duckdb/node-api bi-components mcp ...

With --engine:
  --header "Name: value"         A header of every request to the engine (an API key). Several are allowed.
With --csv:
  --measures <file.json>         A file of measures, in JSON: the dashboards use its named measures, on the first
                                 CSV file. Without it, they use SQL expressions on the columns of the files.
  --date-columns orders=date     The date column of each table, in table mode (by default, its first DATE column)

The server:
  --port <number>                HTTP on http://127.0.0.1:<port>/mcp (stateless), in place of stdio
  --host <address>               The address HTTP listens on (127.0.0.1)
  --script <url>                 The bi-components-host.js the interface loads (jsDelivr, version ${VERSION})
  --domain <origin>              The origin of your app, given as _meta.ui.domain (ChatGPT asks for it)

In Claude Desktop (claude_desktop_config.json):
  { "mcpServers": { "dashboards": { "command": "npx", "args": ["bi-components", "mcp", "--engine", "https://..."] } } }
`;

export class McpUsageError extends Error {}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function parseMcpArgs(args) {
  const options = { csv: [], headers: {}, host: '127.0.0.1' };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const [name, inline] = arg.split(/=(.*)/s);
    const value = () => {
      const given = inline ?? args[index += 1];
      if (given === undefined) {
        throw new McpUsageError(`${name} needs a value`);
      }
      return given;
    };
    if (name === '--engine') {
      options.engine = value();
      try {
        if (!/^https?:$/.test(new URL(options.engine).protocol)) {
          throw new Error();
        }
      }
      catch {
        throw new McpUsageError(`--engine is the http(s) address of the endpoint of the engine, not "${options.engine}"`);
      }
    }
    else if (name === '--header') {
      const header = value();
      const match = header.match(/^([\w-]+)\s*:\s*(.*)$/);
      if (!match) {
        throw new McpUsageError(`--header is "Name: value", not "${header.slice(0, 60)}"`);
      }
      options.headers[match[1]] = match[2];
    }
    else if (name === '--csv') {
      const given = value();
      const pair = given.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/);
      const file = pair ? pair[2] : given;
      const table = pair ? pair[1] : path.basename(file).replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_]/g, '_').replace(/^(?=\d)/, '_');
      if (!NAME.test(table) || options.csv.some((item) => item.table === table)) {
        throw new McpUsageError(`--csv: give each file a table name of its own: --csv ${table || 'orders'}2=${file}`);
      }
      options.csv.push({ table, file: path.resolve(file) });
    }
    else if (name === '--measures') {
      options.measures = value();
      if (/\.ya?ml$/i.test(options.measures)) {
        throw new McpUsageError(`--measures reads JSON. Write it with: python -m bi_components measures ${options.measures} --json > measures.json`);
      }
    }
    else if (name === '--date-columns') {
      const pairs = value().split(',').map((pair) => pair.split('=').map((word) => word.trim()));
      if (pairs.some((pair) => pair.length !== 2 || !pair[0] || !pair[1])) {
        throw new McpUsageError('--date-columns is table=column, separated by commas: --date-columns orders=date,returns=day');
      }
      options.dateColumns = Object.fromEntries(pairs);
    }
    else if (name === '--port') {
      options.port = Number(value());
      if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
        throw new McpUsageError('--port is a number, such as 3001');
      }
    }
    else if (name === '--host' || name === '--script' || name === '--domain') {
      options[name.slice(2)] = value();
    }
    else {
      throw new McpUsageError(`Unknown option: ${arg}`);
    }
  }
  if (!options.engine === !options.csv.length) {
    throw new McpUsageError(options.engine ? '--engine or --csv: one of the two' : 'Which engine? Give --engine <url>, or --csv <file.csv>');
  }
  if (options.engine && (options.measures || options.dateColumns)) {
    throw new McpUsageError('--measures and --date-columns go with --csv: the engine knows its measures');
  }
  if (!options.engine && Object.keys(options.headers).length) {
    throw new McpUsageError('--header goes with --engine');
  }
  return options;
}

const log = (message) => process.stderr.write(`bi-components mcp: ${message}\n`);


// ---------------------------------------------------------------------------
// The engines
// ---------------------------------------------------------------------------

// A remote engine: one POST of the queries of a render, as <source-api> sends them
function remoteEngine({ engine, headers }) {
  return async () => {
    const capabilities = await fetchCapabilities(engine, { headers });
    if (!capabilities) {
      log(`${engine} does not answer { "mode": "capabilities" }: the model is not told its names, and only the tags are checked`);
    }
    async function answerAll(queries) {
      const response = await fetch(engine, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ queries }),
        signal: AbortSignal.timeout(60000),
      });
      if (!response.ok) {
        throw new Error(`The engine answered ${response.status} ${response.statusText}`.trim());
      }
      return (await response.json())?.answers;
    }
    return { capabilities, answerAll };
  };
}

// Rows as plain JSON: numbers, text, dates as YYYY-MM-DD
function plain(value) {
  if (typeof value === 'bigint') {
    return Number(value);
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, value.getUTCHours() || value.getUTCMinutes() || value.getUTCSeconds() ? 19 : 10);
  }
  return value !== null && typeof value === 'object' ? String(value) : value;
}

// DuckDB in this process: @duckdb/node-api when it is installed, otherwise DuckDB-WASM (the dev dependency of the
// repository, which the tests use). run(sql) returns the rows.
export async function openDuckDB() {
  try {
    const { DuckDBInstance } = await import('@duckdb/node-api');
    const connection = await (await DuckDBInstance.create(':memory:')).connect();
    return async (sql) => (await connection.runAndReadAll(sql)).getRowObjectsJS().map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, plain(value)])));
  }
  catch (error) {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND') {
      throw error;
    }
  }
  let duckdb;
  let dist;
  try {
    const require = createRequire(import.meta.url);
    duckdb = require('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
    dist = path.dirname(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs'));
  }
  catch {
    throw new McpUsageError('--csv needs DuckDB: npx -p bi-components -p @duckdb/node-api bi-components mcp --csv ..., or npm install @duckdb/node-api');
  }
  const bundles = {
    mvp: { mainModule: path.join(dist, 'duckdb-mvp.wasm'), mainWorker: path.join(dist, 'duckdb-node-mvp.worker.cjs') },
    eh: { mainModule: path.join(dist, 'duckdb-eh.wasm'), mainWorker: path.join(dist, 'duckdb-node-eh.worker.cjs') },
  };
  const db = await duckdb.createDuckDB(bundles, new duckdb.VoidLogger(), duckdb.NODE_RUNTIME);
  await db.instantiate();
  db.open({ query: { castBigIntToDouble: true } });
  const connection = db.connect();
  return async (sql) => {
    const table = connection.query(sql);
    // Arrow gives a date as milliseconds: written as a date, as the other engines do
    const dates = table.schema.fields.filter((field) => /^(Date|Timestamp)/.test(String(field.type))).map((field) => field.name);
    return table.toArray().map((row) => {
      const values = Object.fromEntries(Object.entries(row.toJSON()).map(([key, value]) => [key, plain(value)]));
      for (const name of dates) {
        if (typeof values[name] === 'number') {
          values[name] = plain(new Date(values[name]));
        }
      }
      return values;
    });
  };
}

// CSV files in DuckDB: named measures with a file of measures, SQL expressions on their columns without
function csvEngine({ csv, measures, dateColumns }) {
  return async () => {
    const run = await openDuckDB();
    const sqlText = (value) => `'${value.replace(/'/g, "''")}'`;
    const tables = {};
    const dates = {};
    for (const { table, file } of csv) {
      try {
        statSync(file);
      }
      catch (error) {
        throw new McpUsageError(`--csv: cannot read ${file} (${error.code || error.message})`);
      }
      await run(`create table "${table}" as select * from read_csv(${sqlText(file)}, auto_detect = true)`);
      const columns = await run(`select column_name, data_type from information_schema.columns where table_name = ${sqlText(table)} order by ordinal_position`);
      tables[table] = columns.map((column) => column.column_name);
      const date = columns.find((column) => column.data_type === 'DATE');
      if (date) {
        dates[table] = date.column_name;
      }
    }
    if (measures) {
      let json;
      try {
        json = JSON.parse(readFileSync(measures, 'utf8'));
      }
      catch (error) {
        throw new McpUsageError(`--measures: cannot read ${measures} as JSON (${error.message})`);
      }
      let model;
      try {
        model = loadMeasures(json, { source: measures, defaults: { table: csv[0].table } });
      }
      catch (error) {
        throw error instanceof MeasuresError ? new McpUsageError(error.message) : error;
      }
      return {
        capabilities: measuresCapabilities(model.data),
        answer: async (spec) => {
          const { rows, meta } = await queryMeasures(model, spec, run, { maxLimit: MAX_ROWS });  // its SQL stays here
          return { rows, meta };
        },
      };
    }
    const dateColumnsOf = { ...dates, ...dateColumns };
    return {
      capabilities: { contract: CONTRACT, modes: ['table'], dialect: 'duckdb', tables },
      dateColumns: dateColumnsOf,
      answer: tableAnswer({ tables, dateColumns: dateColumnsOf, run }),
    };
  };
}

// The tools and the protocol, on the engine of the options
export async function mcpHandler(options) {
  const connect = options.engine ? remoteEngine(options) : csvEngine(options);
  const { capabilities, answer, answerAll, dateColumns } = await connect();
  const script = options.script || `https://cdn.jsdelivr.net/npm/bi-components@${VERSION}/dist/bi-components-host.js`;
  const tools = createDashboardTools({ capabilities, answer, answerAll, dateColumns, script, domain: options.domain });
  return createMcpHandler(tools, { name: 'bi-components', version: VERSION });
}


// ---------------------------------------------------------------------------
// The transports
// ---------------------------------------------------------------------------

// stdio: one JSON-RPC message per line, in and out. Nothing else is written on the standard output.
function serveStdio(handler) {
  const write = (message) => {
    if (message) {
      process.stdout.write(`${JSON.stringify(message)}\n`);
    }
  };
  const pending = new Set();
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on('line', (line) => {
    if (!line.trim()) {
      return;
    }
    let message;
    try {
      message = JSON.parse(line);
    }
    catch {
      write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    const answered = handler.handle(message).then(write).finally(() => pending.delete(answered));
    pending.add(answered);
  });
  // The client closed the input: the answers on their way are written, then the server stops
  lines.on('close', () => Promise.allSettled([...pending]).then(() => process.exit(0)));
  log('ready on stdio');
}

// HTTP, stateless: each POST to /mcp holds one message (or a batch), answered as JSON. A page of another origin
// is refused (DNS rebinding): a client of MCP sends no Origin, or the one of the server.
function serveHttp(handler, { port, host }) {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname !== '/mcp') {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('The MCP endpoint is /mcp');
      return;
    }
    const origin = request.headers.origin;
    const sameHost = (value) => {
      try {
        return new URL(value).host === request.headers.host;
      }
      catch {
        return false;  // "null", or not an address
      }
    };
    if (origin && !sameHost(origin)) {
      response.writeHead(403, { 'content-type': 'text/plain' }).end('Forbidden origin');
      return;
    }
    if (request.method !== 'POST') {
      response.writeHead(405, { allow: 'POST', 'content-type': 'text/plain' }).end('POST a JSON-RPC message');
      return;
    }
    let body = '';
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 1_000_000) {
        response.writeHead(413).end();
        return;
      }
    }
    let message;
    try {
      message = JSON.parse(body);
    }
    catch {
      response.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
      return;
    }
    let answer;
    try {
      answer = await handler.handle(message);
    }
    catch (error) {
      log(`error: ${error?.stack || error}`);
      response.writeHead(500, { 'content-type': 'text/plain' }).end('Internal error');
      return;
    }
    if (!answer) {
      response.writeHead(202).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
  });
  server.listen(port, host, () => {
    const { port: actual } = server.address();
    log(`MCP server on http://${host.includes(':') ? `[${host}]` : host}:${actual}/mcp`);
  });
  return server;
}

export async function mcp(args) {
  const options = parseMcpArgs(args);
  const handler = await mcpHandler(options);
  if (options.port !== undefined) {
    serveHttp(handler, options);
  }
  else {
    serveStdio(handler);
  }
}
