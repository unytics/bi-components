// The three tools of the MCP App and its resource, without the MCP SDK nor DuckDB: server.mjs gives them a
// database (`run`) and registers them. The tests of the repository call these functions directly
// (tests/mcp_example.test.mjs).
//
// The tools are those of `npx bi-components mcp` (src/mcp_server.js). What this example adds: queries in table
// mode on its own tables, within the rights of the user of the session.
//
// The server is the guard. The interface runs in the frame of the client, in the user's browser: whatever it
// sends, a query outside the tables, the columns or the rights of the user is refused here.

import { createDashboardTools, tableAnswer } from '../../../src/mcp_server.js';

export { RESOURCE_URI, DASHBOARD_RESOURCES, DASHBOARD_CSS } from '../../../src/mcp_server.js';

// tables: { name: [columns] }; dateColumns: { name: column }; rights: { dimension: [allowed values] } of the
// user of the session; run(sql): rows; script: the address of bi-components-host.js the interface loads;
// domain: the origin of your app, which ChatGPT asks for.
export function createTools({ tables, dateColumns = {}, rights = {}, run, script, domain, resources, css }) {
  const scope = Object.entries(rights).map(([dimension, values]) => `- ${dimension}: ${[].concat(values).join(', ')}`);
  return createDashboardTools({
    capabilities: { contract: '1', modes: ['table'], dialect: 'duckdb', tables },
    dateColumns,
    answer: tableAnswer({ tables, dateColumns, rights, run }),
    context: scope.length ? ['', 'The user only sees these values (any other is filtered out):', ...scope].join('\n') : '',
    script,
    domain,
    ...(resources ? { resources } : {}),
    ...(css ? { css } : {}),
  });
}
