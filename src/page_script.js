// The page script: one <script type="text/bi-page"> per page, the same code run in the page (src/page_script_dom.js) and
// by the outputs, on a server (src/outputs/page_script_vm.js, QuickJS). It reads the answers already loaded and writes
// the page through one frozen object, `page`:
//
//   <script-slot id="by-measure"></script-slot>
//   <script type="text/bi-page" reads="sales">
//     const best = page.rows('sales').toSorted((a, b) => b.revenue - a.revenue)[0];
//     page.text('head', `${best.country} leads`);
//     page.fill('by-measure', ['revenue', 'orders'].map((measure) =>
//       `<bar-chart from="sales" measure="${measure}" by="country"></bar-chart>`).join(''));
//   </script>
//
// It writes nothing itself: it returns its operations, [{ op, id, value }], applied to the original page, by the DOM or on
// the tree of the outputs. What depends on the machine or on the moment (the clock, chance, the locale, the network)
// is masked on both sides: two runs on the same answers give the same page.
//
// Pure module: browser and Node. python/src/bi_components/outputs/_page_script.py gives the messages of checkPageScript.
import { DATE, answerColumn } from './answer.js';
import { CONTRACT } from './capabilities.js';
import { parseFormat } from './format.js';
import { definitionOf } from './registry.js';
import { isSafeLink } from './components/table_helpers.js';

export const SCRIPT_TYPE = 'text/bi-page';
export const SLOT = 'script-slot';
// How long a script may run (a server stops it then), in milliseconds
export const SCRIPT_MS = 1000;

// What a slot may hold, next to the data components
const SLOT_TAGS = new Set(['section', 'div', 'article', 'header', 'footer', 'aside', 'details', 'blockquote', 'p', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'strong', 'b', 'em', 'i', 'code', 'span', 'small', 'sup', 'sub', 'a', 'br', 'hr', 'pre', 'figure', 'figcaption', 'summary', 'bi-row', 'tab-group', 'bi-markdown']);
const DATA_KINDS = ['chart', 'value', 'table', 'explore'];
const TITLE_TAGS = /^output-/;

export class PageScriptError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PageScriptError';
  }
}

// ---- The code both sides run ----

// The names of plain JavaScript a script keeps; every other global (document, fetch, process, Intl...) is undefined
export const ALLOWED = ['Object', 'Array', 'String', 'Number', 'Boolean', 'Symbol', 'BigInt', 'Map', 'Set', 'WeakMap', 'WeakSet', 'JSON', 'Math', 'Date', 'RegExp', 'Error',
  'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'Promise', 'Reflect', 'Proxy', 'Infinity', 'NaN', 'undefined', 'isNaN', 'isFinite', 'parseInt', 'parseFloat',
  'encodeURIComponent', 'decodeURIComponent'];

// What a script writes with, the names of its operations, said here and in BEFORE only: { op, id, value }
export const callOf = (op, id = null, rest = '') => `page.${op}${id === null ? '' : `("${id}"${rest})`}`;

const BEFORE = (names) => `(function (__input, __format, __Date, __Math, ${names.join(', ')}) { return (function () { 'use strict';
const __ops = [];
const __in = JSON.parse(__input);
const __no = (name, instead) => () => { throw new Error(name + ' is not available in a page script: use ' + instead); };
const __date = function Date(...args) { if (!args.length || !new.target) { __no('new Date()', 'page.date')(); } return Reflect.construct(__Date, args); };
__date.UTC = __Date.UTC; __date.parse = __Date.parse; __date.now = __no('Date.now()', 'page.date'); __date.prototype = __Date.prototype;
const __math = Object.create(null, Object.fromEntries(Reflect.ownKeys(__Math).filter((key) => typeof key === 'string').map((key) => [key, { value: key === 'random' ? __no('Math.random()', 'page.random()') : __Math[key] }])));
let __seed = 0; for (const char of __in.date) { __seed = (Math.imul(__seed, 31) + char.charCodeAt(0)) | 0; }
const __op = (op, id, value) => { if (typeof id !== 'string' || !id) { throw new TypeError('page.' + op + '(id): the id of an element, as a text'); } __ops.push({ op, id, value }); };
const page = Object.freeze({
  date: __in.date, lang: __in.lang,
  rows: (id) => { if (!Object.hasOwn(__in.rows, id)) { throw new Error('page.rows("' + id + '"): the script loaded ' + (Object.keys(__in.rows).join(', ') || 'no answer') + (__in.reads ? '; add it to reads="' + __in.reads + '"' : '; it is not a data component of the page with this id')); } return __in.rows[id].map((row) => ({ ...row })); },
  random: () => { __seed = (__seed + 0x6D2B79F5) | 0; let t = Math.imul(__seed ^ (__seed >>> 15), 1 | __seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; },
  format: (value, format) => __format(value, format === undefined ? null : format),
  escape: (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  hide: (id) => __op('hide', id),
  ...Object.fromEntries(['text', 'fill', 'title', 'subject'].map((op) => [op, (id, value) => { if (value === undefined || value === null) { throw new TypeError('page.' + op + '("' + id + '", ' + value + '): a text is missing'); } __op(op, id, String(value)); }])),
});
const __back = [];
for (const [proto, keys] of [[Number.prototype, ['toLocaleString']], [Array.prototype, ['toLocaleString']], [String.prototype, ['localeCompare', 'toLocaleUpperCase', 'toLocaleLowerCase']], [__Date.prototype, ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString', 'getHours', 'getMinutes', 'getDate', 'getDay', 'getMonth', 'getFullYear', 'getTimezoneOffset', 'toString', 'toDateString', 'toTimeString']]]) {
  for (const key of keys) { __back.push([proto, key, proto[key]]); proto[key] = __no(key + '()', proto === __Date.prototype ? 'the UTC methods (getUTCDate, toISOString)' : proto === String.prototype ? '< and >, toUpperCase, toLowerCase' : 'page.format(value, format)'); }
}
__back.push([__Date.prototype, 'constructor', __Date]); __Date.prototype.constructor = __date;
try { (function (page, Date, Math, __input, __format, __Date, __Math, __in, __ops, __op, __no, __back, __seed, __date, __math) { 'use strict';
`;
const AFTER = `
}).call(undefined, page, __date, __math); }
finally { for (const [proto, key, value] of __back) { proto[key] = value; } }
return JSON.stringify(__ops);
}).call(undefined); })`;

