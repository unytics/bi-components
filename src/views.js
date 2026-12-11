// <source-view> in a sandboxed dashboard: views written by a model, checked and run by the server.
//
//   import { extractViews } from 'bi-components';   // dist/bi-components-host.js
//   const { html, views } = extractViews(dashboardHtml);
//   // views: [{ name, sql, date_column, line }], for your server to check and keep (bi_components.views);
//   // html: the dashboard without them, for the frame
//
// The frame never gets the SQL of a view: embedDashboard takes the <source-view> elements out of every dashboard it
// shows, and the components only send table="name". Which views exist, what they may read and how they run is for
// the server to say: bi_components.views (Python) checks the SQL on its syntax tree, in the dialect of the database,
// and answers the table-mode queries on them. Here, only what can be said without reading SQL: the checks of the
// validator in a browser (validateDashboard).
//
// Pure, and no DOM: it runs in a Host page and in Node. python/src/bi_components/views.py does the same
// (tests/fixtures/views.json).

export const MAX_VIEWS = 8;
export const MAX_VIEW_SQL = 20000;
const VIEW_NAME = /^[A-Za-z_]\w{0,62}$/;
// The names the compiler gives the parts of a breakdown query (src/connectors/sql_compiler.js)
const COMPILER_NAMES = ['__by__', '__breakdown__', '__groups__'];

