// The server of the application, simulated in the page to keep this example a static page. In production it is
// your backend: it runs query_data for the model with the rights of the person in the conversation, checks and signs
// the definitions of an artifact the model wrote when the Host saves it, and replays them with the rights of the
// person looking at it.
//
// What is simulated, and how:
// - the data: twelve stores in four regions, fake figures, generated in memory;
// - the SQL: this mock does not parse SQL. It knows the few queries of the scenarios (QUERIES below) and runs each
//   as a JavaScript function. A real server checks the SQL on its syntax tree (bi_components.views, check_view);
// - the signature: a hash of a secret and the SQL, not an HMAC. A real server uses HMAC-SHA256 with a key derived
//   from BIC_VIEWS_SECRET. The point shown is the same: the server runs only what it signed itself;
// - the cache: the last result of each definition is kept, so that every component of an artifact shows figures of
//   the same time. `refresh: true` computes again: a new time, and figures that moved a little.

const SECRET = 'demo-secret-never-in-the-page-in-production';

const REGIONS = { North: ['Lille', 'Amiens', 'Dunkirk'], 'Paris area': ['Paris Centre', 'Versailles', 'Nanterre'], South: ['Marseille', 'Nice', 'Toulon'], West: ['Nantes', 'Rennes', 'Brest'] };
// [revenue, tickets, average basket a year ago] per store, for November 2026
const FIGURES = {
  Lille: [182400, 2860, 67.9], Amiens: [96300, 1640, 61.2], Dunkirk: [71800, 1290, 60.1],
  'Paris Centre': [264900, 3610, 72.0], Versailles: [158200, 2150, 72.4], Nanterre: [131700, 1880, 69.1],
  Marseille: [176500, 2620, 66.3], Nice: [149800, 2110, 70.2], Toulon: [102400, 1560, 64.8],
  Nantes: [143600, 2080, 68.5], Rennes: [128900, 1870, 68.2], Brest: [84200, 1270, 66.0],
};

// A small hash (FNV-1a, 32 bits), in hexadecimal: the identifier of a definition and the fake signature
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
const normalize = (sql) => String(sql).replace(/\s+/g, ' ').trim();
export const sign = (sql) => `v1.k1.${hash(`${SECRET}\u0000${normalize(sql)}`)}${hash(`${normalize(sql)}\u0000${SECRET}`)}`;
export const definitionId = (sql) => `q_${hash(normalize(sql))}`;

// Figures that move a little at each computation after the first: a refresh shows
function stores(variation) {
  return Object.entries(REGIONS).flatMap(([region, cities]) => cities.map((store) => {
    const [revenue, tickets, basketRef] = FIGURES[store];
    const factor = variation ? 1 + (variation() - 0.5) * 0.04 : 1;
    return { region, store, revenue: Math.round(revenue * factor), tickets: Math.round(tickets * (variation ? 1 + (variation() - 0.5) * 0.02 : 1)), basket_ref: basketRef };
  }));
}
const round = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

// The queries the scenarios ask, with the columns the agent declares (label and format, once per column)
export const QUERIES = {
  total: {
    sql: `select sum(revenue) as revenue, sum(tickets) as tickets, sum(revenue) / sum(tickets) as basket
from sales where month = '2026-11'`,
    columns: [
      { name: 'revenue', type: 'decimal', label: 'Revenue', format: 'eur' },
      { name: 'tickets', type: 'integer', label: 'Tickets', format: 'int' },
      { name: 'basket', type: 'decimal', label: 'Average basket', format: 'eur' },
    ],
    run(variation) {
      const all = stores(variation);
      const revenue = all.reduce((sum, row) => sum + row.revenue, 0);
      const tickets = all.reduce((sum, row) => sum + row.tickets, 0);
      return [{ revenue, tickets, basket: round(revenue / tickets) }];
    },
  },
  regions: {
    sql: `select region, sum(revenue) as revenue, sum(tickets) as tickets, sum(revenue) / sum(tickets) as basket
from sales where month = '2026-11'
group by region order by revenue desc`,
    columns: [
      { name: 'region', type: 'text', label: 'Region' },
      { name: 'revenue', type: 'decimal', label: 'Revenue', format: 'eur' },
      { name: 'tickets', type: 'integer', label: 'Tickets', format: 'int' },
      { name: 'basket', type: 'decimal', label: 'Average basket', format: 'eur' },
    ],
    run(variation) {
      const groups = new Map();
      for (const row of stores(variation)) {
        const group = groups.get(row.region) || groups.set(row.region, { region: row.region, revenue: 0, tickets: 0 }).get(row.region);
        group.revenue += row.revenue;
        group.tickets += row.tickets;
      }
      return [...groups.values()].map((group) => ({ ...group, basket: round(group.revenue / group.tickets) })).sort((a, b) => b.revenue - a.revenue);
    },
  },
  north_stores: {
    sql: `select store, sum(revenue) / sum(tickets) as basket, avg(basket_last_year) as basket_ref,
  sum(revenue) / sum(tickets) / avg(basket_last_year) - 1 as basket_gap
from sales where month = '2026-11' and region = 'North'
group by store order by basket_gap`,
    columns: [
      { name: 'store', type: 'text', label: 'Store' },
      { name: 'basket', type: 'decimal', label: 'Average basket', format: 'eur' },
      { name: 'basket_ref', type: 'decimal', label: 'A year ago', format: 'eur' },
      { name: 'basket_gap', type: 'decimal', label: 'Basket gap', format: 'pct' },
    ],
    run(variation) {
      return stores(variation).filter((row) => row.region === 'North').map((row) => {
        const basket = row.revenue / row.tickets;
        return { store: row.store, basket: round(basket), basket_ref: row.basket_ref, basket_gap: round(basket / row.basket_ref - 1, 4) };
      }).sort((a, b) => a.basket_gap - b.basket_gap);
    },
  },
};
const BY_SQL = new Map(Object.values(QUERIES).map((query) => [normalize(query.sql), query]));

