// Compiles a QuerySpec (`mode: "table"`) into a DuckDB SQL query.
//
// This is the only place where SQL strings are built: BI components never see SQL.
// Pure functions, no DOM: this file runs in the browser and in Node (tests).

import { isAggregate, isCondition, splitAlias } from '../query_spec.js';
import { DATE as DATE_COLUMN, checkDateName, columnsFor } from '../answer.js';

// The columns of the answer to a query, from the query alone: what compileSQL selects, in its order. A server of its
// own answers { contract, columns: columnsFor(spec), rows, meta } next to the rows of compileSQL (src/answer.js).
export { columnsFor };

// The SQL of a measure / dimension written with an alias: "sum(ca) as ca" -> "sum(ca)".
// Result columns are always named after the full string of the spec, so the alias never reaches the SQL.
const sql = (text) => splitAlias(text).expression;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const literal = (value) => (
  typeof value === 'number' && Number.isFinite(value) ? String(value) :
  typeof value === 'boolean' ? String(value) :
  `'${String(value).replace(/'/g, "''")}'`
);

const alias = (name) => `"${String(name).replace(/"/g, '""')}"`;


// A filter that is a condition (see isCondition in query_spec.js), its values written by literal():
//   { between: [10, 100] } -> amount between 10 and 100; [10, null] -> amount >= 10; [null, 100] -> amount <= 100
//   { contains: "dup" }    -> contains(lower(cast(name as varchar)), lower('dup'))
function conditionSql(column, dimension, value) {
  if (!isCondition(value)) {
    throw new Error(`Invalid filter on ${String(dimension).slice(0, 50)}: write a value, a list, { "between": [from, to] } or { "contains": "text" }`);
  }
  if ('contains' in value) {
    return `contains(lower(cast(${column} as varchar)), lower(${literal(value.contains)}))`;
  }
  const [from, to] = value.between;
  if (from !== null && to !== null) {
    return `${column} between ${literal(from)} and ${literal(to)}`;
  }
  return from !== null ? `${column} >= ${literal(from)}` : `${column} <= ${literal(to)}`;
}

function whereClause(spec, { dateColumns = {} } = {}) {
  const conditions = [];
  if (spec.where) {
    conditions.push(`(${spec.where})`);
  }
  for (const [dimension, value] of Object.entries(spec.filters || {})) {
    // A filter key may be an expression (date_trunc('month', date)): it is isolated in parentheses
    // so that it can never change the meaning of the other conditions.
    const column = /^\w+$/.test(dimension) ? dimension : `(${sql(dimension)})`;
    if (Array.isArray(value)) {
      if (value.length) {
        conditions.push(`${column} in (${value.map(literal).join(', ')})`);
      }
    }
    else if (value !== null && typeof value === 'object') {
      conditions.push(conditionSql(column, dimension, value));
    }
    else if (value !== null && value !== undefined) {
      conditions.push(`${column} = ${literal(value)}`);
    }
  }
  const dateColumn = spec.date_column || dateColumns[spec.table];
  if (spec.date_range && dateColumn) {
    const [start, end] = spec.date_range;
    if (!DATE.test(start) || !DATE.test(end)) {
      throw new Error('date_range must be ["YYYY-MM-DD", "YYYY-MM-DD"]');
    }
    conditions.push(`cast(${dateColumn} as date) between date '${start}' and date '${end}'`);
  }
  return conditions.length ? `where ${conditions.join(' and ')}` : '';
}


// time="month" with table (`date_granularity` of a table-mode query): the date column of the table, truncated.
// The column is always named "date", whatever the date column: the components read the periods there. The grain is
// one of a fixed list: it is written in the SQL.
const GRANULARITIES = ['day', 'week', 'month', 'quarter', 'year'];

