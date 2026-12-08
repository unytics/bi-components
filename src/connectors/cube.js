// Cube, the semantic layer, answering the components straight from the browser: a static page, no backend
// between the page and Cube.
//
//   <source-cube url="https://cube.example.com/cubejs-api/v1" token-url="/cube-token"></source-cube>
//   <script src=".../bi-components.js" defer></script>
//
// The port of `bi_components.cube` (python/src/bi_components/cube.py): the same names, the same Cube queries,
// the same answers. tests/fixtures/cube_cases.json holds queries and their answers; both test suites run them on
// the answers Cube gave (tests/fixtures/cube_answers.json).
//
// - The measures of the components are the measures of Cube, its dimensions are theirs (`orders.country` is
//   `country` when no other member has that name), and one time dimension of Cube is the time column.
// - A query is checked as the measures engine checks it (`sanitizeSpec`, the names read from `/meta`), then
//   written as a Cube query: members, `filters`, `timeDimensions`, `order`, `limit`. Filter values are values
//   of Cube filters, which Cube binds as parameters.
// - A comparison (`period_comparison_method`) is a second query on the period before, joined here. Cube's own
//   `compareDateRange` gives the rows of two periods but does not move one onto the other.
//
// Security: the page runs in the visitor's browser, so nothing here is a security boundary. The token is: your
// backend signs it with the viewer's security context, and Cube applies its own rules (`queryRewrite`,
// access policies). The browser never holds the API secret of Cube. See docs/guides/cube.md.
import { sanitizeSpec, restrictFilters } from './host-bridge.js';
import { createBatchConnector } from './http-api.js';
import { installDashboard } from '../dashboard.js';
import { CONTRACT } from '../capabilities.js';
import { COMPARISON_METHODS, alignedPeriods, binOf, daysIn, joinComparison, periodBefore, regroup, shiftOf, sortRows, truncate } from './comparisons.js';

const QUERY_KEYS = new Set([
  'mode', 'metrics', 'dimensions', 'attributes', 'date_granularity', 'date_range', 'filters',
  'period_comparison_method', 'sort_by', 'sort_ascending', 'limit', 'params', 'options', 'bins',
]);
const COMPARISONS = Object.keys(COMPARISON_METHODS);  // yoy, mom, prev_period, yoy_364: comparisons.js
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;
const PARAM_TYPES = ['boolean', 'string', 'number'];
// Aggregations of Cube whose results can be added up again: a total of daily totals, the smallest of daily minimums
const ADDITIVE = { sum: 'sum', count: 'sum', min: 'min', max: 'max' };
// Cube answers "Continue wait" while a query runs: asked again after this many milliseconds
const CONTINUE_WAIT_MS = 500;
// A token from token-url is fetched again this long before it expires
const TOKEN_MARGIN_S = 60;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (object, name) => Object.hasOwn(object, name);
const fail = (message) => {
  throw new Error(message);
};

// The base of the REST API: `http://localhost:4000`, `.../cubejs-api` and `.../cubejs-api/v1` all give
// `http://localhost:4000/cubejs-api/v1`. A path of its own (`basePath` of Cube) ends with /v1: kept.
export function cubeApiUrl(url) {
  const base = String(url || '').replace(/\/+$/, '');
  if (base.endsWith('/v1')) {
    return base;
  }
  return base.endsWith('/cubejs-api') ? `${base}/v1` : `${base}/cubejs-api/v1`;
}

// Calls the REST API of Cube: `transport(path, query, headers)` resolves to the JSON Cube answers. `path` is
// `meta` or `load`; `query` the Cube query of `load`. An answer of Cube with an error (a 4xx with `{error}`) is
// returned as it is, with its `status`, for the engine to read.
export function httpTransport(url, { fetch: fetchFn = globalThis.fetch?.bind(globalThis), timeoutMs = 30000 } = {}) {
  const base = cubeApiUrl(url);
  return async (path, query, headers) => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const response = await fetchFn(`${base}/${path}`, {
        method: query ? 'POST' : 'GET',
        headers: { accept: 'application/json', ...(query ? { 'content-type': 'application/json' } : {}), ...headers },
        body: query ? JSON.stringify({ query }) : undefined,
        // The token is the credential: no cookie of the page goes to Cube
        credentials: 'omit',
        signal: controller?.signal,
      });
      let answer = null;
      const text = await response.text();
      try {
        answer = JSON.parse(text);
      }
      catch {
        // not JSON
      }
      if (response.ok && isObject(answer)) {
        return answer;
      }
      if (isObject(answer) && 'error' in answer) {
        return { error: answer.error, status: response.status };
      }
      return { error: `Cube answered ${response.status} to ${path}: ${text.slice(0, 200)}`, status: response.status };
    }
    catch (error) {
      throw new Error(error?.name === 'AbortError' ? `Cube did not answer within ${Math.round(timeoutMs / 1000)} seconds` : `Cube cannot be reached: ${error?.message || error}`);
    }
    finally {
      clearTimeout(timer);
    }
  };
}

