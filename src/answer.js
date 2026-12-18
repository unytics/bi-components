// An answer of rows, contract 2: what its columns are, read in one place.
//
//   { "contract": 2,
//     "columns": [{ "name": "date" }, { "name": "country", "label": "Country" },
//                 { "name": "placement_rate", "label": "Placement rate", "format": "pct", "variation": "absolute" },
//                 { "name": "placement_rate_prev", "role": "previous", "of": "placement_rate" },
//                 { "name": "placement_rate_variation", "role": "variation", "of": "placement_rate" }],
//     "rows": [{ "date": "2026-10-01", "country": "France", "placement_rate": 0.32, ... }],
//     "meta": { "sql": "...", "computed_at": "2026-12-16T09:00:00Z" } }
//
// A column: { name, label?, format?, variation?, role?, of?, bin_width?, note? }, in the order to display. No reader
// guesses a column from its name (`<m>_prev`, `<m>_variation`) or reads `meta.formats`, `labels`, `comparisons`,
// `bins`, `time_col` (contract 1): it asks these functions. The same functions in Python: bi_components.answer.
//
// Pure, and no DOM: it runs in a page, a Host and in Node.

export const VARIATIONS = ['ratio', 'absolute'];
export const ROLES = ['previous', 'variation', 'measure', 'dimension'];
// The column of the periods of every answer to a query with `date_granularity`
export const DATE = 'date';

const NO_COLUMNS = 'The answer has no columns: contract 2 describes each column of the rows in "columns" (https://unytics.io/bi-components/reference/query-contract/#the-answer).';

// The keys of `meta` of contract 1, and where contract 2 writes what they said
const CONTRACT_1_META = {
  formats: (first) => `write it as "format" on the column ${first}`,
  labels: (first) => `write it as "label" on the column ${first}`,
  comparisons: (first) => `write it as a column with role: "previous" and of: "${first}"`,
  bins: (first) => `write it as "bin_width" on the column ${first}`,
  time_col: () => `write the periods in the column "${DATE}"`,
};

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value) => (Array.isArray(value) ? value : value === null || value === undefined || value === '' ? [] : [value]);
const short = (value) => String(value).slice(0, 100);

// The label of a measure written with an alias in table mode: "sum(ca) as CA" -> "CA"
const ALIAS = /\s+as\s+"?([^"]+?)"?\s*$/i;
const aliasOf = (name) => (typeof name === 'string' ? name.match(ALIAS)?.[1] ?? null : null);

// "variation is ratio or absolute, not \"points\"": the refusal of a variation format, for the tag attribute, the
// file of measures and a column.
export function variationError(value) {
  return `variation is ratio or absolute, not ${JSON.stringify(value) ?? String(value)}`;
}

export function isVariation(value) {
  return VARIATIONS.includes(value);
}

// The entry of `columns` named `name`, or null.
export function answerColumn(answer, name) {
  const columns = Array.isArray(answer?.columns) ? answer.columns : [];
  return columns.find((column) => column?.name === name) ?? null;
}

// The displayed name of a column: its label, else its name.
export function labelOf(answer, name) {
  return answerColumn(answer, name)?.label ?? name;
}

// The format of a column: the `format` attribute of the tag first, then the column's. The column of the period
// compared with takes the format of its measure; the column of a variation takes "pct" for a ratio and the format of
// its measure when absolute. null when none is said.
export function formatOf(answer, name, attrFormat) {
  if (attrFormat) {
    return attrFormat;
  }
  const column = answerColumn(answer, name);
  if (!column) {
    return null;
  }
  if (column.format) {
    return column.format;
  }
  if (column.role === 'previous' && column.of) {
    return formatOf(answer, column.of);
  }
  if (column.role === 'variation' && column.of) {
    return variationFormat(answer, column.of) === 'absolute' ? formatOf(answer, column.of) : 'pct';
  }
  return null;
}

function roleColumn(answer, role, measure) {
  const columns = Array.isArray(answer?.columns) ? answer.columns : [];
  return columns.find((column) => column?.role === role && column.of === measure)?.name ?? null;
}

// The name of the column of the period compared with of `measure`, or null when the answer has none.
export function previousColumn(answer, measure) {
  return roleColumn(answer, 'previous', measure);
}

// The name of the column of the variation of `measure`, or null. When there is one, it is shown as it is: it may be
// computed on another base than the previous value shown (a like-for-like comparison), so no reader recomputes it.
export function variationColumn(answer, measure) {
  return roleColumn(answer, 'variation', measure);
}

