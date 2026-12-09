// The server of the application, simulated in the page to keep this example a static page. In production it is
// your backend: it runs query_data for the model with the rights of the person in the conversation, answers the
// named measures of an artifact, checks the <source-view> of an artifact the model wrote when the Host saves it,
// and, at each run, checks their SQL again and replays them with the rights of the person looking at it.
//
// What is simulated, and how:
// - the data: one table, `sales`, one row per store and per day: twelve stores in four regions, from September to
//   December 2025 and from September 2026 to today (9 December 2026, the day of the conversation). Fake figures,
//   generated in memory. The sales of today grow with the clock of the demo: a refresh brings the last ones;
// - the engine: three named measures (revenue, tickets, basket) and two dimensions (region, store), with the period
//   and the filters of the page, and the comparison with a year earlier (yoy). It declares them in its capabilities,
//   with their labels and formats, which the components show;
// - the SQL: this mock does not parse SQL. It knows the few statements of the scenarios (SQL below) and runs each as
//   a JavaScript function. On a view, it computes the expressions of the components (sum(...) and + - * /) on the
//   rows of the view, after the period and the filters of the page. A real server checks the SQL on its syntax
//   tree (bi_components.views, check_view) and runs it on the database;
// - no signature: the server checks the SQL of a view at the save and again at each run (one SELECT, allowed tables
//   only, no date written in it), then applies the rights of the viewer. A viewer who changed a view can only run a
//   SELECT on the allowed tables within their own rights, which query_data gives them already;
// - the rights: one viewer, who sees every store.

// The tables a <source-view> may read. A real server takes them from its configuration (bi_components.views).
const ALLOWED_TABLES = ['sales'];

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

// A small hash (FNV-1a, 32 bits), in hexadecimal: the identifier of a query
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
const normalize = (sql) => String(sql).replace(/\s+/g, ' ').trim();
// The identifier of a result of query_data: a hash of its SQL, or of its query of named measures
export const queryId = (request) => `q_${hash(request.sql ? normalize(request.sql) : JSON.stringify(request))}`;
const round = (value, digits = 2) => (value === null || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits);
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

// Every row of `sales` but those of today, which depend on the clock: { date, region, store, revenue, tickets }
const DAYS = [];   // the rows up to yesterday
const LAST = [];   // the rows of today, for the whole day: the clock takes a part of them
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
          const row = { date, region, store, revenue: revenues[i], tickets: ticketCounts[i] };
          if (date < TODAY) {
            DAYS.push(row);
          }
          else if (date === TODAY) {
            LAST.push(row);
          }
        });
      }
    }
  }
}

// The demo clock: the first computation is at 10:00 UTC, each refresh some minutes later. The shops open at 9:00
// and close at 20:00: at 10:00, a tenth of the sales of today are in the table.
const START = Date.parse(`${TODAY}T10:00:00Z`);
let clock = START;
const now = () => new Date(clock).toISOString().replace(/\.\d+Z$/, 'Z');
let sales = [];
function load() {
  const open = Math.min(1, Math.max(0, (clock - Date.parse(`${TODAY}T09:00:00Z`)) / (11 * 3600000)));
  sales = [...DAYS, ...LAST.map((row) => ({ ...row, revenue: Math.round(row.revenue * open), tickets: Math.round(row.tickets * open) }))];
}
load();

// A new conversation of the demo starts from a clean server: 10:00 UTC
export function reset() {
  clock = START;
  load();
}

// "Refresh": the figures as they are now. The clock moves on, and the sales made since then are in the table.
export function refresh() {
  clock += 7 * 60000 + 13000;
  load();
  return now();
}

// ------------------------------ the engine: named measures ------------------------------

const MEASURES = [
  { name: 'revenue', label: 'Revenue', format: 'eur', description: 'Sales including VAT, in euros', type: 'decimal' },
  { name: 'tickets', label: 'Tickets', format: 'int', description: 'Number of receipts', type: 'integer' },
  { name: 'basket', label: 'Average basket', format: 'eur', description: 'Revenue per ticket', type: 'decimal' },
];
const DIMENSIONS = [{ name: 'region', label: 'Region' }, { name: 'store', label: 'Store' }];
const MEASURE = Object.fromEntries(MEASURES.map((item) => [item.name, item]));
const DIMENSION = Object.fromEntries(DIMENSIONS.map((item) => [item.name, item]));
const COLUMNS_OF_SALES = ['date', 'region', 'store', 'revenue', 'tickets'];

