// The conformance suite of an engine: a fixed set of queries, as the components send them, and checks of the
// answers against the contract (schema/answer.schema.json, checkAnswer of src/answer.js) and against what every
// engine must keep true, on any data: a limit is a limit, a sort is a sort, a time series has its periods in `date`,
// a comparison gives the previous value of each measure, a refused query says why.
//
//   npx bi-components test-engine http://localhost:8000/api/queries     (bin/bi-components.mjs)
//
//   import { testEngine, httpEngine } from 'bi-components/src/conformance.js';
//   const report = await testEngine(httpEngine('/api/queries'), { schema: answerSchema });
//   report.results  // [{ id, title, status: 'pass' | 'fail' | 'skip', reason, notes }]
//
// `notes` is what a passing case saw and is worth a look, never a failure: a `variation` column that differs from the
// variation computed from the previous value (fine on a like-for-like basis, for instance).
//
// The names come from the capabilities of the engine ({ "mode": "capabilities" }): its first measure, its first
// dimension. A case the engine does not claim is skipped, with the reason. No value is expected: the cases compare
// the answers of the engine with each other (the total filtered on France is the row France of the rows by
// country), so they run on any data.
//
// No dependency, no DOM: the same module runs in Node (the command) and in a page (tests/e2e, the engine of the
// browser). `send(queries)` is the engine: it takes { id: query } and returns { answers: { id: answer } }.
import { schemaErrors } from './json-schema.js';
import { capabilitiesOfAnswer, checkCapabilities, CAPABILITIES_QUERY, CONTRACT } from './capabilities.js';
import { DATE, binWidth, checkAnswer, previousColumn, variationColumn, variationFormat } from './answer.js';

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
// A name no engine knows: the cases of refusals use it
export const UNKNOWN_NAME = 'bic_conformance_unknown';
// The comparison used when the engine lists several: the first of these it knows, else its first
const COMPARISONS = ['prev_period', 'yoy', 'mom'];
// The width of the case "bins", in the unit of the dimension
const BIN_WIDTH = 10;

class Failure extends Error {}
class Skip extends Error {}
const fail = (message) => {
  throw new Failure(message);
};
const skip = (message) => {
  throw new Skip(message);
};