// What the engine says of the comparison of `measure` ("date to date", "comparable days"): the `note` of its column
// of role variation, else of role previous; null when it says nothing. The components show it only when the
// comparison is hovered (a tooltip), never as text; the outputs leave it out.
export function comparisonNote(answer, measure) {
  for (const role of ['variation', 'previous']) {
    const note = answerColumn(answer, roleColumn(answer, role, measure))?.note;
    if (typeof note === 'string' && note.trim()) {
      return note.trim();
    }
  }
  return null;
}

// How the variation of `measure` reads: the `variation` attribute of the tag first, then the column's; "ratio" by
// default. Throws on another value of the attribute.
export function variationFormat(answer, measure, attr) {
  if (attr !== null && attr !== undefined && attr !== '') {
    if (!isVariation(attr)) {
      throw new Error(variationError(attr));
    }
    return attr;
  }
  const value = answerColumn(answer, measure)?.variation;
  return isVariation(value) ? value : 'ratio';
}

// The width of the bins `dimension` was cut into, or null when the server did not cut it.
export function binWidth(answer, dimension) {
  const width = answerColumn(answer, dimension)?.bin_width;
  return typeof width === 'number' && width > 0 ? width : null;
}

// The column a component reads its labels from: `by`, else the periods of a time series, else none.
export function labelKey(spec, by) {
  if (by) {
    return by;
  }
  return spec && spec.date_granularity !== null && spec.date_granularity !== undefined ? DATE : null;
}

const hasTime = (spec) => spec?.date_granularity !== null && spec?.date_granularity !== undefined;

// The names of a query that its answer describes, in the order of the columns: the periods, the dimensions, the
// attributes, the breakdown, the measures. A time series in breakdown keeps the periods in place of the dimensions
// (as compileSQL writes it).
function queryNames(spec) {
  const time = hasTime(spec);
  const keys = time && spec.breakdown ? [] : [...list(spec.dimensions), ...list(spec.attributes)];
  return {
    keys: [...(time ? [DATE] : []), ...keys, ...list(spec.breakdown)],
    measures: list(spec.measures),
  };
}

// `date` is the column of the periods: with `date_granularity`, no dimension, attribute, breakdown or measure (nor its
// alias) is named date. Throws; returns the query.
export function checkDateName(spec) {
  if (!hasTime(spec)) {
    return spec;
  }
  const names = [...list(spec.dimensions), ...list(spec.attributes), ...list(spec.breakdown), ...list(spec.measures)];
  if (names.some((name) => name === DATE || aliasOf(name) === DATE)) {
    throw new Error(`${DATE} is the column of the periods of a time series: with date_granularity, no dimension, attribute or measure alias may be named ${DATE}.`);
  }
  return spec;
}

// The columns of the answer to a query, from the query alone: what compileSQL selects, and what a server of its own
// writes next to rows it computed. Options, each keyed by measure (or column) name:
// - labels: { revenue: "Revenue" }; a measure written "sum(ca) as CA" is labelled "CA" without it
// - formats: { revenue: "eur" }; a measure of a `normalized` query is "pct" without it
// - variations: { placement_rate: "absolute" }
// - variationColumns: true when the rows hold `<m>_variation` (false by default)
// With `period_comparison_method`, each measure gets the column of its previous period, `<m>_prev`, and, with
// `variationColumns`, the column of its variation, `<m>_variation`: the names the engines of the package write. A
// variation column is shown as it is, never recomputed: a server that writes the previous value alone leaves it out,
// and the components compute the variation from the previous value.
export function columnsFor(spec, { labels = {}, formats = {}, variations = {}, variationColumns = false } = {}) {
  if (!isObject(spec)) {
    throw new Error('columnsFor reads a query');
  }
  checkDateName(spec);
  const { keys, measures } = queryNames(spec);
  const bins = isObject(spec.bins) ? spec.bins : {};
  const describe = (name, extra = {}) => {
    const column = { name };
    const label = labels[name] ?? aliasOf(name);
    if (label !== null && label !== undefined) {
      column.label = label;
    }
    const format = formats[name] ?? (extra.measure && spec.normalized ? 'pct' : null);
    if (format) {
      column.format = format;
    }
    if (extra.measure && variations[name] !== undefined) {
      if (!isVariation(variations[name])) {
        throw new Error(`${short(name)}: ${variationError(variations[name])}`);
      }
      column.variation = variations[name];
    }
    if (typeof bins[name] === 'number') {
      column.bin_width = bins[name];
    }
    return column;
  };
  const columns = [...keys.map((name) => describe(name)), ...measures.map((name) => describe(name, { measure: true }))];
  if (spec.period_comparison_method) {
    for (const measure of measures) {
      columns.push({ name: `${measure}_prev`, role: 'previous', of: measure });
      if (variationColumns) {
        columns.push({ name: `${measure}_variation`, role: 'variation', of: measure });
      }
    }
  }
  return columns;
}

