// Host side of the sandboxed iframe architecture (the counterpart of iframe-bridge.js).
//
// The Host page owns the data, the state and the security rules. The iframe is untrusted:
// every incoming message is checked (sender identity + strict schema) before anything runs.
//
//   const dashboard = embedDashboard(container, {
//     components: 'https://cdn.jsdelivr.net/npm/bi-components@1.43.0/dist/bi-components.js',  // what each frame loads
//     html: dashboardHtml,                      // untrusted
//     // a validated query -> { contract, columns, rows, meta }; your rules go here, and your server checks the names it knows
//     resolveQuery: (spec) => backend({ ...spec, filters: restrictFilters(spec.filters, { region: user.regions }) }),
//   });
//
// `embedDashboard` is the public API: dist/bi-components-host.js (src/bi-components-host.js), which gives `components` the
// bi-components.js next to it. `HostBridge` and `buildSrcdoc` are its parts, exported for the tests.

import { checkBins, checkTableSpec } from './sql_compiler.js';
import { isCondition, satisfies } from '../query_spec.js';
import { CSV, PNG, XLSX, JSON_TYPE, EML, EXTENSIONS, fileName, pngBytes, sanitizeCsv, saveFile } from '../export.js';
import { MAX_CELL_TEXT, MAX_COLUMNS, MAX_ROWS, toXlsx } from '../xlsx.js';
import { toEml } from '../outputs/mime.js';
import { sanitizeSnapshot } from '../snapshot.js';
import { LIBRARIES, LIBRARY_FILES } from '../libraries.js';
import { msg } from '../i18n_core.js';
import { clock, describeQuery, emitEvent, since } from '../events.js';
import { extractSourceTables, extractViews } from '../views.js';
import { withoutPageTags } from '../page_tags.js';
import { FONT_FILE, fontCss } from '../page_style.js';
import { CONTRACT, STATE_KEYS, VIEWER_KEYS, checkQueryContract, showContract, unknownKeys, unknownKeysText } from '../capabilities.js';
import { DATE as DATE_COLUMN, checkDateName } from '../answer.js';
import { isViewName } from '../view.js';

// Content Security Policy of the sandboxed iframe. No network at all by default.
// `scripts` and `styles` list what the iframe may download, as addresses of files
// ('https://cdn.jsdelivr.net/npm/bi-components@1.43.0/dist/bi-components.js': that file only); `images` the places
// it may show images from, as origins or folders ('https://tile.openstreetmap.org/': the tiles of a map).
export function buildCsp({ scripts = [], styles = [], fonts = [], images = [] } = {}) {
  return [
    "default-src 'none'",
    ["script-src 'unsafe-inline'", ...scripts].join(' '),  // inline scripts + the files named
    ["style-src 'unsafe-inline'", ...styles].join(' '),
    ['img-src data: blob:', ...images].join(' '),
    ['font-src data:', ...fonts].join(' '),
    "connect-src 'none'",   // no fetch / XHR / WebSocket / EventSource / beacon
    "form-action 'none'",
    "base-uri 'none'",
    "frame-src 'none'",     // a frame of the document cannot be navigated to another address
  ].join('; ') + ';';
}

export const DEFAULT_CSP = buildCsp();

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const IDENTIFIER = /^\w{1,100}$/;
const GRANULARITIES = ['day', 'week', 'month', 'quarter', 'year'];
// The comparison methods the components know (comparisons.js). A Host with its own gives `comparisons`.
const COMPARISONS = ['yoy', 'mom', 'prev_period', 'yoy_364'];

// Everything coming from the iframe is bounded: a value the Host stores, logs or forwards
// must not be usable to carry large amounts of data out of the dashboard.
const MAX_TEXT = 256;
const isPrimitive = (value) => ['number', 'boolean'].includes(typeof value) || (typeof value === 'string' && value.length <= MAX_TEXT);
const clip = (value, length) => String(value ?? '').slice(0, length);

function fail(message) {
  throw new Error(message);
}

function names(value, allowed, label, { nullable = true } = {}) {
  if (value === null || value === undefined) {
    return nullable ? null : fail(`${label} is required`);
  }
  if (!Array.isArray(value) || value.length > 50 || value.some((name) => typeof name !== 'string')) {
    fail(`${label} must be a list of strings`);
  }
  for (const name of value) {
    if (allowed && !allowed.includes(name)) {
      fail(`Unknown ${label}: ${name}`);
    }
  }
  return value.length ? [...value] : (nullable ? null : fail(`${label} is required`));
}

function oneOf(value, allowed, label) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  return typeof value === 'string' && allowed.includes(value) ? value : fail(`Invalid ${label}: ${String(value).slice(0, 50)}`);
}

export function sanitizeFilters(filters) {
  if (filters === null || filters === undefined) {
    return null;
  }
  if (typeof filters !== 'object' || Array.isArray(filters)) {
    fail('filters must be an object');
  }
  const clean = {};
  if (Object.keys(filters).length > 100) {
    fail('Too many filters');
  }
  for (const [dimension, value] of Object.entries(filters)) {
    if (!dimension || dimension.length > 200) {
      fail(`Invalid filter dimension: ${dimension.slice(0, 50)}`);
    }
    // A condition: { between: [a, b] } or { contains: "text" }, rebuilt from its parts (see isCondition)
    if (isCondition(value)) {
      clean[dimension] = 'between' in value ? { between: [...value.between] } : { contains: value.contains };
      continue;
    }
    const values = Array.isArray(value) ? value : [value];
    if (values.length > 1000 || !values.every(isPrimitive)) {
      fail(`Filter values must be primitives of at most ${MAX_TEXT} characters (dimension ${dimension})`);
    }
    clean[dimension] = Array.isArray(value) ? [...value] : value;
  }
  return Object.keys(clean).length ? clean : null;
}

// Row-level security: restricts the filters asked by the iframe to what the user may see.
// On a dimension the user is limited on, the asked values are intersected with the allowed ones,
// so a click on one allowed value still narrows the result (it is not overwritten by the whole list).
// Asking only for values outside the allowed ones is an access error.
// A condition ({ between }, { contains }) on such a dimension is evaluated here, against the allowed values, and
// replaced by those that pass: it never reaches rows outside the scope, and the server sees a plain list there.
// A user allowed nothing on a dimension (empty list) is refused: the function never returns an empty filter.
// It is security only where the viewer cannot change the code that calls it: in a Host page whose queries a server
// checks again, or on a server. In the viewer's own page it is a convenience: they can change what runs there.
//   restrictFilters({ store_code: 'M001' }, { store_code: ['M001', 'M002'] })  ->  { store_code: 'M001' }
//   restrictFilters({ amount: { between: [10, 50] } }, { amount: [5, 20, 40, 90] })  ->  { amount: [20, 40] }
export function restrictFilters(filters, rowLevelFilters) {
  const restricted = { ...(filters || {}) };
  for (const [dimension, allowedValues] of Object.entries(rowLevelFilters || {})) {
    const allowed = [].concat(allowedValues ?? []);
    if (!allowed.length) {
      // An empty scope means "nothing", never "no restriction": an empty filter would be ignored downstream.
      fail(`Access denied: no access to any ${dimension}`);
    }
    const asked = restricted[dimension];
    if (asked === undefined || asked === null || (Array.isArray(asked) && !asked.length)) {
      restricted[dimension] = allowedValues;
      continue;
    }
    const condition = isCondition(asked);
    const kept = condition ? allowed.filter((value) => satisfies(value, asked)) : [].concat(asked).filter((value) => allowed.includes(value));
    if (!kept.length) {
      fail(`Access denied: no access to the requested ${dimension}`);
    }
    restricted[dimension] = (Array.isArray(asked) || condition) && kept.length > 1 ? kept : kept[0];
  }
  return restricted;
}

export function sanitizeDateRange(range) {
  if (range === null || range === undefined) {
    return null;
  }
  const valid = Array.isArray(range) && range.length === 2 && range.every((date) => typeof date === 'string' && DATE.test(date));
  return valid ? [range[0], range[1]] : fail('date_range must be ["YYYY-MM-DD", "YYYY-MM-DD"]');
}

function sanitizeLimit(limit, maxLimit) {
  if (limit === null || limit === undefined) {
    return null;
  }
  return Number.isInteger(limit) && limit > 0 && limit <= maxLimit ? limit : fail('Invalid limit');
}

// `spec.params` is the extension point of a QuerySpec (`param-*` attributes of the components).
// The library does not know what they mean: they are kept only if the Host gives `sanitizeParams`,
// a function returning the clean params (or throwing). Without it they are dropped.
function sanitizeParams(params, config) {
  if (params === null || params === undefined || !config.sanitizeParams) {
    return {};
  }
  if (typeof params !== 'object' || Array.isArray(params)) {
    fail('params must be an object');
  }
  const clean = config.sanitizeParams({ ...params });
  return clean && Object.keys(clean).length ? { params: clean } : {};
}