const show = (value) => {
  const text = JSON.stringify(value);
  return text === undefined ? String(value) : text.length > 120 ? `${text.slice(0, 117)}...` : text;
};
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
// Two numbers computed by two queries: the order of an addition may change the last digits
const close = (a, b) => (a === null || b === null ? a === b : Math.abs(a - b) <= 1e-9 + 1e-6 * Math.max(Math.abs(a), Math.abs(b)));
const key = (value) => JSON.stringify(value ?? null);
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// A day "YYYY-MM-DD", moved by a number of days, in UTC
function addDays(day, days) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// The address of a <source-api> endpoint as an engine: one POST per batch, { ...body, queries }, as the tag sends
// it. A status other than 2xx, or a body that is not JSON, throws an Error that says so.
// options: { headers, body, fetch, timeoutMs (30 s), credentials }
export function httpEngine(url, { headers = {}, body = {}, fetch: fetchFn, timeoutMs = 30000, credentials } = {}) {
  const post = fetchFn || globalThis.fetch.bind(globalThis);
  return async (queries) => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller && setTimeout(() => controller.abort(), timeoutMs);
    let response;
    let text;
    try {
      response = await post(String(url), {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ ...body, queries }),
        signal: controller?.signal,
        ...(credentials ? { credentials } : {}),
      });
      text = await response.text();
    }
    catch (error) {
      throw new Error(controller?.signal.aborted ? `no answer after ${timeoutMs / 1000} s` : `cannot reach ${url}: ${error.cause?.message || error.message}`);
    }
    finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText || ''}`.trim() + (text ? `: ${text.slice(0, 200)}` : ''));
    }
    try {
      return JSON.parse(text);
    }
    catch {
      throw new Error(`the answer is not JSON: ${text.slice(0, 200)}`);
    }
  };
}

// An engine as a function of one query, such as the resolveQuery of embedDashboard or window.dashboard.query:
// what it returns is the answer, what it throws is { error: message }. As a Host answers a batch: an answer
// without contract (the Host's own code) gets the one of this library, an answer of another keeps its own.
export function functionEngine(query) {
  return async (queries) => {
    const answers = {};
    for (const [id, spec] of Object.entries(queries)) {
      try {
        const answer = await query(spec);
        answers[id] = isObject(answer) ? { contract: CONTRACT, ...answer } : answer;
      }
      catch (error) {
        answers[id] = { contract: CONTRACT, error: String(error?.message || error) };
      }
    }
    return { answers };
  };
}

// ------------------------------------------------------------------------------------------------- the checks

// Sends a batch and checks it as a whole: every id has an answer, every answer of rows is checked against its query
// as the components check it (checkAnswer: its columns), and every answer follows the schema (and so says the
// contract of this library). Each query says this contract, unless it names one itself (the case "contract").
async function ask(context, queries) {
  const sent = Object.fromEntries(Object.entries(queries).map(([id, query]) => [id, 'contract' in query ? query : { contract: CONTRACT, ...query }]));
  let batch;
  try {
    batch = await context.send(sent);
  }
  catch (error) {
    fail(`the request failed: ${error.message}`);
  }
  // Before the schema, whose message would only say "not one of the answers": what the components would refuse
  for (const [id, answer] of Object.entries(isObject(batch?.answers) ? batch.answers : {})) {
    if (isObject(answer) && 'rows' in answer && !('error' in answer) && Object.hasOwn(sent, id)) {
      try {
        checkAnswer(sent[id], answer);
      }
      catch (error) {
        fail(`the answer to "${id}" is refused by the components: ${error.message}`);
      }
    }
  }
  const problems = schemaErrors(context.schema, batch, '#/$defs/batch');
  if (problems.length) {
    fail(`the answer is not a batch of schema/answer.schema.json: ${problems.slice(0, 3).join('; ')}`);
  }
  for (const id of Object.keys(queries)) {
    if (!Object.hasOwn(batch.answers, id)) {
      fail(`no answer for the query "${id}" of the batch`);
    }
  }
  return batch.answers;
}

// The rows of an answer that must not be an error
function rowsOf(answer, what) {
  if (isObject(answer) && 'error' in answer) {
    fail(`${what}: the engine refused it: ${show(answer.error)}`);
  }
  if (!isObject(answer) || !Array.isArray(answer.rows)) {
    fail(`${what}: no rows in the answer`);
  }
  return answer.rows;
}

// Each row has these columns, and the measures are numbers (or null: no data)
function columns(rows, names, measures, what) {
  rows.forEach((row, index) => {
    for (const name of names) {
      if (!Object.hasOwn(row, name)) {
        fail(`${what}: row ${index + 1} has no column "${name}": ${show(row)}`);
      }
    }
    for (const name of measures) {
      if (row[name] !== null && !isNumber(row[name])) {
        fail(`${what}: "${name}" is a number (or null), not ${show(row[name])}`);
      }
    }
  });
}

function distinct(rows, names, what) {
  const seen = new Set();
  for (const row of rows) {
    const id = key(names.map((name) => row[name]));
    if (seen.has(id)) {
      fail(`${what}: two rows for ${names.map((name) => `${name} = ${show(row[name])}`).join(', ')}: one row per group`);
    }
    seen.add(id);
  }
}

// In the order asked, nulls last (as the engines of the library sort)
function sorted(rows, name, ascending, what) {
  for (let index = 1; index < rows.length; index += 1) {
    const [a, b] = [rows[index - 1][name], rows[index][name]];
    if (b === null || b === undefined) {
      continue;
    }
    if (a === null || a === undefined) {
      fail(`${what}: a null "${name}" comes before ${show(b)}: nulls go last`);
    }
    if (ascending ? a > b : a < b) {
      fail(`${what}: not sorted by "${name}" ${ascending ? 'ascending' : 'descending'}: ${show(a)} then ${show(b)}`);
    }
  }
}

// A refusal: { error } with a message for a person, never a stack trace
function readableError(answer, name, what) {
  if (!isObject(answer) || !('error' in answer)) {
    fail(`${what}: the engine answered rows instead of { "error": ... }: ${show(answer)}`);
  }
  const message = answer.error;
  if (/Traceback \(most recent call last\)|\n\s+at \S+ \(|File ".+", line \d+|Exception in thread/.test(message)) {
    fail(`${what}: the message is a stack trace, not a message for the author: ${show(message)}`);
  }
  if (message.length > 500) {
    fail(`${what}: the message is ${message.length} characters long: it is shown where the chart would be, keep it short`);
  }
  if (!message.includes(name)) {
    fail(`${what}: the message does not name what is wrong ("${name}"): ${show(message)}`);
  }
  return message;
}

// ------------------------------------------------------------------------------------------------- the cases

const semantic = (spec) => ({ mode: 'semantic', ...spec });

function needsSemantic(context) {
  if (!context.capabilities) {
    skip(context.noCapabilities);
  }
  if (!context.capabilities.modes.includes('semantic')) {
    skip(`the engine does not accept semantic queries (modes: ${context.capabilities.modes.join(', ') || 'none'}), and the cases are semantic queries`);
  }
}

function needsMeasure(context) {
  needsSemantic(context);
  if (!context.measure) {
    skip('the capabilities name no measure (dictionary.measures): give one with --measure');
  }
}

function needsDimension(context) {
  needsMeasure(context);
  if (!context.dimension) {
    skip('the capabilities name no dimension (dictionary.dimensions): give one with --dimension');
  }
}

function needsEarlier(context, id) {
  if (!context.earlier[id]) {
    skip(`it compares its answer with the one of "${id}", which did not pass`);
  }
  return context.earlier[id];
}

export const CASES = [
  {
    id: 'capabilities',
    title: 'Capabilities: { "mode": "capabilities" } is answered with what the engine accepts',
    async run(context) {
      const answers = await ask(context, { capabilities: { ...CAPABILITIES_QUERY } });
      const answer = answers.capabilities;
      if (isObject(answer) && 'error' in answer) {
        skip(`the engine does not answer it (optional in the contract): ${show(answer.error)}`);
      }
      if (!isObject(answer) || !isObject(answer.capabilities)) {
        fail(`the answer is not { "capabilities": ... }: ${show(answer)}`);
      }
      try {
        context.engineCapabilities = capabilitiesOfAnswer(answer);
      }
      catch (error) {
        fail(error.message);
      }
      const { modes, dictionary } = answer.capabilities;
      return `modes ${modes.join(', ')}; ${plural(dictionary?.measures?.length || 0, 'measure')}, ${plural(dictionary?.dimensions?.length || 0, 'dimension')}`;
    },
  },
  {
    id: 'contract',
    title: `The contract: every answer says contract ${CONTRACT}, a query of another contract or of none is refused, and the batch answers the others`,
    async run(context) {
      needsMeasure(context);
      const { measure } = context;
      // JSON leaves out a key whose value is undefined: the query "none" leaves with no contract
      const answers = await ask(context, {
        current: semantic({ measures: [measure] }),
        other: { contract: 99, ...semantic({ measures: [measure] }) },
        none: { contract: undefined, ...semantic({ measures: [measure] }) },
      });
      rowsOf(answers.current, `the query of contract ${CONTRACT}, in the same batch`);
      readableError(answers.other, 'contract', 'a query of contract 99');
      readableError(answers.none, 'contract', 'a query without contract');
      return `contract ${CONTRACT}; 99 and none refused`;
    },
  },
  {
    id: 'key-figure',
    title: 'A key figure: one measure, no dimension, one row',
    async run(context) {
      needsMeasure(context);
      const { measure } = context;
      const rows = rowsOf((await ask(context, { figure: semantic({ measures: [measure] }) })).figure, 'the key figure');
      if (rows.length !== 1) {
        fail(`${plural(rows.length, 'row')} instead of one`);
      }
      columns(rows, [measure], [measure], 'the key figure');
      return `${measure} = ${show(rows[0][measure])}`;
    },
  },
  {
    id: 'rows-by-dimension',
    title: 'Rows by dimension: one row per value, each with the dimension and the measure',
    async run(context) {
      needsDimension(context);
      const { measure, dimension } = context;
      const rows = rowsOf((await ask(context, { rows: semantic({ measures: [measure], dimensions: [dimension] }) })).rows, 'the rows');
      if (!rows.length) {
        fail('no row: the cases need data, at least one value of the dimension');
      }
      columns(rows, [dimension, measure], [measure], 'the rows');
      distinct(rows, [dimension], 'the rows');
      context.earlier['rows-by-dimension'] = rows;
      return `${plural(rows.length, 'value')} of ${dimension}`;
    },
  },
  {
    id: 'time-series',
    title: 'A time series: date_granularity "month", one row per month, its first day, in order',
    async run(context) {
      needsMeasure(context);
      const { measure } = context;
      const answer = (await ask(context, { series: semantic({ measures: [measure], date_granularity: 'month' }) })).series;
      if (isObject(answer) && 'error' in answer && !context.comparison) {
        skip(`the engine lists no comparison, and refused a time series: ${show(answer.error)}`);
      }
      const rows = rowsOf(answer, 'the time series');
      const time = DATE;  // checkAnswer refused an answer without it
      if (!rows.length) {
        fail('no row: the cases need data');
      }
      columns(rows, [time, measure], [measure], 'the time series');
      for (const row of rows) {
        if (typeof row[time] !== 'string' || !/^\d{4}-\d{2}-01$/.test(row[time].slice(0, 10))) {
          fail(`"${time}" holds the first day of each month ("2026-03-01"), not ${show(row[time])}`);
        }
      }
      distinct(rows, [time], 'the time series');
      sorted(rows, time, true, 'the time series (a sparkline draws the rows in the order of the answer)');
      context.earlier['time-series'] = { rows, time };
      return `${plural(rows.length, 'month')}, ${rows[0][time].slice(0, 10)} to ${rows.at(-1)[time].slice(0, 10)}`;
    },
  },
  {
    id: 'comparison',
    title: 'A comparison: a column of role "previous" per measure; a column of role "variation", when given, on every row, null when there is nothing to compare with',
    async run(context) {
      needsDimension(context);
      const { measure, dimension, comparison } = context;
      if (!comparison) {
        skip('the capabilities list no comparison');
      }
      // A period the data has: the month before the last one of the time series, compared with the one before
      const series = context.earlier['time-series'];
      let dateRange = null;
      if (series && series.rows.length >= 2) {
        const [start, next] = series.rows.slice(-2).map((row) => row[series.time].slice(0, 10));
        dateRange = [start, addDays(next, -1)];
      }
      const base = { measures: [measure], dimensions: [dimension], ...(dateRange ? { date_range: dateRange } : {}) };
      const answers = await ask(context, {
        compared: semantic({ ...base, period_comparison_method: comparison }),
        plain: semantic(base),
      });
      const rows = rowsOf(answers.compared, `the comparison ${comparison}`);
      const plain = rowsOf(answers.plain, 'the same query without comparison');
      const column = previousColumn(answers.compared, measure);
      if (!column) {
        fail(`no column of role "previous" of ${measure} in "columns": { "name": "${measure}_prev", "role": "previous", "of": "${measure}" }`);
      }
      columns(rows, [dimension, measure, column], [measure, column], `the comparison ${comparison}`);
      // The current period is the one of the query without comparison
      const current = new Map(plain.map((row) => [key(row[dimension]), row[measure]]));
      for (const row of rows) {
        if (current.has(key(row[dimension])) && !close(row[measure], current.get(key(row[dimension])))) {
          fail(`with the comparison, ${measure} of ${show(row[dimension])} is ${row[measure]}; without it, ${current.get(key(row[dimension]))}: the current period must not change`);
        }
      }
      const period = dateRange ? `${dateRange[0]} to ${dateRange[1]}` : 'the whole data';
      const variation = variationColumn(answers.compared, measure);
      if (!variation) {
        return `${comparison} on ${period}: no column of role "variation" (the components compute it from ${column})`;
      }
      // The variation of the engine is authoritative: it may be computed on another base than the previous value
      // shown (a like-for-like basis), so a value that differs from the one computed from the previous value is a
      // note, never a failure. What is checked: it is on every row, a number or null, and null when there is
      // nothing to compare with.
      const format = variationFormat(answers.compared, measure);
      let checked = 0;
      let differs = 0;
      for (const row of rows) {
        if (!Object.hasOwn(row, variation)) {
          fail(`${variation} (role "variation") is missing on the row ${show(row[dimension])}: a column is on every row`);
        }
        const [value, previous, given] = [row[measure], row[column], row[variation]];
        if (given !== null && !isNumber(given)) {
          fail(`${variation} is a number or null, not ${show(given)}`);
        }
        if (!isNumber(value) || !isNumber(previous) || (format === 'ratio' && previous === 0)) {
          if (given !== null) {
            fail(`${variation} is ${given} for ${show(row[dimension])}, where ${measure} = ${show(value)} and ${column} = ${show(previous)}: it is null when there is nothing to compare with`);
          }
          continue;
        }
        checked += 1;
        const computed = format === 'absolute' ? value - previous : (value - previous) / Math.abs(previous);
        if (given === null || !close(given, computed)) {
          differs += 1;
        }
      }
      if (differs) {
        context.notes.push(`${variation} differs from the variation computed from ${column} on ${plural(differs, 'row')}: fine if it is computed on another base, such as a like-for-like basis`);
      }
      return checked
        ? `${comparison} on ${period}: ${plural(checked, 'variation')} checked`
        : `${comparison} on ${period}: no ${variation} to check (no value on the period of comparison)`;
    },
  },
  {
    id: 'sort-and-limit',
    title: 'Sort and limit: sort_by the measure, both ways, and at most limit rows: the largest ones',
    async run(context) {
      needsDimension(context);
      const { measure, dimension } = context;
      const all = context.earlier['rows-by-dimension'];
      // A limit that cuts the rows when there are several
      const limit = all ? Math.max(1, Math.min(3, all.length - 1)) : 3;
      const base = { measures: [measure], dimensions: [dimension], sort_by: measure, limit };
      const answers = await ask(context, {
        top: semantic({ ...base, sort_ascending: false }),
        bottom: semantic({ ...base, sort_ascending: true }),
      });
      for (const [id, ascending] of [['top', false], ['bottom', true]]) {
        const what = `sorted ${ascending ? 'ascending' : 'descending'}, limit ${limit}`;
        const rows = rowsOf(answers[id], what);
        columns(rows, [dimension, measure], [measure], what);
        if (rows.length > limit) {
          fail(`${what}: ${plural(rows.length, 'row')}, more than the limit`);
        }
        if (all && rows.length !== Math.min(limit, all.length)) {
          fail(`${what}: ${plural(rows.length, 'row')}; the rows by dimension have ${all.length}, so ${Math.min(limit, all.length)} are expected`);
        }
        sorted(rows, measure, ascending, what);
        if (all) {
          // The rows kept are the first ones of the whole answer in this order (nulls last)
          const values = all.map((row) => row[measure]);
          const numbers = values.filter(isNumber).sort((a, b) => (ascending ? a - b : b - a));
          const expected = [...numbers, ...values.filter((value) => !isNumber(value))].slice(0, limit);
          rows.forEach((row, index) => {
            if (!close(row[measure], expected[index] ?? null)) {
              fail(`${what}: row ${index + 1} has ${measure} = ${show(row[measure])}; the rows by dimension put ${show(expected[index])} there`);
            }
          });
        }
      }
      return `limit ${limit}${all ? ` of ${all.length} values` : ''}`;
    },
  },
  {
    id: 'dimension-values',
    title: 'Values of a dimension: no measure (<value-filter>), one row per value',
    async run(context) {
      needsDimension(context);
      const { dimension } = context;
      const rows = rowsOf((await ask(context, { values: semantic({ measures: [], dimensions: [dimension] }) })).values, 'the values');
      columns(rows, [dimension], [], 'the values');
      distinct(rows, [dimension], 'the values');
      const grouped = context.earlier['rows-by-dimension'];
      if (grouped) {
        const values = new Set(rows.map((row) => key(row[dimension])));
        const missing = grouped.find((row) => !values.has(key(row[dimension])));
        if (missing) {
          fail(`${show(missing[dimension])} has a row in the rows by dimension, and is not among the values`);
        }
      }
      return `${plural(rows.length, 'value')} of ${dimension}`;
    },
  },
  {
    id: 'bins',
    title: 'Bins (optional, <histogram-chart>): a dimension cut into bins says bin_width on its column, one row per bin',
    async run(context) {
      needsMeasure(context);
      const { measure } = context;
      const dimensions = context.binDimension ? [context.binDimension] : context.dimensions.slice(0, 10);
      if (!dimensions.length) {
        skip('the capabilities name no dimension (dictionary.dimensions)');
      }
      // Any dimension may be the number: each one is asked, and a refusal (a text cut into bins) is not a failure
      const width = BIN_WIDTH;
      const queries = Object.fromEntries(dimensions.map((name, index) => [`bins${index}`, semantic({ measures: [measure], dimensions: [name], bins: { [name]: width } })]));
      const answers = await ask(context, queries);
      const refused = [];
      for (const [index, name] of dimensions.entries()) {
        const answer = answers[`bins${index}`];
        if (isObject(answer) && 'error' in answer) {
          refused.push(`${name}: ${show(answer.error)}`);
          continue;
        }
        if (binWidth(answer, name) === null) {
          continue;  // rows without bin_width: the engine did not cut it, and the histogram says so
        }
        const what = `${name} cut into bins of ${width}`;
        const rows = rowsOf(answer, what);
        if (binWidth(answer, name) !== width) {
          fail(`${what}: the column ${name} says bin_width ${binWidth(answer, name)}, not the width asked`);
        }
        columns(rows, [name, measure], [measure], what);
        for (const row of rows) {
          if (row[name] !== null && (!isNumber(row[name]) || !close(Math.round(row[name] / width) * width, row[name]))) {
            fail(`${what}: each value is the start of its bin, a multiple of ${width}, not ${show(row[name])}`);
          }
        }
        distinct(rows, [name], what);
        return `${name}: ${plural(rows.length, 'bin')} of ${width}`;
      }
      skip(refused.length === dimensions.length
        ? `the engine refused bins on ${dimensions.join(', ')} (optional in the contract): ${refused[0]}`
        : `no answer says bin_width on ${dimensions.join(', ')}: the engine does not cut bins (optional in the contract), and <histogram-chart> says so`);
    },
  },
  {
    id: 'totals',
    title: 'Totals: the measures of a table with no dimension (the total row), one row with every measure',
    async run(context) {
      needsMeasure(context);
      const measures = [context.measure, ...(context.second ? [context.second] : [])];
      const rows = rowsOf((await ask(context, { total: semantic({ measures }) })).total, 'the total row');
      if (rows.length !== 1) {
        fail(`${plural(rows.length, 'row')} instead of one`);
      }
      columns(rows, measures, measures, 'the total row');
      return measures.map((name) => `${name} = ${show(rows[0][name])}`).join(', ');
    },
  },
  {
    id: 'filter',
    title: 'A filter: the key figure filtered on one value is the row of this value in the rows by dimension',
    async run(context) {
      needsDimension(context);
      const { measure, dimension } = context;
      const grouped = needsEarlier(context, 'rows-by-dimension');
      const row = grouped.find((item) => item[dimension] !== null && ['string', 'number', 'boolean'].includes(typeof item[dimension]));
      if (!row) {
        skip(`no value of ${dimension} to filter on (all null)`);
      }
      const value = row[dimension];
      const answers = await ask(context, { filtered: semantic({ measures: [measure], filters: { [dimension]: value } }) });
      const rows = rowsOf(answers.filtered, `the key figure filtered on ${dimension} = ${show(value)}`);
      if (rows.length !== 1) {
        fail(`${plural(rows.length, 'row')} instead of one`);
      }
      columns(rows, [measure], [measure], 'the filtered key figure');
      if (!close(rows[0][measure], row[measure])) {
        fail(`filtered on ${dimension} = ${show(value)}, ${measure} is ${show(rows[0][measure])}; the row ${show(value)} of the rows by dimension says ${show(row[measure])}`);
      }
      return `${dimension} = ${show(value)}: ${measure} = ${show(row[measure])}`;
    },
  },
  {
    id: 'unknown-name',
    title: 'An unknown name: refused with { "error" } and a message that names it',
    async run(context) {
      needsSemantic(context);
      const answers = await ask(context, { unknown: semantic({ measures: [UNKNOWN_NAME] }) });
      return show(readableError(answers.unknown, UNKNOWN_NAME, 'an unknown measure'));
    },
  },
  {
    id: 'failing-query-in-batch',
    title: 'A batch with one failing query: the others are answered',
    async run(context) {
      needsMeasure(context);
      const answers = await ask(context, {
        good: semantic({ measures: [context.measure] }),
        bad: semantic({ measures: [context.measure], dimensions: [UNKNOWN_NAME] }),
      });
      rowsOf(answers.good, 'the good query, next to a failing one');
      readableError(answers.bad, UNKNOWN_NAME, 'the query on an unknown dimension');
      return 'one answer with rows, one { "error" }';
    },
  },
];

// The names the cases use: from the options, else from the dictionary of the capabilities
function names(capabilities, options) {
  const measures = (capabilities?.dictionary?.measures || []).map((item) => item.name);
  const dimensions = (capabilities?.dictionary?.dimensions || []).filter((item) => !item.attribute_of).map((item) => item.name);
  const measure = options.measure || measures[0] || null;
  const comparisons = (capabilities?.comparisons || []).map((item) => (typeof item === 'string' ? item : item.name));
  return {
    measure,
    second: measures.find((name) => name !== measure) || null,
    dimension: options.dimension || dimensions[0] || null,
    dimensions,
    binDimension: options.binDimension || null,
    comparison: options.comparison || COMPARISONS.find((name) => comparisons.includes(name)) || comparisons[0] || null,
  };
}

// Runs every case against an engine. Returns { ok, capabilities, names, results: [{ id, title, status, reason, notes }] }:
// ok is false when a case fails; a skipped case is not a failure; notes never fail a case.
// - send: (queries) => { answers }: httpEngine(url), functionEngine(query), or your own
// - options.schema: schema/answer.schema.json, read (required: the module reads no file)
// - options.capabilities: what to use instead of the answer of the engine (an engine that does not answer them)
// - options.measure, options.dimension, options.comparison: the names to use instead of the first ones
// - options.binDimension: the dimension the case "bins" cuts (by default it tries the dimensions of the capabilities)
export async function testEngine(send, options = {}) {
  if (typeof send !== 'function') {
    throw new TypeError('testEngine(send): send is a function (queries) => { answers }, such as httpEngine(url)');
  }
  if (!isObject(options.schema) || !options.schema.$defs?.batch) {
    throw new TypeError('testEngine: options.schema is schema/answer.schema.json');
  }
  const context = { send, schema: options.schema, earlier: {}, capabilities: null };
  const results = [];
  for (const item of CASES) {
    const result = { id: item.id, title: item.title };
    context.notes = [];
    try {
      result.reason = (await item.run(context)) || '';
      result.status = 'pass';
    }
    catch (error) {
      if (!(error instanceof Failure || error instanceof Skip)) {
        throw error;  // a bug of the suite, not of the engine
      }
      result.status = error instanceof Skip ? 'skip' : 'fail';
      result.reason = error.message;
    }
    result.notes = context.notes;
    results.push(result);
    if (item.id === 'capabilities') {
      // What the next cases read: the capabilities given, else those of the engine
      let given = options.capabilities;
      if (given !== undefined && given !== null) {
        given = isObject(given) && isObject(given.capabilities) ? capabilitiesOfAnswer(given) : checkCapabilities(given);
      }
      context.capabilities = given || context.engineCapabilities || null;
      context.noCapabilities = result.status === 'fail'
        ? 'the capabilities of the engine are wrong (see "capabilities"): fix them, or give them with --capabilities'
        : 'the engine does not answer { "mode": "capabilities" }: give them with --capabilities file.json to run this case';
      Object.assign(context, names(context.capabilities, options));
    }
  }
  return {
    ok: results.every((result) => result.status !== 'fail'),
    capabilities: context.capabilities,
    names: { measure: context.measure ?? null, dimension: context.dimension ?? null, comparison: context.comparison ?? null },
    results,
  };
}
