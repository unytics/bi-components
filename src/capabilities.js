// What an engine accepts, asked once: `{ "mode": "capabilities" }`. The contract (schema/query-spec.schema.json,
// schema/answer.schema.json) makes it optional: an engine that does not answer it is one that accepts everything,
// as before.
//
//   import { fetchCapabilities } from 'bi-components';            // dist/bi-components-host.js
//   const capabilities = await fetchCapabilities('/api/queries');  // or fetchCapabilities(resolveQuery)
//   validateDashboard(html, { setup: 'sandbox', capabilities });    // null: nothing more is checked
//
// The answer, from schema/answer.schema.json#/$defs/capabilities:
//
//   { "contract": 2,
//     "capabilities": { "modes": ["semantic", "named"],
//                       "comparisons": ["yoy", { "name": "comparable", "label": "Comparable period (4-4-5)" }],
//                       "dialect": "bigquery", "dictionary": { "measures": [...], "dimensions": [...] },
//                       "params": { "scope": { "type": ["web", "all"] } }, "tables": { "orders": ["date", ...] },
//                       "views": { "dialect": "duckdb", "tables": { "orders": ["date", ...] }, "max_views": 8 } } }
//
// Pure, and no DOM: it runs in a Host page and in Node.
import { measuresDictionary } from './measures.js';

// The contract number: one integer for every format two versions of the library may exchange, or that is saved and
// read again (each query and answer, each message between a frame and its Host, the measures file, the answers file
// of the outputs). Raised when any of them breaks. Before 2.0.0, a reader takes this one only.
export const CONTRACT = 2;
export const MODES = ['semantic', 'table', 'named'];
export const CAPABILITIES_QUERY = Object.freeze({ contract: CONTRACT, mode: 'capabilities' });

// The state a Host and its frame exchange, the keys of STATE_SYNC (Host -> frame, with `capabilities`) and of
// FILTER_SET (frame -> Host, the state the viewer changes). Both ends refuse a message with a key they do not know,
// naming it: a key added by another version is never ignored in silence, and needs no new contract.
export const STATE_KEYS = ['filters', 'dateRange', 'options', 'view', 'variables', 'theme'];
export const VIEWER_KEYS = ['filters', 'dateRange', 'options', 'view'];
export const unknownKeys = (message, known) => Object.keys(message && typeof message === 'object' ? message : {}).filter((key) => !known.includes(key));
export const unknownKeysText = (type, keys) => `${type} has ${keys.map((key) => JSON.stringify(key).slice(0, 50)).slice(0, 5).join(', ')}, which this version of BI Components does not read: the Host and the dashboard frame load different versions of it. Load the same version in both.`;

// How a contract read is written in a message: the number, a text in quotes, "none" when there is none.
export const showContract = (value) => (value === undefined || value === null ? 'none' : JSON.stringify(value) ?? String(value));

// The contract of a file or an answer, checked: throws a TypeError "<what>: contract is 1 (this version of
// BI Components), not 2". `what` names what is read: "capabilities", "file", "answers file".
export function checkContract(value, what) {
  if (value !== CONTRACT) {
    throw new TypeError(`${what}: contract is ${CONTRACT} (this version of BI Components), not ${showContract(value)}`);
  }
  return value;
}

// The contract of a query, checked as an engine checks it (sanitizeSpec): throws an Error naming both numbers and
// what to load. The same messages as bi_components.contract in Python.
export function checkQueryContract(query) {
  const value = query?.contract;
  if (value === undefined || value === null) {
    throw new Error(`This query has no contract: this engine answers contract ${CONTRACT}. Load a version of BI Components that sends contract ${CONTRACT}.`);
  }
  if (value !== CONTRACT) {
    throw new Error(`This query is of contract ${showContract(value).slice(0, 50)}: this engine answers contract ${CONTRACT}. Load a version of BI Components that sends contract ${CONTRACT}, or update the engine.`);
  }
  return value;
}
const NAME = /^\w{1,100}$/;

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const refuse = (message) => {
  throw new TypeError(`capabilities: ${message}`);
};

