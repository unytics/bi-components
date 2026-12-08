// Turns the HTML attributes of a BI component into a `QuerySpec`:
// - `mode: "table"` when the `table` attribute is present (SQL / open source mode)
// - `mode: "semantic"` otherwise (measures dictionary, resolved by the Host)
//
// Pure functions, no DOM: this file runs in the browser and in Node (tests).


// Splits on top-level commas only: "sum(a), round(avg(b), 2)" -> ["sum(a)", "round(avg(b), 2)"].
// Same result as `raw.split(/,(?![^()]*\))/)` on simple cases, and also correct with nested parentheses.
export function splitList(raw) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let current = '';
  for (const char of raw || '') {
    if (quote) {
      quote = char === quote ? null : quote;
    }
    else if (char === "'" || char === '"') {
      quote = char;
    }
    else if (char === '(') {
      depth += 1;
    }
    else if (char === ')') {
      depth -= 1;
    }
    if (char === ',' && depth === 0 && !quote) {
      parts.push(current);
      current = '';
    }
    else {
      current += char;
    }
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

export const parseMeasures = splitList;


// "sum(ca) as ca" -> { expression: "sum(ca)", alias: "ca" }  (only a top-level, trailing alias)
export function splitAlias(text) {
  const match = String(text ?? '').match(/^(.*\S)\s+as\s+(?:"([^"]+)"|([A-Za-z_]\w*))$/is);
  const count = (char) => (match ? match[1].split(char).length : 0);
  if (match && count('(') === count(')')) {  // balanced: the alias is not inside a call such as cast(x as date)
    return { expression: match[1], alias: match[2] || match[3] };
  }
  return { expression: String(text ?? ''), alias: null };
}

// Name shown to people for a measure or a dimension: its alias when it has one.
export const displayName = (text) => splitAlias(text).alias || text;


// "sum(cost) desc" -> { sort_by: "sum(cost)", sort_ascending: false }
export function parseSort(raw) {
  const value = (raw || '').trim();
  if (!value) {
    return { sort_by: null, sort_ascending: null };
  }
  const match = value.match(/^(.*?)\s+(asc|desc)$/i);
  if (match) {
    return { sort_by: match[1].trim(), sort_ascending: match[2].toLowerCase() === 'asc' };
  }
  return { sort_by: value, sort_ascending: null };
}


const AGGREGATE = /\b(sum|avg|mean|min|max|count|median|mode|any_value|first|last|arg_max|arg_min|max_by|min_by|string_agg|group_concat|listagg|list|array_agg|product|bool_and|bool_or|bit_and|bit_or|bit_xor|histogram|entropy|kurtosis|skewness|mad|corr|stddev\w*|var_\w+|variance|covar_\w+|regr_\w+|quantile\w*|percentile_\w+|approx_\w+)\s*\(/i;

export const isAggregate = (expression) => AGGREGATE.test(expression || '');


// compare="year | month | previous": the period one year before, one month before, or just before. The query
// keeps the names its engines know (`period_comparison_method`).
export const COMPARISONS = { year: 'yoy', month: 'mom', previous: 'prev_period' };

// The comparison of a component: `value` is its `compare` attribute (undefined when absent), `option` the
// `period_comparison_method` option of the page, which `compare` alone (or "auto") follows. An option may hold
// a word of `compare` or a name of the engine.
export function comparisonMethod(value, option) {
  if (value === undefined || value === null) {
    return null;
  }
  const word = value.trim();
  if (word === '' || word === 'auto') {
    return option === null || option === undefined ? null : COMPARISONS[option] ?? option;
  }
  if (!Object.hasOwn(COMPARISONS, word)) {
    throw new Error(`compare="${value}": write compare="year", "month" or "previous" (or compare alone, to follow the page).`);
  }
  return COMPARISONS[word];
}


// A filter is a value, a list of values, or a condition: an object with exactly one key, the operator.
//   { between: [10, 100] }   from 10 to 100, both included. One end may be null: [10, null] is "at least 10".
//                            Two numbers, or two "YYYY-MM-DD" days.
//   { contains: "dup" }      the text contains this, ignoring case. 1 to 256 characters.
// isCondition says whether a value is one of these, within these limits. Anything else is refused by the Host
// (sanitizeFilters), the compiler (compileSQL) and the address (url_state.js).
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_CONDITION_TEXT = 256;

export function isCondition(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const keys = Object.keys(value);
  if (keys.length !== 1) {
    return false;
  }
  if (keys[0] === 'contains') {
    return typeof value.contains === 'string' && value.contains.length >= 1 && value.contains.length <= MAX_CONDITION_TEXT;
  }
  if (keys[0] === 'between') {
    const ends = value.between;
    if (!Array.isArray(ends) || ends.length !== 2) {
      return false;
    }
    const kind = (end) => (end === null ? null : typeof end === 'number' && Number.isFinite(end) ? 'number' : typeof end === 'string' && DAY.test(end) ? 'day' : 'other');
    const kinds = ends.map(kind).filter((one) => one !== null);
    return kinds.length > 0 && !kinds.includes('other') && new Set(kinds).size === 1;
  }
  return false;
}

// Does a value pass a condition? Numbers are compared as numbers, days as days, a text without its case.
// Used by restrictFilters: the values a viewer may see, kept when they pass.
export function satisfies(value, condition) {
  if ('contains' in condition) {
    return ['string', 'number', 'boolean'].includes(typeof value) && String(value).toLowerCase().includes(condition.contains.toLowerCase());
  }
  const [from, to] = condition.between;
  const day = typeof (from ?? to) === 'string';
  const comparable = day ? typeof value === 'string' && DAY.test(value) : typeof value === 'number' && Number.isFinite(value);
  return comparable && (from === null || value >= from) && (to === null || value <= to);
}

// A condition that asks for nothing: an empty text, a range with no end. The dashboard drops it.
export function isEmptyCondition(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  return (Object.keys(value).length === 1 && value.contains === '')
    || (Object.keys(value).length === 1 && Array.isArray(value.between) && value.between.length === 2 && value.between.every((end) => end === null || end === undefined || end === ''));
}


// The values a filter selects, as a list: [] for no filter, and for a condition ({ between }, { contains }),
// which selects no value of a list. What a chart or a list highlights.
export function selectedValues(filter) {
  if (filter === null || filter === undefined || (typeof filter === 'object' && !Array.isArray(filter))) {
    return [];
  }
  return [].concat(filter);
}


// measure-option="metric": the measure is the value of the option `metric` of the page, set by an
// <option-filter>. The same for by and breakdown-by. While the option has no value, the attribute itself is used.
export const OPTION_ATTRIBUTES = { measure: 'measure-option', by: 'by-option', 'breakdown-by': 'breakdown-by-option' };

// The value an `*-option` attribute gives: `attribute` is measure, by or breakdown-by. Undefined when the
// component has no such attribute, or when its option has no value.
export function optionValue(attrs, attribute, options) {
  const option = (attrs[OPTION_ATTRIBUTES[attribute]] ?? '').trim();
  const value = option ? options?.[option] : undefined;
  return value === undefined || value === null || value === '' ? undefined : String(value);
}

// The attributes, with the values of their `*-option` in place
export function resolveOptions(attrs, options) {
  const resolved = { ...attrs };
  for (const attribute of Object.keys(OPTION_ATTRIBUTES)) {
    const value = optionValue(attrs, attribute, options);
    if (value !== undefined) {
      resolved[attribute] = value;
    }
  }
  return resolved;
}

// The option a component waits for: it has measure-option (or by-option, breakdown-by-option), the option has
// no value, and the attribute itself is not there either. Null when it waits for nothing.
export function waitingOption(attrs, options) {
  for (const [attribute, holder] of Object.entries(OPTION_ATTRIBUTES)) {
    const option = (attrs[holder] ?? '').trim();
    const written = attrs[attribute] ?? (attribute === 'measure' ? attrs.value : attribute === 'breakdown-by' ? attrs.breakdown_by : undefined);
    if (option && optionValue(attrs, attribute, options) === undefined && (written === undefined || written === null || !String(written).trim())) {
      return option;
    }
  }
  return null;
}


// Builds the QuerySpec of a component.
// - attrs: { [attribute name]: value } (as written in the HTML)
// - state: { filters, dateRange, options } (from window.dashboard.filters)
// - multi: several measures allowed (measure="a, b": tables, and bar, line and area charts)
// - defaultSort: { sort_by, sort_ascending } used when no sort attribute is given
// - excludeOwnFilter: the filter on the component's own dimension is not applied to it,
//   so a clicked chart keeps showing every value (with the selection highlighted).
// - excludeBreakdownFilter: nor the one on its breakdown-by (charts: every series stays, the selection highlighted)
// - defaultBreakdownLimit: how many values of `breakdown-by` to keep when `breakdown-limit` is not given
//   (6 series on a chart, 12 columns in a table: a year of months)
export function buildQuerySpec(written, state = {}, { multi = false, defaultSort = {}, excludeOwnFilter = true, excludeBreakdownFilter = false, defaultBreakdownLimit = 6 } = {}) {
  // measure-option, by-option, breakdown-by-option: the value of the option replaces the attribute
  const attrs = resolveOptions(written, state.options);
  const get = (...names) => {
    for (const name of names) {
      if (attrs[name] !== undefined && attrs[name] !== null) {
        return attrs[name];
      }
    }
    return undefined;
  };
  const flag = (...names) => {
    const value = get(...names);
    return value !== undefined && value !== 'false';
  };
  // `time` alone (or `time="auto"`) follows the global option; `time="month"` forces a value.
  const choice = (attribute, option, fallback = null) => {
    const value = get(attribute);
    if (value === undefined) {
      return null;
    }
    return value === '' || value === 'auto' ? (state.options?.[option] ?? fallback) : value;
  };

  // Extension point: `param-*` attributes travel as-is in `spec.params`, for whatever the connector
  // (or the engine behind the Host) understands beyond the standard fields.
  //   <score-card measure="revenue" param-scope="like_for_like" param-with-tax>  ->  params: { scope: "like_for_like", with_tax: true }
  const params = {};
  for (const [name, value] of Object.entries(attrs)) {
    if (name.startsWith('param-') && name.length > 6 && value !== null && value !== undefined) {
      params[name.slice(6).replace(/-/g, '_')] = value === '' || value === 'true' ? true : value === 'false' ? false : value;
    }
  }
  const withParams = (spec) => (Object.keys(params).length ? { ...spec, params } : spec);

  const rawMeasures = get('measure') ?? '';
  const metrics = multi ? parseMeasures(rawMeasures) : [rawMeasures.trim()].filter(Boolean);
  const dimensions = splitList(get('by'));
  // repeat-by="region" (small multiples) asks the same rows as breakdown-by: one panel per value, 12 at most
  const repeat = (get('repeat-by') || '').trim() || null;
  const breakdown = (get('breakdown-by') || '').trim() || repeat;
  const attributes = splitList(get('attributes'));
  const table = (get('table') || '').trim() || null;

  const filters = { ...(state.filters || {}) };
  if (excludeOwnFilter && dimensions.length) {
    delete filters[dimensions[0]];
  }
  // (the filter on repeat-by still applies: a panel per selected value)
  if (excludeBreakdownFilter && breakdown && breakdown !== repeat) {
    delete filters[breakdown];
  }

  let { sort_by, sort_ascending } = parseSort(get('sort-by'));
  if (sort_by === null) {
    sort_by = defaultSort.sort_by ?? null;
    sort_ascending = defaultSort.sort_ascending ?? null;
  }
  if (sort_by !== null) {
    // sort-by="Total desc" where measure="sum(revenue) as Total": sort on the column that carries the alias
    const aliased = [...metrics, ...dimensions, ...attributes].find((column) => splitAlias(column).alias?.toLowerCase() === sort_by.toLowerCase());
    sort_by = aliased || sort_by;
  }
  if (sort_ascending === null) {
    // Sorting on a dimension goes A -> Z, sorting on a metric shows the biggest values first.
    sort_ascending = sort_by !== null && !metrics.includes(sort_by) && !(table && isAggregate(sort_by));
  }

  const limit = parseInt(get('limit'), 10) || null;
  const date_range = state.dateRange || null;
  // time="month": a time series. With table, the engine truncates the date column of the table.
  const date_granularity = choice('time', 'date_granularity', 'month');

  if (table) {
    const spec = {
      mode: 'table',
      table,
      metrics,
      dimensions,
      breakdown,
      attributes,
      filters,
      date_range,
      sort_by,
      sort_ascending,
      limit,
    };
    // Optional extensions of the table mode (all compiled by the SQL connector).
    if (get('where')) {
      spec.where = get('where');
    }
    if (get('date-column')) {
      spec.date_column = get('date-column');
    }
    if (date_granularity) {
      spec.date_granularity = date_granularity;
    }
    if (breakdown) {
      spec.breakdown_limit = parseInt(get('breakdown-limit'), 10) || (breakdown === repeat ? 12 : defaultBreakdownLimit);
    }
    if (flag('normalized')) {
      spec.normalized = true;
    }
    return withParams(spec);
  }

  const semanticDimensions = [...dimensions, ...(breakdown ? [breakdown] : [])];
  return withParams({
    mode: 'semantic',
    metrics,
    dimensions: semanticDimensions.length ? semanticDimensions : null,
    attributes: attributes.length ? attributes : null,
    date_granularity,
    date_range,
    filters: Object.keys(filters).length ? filters : null,
    period_comparison_method: comparisonMethod(get('compare'), state.options?.period_comparison_method),
    sort_by,
    sort_ascending,
    limit,
  });
}