// The script as one function: (input JSON, format, Date, Math) -> the JSON of its operations. names: the globals of
// this side it must not see, each a parameter left undefined
export const wrap = (code, names = []) => `${BEFORE(names)}${code}${AFTER}`;
const FIRST_LINE = BEFORE([]).split('\n').length;
export const SOURCE_NAME = 'page-script.js';

// The message of a script that failed: the line is counted in the script, its first line being the one of its tag
export function failure({ name = 'Error', message = '', stack = '', line = null } = {}) {
  const at = line ?? (Number(new RegExp(`${SOURCE_NAME.replace('.', '\\.')}:(\\d+)`).exec(stack)?.[1]) || null);
  const own = at === null ? null : at - FIRST_LINE + 1;
  return new PageScriptError(`The page script failed${own > 0 ? ` (line ${own})` : ''}: ${name}: ${message}`);
}
export const tooLong = (ms) => new PageScriptError(`The page script did not end within ${ms} ms: look for a loop that never ends.`);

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

// The problems of the page script, of its slots and of `from`: [{ level, code, offset, tag, attribute?, message }]
export function checkPageScript(root) {
  const problems = [];
  const add = (code, node, attribute, message, level = 'error') => problems.push({ level, code, offset: node.offset ?? 0, tag: node.tag, ...(attribute ? { attribute } : {}), message });
  const nodes = Array.from(walk(root));
  const scripts = nodes.filter(isScript);
  scripts.slice(1).forEach((node) => add('page-script', node, null, `Two <script type="${SCRIPT_TYPE}">: one per page. Join them in one script.`));
  for (const node of scripts.slice(0, 1)) {
    if (Object.hasOwn(node.attrs, 'src')) {
      add('page-script', node, 'src', `<script type="${SCRIPT_TYPE}"> has no src: its code is written in the page.`);
    }
    for (const id of words(node.attrs.reads)) {
      const target = nodes.find((one) => one.attrs.id === id);
      if (!target) {
        add('page-script', node, 'reads', `reads="${node.attrs.reads}": no component has id="${id}".`);
      }
      else if (!hasAnswer(target)) {
        add('page-script', node, 'reads', `reads="${node.attrs.reads}": ${nameOf(target)} has no answer of its own to read: name a chart, a table or a key figure.`);
      }
    }
  }
  const slots = new Set();
  for (const node of nodes) {
    if (node.tag === SLOT) {
      if (!node.attrs.id) {
        add('page-script', node, 'id', `<${SLOT}> needs an id: the page script fills it by its id.`);
      }
      else if (slots.has(node.attrs.id)) {
        add('page-script', node, 'id', `id="${node.attrs.id}" is used by two <${SLOT}>: each needs its own.`);
      }
      else if (!scripts.length) {
        add('page-script', node, null, `${nameOf(node)} stays empty: the page has no <script type="${SCRIPT_TYPE}"> to fill it.`, 'warning');
      }
      slots.add(node.attrs.id);
    }
    if (Object.hasOwn(node.attrs, 'from') && isData(node)) {
      add('page-script', node, 'from', `from="${node.attrs.from}" on ${nameOf(node)}: only a component the page script writes in a <${SLOT}> reuses the answer of another. Here, write its own query.`);
    }
  }
  return problems;
}