// Rebuilds a clean QuerySpec from an untrusted message. Unknown keys are dropped: an iframe cannot
// add arguments to the query. What depends on the user (rights, cache keys...) is added by
// `resolveQuery`, which is Host code. The query says its contract (`contract: 2`): another one, or none, is
// refused, and the clean query keeps it. A time series has its periods in the column "date": with
// `date_granularity`, no name of the query may be date.
//
// config: { valuesMeasure, comparisons, sanitizeParams, maxLimit, state }
export function sanitizeSpec(raw, config = {}) {
  const maxLimit = config.maxLimit || 10000;
  if (typeof raw === 'string') {
    // dashboard.query('region_profile'): short for a named query, of the contract of the message that carried it
    raw = { contract: CONTRACT, mode: 'named', name: raw };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    fail('Invalid query spec');
  }
  const contract = checkQueryContract(raw);

  if (raw.mode === 'named') {
    // A query the Host defines, by its name: resolveQuery knows which exist. It gets the selection of the
    // viewer as the Host holds it (`state`, already checked), not as the dashboard would describe it.
    const name = typeof raw.name === 'string' && IDENTIFIER.test(raw.name) ? raw.name : fail(`Invalid named query: ${String(raw.name).slice(0, 50)}`);
    const { filters = {}, dateRange = null } = config.state || {};
    return {
      contract,
      mode: 'named',
      name,
      filters: Object.keys(filters).length ? structuredClone(filters) : null,
      date_range: dateRange ? [...dateRange] : null,
      ...sanitizeParams(raw.params, config),
    };
  }

  if (raw.mode === 'table') {
    // SQL expressions on a table. Refuse them in resolveQuery if your engine does not take them.
    const spec = {
      contract,
      mode: 'table',
      table: typeof raw.table === 'string' ? raw.table : fail('Invalid table'),
      measures: names(raw.measures, null, 'measures') || [],
      dimensions: names(raw.dimensions, null, 'dimensions') || [],
      breakdown: typeof raw.breakdown === 'string' ? raw.breakdown : null,
      attributes: names(raw.attributes, null, 'attributes') || [],
      filters: sanitizeFilters(raw.filters) || {},
      date_range: sanitizeDateRange(raw.date_range),
      sort_by: typeof raw.sort_by === 'string' ? raw.sort_by : null,
      sort_ascending: raw.sort_ascending === true,
      limit: sanitizeLimit(raw.limit, maxLimit),
    };
    // time="month" with table: the engine truncates the date column of the table
    const date_granularity = oneOf(raw.date_granularity, GRANULARITIES, 'date_granularity');
    if (date_granularity) {
      spec.date_granularity = date_granularity;
    }
    // date-column="..." of the component: the column the period, the time series and the comparisons apply to,
    // when it is not the one the engine knows for the table. A column name only, never an expression: which
    // columns exist is for resolveQuery to say (compileSQL with `tables` checks it).
    if (raw.date_column !== undefined && raw.date_column !== null && raw.date_column !== '') {
      spec.date_column = typeof raw.date_column === 'string' && IDENTIFIER.test(raw.date_column) ? raw.date_column : fail(`Invalid date_column: ${String(raw.date_column).slice(0, 50)}`);
    }
    if (raw.breakdown_limit !== undefined) {
      spec.breakdown_limit = sanitizeLimit(raw.breakdown_limit, 100);
    }
    if (raw.normalized === true) {
      spec.normalized = true;
    }
    // A histogram: one dimension cut into bins of a width above 0 (checkBins)
    if (raw.bins !== undefined && raw.bins !== null) {
      spec.bins = checkBins(raw.bins, spec.dimensions);
    }
    if (raw.where) {
      fail('Raw "where" clauses are not allowed from an iframe');
    }
    Object.assign(spec, sanitizeParams(raw.params, config));
    // Obvious checks only: a plain table name, one expression each, no statement or unsafe function.
    // Which table and columns exist, and who may read them, is for resolveQuery to say.
    return checkTableSpec(spec);
  }

  if (raw.mode !== 'semantic') {
    fail(`Unsupported query mode: ${String(raw.mode).slice(0, 50)}`);
  }
  // Names are checked for their shape only: which ones exist is for `resolveQuery` (your engine) to say.
  const dimensions = names(raw.dimensions, null, 'dimensions');
  let measures = names(raw.measures, null, 'measures') || [];
  if (!measures.length) {
    // No measure but a dimension: "which values does this dimension have?" (asked by <value-filter>).
    // `valuesMeasure` names the measure to use for engines that cannot run a query without one.
    if (!dimensions) {
      fail('measures is required');
    }
    measures = config.valuesMeasure ? [config.valuesMeasure] : [];
  }
  const attributes = names(raw.attributes, null, 'attributes');
  const date_granularity = oneOf(raw.date_granularity, GRANULARITIES, 'date_granularity');
  // A time series also has the column of its periods, `date`, which can be sorted on.
  const sortable = [...measures, ...(dimensions || []), ...(attributes || []), ...(date_granularity ? [DATE_COLUMN] : [])];
  checkDateName({ measures, dimensions, attributes, date_granularity });
  return {
    contract,
    mode: 'semantic',
    measures,
    dimensions,
    attributes,
    date_granularity,
    date_range: sanitizeDateRange(raw.date_range),
    filters: sanitizeFilters(raw.filters),
    period_comparison_method: oneOf(raw.period_comparison_method, config.comparisons || COMPARISONS, 'period_comparison_method'),
    sort_by: oneOf(raw.sort_by, sortable, 'sort_by'),
    sort_ascending: raw.sort_ascending === true,
    limit: sanitizeLimit(raw.limit, maxLimit),
    // A histogram: one dimension cut into bins, by an engine that says so with `bin_width` on its column
    ...(raw.bins !== undefined && raw.bins !== null ? { bins: checkBins(raw.bins, dimensions) } : {}),
    ...sanitizeParams(raw.params, config),
  };
}


// Removed options: a Host that kept one would believe its rules apply, while they would be ignored.
// `enforce` (1.2.0), `dictionary`, `allowTableMode`, `tables` and `namedQueries` (1.3.0): they belong in resolveQuery,
// which gets every validated query.
const REMOVED = {
  enforce: 'apply your rules in resolveQuery, which gets every validated query',
  dictionary: 'check the names of measures, dimensions and attributes in resolveQuery (or your server): throw an Error, its message is shown in the component that asked',
  allowTableMode: 'table-mode queries reach resolveQuery (spec.mode === "table"): throw there to refuse them',
  tables: 'check the table and columns in resolveQuery, for instance with validateTableSpec(spec, tables) of bi-components-host.js',
  namedQueries: 'named queries reach resolveQuery as { mode: "named", name, filters, date_range }: build the query there, and throw for a name you do not know',
  timeColumn: 'the periods of a time series are always in the column "date" of the answer (contract 2), and sort_by "date" sorts by them: remove the option',
  webhooks: 'the library renders the outputs and never sends them: sending and scheduling are the job of your server, which renders them with the Python package (see https://unytics.io/bi-components/guides/outputs/ and the playground example, docs/examples/server)',
};

function refuseRemoved(options, where) {
  for (const [name, instead] of Object.entries(REMOVED)) {
    if (options && name in options) {
      fail(`${where} has no "${name}" option: ${instead}`);
    }
  }
}

// Downloads asked by a dashboard (DOWNLOAD_REQ). A frame cannot prove that the viewer clicked: a dashboard
// could drop files on the viewer's disk by itself. Hence the limits, per HostBridge, and the option being off
// unless the Host asks.
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const DOWNLOAD_INTERVAL_MS = 1000;   // one download per second
const MAX_SHEETS = 100;              // sheets of an Excel file of the outputs
const MAX_JSON_BYTES = 1024 * 1024;  // a card as JSON
const DOWNLOADS_PER_MINUTE = 5;

// `downloads`: true, or a function called with each checked file. `print`: true or false. Any other value is
// a mistake of the Host, refused rather than guessed.
function checkDownloadsOption(options) {
  const value = options?.downloads;
  if (value !== undefined && typeof value !== 'boolean' && typeof value !== 'function') {
    fail('downloads must be true, false or a function');
  }
  if (options?.print !== undefined && typeof options.print !== 'boolean') {
    fail('print must be true or false');
  }
}

// Texts a dashboard asks the Host to copy (COPY_REQ, Copy JSON under a card of the outputs). A sandboxed frame may not
// write the clipboard; the Host may, for the click of the viewer in the frame: that click activates the frame and every
// frame above it (user activation), up to the Host page. A frame cannot prove that the viewer clicked: the Host copies
// only while its page has that activation (navigator.userActivation.isActive), only a JSON text of 1 MB at most, and
// answers COPY_RES { ok } so that the frame shows the JSON to copy by hand otherwise. On unless `clipboard: false`:
// what is copied is a card the viewer sees and asked for, and a dashboard could show the same text to copy by hand.
const MAX_COPY_CHARS = 1024 * 1024;

// `now`: the clock of the rate limits, a function that returns milliseconds; or nothing (Date.now)
function checkNowOption(options) {
  if (options?.now !== undefined && typeof options.now !== 'function') {
    fail('now must be a function that returns the time in milliseconds, as Date.now');
  }
}

// `clipboard`: true (the default) or false.
function checkClipboardOption(options) {
  if (options?.clipboard !== undefined && typeof options.clipboard !== 'boolean') {
    fail('clipboard must be true or false');
  }
}

function checkSidebarKeyOption(options) {
  if (options?.onSidebarKey !== undefined && typeof options.onSidebarKey !== 'function') {
    fail('onSidebarKey must be a function, called when the viewer presses Ctrl+B (Cmd+B on a Mac) in the dashboard');
  }
}