function timeColumn(spec, { dateColumns = {} } = {}) {
  if (spec.date_granularity === null || spec.date_granularity === undefined) {
    return null;
  }
  if (!GRANULARITIES.includes(spec.date_granularity)) {
    throw new Error(`date_granularity must be one of ${GRANULARITIES.join(', ')}`);
  }
  const column = spec.date_column || dateColumns[spec.table];
  if (!column) {
    throw new Error(`A time series needs the date column of ${spec.table}: date-column on the component or on its <source-table>`);
  }
  return { expression: `date_trunc('${spec.date_granularity}', ${column})`, name: DATE_COLUMN };
}


// bins: { amount: 50 } (a histogram): the dimension named is grouped by bins of this width, `floor(amount / 50) * 50`,
// its value in a row being the start of its bin. One dimension of the query, and a number above 0: anything else is
// refused. (A tiny width makes millions of groups: the `limit` of the query, capped by the Host, bounds the answer.)
export function checkBins(bins, dimensions) {
  if (bins === null || bins === undefined) {
    return null;
  }
  const entries = typeof bins === 'object' && !Array.isArray(bins) ? Object.entries(bins) : [];
  const [dimension, width] = entries[0] || [];
  if (entries.length !== 1 || !(dimensions || []).includes(dimension) || typeof width !== 'number' || !Number.isFinite(width) || !(width > 0)) {
    throw new Error('bins must be { dimension: width }: one dimension of the query, and a number above 0');
  }
  return { [dimension]: width };
}


// sort_by "date" of a time series: its periods, whatever the columns of the table
function orderClause(spec, fallback, time = null) {
  const expression = time && spec.sort_by === DATE_COLUMN ? time.expression : sql(spec.sort_by || fallback || '');
  return expression ? `${expression} ${spec.sort_ascending ? 'asc' : 'desc'} nulls last` : '';
}


// Options:
// - dateColumns: { [table]: column } used to apply `spec.date_range` and `spec.date_granularity`
// - tables: { [table]: [columns] } when given, the spec is validated in strict mode
//   (see `validateTableSpec`) before any SQL is produced.
export function compileSQL(spec, options = {}) {
  if (!spec || spec.mode !== 'table' || !spec.table) {
    throw new Error('compileSQL only accepts a QuerySpec with mode "table"');
  }
  if (options.tables) {
    validateTableSpec(spec, options.tables);
  }
  checkDateName(spec);
  const limit = spec.limit === null || spec.limit === undefined ? null : parseInt(spec.limit, 10);
  if (limit !== null && !(limit > 0)) {
    throw new Error('limit must be a positive integer');
  }
  const where = whereClause(spec, options);
  const measures = spec.measures || [];
  const by = spec.dimensions || [];
  const time = timeColumn(spec, options);
  const bins = checkBins(spec.bins, by);

  if (spec.breakdown) {
    if (bins) {
      throw new Error('bins and breakdown cannot be used together');
    }
    return compileBreakdown(spec, where, limit, time);
  }

  const columns = [...by, ...(spec.attributes || [])];
  // A dimension cut into bins: the start of the bin of each row
  const binned = (column) => (bins && Object.hasOwn(bins, column) ? `floor((${sql(column)}) / ${literal(bins[column])}) * ${literal(bins[column])}` : sql(column));
  const aggregated = measures.some(isAggregate);
  const selectMeasure = (measure) => (
    spec.normalized && isAggregate(measure) ? `(${sql(measure)}) / nullif(sum(${sql(measure)}) over (), 0)` : sql(measure)
  );
  const keys = [
    ...(time ? [`${time.expression} as ${alias(time.name)}`] : []),
    ...columns.map((column) => `${binned(column)} as ${alias(column)}`),
  ];
  const selected = [...keys, ...measures.map((measure) => `${selectMeasure(measure)} as ${alias(measure)}`)];

  let groupBy = '';
  if (aggregated) {
    groupBy = keys.length ? `group by ${keys.map((_, i) => i + 1).join(', ')}` : '';
  }
  else if (selected.length && (isAggregate(spec.sort_by) || !measures.length)) {
    // No aggregated measure: distinct rows (optionally sorted by an aggregate)
    groupBy = `group by ${selected.map((_, i) => i + 1).join(', ')}`;
  }

  // A time series goes from the first period to the last, unless it is sorted otherwise. Bins come in their order.
  const order = bins ? `${binned(Object.keys(bins)[0])} asc nulls last` : time && !spec.sort_by ? `${time.expression} asc nulls last` : orderClause(spec, null, time);
  return [
    `select ${selected.length ? selected.join(', ') : '*'}`,
    `from ${spec.table}`,
    where,
    groupBy,
    order ? `order by ${order}` : '',
    limit ? `limit ${limit}` : '',
  ].filter(Boolean).join('\n');
}


