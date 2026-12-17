// What every engine that is not the measures engine needs, written once: the components ask more than a
// semantic layer answers in one query, so a query of the components becomes simple queries, and their rows one
// answer. Pure functions, no network: the Cube connector (cube.js) and the Python engines of Cube and MetricFlow
// (python/src/bi_components/engine_layer.py, the same rules) use them. Guide: docs/guides/write-a-connector.md.
//
//   const plan = planQueries(spec, engine);                 // the simple queries
//   const answer = composeAnswer(plan, rowsOfEachQuery);    // { contract, columns, rows, meta }, or { period }: plan again
//   await answerQuery(spec, engine, run);                   // both, with `run(simpleQuery)` resolving to rows
//
// What the layer does, so that the engine does not have to:
// - a comparison (period_comparison_method): a second query on the period compared with (comparisons.js), its
//   rows moved onto the current period and joined on the columns: `<measure>_prev`, `<measure>_variation` (a ratio),
//   described in `columns` by their role;
// - a comparison whose periods are not periods of the current one (weeks a year before): the period compared
//   with asked by day, and its days grouped again here. Only for measures that can be added up again (`parts`);
// - a comparison by day where several days of the period compared with move onto the same day (31 March and
//   30 March onto 30 April a month after, 29 February onto 28 February a year after): their rows added up again
//   (`parts`), as the measures engine does; a measure that cannot be added up asked for those days together;
// - a comparison without a period: the first and last days are asked first;
// - a histogram (bins): the values of the dimension asked, cut into bins and added up again here;
// - the order of the measures engine, the limit, the columns of the answer (labels, formats, the periods in `date`,
//   the columns of a comparison by their role, `bin_width`);
// - the values of a dimension, for an engine that cannot ask without a measure (`valuesMeasure`).
//
// Why not Cube's own `compareDateRange`: it gives the rows of two periods in one request, but by day where the
// periods do not match, and with the order and the limit of the first period applied to both. Two plain queries
// give the answer of the measures engine.
//
// A simple query, what an engine translates (a subset of the QuerySpec, with the sort written out):
//   { role, measures, dimensions, date_granularity, date_range, filters, params, order, limit }
// - role: 'rows', 'compared' (the period compared with), 'first_day' or 'last_day' (a comparison without a
//   period). The engine may write the last two its own way: each gives one row, its day in the time column.
// - date_granularity: null, or one grain; date_range: null or two days, both included.
// - filters, params: as the engine checked them (the rights of the viewer applied).
// - order: [[column, 'asc' | 'desc']], columns by the names of the components (the time column by its name);
//   [] for any order. limit: a number, or null for none.
// The engine answers each with rows by the names of the components: the time column (the first day of its
// period, "YYYY-MM-DD" or text that starts with it), the dimensions, the measures, numbers as numbers. The answer of
// the layer has the periods in the column `date`, whatever the time column of the engine.
//
// The engine, as the layer reads it:
//   { name: 'Cube', timeColumn: 'date', measures: { name: { parts, label, format } }, dimensions: { name: { label } },
//     rowLimit: 50000, ratioHint: ' (meta.ratio)', native: { comparisons: [], bins: false }, valuesMeasure: null }
// - parts: how a measure is added up again: { add: 'sum' | 'min' | 'max' }, or { ratio: [numerator, denominator] },
//   two measures added up first; null when it cannot be (a distinct count).
// - A simple query of role 'compared' with no date_granularity and a date_range of a few days may come after the
//   first one: a measure that cannot be added up, on days of the period compared with that move onto one day.
// - rowLimit: the most rows of one query the layer groups again; reached, the query is refused, never cut.
// - native: what the engine does itself. A comparison method it computes (a retail calendar) is sent in the
//   simple query (`period_comparison_method`) and its rows give `<measure>_prev`, and `<measure>_variation` when it
//   computes it (kept as it is: a like-for-like variation may differ from the one of `_prev`; computed as a ratio
//   when the rows have none); `bins: true` sends `bins`.
import { addDays, alignedPeriods, daysIn, periodBefore, shiftOf, truncate } from './comparisons.js';
import { CONTRACT } from '../capabilities.js';
import { DATE, columnsFor } from '../answer.js';