// Throws the first problem of a page the script cannot run in
export function assertPageScript(root) {
  const problem = checkPageScript(root).find((one) => one.level === 'error');
  if (problem) {
    throw new PageScriptError(problem.message);
  }
}

// ---- What it writes ----

// An operation on an element, checked: throws, or returns nothing. node: { tag, attrs }, or null when no element has the id
export function checkOperation({ op, id, value }, node) {
  const call = callOf(op, id);
  const refuse = (reason) => {
    throw new PageScriptError(`${call}: ${reason}`);
  };
  if (!node) {
    refuse('no element of the page has this id.');
  }
  const name = nameOf(node);
  const output = TITLE_TAGS.test(node.tag);
  if (op === 'fill' && node.tag !== SLOT) {
    refuse(`${name} is not a slot. Write <${SLOT} id="..."></${SLOT}> where the content goes, and fill it.`);
  }
  if (op === 'text' && (node.tag === SLOT || node.tag.includes('-') || node.tag === 'script')) {
    refuse(node.tag === SLOT ? `${name} is a slot: use ${callOf('fill', id, ', html')}.` : `${name} is not a text: ${callOf('title')} changes the title of a component or of an output.`);
  }
  if (op === 'title' && !output && !isData(node)) {
    refuse(`${name} has no title: ${callOf('title')} is for a component or an output, ${callOf('text')} for a text.`);
  }
  if (op === 'subject' && node.tag !== 'output-email') {
    refuse(`${name} has no subject: only an <output-email> has one.`);
  }
  if (op === 'hide' && (output || node.tag === 'script')) {
    refuse(`${name} shows nothing in the page: hide what it includes.`);
  }
}

// The attributes that would make a component of a slot ask a query, or change the one of the answer it reuses
const OWN_QUERY = ['totals', 'subtotals', 'sparkline', 'sparkline-compare'];
const OF_THE_SOURCE = ['table', 'where', 'date-column', 'normalized', 'breakdown-limit'];
// Those that ask several queries, whatever their attributes
const SEVERAL_QUERIES = ['histogram-chart', 'leaderboard-table', 'period-table'];

// What a slot is filled with, checked: root, the tree of its markup. Throws the first problem. loaded: the ids of the
// answers the script got
export function checkSlot(id, root, loaded) {
  const refuse = (reason) => {
    throw new PageScriptError(`${callOf('fill', id)}: ${reason}`);
  };
  for (const node of walk(root)) {
    const name = nameOf(node);
    if (!SLOT_TAGS.has(node.tag) && !isData(node)) {
      refuse(`${name} is not allowed in a slot: it takes texts (h2, p, ul, strong...), <bi-row>, <tab-group> and data components.`);
    }
    for (const [attribute, value] of Object.entries(node.attrs)) {
      if (/^on/i.test(attribute)) {
        refuse(`${attribute} on ${name} is not allowed: a slot holds no code.`);
      }
      if (attribute === 'href' && !isSafeLink(value) && !value.startsWith('#')) {
        refuse(`href="${value}" on ${name} is not a link to an http or https address.`);
      }
    }
    if (!isData(node)) {
      continue;
    }
    const { from } = node.attrs;
    if (!from) {
      refuse(`${name} would ask a new query. Reuse a loaded answer: from="${loaded[0] || 'the-id-of-a-component'}".`);
    }
    if (!loaded.includes(from)) {
      refuse(`from="${from}" on ${name}: the script loaded ${loaded.join(', ') || 'no answer'}. Name one of them, or add "${from}" to reads.`);
    }
    if (!hasAnswer(node) || SEVERAL_QUERIES.includes(node.tag) || defined(node).query?.extras || defined(node).query?.answer) {
      refuse(`<${node.tag}> asks several queries: it cannot reuse one answer with from. Use a chart, a <data-table> or a <score-card>.`);
    }
    const own = OWN_QUERY.find((attribute) => Object.hasOwn(node.attrs, attribute) && node.attrs[attribute] !== 'false')
      || (parseFormat(node.attrs.format).entries.some((entry) => entry.sparkline) ? 'a sparkline in format' : null);
    if (own) {
      refuse(`${own} on ${name} asks another query: a component with from draws the answer of "${from}" only. Remove it.`);
    }
    const written = Object.keys(node.attrs).find((attribute) => OF_THE_SOURCE.includes(attribute) || attribute.startsWith('param-'));
    if (written) {
      refuse(`${written} on ${name} belongs to the query of "${from}": write it there, and remove it here.`);
    }
  }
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
    throw new PageScriptError(`<${tag} from="${id}">: ${reason}`);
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