// An answer of rows checked against its query, as every reader checks it (dashboard.query, the conformance, the batch
// of the packages). Throws an Error that says what to write; returns the answer. An error or capabilities answer
// passes as it is.
// - no `meta` key of contract 1 (formats, labels, comparisons, bins, time_col)
// - `columns`, a list of { name, ... }, each variation ratio or absolute, each role known, each note a text
// - a column of role previous or variation names a measure of the query (in mode named, a column of the answer)
// - in modes semantic and table, every name of the query has a column, and a time series has `date`
// - a row holds no key that `columns` does not list
// - when there are rows, a column of role variation is a key of at least one of them (else every reader would show
//   an empty variation instead of computing it from the previous value)
export function checkAnswer(spec, answer) {
  if (!isObject(answer) || 'error' in answer || 'capabilities' in answer) {
    return answer;
  }
  if (isObject(answer.meta)) {
    for (const [key, hint] of Object.entries(CONTRACT_1_META)) {
      if (Object.hasOwn(answer.meta, key)) {
        const value = answer.meta[key];
        const first = isObject(value) ? Object.keys(value)[0] ?? '' : value;
        throw new Error(`meta.${key} is contract 1: ${hint(short(first))} (contract 2).`);
      }
    }
  }
  if (!Array.isArray(answer.columns)) {
    throw new Error(NO_COLUMNS);
  }
  const named = spec?.mode === 'named';
  const names = new Set();
  for (const column of answer.columns) {
    if (!isObject(column) || typeof column.name !== 'string' || !column.name) {
      throw new Error('Each entry of "columns" is an object with a name: { "name": "revenue", "label": "Revenue" }.');
    }
    names.add(column.name);
    if (column.variation !== undefined && !isVariation(column.variation)) {
      throw new Error(`The column ${short(column.name)}: ${variationError(column.variation)}.`);
    }
    if (column.note !== undefined && (typeof column.note !== 'string' || !column.note.trim())) {
      throw new Error(`The column ${short(column.name)} has note ${short(JSON.stringify(column.note))}: a note is a text that says how the comparison was made ("date to date"), or no note at all.`);
    }
    if (column.role !== undefined && !ROLES.includes(column.role)) {
      throw new Error(`The column ${short(column.name)} has role ${JSON.stringify(column.role)}: a role is previous or variation (with of), or in mode named measure or dimension.`);
    }
    if (!named && (column.role === 'measure' || column.role === 'dimension')) {
      throw new Error(`The column ${short(column.name)} has role "${column.role}": only the answer to a query of mode named says it; the query names its measures and dimensions.`);
    }
  }
  const measures = named
    ? answer.columns.filter((column) => column.role !== 'previous' && column.role !== 'variation').map((column) => column.name)
    : list(spec?.measures);
  for (const column of answer.columns) {
    if ((column.role === 'previous' || column.role === 'variation') && !measures.includes(column.of)) {
      throw new Error(`The column ${short(column.name)} has role "${column.role}" but of names no measure of the query.`);
    }
  }
  if (!named && isObject(spec)) {
    if (hasTime(spec) && !names.has(DATE)) {
      throw new Error(`A query with date_granularity is answered with its periods in the column "${DATE}"; this answer has none.`);
    }
    const { keys, measures: queried } = queryNames(spec);
    const missing = [...keys, ...queried].filter((name) => name !== DATE && !names.has(name));
    if (missing.length) {
      throw new Error(`The answer does not describe ${missing.map(short).join(', ')} in "columns": each name of the query has a column.`);
    }
  }
  const unknown = new Set();
  for (const row of Array.isArray(answer.rows) ? answer.rows : []) {
    if (isObject(row)) {
      for (const key of Object.keys(row)) {
        if (!names.has(key)) {
          unknown.add(key);
        }
      }
    }
  }
  if (unknown.size) {
    throw new Error(`The rows hold ${Array.from(unknown).slice(0, 5).map(short).join(', ')}, which "columns" does not describe: each key of the rows has a column.`);
  }
  const rows = Array.isArray(answer.rows) ? answer.rows.filter(isObject) : [];
  if (rows.length) {
    for (const column of answer.columns) {
      if (column.role === 'variation' && !rows.some((row) => Object.hasOwn(row, column.name))) {
        throw new Error(`The column ${short(column.name)} has role "variation" but no row holds it: write its values, or leave it out and the components compute the variation from the previous value.`);
      }
    }
  }
  return answer;
}
