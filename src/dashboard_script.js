// The dashboard script: one <script type="dashboard"> per page, the same code run in the page (src/dashboard_script_dom.js) and
// by the outputs, on a server (src/outputs/dashboard_script_vm.js, QuickJS). It reads the answers already loaded with
// `dashboard`, as any script of the page, and writes the page with the standard `document`:
//
//   <div id="by-measure"></div>
//   <script type="dashboard" reads="sales">
//     const best = dashboard.rows('sales').toSorted((a, b) => b.revenue - a.revenue)[0];
//     document.getElementById('head').textContent = `${best.country} leads`;
//     document.getElementById('by-measure').innerHTML = ['revenue', 'orders'].map((measure) =>
//       `<bar-chart from="sales" measure="${measure}" by="country"></bar-chart>`).join('');
//   </script>
//
// It runs on an inert copy of the page (src/dashboard_script_run.js: what it sees and what it is refused); the page it leaves is
// checked here, then shown. Here too: the static checks of the validator, and the answer a component takes from another.
//
// Pure module: browser and Node. python/src/bi_components/outputs/_dashboard_script.py gives the messages of checkDashboardScript.
import { DATE, answerColumn } from './answer.js';
import { CONTRACT } from './capabilities.js';
import { parseFormat } from './format.js';
import { definitionOf, queryOf } from './registry.js';
import { resolveAttributes } from './view.js';

export const SCRIPT_TYPE = 'dashboard';
// How long a script may run (a server stops it then), in milliseconds
export const SCRIPT_MS = 1000;
const DATA_KINDS = ['chart', 'value', 'table', 'explore'];

export class DashboardScriptError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DashboardScriptError';
  }
}

// ---- Its code ----

export const SOURCE_NAME = 'dashboard-script.js';
// The script as one function of its scope: every name it does not declare is read there (src/dashboard_script_run.js). `with` is
// what gives a scope to names the machine has or not; the code itself is strict
export const wrap = (code) => `(function (scope) { with (scope) { (function () { 'use strict';\n${code}\n}).call(undefined); } })`;
const FIRST_LINE = 2;

// The message of a script that failed: the line is counted in the script, its first line being the one of its tag
export function failure({ name = 'Error', message = '', stack = '', line = null } = {}) {
  const at = line ?? (Number(new RegExp(`${SOURCE_NAME.replace('.', '\\.')}:(\\d+)`).exec(stack)?.[1]) || null);
  const own = at === null ? null : at - FIRST_LINE + 1;
  return new DashboardScriptError(`The dashboard script failed${own > 0 ? ` (line ${own})` : ''}: ${name === 'Error' ? '' : `${name}: `}${message}`);
}
export const tooLong = (ms) => new DashboardScriptError(`The dashboard script did not end within ${ms} ms: look for a loop that never ends.`);

// ---- What it reads ----

const scriptText = (node) => (node.children || []).map((child) => child.text ?? '').join('');
const nameOf = (node) => (node.attrs.id ? `<${node.tag} id="${node.attrs.id}">` : `<${node.tag}>`);
const isScript = (node) => node.tag === 'script' && (node.attrs.type || '').trim().toLowerCase() === SCRIPT_TYPE;
const words = (text) => (text || '').split(/[\s,]+/).filter(Boolean);

function* walk(node) {
  for (const child of node.children || []) {
    if (child.tag !== '#text') {
      yield child;
      yield* walk(child);
    }
  }
}
const defined = (node) => (node.definition !== undefined ? node.definition : definitionOf(node.tag));
const isData = (node) => DATA_KINDS.includes(defined(node)?.manifest.kind);
// A component with one answer: not one made of others (<bar-chart-grid>, <measures-explorer>)
const hasAnswer = (node) => isData(node) && !defined(node).query?.none;

// The script of a page: { node, code, reads: ids or null } or null
export function readScript(root) {
  const node = Array.from(walk(root)).find(isScript);
  return node ? { node, code: scriptText(node), reads: Object.hasOwn(node.attrs, 'reads') ? words(node.attrs.reads) : null } : null;
}

// The components whose answers the script gets: those of `reads`, else every one of the page with an id
export function readComponents(root, script) {
  const nodes = Array.from(walk(root)).filter((node) => node.attrs.id && hasAnswer(node));
  return script.reads ? script.reads.map((id) => nodes.find((node) => node.attrs.id === id)).filter(Boolean) : nodes;
}

// ---- The static checks ----