// The claims of a JSON Web Token, unchecked: only to know when it expires.
export function tokenClaims(token) {
  try {
    const body = String(token).replace(/^Bearer\s+/i, '').split('.')[1];
    const text = atob(body.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(body.length / 4) * 4, '='));
    const claims = JSON.parse(text);
    return isObject(claims) ? claims : {};
  }
  catch {
    return {};
  }
}

// A token from your backend: GET `url` answers `{ "token": "..." }` (or the token as text). Kept until a minute
// before it expires (its `exp`, or `expires_in` seconds of the answer), and fetched again when Cube refuses it.
export function tokenFetcher(url, { fetch: fetchFn = globalThis.fetch?.bind(globalThis), credentials = 'same-origin', now = () => Date.now() / 1000, base } = {}) {
  let kept = null;  // { token, expires }
  let pending = null;
  return async ({ refresh = false } = {}) => {
    if (!refresh && kept && (kept.expires === null || kept.expires - TOKEN_MARGIN_S > now())) {
      return kept.token;
    }
    pending ||= (async () => {
      const response = await fetchFn(new URL(url, base || globalThis.document?.baseURI).href, { headers: { accept: 'application/json' }, credentials });
      if (!response.ok) {
        throw new Error(`No token for Cube: ${url} answered ${response.status}`);
      }
      const text = (await response.text()).trim();
      let token = text;
      let expiresIn = null;
      try {
        const body = JSON.parse(text);
        token = typeof body === 'string' ? body : body?.token;
        expiresIn = typeof body?.expires_in === 'number' ? body.expires_in : null;
      }
      catch {
        // the token as text
      }
      if (typeof token !== 'string' || !token) {
        throw new Error(`No token for Cube: ${url} gave no "token"`);
      }
      const { exp } = tokenClaims(token);
      kept = { token, expires: typeof exp === 'number' ? exp : expiresIn !== null ? now() + expiresIn : null };
      return token;
    })().finally(() => {
      pending = null;
    });
    return pending;
  };
}

// ---------------------------------------------------------------------------------------------- the model

// A day of Cube (`2026-03-01T00:00:00.000`) as `2026-03-01`.
const asDay = (value) => (typeof value === 'string' && value.length >= 10 ? value.slice(0, 10) : null);

// A filter value as the text Cube takes.
const filterText = (item) => (typeof item === 'boolean' ? (item ? 'true' : 'false') : String(item));

// Cube writes numbers as text: `"3836"`, `"1121103.01"`.
function number(value) {
  if (value === null || value === undefined || typeof value === 'boolean') {
    return value ?? null;
  }
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (Number.isNaN(parsed)) {
    return value;
  }
  return Number.isFinite(parsed) ? parsed : null;
}

function checkParams(params) {
  if (!isObject(params)) {
    throw new TypeError('params is {name: {type, filters, label, description}}');
  }
  for (const [name, item] of Object.entries(params)) {
    const kind = isObject(item) ? item.type : null;
    if (!NAME.test(name) || !(PARAM_TYPES.includes(kind) || (Array.isArray(kind) && kind.length))) {
      throw new TypeError(`param ${name}: {type: boolean, string, number or a list of values, filters: Cube filters}`);
    }
    if (!Array.isArray(item.filters) || !item.filters.length || !item.filters.every(isObject)) {
      throw new TypeError(`param ${name}: filters is a list of Cube filters, such as [{"member": "orders.has_discount", "operator": "equals", "values": ["false"]}]`);
    }
  }
  return params;
}

