// A file of measures as an engine: the named measures of the components, answered with SQL on DuckDB.
//
// The port of `bi_components.measures` (python/src/bi_components/measures.py): the same checks of a file, the
// same checks of a query, the same SQL, the same answer. It serves <source-table measures-file="..."> in a page
// (DuckDB-WASM), and any JavaScript engine that runs DuckDB SQL (`queryMeasures(model, spec, run)`).
//
//   import { loadMeasures, queryMeasures } from 'bi-components/src/connectors/measures_engine.js';
//   const model = loadMeasures(json);                          // throws MeasuresError with every problem
//   const { contract, columns, rows } = await queryMeasures(model, spec, (sql) => runOnDuckDB(sql), { rowLevelFilters });
//
// The file is trusted: its SQL goes into the queries as written. What comes from a page never does: names are
// looked up in the file, and values are written as SQL literals, quoted.
import { sanitizeSpec, restrictFilters } from './host-bridge.js';
import { measuresDictionary, measuresCapabilities } from '../measures.js';
import { isNumberFormat } from '../format.js';
import { CONTRACT, checkContract, checkQueryContract } from '../capabilities.js';
import { DATE as DATE_COLUMN, columnsFor, isVariation } from '../answer.js';

const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;
const TABLE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*){0,2}$/;
const REFERENCE = /\{([^{}]*)\}/g;
const PARAM_TYPES = ['boolean', 'string', 'number'];
const KEYS = {
  file: ['contract', 'table', 'sql', 'time_column', 'dimensions', 'measures', 'params'],
  dimension: ['name', 'sql', 'label', 'description', 'synonyms', 'attribute_of'],
  measure: ['name', 'sql', 'filter', 'label', 'format', 'variation', 'description', 'synonyms'],
  param: ['type', 'where', 'label', 'description'],
};
// How a day of the comparison period is moved onto the current period
const COMPARISONS = { yoy: (day) => `${day} + interval 1 year`, mom: (day) => `${day} + interval 1 month`, prev_period: (day, days) => `${day} + ${days}` };
const QUERY_KEYS = new Set([
  'contract', 'mode', 'measures', 'dimensions', 'attributes', 'date_granularity', 'date_range', 'filters',
  'period_comparison_method', 'sort_by', 'sort_ascending', 'limit', 'params', 'options', 'bins',
]);
const DAY = '_bic_day';  // the day of a row, as a date: a column of the engine's own
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class MeasuresError extends Error {
  constructor(errors, source = 'The file of measures') {
    super(`${source} is refused:\n${errors.map((error) => `- ${error}`).join('\n')}`);
    this.name = 'MeasuresError';
    this.errors = errors;
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const quote = (name) => `"${name}"`;
const json = (value) => (value === undefined ? 'null' : JSON.stringify(value));

// `sum(revenue)`: one function call, whose parenthesis closes at the end.
function oneCall(sql) {
  const match = sql.match(/^\s*\w+\s*\(([\s\S]*)\)\s*$/);
  if (!match) {
    return false;
  }
  let depth = 1;
  let quoted = false;
  for (const char of match[1]) {
    if (char === "'") {
      quoted = !quoted;
    }
    else if (!quoted && (char === '(' || char === ')')) {
      depth += char === '(' ? 1 : -1;
      if (depth === 0) {
        return false;
      }
    }
  }
  return depth === 1;
}

const references = (sql) => Array.from(sql.matchAll(REFERENCE)).map((match) => match[1]);

// Reads and checks a file of measures (its JSON), as `Measures.load` does in Python. Throws MeasuresError with
// every problem found. `defaults` fills what a <source-table> knows: { table, time_column }.
export function loadMeasures(data, { source = 'The file of measures', defaults = {} } = {}) {
  const errors = [];
  if (!isObject(data)) {
    throw new MeasuresError(['the file is an object with contract, table or sql, dimensions, measures and params'], source);
  }
  if (defaults.table && !('table' in data) && !('sql' in data)) {
    data = { ...data, table: defaults.table };
  }
  if (defaults.time_column && !('time_column' in data)) {
    data = { ...data, time_column: defaults.time_column };
  }
  const unknownKeys = (item, kind, where) => {
    const extra = Object.keys(item).filter((key) => !KEYS[kind].includes(key));
    if (extra.length) {
      errors.push(`${where}: unknown key${extra.length > 1 ? 's' : ''} ${extra.join(', ')}. The keys are: ${KEYS[kind].join(', ')}`);
    }
  };
  const text = (item, key, where) => {
    if (key in item && typeof item[key] !== 'string') {
      errors.push(`${where}: ${key} is a text`);
    }
  };
  const synonyms = (item, where) => {
    const value = item.synonyms;
    if (value !== undefined && value !== null && !(Array.isArray(value) && value.every((word) => typeof word === 'string' && NAME.test(word)))) {
      errors.push(`${where}: synonyms is a list of names (letters, digits and _)`);
    }
  };

  // A file of an earlier version says `version`: it gets its own message, not an unknown key
  unknownKeys(Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'version')), 'file', 'file');
  if ('version' in data) {
    errors.push(`file: version is now contract: write "contract": ${CONTRACT}`);
  }
  else {
    try {
      checkContract(data.contract, 'file');
    }
    catch (error) {
      errors.push(error.message);
    }
  }
  if (('table' in data) === ('sql' in data)) {
    errors.push('file: give table (a name) or sql (a select), one of the two');
  }
  else if ('table' in data && !(typeof data.table === 'string' && TABLE.test(data.table))) {
    errors.push('file: table is the name of a table (schema.table is fine). Write a select in sql instead');
  }
  else if ('sql' in data && !(typeof data.sql === 'string' && data.sql.trim())) {
    errors.push('file: sql is a select');
  }
  const timeColumn = data.time_column ?? null;
  if (timeColumn !== null && !(typeof timeColumn === 'string' && NAME.test(timeColumn))) {
    errors.push('file: time_column is the name of a column');
  }

  const names = {};  // name -> what defines it
  const nameOf = (item, kind, index) => {
    const where = `${kind} ${index + 1}`;
    if (!isObject(item)) {
      errors.push(`${where}: an object with a name`);
      return null;
    }
    const { name } = item;
    if (typeof name !== 'string' || !NAME.test(name)) {
      errors.push(`${where}: name ${json(name)} is not a name (letters, digits and _, not starting with a digit)`);
      return null;
    }
    if (Object.hasOwn(names, name)) {
      errors.push(`${kind} ${name}: the name is already used by ${names[name]}`);
      return null;
    }
    names[name] = `a ${kind}`;
    return name;
  };
  if (timeColumn) {
    names[timeColumn] = 'the time column';
  }

  const dimensions = {};
  let dimensionList = data.dimensions ?? [];
  if (!Array.isArray(dimensionList)) {
    errors.push('file: dimensions is a list');
    dimensionList = [];
  }
  dimensionList.forEach((item, index) => {
    const name = nameOf(item, 'dimension', index);
    if (name === null) {
      return;
    }
    const where = `dimension ${name}`;
    unknownKeys(item, 'dimension', where);
    ['sql', 'label', 'description', 'attribute_of'].forEach((key) => text(item, key, where));
    synonyms(item, where);
    dimensions[name] = { ...item, sql: typeof item.sql === 'string' ? item.sql : quote(name) };
  });
  for (const [name, item] of Object.entries(dimensions)) {
    const parent = item.attribute_of;
    if (typeof parent === 'string' && (!Object.hasOwn(dimensions, parent) || dimensions[parent].attribute_of)) {
      errors.push(`dimension ${name}: attribute_of names no dimension (${parent})`);
    }
  }

  const measures = {};
  let measureList = data.measures ?? [];
  if (!Array.isArray(measureList) || !measureList.length) {
    errors.push('file: measures is a list of one measure or more');
    measureList = [];
  }
  measureList.forEach((item, index) => {
    const name = nameOf(item, 'measure', index);
    if (name === null) {
      return;
    }
    const where = `measure ${name}`;
    unknownKeys(item, 'measure', where);
    ['label', 'description', 'filter'].forEach((key) => text(item, key, where));
    synonyms(item, where);
    if (typeof item.sql !== 'string' || !item.sql.trim()) {
      errors.push(`${where}: sql is required: an aggregate, such as sum(revenue), or references to other measures, such as {revenue} / {orders}`);
      return;
    }
    const format = item.format;
    if (format !== undefined && format !== null && !(typeof format === 'string' && (isNumberFormat(format) || format.includes('0') || format.includes('#')))) {
      errors.push(`${where}: format ${json(format)} is not eur, pct, int, dec, a currency (usd, currency:USD) or a spreadsheet pattern such as #,##0.00`);
    }
    // How its variation reads: a ratio (+6.7 %, by default), or absolute, in the unit of the measure (+2.0 pts)
    if (item.variation !== undefined && item.variation !== null && !isVariation(item.variation)) {
      errors.push(`${where}: variation is ratio or absolute`);
    }
    measures[name] = item;
  });
  for (const [name, item] of Object.entries(measures)) {
    const where = `measure ${name}`;
    const used = references(item.sql);
    for (const reference of used) {
      if (!Object.hasOwn(measures, reference)) {
        errors.push(`${where}: {${reference}} is no measure of the file`);
      }
    }
    if (used.length && typeof item.filter === 'string') {
      errors.push(`${where}: a derived measure has no filter. Put the filter on the measures it uses`);
    }
    if (!used.length && typeof item.filter === 'string' && !oneCall(item.sql)) {
      errors.push(`${where}: with a filter, sql is one aggregate, such as sum(revenue)`);
    }
  }
  errors.push(...cycles(measures));

  const params = {};
  let paramObject = data.params ?? {};
  if (!isObject(paramObject)) {
    errors.push('file: params is an object: { name: { type, where } }');
    paramObject = {};
  }
  for (const [name, item] of Object.entries(paramObject)) {
    const where = `param ${name}`;
    if (!NAME.test(name)) {
      errors.push(`${where}: not a name (letters, digits and _, not starting with a digit)`);
      continue;
    }
    if (Object.hasOwn(names, name)) {
      errors.push(`${where}: the name is already used by ${names[name]}`);
      continue;
    }
    names[name] = 'a param';
    if (!isObject(item)) {
      errors.push(`${where}: an object with a type and a where`);
      continue;
    }
    unknownKeys(item, 'param', where);
    ['where', 'label', 'description'].forEach((key) => text(item, key, where));
    const kind = item.type;
    const isList = Array.isArray(kind) && kind.length && kind.every((value) => typeof value === 'string' || typeof value === 'number');
    if (!(PARAM_TYPES.includes(kind) || isList)) {
      errors.push(`${where}: type is boolean, string, number, or a list of values`);
    }
    else if (kind === 'boolean' && String(item.where ?? '').includes('{value}')) {
      errors.push(`${where}: a boolean param has no {value}: its where applies when it is true`);
    }
    params[name] = item;
  }

  const synonymOf = {};
  for (const [name, item] of [...Object.entries(measures), ...Object.entries(dimensions)]) {
    for (const word of (Array.isArray(item.synonyms) ? item.synonyms : []).filter((value) => typeof value === 'string')) {
      if (Object.hasOwn(names, word)) {
        errors.push(`${name}: the synonym ${word} is a name of the file`);
      }
      else if (Object.hasOwn(synonymOf, word) && synonymOf[word] !== name) {
        errors.push(`${name}: the synonym ${word} is also one of ${synonymOf[word]}`);
      }
      else {
        synonymOf[word] = name;
      }
    }
  }

  if (errors.length) {
    throw new MeasuresError(errors, source);
  }
  return {
    data,
    dimensions,
    measures,
    params,
    time_column: timeColumn,
    source: 'table' in data ? data.table : `(${data.sql.trim().replace(/;+\s*$/, '')}) as source`,
    dictionary: measuresDictionary(data),
  };
}