// The most queries a comparison by day asks for the days compared with several days (a measure that cannot be
// added up): mom by day finds about five a year, yoy one each leap year.
export const MAX_MERGED_DAYS = 31;

const fail = (message) => {
  throw new Error(message);
};

// A day as "YYYY-MM-DD": text that starts with one (`2026-03-01T00:00:00.000`), or a Date.
export function asDay(value) {
  if (typeof value === 'string' && value.length >= 10) {
    return value.slice(0, 10);
  }
  return value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString().slice(0, 10) : null;
}

// A value of a histogram: the start of its bin
export const binOf = (value, width) => Math.floor(value / width) * width;

const keyOf = (row, columns) => JSON.stringify(columns.map((column) => row[column] ?? null));

// Rows added up again on `columns`: several rows of a group become one. `parts[name]` says how a measure is
// added up: { add: 'sum' | 'min' | 'max' }, or { ratio: [a, b] }, a ratio of two measures added up first.
// `asked`: the measures the rows hold (the parts of the ratios); `measures`: the measures the answer gives.
export function regroup(rows, columns, asked, measures, parts) {
  const groups = new Map();
  for (const row of rows) {
    const id = keyOf(row, columns);
    const group = groups.get(id);
    if (!group) {
      groups.set(id, { ...row });
      continue;
    }
    for (const name of asked) {
      const how = parts[name]?.add;
      if (!how) {  // a measure that cannot be added up (no parts): no value for a group of several rows
        group[name] = null;
        continue;
      }
      const values = [group[name], row[name]].filter((value) => value !== null && value !== undefined);
      group[name] = !values.length ? null : how === 'sum' ? values[0] + (values[1] ?? 0) : how === 'min' ? Math.min(...values) : Math.max(...values);
    }
  }
  return Array.from(groups.values()).map((group) => {
    const out = Object.fromEntries(columns.map((column) => [column, group[column]]));
    for (const name of measures) {
      const ratio = parts[name]?.ratio;
      if (ratio) {
        const [numerator, denominator] = [group[ratio[0]], group[ratio[1]]];
        out[name] = numerator === null || numerator === undefined || !denominator ? null : numerator / denominator;
      }
      else {
        out[name] = group[name];
      }
    }
    return out;
  });
}

const variation = (current, last) => (current === null || current === undefined || last === null || last === undefined || last === 0 ? null : (current - last) / Math.abs(last));

// The columns of a comparison of `measures`, by their role: the period compared with, and its variation
const comparisonColumns = (measures) => measures.flatMap((name) => [
  { name: `${name}_prev`, role: 'previous', of: name },
  { name: `${name}_variation`, role: 'variation', of: name },
]);

// The rows of the current period with `<measure>_prev` and `<measure>_variation` (a ratio), from the rows of the
// period before (already moved onto the current one), matched on `columns`. Changes the rows; returns the two
// columns of each measure, by their role.
export function joinComparison(rows, before, columns, measures) {
  const previous = new Map(before.map((row) => [keyOf(row, columns), row]));
  for (const row of rows) {
    const match = previous.get(keyOf(row, columns)) || {};
    for (const name of measures) {
      const last = match[name] ?? null;
      row[`${name}_prev`] = last;
      row[`${name}_variation`] = variation(row[name], last);
    }
  }
  return comparisonColumns(measures);
}

// The rows by the first column (ascending or not), then by the others ascending, missing values last: the
// `order by` of the measures engine.
export function sortRows(rows, order, ascending) {
  if (!order.length) {
    return rows;
  }
  return [...rows].sort((left, right) => {
    for (const [index, column] of order.entries()) {
      const a = left[column] ?? null;
      const b = right[column] ?? null;
      if (a === b) {
        continue;
      }
      if (a === null || b === null) {
        return a === null ? 1 : -1;
      }
      const result = a < b ? -1 : 1;
      return ascending || index ? result : -result;
    }
    return 0;
  });
}

// ---------------------------------------------------------------------------------------------- planning

const asList = (value) => (Array.isArray(value) ? [...value] : []);