// What the components can ask of a Cube: its answer to /meta, read once, with the options of the engine.
// Pure: no network. The other functions of this module take it.
//
// options: { timeDimension, timeColumn ('date'), cubes, measures, dimensions, params, namedQueries,
// maxLimit (10,000), rowLimit (50,000) }, as `cube_engine` takes them in Python, in camelCase.
// - measures, dimensions: { name: Cube member }, to choose the names; by default each member by its short name
//   when no other member has it (`country`), else as `cube__member` (`orders__country`).
// - params: the `param-*` the engine reads, { name: { type, filters, label, description } }, where `filters` are
//   Cube filters; "{value}" in their `values` is the value of the param.
export function cubeModel(meta, options = {}) {
  const {
    timeDimension = null, timeColumn = 'date', cubes = null, measures: chosenMeasures = null, dimensions: chosenDimensions = null,
    params = {}, namedQueries = {}, maxLimit = 10000, rowLimit = 50000,
  } = options;
  checkParams(params);
  const cubeNames = cubes ? new Set(cubes) : null;
  const measures = {};
  const dimensions = {};
  const times = [];
  const visible = (item) => item.isVisible !== false && item.public !== false;
  for (const cube of meta?.cubes || []) {
    if ((cubeNames && !cubeNames.has(cube.name)) || !visible(cube)) {
      continue;
    }
    for (const item of cube.measures || []) {
      if (visible(item)) {
        measures[item.name] = item;
      }
    }
    for (const item of cube.dimensions || []) {
      if (!visible(item)) {
        continue;
      }
      if (item.type === 'time') {
        times.push(item.name);
      }
      else {
        dimensions[item.name] = item;
      }
    }
  }
  let time = timeDimension;
  if (time === null && times.length === 1) {
    time = times[0];
  }
  if (time !== null && !times.includes(time)) {
    fail(`timeDimension: ${time} is no time dimension of Cube (${times.join(', ') || 'none'})`);
  }
  const shortName = (full) => full.split('.').pop();
  const counts = {};
  for (const full of [...Object.keys(measures), ...Object.keys(dimensions)]) {
    counts[shortName(full)] = (counts[shortName(full)] || 0) + 1;
  }
  const names = (members, chosen, label) => {
    if (chosen) {
      for (const [name, full] of Object.entries(chosen)) {
        if (!own(members, full)) {
          fail(`${label}: ${full} is not a ${label.slice(0, -1)} of Cube`);
        }
        if (!NAME.test(name)) {
          fail(`${label}: ${name} is not a name the components can use`);
        }
      }
      return { ...chosen };
    }
    const out = {};
    for (const full of Object.keys(members)) {
      let name = shortName(full);
      if (counts[name] !== 1 || name === timeColumn || !NAME.test(name)) {
        name = full.replace(/\./g, '__');
      }
      out[name] = full;
    }
    return out;
  };
  const measureNames = names(measures, chosenMeasures, 'measures');
  const dimensionNames = names(dimensions, chosenDimensions, 'dimensions');
  const clash = Object.keys(measureNames).filter((name) => own(dimensionNames, name));
  if (own(measureNames, timeColumn) || own(dimensionNames, timeColumn)) {
    clash.push(timeColumn);
  }
  if (clash.length) {
    fail(`${clash.sort().join(', ')}: the name of a measure, of a dimension or of the time column twice`);
  }
  const info = (item) => (isObject(item.meta) ? item.meta : {});
  const synonyms = (item) => {
    const words = (Array.isArray(info(item).synonyms) ? info(item).synonyms : []).filter((word) => typeof word === 'string' && NAME.test(word));
    return words.length ? words : null;
  };
  const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const metrics = {};
  for (const [name, full] of Object.entries(measureNames)) {
    const item = measures[full];
    metrics[name] = {
      name,
      member: full,
      label: item.shortTitle || item.title || null,
      description: text(item.description),
      format: typeof info(item).format === 'string' ? info(item).format : null,
      synonyms: synonyms(item),
    };
  }
  const byMember = Object.fromEntries(Object.entries(metrics).map(([name, item]) => [item.member, name]));
  for (const [name, full] of Object.entries(measureNames)) {
    metrics[name].parts = parts(measures[full], measures, byMember);
  }
  const dims = {};
  for (const [name, full] of Object.entries(dimensionNames)) {
    const item = dimensions[full];
    dims[name] = { name, member: full, type: item.type, label: item.shortTitle || item.title || null, description: text(item.description), synonyms: synonyms(item) };
  }
  return { metrics, dimensions: dims, timeDimension: time, timeColumn, params, namedQueries, maxLimit, rowLimit };
}

// How the measure is added up again from daily rows, or null: a total of an additive aggregate
// ({ add: 'sum' }), or a ratio of two of them, named in `meta.ratio` ({ ratio: [a, b] }).
function parts(item, measures, byMember) {
  const additive = (member) => (!member || member.cumulative || member.cumulativeTotal ? null : ADDITIVE[member.aggType] || null);
  const how = additive(item);
  if (how) {
    return { add: how };
  }
  const ratio = isObject(item.meta) ? item.meta.ratio : null;
  if (item.aggType === 'number' && Array.isArray(ratio) && ratio.length === 2 && ratio.every((part) => typeof part === 'string')) {
    const cube = item.name.split('.').slice(0, -1).join('.');
    const members = ratio.map((part) => (part.includes('.') ? part : `${cube}.${part}`));
    if (members.every((member) => additive(measures[member]) && own(byMember, member))) {
      return { ratio: members.map((member) => byMember[member]) };
    }
  }
  return null;
}

