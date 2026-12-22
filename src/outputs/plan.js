// The plan of the outputs of a document: the frozen selection (every filter at its default, "today" the day of the
// render) and the queries each output needs, each once, with its key. A host runs them with its own credentials,
// then render.js writes the outputs from the answers. Pure module, browser and Node.
//
//   const plan = await planOutputs(html, { today: '2026-12-14', timezone: 'Europe/Paris', outputs: ['email'] });
//   // { as_of, today, timezone, state, selection, complete, queries: [{ key, spec, components }], outputs }
import { withViewDefaults } from './view_defaults.js';
import { splitList } from '../query_spec.js';
import { presetRange } from '../periods.js';
import { previousQuery } from '../components/previous_query.js';
import { parseTree, elements } from './tree.js';
import { readOutputs, selection, selected } from './select.js';
import { FILTER_TAGS, definitionAt, isData, partsOf, scopeDocument, verdictOf } from './kinds.js';
import { queryKey } from './key.js';
import { queryOf } from '../registry.js';
import { isKeyFigure } from '../verdicts.js';
import '../components/index.js';
import { todayIn } from './text.js';
import { applyDashboardScript, scriptPage } from './dashboard_script.js';
import { checkAnswersFile } from './answers_file.js';
import { STATIC_TAG, attributeProblem, staticAnswer } from '../static_data.js';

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

// The rows written in the page (<static-data>) a component reads: { name, text }, or null
function writtenRows(node) {
  const name = (node.attrs?.table || '').trim();
  let root = node;
  while (root.parent) {
    root = root.parent;
  }
  const written = name ? Array.from(elements(root)).find((one) => one.tag === STATIC_TAG && (one.attrs.name || '').trim() === name) : null;
  return written ? { name, text: written.children.map((child) => child.text ?? '').join('') } : null;
}

// What answers the queries of a component that reads rows written in the page: (spec) -> its answer, or { error }. null
// for a component that asks the engine
export function rowsOfPage(node) {
  const written = writtenRows(node);
  return written && ((spec) => {
    try {
      const refused = attributeProblem(node.tag, node.attrs);
      return refused ? { error: refused.message } : staticAnswer(written.name, written.text, spec);
    }
    catch (error) {
      return { error: error.message };
    }
  });
}

// The queries of a component with the frozen state: [{ role, spec }]. role: main, then the other queries of its
// definition (outputs.queries: the totals of a <data-table totals>, the period compared of a key figure with table),
// or one per part (outputs.parts: a <bar-chart> per dimension of a <bar-chart-grid>), each with its tag and attributes.
export function componentQueries(node, given) {
  // (rows written in the page follow no filter and no period)
  const state = writtenRows(node) ? { ...given, filters: {}, dateRange: null } : given;
  const definition = definitionAt(node);
  if (!definition) {
    return [];
  }
  const attrs = { ...node.attrs };
  const parts = partsOf(node);
  if (parts) {
    return parts.map((part) => ({ role: part.role, spec: componentQueries({ tag: part.tag, attrs: part.attrs }, state)[0].spec, tag: part.tag, attrs: part.attrs }));
  }
  // A component written as a definition (src/registry.js): its query, as in the page
  const spec = queryOf(definition, attrs, state);
  // A key figure asks the period compared beside it, with table and compare
  const others = definition.outputs?.queries ?? (isKeyFigure(definition) ? previousQuery : null);
  const more = others ? others(spec, attrs, state) : {};
  return [{ role: 'main', spec }, ...Object.entries(more).filter(([, one]) => one).map(([role, one]) => ({ role, spec: one }))];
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
  return Array.from(selected(nodes, output)).filter((node) => isData(node) && verdictOf(node, output.kind)?.level !== 'refused');
}

// The plan of a document: { as_of, today, timezone, state, selection, complete, queries, outputs }. Each query says its
// contract, as every query: its key changes with it.
// answers: the answers file of the plan before. The queries are those it does not have yet. complete: once they are
// answered, the outputs can be rendered. False while the dashboard script asks queries: plan again with the answers.
// runScript(code, input), validate(html): as for renderOutputs
// bundle, defined: the components of a bundle of your own, and of the scripts of the document (scopeDocument
// of kinds.js): a component of the library the bundle does not hold is asked nothing
export async function planOutputs(html, { today, timezone = 'UTC', outputs: asked, answers: known = null, lang, bundle = null, defined = null, runScript, validate } = {}) {
  if (known) {
    checkAnswersFile(known);
  }
  const given = typeof html === 'string' ? parseTree(html) : html;
  const page = scriptPage(given);
  const written = scopeDocument(withViewDefaults(given), { bundle, defined });
  const day = today || known?.as_of || todayIn(timezone);
  if (!DATE.test(day)) {
    throw new Error(`today is a day, YYYY-MM-DD: got "${day}"`);
  }
  const { state, selection: said } = frozenState(written, { today: day });
  const [answers, errors] = [known?.answers || {}, known?.errors || {}];
  const script = await applyDashboardScript(written, { page, answers, errors, state, today: day, lang: lang || languageOf(written), run: runScript, validate, scope: { bundle, defined } });
  const root = script.root || written;
  const ref = componentRef(root);
  const queries = new Map();
  const ask = (name, { key, spec }, keys) => {
    if (!queries.has(key)) {
      queries.set(key, { key, spec, components: [] });
    }
    const entry = queries.get(key);
    if (!entry.components.includes(name)) {
      entry.components.push(name);
    }
    if (!keys.includes(key)) {
      keys.push(key);
    }
  };
  const outputs = askedOutputs(readOutputs(root), asked).map((output) => {
    const keys = [];
    script.asked.forEach((query) => ask('dashboard script', query, keys));
    for (const node of script.root ? outputComponents(root, output).filter((one) => !writtenRows(one)) : []) {
      for (const { spec } of componentQueries(node, state)) {
        ask(ref(node), { key: queryKey(spec), spec }, keys);
      }
    }
    return { id: output.id, kind: output.kind, name: output.name, queries: keys };
  });
  return { as_of: day, today: day, timezone, state, selection: said, complete: Boolean(script.root), queries: Array.from(queries.values()).filter(({ key }) => !answers[key] && !errors[key]), outputs };
}

// The language of a document
export const languageOf = (root) => root.children.find((node) => node.tag === 'html')?.attrs.lang || 'en';