// The problems of the dashboard script and of `from`: [{ level, code, offset, tag, attribute?, message }]
export function checkDashboardScript(root) {
  const problems = [];
  const add = (code, node, attribute, message) => problems.push({ level: 'error', code, offset: node.offset ?? 0, tag: node.tag, ...(attribute ? { attribute } : {}), message });
  const nodes = Array.from(walk(root));
  const scripts = nodes.filter(isScript);
  scripts.slice(1).forEach((node) => add('dashboard-script', node, null, `Two <script type="${SCRIPT_TYPE}">: one per page. Join them in one script.`));
  for (const node of scripts.slice(0, 1)) {
    if (Object.hasOwn(node.attrs, 'src')) {
      add('dashboard-script', node, 'src', `<script type="${SCRIPT_TYPE}"> has no src: its code is written in the page.`);
    }
    for (const id of words(node.attrs.reads)) {
      const target = nodes.find((one) => one.attrs.id === id);
      if (!target) {
        add('dashboard-script', node, 'reads', `reads="${node.attrs.reads}": no component has id="${id}".`);
      }
      else if (!hasAnswer(target)) {
        add('dashboard-script', node, 'reads', `reads="${node.attrs.reads}": ${nameOf(target)} has no answer of its own to read: name a chart, a table or a key figure.`);
      }
    }
  }
  for (const node of nodes) {
    if (Object.hasOwn(node.attrs, 'from') && isData(node)) {
      add('dashboard-script', node, 'from', `from="${node.attrs.from}" on ${nameOf(node)}: only a component the dashboard script adds reuses the answer of another. Here, write its own query.`);
    }
  }
  return problems;
}

// What an ordinary script writes in the page: an element found in `document`, then changed, in the same expression or by the
// name it was given. python/src/bi_components/outputs/_dashboard_script.py has the same patterns
const FOUND = String.raw`document\s*\.\s*(?:body\b|(?:getElementById|querySelector)\s*\([^()]*\))`;
const WRITES = String.raw`\s*[?!]?\.\s*(?:(textContent|innerHTML|innerText|outerHTML)\s*\+?=(?!=)|(append|prepend|appendChild|insertBefore|insertAdjacentHTML|insertAdjacentElement|replaceChildren|replaceWith|remove)\s*\()`;
const ORDINARY = ['', 'module', 'text/javascript', 'application/javascript'];

export function writesPage(code) {
  const own = new RegExp(FOUND + WRITES).exec(code);
  if (own) {
    return own[1] || own[2];
  }
  for (const [, name] of code.matchAll(new RegExp(String.raw`(?:const|let|var)\s+(\w+)\s*=\s*${FOUND}\s*(?:;|\n|$)`, 'g'))) {
    const later = new RegExp(String.raw`(?:^|[^\w.$])${name}${WRITES}`).exec(code);
    if (later) {
      return later[1] || later[2];
    }
  }
  return null;
}

// The ordinary scripts of a page with an output that change what it shows: its outputs do not run them
export function checkOrdinaryScripts(root) {
  const nodes = Array.from(walk(root));
  if (!nodes.some((node) => node.tag.startsWith('output-'))) {
    return [];
  }
  return nodes.filter((node) => node.tag === 'script' && !('src' in node.attrs) && ORDINARY.includes((node.attrs.type || '').trim().toLowerCase()))
    .map((node) => ({ node, name: writesPage(scriptText(node)) })).filter(({ name }) => name)
    .map(({ node, name }) => ({ code: 'script-not-in-outputs', offset: node.offset ?? 0, tag: 'script', message: `This <script> changes the page (${name}): its outputs (email, Slack, Excel...) will not show that change. Write it in <script type="${SCRIPT_TYPE}">, which the page and its outputs both run.` }));
}

// Throws the first problem of a page the script cannot run in
export function assertDashboardScript(root) {
  const [problem] = checkDashboardScript(root);
  if (problem) {
    throw new DashboardScriptError(problem.message);
  }
}

// ---- The page it leaves ----

const FORBIDDEN = new Set(['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'portal', 'base', 'link', 'meta', 'template', 'noscript']);
const ADDRESSES = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'data', 'background']);
// The filters, the sources and the outputs: read before the script runs
export const READ_BEFORE = /^(source-|output-|url-state$)|-filters?$/;
// Attributes that change nothing of what a component asks
const COSMETIC = /^(data-|aria-)|^(id|class|style|hidden|title|lang|dir|role|height|label|placeholder)$/;
// The attributes that ask another query, next to the one of the answer
const OWN_QUERY = ['totals', 'subtotals', 'sparkline', 'sparkline-compare'];
const OF_THE_SOURCE = ['table', 'where', 'date-column', 'normalized', 'breakdown-limit'];
// Those that ask several queries, whatever their attributes
const SEVERAL_QUERIES = ['histogram-chart', 'leaderboard-table', 'period-table'];