// One row per (dimensions, breakdown) tuple, restricted to the top breakdown values (chosen on the first
// measure) and to the first `limit` tuples of dimensions. Every dimension, attribute and measure is kept: a
// chart sends one dimension and one measure, a pivot table may send more. The components pivot the result.
// With a time series, the periods take the place of the dimensions.
function compileBreakdown(spec, where, limit, time) {
  if (!(time || spec.dimensions?.[0]) || !spec.measures?.[0]) {
    throw new Error('A breakdown needs one dimension (by) and one measure');
  }
  const keys = time ? [time] : [...spec.dimensions, ...(spec.attributes || [])].map((name) => ({ expression: sql(name), name }));
  const by = keys[0].expression;
  const ordered = time && !spec.sort_by ? { ...spec, sort_ascending: true } : spec;
  const first = sql(spec.measures[0]);
  const breakdown = sql(spec.breakdown);
  const breakdownLimit = parseInt(spec.breakdown_limit, 10) || 6;
  const partition = keys.map((key) => key.expression).join(', ');
  const measure = (text) => (spec.normalized ? `(${sql(text)}) / nullif(sum(${sql(text)}) over (partition by ${partition}), 0)` : sql(text));
  // The first key, measure, ... keep their names of one dimension and one measure: k, d, m; then k2, d2, m2...
  const nth = (letter, i) => (i ? `${letter}${i + 1}` : letter);
  const numbers = (count) => Array.from({ length: count }, (_, i) => i + 1).join(', ');
  return [
    'with',
    `__by__ as (select ${keys.map((key, i) => `${key.expression} as ${nth('k', i)}`).join(', ')}, row_number() over (order by ${orderClause(ordered, by, time)}) as rn from ${spec.table} ${where} group by ${numbers(keys.length)}),`,
    `__breakdown__ as (select ${breakdown} as k from ${spec.table} ${where} group by 1 order by ${first} desc nulls last limit ${breakdownLimit}),`,
    `__groups__ as (select ${keys.map((key, i) => `${key.expression} as ${nth('d', i)}`).join(', ')}, ${breakdown} as b, ${spec.measures.map((text, i) => `${measure(text)} as ${nth('m', i)}`).join(', ')} from ${spec.table} ${where} group by ${numbers(keys.length + 1)})`,
    `select ${keys.map((key, i) => `g.${nth('d', i)} as ${alias(key.name)}`).join(', ')}, g.b as ${alias(spec.breakdown)}, ${spec.measures.map((text, i) => `g.${nth('m', i)} as ${alias(text)}`).join(', ')}`,
    `from __groups__ g join __by__ on ${keys.map((_, i) => `g.${nth('d', i)} is not distinct from __by__.${nth('k', i)}`).join(' and ')}`,
    `where g.b in (select k from __breakdown__)${limit ? ` and __by__.rn <= ${limit}` : ''}`,
    'order by __by__.rn, g.b',
  ].join('\n');
}


// Global filters are shared by every component of a page, whatever its table.
// Keeps the filters this table can answer: those whose columns all exist in the table.
export function applicableFilters(filters, columns) {
  const known = new Set(columns.map((column) => column.toLowerCase()));
  const applicable = {};
  for (const [dimension, value] of Object.entries(filters || {})) {
    // Words of the expression, without string literals and function names. SQL keywords and type
    // names (cast(created_at as date), extract(year from date)) are not columns.
    const words = (dimension.replace(/'(?:[^']|'')*'/g, ' 0 ').match(/[A-Za-z_]\w*(?!\w*\s*\()/g) || []).map((word) => word.toLowerCase());
    const columnsUsed = words.filter((word) => known.has(word));
    if (columnsUsed.length && words.every((word) => known.has(word) || SAFE_WORDS.has(word) || word === 'from')) {
      applicable[dimension] = value;
    }
  }
  return applicable;
}