// The text a frame asks to copy, or throws: a string of 1 MB at most that is a JSON object or list
export function sanitizeCopy(text) {
  if (typeof text !== 'string' || text.length > MAX_COPY_CHARS) {
    fail('The text to copy is not a string of 1 MB at most');
  }
  let value;
  try {
    value = JSON.parse(text);
  }
  catch {
    fail('The text to copy is not JSON');
  }
  if (!value || typeof value !== 'object') {
    fail('The text to copy is not a JSON object or list');
  }
  return text;
}

// The height of the frame, asked by the dashboard (SIZE). A dashboard that grows without end would push the
// page of the Host around: the height is bounded, and the option is off unless the Host asks.
const MAX_AUTO_HEIGHT = 5000;

// `autoHeight`: true (at most 5,000 px), or the highest height in pixels.
function checkAutoHeightOption(options) {
  const value = options?.autoHeight;
  if (value !== undefined && typeof value !== 'boolean' && !(Number.isFinite(value) && value > 0)) {
    fail('autoHeight must be true, false or a height in pixels');
  }
}

// Links a dashboard asks to open (OPEN_REQ, a click on a <data-table link="...">). A frame cannot prove that
// the viewer clicked, and its address may come from a model or from the data: it could send the viewer to a page
// of its choice, or carry what the viewer sees in the address of another site. Hence the option being off unless
// the Host asks, the addresses it lists, and one link per second.
const OPEN_INTERVAL_MS = 1000;
const MAX_URL = 2048;

// `links`: a list of address prefixes ('https://shop.example.com/stores/'), or a function called with each
// checked address, which returns true to open it. Each prefix is checked now: an address of a site, http or https.
function checkLinksOption(options) {
  const value = options?.links;
  if (value === undefined || value === false || value === null || typeof value === 'function') {
    return;
  }
  if (!Array.isArray(value)) {
    fail('links must be a list of address prefixes, or a function');
  }
  for (const prefix of value) {
    let parsed;
    try {
      parsed = new URL(prefix);
    }
    catch {
      fail(`links: "${clip(prefix, 100)}" is not an address (write https://shop.example.com/stores/)`);
    }
    if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
      fail(`links: "${clip(prefix, 100)}" must be an http or https address, without user, query or fragment`);
    }
  }
}

// The address a frame asks to open, made absolute (relative to the Host page), or throws: http or https only,
// no user or password, no control character
export function sanitizeLink(url, base) {
  if (typeof url !== 'string' || !url || url.length > MAX_URL || /[\u0000-\u001f\u007f]/.test(url)) {
    fail('Invalid address');
  }
  let parsed;
  try {
    parsed = new URL(url, base);
  }
  catch {
    fail('Invalid address');
  }
  if (!/^https?:$/.test(parsed.protocol)) {
    fail(`Not an http or https address: ${printable(clip(parsed.protocol, 20))}`);
  }
  if (parsed.username || parsed.password) {
    fail('An address with a user or a password');
  }
  return parsed.href;
}

// Whether an absolute address starts with one of the prefixes: same origin (scheme, host, port), and a path
// that is the one of the prefix or below it. Compared as parsed addresses, not as text: the prefix
// https://good.example does not let through https://good.example.evil.com, nor https://good.example@evil.com.
export function linkAllowed(href, prefixes) {
  const url = new URL(href);
  return (prefixes || []).some((prefix) => {
    const allowed = new URL(prefix);
    if (url.origin !== allowed.origin) {
      return false;
    }
    const path = allowed.pathname;
    return path.endsWith('/') ? url.pathname.startsWith(path) : url.pathname === path || url.pathname.startsWith(`${path}/`);
  });
}

// A text of the frame quoted in a report of the Host: on one line, so that it cannot write a line of its own
// in a log, nor hide what follows it (line breaks, escape sequences, right-to-left marks).
const printable = (text) => text.replace(/[^\x20-\x7e]/g, '?');

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// The table of an Excel download, as JSON (toTable of export.js), rebuilt from what the frame sent: columns
// { key, label, format } of short texts, rows whose cells are texts of 32,767 characters at most, numbers,
// booleans or null, within the limits of a sheet. Anything else is refused; unknown keys are dropped.
// The Host builds the file itself (toXlsx): it never takes a ZIP from the frame, which could hold macros,
// external links or objects that Excel opens.
export function sanitizeTable(content) {
  let table;
  try {
    table = typeof content === 'string' ? JSON.parse(content) : content;
  }
  catch {
    fail('An Excel file is sent as the JSON of its table');
  }
  // Several sheets (the Excel output of a page, src/outputs/xlsx_output.js): { sheets: [{ name, columns, rows }] }
  if (isObject(table) && Array.isArray(table.sheets)) {
    if (!table.sheets.length || table.sheets.length > MAX_SHEETS) {
      fail(`An Excel file has 1 to ${MAX_SHEETS} sheets`);
    }
    return {
      sheets: table.sheets.map((sheet) => {
        if (!isObject(sheet)) {
          fail('Invalid sheet');
        }
        const name = typeof sheet.name === 'string' ? clip(sheet.name, 100) : '';
        return { name, ...sanitizeTable({ columns: sheet.columns, rows: sheet.rows }) };
      }),
    };
  }
  if (!isObject(table) || !Array.isArray(table.columns) || !Array.isArray(table.rows)) {
    fail('An Excel file is { columns, rows }');
  }
  if (!table.columns.length || table.columns.length > MAX_COLUMNS || table.rows.length > MAX_ROWS) {
    fail(`An Excel sheet has 1 to ${MAX_COLUMNS} columns and ${MAX_ROWS} rows at most`);
  }
  const text = (value, length, label) => (typeof value === 'string' && value.length <= length ? value : fail(`Invalid ${label}`));
  const columns = table.columns.map((column) => {
    if (!isObject(column)) {
      fail('Invalid column');
    }
    const clean = { key: text(column.key, 256, 'column key'), label: text(column.label ?? column.key, 1000, 'column label') };
    if (column.format !== undefined && column.format !== null) {
      clean.format = text(column.format, 100, 'column format');
    }
    return clean;
  });
  const rows = table.rows.map((row) => {
    if (!isObject(row)) {
      fail('Invalid row');
    }
    // (a null prototype: a column named "__proto__" is a cell like any other)
    const clean = Object.create(null);
    for (const { key } of columns) {
      const value = Object.hasOwn(row, key) ? row[key] : null;
      const ok = value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))
        || (typeof value === 'string' && value.length <= MAX_CELL_TEXT);
      clean[key] = ok ? value : fail(`Invalid cell in column ${printable(clip(key, 50))}: a text of ${MAX_CELL_TEXT} characters at most, a number, a boolean or null`);
    }
    return clean;
  });
  return { columns, rows };
}

// A card of an output (Teams, Slack, Google Chat) as JSON: an object, written again by the Host, 1 MB at most
export function sanitizeJson(content) {
  let value;
  try {
    value = JSON.parse(content);
  }
  catch {
    fail('A JSON file is sent as its text');
  }
  if (!isObject(value)) {
    fail('A JSON file holds an object');
  }
  const text = `${JSON.stringify(value, null, 2)}\n`;
  return text.length > MAX_JSON_BYTES ? fail('JSON file above 1 MB') : text;
}

// An email of the outputs, as the frame sends it: { subject, html, text, images: [{ contentId, filename, content }]
// (PNG data: addresses), attachments: [{ filename, type, content }] (a PNG, or an Excel file as its tables) }. The
// Host cleans each part (sanitizeSnapshot with the email's own cid: images, pngBytes, sanitizeTable) and builds the
// message itself (toEml): it never takes a MIME message from the frame.
export function sanitizeEmail(content) {
  let email;
  try {
    email = JSON.parse(content);
  }
  catch {
    fail('An email is sent as the JSON of its parts');
  }
  if (!isObject(email) || typeof email.html !== 'string' || !Array.isArray(email.images ?? []) || !Array.isArray(email.attachments ?? [])) {
    fail('An email is { subject, html, text, images, attachments }');
  }
  const text = (value, length) => (typeof value === 'string' ? clip(value, length) : '');
  const images = (email.images || []).slice(0, 50).map((image) => {
    const bytes = isObject(image) ? pngBytes(image.content) : null;
    if (!bytes || typeof image.contentId !== 'string' || !/^[\w.@-]{1,100}$/.test(image.contentId)) {
      fail('An image of an email is a PNG with a contentId');
    }
    return { contentId: image.contentId, filename: fileName(text(image.filename, 100).replace(/\.png$/i, ''), 'png'), content: image.content };
  });
  const attachments = (email.attachments || []).slice(0, 20).map((file) => {
    if (!isObject(file) || typeof file.content !== 'string') {
      fail('Invalid attachment');
    }
    const base = text(file.filename, 200).replace(/\.[A-Za-z0-9]{1,5}$/, '');
    if (file.type === PNG && pngBytes(file.content)) {
      return { filename: fileName(base, 'png'), type: PNG, content: file.content };
    }
    if (file.type === XLSX) {
      return { filename: fileName(base, 'xlsx'), type: XLSX, content: JSON.stringify(sanitizeTable(file.content)) };
    }
    return fail('An attachment of an email is a PNG image or an Excel file');
  });
  const subject = text(email.subject, 300).replace(/[\r\n]+/g, ' ');
  const lang = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(email.lang || '') ? email.lang : 'en';
  const body = sanitizeSnapshot(email.html, { email: { cids: images.map((image) => image.contentId) } });
  const html = `<!DOCTYPE html>\n<html lang="${lang}">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${subject.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char])}</title></head>\n<body style="margin:0;padding:0;background:#f1f0ea">${body}</body></html>`;
  return JSON.stringify({ subject, html, text: text(email.text, 200000), images, attachments });
}

