// Observability: the events a Host (`onEvent` of embedDashboard) and a <source-api> page (`bic:event`) give
// the application, to log them. See docs/reference/evals.md (Observability).
//
//   { type: 'query', time: '2026-12-08T09:15:02.120Z', dashboard: 'sales-42', mode: 'semantic',
//     measures: ['revenue'], dimensions: ['region'], filters: ['store_code'], row_count: 12, duration_ms: 84 }
//
// An event never holds data: no rows, no value of a filter. A query is described by its names only (measures,
// dimensions, the dimensions it filters on), which is what an evaluation case needs. The same fields are written
// by `engine.answer(on_event=...)` of the Python package.

// What a query asked, by its names. `spec` may be untrusted (a refused query): only short texts are kept.
const MAX_NAMES = 50;
const MAX_NAME = 200;

const text = (value) => (typeof value === 'string' && value ? value.slice(0, MAX_NAME) : null);
const list = (value) => (Array.isArray(value) ? value.filter((name) => typeof name === 'string').slice(0, MAX_NAMES).map(text).filter(Boolean) : []);

export function describeQuery(spec) {
  if (typeof spec === 'string') {
    return { mode: 'named', name: text(spec) };  // dashboard.query('region_profile')
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return { mode: null };
  }
  const mode = ['semantic', 'table', 'named'].includes(spec.mode) ? spec.mode : null;
  const described = { mode };
  if (mode === 'named') {
    described.name = text(spec.name);
  }
  if (mode === 'table') {
    described.table = text(spec.table);
  }
  if (mode !== 'named') {
    described.measures = list(spec.measures);
    described.dimensions = [...list(spec.dimensions), ...(text(spec.breakdown) ? [text(spec.breakdown)] : [])];
  }
  // Which dimensions are filtered, not on which values: a value is a store, a customer, an amount
  const filters = spec.filters && typeof spec.filters === 'object' && !Array.isArray(spec.filters) ? Object.keys(spec.filters).slice(0, MAX_NAMES).map(text).filter(Boolean) : [];
  if (filters.length) {
    described.filters = filters;
  }
  const granularity = text(spec.date_granularity);
  if (granularity) {
    described.granularity = granularity;
  }
  const compare = text(spec.period_comparison_method);
  if (compare) {
    described.compare = compare;
  }
  if (Array.isArray(spec.date_range) && spec.date_range.length === 2 && spec.date_range.every((date) => typeof date === 'string' && date.length <= 30)) {
    described.date_range = [...spec.date_range];
  }
  return described;
}

// Calls `onEvent` with { type, time, dashboard, ...fields }. Whatever `onEvent` does (throw, reject, return
// anything), the dashboard goes on: an error is written to the console, never thrown.
export function emitEvent(onEvent, dashboard, type, fields = {}) {
  if (typeof onEvent !== 'function') {
    return;
  }
  try {
    const result = onEvent({ type, time: new Date().toISOString(), dashboard: dashboard ?? null, ...fields });
    if (typeof result?.catch === 'function') {
      result.catch((error) => console.error('onEvent failed:', error));
    }
  }
  catch (error) {
    console.error('onEvent failed:', error);
  }
}

// Milliseconds, rounded: a duration in a log, not a benchmark
export const clock = () => globalThis.performance?.now?.() ?? Date.now();
export const since = (start) => Math.round(clock() - start);