// What the engine accepts, as it answers { mode: 'capabilities' }: its measures and dimensions with their labels and
// formats, the comparison with a year earlier, and the table a <source-view> may read
export function capabilities() {
  return {
    contract: '1',
    modes: ['semantic', 'table'],
    comparisons: [{ name: 'yoy', label: 'Same period a year earlier' }],
    dictionary: {
      measures: MEASURES.map(({ type, ...item }) => item),
      dimensions: DIMENSIONS,
    },
    views: { dialect: 'duckdb', tables: { sales: COLUMNS_OF_SALES } },
  };
}

// The rows of a period and of the filters of the page. A filter is a value or a list of values.
function select(rows, { date_range: range, filters }, columns) {
  let selected = rows;
  if (range) {
    selected = selected.filter((row) => row.date >= range[0] && row.date <= range[1]);
  }
  for (const [name, value] of Object.entries(filters || {})) {
    if (value === null || value === undefined || !columns.includes(name)) {
      continue;  // a filter on a column this table does not have does not apply to it
    }
    if (typeof value === 'object' && !Array.isArray(value)) {
      throw new Error(`${name}: this demo server takes a value or a list of values, not a condition`);
    }
    const allowed = [].concat(value).map(String);
    selected = selected.filter((row) => allowed.includes(String(row[name])));
  }
  return selected;
}

const GRAINS = { day: (date) => date, month: (date) => `${date.slice(0, 7)}-01` };

// The rows grouped by `keys` ([{ name, of(row) }]), each group with the rows it holds
function groups(rows, keys) {
  const found = new Map();
  for (const row of rows) {
    const values = keys.map((key) => key.of(row));
    const id = JSON.stringify(values);
    if (!found.has(id)) {
      found.set(id, { values, rows: [] });
    }
    found.get(id).rows.push(row);
  }
  return [...found.values()];
}

const total = (rows, column) => rows.reduce((sum, row) => sum + (row[column] ?? 0), 0);
const MEASURE_OF = {
  revenue: (rows) => total(rows, 'revenue'),
  tickets: (rows) => total(rows, 'tickets'),
  basket: (rows) => round(total(rows, 'revenue') / total(rows, 'tickets')),
};

function sortRows(rows, sortBy, ascending, fallback) {
  const key = sortBy || fallback;
  if (!key) {
    return rows;
  }
  const direction = (sortBy ? ascending : key === 'date') ? 1 : -1;
  return rows.sort((a, b) => (a[key] === b[key] ? 0 : a[key] === null ? 1 : b[key] === null ? -1 : a[key] < b[key] ? -direction : direction));
}

