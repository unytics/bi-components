// The dashboard script around its code, the same on both sides (the frame of the page, QuickJS on a server): the names it sees
// (`document`, `dashboard`, a small `window`, plain JavaScript), its clock and its chance, and what it is refused, each
// with a message that says what to write. This gives one result on both sides; it is no protection: the policy of the
// frame and QuickJS are.

// The names of plain JavaScript a script keeps (Date and Math are its own, below)
const LANGUAGE = new Set(['Object', 'Array', 'String', 'Number', 'Boolean', 'Symbol', 'BigInt', 'Map', 'Set', 'WeakMap', 'WeakSet', 'JSON', 'RegExp', 'Error', 'TypeError', 'RangeError',
  'SyntaxError', 'ReferenceError', 'Promise', 'Reflect', 'Proxy', 'Infinity', 'NaN', 'undefined', 'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'encodeURIComponent', 'decodeURIComponent']);

const NETWORK = "it has no network: read the figures already loaded with dashboard.rows('id')";
const ONCE = 'it runs once, from top to bottom, each time the answers change: write the code directly';
const SCREEN = 'the outputs have no screen: style the page with CSS';
const WHY = {
  ...Object.fromEntries(['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker', 'navigator'].map((name) => [name, NETWORK])),
  ...Object.fromEntries(['setTimeout', 'setInterval', 'requestAnimationFrame', 'queueMicrotask', 'addEventListener', 'MutationObserver'].map((name) => [name, ONCE])),
  ...Object.fromEntries(['innerWidth', 'innerHeight', 'getComputedStyle', 'matchMedia', 'screen'].map((name) => [name, SCREEN])),
  ...Object.fromEntries(['localStorage', 'sessionStorage', 'indexedDB', 'location', 'history'].map((name) => [name, 'it has no address and no storage: it reads the page and the answers'])),
  Intl: "write a value with dashboard.format(value, 'eur')",
  console: 'write what you check in the page',
  eval: 'it runs no code made from a text',
  Function: 'it runs no code made from a text',
};

// What an inert document lacks, or leaves without effect: refused rather than ignored
const EVENTS = ['addEventListener', 'removeEventListener', 'dispatchEvent', 'click', 'focus', 'blur', 'submit'];
const LAYOUT = ['getBoundingClientRect', 'getClientRects', 'offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft', 'offsetParent', 'clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight',
  'scrollTop', 'scrollLeft', 'scrollIntoView', 'scrollTo', 'animate', 'checkVisibility'];
const HANDLERS = ['onclick', 'onchange', 'oninput', 'onsubmit', 'onload', 'onerror', 'onkeydown', 'onkeyup', 'onmouseover', 'onmouseout', 'onmouseenter', 'onmouseleave', 'onfocus', 'onblur', 'onpointerdown'];
const DOCUMENT = { write: "document.body.insertAdjacentHTML('beforeend', html)", writeln: "document.body.insertAdjacentHTML('beforeend', html)", open: 'the page as it is', close: 'the page as it is', cookie: 'the page and the answers only', defaultView: 'window' };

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

// The `dashboard` of a script: what window.dashboard reads (dashboardReaders), and nothing it writes or asks.
// ids: the answers the script loaded; reads: the `reads` of its tag, or null
function readOnly(dashboard, { ids, reads }, refuse) {
  const loaded = (id) => {
    if (!ids.includes(id)) {
      refuse(`dashboard: the answer of "${id}"`, `the script loaded ${ids.join(', ') || 'no answer'}${reads ? `; add it to reads="${reads.join(' ')}"` : '; it is not a chart, a table or a key figure of the page with this id'}`);
    }
    return id;
  };
  const answer = (one) => (typeof one === 'string' ? loaded(one) : one);
  const closed = (members, path, why) => new Proxy(Object.freeze(Object.create(null, Object.getOwnPropertyDescriptors(members))), {
    get: (target, name) => (typeof name === 'symbol' ? undefined : Object.hasOwn(target, name) ? target[name] : refuse(`${path}.${name}`, why(name))),
    set: (target, name) => refuse(`${path}.${String(name)} = ...`, 'it is read only'),
  });
  const filters = closed(Object.fromEntries(Object.entries({ get: 0, getAll: 0, getDateRange: 0, getOptions: 0, getView: 0 }).map(([name]) => [name, (...args) => dashboard.filters[name](...args)])), 'dashboard.filters',
    () => 'the script reads the selection (get, getAll, getDateRange, getOptions, getView) and never changes it');
  return closed({
    rows: (id) => dashboard.rows(loaded(id)),
    format: (value, format) => dashboard.format(value, format),
    escape: (text) => dashboard.escape(text),
    labelOf: (one, name) => dashboard.labelOf(answer(one), name),
    formatOf: (one, name) => dashboard.formatOf(answer(one), name),
    filters,
    variables: dashboard.variables,
  }, 'dashboard', (name) => (['query', 'sql'].includes(name) ? "it asks no query: read the rows a component loaded with dashboard.rows('id')" : 'it has rows, format, escape, labelOf, formatOf, filters and variables'));
}

// The members of its `dashboard`: tests/dashboard_script.test.mjs checks window.dashboard has each
export const DASHBOARD_MEMBERS = ['rows', 'format', 'escape', 'labelOf', 'formatOf', 'filters', 'variables'];
export const FILTERS_MEMBERS = ['get', 'getAll', 'getDateRange', 'getOptions', 'getView'];

// Runs `script(scope)` (wrap of dashboard_script.js) on an inert document. day: 'YYYY-MM-DD'. Throws what the script threw, or the
// first thing it was refused, even inside a try or an async function
export function runOn(script, { document, dashboard, day, ids, reads }) {
  let refused = null;
  const refuse = (what, why) => {
    const error = new Error(`${what} is not available in a dashboard script: ${why}.`);
    // (its line is that of the script, not the one of this module)
    error.refused = true;
    refused ||= error;
    throw error;
  };
  const RealDate = Date;
  const window = new Proxy(Object.freeze(Object.create(null)), {
    get: (target, name) => (name === 'document' ? document : name === 'dashboard' ? own.dashboard : typeof name === 'symbol' ? undefined : refuse(`window.${name}`, WHY[name] || 'window has document and dashboard only')),
    has: (target, name) => name === 'document' || name === 'dashboard',
    set: (target, name) => refuse(`window.${String(name)} = ...`, 'keep a value in a variable of the script (const)'),
  });
  const own = { document, dashboard: readOnly(dashboard, { ids, reads }, refuse), window, Date: dateOf(RealDate, day, refuse), Math: mathOf(Math, day) };
  const scope = new Proxy(Object.create(null), {
    has: (target, name) => typeof name === 'string' && !LANGUAGE.has(name),
    get: (target, name) => (typeof name === 'symbol' ? undefined : Object.hasOwn(own, name) ? own[name] : refuse(name, WHY[name] || 'it has document, dashboard and plain JavaScript; a variable is declared with const or let')),
    set: (target, name) => refuse(`${String(name)} = ...`, 'declare a variable with const or let'),
  });
  const back = [];
  const replace = (target, name, descriptor) => {
    const before = Object.getOwnPropertyDescriptor(target, name);
    if (before && !before.configurable) {
      return;
    }
    back.push([target, name, before]);
    Object.defineProperty(target, name, { configurable: true, ...descriptor });
  };
  const refusal = (what, why) => ({ get: () => refuse(what, why), set: () => refuse(what, why) });
  const fold = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const format = "write a value with dashboard.format(value, 'eur')";
  const chain = [];
  for (let proto = Object.getPrototypeOf(document.createElement('div')); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    chain.push(proto);
  }
  const everywhere = (names, why) => names.forEach((name) => {
    const holders = chain.filter((proto) => Object.hasOwn(proto, name));
    (holders.length ? holders : chain.slice(-1)).forEach((proto) => replace(proto, name, refusal(name, why)));
  });
  try {
    replace(Number.prototype, 'toLocaleString', { value: () => refuse('toLocaleString()', format) });
    replace(Array.prototype, 'toLocaleString', { value: () => refuse('toLocaleString()', format) });
    replace(String.prototype, 'toLocaleUpperCase', { value: () => refuse('toLocaleUpperCase()', 'toUpperCase() is the same everywhere') });
    replace(String.prototype, 'toLocaleLowerCase', { value: () => refuse('toLocaleLowerCase()', 'toLowerCase() is the same everywhere') });
    // One order everywhere: without accents and case first, then the texts as they are
    replace(String.prototype, 'localeCompare', { value(other, locale, options) { return options ? refuse('localeCompare() with options', 'compare the texts or the numbers yourself') : order(fold(String(this)), fold(String(other))) || order(String(this), String(other)); } });
    everywhere([...EVENTS, ...Array.from(new Set([...HANDLERS, ...chain.flatMap((proto) => Object.getOwnPropertyNames(proto).filter((name) => /^on[a-z]+$/.test(name)))]))], ONCE);
    everywhere(LAYOUT, SCREEN);
    everywhere(['attachShadow'], 'write the elements in the page');
    for (const [name, instead] of Object.entries(DOCUMENT)) {
      replace(document, name, refusal(`document.${name}`, `use ${instead}`));
    }
    ['addEventListener', 'dispatchEvent'].forEach((name) => replace(document, name, refusal(`document.${name}`, ONCE)));
    script(scope);
  }
  finally {
    for (const [target, name, before] of back.reverse()) {
      if (before) {
        Object.defineProperty(target, name, before);
      }
      else {
        delete target[name];
      }
    }
  }
  if (refused) {
    throw refused;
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

// Runs the script on a page whose elements are marked, and marks the page it leaves: input of outputs/dashboard_script.js
export function runMarked(script, { document, dashboard, input }) {
  const numbers = new Map(Array.from(document.querySelectorAll(`[${MARK}]`), (element) => [element, element.getAttribute(MARK)]));
  numbers.forEach((number, element) => element.removeAttribute(MARK));
  const found = follow(document);
  runOn(script, { document, dashboard, day: input.day, ids: input.ids, reads: input.reads });
  found().forEach((original, element) => numbers.has(original) && element.setAttribute(MARK, numbers.get(original)));
}