// ---------------------------------------------------------------------------
// Strict mode: used by a Host running SQL on behalf of an untrusted iframe.
// Every identifier of every expression must be a known column or a safe keyword,
// which rules out sub-queries, table functions (read_csv, ...), attach, pragma, etc.
// ---------------------------------------------------------------------------

const SAFE_WORDS = new Set(`
  sum avg min max count median mode any_value first last distinct
  round floor ceil ceiling abs sign sqrt power pow ln log greatest least coalesce nullif ifnull
  cast try_cast as case when then else end and or not is null in between like ilike true false
  date_trunc date_part datepart extract strftime year month day week quarter hour minute dayofweek
  lower upper trim ltrim rtrim length concat substr substring replace left right
  date timestamp varchar text integer int bigint double float decimal numeric boolean interval
`.trim().split(/\s+/));

// What an expression never holds outside its string literals. Quotes, `;`, comments and `\` (statements, and
// text the checks below would not read as the engine does). `$`: in DuckDB $$...$$ is a string too, so
// $$'$$ || (select ...) || $$'$$ would hide a sub-query between what looks like two quotes. U+200B and U+2060:
// invisible characters DuckDB reads as a space and `\s` does not, so read_csv\u200b('x') would not look like a call.
const FORBIDDEN_CHARACTERS = /['"`;$\\\u200b\u2060]|--|\/\*/;
// "(from sales)" is a whole sub-query in DuckDB (select * from sales): `from` never comes first after a parenthesis.
const opensGroup = (before) => /\(\s*$/.test(before);

export function validateExpression(expression, columns = []) {
  if (typeof expression !== 'string' || !expression.trim() || expression.length > 500) {
    throw new Error('Invalid expression');
  }
  // A trailing alias ("sum(ca) as ca") only ever becomes a quoted column name: the SQL part is what is checked.
  // A string becomes 0, a value: substring('abc' from 2) still has a value between the parenthesis and `from`.
  const withoutStrings = sql(expression).replace(/'(?:[^']|'')*'/g, ' 0 ');
  if (FORBIDDEN_CHARACTERS.test(withoutStrings)) {
    throw new Error(`Forbidden characters in expression: ${expression}`);
  }
  let depth = 0;
  for (const char of withoutStrings) {
    depth += char === '(' ? 1 : char === ')' ? -1 : 0;
    if (depth < 0) {
      break;
    }
  }
  if (depth !== 0) {
    throw new Error(`Forbidden unbalanced parentheses in expression: ${expression}`);
  }
  const known = new Set(columns.map((column) => column.toLowerCase()));
  // A word: letters of any alphabet (every character that is neither ASCII nor a space), since DuckDB takes them in
  // a name. With ASCII letters only, a column whose whole name is in another alphabet was never looked at.
  for (const match of withoutStrings.matchAll(/(?:[A-Za-z_]|[^\x00-\x7f\s])(?:\w|[^\x00-\x7f\s])*/g)) {
    const word = match[0].toLowerCase();
    // `from` is only accepted inside a call: extract(year from date), substring(x from 2)
    const before = withoutStrings.slice(0, match.index);
    const inCall = before.split('(').length > before.split(')').length;
    const fromInCall = word === 'from' && inCall && !opensGroup(before);
    if (word === 'from' ? !fromInCall : !known.has(word) && !SAFE_WORDS.has(word)) {
      throw new Error(`Unknown column or forbidden keyword "${match[0]}" in expression: ${expression}`);
    }
  }
  return expression;
}

// Obvious checks, without a list of columns: what a Host does before `resolveQuery` gets a table-mode query.
// Each expression stays one expression over the columns of the table: no statement, no sub-query, no
// comment, no call to a function outside SAFE_WORDS. Any other word is taken as the name of a column, which
// the engine behind `resolveQuery` knows, or refuses.
const FORBIDDEN_WORDS = new Set(`
  select from where union intersect except join with values returning
  table pivot unpivot show describe summarize
  insert update delete merge drop create alter truncate rename replace
  attach detach copy export import pragma install load call set reset use
  execute exec prepare deallocate grant revoke vacuum checkpoint begin commit rollback
  current_user session_user user current_role current_catalog current_schema system_user
`.trim().split(/\s+/));
// The second line: in DuckDB each starts a sub-query with no `select`, as (pivot other_table using max(secret)).
// All six are reserved words there: none can be the name of a column in an expression.
// `replace` is also a string function: allowed when it is called, as replace(name, 'a', 'b')
const SAFE_CALLS = new Set(['replace']);

export function checkExpression(expression) {
  if (typeof expression !== 'string' || !expression.trim() || expression.length > 500) {
    throw new Error('Invalid expression');
  }
  const withoutStrings = sql(expression).replace(/'(?:[^']|'')*'/g, ' 0 ');
  if (FORBIDDEN_CHARACTERS.test(withoutStrings)) {
    throw new Error(`Forbidden characters in expression: ${expression}`);
  }
  let depth = 0;
  for (const char of withoutStrings) {
    depth += char === '(' ? 1 : char === ')' ? -1 : 0;
    if (depth < 0) {
      break;
    }
  }
  if (depth !== 0) {
    throw new Error(`Forbidden unbalanced parentheses in expression: ${expression}`);
  }
  for (const match of withoutStrings.matchAll(/[A-Za-z_]\w*/g)) {
    const word = match[0].toLowerCase();
    const before = withoutStrings.slice(0, match.index);
    const inCall = before.split('(').length > before.split(')').length;
    const called = /^\s*\(/.test(withoutStrings.slice(match.index + match[0].length));
    if (word === 'from' && inCall && !opensGroup(before)) {
      continue;  // extract(year from date), substring(x from 2); a sub-query is refused by its `select`, or by `from` coming first
    }
    if (FORBIDDEN_WORDS.has(word) && !(called && SAFE_CALLS.has(word))) {
      throw new Error(`Forbidden keyword "${match[0]}" in expression: ${expression}`);
    }
    if (called && !SAFE_WORDS.has(word)) {
      throw new Error(`Forbidden function "${match[0]}" in expression: ${expression}`);
    }
  }
  return expression;
}

const TABLE_NAME = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*){0,2}$/;