// A query of named measures (mode "semantic"), as the sandbox sends it once sanitizeSpec has checked it: the
// measures, the dimensions, the period and the filters of the page, the comparison. Returns { rows, meta }.
export function query(spec) {
  const metrics = spec.metrics || [];
  const dimensions = spec.dimensions || [];
  const unknown = [...metrics.filter((name) => !MEASURE[name]), ...dimensions.filter((name) => !DIMENSION[name])];
  if (unknown.length) {
    throw new Error(`Unknown measure or dimension: ${unknown.join(', ')}. Measures: ${Object.keys(MEASURE).join(', ')}; dimensions: ${Object.keys(DIMENSION).join(', ')}`);
  }
  if (spec.date_granularity && !GRAINS[spec.date_granularity]) {
    throw new Error(`This demo engine groups by day or month, not by ${spec.date_granularity}`);
  }
  const comparing = spec.period_comparison_method && spec.date_range && metrics.length;
  if (comparing && spec.period_comparison_method !== 'yoy') {
    throw new Error('This demo engine compares with a year earlier only (yoy)');
  }
  const time = spec.date_granularity ? [{ name: 'date', of: (row) => GRAINS[spec.date_granularity](row.date) }] : [];
  const keys = [...time, ...dimensions.map((name) => ({ name, of: (row) => row[name] }))];
  const answer = (rows) => groups(rows, keys).map((group) => ({
    ...Object.fromEntries(keys.map((key, i) => [key.name, group.values[i]])),
    ...Object.fromEntries(metrics.map((name) => [name, MEASURE_OF[name](group.rows)])),
  }));
  let rows = answer(select(sales, spec, COLUMNS_OF_SALES));
  const meta = {
    labels: Object.fromEntries([...metrics, ...dimensions].map((name) => [name, (MEASURE[name] || DIMENSION[name]).label])),
    formats: Object.fromEntries(metrics.map((name) => [name, MEASURE[name].format])),
    computed_at: now(),
    certified: true,
  };
  if (time.length) {
    meta.time_col = 'date';
  }
  if (comparing) {
    // The same rows one year earlier, matched on the dimensions (and on the day or month, one year later)
    const earlier = (date) => `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`;
    const later = (date) => `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
    const previous = answer(select(sales, { ...spec, date_range: spec.date_range.map(earlier) }, COLUMNS_OF_SALES));
    const keyOf = (row, shift) => JSON.stringify(keys.map((key) => (key.name === 'date' && shift ? shift(row.date) : row[key.name])));
    const before = new Map(previous.map((row) => [keyOf(row, later), row]));
    rows = rows.map((row) => ({ ...row, ...Object.fromEntries(metrics.map((name) => [`${name}_prev`, before.get(keyOf(row))?.[name] ?? null])) }));
    meta.comparisons = Object.fromEntries(metrics.map((name) => [name, `${name}_prev`]));
  }
  rows = sortRows(rows, spec.sort_by, spec.sort_ascending, time.length ? 'date' : metrics[0]);
  meta.row_count = rows.length;
  return { rows: spec.limit ? rows.slice(0, spec.limit) : rows, meta };
}

// ------------------------------ the SQL the mock knows ------------------------------

// Each statement of the scenarios, and how it runs. A real server runs any SQL it accepts, on the database.
export const SQL = {
  // query_data, from the conversation: the basket of the stores of the North in November 2026, against November
  // 2025. Exploration: its period is the one of the question, and its result stays in the state of the thread.
  north_stores: `select s.store,
  sum(s.revenue) / sum(s.tickets) as basket,
  sum(ly.revenue) / sum(ly.tickets) as basket_ref,
  (sum(s.revenue) / sum(s.tickets)) / (sum(ly.revenue) / sum(ly.tickets)) - 1 as basket_gap
from sales s
join sales ly on ly.store = s.store and ly.date = s.date - interval 1 year
where s.region = 'North' and s.date between '2026-11-01' and '2026-11-30'
group by s.store order by basket_gap`,
  // A <source-view> of an artifact: the revenue of each store and day, next to the revenue of its region that day.
  // The total of the region is a window, computed before the filters of the page: when the page keeps one store
  // or one region, the share of a store is still its share of its whole region. The view has no period: the
  // period of the page applies to its column `date`.
  region_share: `select date, region, store, revenue,
  sum(revenue) over (partition by region, date) as region_revenue
from sales`,
};

// The statements query_data runs for the model: their result, with its columns
const EXPLORATIONS = {
  [normalize(SQL.north_stores)]: {
    columns: [
      { name: 'store', type: 'text', label: 'Store' },
      { name: 'basket', type: 'decimal', label: 'Average basket', format: 'eur' },
      { name: 'basket_ref', type: 'decimal', label: 'A year ago', format: 'eur' },
      { name: 'basket_gap', type: 'decimal', label: 'Basket gap', format: 'pct' },
    ],
    run() {
      const now = groups(select(sales, { date_range: ['2026-11-01', '2026-11-30'], filters: { region: 'North' } }, COLUMNS_OF_SALES), [{ of: (row) => row.store }]);
      return now.map(({ values: [store], rows }) => {
        const then = select(sales, { date_range: ['2025-11-01', '2025-11-30'], filters: { store } }, COLUMNS_OF_SALES);
        const basket = total(rows, 'revenue') / total(rows, 'tickets');
        const basketRef = total(then, 'revenue') / total(then, 'tickets');
        return { store, basket: round(basket), basket_ref: round(basketRef), basket_gap: round(basket / basketRef - 1, 4) };
      }).sort((a, b) => a.basket_gap - b.basket_gap);
    },
  },
};
// The statements a <source-view> may hold: their columns and their rows, before the period and the filters of the page
const VIEWS = {
  [normalize(SQL.region_share)]: {
    columns: ['date', 'region', 'store', 'revenue', 'region_revenue'],
    labels: { region: 'Region', store: 'Store' },
    run() {
      const regionDay = new Map();
      for (const row of sales) {
        const key = `${row.region}|${row.date}`;
        regionDay.set(key, (regionDay.get(key) || 0) + row.revenue);
      }
      return sales.map((row) => ({ date: row.date, region: row.region, store: row.store, revenue: row.revenue, region_revenue: regionDay.get(`${row.region}|${row.date}`) }));
    },
  },
};

// ------------------------------ query_data, the tool of the model ------------------------------

// Returns, apart: the excerpt the model reads (bounded), and the full state entry for the Host: the columns with
// their labels and formats, every row, the time. No query in it: the thread never runs it again. Here every result
// is small: the excerpt is the whole result. `request` is a query of named measures, or { sql } for what the
// measures do not have.
export function queryData(request) {
  let columns;
  let rows;
  if (request.sql) {
    const known = EXPLORATIONS[normalize(request.sql)];
    if (!known) {
      throw new Error('This demo server only runs the SQL of its scenarios');
    }
    ({ columns } = known);
    rows = known.run();
  }
  else {
    const answer = query({ ...request, mode: 'semantic' });
    rows = answer.rows;
    const metrics = request.metrics || [];
    columns = [
      ...(request.dimensions || []).map((name) => ({ name, type: 'text', label: answer.meta.labels[name] })),
      ...metrics.map((name) => ({ name, type: MEASURE[name].type, label: MEASURE[name].label, format: MEASURE[name].format })),
    ];
  }
  const id = queryId(request);
  const computed_at = now();
  const entry = { columns, rows, row_count: rows.length, computed_at, certified: !request.sql };
  return { id, forModel: { id, columns, rows: rows.slice(0, 200), computed_at }, entry };
}

// ------------------------------ the artifacts ------------------------------

// The check of the SQL of a <source-view>, at the save and again at each run: one SELECT, only the allowed
// tables, no date written in it. This mock looks at the text; a real server checks the syntax tree (check_view).
// Returns { known, tables } or throws.
export function checkView(name, sql) {
  const text = normalize(sql).replace(/;\s*$/, '');
  if (text.includes(';') || !/^(select|with)\b/i.test(text)) {
    throw new Error(`${name}: one SELECT only`);
  }
  const tables = [...new Set([...text.matchAll(/\b(?:from|join)\s+([A-Za-z_][\w.]*)/gi)].map((match) => match[1].toLowerCase()))];
  const refused = tables.filter((table) => !ALLOWED_TABLES.includes(table));
  if (refused.length) {
    throw new Error(`${name}: table not allowed: ${refused.join(', ')}. Allowed: ${ALLOWED_TABLES.join(', ')}`);
  }
  if (/'\d{4}-\d{2}(-\d{2})?'/.test(text)) {
    throw new Error(`${name}: a date written in the SQL of an artifact never changes. Use a <period-filter> with a default value: the period of the page applies to the date column of the view.`);
  }
  const known = VIEWS[text];
  if (!known) {
    throw new Error(`${name}: this demo server only runs the views of its scenarios`);
  }
  return { known, tables };
}

// The save of an artifact the model wrote. An artifact of named measures has nothing to check. Each
// <source-view name="..."> holds the SQL of the model: the server checks it (checkView) before the Host saves the
// page, to refuse early. Nothing is added to the page: the check is done again at each run. Returns
// { html, checked: [{ name, tables }] } or throws.
const VIEW_TAG = /<source-view\b([^>]*)>([\s\S]*?)<\/source-view>/gi;
const NAME = /\bname="([A-Za-z_]\w{0,62})"/;
export function saveArtifact(html) {
  const checked = [];
  for (const [, attributes, sql] of String(html).matchAll(VIEW_TAG)) {
    const name = attributes.match(NAME)?.[1];
    if (!name) {
      throw new Error('A <source-view> without a valid name');
    }
    checked.push({ name, tables: checkView(name, sql).tables });
  }
  return { html: String(html), checked };
}

// An expression of a component on a view, as the demo computes it: sum(column), min, max, avg, count(*), numbers,
// + - * / and brackets, then an optional alias. Returns a function of the rows of a group. Anything else is
// refused: a real server checks the expression on its syntax tree, then lets the database compute it.
function expression(text, columns) {
  const source = String(text).replace(/\s+as\s+\w+\s*$/i, '');
  const tokens = source.match(/\d+(?:\.\d+)?|\w+\s*\(\s*(?:\w+|\*)\s*\)|[-+*/()]|\S/g) || [];
  let position = 0;
  const refuse = () => {
    throw new Error(`This demo server computes sum(column), avg, min, max, count(*) and + - * /, not: ${text}`);
  };
  const AGGREGATES = {
    sum: (rows, column) => total(rows, column),
    avg: (rows, column) => (rows.length ? total(rows, column) / rows.length : null),
    min: (rows, column) => Math.min(...rows.map((row) => row[column])),
    max: (rows, column) => Math.max(...rows.map((row) => row[column])),
    count: (rows) => rows.length,
  };
  const factor = () => {
    const token = tokens[position++];
    if (token === '(') {
      const inner = sum();
      if (tokens[position++] !== ')') refuse();
      return inner;
    }
    if (token === '-') {
      const inner = factor();
      return (rows) => -inner(rows);
    }
    if (/^\d/.test(token ?? '')) {
      return () => Number(token);
    }
    const call = /^(\w+)\s*\(\s*(\w+|\*)\s*\)$/.exec(token ?? '');
    const aggregate = call && AGGREGATES[call[1].toLowerCase()];
    if (!aggregate || (call[2] === '*' ? call[1].toLowerCase() !== 'count' : !columns.includes(call[2]))) {
      refuse();
    }
    return (rows) => aggregate(rows, call[2]);
  };
  const apply = (a, operator, b) => (rows) => {
    const [x, y] = [a(rows), b(rows)];
    if (x === null || y === null) return null;
    if (operator === '/') return y === 0 ? null : x / y;
    return operator === '*' ? x * y : operator === '+' ? x + y : x - y;
  };
  const product = () => {
    let value = factor();
    while (tokens[position] === '*' || tokens[position] === '/') {
      const operator = tokens[position++];
      value = apply(value, operator, factor());
    }
    return value;
  };
  const sum = () => {
    let value = product();
    while (tokens[position] === '+' || tokens[position] === '-') {
      const operator = tokens[position++];
      value = apply(value, operator, product());
    }
    return value;
  };
  const compiled = sum();
  if (position !== tokens.length) {
    refuse();
  }
  return (rows) => round(compiled(rows), 6);
}

// The replay of a <source-view> of an artifact: a table-mode query of its frame (names and expressions, never SQL),
// the definition the Host read in the saved artifact, and the rights of the viewer (one viewer in this demo, who sees
// every store). The SQL is checked again at each run (checkView), as if it had never been checked: the saved text
// may have changed since the save. The period of the page applies to the date column of the view, the filters of
// the page to its columns: names and values, never SQL.
export function replay(spec, view) {
  const { known } = checkView(spec.table, view?.sql);
  const { columns } = known;
  const dateColumn = spec.date_column || view.dateColumn;
  if (spec.date_range && !columns.includes(dateColumn)) {
    throw new Error(`${spec.table}: the period of the page needs the date column of the view (date-column="..." on the <source-view>)`);
  }
  const unknown = [...(spec.dimensions || []), ...(spec.breakdown ? [spec.breakdown] : [])].filter((name) => !columns.includes(name));
  if (unknown.length) {
    throw new Error(`${spec.table} has no column ${unknown.join(', ')}. Its columns: ${columns.join(', ')}`);
  }
  if (spec.date_granularity) {
    throw new Error(`${spec.table}: "time" is not computed by this demo server on a view`);
  }
  let rows = known.run();
  if (spec.date_range) {
    rows = rows.filter((row) => row[dateColumn] >= spec.date_range[0] && row[dateColumn] <= spec.date_range[1]);
  }
  rows = select(rows, { filters: spec.filters }, columns);
  const keys = [...(spec.dimensions || []), ...(spec.breakdown ? [spec.breakdown] : [])].map((name) => ({ name, of: (row) => row[name] }));
  const metrics = (spec.metrics || []).map((text) => ({ text, of: expression(text, columns) }));
  let result = groups(rows, keys).map((group) => ({
    ...Object.fromEntries(keys.map((key, i) => [key.name, group.values[i]])),
    ...Object.fromEntries(metrics.map((metric) => [metric.text, metric.of(group.rows)])),
  }));
  // sort_by: an expression of the query, or its alias
  const alias = (text) => /\s+as\s+(\w+)\s*$/i.exec(text)?.[1];
  const sortKey = spec.sort_by && (metrics.find((metric) => metric.text === spec.sort_by || alias(metric.text) === spec.sort_by)?.text || spec.sort_by);
  result = sortRows(result, sortKey, spec.sort_ascending, metrics[0]?.text);
  return {
    rows: spec.limit ? result.slice(0, spec.limit) : result,
    meta: { labels: Object.fromEntries(keys.filter((key) => known.labels[key.name]).map((key) => [key.name, known.labels[key.name]])), computed_at: now(), certified: false, row_count: result.length },
  };
}
