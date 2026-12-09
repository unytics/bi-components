// An MCP server whose answers are dashboards, drawn in the conversation by clients of MCP Apps.
//
//   npm install && npm start          # http://localhost:3001/mcp
//
// Three tools: bi_components_reference and show_dashboard for the model, run_queries for the interface only.
// The data: docs/examples/data/orders.csv, in DuckDB. The user of every session has a fixed profile here
// (RIGHTS); a real server takes it from the authentication of the session.

import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DuckDBInstance } from '@duckdb/node-api';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { createTools, RESOURCE_URI } from './tools.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
// The path of the endpoint: /mcp locally, /bi-components/examples/mcp-app/mcp on the site (Dockerfile)
const MCP_PATH = process.env.MCP_PATH || '/mcp';
// The interface loads this file, and its frames the bi-components.js next to it. Pin a version.
const SCRIPT = process.env.BI_COMPONENTS_HOST || 'https://cdn.jsdelivr.net/npm/bi-components@1.11.0/dist/bi-components-host.js';
// What the user of the session may see: the queries of the dashboard are restricted to these countries
const RIGHTS = { country: ['France', 'Germany', 'Italy', 'Spain'] };

// --- the data ---

const database = await DuckDBInstance.create(':memory:');
const connection = await database.connect();
const csv = path.join(HERE, '../data/orders.csv').replace(/'/g, "''");
await connection.run(`create table orders as select * from read_csv('${csv}', auto_detect = true)`);
const described = (await connection.runAndReadAll("select column_name from information_schema.columns where table_name = 'orders' order by ordinal_position")).getRowObjectsJS();
const tables = { orders: described.map((row) => row.column_name) };

// Rows as plain JSON: numbers, text, dates as YYYY-MM-DD
const plain = (value) => (
  typeof value === 'bigint' ? Number(value) :
  value instanceof Date ? value.toISOString().slice(0, 10) :
  value !== null && typeof value === 'object' ? String(value) :
  value
);
async function run(sql) {
  const rows = (await connection.runAndReadAll(sql)).getRowObjectsJS();
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, plain(value)])));
}

const tools = createTools({ tables, dateColumns: { orders: 'date' }, rights: RIGHTS, run, script: SCRIPT, domain: process.env.APP_DOMAIN });

// --- the MCP server ---

function mcpServer() {
  const server = new McpServer({ name: 'bi-components-dashboards', version: '1.0.0' });

  // The policy of the interface is given twice: in the list, for a client that reviews it when it connects,
  // and with the content, which wins
  const { mimeType, _meta } = tools.resource();
  server.registerResource('dashboard', RESOURCE_URI, { title: 'Dashboard', mimeType, _meta },
    async () => ({ contents: [tools.resource()] }));

  server.registerTool('bi_components_reference', {
    title: 'How to write a dashboard',
    description: 'Read this before show_dashboard: the tags and attributes of BI Components, the tables and columns you may query, and the rules of the frame.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async () => tools.reference());

  server.registerTool('show_dashboard', {
    title: 'Show a dashboard',
    description: 'Shows a live, cross-filtering dashboard in the conversation. html: a fragment of BI Components HTML (call bi_components_reference first). When it answers with errors, fix them and call it again.',
    inputSchema: { html: z.string().describe('The HTML of the dashboard'), title: z.string().optional().describe('A short title') },
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: RESOURCE_URI, visibility: ['model', 'app'] } },
  }, async (args) => tools.showDashboard(args));

  server.registerTool('run_queries', {
    title: 'Run the queries of a dashboard',
    description: 'Used by the dashboard itself, not by the model.',
    inputSchema: { queries: z.record(z.string(), z.any()).describe('{ id: query }') },
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: RESOURCE_URI, visibility: ['app'] } },
  }, async (args) => tools.runQueries(args));

  return server;
}

// One server and one transport per request (stateless): nothing is kept between two calls
createServer(async (request, response) => {
  if (new URL(request.url, 'http://localhost').pathname !== MCP_PATH) {
    response.writeHead(404).end(`The MCP endpoint is ${MCP_PATH}`);
    return;
  }
  const server = mcpServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  response.on('close', () => {
    transport.close();
    server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(request, response);
}).listen(PORT, () => {
  console.log(`MCP server on http://localhost:${PORT}${MCP_PATH} (interface: ${SCRIPT})`);
});