// The bytes of the .eml of a clean email (sanitizeEmail)
export async function emailBytes(clean) {
  const email = JSON.parse(clean);
  const attachments = [];
  for (const file of email.attachments) {
    attachments.push({ filename: file.filename, type: file.type, bytes: file.type === PNG ? pngBytes(file.content) : await toXlsx(JSON.parse(file.content)) });
  }
  return toEml({
    subject: email.subject,
    html: email.html,
    text: email.text,
    images: email.images.map((image) => ({ contentId: image.contentId, filename: image.filename, bytes: pngBytes(image.content) })),
    attachments,
  });
}

// Rebuilds a clean file from an untrusted message, or throws. The frame chooses neither the extension nor
// the type the browser will see: a file is a CSV saved as text, an image whose bytes are those of a PNG, or an
// Excel file the Host writes from a checked table. Nor what a spreadsheet runs: a script of the dashboard can
// write a CSV without the protection of toCsv, so its cells are protected again here.
export function sanitizeDownload(file) {
  if (!file || typeof file !== 'object' || Array.isArray(file) || typeof file.content !== 'string') {
    fail('Invalid file');
  }
  const { content } = file;
  const type = [CSV, PNG, XLSX, JSON_TYPE, EML].includes(file.type) ? file.type : fail(`Unsupported type: ${printable(clip(file.type, 50))}`);
  // (a character is at most 3 bytes of UTF-8: the exact size of a text is only computed when it may fit)
  if (content.length > MAX_DOWNLOAD_BYTES || (type === CSV && content.length * 3 > MAX_DOWNLOAD_BYTES && new TextEncoder().encode(content).length > MAX_DOWNLOAD_BYTES)) {
    fail('File above 20 MB');
  }
  if (type === PNG && !pngBytes(content)) {
    fail('Not a PNG image');
  }
  // The name the frame gave, without the extension it gave: "report.exe" becomes "report.png"
  const base = clip(typeof file.name === 'string' ? file.name : '', 200).replace(/\.[A-Za-z0-9]{1,5}$/, '');
  const clean = type === CSV ? sanitizeCsv(content)
    : type === XLSX ? JSON.stringify(sanitizeTable(content))
    : type === JSON_TYPE ? sanitizeJson(content)
    : type === EML ? sanitizeEmail(content)
    : content;
  return { name: fileName(base, EXTENSIONS[type]), type, content: clean };
}


// ---------------------------------------------------------------------------
// Print (option `print`): the frame gives a copy of itself, the Host checks it and prints it
// ---------------------------------------------------------------------------

const MAX_PRINT_BYTES = 20 * 1024 * 1024;
const PRINT_ANSWER_MS = 10000;  // the frame waits 5 s at most for its components, then copies itself

// The one script of the print document: it prints when the Host asks, and says when it is done. Its hash is
// in the policy of the document (`sha256-...`, checked by the tests): no other script can run there.
export const PRINT_SCRIPT = "addEventListener('message', (event) => { if (event.source === parent && event.data === 'print') { print(); } });\naddEventListener('afterprint', () => parent.postMessage('printed', '*'));";
export const PRINT_SCRIPT_HASH = 'sha256-CH+Rpa7/pn60QXF0KcDu8MvIzQYYAaF/1ay6EsRhtrM=';

// How the copies of the components look on paper (print_html of each component), in light colours
const PRINT_CSS = `
html { color-scheme: light; }
body { margin: 0; color: #141413; background: #fff; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.bic-print { break-inside: avoid; }
.bic-print-data-table { break-inside: auto; }
.bic-print-title { font-weight: 600; font-size: .95em; margin-bottom: .35em; }
.bic-print-note { opacity: .6; font-size: .85em; }
.bic-print-figure svg, .bic-print-image { display: block; width: 100%; height: auto; }
.bic-print table { width: 100%; border-collapse: collapse; font-size: .9em; }
.bic-print th, .bic-print td { border-bottom: 1px solid #e3e0d5; padding: .4em .55em; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
.bic-print th.number, .bic-print td.number { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.bic-print tr { break-inside: avoid; }
.bic-print tfoot td { font-weight: 600; }
.bic-print td.up { color: #0b7a3e; }
.bic-print td.down { color: #c62a1f; }
.bic-print td.bic-none { text-align: center; opacity: .6; }
.bic-print td.bar { print-color-adjust: exact; -webkit-print-color-adjust: exact; background: linear-gradient(to right, transparent var(--bar-from), #d3dcfa var(--bar-from), #d3dcfa var(--bar-to), transparent var(--bar-to)) center / calc(100% - 1.1em) 1.4em no-repeat; }
.bic-print .container { text-align: left; }
.bic-print .container p { margin: 0; }
.bic-print .container .title { color: #73726c; font-size: .8125em; }
.bic-print .container .value { font-size: 1.6rem; font-weight: 600; white-space: pre-line; font-variant-numeric: tabular-nums; }
.bic-print .container .value code { font: inherit; }
.bic-print .delta { display: inline-block; margin-top: .2em; font-size: .8rem; font-weight: 600; }
.bic-print .delta.good { color: #0b7a3e; }
.bic-print .delta.bad { color: #c62a1f; }
.bic-print .delta-label, .bic-print .target-text { font-size: .8rem; opacity: .75; }
.bic-print .sparkline { display: block; margin: .4em 0 0; max-width: 100%; overflow: visible; }
.bic-print .sparkline polyline { fill: none; stroke: #0e7490; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.bic-print .target { margin: .5em 0 0; max-width: 12em; }
.bic-print .target-bar { height: 4px; border-radius: 2px; overflow: hidden; background: #e3e0d5; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.bic-print .target-fill { height: 100%; background: #0e7490; }
.bic-print .target.reached .target-fill { background: #0b7a3e; }
.bic-print-filter { display: inline-block; margin-right: 1em; font-size: .9em; }
.bic-print-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .75em; }
/* <tab-group>: its sections one under the other, each with its heading */
.bic-tab-group > section { margin-bottom: 1em; }
.bic-tab-group > section[hidden] { display: block; }
`;

// The document a Host prints: the copy of the dashboard (`html`, untrusted, cleaned by sanitizeSnapshot),
// with the Host's own `css` and stylesheets (`styles`, addresses of .css files), under a policy that lets no
// script run but the Host's, and nothing load but those stylesheets and their fonts (`fonts`, addresses of .woff2
// files: Inter, which every frame gets). Pure: no DOM.
export function buildPrintDocument({ html = '', css = '', styles = [], fonts = [], lang = 'en', title = 'Dashboard' } = {}) {
  if (typeof html !== 'string' || html.length > MAX_PRINT_BYTES) {
    fail('The copy to print is not a text of 20 MB at most');
  }
  const sources = styles.map(fileSource);
  const fontSources = fonts.map(fileSource);
  const csp = [
    "default-src 'none'",
    `script-src '${PRINT_SCRIPT_HASH}'`,
    ["style-src 'unsafe-inline'", ...sources].join(' '),
    'img-src data:',
    ['font-src data:', ...fontSources].join(' '),
    "form-action 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
  ].join('; ') + ';';
  const escape = (text) => String(text).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
  return [
    '<!doctype html>',
    `<html lang="${attribute(lang)}" data-theme="light">`,
    '<head>',
    `<meta http-equiv="Content-Security-Policy" content="${attribute(csp)}">`,
    '<meta charset="utf-8">',
    '<meta name="referrer" content="no-referrer">',
    `<title>${escape(title)}</title>`,
    ...styles.map((href) => resourceTag({ type: 'style', href })),
    `<style>${PRINT_CSS}</style>`,
    `<style>${String(css).replace(/<\/style/gi, '<\\/style')}</style>`,
    '</head>',
    `<body>${sanitizeSnapshot(html)}</body>`,
    `<script>${PRINT_SCRIPT}</script>`,
    '</html>',
  ].join('\n');
}

// Prints `srcdoc` in a frame of `doc` that only the Host's script can drive: <iframe sandbox="allow-scripts
// allow-modals">, out of sight. Removed once printed, or after 60 s. Resolves when the frame was asked to print.
function printInFrame(doc, srcdoc) {
  const frame = doc.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts allow-modals');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position: fixed; left: -10000px; top: 0; width: 210mm; height: 297mm; border: 0;';
  const win = doc.defaultView;
  let timer;
  const done = (event) => {
    if (!event || (event.source === frame.contentWindow && event.data === 'printed')) {
      win.removeEventListener('message', done);
      win.clearTimeout(timer);
      frame.remove();
    }
  };
  return new Promise((resolve) => {
    frame.addEventListener('load', () => {
      win.addEventListener('message', done);
      timer = win.setTimeout(() => done(), 60000);
      frame.contentWindow.postMessage('print', '*');
      resolve();
    }, { once: true });
    frame.srcdoc = srcdoc;
    doc.body.append(frame);
  });
}

