// What the viewer sees, as a short text for a model: the selection, then the first rows of each answer.
//
//   describeView(dashboard.state, answers)
//
// `answers` are the queries the Host answered, with their answer: [{ spec, rows }], the latest of each.
// Pure: no DOM, it runs in the browser and in Node. Built from what the Host holds (its state and the answers
// it gave), never from what the frame says: a script of the dashboard cannot write in the model's context.
// The values come from the database, so text in the data reaches the model, as in any tool result.

const MAX_LENGTH = 4000;
const MAX_ROWS = 10;
const MAX_VALUE = 80;

// One value on one line, clipped: no line break nor control character from the data.
function plain(value) {
  if (value === null || value === undefined) {
    return 'null';
  }
  const text = typeof value === 'number' ? String(Math.round(value * 1000) / 1000) : typeof value === 'object' ? JSON.stringify(value) : String(value);
  const clean = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ');
  return clean.length > MAX_VALUE ? `${clean.slice(0, MAX_VALUE - 1)}…` : clean;
}

const list = (value) => [].concat(value ?? []).map(plain).join(', ');

function selection({ filters = {}, dateRange = null, options = {} } = {}) {
  const parts = Object.entries(filters || {})
    .filter(([, value]) => value !== null && value !== undefined && !(Array.isArray(value) && !value.length))
    .map(([dimension, value]) => `${plain(dimension)} = ${list(value)}`);
  const lines = [`Filters: ${parts.length ? parts.join('; ') : 'none'}.`];
  if (Array.isArray(dateRange) && dateRange.length === 2) {
    lines.push(`Period: ${plain(dateRange[0])} to ${plain(dateRange[1])}.`);
  }
  const chosen = Object.entries(options || {}).map(([name, value]) => `${plain(name)} = ${plain(value)}`);
  if (chosen.length) {
    lines.push(`Options: ${chosen.join('; ')}.`);
  }
  return lines;
}

// "sum(revenue) by country", "revenue, orders by month", "values of channel"
function heading(spec = {}) {
  const measures = [].concat(spec.measures ?? []);
  const by = [...[].concat(spec.dimensions ?? []), ...(spec.date_granularity ? [spec.date_granularity] : []), ...(spec.breakdown ? [spec.breakdown] : [])];
  if (spec.mode === 'named') {
    return `query ${plain(spec.name)}`;
  }
  const table = spec.table ? ` (table ${plain(spec.table)})` : '';
  if (!measures.length) {
    return by.length ? `values of ${list(by)}${table}` : 'a query';
  }
  return `${list(measures)}${by.length ? ` by ${list(by)}` : ''}${table}`;
}

function rowLine(row) {
  return Object.entries(row || {}).map(([column, value]) => `${plain(column)}: ${plain(value)}`).join(' | ');
}

// state: { filters, dateRange, options }, as the Host holds it
// answers: [{ spec, rows }] or a Map of them
// options: { maxLength (4000), maxRows (10) }
export function describeView(state = {}, answers = [], { maxLength = MAX_LENGTH, maxRows = MAX_ROWS } = {}) {
  const lines = ['What the viewer sees in the dashboard.', ...selection(state)];
  const shown = Array.from(answers instanceof Map ? answers.values() : answers).filter((answer) => answer && Array.isArray(answer.rows));
  shown.forEach(({ spec, rows }, index) => {
    lines.push(`${index + 1}. ${heading(spec)}: ${rows.length} row${rows.length === 1 ? '' : 's'}${rows.length > maxRows ? `, the first ${maxRows}` : ''}`);
    rows.slice(0, maxRows).forEach((row) => lines.push(`   ${rowLine(row)}`));
  });
  if (!shown.length) {
    lines.push('No figure is shown yet.');
  }
  const text = lines.join('\n');
  if (text.length <= maxLength) {
    return text;
  }
  const end = '\n(cut: the text has a bound)';
  return text.slice(0, Math.max(0, maxLength - end.length)).replace(/\n[^\n]*$/, '') + end;
}
