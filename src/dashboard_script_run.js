// The dashboard script around its code, the same on both sides (the frame of the page, QuickJS on a server): the names it sees
// (`document`, `dashboard`, a small `window`, plain JavaScript), its clock and its chance, and what it is refused, each
// with a message that says what to write. This gives one result on both sides; it is no protection: the policy of the
// frame and QuickJS are.
import { staticElement } from './static_data.js';
import { MEMBERS, ONCE, SCREEN, notAvailable } from './dashboard_script.js';

// The names of plain JavaScript a script keeps (Date and Math are its own, below)
const LANGUAGE = new Set(['Object', 'Array', 'String', 'Number', 'Boolean', 'Symbol', 'BigInt', 'Map', 'Set', 'WeakMap', 'WeakSet', 'JSON', 'RegExp', 'Error', 'TypeError', 'RangeError',
  'SyntaxError', 'ReferenceError', 'Promise', 'Reflect', 'Proxy', 'Infinity', 'NaN', 'undefined', 'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'encodeURIComponent', 'decodeURIComponent']);

const NETWORK = 'it has no network: ask figures with await dashboard.query({ measures, dimensions })';
const WHY = {
  ...Object.fromEntries(['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker', 'navigator'].map((name) => [name, NETWORK])),
  ...Object.fromEntries(['setTimeout', 'setInterval', 'requestAnimationFrame', 'queueMicrotask', 'addEventListener', 'MutationObserver'].map((name) => [name, ONCE])),
  ...Object.fromEntries(['innerWidth', 'innerHeight', 'getComputedStyle', 'matchMedia', 'screen'].map((name) => [name, SCREEN])),
  ...Object.fromEntries(['localStorage', 'sessionStorage', 'indexedDB', 'location', 'history'].map((name) => [name, 'it has no address and no storage: it reads the page and the figures'])),
  Intl: "write a value with dashboard.format(value, 'eur')",
  console: 'write what you check in the page',
  eval: 'it runs no code made from a text',
  Function: 'it runs no code made from a text',
};

const pad = (value, length = 2) => String(value).padStart(length, '0');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The Date of a script: "now" is the day of the render at 00:00 UTC, and every local time is UTC, whatever the machine
function dateOf(Real, day, refuse) {
  const now = Real.parse(`${day}T00:00:00.000Z`);
  const parse = (text) => {
    const written = String(text).trim();
    if (/^[+-]?\d{4,6}(-\d\d(-\d\d)?)?$/.test(written) || /^[+-]?\d{4,6}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/i.test(written)) {
      return Real.parse(written.replace(' ', 'T'));
    }
    if (/^[+-]?\d{4,6}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(written)) {
      return Real.parse(`${written.replace(' ', 'T')}Z`);
    }
    // The text of a Date of this script (String(date))
    const own = /^\w{3} (\w{3}) (\d\d) (\d{4})(?: (\d\d):(\d\d):(\d\d) GMT\+0000.*)?$/.exec(written);
    return own ? Real.UTC(Number(own[3]), MONTHS.indexOf(own[1]), Number(own[2]), Number(own[4] || 0), Number(own[5] || 0), Number(own[6] || 0))
      : refuse(`new Date(${JSON.stringify(written)})`, 'a date is written 2026-12-31 or 2026-12-31T10:00:00Z: another text is not read the same everywhere');
  };
  const PageDate = function Date(...args) {
    if (!new.target) {
      return new PageDate().toString();
    }
    const [first] = args;
    const time = !args.length ? now : args.length > 1 ? Real.UTC(...args) : first instanceof PageDate ? first.getTime() : typeof first === 'object' && first !== null ? parse(first) : typeof first === 'string' ? parse(first) : Number(first);
    return Reflect.construct(Real, [time], new.target);
  };
  const { prototype } = PageDate;
  const own = Object.getOwnPropertyDescriptors(Real.prototype);
  for (const name of Reflect.ownKeys(own)) {
    if (name === 'constructor') {
      continue;
    }
    // getDate is getUTCDate, setMonth is setUTCMonth
    const utc = typeof name === 'string' && /^[gs]et(?!UTC|Time)/.test(name) ? own[name.replace(/^([gs]et)/, '$1UTC')] : null;
    Object.defineProperty(prototype, name, utc || own[name]);
  }
  const text = {
    getYear() { return this.getUTCFullYear() - 1900; },
    getTimezoneOffset() { return Number.isNaN(this.getTime()) ? NaN : 0; },
    toDateString() { return Number.isNaN(this.getTime()) ? 'Invalid Date' : `${DAYS[this.getUTCDay()]} ${MONTHS[this.getUTCMonth()]} ${pad(this.getUTCDate())} ${pad(this.getUTCFullYear(), 4)}`; },
    toTimeString() { return Number.isNaN(this.getTime()) ? 'Invalid Date' : `${pad(this.getUTCHours())}:${pad(this.getUTCMinutes())}:${pad(this.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`; },
    toString() { return Number.isNaN(this.getTime()) ? 'Invalid Date' : `${this.toDateString()} ${this.toTimeString()}`; },
    [Symbol.toPrimitive](hint) { return hint === 'number' ? this.getTime() : this.toString(); },
    ...Object.fromEntries(['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'].map((name) => [name, () => refuse(`${name}()`, "write a date with toISOString().slice(0, 10), or your own words")])),
  };
  for (const name of Reflect.ownKeys(text)) {
    Object.defineProperty(prototype, name, { value: text[name], writable: true, configurable: true });
  }
  return Object.assign(PageDate, { now: () => now, parse, UTC: Real.UTC });
}

// Its Math: random() is a sequence of the day, the same on both sides
function mathOf(Real, day) {
  let seed = Array.from(day).reduce((sum, char) => (Real.imul(sum, 31) + char.charCodeAt(0)) | 0, 0);
  const own = Object.getOwnPropertyDescriptors(Real);
  own.random = {
    value() {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Real.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Real.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    writable: true, configurable: true,
  };
  return Object.create(Object.prototype, own);
}

// The `dashboard` of a script: query, and what window.dashboard reads (dashboard_read.js); nothing it changes
function readOnly(dashboard, ask, refuse) {
  const closed = (members, path, why) => new Proxy(Object.freeze(Object.create(null, Object.getOwnPropertyDescriptors(members))), {
    get: (target, name) => (typeof name === 'symbol' ? undefined : Object.hasOwn(target, name) ? target[name] : refuse(`${path}.${name}`, why(name))),
    set: (target, name) => refuse(`${path}.${String(name)} = ...`, 'it is read only'),
  });
  const filters = closed(Object.fromEntries(FILTERS_MEMBERS.map((name) => [name, (...args) => dashboard.filters[name](...args)])), 'dashboard.filters',
    () => `the script reads the selection (${FILTERS_MEMBERS.join(', ')}) and never changes it`);
  return closed({
    query: ask,
    format: (value, format) => dashboard.format(value, format),
    escape: (text) => dashboard.escape(text),
    labelOf: (answer, name) => dashboard.labelOf(answer, name),
    formatOf: (answer, name) => dashboard.formatOf(answer, name),
    filters,
    variables: dashboard.variables,
  }, 'dashboard', (name) => (name === 'sql' ? 'the outputs have no local database: ask with await dashboard.query({ measures, dimensions })' : `it has ${DASHBOARD_MEMBERS.join(', ')}`));
}

// The members of its `dashboard`: tests/dashboard_script.test.mjs checks window.dashboard has each
export const DASHBOARD_MEMBERS = ['query', 'format', 'escape', 'labelOf', 'formatOf', 'filters', 'variables'];
export const FILTERS_MEMBERS = ['get', 'getAll', 'getDateRange', 'getOptions', 'getView'];

// Starts `script(scope)` (wrap of dashboard_script.js), an async function, on an inert document. day: 'YYYY-MM-DD'.
// prepare(refuse): called before the first line runs. Returns { take, answer, state }: nothing in it waits, so that the frame and QuickJS drive it the same way, by waves.
// - take(): the queries asked since the last call, [spec]
// - answer(results): theirs, in order: { answer } or { error: message }
// - state(): { done, error }: what the script threw, or the first thing it was refused, even inside a try
export function start(script, { document, dashboard, day, prepare = null }) {
  let refused = null;
  let ended = null;
  let asked = [];
  let sent = [];
  const refuse = (what, why) => {
    const error = new Error(notAvailable(what, why));
    // (its line is that of the script, not the one of this module)
    error.refused = true;
    refused ||= error;
    throw error;
  };
  const ask = (spec) => {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
      refuse(`dashboard.query(${JSON.stringify(spec) ?? ''})`, "write the query: dashboard.query({ measures: ['revenue'], dimensions: ['country'] })");
    }
    if (staticElement(document, spec.table)) {
      refuse(`dashboard.query on <static-data name="${spec.table}">`, 'its rows are in the page: JSON.parse(element.textContent), or keep them in a variable');
    }
    return new Promise((resolve, reject) => asked.push({ spec: JSON.parse(JSON.stringify(spec)), resolve, reject }));
  };
  const window = new Proxy(Object.freeze(Object.create(null)), {
    get: (target, name) => (name === 'document' ? document : name === 'dashboard' ? own.dashboard : typeof name === 'symbol' ? undefined : refuse(`window.${name}`, WHY[name] || 'window has document and dashboard only')),
    has: (target, name) => name === 'document' || name === 'dashboard',
    set: (target, name) => refuse(`window.${String(name)} = ...`, 'keep a value in a variable of the script (const)'),
  });
  const own = { document, dashboard: readOnly(dashboard, ask, refuse), window, Date: dateOf(Date, day, refuse), Math: mathOf(Math, day) };
  const scope = new Proxy(Object.create(null), {
    has: (target, name) => typeof name === 'string' && !LANGUAGE.has(name),
    get: (target, name) => (typeof name === 'symbol' ? undefined : Object.hasOwn(own, name) ? own[name] : refuse(name, WHY[name] || 'it has document, dashboard and plain JavaScript; a variable is declared with const or let')),
    set: (target, name) => refuse(`${String(name)} = ...`, 'declare a variable with const or let'),
  });
  prepare?.(refuse);
  script(scope).then(() => { ended = {}; }, (error) => { ended = { error }; });
  return {
    take() {
      sent = asked;
      asked = [];
      return sent.map(({ spec }) => spec);
    },
    answer(results) {
      sent.forEach(({ resolve, reject }, index) => (results[index].error === undefined ? resolve(results[index].answer) : reject(new Error(results[index].error))));
    },
    state: () => (refused ? { done: true, error: refused } : ended ? { done: true, error: ended.error } : { done: false }),
  };
}

// On a server, what the validator reads in the text of the script (MEMBERS) is refused when it runs too, however it is
// written: the engine is thrown away after the script. In a page it is not, since the page uses these members itself
export function refuseMembers(document, refuse) {
  const chain = [];
  for (let proto = Object.getPrototypeOf(document.createElement('div')); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    chain.push(proto);
  }
  const set = (target, name, why) => Object.defineProperty(target, name, { configurable: true, get: () => refuse(`.${name}`, why), set: () => refuse(`.${name}`, why) });
  for (const { names, why, on } of MEMBERS) {
    for (const name of names) {
      if (on === 'document') {
        set(document, name, why);
      }
      else if (on === 'values') {
        [Number.prototype, String.prototype, Array.prototype].filter((proto) => name in proto).forEach((proto) => set(proto, name, why));
      }
      else {
        const holders = chain.filter((proto) => Object.hasOwn(proto, name));
        [...(holders.length ? holders : chain.slice(-1)), ...(name in document ? [document] : [])].forEach((proto) => set(proto, name, why));
      }
    }
  }
}

// ---- Which element of the result is which element of the page ----

// The mark of an element: the same tag and attributes; its text too, without attributes
const markOf = (element) => {
  const attributes = Array.from(element.attributes, ({ name, value }) => `${name}=${value}`).sort();
  return `${element.localName} ${attributes.length ? attributes.join('\n') : element.textContent}`;
};
const nameOf = (element) => (element.id ? `${element.localName}#${element.id}` : null);

// Before the script runs, on the elements of the page. Returns, once it ran, Map(element of the result -> element of the page
// it is): itself, or, for one written again (innerHTML = innerHTML.replace(...)), the one of the page with the same
// tag, attributes or id that is no longer there
export function follow(document) {
  const before = Array.from(document.querySelectorAll('*'), (element) => [element, markOf(element), nameOf(element)]);
  const known = new Set(before.map(([element]) => element));
  return () => {
    const after = Array.from(document.querySelectorAll('*'));
    const found = new Map(after.filter((element) => known.has(element)).map((element) => [element, element]));
    if (found.size === after.length) {
      return found;
    }
    const taken = new Set(found.values());
    const index = (key) => {
      const left = new Map();
      for (const entry of before) {
        if (!taken.has(entry[0]) && entry[key]) {
          left.set(entry[key], [...(left.get(entry[key]) || []), entry[0]]);
        }
      }
      return left;
    };
    for (const [key, of] of [[1, markOf], [2, nameOf]]) {
      const left = index(key);
      for (const element of after.filter((one) => !found.has(one))) {
        const match = left.get(of(element))?.shift();
        if (match) {
          found.set(element, match);
          taken.add(match);
        }
      }
    }
    return found;
  };
}

// The number of an element in the page given to the script (outputs/dashboard_script.js), which the script does not see
const MARK = 'data-bic-n';

// Takes the marks of a page off. Returns a function that puts them on the page the script leaves
export function unmark(document) {
  const numbers = new Map(Array.from(document.querySelectorAll(`[${MARK}]`), (element) => [element, element.getAttribute(MARK)]));
  numbers.forEach((number, element) => element.removeAttribute(MARK));
  const found = follow(document);
  return () => found().forEach((original, element) => numbers.has(original) && element.setAttribute(MARK, numbers.get(original)));
}
