// The selection on a dimension as a list of values the viewer checks or excludes, the way <leaderboard-table> and
// <active-filters> work (inspired by the Explore dashboards of Rill, re-implemented here):
//
// - a click on a value adds it to the filter of its dimension or takes it out; Ctrl / Cmd + click keeps only it;
// - "Exclude" turns the filter around: the checked values are taken out. The filter then holds the values kept, and
//   the dimension is named in the view value `exclude` (src/view.js: v.exclude=country in the address), so that
//   every component shows the values left out as excluded, not the ones kept as checked.
//
// The filters of the page have no "not in" condition (src/query_spec.js): an exclusion is written as the values kept,
// read from the data (MAX_VALUES at most).
import { selectedValues, splitList } from './query_spec.js';
import { excludeFilter, MAX_VALUES, toggled } from './components/explorer_model.js';

export const EXCLUDE = 'exclude';

// The dimensions in exclude mode: the view value `exclude`, "country, channel"
export const excludedDimensions = (view = {}) => splitList(typeof view?.[EXCLUDE] === 'string' ? view[EXCLUDE] : '');

// { mode: 'include' | 'exclude', values: [texts] }: the values checked, or in exclude mode the values kept
export function selectionOf(filters, view, dimension) {
  const filter = filters?.[dimension];
  const values = selectedValues(filter).map(String);
  return { mode: excludedDimensions(view).includes(dimension) ? 'exclude' : 'include', values };
}

// How a row of a dimension reads: checked (in the filter, include mode), excluded (out of the filter), or neither
export function rowState(selection, value) {
  const listed = selection.values.includes(String(value));
  if (selection.mode === 'exclude') {
    return { checked: false, excluded: selection.values.length > 0 && !listed };
  }
  return { checked: listed, excluded: selection.values.length > 0 && !listed };
}

const setExcluded = (dashboard, dimension, on) => {
  const view = dashboard.filters.getView();
  const names = excludedDimensions(view).filter((name) => name !== dimension);
  const next = on ? [...names, dimension] : names;
  dashboard.filters.setView(EXCLUDE, next.length ? next.join(', ') : null);
};

const asFilter = (values) => (values.length > 1 ? values : values[0] ?? null);

// A click on a value. In exclude mode, the value is taken out of the values kept, or put back.
export function toggleValue(dashboard, dimension, value, { only = false } = {}) {
  const filters = dashboard.filters;
  const current = [].concat(filters.get(dimension) ?? []).filter((one) => typeof one !== 'object');
  const selection = selectionOf(filters.getAll(), filters.getView(), dimension);
  if (selection.mode === 'exclude' && current.length) {
    const kept = current.some((one) => String(one) === String(value)) ? current.filter((one) => String(one) !== String(value)) : [...current, value];
    filters.set(dimension, asFilter(kept));
    return;
  }
  setExcluded(dashboard, dimension, false);
  filters.set(dimension, asFilter(toggled(current, value, { only })));
}

// Every value of a dimension, on the whole data: an exclusion is written from them
async function valuesOf(dashboard, dimension, { measure = null, table = null } = {}) {
  const spec = {
    ...(table ? { table, mode: 'table' } : {}),
    measures: measure ? [measure] : [],
    dimensions: [dimension],
    filters: {},
    date_range: null,
    sort_by: dimension,
    sort_ascending: true,
    limit: MAX_VALUES + 1,
  };
  const { rows } = await dashboard.query(spec, { key: `selection:values:${dimension}` });
  if (rows.length > MAX_VALUES) {
    throw new RangeError(`more than ${MAX_VALUES} values: an exclusion cannot be written as the values kept`);
  }
  return rows.map((row) => row[dimension]);
}

// Include <-> exclude: the checked values become the excluded ones (the filter holds the others), and back
export async function switchMode(dashboard, dimension, options = {}) {
  const filters = dashboard.filters;
  const selection = selectionOf(filters.getAll(), filters.getView(), dimension);
  const values = await valuesOf(dashboard, dimension, options);
  const listed = new Set(selection.values);
  // The values that become checked (back to include), or that are kept (to exclude)
  const others = values.filter((value) => !listed.has(String(value)));
  if (selection.mode === 'exclude') {
    setExcluded(dashboard, dimension, false);
    filters.set(dimension, selection.values.length ? asFilter(others) : null);
    return;
  }
  setExcluded(dashboard, dimension, true);
  const excluded = values.filter((value) => listed.has(String(value)));
  const kept = excludeFilter(values, excluded);
  filters.set(dimension, kept === null ? null : asFilter(kept));
}

// Every value given (the rows shown) checked, in include mode
export function selectAll(dashboard, dimension, values) {
  const current = [].concat(dashboard.filters.get(dimension) ?? []).filter((one) => typeof one !== 'object');
  const all = [...current, ...values.filter((value) => !current.some((one) => String(one) === String(value)))];
  setExcluded(dashboard, dimension, false);
  dashboard.filters.set(dimension, asFilter(all));
}

// The filter of a dimension removed, its exclusion too
export function removeFilter(dashboard, dimension) {
  setExcluded(dashboard, dimension, false);
  dashboard.filters.set(dimension, null);
}

export function clearFilters(dashboard) {
  dashboard.filters.setView(EXCLUDE, null);
  dashboard.filters.clear();
}