// The state a Host gives (option state, setState): the keys a dashboard reads (STATE_KEYS of src/capabilities.js)
function checkStateKeys(state) {
  const unknown = unknownKeys(state, STATE_KEYS);
  if (unknown.length) {
    throw new TypeError(`The state of a dashboard has ${STATE_KEYS.join(', ')}, not ${unknown.join(', ')}.`);
  }
}

export class HostBridge {

  // options:
  // - iframe: the sandboxed <iframe> element
  // - resolveQuery(spec): async, returns { contract, columns, rows, meta }. Gets every query once validated, by its `mode`:
  //   'semantic', 'table' or 'named'. Where the Host's rules go (which names exist, row-level security...)
  // - state: initial { filters, dateRange, options, view, variables, theme }
  // - onStateChange(state), onLog({ direction, message }), onReady(), onRuntimeError(message)
  // - maxPendingQueries: queries of the iframe running at the same time (200); the others are refused
  // - downloads: true to save the files the dashboard asks to download (false: its requests are ignored), or a
  //   function called with each checked file { name, type, content } before it is saved; returning false stops there
  // - links: the address prefixes the links of the dashboard may open in a new tab, or a function called with each
  //   address, which returns true to open it. Without it, the links of the dashboard are drawn as text.
  // - clipboard: false to ignore the texts the dashboard asks to copy (COPY_REQ: Copy JSON under a card of the outputs,
  //   a JSON text of 1 MB at most, copied only right after a click of the viewer); true by default
  // - onSidebarKey(): the viewer pressed Ctrl+B (Cmd+B on a Mac) in the dashboard, whose keys the page does not see:
  //   for a page that shows and hides its sidebar with it. Without it, the frame keeps the key. No other key is sent
  // - print: true to let `requestPrint()` ask the frame for a copy of itself (PRINT_REQ); false by default
  // - autoHeight: true to set the height of the iframe to the height of the dashboard (SIZE), at most 5,000 px,
  //   or that bound in pixels (false: SIZE is ignored)
  // - onEvent(event): what happens, to log it (src/events.js): 'ready', 'first_figure', 'query', 'query_refused',
  //   'runtime_error', 'download'. Plain objects, never a data row. `dashboardId` is copied into each event.
  // - now(): the clock of the rate limits of downloads and links, in milliseconds (Date.now): a test gives its own,
  //   to check them without waiting
  // - every `sanitizeSpec` config key (valuesMeasure, sanitizeParams, maxLimit, ...)
  constructor(options) {
    refuseRemoved(options, 'HostBridge');
    checkDownloadsOption(options);
    checkLinksOption(options);
    checkAutoHeightOption(options);
    checkClipboardOption(options);
    checkSidebarKeyOption(options);
    checkNowOption(options);
    Object.assign(this, { state: {}, target: globalThis.window, maxPendingQueries: 200, now: () => Date.now() }, options);
    // The whole design relies on this attribute: scripts only. With allow-same-origin the dashboard
    // would run as the Host itself (cookies, storage, DOM); the other flags open ways out of the frame.
    const sandbox = this.iframe?.getAttribute ? this.iframe.getAttribute('sandbox') : 'allow-scripts';
    if (sandbox === null || sandbox.trim() !== 'allow-scripts') {
      throw new Error('HostBridge needs <iframe sandbox="allow-scripts"> (and no other sandbox flag)');
    }
    this.pendingQueries = 0;
    this.downloadTimes = [];  // when the last accepted downloads were, for the rate limit
    this.openedAt = -Infinity;  // when the last link was asked, for the rate limit
    this.printRequests = new Map();  // reqId -> { resolve, reject, timer }
    this.printSequence = 0;
    this.loadStarted();
    checkStateKeys(this.state);
    this.state = { filters: {}, dateRange: null, options: {}, view: {}, variables: {}, theme: { mode: 'light' }, ...this.state };
    this.listener = (event) => this.handleMessage(event);
    this.target?.addEventListener('message', this.listener);
  }

  // Events for the application (option `onEvent`): an error there never reaches the dashboard
  emit(type, fields) {
    emitEvent(this.onEvent, this.dashboardId, type, fields);
  }

  // A new dashboard is shown: the durations of 'ready' and 'first_figure' count from now
  loadStarted() {
    this.loadedAt = clock();
    this.figureShown = false;
  }

  destroy() {
    this.target?.removeEventListener('message', this.listener);
    for (const reqId of Array.from(this.printRequests.keys())) {
      this.settlePrint(reqId, { error: 'The dashboard was removed' });
    }
  }

  // Every message says the contract of this library: the frame may load another version
  post(message) {
    message = { contract: CONTRACT, ...message };
    this.onLog?.({ direction: 'out', message });
    // A sandboxed iframe has the opaque origin "null": "*" is the only usable target origin.
    this.iframe.contentWindow?.postMessage(message, '*');
  }

  // Updates the Host state and pushes it to the iframe (no reload of the iframe needed).
  setState(partial = {}) {
    checkStateKeys(partial);
    Object.assign(this.state, partial);
    // `capabilities` tells the frame what this Host accepts: its components then show their download button,
    // their links, and the frame answers PRINT_REQ
    const capabilities = {
      ...(this.acceptsDownloads() ? { downloads: true } : {}),
      ...(this.print === true ? { print: true } : {}),
      ...(this.acceptsLinks() ? { links: true } : {}),
      ...(this.acceptsCopies() ? { copy: true } : {}),
      ...(this.onSidebarKey ? { sidebarKey: true } : {}),
    };
    this.post({ type: 'STATE_SYNC', payload: Object.keys(capabilities).length ? { ...this.state, capabilities } : this.state });
  }

  // A Host page that can write the clipboard and tell whether the viewer just clicked
  acceptsCopies() {
    const navigator = this.target?.navigator;
    return this.clipboard !== false && typeof navigator?.clipboard?.writeText === 'function' && typeof navigator?.userActivation?.isActive === 'boolean';
  }

  acceptsLinks() {
    return typeof this.links === 'function' || (Array.isArray(this.links) && this.links.length > 0);
  }

  // Asks the frame for a copy of itself to print: resolves with its HTML (untrusted: give it to
  // buildPrintDocument), or rejects after `timeoutMs`
  requestPrint(timeoutMs = PRINT_ANSWER_MS) {
    if (this.print !== true) {
      return Promise.reject(new Error('print is off: embedDashboard(container, { ..., print: true })'));
    }
    return new Promise((resolve, reject) => {
      const reqId = `p${++this.printSequence}`;
      const timer = setTimeout(() => this.settlePrint(reqId, { error: `No copy to print after ${timeoutMs / 1000} s` }), timeoutMs);
      this.printRequests.set(reqId, { resolve, reject, timer });
      this.post({ type: 'PRINT_REQ', reqId });
    });
  }

  settlePrint(reqId, { html, error }) {
    const request = this.printRequests.get(reqId);
    if (!request) {
      return false;
    }
    this.printRequests.delete(reqId);
    clearTimeout(request.timer);
    if (error) {
      request.reject(new Error(error));
    }
    else if (typeof html !== 'string' || html.length > MAX_PRINT_BYTES) {
      request.reject(new Error('The copy to print is not a text of 20 MB at most'));
    }
    else {
      request.resolve(html);
    }
    return true;
  }

  acceptsDownloads() {
    return this.downloads === true || typeof this.downloads === 'function';
  }

  async handleMessage(event) {
    // `event.origin` is "null" for a sandboxed iframe: the only reliable check is the sender window.
    if (!this.iframe?.contentWindow || event.source !== this.iframe.contentWindow) {
      return false;
    }
    const message = event.data;
    if (!message || typeof message !== 'object' || typeof message.type !== 'string') {
      return false;
    }
    this.onLog?.({ direction: 'in', message });
    if (message.contract !== CONTRACT) {
      return this.refuseContract(message);
    }
    switch (message.type) {
      case 'BRIDGE_READY':
        // A new dashboard document has loaded in the iframe. Answers to the queries of the previous
        // one must not reach it: both number their requests from q1.
        this.generation = (this.generation || 0) + 1;
        this.setState();
        break;
      case 'QUERY_REQ':
        await this.handleQuery(message);
        break;
      case 'FILTER_SET':
        this.handleFilterSet(message);
        break;
      case 'DOWNLOAD_REQ':
        // Without the `downloads` option the message does not exist, as for any unknown type
        if (!this.acceptsDownloads()) {
          return false;
        }
        await this.handleDownload(message);
        break;
      case 'OPEN_REQ':
        // Without the `links` option the message does not exist, as for any unknown type
        if (!this.acceptsLinks()) {
          return false;
        }
        await this.handleOpen(message);
        break;
      case 'COPY_REQ':
        // With `clipboard: false`, or a page that cannot copy, the message does not exist, as for any unknown type
        if (!this.acceptsCopies() || typeof message.reqId !== 'string' || message.reqId.length > 50) {
          return false;
        }
        await this.handleCopy(message);
        break;
      case 'SIDEBAR_KEY':
        // Without the `onSidebarKey` option the message does not exist, as for any unknown type
        if (!this.onSidebarKey) {
          return false;
        }
        this.onSidebarKey();
        break;
      case 'PRINT_RES':
        // Only the answer to a request of the Host: the frame cannot start a print
        if (this.print !== true || typeof message.reqId !== 'string' || !this.settlePrint(message.reqId, { html: message.html })) {
          return false;
        }
        break;
      case 'SIZE':
        // Without the `autoHeight` option the message does not exist, as for any unknown type
        if (!this.autoHeight) {
          return false;
        }
        this.handleSize(message);
        break;
      case 'DASHBOARD_READY':
        this.emit('ready', { duration_ms: since(this.loadedAt) });
        this.onReady?.();
        break;
      case 'RUNTIME_ERROR':
        // Written by the dashboard: text of unknown origin, clipped. Never show it to someone else than the viewer.
        this.onRuntimeError?.({ type: 'RUNTIME_ERROR', message: clip(message.message, 500), line: Number(message.line) || undefined, stack: clip(message.stack, 2000) });
        this.emit('runtime_error', { message: clip(message.message, 500), line: Number(message.line) || null });
        break;
      default:
        return false;
    }
    return true;
  }