const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
const VIEW = /<source-view(?=[\s/>])([^>]*)>([\s\S]*?)(?:<\/source-view\s*>|$)/gi;
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(text) {
  return text.replace(/&(#\d+|#x[0-9a-fA-F]+|[A-Za-z]+);/g, (whole, code) => {
    if (/^#x/i.test(code)) {
      const point = parseInt(code.slice(2), 16);
      return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
    }
    if (code.startsWith('#')) {
      const point = parseInt(code.slice(1), 10);
      return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

// The attributes of an opening tag, decoded; the first of two of the same name wins, as in a browser
function readAttributes(text) {
  const attributes = {};
  for (const attribute of text.matchAll(ATTRIBUTE)) {
    const key = attribute[1].toLowerCase();
    if (!Object.hasOwn(attributes, key)) {
      attributes[key] = decode(attribute[2] ?? attribute[3] ?? attribute[4] ?? '');
    }
  }
  return attributes;
}

// The <source-view> elements of a dashboard, in the order of the document, and the dashboard without them:
// { html, views: [{ name, sql, date_column, line, offset }] }. A view in an HTML comment is not one.
export function extractViews(html) {
  const text = String(html ?? '');
  const comments = Array.from(text.matchAll(COMMENT)).map((match) => [match.index, match.index + match[0].length]);
  const views = [];
  const kept = [];
  let position = 0;
  for (const match of text.matchAll(VIEW)) {
    if (comments.some(([start, end]) => start <= match.index && match.index < end)) {
      continue;
    }
    const attributes = readAttributes(match[1]);
    views.push({
      name: (attributes.name || '').trim(),
      sql: decode(match[2]).trim(),
      date_column: (attributes['date-column'] || '').trim() || null,
      line: text.slice(0, match.index).split('\n').length,
      offset: match.index,
    });
    kept.push(text.slice(position, match.index));
    position = match.index + match[0].length;
  }
  kept.push(text.slice(position));
  return { html: kept.join(''), views };
}

// <source-table> in a dashboard shown by embedDashboard: the tables are for the Host, whose engine loads them
// (createDuckDBEngine, src/connectors/duckdb_host.js), never for the frame, which has no network. The elements of
// the dashboard, in the order of the document, and the dashboard without them:
// { html, tables: [{ name, url, format, columns, date_column, measures_file, line }] }. Attributes may hold ">"
// (columns="*, revenue > 100 as big"); an element in an HTML comment is not one.
const TABLE = /<source-table(?=[\s/>])((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>(?:\s*<\/source-table\s*>)?/gi;

export function extractSourceTables(html) {
  const text = String(html ?? '');
  const comments = Array.from(text.matchAll(COMMENT)).map((match) => [match.index, match.index + match[0].length]);
  const tables = [];
  const kept = [];
  let position = 0;
  for (const match of text.matchAll(TABLE)) {
    if (comments.some(([start, end]) => start <= match.index && match.index < end)) {
      continue;
    }
    const attributes = readAttributes(match[1]);
    const value = (name) => (attributes[name] || '').trim() || null;
    tables.push({
      name: value('name') || '',
      url: value('url'),
      format: value('format'),
      columns: value('columns'),
      date_column: value('date-column'),
      measures_file: value('measures-file'),
      line: text.slice(0, match.index).split('\n').length,
    });
    kept.push(text.slice(position, match.index));
    position = match.index + match[0].length;
  }
  kept.push(text.slice(position));
  return { html: kept.join(''), tables };
}

// The SQL without its string literals, quoted names and comments: what the checks below read
function bare(sql) {
  return sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, ' ');
}

// What can be said of the views of a dashboard without reading their SQL: [{ code, name, line, offset, message }].
// The server reads it (bi_components.views.check_view): one SELECT, the tables it may read, the functions.
// - tables: the tables a view may read (capabilities.views.tables): a view may not take one of their names
// - maxViews: views per dashboard (capabilities.views.max_views)
export function viewProblems(views, { tables = {}, maxViews = MAX_VIEWS } = {}) {
  const problems = [];
  const report = (code, view, message) => problems.push({ code, name: view?.name ?? null, line: view?.line ?? null, offset: view?.offset ?? null, message });
  if (views.length > maxViews) {
    report('view-limit', views[maxViews], `A dashboard has at most ${maxViews} views: this one has ${views.length}.`);
  }
  const taken = new Set(Object.keys(tables || {}).map((name) => name.toLowerCase()));
  const seen = new Set();
  for (const view of views) {
    const { name, sql } = view;
    const lower = name.toLowerCase();
    if (!VIEW_NAME.test(name)) {
      report('view-name', view, `<source-view name="${name.slice(0, 60)}">: the name of a view is letters, digits and _, starting with a letter: name="top_stores".`);
    }
    else if (seen.has(lower)) {
      report('view-name', view, `<source-view name="${name}">: two views have this name. Give each its own.`);
    }
    else if (taken.has(lower) || COMPILER_NAMES.includes(lower) || lower.startsWith('__')) {
      report('view-name', view, `<source-view name="${name}">: this name is taken (a table, or a word of SQL). Give the view another name.`);
    }
    seen.add(lower);
    const where = VIEW_NAME.test(name) ? `<source-view name="${name}">` : 'The view';
    const statements = bare(sql).split(';').filter((part) => part.trim());
    if (!sql.trim()) {
      report('view-syntax', view, `${where} has no SQL: write one SELECT between <source-view> and </source-view>.`);
    }
    else if (sql.length > MAX_VIEW_SQL) {
      report('view-too-long', view, `${where} is too long (${sql.length} characters, at most ${MAX_VIEW_SQL}): aggregate in fewer steps.`);
    }
    else if (statements.length > 1) {
      report('view-not-select', view, `${where} holds ${statements.length} statements: write one SELECT, without ;.`);
    }
    else if (!/^[\s(]*(select|with)\b/i.test(bare(sql))) {
      report('view-not-select', view, `${where} is not one SELECT: a view only reads (no INSERT, DELETE, UPDATE, CREATE, COPY, SET, SELECT INTO or FOR UPDATE).`);
    }
  }
  return problems;
}

// A query on a view leaves with its SQL, in the shape run_queries (docs/examples/server/tools.py) and
// bi_components.views take: { ...spec, view: { sql, date_column } }. The server checks it again at each run.
// views: { name: { sql, date_column } } or a Map.
export function withView(spec, views) {
  if (spec?.mode !== 'table' || typeof spec.table !== 'string' || !views) {
    return spec;
  }
  const view = views instanceof Map ? views.get(spec.table) : Object.hasOwn(views, spec.table) ? views[spec.table] : null;
  return view ? { ...spec, view: { sql: view.sql, ...(view.date_column ? { date_column: view.date_column } : {}) } } : spec;
}

// The <source-view> elements of a page whose connector sends its queries to a server (<source-api>, a Claude
// artifact): `register(config)` is the registerSource of the connector, `attach(spec)` the query as it leaves.
// A view given or changed after a query on its name made the components ask again: `refresh()`.
export function createPageViews(refresh) {
  const views = new Map();
  const asked = new Set();
  return {
    views,
    attach(spec) {
      if (spec?.mode === 'table' && typeof spec.table === 'string') {
        asked.add(spec.table);
      }
      return withView(spec, views);
    },
    register({ name, sql, dateColumn } = {}) {
      if (!name || typeof sql !== 'string') {
        return false;
      }
      const view = { sql: sql.trim(), ...(dateColumn ? { date_column: dateColumn } : {}) };
      const before = views.get(name);
      if (before && before.sql === view.sql && before.date_column === view.date_column) {
        return false;
      }
      views.set(name, view);
      if (asked.has(name)) {
        refresh();
      }
      return true;
    },
  };
}