function cycles(measures) {
  const errors = [];
  const state = {};  // name -> 'visiting' | 'done'
  const visit = (name, path) => {
    if (state[name] === 'done' || !Object.hasOwn(measures, name)) {
      return;
    }
    if (state[name] === 'visiting') {
      errors.push(`measure ${name}: a cycle, ${[...path.slice(path.indexOf(name)), name].join(' -> ')}`);
      return;
    }
    state[name] = 'visiting';
    for (const reference of references(measures[name].sql)) {
      visit(reference, [...path, name]);
    }
    state[name] = 'done';
  };
  Object.keys(measures).forEach((name) => visit(name, []));
  return errors;
}

// The SQL of a measure, with the measures it uses written in place and its filter applied:
// `{revenue} / nullif({orders}, 0)` -> `(sum(revenue)) / nullif((count(*)), 0)`.
export function expandMeasure(model, name) {
  const item = model.measures[name];
  const sql = item.sql.trim();
  if (references(sql).length) {
    return sql.replace(REFERENCE, (_, reference) => `(${expandMeasure(model, reference)})`);
  }
  return typeof item.filter === 'string' ? `${sql} filter (where ${item.filter})` : sql;
}

// The `param-*` of a query, checked against `params` of the file. Unknown or wrong ones are refused.
function sanitizeParams(model, params) {
  const unknown = Object.keys(params).filter((name) => !Object.hasOwn(model.params, name));
  if (unknown.length) {
    throw new Error(`Unknown params: ${unknown.join(', ').slice(0, 100)}`);
  }
  const clean = {};
  for (const [name, value] of Object.entries(params)) {
    const kind = model.params[name].type;
    const valid = kind === 'boolean' ? typeof value === 'boolean'
      : kind === 'string' ? typeof value === 'string' && value.length <= 256
        : kind === 'number' ? typeof value === 'number' && Number.isFinite(value)
          : typeof value !== 'boolean' && kind.includes(value);
    if (!valid) {
      throw new Error(`Invalid value for param ${name}`);
    }
    if (value !== false) {
      clean[name] = value;
    }
  }
  return clean;
}