  // A message of a frame of another contract, or of none (another version of the library): a query is answered with
  // an error, the first BRIDGE_READY is reported, anything else is ignored.
  refuseContract(message) {
    const text = `The dashboard frame speaks contract ${clip(showContract(message.contract), 50)}, this Host speaks contract ${CONTRACT}: load the same version of BI Components in both.`;
    if (message.type === 'QUERY_REQ' && typeof message.reqId === 'string' && message.reqId.length <= 50) {
      this.post({ type: 'QUERY_RES', reqId: message.reqId, error: text });
    }
    else if (message.type === 'BRIDGE_READY' && !this.contractReported) {
      this.contractReported = true;
      this.onRuntimeError?.({ type: 'RUNTIME_ERROR', message: text });
      this.emit('runtime_error', { message: text, line: null });
    }
    return false;
  }

  async handleQuery({ reqId, spec }) {
    if (typeof reqId !== 'string' || reqId.length > 50) {
      return;
    }
    const started = clock();
    if (this.pendingQueries >= this.maxPendingQueries) {
      // A dashboard cannot flood the engine with the rights of the person looking at it
      this.emit('query_refused', { ...describeQuery(spec), refused_by: 'browser', error: 'Too many queries are running', duration_ms: 0 });
      return this.post({ type: 'QUERY_RES', reqId, error: 'Too many queries are running' });
    }
    this.pendingQueries += 1;
    const generation = this.generation;
    const post = (message) => generation === this.generation && this.post(message);
    let clean;
    try {
      clean = sanitizeSpec(spec, this);
      const answer = await this.resolveQuery(clean);
      // resolveQuery is the Host's code, which may write { columns, rows, meta } without contract; an answer it
      // passes on from an engine of another contract is refused, as the frame would refuse it. `columns` goes on as
      // it is: the frame refuses an answer that has none, with a message that says what to write.
      if (answer?.contract !== undefined && answer.contract !== CONTRACT) {
        fail(msg('error.contract', { got: showContract(answer.contract), contract: CONTRACT }, this.iframe?.ownerDocument?.documentElement));
      }
      const { columns, rows, meta } = answer || {};
      post({ type: 'QUERY_RES', reqId, ...(columns === undefined ? {} : { columns }), rows, meta: meta || {} });
      // Counts and names only: the rows stay out of the events
      this.emit('query', { ...describeQuery(clean), row_count: Array.isArray(rows) ? rows.length : 0, duration_ms: since(started) });
      if (!this.figureShown && generation === this.generation) {
        this.figureShown = true;  // the first answer the dashboard draws: the time to the first figure
        this.emit('first_figure', { duration_ms: since(this.loadedAt) });
      }
    }
    catch (error) {
      post({ type: 'QUERY_RES', reqId, error: String(error?.message || error) });
      // Refused by the checks of this file (`clean` not built yet), or by resolveQuery (the Host, its engine)
      this.emit('query_refused', { ...describeQuery(clean || spec), refused_by: clean ? 'resolveQuery' : 'browser', error: clip(error?.message || error, 500), duration_ms: since(started) });
    }
    finally {
      this.pendingQueries -= 1;
    }
  }

  async handleDownload({ file }) {
    try {
      // First, and whatever the request is worth: a dashboard cannot make the Host decode files in a loop
      const now = this.now();
      this.downloadTimes = this.downloadTimes.filter((time) => now - time < 60000);
      if (this.downloadTimes.length >= DOWNLOADS_PER_MINUTE || now - this.downloadTimes.at(-1) < DOWNLOAD_INTERVAL_MS) {
        fail('too many downloads (one per second and five per minute at most)');
      }
      this.downloadTimes.push(now);
      const clean = sanitizeDownload(file);
      if (clean.type === EML) {
        clean.content = await emailBytes(clean.content);  // the Host writes the message
      }
      const downloads = this.downloads;
      if (typeof downloads === 'function' && await downloads(clean) === false) {
        this.emit('download', { file_type: clean.type, saved: false });
        return;  // refused, or handled, by the Host
      }
      await saveFile(clean, this.target?.document);
      this.emit('download', { file_type: clean.type, saved: true });
    }
    catch (error) {
      this.emit('download', { saved: false, error: clip(error?.message || error, 300) });
      this.onRuntimeError?.({ type: 'RUNTIME_ERROR', message: `Rejected DOWNLOAD_REQ: ${clip(error?.message || error, 300)}` });
    }
  }

  async handleCopy({ reqId, text }) {
    let ok = false;
    try {
      const clean = sanitizeCopy(text);
      // The click of the viewer in the frame activated this page too; without it, nothing is copied
      if (!this.target.navigator.userActivation.isActive) {
        fail('no click of the viewer just before');
      }
      await this.target.navigator.clipboard.writeText(clean);
      ok = true;
    }
    catch (error) {
      this.onRuntimeError?.({ type: 'RUNTIME_ERROR', message: `Rejected COPY_REQ: ${clip(error?.message || error, 300)}` });
    }
    this.post({ type: 'COPY_RES', reqId, ok });
  }

  async handleOpen({ url }) {
    try {
      // First, and whatever the request is worth: one link per second
      const now = this.now();
      if (now - this.openedAt < OPEN_INTERVAL_MS) {
        fail('too many links (one per second at most)');
      }
      this.openedAt = now;
      const href = sanitizeLink(url, this.target?.document?.baseURI);
      const links = this.links;
      const allowed = typeof links === 'function' ? await links(href) === true : linkAllowed(href, links);
      if (!allowed) {
        fail(`not an address this Host opens: ${printable(clip(href, 200))}`);
      }
      // A new tab that knows neither this page nor where it came from
      this.target?.open(href, '_blank', 'noopener,noreferrer');
    }
    catch (error) {
      this.onRuntimeError?.({ type: 'RUNTIME_ERROR', message: `Rejected OPEN_REQ: ${clip(error?.message || error, 300)}` });
    }
  }

  handleSize({ height }) {
    if (!Number.isFinite(height) || height < 0 || !this.iframe?.style) {
      return;
    }
    const bound = this.autoHeight === true ? MAX_AUTO_HEIGHT : Math.min(this.autoHeight, MAX_AUTO_HEIGHT);
    this.iframe.style.height = `${Math.ceil(Math.min(height, bound))}px`;
  }

  handleFilterSet({ type: _type, contract: _contract, ...state }) {
    // A key of another version of the library is not read, and reported: the state is not taken in part
    const unknown = unknownKeys(state, VIEWER_KEYS);
    if (unknown.length) {
      this.onRuntimeError?.({ type: 'RUNTIME_ERROR', message: `Rejected FILTER_SET: ${unknownKeysText('FILTER_SET', unknown)}` });
      return;
    }
    const { filters, dateRange, options, view } = state;
    try {
      const named = (values, valid = (key) => IDENTIFIER.test(key)) => Object.fromEntries(Object.entries(values || {}).filter(([key, value]) => valid(key) && isPrimitive(value)).slice(0, 100));
      const clean = {
        filters: sanitizeFilters(filters) || {},
        dateRange: sanitizeDateRange(dateRange),
        options: named(options),
        // The view (src/view.js): what the viewer opened, as the options
        view: named(view, isViewName),
      };
      Object.assign(this.state, clean);
      this.onStateChange?.(this.state);
    }
    catch (error) {
      this.onRuntimeError?.({ type: 'RUNTIME_ERROR', message: `Rejected FILTER_SET: ${error.message}` });
    }
  }

}


// ---------------------------------------------------------------------------
// Building the iframe document
// ---------------------------------------------------------------------------