// The query of the components, as the layer reads it: a checked QuerySpec (sanitizeSpec, or the check of the
// engine), the rights of the viewer applied to its filters.
function read(spec, engine) {
  const comparison = spec.period_comparison_method || null;
  const native = engine.native || {};
  return {
    measures: asList(spec.measures),
    dimensions: asList(spec.dimensions),
    granularity: spec.date_granularity || null,
    range: spec.date_range ? [asDay(spec.date_range[0]), asDay(spec.date_range[1])] : null,
    filters: spec.filters || {},
    params: spec.params || {},
    comparison,
    nativeComparison: Boolean(comparison && asList(native.comparisons).includes(comparison)),
    bins: spec.bins && !native.bins ? spec.bins : {},
  };
}

// One simple query for the rows of a period, and how to read its rows. `shift`: the rows of the period compared
// with, moved onto the current one. Asked at the grain of the query when the periods match (`aligned`), else by
// day and grouped again here; so are the bins of a histogram.
function rowsPart(spec, engine, asked, period, { role, shift = null, aligned = true, merging = false, order = [], limit = null }) {
  const { measures, dimensions, granularity, bins } = asked;
  const regrouped = Object.keys(bins).length > 0 || !aligned || merging;
  let fetched = [...measures];
  if (merging && aligned && !Object.keys(bins).length) {
    // Days of the period compared with that move onto one day: added up from the parts of each measure; a
    // measure without parts is kept, and asked again for those days together (mergedParts)
    fetched = Array.from(new Set(measures.flatMap((name) => engine.measures[name]?.parts?.ratio || [name])));
  }
  else if (regrouped) {  // what each measure is added up from
    for (const name of measures) {
      if (!engine.measures[name]?.parts) {
        const reason = Object.keys(bins).length ? 'a histogram (bins)' : `this comparison by ${granularity}`;
        fail(`${engine.name || 'The engine'} cannot answer ${reason} with ${name}: only sums, counts, minimums, maximums and their ratios${engine.ratioHint || ''} can be added up again`);
      }
    }
    fetched = Array.from(new Set(measures.flatMap((name) => engine.measures[name].parts.ratio || [name])));
  }
  if (!fetched.length && engine.valuesMeasure) {  // the values of a dimension, for an engine that needs a measure
    fetched = [engine.valuesMeasure];
  }
  const rowLimit = engine.rowLimit || null;
  const query = {
    role,
    measures: fetched,
    dimensions: [...dimensions],
    date_granularity: aligned ? granularity : 'day',
    date_range: period ? [...period] : null,
    filters: asked.filters,
    params: asked.params,
    order: regrouped ? [] : order,
    limit: (regrouped ? null : limit) || rowLimit,
  };
  if (role === 'rows' && asked.nativeComparison) {
    query.period_comparison_method = asked.comparison;
  }
  if (spec.bins && engine.native?.bins) {
    query.bins = { ...spec.bins };
  }
  return { query, regrouped, shift };
}

// The simple queries that answer a query of the components: { queries, ... } to give to composeAnswer with
// their rows. Throws an Error for a query the engine cannot answer, before any query.
// - spec: the checked query. engine: see the top of this file.
// - context.period: the first and last days of the data, given back after a plan of `first_day` and `last_day`
//   queries (a comparison without date_range); null when there is no data.
export function planQueries(spec, engine, { period } = {}) {
  const asked = read(spec, engine);
  const { measures, dimensions, granularity, comparison } = asked;
  const time = engine.timeColumn;
  // The columns of the answer: the periods in `date`. The simple queries name the time column of the engine.
  const columns = [...(granularity ? [DATE] : []), ...dimensions];
  const comparing = Boolean(comparison && measures.length && !asked.nativeComparison);
  if (comparing && !asked.range && period === undefined) {
    // A comparison without a period: the whole data, whose first and last days are asked first
    const bound = (role, direction) => ({
      role, measures: [...measures], dimensions: [], date_granularity: 'day', date_range: null,
      filters: asked.filters, params: asked.params, order: [[time, direction]], limit: 1,
    });
    return { spec, engine, asked, queries: [bound('first_day', 'asc'), bound('last_day', 'desc')] };
  }

  // The order of the measures engine: by the time, else by the first dimension, then by the other columns
  const sortBy = spec.sort_by || (granularity ? DATE : dimensions[0] || null);
  const ascending = Boolean(spec.sort_ascending || spec.sort_by === null || spec.sort_by === undefined);
  const sortOrder = sortBy ? [sortBy, ...columns.filter((column) => column !== sortBy)] : [];
  const order = sortOrder.map((column, index) => [granularity && column === DATE ? time : column, ascending || index ? 'asc' : 'desc']);

  const current = asked.range || (comparing ? period : null);
  const parts = [rowsPart(spec, engine, asked, current, { role: 'rows', order, limit: spec.limit || null })];
  if (comparing && current) {
    const days = daysIn(current);
    const shift = shiftOf(comparison, days);
    const before = periodBefore(current, shift);
    const merged = granularity === 'day' ? mergedDays(before, current, shift) : [];
    parts.push(rowsPart(spec, engine, asked, before, { role: 'compared', shift, aligned: alignedPeriods(comparison, granularity, days), merging: merged.length > 0 }));
    parts.push(...mergedParts(engine, asked, merged));
  }
  return { spec, engine, asked, parts, queries: parts.map((part) => part.query), columns, sortOrder, ascending, comparing };
}