const specOf = (node, { state, view }) => JSON.stringify(queryOf(defined(node), resolveAttributes(node.attrs, view || {}), state));
const ownQueries = (attrs) => JSON.stringify([OWN_QUERY.map((name) => (attrs[name] === 'false' ? null : attrs[name] ?? null)), sparkline(attrs)]);
const sparkline = (attrs) => parseFormat(attrs.format).entries.some((entry) => entry.sparkline);

// Checks the page a script leaves (a tree), against the one it was given. originalOf(node): the node of the page it is, or
// null when the script added it; original: the tree given; sources: [{ id, node }], the components it read;
// state, view: the selection. Returns Map(node -> id of the source whose answer it takes); throws the first problem
export function checkResult(root, { original, originalOf, sources, state, view }) {
  const refuse = (reason) => {
    throw new DashboardScriptError(`The dashboard script: ${reason}`);
  };
  const ids = sources.map((source) => source.id);
  const loaded = new Map(sources.map((source) => [specOf(source.node, { state, view }), source.id]).reverse());
  const taken = new Map();
  const kept = new Set();
  for (const node of walk(root)) {
    const before = originalOf(node);
    const name = nameOf(node);
    kept.add(before);
    if (!before && FORBIDDEN.has(node.tag)) {
      refuse(node.tag === 'script' ? '<script> cannot be added: no script, of any type, is added to the page. Write its code here.' : `<${node.tag}> cannot be added: it writes texts, tables, images and components.`);
    }
    const changed = Array.from(new Set([...Object.keys(node.attrs), ...Object.keys(before?.attrs || {})])).filter((attribute) => node.attrs[attribute] !== before?.attrs[attribute]);
    for (const attribute of changed) {
      const value = node.attrs[attribute] ?? '';
      if (/^on/.test(attribute) || attribute === 'srcdoc') {
        refuse(`${attribute} on ${name}: it cannot add code to the page.`);
      }
      if (ADDRESSES.has(attribute) && /^[\s\u0000-\u001f]*(javascript|vbscript|data:text)/i.test(value)) {
        refuse(`${attribute}="${value.slice(0, 60)}" on ${name} is code, not an address.`);
      }
    }
    if (READ_BEFORE.test(node.tag)) {
      if (!before) {
        refuse(`${name} cannot be added: the filters, the sources and the outputs are read before the script runs. Write it in the page.`);
      }
      const own = node.tag.startsWith('output-') ? undefined : changed.find((attribute) => !COSMETIC.test(attribute));
      if (own) {
        refuse(`${own} of ${name} cannot be changed: the filters and the sources are read before the script runs.`);
      }
      continue;
    }
    if (!isData(node)) {
      continue;
    }
    const written = changed.filter((attribute) => !COSMETIC.test(attribute));
    if (before && !written.length) {
      continue;
    }
    if (before && !Object.hasOwn(node.attrs, 'from')) {
      if (!hasAnswer(node)) {
        refuse(`${written[0]} of ${name} cannot be changed: it would ask new queries.`);
      }
      if (specOf(node, { state, view }) === specOf(before, { state, view }) && ownQueries(node.attrs) === ownQueries(before.attrs)) {
        continue;
      }
    }
    if (before && ids.includes(before.attrs.id)) {
      refuse(`${written[0]} of ${nameOf(before)} cannot be changed: the script reads its answer. Add a component with from="${before.attrs.id}".`);
    }
    const from = node.attrs.from || (Object.hasOwn(node.attrs, 'from') || !hasAnswer(node) ? null : loaded.get(specOf(node, { state, view })));
    if (!from) {
      refuse(`${name} would ask a new query. Reuse a loaded answer: from="${ids[0] || 'the-id-of-a-component'}".`);
    }
    if (!ids.includes(from)) {
      refuse(`from="${from}" on ${name}: the script loaded ${ids.join(', ') || 'no answer'}. Name one of them, or add "${from}" to reads.`);
    }
    if (!hasAnswer(node) || SEVERAL_QUERIES.includes(node.tag) || defined(node).query?.extras || defined(node).query?.answer) {
      refuse(`<${node.tag}> asks several queries: it cannot reuse one answer with from. Use a chart, a <data-table> or a <score-card>.`);
    }
    const query = OWN_QUERY.find((attribute) => Object.hasOwn(node.attrs, attribute) && node.attrs[attribute] !== 'false') || (sparkline(node.attrs) ? 'a sparkline in format' : null);
    if (query) {
      refuse(`${query} on ${name} asks another query: a component with from draws the answer of "${from}" only. Remove it.`);
    }
    const foreign = node.attrs.from && Object.keys(node.attrs).find((attribute) => OF_THE_SOURCE.includes(attribute) || attribute.startsWith('param-'));
    if (foreign) {
      refuse(`${foreign} on ${name} belongs to the query of "${from}": write it there, and remove it here.`);
    }
    taken.set(node, from);
  }
  const lost = Array.from(walk(original)).find((node) => node.tag.startsWith('output-') && !kept.has(node));
  if (lost) {
    refuse(`${nameOf(lost)} cannot be removed: the outputs are read before the script runs.`);
  }
  return taken;
}

