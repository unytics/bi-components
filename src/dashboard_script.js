// The dashboard script: one <script type="dashboard"> per page, the same code run in the page (src/dashboard_script_dom.js) and
// by the outputs, on a server (src/outputs/dashboard_script_vm.js, QuickJS). It asks figures with `dashboard`, as any script
// of the page, and writes the page with the standard `document`:
//
//   <h1 id="head">Sales</h1>
//   <script type="dashboard">
//     const { rows } = await dashboard.query({ measures: ['revenue'], dimensions: ['country'], sort_by: 'revenue' });
//     document.getElementById('head').textContent = `${rows[0].country} leads`;
//   </script>
//
// It runs on an inert copy of the page (src/dashboard_script_run.js: what it sees and what it is refused); the page it
// leaves is checked here, then shown. Here too: the static checks of the validator, and the limits.
//
// Pure module: browser and Node. python/src/bi_components/outputs/_dashboard_script.py gives the messages of the validator.
import { definitionOf } from './registry.js';

export const SCRIPT_TYPE = 'dashboard';
// How long a script may run (a server stops it then), in milliseconds
export const SCRIPT_MS = 1000;
export const LIMITS = { rounds: 5, queries: 20, components: 20 };
const DATA_KINDS = ['chart', 'value', 'table', 'explore'];

export class DashboardScriptError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DashboardScriptError';
  }
}

// ---- Its code ----

export const SOURCE_NAME = 'dashboard-script.js';
// The script as one async function of its scope: every name it does not declare is read there (src/dashboard_script_run.js). `with` is
// what gives a scope to names the machine has or not; the code itself is strict
export const wrap = (code) => `(function (scope) { with (scope) { return (async function () { 'use strict';\n${code}\n}).call(undefined); } })`;
const FIRST_LINE = 2;

// The message of a script that failed: the line is counted in the script, its first line being the one of its tag
export function failure({ name = 'Error', message = '', stack = '', line = null } = {}) {
  const at = line ?? (Number(new RegExp(`${SOURCE_NAME.replace('.', '\\.')}:(\\d+)`).exec(stack)?.[1]) || null);
  const own = at === null ? null : at - FIRST_LINE + 1;
  return new DashboardScriptError(`The dashboard script failed${own > 0 ? ` (line ${own})` : ''}: ${name === 'Error' ? '' : `${name}: `}${message}`);
}
export const tooLong = (ms) => new DashboardScriptError(`The dashboard script did not end within ${ms} ms: look for a loop that never ends.`);

// Counts what a run asks, wave after wave: the queries of a Promise.all are one wave, one that depends on the answer of
// another is in the next. Nothing asked while the script waits: it never ends
export function waves() {
  const keys = new Set();
  let rounds = 0;
  return (asked) => {
    if (!asked.length) {
      throw new DashboardScriptError('The dashboard script never ends: it waits for something that is not a query (await dashboard.query(...)).');
    }
    rounds += 1;
    if (rounds > LIMITS.rounds) {
      throw new DashboardScriptError(`The dashboard script asks its queries in more than ${LIMITS.rounds} rounds, each waiting for the one before. Ask together those that do not depend on one another: await Promise.all([dashboard.query(...), dashboard.query(...)]).`);
    }
    asked.forEach((key) => keys.add(key));
    if (keys.size > LIMITS.queries) {
      throw new DashboardScriptError(`The dashboard script asks more than ${LIMITS.queries} different queries. Ask one with several dimensions, and read its rows.`);
    }
  };
}

// ---- What it reads ----

const scriptText = (node) => (node.children || []).map((child) => child.text ?? '').join('');
const nameOf = (node) => (node.attrs.id ? `<${node.tag} id="${node.attrs.id}">` : `<${node.tag}>`);
const isScript = (node) => node.tag === 'script' && (node.attrs.type || '').trim().toLowerCase() === SCRIPT_TYPE;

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

// The script of a page: { node, code } or null
export function readScript(root) {
  const node = Array.from(walk(root)).find(isScript);
  return node ? { node, code: scriptText(node) } : null;
}

// ---- The static checks ----