// The days of the current period onto which several days of the period compared with move: [[day, [first, last]]],
// by day. Only by day: a month, a quarter, a year or a week moved by a comparison is one period. `before`: the
// period compared with; `current`: the current period.
export function mergedDays(before, [start, end], shift) {
  const found = new Map();
  for (let day = before[0]; day <= before[1]; day = addDays(day, 1)) {
    const moved = shift(day, 1);
    if (moved >= start && moved <= end) {
      found.set(moved, [...(found.get(moved) || []), day]);
    }
  }
  return Array.from(found).filter(([, days]) => days.length > 1).map(([day, days]) => [day, [days[0], days[days.length - 1]]]);
}

// For the measures that cannot be added up (a distinct count), one query for each day of `merged`: its days of the
// period compared with together, as the measures engine counts them. The measures that can are added up again.
function mergedParts(engine, asked, merged) {
  const whole = asked.measures.filter((name) => !engine.measures[name]?.parts);
  if (!whole.length || !merged.length) {
    return [];
  }
  if (merged.length > MAX_MERGED_DAYS) {
    fail(`${engine.name || 'The engine'} cannot answer this comparison by day with ${whole[0]}: ${merged.length} days are compared with several days, each asked apart (${MAX_MERGED_DAYS} at most). Ask for a shorter period`);
  }
  return merged.map(([day, range]) => ({
    query: {
      role: 'compared', measures: whole, dimensions: [...asked.dimensions], date_granularity: null, date_range: range,
      filters: asked.filters, params: asked.params, order: [], limit: engine.rowLimit || null,
    },
    regrouped: false,
    shift: null,
    day,
  }));
}

// ---------------------------------------------------------------------------------------------- composing

// The rows of one simple query, by the columns of the answer: days moved and truncated, bins cut, groups added
// up again.
function readRows(plan, part, found) {
  const { engine, asked, columns } = plan;
  const { measures, dimensions, granularity, bins } = asked;
  const { query } = part;
  if (!Array.isArray(found)) {
    fail(`${engine.name || 'The engine'} cannot answer this query: no data in its answer`);
  }
  if (engine.rowLimit && found.length >= engine.rowLimit && query.limit === engine.rowLimit) {
    fail(`More than ${engine.rowLimit} rows: ask for fewer (a coarser time, fewer dimensions, a filter)`);
  }
  const time = engine.timeColumn;
  const extra = query.period_comparison_method ? measures.flatMap((name) => [`${name}_prev`, `${name}_variation`]) : [];
  // The variation of each measure, by the name the engine writes it under (not by a suffix)
  const variations = new Set(query.period_comparison_method ? measures.map((name) => `${name}_variation`) : []);
  const rows = found.map((row) => {
    const out = {};
    if (part.day) {  // the days of a period compared with that move onto one day: that day
      out[DATE] = part.day;
    }
    else if (query.date_granularity) {  // the time of the engine, in the column of the periods
      let day = asDay(row[time]);
      if (day !== null && part.shift) {
        day = truncate(part.shift(day, 1), granularity);
      }
      out[DATE] = day;
    }
    for (const name of dimensions) {
      let value = row[name] ?? null;
      if (Object.hasOwn(bins, name) && value !== null) {
        if (typeof value !== 'number') {
          fail(`bins: ${name} is not a number`);
        }
        value = binOf(value, bins[name]);
      }
      out[name] = value;
    }
    for (const name of query.measures) {
      out[name] = row[name] ?? null;
    }
    for (const name of extra) {  // a variation the engine did not write stays undefined: composeAnswer computes it
      out[name] = row[name] === undefined && variations.has(name) ? undefined : row[name] ?? null;
    }
    return out;
  });
  if (!part.regrouped) {
    return rows.map((row) => Object.fromEntries([...columns, ...measures, ...extra].map((name) => [name, row[name]])));
  }
  const parts = Object.fromEntries(Object.entries(engine.measures).map(([name, item]) => [name, item.parts]));
  return regroup(rows, columns, query.measures, measures, parts);
}