// ---- from="id": a component drawn from the answer of another ----

const list = (value) => (Array.isArray(value) ? value : value ? [value] : []);
const keysOf = (spec) => [...list(spec.dimensions), ...(spec.mode === 'table' ? list(spec.breakdown) : [])];
const quote = (names) => names.map((name) => `"${name}"`).join(', ');

function compare(a, b) {
  const empty = (value) => value === null || value === undefined;
  if (empty(a) || empty(b)) {
    return empty(a) === empty(b) ? 0 : 'empty';
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

// The answer of a component with from: the measures and columns it asks (spec, its own query), taken in the answer of
// the source as they are, with their labels and formats, sorted and limited as it says. Nothing is ever aggregated:
// it has the same dimensions as the source. source: { id, spec, answer }
export function answerFrom(spec, source, { tag = 'bar-chart' } = {}) {
  const { id, spec: loaded, answer } = source;
  const refuse = (reason) => {
    throw new DashboardScriptError(`<${tag} from="${id}">: ${reason}`);
  };
  const measures = list(spec.measures);
  const missing = measures.filter((name) => !list(loaded.measures).includes(name));
  if (missing.length) {
    refuse(`"${id}" did not load the measure ${quote(missing)}. Add it there: measure="${[...list(loaded.measures), ...missing].join(', ')}".`);
  }
  const keys = keysOf(spec);
  const sourceKeys = keysOf(loaded);
  const unknown = keys.filter((name) => !sourceKeys.includes(name));
  if (unknown.length) {
    refuse(`"${id}" did not load the dimension ${quote(unknown)}. Add it there: by="${[...sourceKeys, ...unknown].join(', ')}".`);
  }
  const left = sourceKeys.filter((name) => !keys.includes(name));
  if (left.length) {
    refuse(`"${id}" is loaded by ${quote(sourceKeys)}, and ${quote(left)} is left out here. An answer is never added up again: use the same dimensions, or load a component by ${quote(keys)}.`);
  }
  const [grain, sourceGrain] = [spec.date_granularity || null, loaded.date_granularity || null];
  if (grain !== sourceGrain) {
    refuse(sourceGrain ? `"${id}" is loaded with time="${sourceGrain}": write time="${sourceGrain}" here too.` : `"${id}" did not load its periods. Add time="${grain}" there.`);
  }
  const attributes = list(spec.attributes);
  const undescribed = attributes.filter((name) => !list(loaded.attributes).includes(name));
  if (undescribed.length) {
    refuse(`"${id}" did not load the attribute ${quote(undescribed)}. Add it to attributes there.`);
  }
  const dropped = loaded.mode === 'table' ? list(loaded.attributes).filter((name) => !attributes.includes(name)) : [];
  if (dropped.length) {
    refuse(`"${id}" is loaded with attributes ${quote(dropped)}, which cut its rows: write them here too.`);
  }
  const compared = spec.period_comparison_method || null;
  if (compared && compared !== (loaded.period_comparison_method || null)) {
    refuse(`"${id}" did not load this comparison. Write the same compare there.`);
  }
  if (spec.bins && JSON.stringify(spec.bins) !== JSON.stringify(loaded.bins)) {
    refuse(`"${id}" did not load these bins.`);
  }
  const names = [...(grain ? [DATE] : []), ...keys, ...attributes, ...measures];
  const columns = list(answer.columns).filter((column) => names.includes(column.name) || (compared && ['previous', 'variation'].includes(column.role) && measures.includes(column.of)));
  const order = spec.sort_by || (grain ? DATE : null);
  if (order && !answerColumn(answer, order)) {
    refuse(`sort-by="${order}": "${id}" did not load it.`);
  }
  let rows = Array.from(answer.rows || []);
  if (order) {
    const direction = spec.sort_by && spec.sort_ascending === false ? -1 : 1;
    rows.sort((a, b) => {
      const result = compare(a[order], b[order]);
      return result === 'empty' ? (a[order] === null || a[order] === undefined ? 1 : -1) : result * direction;
    });
  }
  if (spec.limit) {
    rows = rows.slice(0, spec.limit);
  }
  return {
    contract: answer.contract ?? CONTRACT,
    columns: names.map((name) => columns.find((column) => column.name === name)).concat(columns.filter((column) => !names.includes(column.name))).filter(Boolean),
    rows: rows.map((row) => Object.fromEntries(columns.filter((column) => Object.hasOwn(row, column.name)).map((column) => [column.name, row[column.name]]))),
    meta: answer.meta || {},
  };
}