function seeded(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The demo clock: the first computation is at 10:00 UTC, each refresh some minutes later
const START = Date.parse('2026-12-09T10:00:00Z');
let clock = START;
const tick = () => new Date(clock += 7 * 60000 + 13000).toISOString().replace(/\.\d+Z$/, 'Z');
let runs = 0;
const kept = new Map();  // definition id -> the last result: { rows, computed_at }

// A new conversation of the demo starts from a clean server: 10:00 UTC, nothing kept
export function reset() {
  clock = START;
  runs = 0;
  kept.clear();
}

function execute(sql, { refresh = false } = {}) {
  const query = BY_SQL.get(normalize(sql));
  if (!query) {
    throw new Error('This demo server only knows the SQL of its scenarios');
  }
  const id = definitionId(sql);
  if (!kept.has(id)) {
    kept.set(id, { rows: query.run(null), computed_at: new Date(clock).toISOString().replace(/\.\d+Z$/, 'Z') });
  }
  else if (refresh) {
    kept.set(id, { rows: query.run(seeded(++runs)), computed_at: tick() });
  }
  return { id, query, ...kept.get(id) };
}

// The tool of the model. Returns, apart: the excerpt the model reads (bounded), and the full state entry for the
// Host: the columns, every row, the time. No SQL in it: the thread never runs a query again. Here every result is
// small: the excerpt is the whole result.
export function queryData({ sql }) {
  const { id, query, rows, computed_at } = execute(sql);
  const entry = { columns: query.columns, rows, row_count: rows.length, computed_at, certified: false };
  return { id, forModel: { id, columns: query.columns, rows: rows.slice(0, 200), computed_at }, entry };
}

// The save of an artifact the model wrote: each <source-view name="..."> holds the SQL of the model. The server
// checks it (here: a query it knows; a real server checks the syntax tree with the rights of the person) and adds
// its signature. A signature the model wrote is dropped. Returns { html, signed: [{ name, signature }] } or throws.
const VIEW_TAG = /<source-view\b([^>]*)>([\s\S]*?)<\/source-view>/gi;
const NAME = /\bname="([A-Za-z_]\w{0,62})"/;
export function saveArtifact(html) {
  const signed = [];
  const out = String(html).replace(VIEW_TAG, (whole, attributes, sql) => {
    const name = attributes.match(NAME)?.[1];
    if (!name) {
      throw new Error('A <source-view> without a valid name');
    }
    if (!BY_SQL.has(normalize(sql))) {
      throw new Error(`${name}: this demo server only signs the SQL of its scenarios`);
    }
    const signature = sign(sql);
    signed.push({ name, signature });
    const others = attributes.replace(/\s+signature="[^"]*"/gi, '');
    return `<source-view${others} signature="${signature}">${sql}</source-view>`;
  });
  return { html: out, signed };
}

// The replay of an artifact: a table-mode query of its frame (names only), the signed definition the Host read in
// the document of the artifact, and the rights of the viewer (one viewer in this demo).
export function replay(spec, view, { refresh = false } = {}) {
  if (!view?.signature || view.signature !== sign(view.sql)) {
    throw new Error(`${spec.table}: definition to sign again (the signature does not match its SQL)`);
  }
  const { rows, query, computed_at } = execute(view.sql, { refresh });
  return globalThis.answerFromRows(spec.table, { columns: query.columns, rows, computed_at }, spec, { filters: true });
}
