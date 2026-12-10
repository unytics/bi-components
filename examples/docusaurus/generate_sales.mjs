// Generates docs/examples/data/sales.csv: the fake sales of twelve stores in four regions, frozen at 10:00 UTC on
// 9 December 2026. One row per store and per day: September to December 2025 and September 2026 to 9 December 2026.
// November 2026: 1,690,700 € and 24,940 tickets. The MCP server of docs/examples/server reads it, its dates moved so
// that the last one is yesterday (load_sales of its server.py).
//   node docs/examples/data/generate_sales.mjs
import { writeFileSync } from 'node:fs';

const REGIONS = { North: ['Lille', 'Amiens', 'Dunkirk'], 'Paris area': ['Paris Centre', 'Versailles', 'Nanterre'], South: ['Marseille', 'Nice', 'Toulon'], West: ['Nantes', 'Rennes', 'Brest'] };
// [revenue, tickets] per store in November 2026, and its average basket in November 2025
const NOVEMBER = {
  Lille: [182400, 2860, 67.9], Amiens: [96300, 1640, 61.2], Dunkirk: [71800, 1290, 60.1],
  'Paris Centre': [264900, 3610, 72.0], Versailles: [158200, 2150, 72.4], Nanterre: [131700, 1880, 69.1],
  Marseille: [176500, 2620, 66.3], Nice: [149800, 2110, 70.2], Toulon: [102400, 1560, 64.8],
  Nantes: [143600, 2080, 68.5], Rennes: [128900, 1870, 68.2], Brest: [84200, 1270, 66.0],
};
// The other months against November 2026: [revenue, tickets] in 2026; in 2025, the basket against the one of November
const MONTHS = { '09': [0.90, 0.93, 0.98], 10: [0.95, 0.97, 0.99], 11: [1, 1, 1], 12: [1.30, 1.22, 1.06] };
const TODAY = '2026-12-09';
// The share of the sales of a day by day of the week, Sunday first
const WEEKDAY = [0.5, 0.8, 0.85, 0.95, 0.95, 1.1, 1.45];

// A small hash (FNV-1a, 32 bits), in hexadecimal: a noise that is the same each time
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
const noise = (text) => parseInt(hash(text), 16) / 0xffffffff;  // 0 to 1, the same each time

// An integer total spread on days in proportion to their weights, the rounding left to the largest remainders: the
// days add up to the total exactly
function spread(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((weight) => (total * weight) / sum);
  const parts = exact.map(Math.floor);
  const order = exact.map((value, i) => [value - parts[i], i]).sort((a, b) => b[0] - a[0]);
  const left = total - parts.reduce((a, b) => a + b, 0);
  for (let k = 0; k < left; k++) {
    parts[order[k][1]] += 1;
  }
  return parts;
}

// Every row of the sales: { date, region, store, revenue, tickets }. Those of 9 December are the sales of the whole
// day; at 10:00 UTC, a tenth of them are made (the shops open at 9:00 and close at 20:00).
const TODAY_SHARE = 1 / 11;
const rows = [];
for (const [region, stores] of Object.entries(REGIONS)) {
  for (const store of stores) {
    const [revenue, tickets, basketLastYear] = NOVEMBER[store];
    for (const [month, [revenueFactor, ticketsFactor, basketFactor]] of Object.entries(MONTHS)) {
      // A store moves a little more or less than the others from month to month
      const drift = month === '11' ? 1 : 1 + (noise(`${store}${month}`) - 0.5) * 0.06;
      const ticketsNow = Math.round(tickets * ticketsFactor * drift);
      const revenueNow = month === '11' ? revenue : Math.round((revenue * revenueFactor * drift) / 100) * 100;
      const ticketsThen = Math.round(ticketsNow * 0.98);
      const revenueThen = Math.round(ticketsThen * basketLastYear * basketFactor);
      for (const [year, monthRevenue, monthTickets] of [[2025, revenueThen, ticketsThen], [2026, revenueNow, ticketsNow]]) {
        const days = new Date(Date.UTC(year, Number(month), 0)).getUTCDate();
        const dates = Array.from({ length: days }, (_, i) => `${year}-${month}-${String(i + 1).padStart(2, '0')}`);
        const weights = dates.map((date) => WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()] * (0.92 + noise(`${store}${date}`) * 0.16));
        const revenues = spread(monthRevenue, weights);
        const ticketCounts = spread(monthTickets, weights);
        dates.forEach((date, i) => {
          if (date < TODAY) {
            rows.push({ date, region, store, revenue: revenues[i], tickets: ticketCounts[i] });
          }
          else if (date === TODAY) {
            rows.push({ date, region, store, revenue: Math.round(revenues[i] * TODAY_SHARE), tickets: Math.round(ticketCounts[i] * TODAY_SHARE) });
          }
        });
      }
    }
  }
}

const lines = ['date,region,store,revenue,tickets'];
for (const row of rows.sort((a, b) => (a.date + a.store < b.date + b.store ? -1 : 1))) {
  lines.push([row.date, row.region, row.store, row.revenue, row.tickets].join(','));
}
writeFileSync(new URL('./sales.csv', import.meta.url), `${lines.join('\n')}\n`);
console.log(`${rows.length} rows`);