const pick = (item, keys) => Object.fromEntries(keys.filter((name) => item[name] !== null && item[name] !== undefined).map((name) => [name, item[name]]));

// What the engine answers to { mode: 'capabilities' }: the measures and dimensions of /meta, the comparison
// methods of comparisons.js when Cube has a time dimension, the params without their filters.
export function cubeCapabilities(model) {
  return {
    contract: CONTRACT,
    modes: Object.keys(model.namedQueries).length ? ['semantic', 'named'] : ['semantic'],
    comparisons: model.timeDimension ? Object.entries(COMPARISON_METHODS).map(([name, label]) => ({ name, label })) : [],
    dictionary: {
      measures: Object.values(model.metrics).map((item) => pick(item, ['name', 'label', 'format', 'description', 'synonyms'])),
      dimensions: Object.values(model.dimensions).map((item) => pick(item, ['name', 'label', 'description', 'synonyms'])),
    },
    params: Object.fromEntries(Object.entries(model.params).map(([name, item]) => [name, pick(item, ['type', 'label', 'description'])])),
  };
}

// { metrics, dimensions, attributes, synonyms }: what validateDashboard takes as `dictionary`.
export function cubeDictionary(model) {
  const synonyms = {};
  for (const [name, item] of [...Object.entries(model.metrics), ...Object.entries(model.dimensions)]) {
    for (const word of item.synonyms || []) {
      synonyms[word] = name;
    }
  }
  return { metrics: Object.keys(model.metrics), dimensions: Object.keys(model.dimensions), attributes: [], synonyms };
}

// ---------------------------------------------------------------------------------------------- checking

function resolveNamed(model, payload) {
  if (typeof payload === 'string') {
    payload = { mode: 'named', name: payload };
  }
  if (isObject(payload) && payload.mode === 'named') {
    const named = typeof payload.name === 'string' && own(model.namedQueries, payload.name) ? model.namedQueries[payload.name] : null;
    if (!named) {
      fail('Unknown named query');
    }
    const context = Object.fromEntries(['filters', 'date_range', 'params', 'options'].filter((name) => payload[name] !== undefined && payload[name] !== null).map((name) => [name, payload[name]]));
    return { mode: 'semantic', ...context, ...named };
  }
  return payload;
}

function sanitizeParams(model, asked) {
  const unknown = Object.keys(asked).filter((name) => !own(model.params, name));
  if (unknown.length) {
    fail(`Unknown params: ${unknown.join(', ').slice(0, 100)}`);
  }
  const clean = {};
  for (const [name, value] of Object.entries(asked)) {
    const kind = model.params[name].type;
    const valid = kind === 'boolean' ? typeof value === 'boolean'
      : kind === 'string' ? typeof value === 'string' && value.length <= 256
        : kind === 'number' ? typeof value === 'number' && Number.isFinite(value)
          : typeof value !== 'boolean' && kind.includes(value);
    if (!valid) {
      fail(`Invalid value for param ${name}`);
    }
    if (value !== false) {
      clean[name] = value;
    }
  }
  return clean;
}

// The query, rebuilt and checked against the model: what toCubeQueries and fromCubeResults read. Throws an
// Error whose message can be shown. `options`: the options of the page; those named in params are params.
export function checkCubeQuery(model, payload, { options = {} } = {}) {
  const raw = resolveNamed(model, payload);
  if (!isObject(raw) || raw.mode !== 'semantic') {
    fail('Only semantic queries are accepted');
  }
  const extra = Object.keys(raw).filter((name) => !QUERY_KEYS.has(name)).sort();
  if (extra.length) {
    fail(`Unexpected fields: ${extra.join(', ').slice(0, 100)}`);
  }
  const allOptions = { ...(isObject(raw.options) ? raw.options : {}), ...(options || {}) };
  const fromOptions = Object.fromEntries(Object.entries(allOptions).filter(([name]) => own(model.params, name)));
  if (raw.params !== undefined && raw.params !== null && !isObject(raw.params)) {
    fail('params must be an object');
  }
  const { options: _, ...rest } = raw;
  const spec = sanitizeSpec({ ...rest, params: { ...fromOptions, ...(raw.params || {}) } }, {
    maxLimit: model.maxLimit, comparisons: COMPARISONS, timeColumn: model.timeColumn, sanitizeParams: (asked) => sanitizeParams(model, asked),
  });
  const known = (names, allowed, label) => {
    const unknown = (names || []).filter((name) => !own(allowed, name));
    if (unknown.length) {
      fail(`Unknown ${label}: ${unknown.join(', ').slice(0, 100)}`);
    }
    return [...(names || [])];
  };
  const metrics = known(spec.metrics, model.metrics, 'metrics');
  const dimensions = known(spec.dimensions, model.dimensions, 'dimensions');
  if (spec.attributes?.length) {
    fail(`Unknown attributes: ${spec.attributes.join(', ').slice(0, 100)} (Cube has no attributes: ask for a dimension)`);
  }
  for (const name of Object.keys(spec.filters || {})) {
    if (!own(model.dimensions, name)) {
      fail(`Unknown dimension in filters: ${name.slice(0, 100)}`);
    }
  }
  if ((spec.date_granularity || spec.date_range || spec.period_comparison_method) && !model.timeDimension) {
    fail('Cube has no time dimension for this engine: give timeDimension');
  }
  return { ...spec, metrics, dimensions, attributes: [], filters: spec.filters || {}, params: spec.params || {} };
}