export const ONCE = 'it runs from top to bottom, again each time the selection changes: write the code directly';
export const SCREEN = 'the outputs have no screen: style the page with CSS';
const FORMAT = "write a value with dashboard.format(value, 'eur')";
const ORDER = 'compare with <: (a < b ? -1 : 1)';
const HTML = "add it with document.body.insertAdjacentHTML('beforeend', html)";
const HANDLERS = ['onclick', 'onchange', 'oninput', 'onsubmit', 'onload', 'onerror', 'onkeydown', 'onkeyup', 'onmouseover', 'onmouseout', 'onmouseenter', 'onmouseleave', 'onfocus', 'onblur', 'onpointerdown'];

// The members of the elements and the values a script is refused: they need a page that is shown, or give another text on
// another machine. use: how they are written ('call', 'set', 'read'). The same table in _dashboard_script.py
export const MEMBERS = [
  { names: ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString', 'toLocaleUpperCase', 'toLocaleLowerCase'], use: 'call', on: 'values', why: FORMAT },
  { names: ['localeCompare'], use: 'call', on: 'values', why: ORDER },
  { names: ['addEventListener', 'removeEventListener', 'dispatchEvent', 'click', 'focus', 'blur', 'submit'], use: 'call', why: ONCE },
  { names: HANDLERS, use: 'set', why: ONCE },
  { names: ['getBoundingClientRect', 'getClientRects', 'scrollIntoView', 'scrollTo', 'animate', 'checkVisibility', 'attachShadow'], use: 'call', why: SCREEN },
  { names: ['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft', 'offsetParent', 'clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight', 'scrollTop', 'scrollLeft'], use: 'read', why: SCREEN },
  { names: ['write', 'writeln'], use: 'read', on: 'document', why: HTML },
  { names: ['cookie', 'defaultView'], use: 'read', on: 'document', why: 'it reads the page and the figures only' },
];
export const notAvailable = (what, why) => `${what} is not available in a dashboard script: ${why}.`;
const AFTER = { call: String.raw`\s*\(`, set: String.raw`\s*=(?!=)`, read: String.raw`\b` };

// The problems of the dashboard script: [{ code, offset, tag, attribute?, message }]
export function checkDashboardScript(root) {
  const problems = [];
  const add = (node, attribute, message, offset = node.offset ?? 0) => problems.push({ code: 'dashboard-script', offset, tag: node.tag, ...(attribute ? { attribute } : {}), message });
  const scripts = Array.from(walk(root)).filter(isScript);
  scripts.slice(1).forEach((node) => add(node, null, `Two <script type="${SCRIPT_TYPE}">: one per page. Join them in one script.`));
  for (const node of scripts.slice(0, 1)) {
    if (Object.hasOwn(node.attrs, 'src')) {
      add(node, 'src', `<script type="${SCRIPT_TYPE}"> has no src: its code is written in the page.`);
    }
    const code = scriptText(node);
    const start = node.children?.[0]?.offset ?? node.offset ?? 0;
    for (const { names, use, on, why } of MEMBERS) {
      for (const match of code.matchAll(new RegExp(String.raw`${on === 'document' ? String.raw`\bdocument\s*` : ''}\.\s*(${names.join('|')})${AFTER[use]}`, 'g'))) {
        add(node, null, notAvailable(`${on === 'document' ? 'document' : ''}.${match[1]}${use === 'call' ? '()' : ''}`, why), start + match.index);
      }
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
// Attributes of a filter, a source or an output that a script may change
const COSMETIC = /^(data-|aria-)|^(id|class|style|hidden|title|lang|dir|role|height|label|placeholder)$/;

// Checks the page a script leaves (a tree), against the one it was given: throws the first problem. originalOf(node): the
// node of the page it is, or null when the script added it; original: the tree given
export function checkResult(root, { original, originalOf }) {
  const refuse = (reason) => {
    throw new DashboardScriptError(`The dashboard script: ${reason}`);
  };
  let components = 0;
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
    components += !before && isData(node) ? 1 : 0;
    if (components > LIMITS.components) {
      refuse(`more than ${LIMITS.components} charts, tables and key figures added. Keep the first ones, or draw several measures or values in one.`);
    }
  }
  const lost = Array.from(walk(original)).find((node) => node.tag.startsWith('output-') && !kept.has(node));
  if (lost) {
    refuse(`${nameOf(lost)} cannot be removed: the outputs are read before the script runs.`);
  }
}