// A value of the page, written as a SQL literal: never as SQL.
function literal(value) {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Invalid number');
    }
    return String(value);
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  return `'${String(value).replace(/'/g, "''")}'`;
}

// Filter values as text, as JavaScript writes them: compared with the dimension cast to text.
const filterValues = (value) => (Array.isArray(value) ? value : [value]).map((item) => String(item));
const dateLiteral = (day) => {
  if (!DATE.test(day)) {
    throw new Error('Invalid date');
  }
  return `date '${day}'`;
};
const daysBetween = (start, end) => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000);

// The query, rebuilt and checked against the file. Throws an Error whose message can be shown.
// `options`: the options of the page (<option-filter>): those named in params of the file are params.
export function checkMeasuresQuery(model, payload, { options = {}, maxLimit = 10000, namedQueries = {} } = {}) {
  let raw = payload;
  if (typeof raw === 'string') {
    raw = { contract: CONTRACT, mode: 'named', name: raw };
  }
  if (isObject(raw)) {
    checkQueryContract(raw);  // first: a query of another contract may mean anything else
  }
  if (isObject(raw) && raw.mode === 'named') {
    const named = typeof raw.name === 'string' && Object.hasOwn(namedQueries, raw.name) ? namedQueries[raw.name] : null;
    if (!named) {
      throw new Error('Unknown named query');
    }
    const context = Object.fromEntries(['filters', 'date_range', 'params', 'options'].filter((key) => raw[key] !== undefined && raw[key] !== null).map((key) => [key, raw[key]]));
    raw = { contract: raw.contract, mode: 'semantic', ...context, ...named };
  }
  if (!isObject(raw) || raw.mode !== 'semantic') {
    throw new Error('Only semantic queries are accepted');
  }
  const extra = Object.keys(raw).filter((key) => !QUERY_KEYS.has(key)).sort();
  if (extra.length) {
    throw new Error(`Unexpected fields: ${extra.join(', ').slice(0, 100)}`);
  }
  const allOptions = { ...(isObject(raw.options) ? raw.options : {}), ...(options || {}) };
  const fromOptions = Object.fromEntries(Object.entries(allOptions).filter(([name]) => Object.hasOwn(model.params, name)));
  if (raw.params !== undefined && raw.params !== null && !isObject(raw.params)) {
    throw new Error('params must be an object');
  }
  const { options: _, ...rest } = raw;
  const spec = sanitizeSpec({ ...rest, params: { ...fromOptions, ...(raw.params || {}) } }, {
    maxLimit,
    comparisons: model.time_column ? Object.keys(COMPARISONS) : [''],
    sanitizeParams: (params) => sanitizeParams(model, params),
  });

  const known = (names, allowed, label) => {
    const unknown = (names || []).filter((name) => !allowed.includes(name));
    if (unknown.length) {
      throw new Error(`Unknown ${label}: ${unknown.join(', ').slice(0, 100)}`);
    }
    return [...(names || [])];
  };
  const { dictionary } = model;
  const measures = known(spec.measures, dictionary.measures, 'measures');
  const dimensions = known(spec.dimensions, dictionary.dimensions, 'dimensions');
  const attributes = known(spec.attributes, dictionary.attributes, 'attributes');
  for (const attribute of attributes) {
    const parent = model.dimensions[attribute].attribute_of;
    if (!dimensions.includes(parent)) {
      throw new Error(`${attribute} describes ${parent}: group by ${parent} to show it`);
    }
  }
  for (const name of Object.keys(spec.filters || {})) {
    if (!Object.hasOwn(model.dimensions, name)) {
      throw new Error(`Unknown dimension in filters: ${name.slice(0, 100)}`);
    }
  }
  if (!model.time_column && (spec.date_granularity || spec.date_range)) {
    throw new Error('These measures have no time column: no period, no time series');
  }
  return { ...spec, measures, dimensions, attributes, filters: spec.filters || {}, params: spec.params || {} };
}