// The filters and params of a query, as Cube filters. Members come from /meta; values are values.
function cubeFilters(model, filters, asked) {
  const out = [];
  for (const [name, value] of Object.entries(filters)) {
    if (!own(model.dimensions, name)) {  // a dimension of the rights of the viewer
      fail(`Unknown dimension in filters: ${String(name).slice(0, 100)}`);
    }
    const { member } = model.dimensions[name];
    if (isObject(value)) {  // a condition, checked by sanitizeSpec: { between: [a, b] } or { contains: "text" }
      if ('contains' in value) {
        out.push({ member, operator: 'contains', values: [filterText(value.contains)] });
      }
      else {
        value.between.forEach((end, index) => {
          if (end !== null && end !== undefined) {
            out.push({ member, operator: index ? 'lte' : 'gte', values: [filterText(end)] });
          }
        });
      }
      continue;
    }
    out.push({ member, operator: 'equals', values: (Array.isArray(value) ? value : [value]).map(filterText) });
  }
  for (const [name, value] of Object.entries(asked)) {
    const text = filterText(value);
    for (const condition of model.params[name].filters) {
      const copy = structuredClone(condition);
      if (Array.isArray(copy.values)) {
        copy.values = copy.values.map((item) => (item === '{value}' ? text : item));
      }
      out.push(copy);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- the two steps

// One Cube query for the rows of a period, and how to read its answer. `shift`: the rows of the period before,
// moved onto the current one. Cube groups them at the granularity of the query when the periods match
// (`isAligned`), else by day, and they are added up again here; so are the bins of a histogram.
function rowsPart(model, spec, filters, period, { shift = null, isAligned = true, order = null, limit = null } = {}) {
  const { metrics, dimensions, date_granularity: granularity } = spec;
  const bins = spec.bins || {};
  const regrouped = Object.keys(bins).length > 0 || !isAligned;
  const grain = isAligned ? granularity : 'day';
  let asked = [...metrics];
  if (regrouped) {  // what each measure is added up from
    for (const name of metrics) {
      if (!model.metrics[name].parts) {
        const reason = Object.keys(bins).length ? 'a histogram (bins)' : `this comparison by ${granularity}`;
        fail(`Cube cannot answer ${reason} with ${name} here: only sums, counts, minimums, maximums and their ratios (meta.ratio) can be added up again`);
      }
    }
    asked = [...new Set(metrics.flatMap((name) => model.metrics[name].parts.ratio || [name]))];
  }
  const query = { measures: asked.map((name) => model.metrics[name].member), dimensions: dimensions.map((name) => model.dimensions[name].member) };
  if (grain || period) {
    const time = { dimension: model.timeDimension };
    if (grain) {
      time.granularity = grain;
    }
    if (period) {
      time.dateRange = [...period];
    }
    query.timeDimensions = [time];
  }
  if (filters.length) {
    query.filters = filters;
  }
  if (order?.length && !regrouped) {
    query.order = order;
  }
  query.limit = limit && !regrouped ? limit : model.rowLimit;
  return { query, asked, grain, regrouped, shift };
}

// Cube's rows of one query, by the names of the components.
function readRows(model, spec, part, found) {
  const { metrics, dimensions, date_granularity: granularity } = spec;
  const bins = spec.bins || {};
  if (!Array.isArray(found)) {
    fail('Cube cannot answer this query: no data in its answer');
  }
  if (found.length >= model.rowLimit && part.query.limit === model.rowLimit) {
    fail(`More than ${model.rowLimit} rows: ask for fewer (a coarser time, fewer dimensions, a filter)`);
  }
  const timeKey = part.grain ? `${model.timeDimension}.${part.grain}` : null;
  const rows = found.map((row) => {
    const out = {};
    if (timeKey) {
      let day = asDay(row[timeKey]);
      if (day !== null && part.shift) {
        day = truncate(part.shift(day, 1), granularity);
      }
      out[model.timeColumn] = day;
    }
    for (const name of dimensions) {
      const item = model.dimensions[name];
      let value = row[item.member] ?? null;
      if (item.type === 'number') {
        value = number(value);
      }
      if (own(bins, name) && value !== null) {
        if (typeof value !== 'number') {
          fail(`bins: ${name} is not a number`);
        }
        value = binOf(value, bins[name]);
      }
      out[name] = value;
    }
    for (const name of part.asked) {
      out[name] = number(row[model.metrics[name].member]);
    }
    return out;
  });
  const columns = [...(granularity ? [model.timeColumn] : []), ...dimensions];
  if (!part.regrouped) {
    return rows.map((row) => Object.fromEntries([...columns, ...metrics].map((name) => [name, row[name]])));
  }
  const how = Object.fromEntries(Object.entries(model.metrics).map(([name, item]) => [name, item.parts]));
  return regroup(rows, columns, part.asked, metrics, how);
}

// What a query needs from Cube, and how its answers become the answer of the components.
function plan(model, payload, { rowLevelFilters = null, options = {}, period } = {}) {
  const spec = checkCubeQuery(model, payload, { options });
  const filters = cubeFilters(model, restrictFilters(spec.filters, rowLevelFilters), spec.params);
  const { metrics, dimensions, date_granularity: granularity, period_comparison_method: comparison } = spec;
  const columns = [...(granularity ? [model.timeColumn] : []), ...dimensions];
  const comparing = Boolean(comparison && metrics.length);
  if (comparing && !spec.date_range && period === undefined) {
    // A comparison without a period: the whole data, whose first and last days are asked first
    const member = model.timeDimension;
    const bound = (direction) => ({
      measures: metrics.map((name) => model.metrics[name].member),
      timeDimensions: [{ dimension: member, granularity: 'day' }],
      order: [[member, direction]], limit: 1,
      ...(filters.length ? { filters } : {}),
    });
    return { spec, bounds: [bound('asc'), bound('desc')] };
  }

  // The order of the measures engine: by the time, else by the first dimension, then by the other columns
  const sortBy = spec.sort_by || (granularity ? model.timeColumn : dimensions[0] || null);
  const ascending = spec.sort_ascending || spec.sort_by === null || spec.sort_by === undefined;
  const sortOrder = sortBy ? [sortBy, ...columns.filter((column) => column !== sortBy)] : [];
  const member = (column) => (column === model.timeColumn ? model.timeDimension : (model.dimensions[column] || model.metrics[column]).member);
  const order = sortOrder.map((column, index) => [member(column), ascending || index ? 'asc' : 'desc']);

  const current = spec.date_range ? [...spec.date_range] : comparing ? period : null;
  const parts_ = [rowsPart(model, spec, filters, current, { order, limit: spec.limit })];
  if (comparing && current) {
    const days = daysIn(current);
    const shift = shiftOf(comparison, days);
    parts_.push(rowsPart(model, spec, filters, periodBefore(current, shift), { shift, isAligned: alignedPeriods(comparison, granularity, days) }));
  }
  return { spec, parts: parts_, columns, sortOrder, ascending, comparing };
}

// A QuerySpec of the components -> the Cube queries that answer it (the `query` of POST /cubejs-api/v1/load), in
// order. Pure: no network. Throws an Error for a query Cube cannot answer here.
//
// - model: cubeModel(meta, options).
// - context: { rowLevelFilters, options, period }. A comparison without date_range needs the period of the
//   data: without `period`, the queries are those of its first and last days, and fromCubeResults gives
//   `{ period }`, to give back here. `period: null`: no data.
//
// A comparison is a second query on the period before. Cube's own `compareDateRange` gives the rows of both
// periods in one request, but by day only where the periods do not match, and with the limit and the order of
// the first: two plain queries give the same answers as bi_components.cube, query for query (the shared fixture).
export function toCubeQueries(spec, model, context = {}) {
  const planned = plan(model, spec, context);
  return planned.bounds || planned.parts.map((part) => part.query);
}

// The answers of Cube to toCubeQueries (their `data`, or the whole answers of /load, in the same order) -> the
// answer of the components: { rows, meta }, comparison columns aligned on the rows, bins, totals. Or { period }
// after the queries of the first and last days (see toCubeQueries). Pure: no network.
export function fromCubeResults(spec, results, model, context = {}) {
  const planned = plan(model, spec, context);
  const data = results.map((result) => (Array.isArray(result) ? result : result?.data));
  if (planned.bounds) {
    const member = `${model.timeDimension}.day`;
    const days = data.flatMap((rows) => (Array.isArray(rows) ? rows : []).map((row) => asDay(row[member]))).filter(Boolean).sort();
    return { period: days.length ? [days[0], days[days.length - 1]] : null };
  }
  const { spec: checked, parts: queried, columns, sortOrder, ascending, comparing } = planned;
  const { metrics, dimensions } = checked;
  let rows = sortRows(readRows(model, checked, queried[0], data[0]), sortOrder, ascending);
  if (checked.limit) {
    rows = rows.slice(0, checked.limit);
  }
  const labelOf = (name) => (model.metrics[name] || model.dimensions[name]).label;
  const meta = {
    formats: Object.fromEntries(metrics.filter((name) => model.metrics[name].format).map((name) => [name, model.metrics[name].format])),
    labels: Object.fromEntries([...metrics, ...dimensions].filter(labelOf).map((name) => [name, labelOf(name)])),
  };
  if (comparing) {
    const before = queried[1] ? readRows(model, checked, queried[1], data[1]) : [];
    meta.comparisons = joinComparison(rows, before, columns, metrics);
  }
  if (checked.date_granularity) {
    meta.time_col = model.timeColumn;
  }
  if (checked.bins) {
    meta.bins = { ...checked.bins };
  }
  return { rows, meta };
}

// ---------------------------------------------------------------------------------------------- the engine

// The network around toCubeQueries and fromCubeResults: /meta read once, each query POSTed to /load, the token.
//
// - url: the REST API of Cube (`https://cube.example.com/cubejs-api/v1`), or the server.
// - token: a token Cube accepts, or a function `({ refresh }) => token` (sync or async): `tokenFetcher(url)`.
// - headers: more headers for Cube, an object or a function returning one.
// - the options of cubeModel.
// - transport: `(path, query, headers) => answer`, to call Cube another way (a recording, in tests).
//
// engine.query(payload, { rowLevelFilters, options }) resolves to { rows, meta } (or { capabilities }), and
// throws an Error whose message can be shown.
export function createCubeEngine(settings = {}) {
  const { url = 'http://localhost:4000', token = null, headers = null, timeoutMs = 30000, continueWaitMs = CONTINUE_WAIT_MS, fetch: fetchFn } = settings;
  const transport = settings.transport || httpTransport(url, { fetch: fetchFn, timeoutMs });
  checkParams(settings.params || {});
  let model = null;
  let reading = null;

  async function authorization(refresh) {
    const value = typeof token === 'function' ? await token({ refresh }) : token;
    const extra = typeof headers === 'function' ? await headers() : headers;
    const out = { ...(extra || {}) };
    if (value && !Object.keys(out).some((name) => name.toLowerCase() === 'authorization')) {
      out.Authorization = value;
    }
    return out;
  }

  // One call to Cube. "Continue wait" (a query still running) is asked again until the timeout; a token Cube
  // refuses (401, 403) is asked again once from `token`, when it is a function.
  async function call(path, query = null) {
    const deadline = Date.now() + timeoutMs;
    let refreshed = false;
    let refresh = false;
    for (;;) {
      const answer = await transport(path, query, await authorization(refresh));
      refresh = false;
      const error = isObject(answer) ? answer.error : 'not JSON';
      if (error === undefined || error === null) {
        return answer;
      }
      if (error === 'Continue wait' && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, continueWaitMs));
        continue;
      }
      if ([401, 403].includes(answer?.status) && typeof token === 'function' && !refreshed) {
        refreshed = refresh = true;
        continue;
      }
      const message = typeof error === 'string' ? error : JSON.stringify(error);
      throw new Error(`Cube cannot answer this query: ${message.slice(0, 300)}`);
    }
  }

  async function readModel() {
    if (!model) {
      reading ||= call('meta').then((meta) => cubeModel(meta, settings)).finally(() => {
        reading = null;
      });
      model = await reading;
    }
    return model;
  }

  async function query(payload, { rowLevelFilters = null, options = {} } = {}) {
    if (isObject(payload) && payload.mode === 'capabilities') {
      return { capabilities: cubeCapabilities(await readModel()) };
    }
    const current = await readModel();
    const context = { rowLevelFilters, options: options || {} };
    for (;;) {
      const results = await Promise.all(toCubeQueries(payload, current, context).map((one) => call('load', one)));
      const answer = fromCubeResults(payload, results, current, context);
      if (!('period' in answer)) {
        return answer;
      }
      context.period = answer.period;  // a comparison without a period: now its queries
    }
  }

  return {
    query,
    capabilities: async () => cubeCapabilities(await readModel()),
    dictionary: async () => cubeDictionary(await readModel()),
    model: readModel,
    // Reads /meta again at the next query: after a change of the data model
    refresh() {
      model = null;
    },
  };
}


// ---------------------------------------------------------------------------------------------- the connector

const evaluate = (value) => (typeof value === 'function' ? value() : value) || {};

// `window.dashboard` answered by Cube. settings: { url, token, tokenUrl, headers, params, timeDimension }, read
// again when the connector is refreshed (headers: an object or a function, read for each request).
// options: { fetch, win, batchWindowMs, transport }
export function createCubeConnector(settings, options = {}) {
  const win = options.win || globalThis.window;
  let engine = null;
  let fetchToken = null;
  const build = () => {
    const tokenUrl = settings.tokenUrl;
    fetchToken = tokenUrl ? tokenFetcher(tokenUrl, { fetch: options.fetch, base: win?.document?.baseURI }) : null;
    const url = settings.url;
    if (!url && !options.transport) {
      throw new Error('No address for Cube: <source-cube url="https://.../cubejs-api/v1">');
    }
    engine = createCubeEngine({
      url: url ? new URL(url, win?.document?.baseURI).href : undefined,
      token: fetchToken || settings.token || null,
      headers: () => evaluate(settings.headers),
      params: settings.params || {},
      timeDimension: settings.timeDimension || null,
      fetch: options.fetch,
      transport: options.transport,
    });
    return engine;
  };
  const dashboard = createBatchConnector(async (queries) => {
    let current;
    try {
      current = engine || build();
    }
    catch (error) {
      return { answers: Object.fromEntries(Object.keys(queries).map((id) => [id, { error: error.message }])) };
    }
    // The options of the page (<option-filter>): those named in `params` are params of the queries
    const pageOptions = dashboard.filters.getOptions();
    const entries = await Promise.all(Object.entries(queries).map(async ([id, spec]) => {
      try {
        return [id, await current.query(spec, { options: pageOptions })];
      }
      catch (error) {
        return [id, { error: error?.message || String(error) }];
      }
    }));
    return { answers: Object.fromEntries(entries) };
  }, { ...options, win, refusedBy: 'cube' });
  const askAgain = dashboard.refresh;
  // Another url, token or token-url: a new engine (and /meta read again), then every component asks again
  dashboard.refresh = () => {
    engine = null;
    askAgain();
  };
  dashboard.cube = () => engine || build();
  return dashboard;
}


// <source-cube url="https://cube.example.com/cubejs-api/v1" token-url="/cube-token">
//
// - url: the REST API of Cube (`.../cubejs-api/v1`), or the server.
// - token-url: an address of your backend that gives a token for the viewer (GET, `{ "token": "..." }`). Asked
//   at the first query, then again a minute before the token expires, or when Cube refuses it.
// - token: a token written in the page. Only for public data: whoever reads the page can use it.
// - time-dimension: the Cube time dimension of time series and periods, when Cube has several.
// - headers (property only): an object, or a function, e.g. () => ({ authorization: token }), for an app that
//   already holds a token.
// - params (property only): the `param-*` of the page, as Cube filters: { name: { type, filters } }.
//
// Changing any of them makes every component ask again. `element.dashboard` is the dashboard it installed.
if (typeof HTMLElement !== 'undefined' && !customElements.get('source-cube')) {

  class SourceCube extends HTMLElement {

    static get observedAttributes() {
      return ['url', 'token', 'token-url', 'time-dimension'];
    }

    connectedCallback() {
      // Properties given before the element was defined hide the accessors of the class: given again
      for (const name of ['headers', 'params']) {
        if (Object.prototype.hasOwnProperty.call(this, name)) {
          const value = this[name];
          delete this[name];
          this[`_${name}`] = value;
        }
      }
      if (!this.dashboard || window.dashboard !== this.dashboard) {
        this.dashboard = createCubeConnector(this);
        installDashboard(this.dashboard);
      }
    }

    attributeChangedCallback(name, before, after) {
      if (before !== after) {
        this.refresh();
      }
    }

    refresh() {
      if (this.dashboard && window.dashboard === this.dashboard) {
        this.dashboard.refresh();
      }
    }

    get url() {
      return this.getAttribute('url');
    }

    set url(value) {
      this.setAttribute('url', value);
    }

    get token() {
      return this.getAttribute('token');
    }

    set token(value) {
      this.setAttribute('token', value);
    }

    get tokenUrl() {
      return this.getAttribute('token-url');
    }

    set tokenUrl(value) {
      this.setAttribute('token-url', value);
    }

    get timeDimension() {
      return this.getAttribute('time-dimension');
    }

    set timeDimension(value) {
      this.setAttribute('time-dimension', value);
    }

    get headers() {
      return this._headers;
    }

    set headers(value) {
      this._headers = value;
      this.refresh();
    }

    get params() {
      return this._params;
    }

    set params(value) {
      this._params = value;
      this.refresh();
    }

  }

  customElements.define('source-cube', SourceCube);
}