// The rows of each simple query of the plan, in order -> the answer of the components: { contract, columns, rows,
// meta }. Or
// { period } after the queries of the first and last days: plan again with it.
export function composeAnswer(plan, answers) {
  const { spec, engine, asked } = plan;
  if (!plan.parts) {
    const days = answers.flatMap((rows) => (Array.isArray(rows) ? rows : []).map((row) => asDay(row[engine.timeColumn]))).filter(Boolean).sort();
    return { period: days.length ? [days[0], days[days.length - 1]] : null };
  }
  const { measures, dimensions } = asked;
  let rows = sortRows(readRows(plan, plan.parts[0], answers[0]), plan.sortOrder, plan.ascending);
  if (spec.limit) {
    rows = rows.slice(0, spec.limit);
  }
  const described = (name) => engine.measures[name] || engine.dimensions?.[name] || {};
  const labels = Object.fromEntries([...measures, ...dimensions].filter((name) => described(name).label).map((name) => [name, described(name).label]));
  const formats = Object.fromEntries(measures.filter((name) => described(name).format).map((name) => [name, described(name).format]));
  // The columns of the rows: the periods, the dimensions (`bin_width` on the one cut into bins), the measures
  const columns = columnsFor({ measures, dimensions, date_granularity: asked.granularity, bins: spec.bins }, { labels, formats });
  if (plan.comparing) {
    const before = plan.parts[1] ? readRows(plan, plan.parts[1], answers[1]) : [];
    if (plan.parts.length > 2) {  // the measures that cannot be added up, on the days compared with several days
      const merged = plan.parts.slice(2);
      const whole = merged[0].query.measures;
      const days = new Set(merged.map((part) => part.day));
      const values = new Map(merged.flatMap((part, index) => readRows(plan, part, answers[index + 2]).map((row) => [keyOf(row, plan.columns), row])));
      for (const row of before.filter((one) => days.has(one[DATE]))) {
        const value = values.get(keyOf(row, plan.columns)) || {};
        for (const name of whole) {
          row[name] = value[name] ?? null;
        }
      }
    }
    columns.push(...joinComparison(rows, before, plan.columns, measures));
  }
  else if (asked.nativeComparison && measures.length) {
    // The engine gave <measure>_prev, and maybe <measure>_variation: that one is kept as it is (it may be computed
    // on another base, a like-for-like comparison); a ratio only where the engine wrote none
    for (const row of rows) {
      for (const name of measures) {
        if (row[`${name}_variation`] === undefined) {
          row[`${name}_variation`] = variation(row[name], row[`${name}_prev`]);
        }
      }
    }
    columns.push(...comparisonColumns(measures));
  }
  return { contract: CONTRACT, columns, rows, meta: {} };
}

// planQueries and composeAnswer around `run(simpleQuery)`, which resolves to its rows: the queries of one plan
// run at the same time.
export async function answerQuery(spec, engine, run) {
  let plan = planQueries(spec, engine);
  for (;;) {
    const answers = await Promise.all(plan.queries.map((query) => run(query)));
    const answer = composeAnswer(plan, answers);
    if (!('period' in answer)) {
      return answer;
    }
    plan = planQueries(spec, engine, { period: answer.period });
  }
}