function tableExpressions(spec) {
  return [
    ...(spec.measures || []),
    ...(spec.dimensions || []),
    ...(spec.attributes || []),
    ...Object.keys(spec.filters || {}),
    ...[spec.breakdown, spec.sort_by, spec.date_column].filter(Boolean),
  ];
}

// The obvious checks of a whole table-mode spec: a plain table name (`sales`, `schema.sales`), one expression
// each. Which table and which columns exist, and who may read them, is for the engine to say.
export function checkTableSpec(spec) {
  checkDateName(spec);
  if (typeof spec.table !== 'string' || !TABLE_NAME.test(spec.table)) {
    throw new Error(`Invalid table: ${String(spec.table).slice(0, 50)}`);
  }
  if (spec.where) {
    throw new Error('Raw "where" clauses are not allowed');
  }
  tableExpressions(spec).forEach(checkExpression);
  return spec;
}

// Strict: the table and every word of every expression must be known (`tables: { name: [columns] }`). For a
// Host whose engine runs these expressions as SQL without checking them itself: call it in `resolveQuery`.
export function validateTableSpec(spec, tables) {
  const columns = tables[spec.table];
  if (!columns) {
    throw new Error(`Unknown table: ${spec.table}`);
  }
  if (spec.where) {
    throw new Error('Raw "where" clauses are not allowed in strict mode');
  }
  for (const expression of tableExpressions(spec)) {
    validateExpression(expression, columns);
  }
  return spec;
}