// The SQL that gives the first and last days of the data: the period of a comparison without a period.
export function boundsSQL(model) {
  const column = quote(model.time_column);
  return `select strftime(min(cast(${column} as date)), '%Y-%m-%d') as start, strftime(max(cast(${column} as date)), '%Y-%m-%d') as "end" from ${model.source}`;
}

// The SQL of a checked query, and the columns of its answer. `bounds`: [first, last] day of the data, needed by a
// comparison without a period (see boundsSQL). `rowLevelFilters`: { dimension: allowed values }. In a page (DuckDB-WASM)
// they are a convenience, not security: the viewer can change what runs in their browser, and the data is there. Rights
// that must hold are applied on a server (`bi_components.measures`, or this function behind your endpoint).
export function compileMeasuresQuery(model, spec, { rowLevelFilters = null, bounds = null } = {}) {
  const filters = restrictFilters(spec.filters, rowLevelFilters);
  const { measures, dimensions, attributes } = spec;
  const granularity = spec.date_granularity;
  const comparison = spec.period_comparison_method;
  const timeColumn = model.time_column;

  const conditions = [];
  for (const [name, value] of Object.entries(filters)) {
    if (!Object.hasOwn(model.dimensions, name)) {  // a dimension of the rights of the viewer
      throw new Error(`Unknown dimension in filters: ${String(name).slice(0, 100)}`);
    }
    const column = `(${model.dimensions[name].sql})`;
    if (isObject(value)) {  // a condition, checked by sanitizeSpec: { between: [a, b] } or { contains: "text" }
      if ('contains' in value) {
        conditions.push(`contains(lower(cast(${column} as varchar)), lower(${literal(value.contains)}))`);
      }
      else {
        value.between.forEach((end, index) => {
          if (end !== null && end !== undefined) {
            conditions.push(`${column} ${index ? '<=' : '>='} ${literal(end)}`);
          }
        });
      }
      continue;
    }
    conditions.push(`list_contains([${filterValues(value).map(literal).join(', ')}]::varchar[], cast(${column} as varchar))`);
  }
  for (const [name, value] of Object.entries(spec.params || {})) {
    let where = model.params[name].where;
    if (where) {
      where = where.split('{value}').join(literal(value));
      conditions.push(`(${where})`);
    }
  }

  let start = null;
  let end = null;
  if (spec.date_range) {
    [start, end] = spec.date_range;
  }
  else if (comparison) {  // the comparison of the whole data: its first and last days
    if (!bounds) {
      return { needsBounds: true };
    }
    [start, end] = bounds;
  }

  // The periods of a time series are in the column "date", whatever the time column of the file
  const columns = [...(granularity ? [DATE_COLUMN] : []), ...dimensions, ...attributes];
  // A histogram (`bins`, checked by sanitizeSpec): the dimension named is cut into bins of this width
  const bins = spec.bins || {};
  const dimensionSQL = (name) => (Object.hasOwn(bins, name) ? `floor((${model.dimensions[name].sql}) / ${literal(bins[name])}) * ${literal(bins[name])}` : model.dimensions[name].sql);
  const source = timeColumn ? `(select *, cast(${quote(timeColumn)} as date) as ${DAY} from ${model.source}) as source` : model.source;

  const aggregate = (day) => {
    const selected = [
      ...(granularity ? [`strftime(date_trunc('${granularity}', ${day}), '%Y-%m-%d') as ${quote(DATE_COLUMN)}`] : []),
      ...[...dimensions, ...attributes].map((name) => `${dimensionSQL(name)} as ${quote(name)}`),
      ...measures.map((name) => `${expandMeasure(model, name)} as ${quote(name)}`),
    ];
    const where = [...conditions, ...(start !== null ? [`cast(${day} as date) between ${dateLiteral(start)} and ${dateLiteral(end)}`] : [])];
    return `select ${selected.join(', ')} from ${source}`
      + (where.length ? ` where ${where.join(' and ')}` : '')
      + (columns.length ? ` group by ${columns.map((_, index) => index + 1).join(', ')}` : '');
  };

  let sql;
  if (comparison && measures.length) {
    const periodDays = start !== null ? daysBetween(start, end) + 1 : 0;
    const join = columns.map((column) => `cur.${quote(column)} is not distinct from previous.${quote(column)}`).join(' and ') || 'true';
    // The variation in the format of the measure: a ratio, null when the period compared with is 0; absolute, the
    // difference in the unit of the measure (0.02 from 30 % to 32 %)
    const change = (name) => {
      const [current, before] = [`cur.${quote(name)}`, `previous.${quote(name)}`];
      return model.measures[name].variation === 'absolute' ? `${current} - ${before}` : `(${current} - ${before}) / nullif(abs(${before}), 0)`;
    };
    const compared = measures.map((name) => `previous.${quote(name)} as "${name}_prev", ${change(name)} as "${name}_variation"`).join(', ');
    sql = `select cur.*, ${compared} from (${aggregate(DAY)}) cur left join (${aggregate(COMPARISONS[comparison](DAY, periodDays))}) previous on ${join}`;
  }
  else {
    sql = `select * from (${aggregate(DAY)}) cur`;
  }

  const sortBy = spec.sort_by || (granularity ? DATE_COLUMN : (dimensions[0] ?? null));
  if (sortBy) {
    const ascending = spec.sort_ascending || !spec.sort_by;
    // Then by the other columns of the group: the same query gives the rows in the same order
    const ties = columns.filter((column) => column !== sortBy).map((column) => `, cur.${quote(column)} asc nulls last`).join('');
    sql += ` order by cur.${quote(sortBy)} ${ascending ? 'asc' : 'desc'} nulls last${ties}`;
  }
  if (spec.limit) {
    sql += ` limit ${literal(spec.limit)}`;
  }

  // The columns of the rows, in the order of the SQL: label, format and variation from the file; the period
  // compared with and the variation by their role; `bin_width` on the dimension cut into bins
  const labels = {};
  const formats = {};
  const variations = {};
  for (const name of [...measures, ...dimensions, ...attributes]) {
    const item = model.measures[name] || model.dimensions[name];
    if (item.label) {
      labels[name] = item.label;
    }
  }
  for (const name of measures) {
    const { format, variation } = model.measures[name];
    if (format) {
      formats[name] = format;
    }
    if (variation) {
      variations[name] = variation;
    }
  }
  const asked = { measures, dimensions, attributes, date_granularity: granularity, bins: spec.bins, period_comparison_method: comparison };
  return { sql, columns: columnsFor(asked, { labels, formats, variations, variationColumns: true }) };
}

