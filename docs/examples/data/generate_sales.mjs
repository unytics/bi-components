// Generates docs/examples/data/sales.csv: the fake sales of the prototype of a conversation that keeps its figures
// (docs/examples/conversation-artifacts/mock_server.js), frozen at 10:00 UTC on 9 December 2026. One row per store
// and per day: twelve stores in four regions, September to December 2025 and September 2026 to 9 December 2026.
// November 2026: 1,690,700 € and 24,940 tickets. The MCP server of docs/examples/mcp-app reads it, its dates moved so
// that the last one is yesterday (load_sales of its server.py).
//   node docs/examples/data/generate_sales.mjs
import { writeFileSync } from 'node:fs';
import { query, reset } from '../conversation-artifacts/mock_server.js';

reset();
const { rows } = query({ metrics: ['revenue', 'tickets'], dimensions: ['region', 'store'], date_granularity: 'day' });
const lines = ['date,region,store,revenue,tickets'];
for (const row of rows.sort((a, b) => (a.date + a.store < b.date + b.store ? -1 : 1))) {
  lines.push([row.date, row.region, row.store, row.revenue, row.tickets].join(','));
}
writeFileSync(new URL('./sales.csv', import.meta.url), `${lines.join('\n')}\n`);
console.log(`${rows.length} rows`);