// The capabilities of an engine, checked and written one way: each comparison as { name, label?, description? }.
// Throws a TypeError naming what is wrong: an engine that answers them wrongly is a bug to fix, not an old engine.
export function checkCapabilities(value) {
  if (!isObject(value)) {
    refuse('an object with modes, as schema/answer.schema.json says');
  }
  // The contract is at the top of the answer, next to capabilities: one place, as for every other answer
  if ('contract' in value) {
    refuse(`contract is ${CONTRACT} (this version of BI Components), not ${showContract(value.contract)} inside capabilities: write "contract": ${CONTRACT} at the top of the answer, next to capabilities`);
  }
  if (!Array.isArray(value.modes) || value.modes.some((mode) => !MODES.includes(mode))) {
    refuse(`modes is a list of ${MODES.join(', ')}`);
  }
  const checked = { ...value, modes: Array.from(new Set(value.modes)) };
  if (value.comparisons !== undefined) {
    if (!Array.isArray(value.comparisons)) {
      refuse('comparisons is a list of names, or of { name, label }');
    }
    checked.comparisons = value.comparisons.map((comparison) => {
      const item = typeof comparison === 'string' ? { name: comparison } : comparison;
      if (!isObject(item) || typeof item.name !== 'string' || !NAME.test(item.name)) {
        refuse(`${JSON.stringify(comparison)} is not a comparison: a name (letters, digits and _), or { name, label }`);
      }
      return item;
    });
  }
  if (value.dialect !== undefined && (typeof value.dialect !== 'string' || !value.dialect)) {
    refuse('dialect is a text, such as "duckdb" or "bigquery"');
  }
  if (value.dictionary !== undefined) {
    const { measures = [], dimensions = [] } = isObject(value.dictionary) ? value.dictionary : {};
    const named = (list) => Array.isArray(list) && list.every((item) => isObject(item) && typeof item.name === 'string' && item.name);
    if (!isObject(value.dictionary) || !named(measures) || !named(dimensions)) {
      refuse('dictionary is { measures: [{ name, label, format, ... }], dimensions: [{ name, label, attribute_of, ... }] }');
    }
  }
  if (value.params !== undefined && !(isObject(value.params) && Object.values(value.params).every(isObject))) {
    refuse('params is { name: { type, label, description } }');
  }
  if (value.tables !== undefined && !(isObject(value.tables) && Object.values(value.tables).every(Array.isArray))) {
    refuse('tables is { table: [columns] }');
  }
  // <source-view> in a sandboxed dashboard: the server checks the SQL of the view, keeps it, and answers the
  // table-mode queries on it. The frame only sends table="name" (src/views.js, docs/guides/model-in-your-app.md).
  if (value.views !== undefined) {
    const { tables, dialect, max_views: maxViews } = isObject(value.views) ? value.views : {};
    if (!isObject(value.views) || !isObject(tables) || !Object.values(tables).every(Array.isArray)) {
      refuse('views is { dialect, tables: { table: [columns] }, max_views }: the tables a view may read');
    }
    if (dialect !== undefined && (typeof dialect !== 'string' || !dialect)) {
      refuse('views.dialect is a text, such as "duckdb" or "bigquery": the SQL the views are written in');
    }
    if (maxViews !== undefined && !(Number.isInteger(maxViews) && maxViews > 0)) {
      refuse('views.max_views is a whole number above 0');
    }
    if (!checked.modes.includes('table')) {
      refuse('views needs "table" in modes: the components read a view with table="name"');
    }
  }
  return checked;
}

// The dictionary of the validator ({ measures, dimensions, attributes, synonyms }) from the one of the capabilities,
// which is a file of measures without its SQL. null when the engine gave none.
export function capabilitiesDictionary(capabilities) {
  const dictionary = capabilities?.dictionary;
  if (!isObject(dictionary)) {
    return null;
  }
  return measuresDictionary({ measures: dictionary.measures || [], dimensions: dictionary.dimensions || [] });
}

// The capabilities in an answer, its contract checked, or null when the engine does not answer them (an error,
// nothing, rows).
export function capabilitiesOfAnswer(answer) {
  if (!isObject(answer) || !isObject(answer.capabilities)) {
    return null;
  }
  checkContract(answer.contract, 'capabilities');
  return checkCapabilities(answer.capabilities);
}

// Asks an engine what it accepts. `source` is:
// - a function, such as the resolveQuery of embedDashboard: called with { mode: 'capabilities' };
// - the address of a <source-api> endpoint: one POST of a batch, { ...body, queries: { capabilities: {...} } }.
// Returns the checked capabilities, or null for an engine that does not answer them (it refuses the mode, fails,
// or takes too long): such an engine keeps working, nothing more is checked. Throws a TypeError for capabilities
// of a wrong shape.
// options: { headers, body, credentials, timeoutMs (10 s), fetch }, for an address.
export async function fetchCapabilities(source, { headers = {}, body = {}, credentials = 'same-origin', timeoutMs = 10000, fetch: fetchFn } = {}) {
  let answer;
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    if (typeof source === 'function') {
      answer = await Promise.race([Promise.resolve().then(() => source({ ...CAPABILITIES_QUERY })), late]);
    }
    else if (typeof source === 'string' || source instanceof URL) {
      const post = (fetchFn || globalThis.fetch.bind(globalThis))(new URL(source, globalThis.document?.baseURI).href, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        credentials,
        body: JSON.stringify({ ...body, queries: { capabilities: { ...CAPABILITIES_QUERY } } }),
      }).then(async (response) => (response.ok ? (await response.json())?.answers?.capabilities : null));
      answer = await Promise.race([post, late]);
    }
    else {
      throw new TypeError('fetchCapabilities takes a function (resolveQuery) or the address of an endpoint');
    }
  }
  catch (error) {
    if (error instanceof TypeError && /^fetchCapabilities /.test(error.message)) {
      throw error;
    }
    return null;  // an engine that refuses the mode, or fails: it is not asked what it accepts
  }
  finally {
    clearTimeout(timer);
  }
  return capabilitiesOfAnswer(answer);
}