// Checks, applies the rights of the viewer, runs. `run(sql)` returns the rows (a promise or not).
// `{ mode: 'capabilities' }` is answered with what the engine accepts (measuresCapabilities), and runs nothing.
export async function queryMeasures(model, payload, run, { rowLevelFilters = null, options = {}, maxLimit, namedQueries } = {}) {
  if (isObject(payload) && payload.mode === 'capabilities') {
    checkQueryContract(payload);
    return { contract: CONTRACT, capabilities: measuresCapabilities(model.data, { named: Object.keys(namedQueries || {}).length > 0 }) };
  }
  const spec = checkMeasuresQuery(model, payload, { options, maxLimit, namedQueries });
  let compiled = compileMeasuresQuery(model, spec, { rowLevelFilters });
  if (compiled.needsBounds) {
    const [row] = await run(boundsSQL(model));
    compiled = compileMeasuresQuery(model, spec, { rowLevelFilters, bounds: [row?.start ?? null, row?.end ?? null] });
  }
  // The SQL stays out of meta: the caller says whether the viewer may see it
  return { contract: CONTRACT, columns: compiled.columns, rows: await run(compiled.sql), meta: {}, sql: compiled.sql };
}

// The model of several, whose names a query asks for: the one that has them all. Throws when they come from two.
export function modelFor(models, payload) {
  const asked = [];
  if (isObject(payload)) {
    for (const key of ['measures', 'dimensions', 'attributes']) {
      if (Array.isArray(payload[key])) {
        asked.push(...payload[key].filter((name) => typeof name === 'string'));
      }
    }
  }
  const has = (model, name) => Object.hasOwn(model.measures, name) || Object.hasOwn(model.dimensions, name);
  const owner = models.find((model) => asked.every((name) => has(model, name)));
  if (owner) {
    return owner;
  }
  const homes = asked.map((name) => [name, models.findIndex((model) => has(model, name))]).filter(([, index]) => index >= 0);
  const distinct = Array.from(new Set(homes.map(([, index]) => index))).sort((a, b) => a - b);
  if (distinct.length > 1) {
    const first = homes.find(([, index]) => index === distinct[0])[0];
    const second = homes.find(([, index]) => index === distinct[1])[0];
    throw new Error(`${first} and ${second} come from two models`);
  }
  return models[0];  // refused with the unknown names
}