// One file the iframe is allowed to download, as a CSP source: this address and no other
// (a query string is not part of what a CSP compares).
function fileSource(url) {
  const { protocol, origin, pathname } = new URL(url);
  if (!/^https?:$/.test(protocol) || pathname.endsWith('/') || /[;,']/.test(pathname)) {
    fail(`The iframe cannot be allowed to load ${url}: give the address of one file, without ";", "," or "'"`);
  }
  return origin + pathname;
}

// The places the iframe may show images from (`images` of embedDashboard): an origin or a folder of https, as a CSP
// source ('https://tile.openstreetmap.org/'). Every image is a request the dashboard makes: its address can carry
// data out to the logs of that server. So the Host names each place, narrowly; none by default.
export function imageSources(images = []) {
  if (!Array.isArray(images) || images.some((image) => typeof image !== 'string')) {
    fail(`images must be a list of addresses, got ${JSON.stringify(images)}`);
  }
  return images.map((image) => {
    let url;
    try {
      url = new URL(image);
    }
    catch {
      fail(`images: ${image} is not an address: give an origin or a folder, such as https://tile.openstreetmap.org/`);
    }
    const { protocol, origin, pathname, search, hash, username, password } = url;
    if (protocol !== 'https:' || search || hash || username || password || /[;,'*\s]/.test(image) || !(image === origin || pathname.endsWith('/'))) {
      fail(`images: the frame cannot be allowed to show images from ${image}: give an origin or a folder of https, ending with "/" (https://tile.openstreetmap.org/), without "*", ";", "," or "'"`);
    }
    return image === origin ? origin : origin + pathname;
  });
}

// First script of the iframe. Defense in depth for what a CSP <meta> does not cover:
// - WebRTC ignores connect-src (the name of a STUN server leaks through DNS): its constructors are removed;
// - a nested frame would get them back in a fresh window: frames are removed as soon as they are added,
//   in the document and in every shadow root, and the APIs creating shadow roots from HTML text are disabled.
// A dashboard has no use for any of these. See "What your application must do" in docs/reference/security-controls.md.
const LOCKDOWN = `(() => {
  const remove = (object, name) => { try { Object.defineProperty(object, name, { value: undefined, writable: false, configurable: false }); } catch (error) {} };
  ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCIceTransport'].forEach((name) => remove(window, name));
  [[Document.prototype, 'write'], [Document.prototype, 'writeln'], [Document, 'parseHTMLUnsafe'], [Element.prototype, 'setHTMLUnsafe'], [ShadowRoot.prototype, 'setHTMLUnsafe']].forEach(([object, name]) => remove(object, name));
  [HTMLIFrameElement, HTMLObjectElement, HTMLEmbedElement, window.HTMLFrameElement].filter(Boolean).forEach((type) => ['contentWindow', 'contentDocument', 'getSVGDocument'].forEach((name) => remove(type.prototype, name)));
  const FRAMES = 'iframe, frame, object, embed';
  const watch = (root) => new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === 1) (node.matches(FRAMES) ? [node] : node.querySelectorAll(FRAMES)).forEach((frame) => frame.remove());
    }
  }).observe(root, { childList: true, subtree: true });
  watch(document);
  const attachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) { const root = attachShadow.call(this, init); watch(root); return root; };
})();`;

const attribute = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

// `crossorigin`: never a cookie with a request of the frame. The server of the file must then allow it (CORS),
// as jsDelivr does. bi-components.js goes without (`cors: false`), so that any server can give it to the frames.
function resourceTag({ type, href, src, text, defer, cors = true }) {
  const remote = cors ? ' crossorigin="anonymous"' : '';
  if (type === 'style') {
    return href ? `<link rel="stylesheet" href="${attribute(href)}"${remote}>` : `<style>${String(text).replace(/<\/style/gi, '<\\/style')}</style>`;
  }
  return `<script src="${attribute(src)}"${remote}${defer ? ' defer' : ''}></script>`;
}

// The document of the dashboard itself. The CSP <meta> is the very first element of <head>,
// so that it applies to everything that follows.
export function buildDashboardDocument({ body = '', head = [], css = '', csp = DEFAULT_CSP, theme = 'light', lang = 'en', outputs = true } = {}) {
  return [
    '<!doctype html>',
    `<html lang="${attribute(lang)}" data-theme="${attribute(theme)}">`,
    '<head>',
    `<meta http-equiv="Content-Security-Policy" content="${attribute(csp)}">`,
    '<meta charset="utf-8">',
    '<meta name="referrer" content="no-referrer">',
    // Read by bi-components.js: here, the data comes from the Host. A script of the dashboard runs before it and
    // could remove it: bi-components.js would then try to start DuckDB-WASM, which the CSP does not let it
    // download. The frame only breaks itself; it still has no network and no access to the page.
    '<meta name="bi-components" content="embedded">',
    // `outputs: false`: the output tags draw no tab bar (src/components/outputs.js), the dashboard only; 'always':
    // the tab bar for one output too; 'preview': too, the messages first and the first tab open (a playground)
    ...(outputs === true ? [] : [`<meta name="bi-components-outputs" content="${outputs === 'always' || outputs === 'preview' ? outputs : 'off'}">`]),
    // The stylesheets of the Host come first: `css` can override them
    ...head.filter((resource) => resource.type === 'style').map(resourceTag),
    `<style>${css}</style>`,
    `<script>${LOCKDOWN}</script>`,
    ...head.filter((resource) => resource.type === 'script').map(resourceTag),
    '</head>',
    // Shadow roots declared in HTML are the one place the lockdown script cannot watch
    `<body>${String(body).replace(/shadowroot(?=mode|clonable|delegatesfocus|serializable)/gi, 'data-blocked-shadowroot')}</body>`,
    '</html>',
  ].join('\n');
}

// Stylesheets (.css), classic scripts (.js) and fonts (.woff2, .woff) the Host gives every dashboard, by their URL
// (relative to `base`, the address of the page by default). The iframe downloads them: its policy names each file.
// A font is only allowed: the @font-face of a stylesheet given too loads it.
const RESOURCE_TYPES = { css: 'style', js: 'script', woff2: 'font', woff: 'font' };
function frameResources(resources = [], base = globalThis.location?.href) {
  if (!Array.isArray(resources) || resources.some((resource) => typeof resource !== 'string')) {
    fail(`resources must be a list of addresses, got ${JSON.stringify(resources)}`);
  }
  const allowed = { scripts: [], styles: [], fonts: [] };  // what the iframe may download
  const head = resources.map((resource) => {
    const url = new URL(resource, base).href;
    const extension = new URL(url).pathname.match(/\.(css|js|woff2?)$/i)?.[1].toLowerCase();
    if (!extension) {
      fail(`resources: ${resource} is neither a stylesheet (.css), a classic script (.js) nor a font (.woff2, .woff)`);
    }
    const type = RESOURCE_TYPES[extension];
    allowed[`${type}s`].push(fileSource(url));
    return type === 'script' ? { type, src: url } : { type, href: url };
  });
  return { allowed, head };
}

// bi-components.js, which every frame loads: the address of that file (relative to `base`).
function componentsFile(components, base = globalThis.location?.href) {
  if (typeof components !== 'string' && !(components instanceof URL)) {
    fail('embedDashboard needs components: the address of bi-components.js, which each frame loads (bi-components-host.js gives the one next to it)');
  }
  const url = new URL(components, base).href;
  if (!new URL(url).pathname.endsWith('.js')) {
    fail(`components is the address of bi-components.js, got ${url}`);
  }
  fileSource(url);  // one file, http(s)
  return url;
}

// layout.css, next to bi-components.js: the page around the components (src/layout.css)
export function layoutFile(components) {
  return new URL('layout.css', components).href;
}

// Inter, next to bi-components.js (dist/inter.woff2): the font of the components, in a frame as in a page of its own
// (src/page_style.js), so that a dashboard looks the same wherever it is shown
export function fontFile(components) {
  return new URL(FONT_FILE, components).href;
}

const SRCDOC_OPTIONS = ['body', 'components', 'resources', 'images', 'css', 'theme', 'lang', 'base', 'outputs'];

// The libraries bi-components.js loads from its own folder when a component needs them (src/libraries.js):
// echarts.js, ssf.js. The frame may load them, there and nowhere else.
export function libraryFiles(components) {
  return LIBRARY_FILES.map((file) => new URL(file, components).href);
}

// A dashboard whose scripts use window.echarts as soon as they run: echarts.js is put before bi-components.js, so
// that it is there for them, as when ECharts was part of bi-components.js. Any mention counts (a guess on the side
// of loading it); a dashboard of components alone loads it when its first chart renders, or never.
const USES_ECHARTS = new RegExp(`\\b${LIBRARIES.echarts.global}\\b`);

// The `srcdoc` of <iframe sandbox="allow-scripts">: the dashboard (`body`, untrusted), and all it needs.
// The iframe may download bi-components.js (`components`), the libraries next to it, and the `resources`: those
// files and nothing else.
export function buildSrcdoc(options = {}) {
  for (const name of Object.keys(options)) {
    if (!SRCDOC_OPTIONS.includes(name)) {
      fail(`buildSrcdoc has no "${name}" option. It takes ${SRCDOC_OPTIONS.join(', ')}`);
    }
  }
  const components = componentsFile(options.components, options.base);
  const { allowed, head } = frameResources(options.resources, options.base);
  const libraries = libraryFiles(components);
  // The components come last, and run when the document is parsed (`defer`), before any dashboard script
  if (USES_ECHARTS.test(String(options.body ?? ''))) {
    head.push({ type: 'script', src: libraries[LIBRARY_FILES.indexOf(LIBRARIES.echarts.file)], defer: true, cors: false });
  }
  allowed.scripts.push(fileSource(components), ...libraries.map(fileSource));
  head.push({ type: 'script', src: components, defer: true, cors: false });
  const csp = buildCsp({ ...allowed, images: imageSources(options.images) });
  const { body, css, theme, lang, outputs } = options;
  return [
    '<!doctype html>',
    '<html>',
    '<head>',
    `<meta http-equiv="Content-Security-Policy" content="${attribute(csp)}">`,
    '<meta charset="utf-8">',
    '<style>html, body { margin: 0; height: 100%; overflow: hidden; background: transparent; } iframe { display: block; border: 0; width: 100%; height: 100%; }</style>',
    '</head>',
    '<body>',
    `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${attribute(buildDashboardDocument({ body, head, css, csp, theme, lang, outputs }))}"></iframe>`,
    `<script>(() => {
  const dashboard = document.querySelector('iframe').contentWindow;
  addEventListener('message', (event) => {
    if (event.source === dashboard) { parent.postMessage(event.data, '*'); }
    else if (event.source === parent) { dashboard.postMessage(event.data, '*'); }
  });
})();</script>`,
    '</body>',
    '</html>',
  ].join('\n');
}


// ---------------------------------------------------------------------------
// embedDashboard: the one function a Host calls
// ---------------------------------------------------------------------------

const DOCUMENT_OPTIONS = ['components', 'html', 'resources', 'images', 'css', 'theme', 'lang', 'title', 'base', 'layout', 'outputs'];
const BRIDGE_OPTIONS = [
  'resolveQuery', 'state', 'valuesMeasure',
  'comparisons', 'maxLimit', 'sanitizeParams', 'maxPendingQueries',
  'onReady', 'onStateChange', 'onRuntimeError', 'onLog',
  'downloads', 'print', 'autoHeight', 'links', 'clipboard', 'onSidebarKey',
  'onEvent', 'dashboardId', 'now',
];

// Shows an untrusted dashboard in `container`, inside a sandboxed iframe this function creates, and
// answers its queries. Returns a handle:
//
//   dashboard.setState({ theme: { mode: 'dark' } });   // pushed to the running dashboard, no reload
//   dashboard.load(otherHtml);                         // another dashboard: selection reset, late answers dropped
//   dashboard.state                                    // { filters, dateRange, options, view, variables, theme }
//   dashboard.configure({ maxLimit: 500 });             // change a rule of the Host for the next queries
//   dashboard.print();                                 // with `print: true`: prints a checked copy of the dashboard
//   dashboard.emit('validation', { ok, errors });     // an event of the application, through onEvent (time, dashboardId)
//   dashboard.destroy();                               // removes the iframe and the listener
export function embedDashboard(container, options = {}) {
  if (!container || typeof container.append !== 'function') {
    fail('embedDashboard needs the element the dashboard goes in');
  }
  refuseRemoved(options, 'embedDashboard');
  for (const name of Object.keys(options)) {
    if (!DOCUMENT_OPTIONS.includes(name) && !BRIDGE_OPTIONS.includes(name)) {
      fail(`embedDashboard has no "${name}" option. It takes ${[...DOCUMENT_OPTIONS, ...BRIDGE_OPTIONS].join(', ')}`);
    }
  }
  if (typeof options.resolveQuery !== 'function') {
    fail('embedDashboard needs resolveQuery(spec), which returns { contract, columns, rows, meta }');
  }
  const { components, html, resources = [], images: imageOption = [], css: hostCss = '', theme, lang = 'en', base, layout = true, outputs = true, ...bridgeOptions } = options;
  if (typeof outputs !== 'boolean' && outputs !== 'always' && outputs !== 'preview') {
    fail('outputs must be true (the default: a page with two output tags or more shows their tabs), \'always\' (the tabs for one output too), \'preview\' (the tabs for one output too, the messages first and open: a playground) or false (the dashboard only)');
  }
  if (typeof layout !== 'boolean') {
    fail('layout must be true (the default: layout.css next to bi-components.js lays out the dashboard) or false (your own CSS, in resources or css)');
  }
  // The title of the frame, read by screen readers: in the language of the dashboard unless given
  const title = options.title ?? msg('dashboard.title', {}, lang);
  // Checked now, not when the first dashboard is shown, and resolved once: a page whose address changes
  // (a route of a single-page app) still gives every dashboard the same files.
  const script = componentsFile(components, base);
  const images = imageSources(imageOption);
  // layout.css and Inter first: in the layer "bic", below any rule of the Host whatever the order; first, all the same.
  // The font is only allowed (a font is not linked): the @font-face of `css` loads it
  const { head } = frameResources([...(layout ? [layoutFile(script), fontFile(script)] : []), ...resources], base);
  const css = layout ? `${fontCss(fontFile(script))}\n${hostCss}` : hostCss;
  const files = head.map((resource) => resource.href || resource.src);
  const stylesheets = head.filter((resource) => resource.type === 'style').map((resource) => resource.href);
  const fonts = head.filter((resource) => resource.type === 'font').map((resource) => resource.href);

  const newFrame = () => {
    const frame = container.ownerDocument.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');  // scripts only: never allow-same-origin
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.title = title;
    frame.style.cssText = 'display: block; width: 100%; height: 100%; border: 0;';
    return frame;
  };
  let iframe = newFrame();
  container.append(iframe);

  let printing = false;
  const state = { ...bridgeOptions.state };
  if (theme) {
    state.theme = { ...state.theme, mode: theme };
  }
  const bridge = new HostBridge({ ...bridgeOptions, state, iframe, target: container.ownerDocument.defaultView });
  // What a new dashboard starts from: the selection given at first (filters, period, options, view), never what
  // the viewer chose in the previous one. Theme and variables (who is looking) are kept.
  const { filters, dateRange, options: initialOptions, view } = bridge.state;
  const selection = JSON.stringify({ filters, dateRange, options: initialOptions, view });

  const dashboard = {
    get iframe() {
      return iframe;
    },
    get state() {
      return bridge.state;
    },
    setState(partial) {
      bridge.setState(partial);
    },
    configure(rules = {}) {
      refuseRemoved(rules, 'configure');
      for (const name of Object.keys(rules)) {
        if (!BRIDGE_OPTIONS.includes(name) || name === 'state') {
          fail(`configure takes the rules of embedDashboard (${BRIDGE_OPTIONS.filter((option) => option !== 'state').join(', ')}), not "${name}"`);
        }
      }
      checkDownloadsOption(rules);
      checkAutoHeightOption(rules);
      checkLinksOption(rules);
      checkClipboardOption(rules);
      checkSidebarKeyOption(rules);
      checkNowOption(rules);
      Object.assign(bridge, rules);
      if ('downloads' in rules || 'print' in rules || 'links' in rules || 'clipboard' in rules || 'onSidebarKey' in rules) {
        bridge.setState();  // the frame learns whether its components may show their download button, its links, print, copy or send Ctrl+B
      }
    },
    // A copy of the dashboard as it is shown (each chart as a drawing, each table with every row it loaded),
    // checked by the Host, printed from a frame of its own. Only with the option `print`. The frame of the
    // dashboard never prints, and nothing it does starts a print.
    async print() {
      if (printing) {
        fail('A print is already running');
      }
      printing = true;
      try {
        const copy = await bridge.requestPrint();
        const page = buildPrintDocument({ html: copy, css, styles: stylesheets, fonts, lang, title });
        await printInFrame(container.ownerDocument, page);
        bridge.emit('print', { printed: true });
      }
      catch (error) {
        bridge.emit('print', { printed: false, error: clip(error?.message || error, 300) });
        throw error;
      }
      finally {
        printing = false;
      }
    },
    // Events of the application in the same stream as those of the Host: the result of validateDashboard, a
    // correction asked to a model... `type` and the fields are the application's; `time` and `dashboard` are added.
    emit(type, fields = {}) {
      bridge.emit(String(type), fields);
    },
    load(nextHtml, nextState = {}) {
      checkStateKeys(nextState);
      Object.assign(bridge.state, JSON.parse(selection), nextState);
      bridge.generation = (bridge.generation || 0) + 1;  // answers to the previous dashboard are dropped
      bridge.loadStarted();
      bridge.emit('load', { html_length: String(nextHtml ?? '').length });
      // The <source-view> elements stay with the Host: the SQL of a view is for the server (src/views.js), and the
      // frame, which never runs it, sends table="name" only. The <source-table> elements too: the files of the tables
      // are for the engine of the Host (createDuckDBEngine), the frame has no network.
      // The lines that load bi-components.js and layout.css (written for a page of its own) go too: the frame has both
      const body = extractSourceTables(extractViews(withoutPageTags(String(nextHtml ?? ''))).html).html;
      // Each dashboard goes in a new frame, its document set before the frame is in the page. Desktop Chrome
      // (sandboxed frames in a process of their own) could leave a frame blank when its document was replaced: while
      // it was hidden (the panel of a phone, closed), or a few milliseconds after the previous one. And a document set
      // in a frame already in the page is a navigation of that frame, which WebKit and Firefox keep in the history of
      // the page: Back would then go to the frame, not to what the page showed before
      const next = newFrame();
      next.srcdoc = buildSrcdoc({ body, components: script, resources: files, images, css, lang, theme: bridge.state.theme?.mode, outputs });
      iframe.replaceWith(next);
      iframe = next;
      bridge.iframe = next;
      bridge.onStateChange?.(bridge.state);  // the selection was reset
    },
    destroy() {
      bridge.destroy();
      iframe.remove();
    },
  };
  if (html !== undefined) {
    dashboard.load(html);
  }
  return dashboard;
}
