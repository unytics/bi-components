// The plan of the outputs of a document: the frozen selection (every filter at its default, "today" the day of the
// render) and the queries each output needs, each once, with its key. A host runs them with its own credentials,
// then render.js writes the outputs from the answers. Pure module, browser and Node.
//
//   const plan = planOutputs(html, { today: '2026-12-14', timezone: 'Europe/Paris', outputs: ['email'] });
//   // { as_of, today, timezone, state, selection, queries: [{ key, spec, components }], outputs }
import { withViewDefaults } from './view_defaults.js';
import { buildQuerySpec, splitList, comparisonMethod } from '../query_spec.js';
import { presetRange, previousRange } from '../periods.js';
import { chartQuery } from '../components/chart_shapes.js';
import { totalsSpec } from '../components/table_helpers.js';
import { parseTree, elements } from './tree.js';
import { readOutputs, selection, selected } from './select.js';
import { FILTER_TAGS, isChart, isData, isFigure, verdictOf } from './kinds.js';
import { queryKey } from './key.js';
import { definitionOf, queryOf } from '../registry.js';
import '../components/definitions.js';
import { todayIn } from './text.js';

const OPTIONS_OF_THE_PAGE = ['date_granularity', 'period_comparison_method'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const labelOf = (node, name) => {
  const label = node.attrs.label;
  if (label !== undefined && label.trim()) {
    return label.trim();
  }
  const text = String(name ?? '').replace(/[_-]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// The state of the page at its defaults, and what a reader is told of it:
// { state: { filters, dateRange, options }, selection: [{ kind: 'period', range } | { kind, label, values }] }
export function frozenState(root, { today }) {
  const state = { filters: {}, dateRange: null, options: {} };
  const said = [];
  for (const node of elements(root)) {
    if (!FILTER_TAGS.includes(node.tag)) {
      continue;
    }
    const text = (node.attrs.default ?? '').trim();
    if (!text) {
      continue;
    }
    if (node.tag === 'period-filter') {
      if (state.dateRange) {
        continue;
      }
      const dates = splitList(text);
      const range = dates.length === 2 && dates.every((date) => DATE.test(date)) ? dates : presetRange(text, (node.attrs.max || '').trim() || today);
      if (range) {
        state.dateRange = [String(range[0]), String(range[1])];
        said.push({ kind: 'period', range: state.dateRange, preset: dates.length === 2 ? null : text });
      }
      continue;
    }
    if (node.tag === 'option-filter') {
      const option = (node.attrs.option || '').trim();
      if (!option) {
        continue;
      }
      state.options[option] = text === 'true' ? true : text === 'false' ? false : text;
      if (!OPTIONS_OF_THE_PAGE.includes(option)) {
        said.push({ kind: 'option', label: labelOf(node, option), values: [text] });
      }
      continue;
    }
    const dimension = (node.attrs.dimension || '').trim();
    if (!dimension) {
      continue;
    }
    const type = (node.attrs.type || '').trim();
    let value;
    if (type === 'text') {
      value = { contains: text };
    }
    else if (type === 'range') {
      const ends = text.split(',').map((end) => (end.trim() === '' ? null : Number(end.trim())));
      value = ends.length === 2 && ends.every((end) => end === null || Number.isFinite(end)) && ends.some((end) => end !== null) ? { between: ends } : null;
    }
    else {
      const values = splitList(text);
      value = values.length > 1 ? values : values[0] ?? null;
    }
    if (value !== null && value !== undefined) {
      state.filters[dimension] = value;
      const shown = value.contains !== undefined ? [`“${value.contains}”`] : value.between ? [`${value.between[0] ?? '…'} – ${value.between[1] ?? '…'}`] : [].concat(value);
      said.push({ kind: 'filter', label: labelOf(node, dimension), values: shown.map(String) });
    }
  }
  return { state, selection: said };
}

const present = (attrs, name) => Object.hasOwn(attrs, name) && attrs[name] !== null;
const firstMeasure = (attrs) => splitList(attrs.measure)[0] || null;
const firstBy = (attrs) => splitList(attrs.by)[0] || null;

// How each tag builds its query, as its component does (src/components/): several measures or one, its default order
const QUERY_SETTINGS = {
  'bar-chart': (attrs) => ({ multi: true, defaultSort: present(attrs, 'horizontal') && attrs.horizontal !== 'false' ? { sort_by: firstMeasure(attrs), sort_ascending: false } : { sort_by: attrs.by || null, sort_ascending: true }, excludeBreakdownFilter: true }),
  'line-chart': (attrs) => ({ multi: true, defaultSort: { sort_by: attrs.by || null, sort_ascending: true }, excludeBreakdownFilter: true }),
  'area-chart': (attrs) => ({ multi: true, defaultSort: { sort_by: attrs.by || null, sort_ascending: true }, excludeBreakdownFilter: true }),
  'pie-chart': (attrs) => ({ multi: false, defaultSort: { sort_by: attrs.measure, sort_ascending: false }, excludeBreakdownFilter: true }),
  'doughnut-chart': (attrs) => ({ multi: false, defaultSort: { sort_by: attrs.by || null, sort_ascending: true }, excludeBreakdownFilter: true }),
  'scatter-chart': (attrs) => ({ multi: true, defaultSort: { sort_by: firstMeasure(attrs), sort_ascending: false }, excludeBreakdownFilter: true }),
  'histogram-chart': (attrs) => ({ multi: false, defaultSort: { sort_by: attrs.by || null, sort_ascending: true }, excludeBreakdownFilter: true }),
  'waterfall-chart': (attrs) => ({ multi: true, defaultSort: { sort_by: firstBy(attrs), sort_ascending: true }, excludeBreakdownFilter: true }),
  'bi-value': () => ({ multi: false }),
  'data-table': () => ({ multi: true, defaultBreakdownLimit: 12 }),
};

// The queries of a component with the frozen state: [{ role, spec }]. role: main, totals (a <data-table totals>),
// previous (a <score-card compare> or a <bi-value compare> with table), or one per dimension of a <bar-chart-grid>.
export function componentQueries(node, state) {
  const attrs = { ...node.attrs };
  if (node.tag === 'bar-chart-grid') {
    const forwarded = Object.fromEntries(Object.entries(attrs).filter(([name]) => ['table', 'measure', 'where', 'date-column', 'compare', 'format'].includes(name) || name.startsWith('param-')));
    return splitList(attrs.by).map((dimension) => {
      const chart = { ...forwarded, by: dimension, ...(present(attrs, 'sort-by') ? { 'sort-by': attrs['sort-by'] } : {}), ...(present(attrs, 'limit') ? { limit: attrs.limit } : {}) };
      if (present(attrs, 'horizontal') && attrs.horizontal !== 'false') {
        chart.horizontal = '';
      }
      if (present(attrs, 'table')) {
        chart.normalized = '';
      }
      return { role: `by:${dimension}`, spec: componentQueries({ tag: 'bar-chart', attrs: chart }, state)[0].spec, attrs: chart };
    });
  }
  // A component written as a definition (src/registry.js): its query, as in the page
  const definition = definitionOf(node.tag);
  const settings = !definition && QUERY_SETTINGS[node.tag]?.(attrs);
  if (!definition && !settings) {
    return [];
  }
  let spec = definition ? queryOf(definition, attrs, state, { check: false }) : buildQuerySpec(attrs, state, {
    multi: settings.multi,
    defaultSort: settings.defaultSort || {},
    excludeBreakdownFilter: Boolean(settings.excludeBreakdownFilter),
    ...(settings.defaultBreakdownLimit ? { defaultBreakdownLimit: settings.defaultBreakdownLimit } : {}),
  });
  if (['bar-chart', 'line-chart', 'area-chart', 'pie-chart', 'doughnut-chart'].includes(node.tag)) {
    const tooltip = splitList(attrs.tooltip);
    spec = { ...spec, measures: [...spec.measures, ...tooltip.filter((measure, k) => !spec.measures.includes(measure) && tooltip.indexOf(measure) === k)] };
  }
  else if (!definition && isChart(node.tag)) {
    spec = chartQuery(node.tag, spec, attrs);
  }
  const queries = [{ role: 'main', spec }];
  if (node.tag === 'data-table' && present(attrs, 'totals') && attrs.totals !== 'false') {
    const totals = totalsSpec(spec);
    if (totals) {
      queries.push({ role: 'totals', spec: totals });
    }
  }
  if (isFigure(node.tag) && spec.mode === 'table' && present(attrs, 'compare')) {
    let method = null;
    try {
      method = comparisonMethod(attrs.compare, state.options?.period_comparison_method);
    }
    catch {
      method = null;
    }
    const range = method && spec.date_range ? previousRange(spec.date_range, method) : null;
    if (range) {
      queries.push({ role: 'previous', spec: { ...spec, date_range: range } });
    }
  }
  return queries;
}

// The name of a component in a plan: #id, else its tag and its rank among the tags of that name ("bar-chart:2")
export function componentRef(root) {
  const counts = {};
  const names = new Map();
  for (const node of elements(root)) {
    counts[node.tag] = (counts[node.tag] || 0) + 1;
    names.set(node, node.attrs.id ? `#${node.attrs.id}` : `${node.tag}:${counts[node.tag]}`);
  }
  return (node) => names.get(node);
}

// The outputs asked: their ids or kinds ("email", "#data", "data"); all of them when none is asked
export function askedOutputs(outputs, asked) {
  const wanted = [].concat(asked ?? []).map((word) => String(word).replace(/^#/, '').trim()).filter(Boolean);
  if (!wanted.length) {
    return outputs;
  }
  const found = outputs.filter((output) => wanted.includes(output.id) || wanted.includes(output.kind));
  const unknown = wanted.filter((word) => !outputs.some((output) => output.id === word || output.kind === word));
  if (unknown.length) {
    throw new Error(`The document has no output ${unknown.map((word) => `"${word}"`).join(', ')}: it has ${outputs.map((output) => (output.id ? `#${output.id}` : output.kind)).join(', ') || 'none'}.`);
  }
  return found;
}

// The data components an output takes, in document order
export function outputComponents(root, output) {
  const { nodes } = selection(root, output);
  return Array.from(selected(nodes, output)).filter((node) => isData(node.tag) && verdictOf(node, output.kind)?.level !== 'refused');
}

// The plan of a document: { as_of, today, timezone, state, selection, queries, outputs }. Each query says its
// contract, as every query: its key changes with it.
export function planOutputs(html, { today, timezone = 'UTC', outputs: asked } = {}) {
  const root = withViewDefaults(typeof html === 'string' ? parseTree(html) : html);
  const day = today || todayIn(timezone);
  if (!DATE.test(day)) {
    throw new Error(`today is a day, YYYY-MM-DD: got "${day}"`);
  }
  const { state, selection: said } = frozenState(root, { today: day });
  const ref = componentRef(root);
  const queries = new Map();
  const outputs = askedOutputs(readOutputs(root), asked).map((output) => {
    const keys = [];
    for (const node of outputComponents(root, output)) {
      for (const { spec } of componentQueries(node, state)) {
        const key = queryKey(spec);
        if (!queries.has(key)) {
          queries.set(key, { key, spec, components: [] });
        }
        const entry = queries.get(key);
        if (!entry.components.includes(ref(node))) {
          entry.components.push(ref(node));
        }
        if (!keys.includes(key)) {
          keys.push(key);
        }
      }
    }
    return { id: output.id, kind: output.kind, name: output.name, queries: keys };
  });
  return { as_of: day, today: day, timezone, state, selection: said, queries: Array.from(queries.values()), outputs };
}
