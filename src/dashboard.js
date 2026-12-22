// The `window.dashboard` contract shared by every connector.
//
// A connector (duckdb-wasm.js, iframe-bridge.js, or your own) only provides an
// "engine" able to run a QuerySpec. This module provides everything else:
// the filter store, date range, options, view, variables, theme and subscriptions.
//
// The view: named values the viewer chooses by clicking (the measure a key figure selects, the dimension opened),
// that components read in their attributes as $name (src/view.js). Next to the options, with the same limits, but
// never part of a query: a change of the view draws again only the components that read it.
// It never touches the network. url_state.js reads the address of the page; query_spec.js says what a filter is.
import { readUrlState } from './url_state.js';
import { isEmptyCondition } from './query_spec.js';
import { isStateResult, readState, answerFromState } from './state_results.js';
import { CONTRACT, showContract } from './capabilities.js';
import { checkAnswer } from './answer.js';
import { dashboardReaders } from './dashboard_read.js';
import { formatValue } from './format.js';
import { localeOf, msg } from './i18n.js';

// The colours of the series, light then dark: the first leads, the second is quiet (a comparison, "others"),
// the rest tell series apart. DEFAULT_PALETTE is the light one, for whoever reads the palette in JavaScript.
export const PALETTE_PAIRS = [
  ['#0e7490', '#22d3ee'], ['#8a93a8', '#7f89a3'], ['#d99a00', '#f2c14e'], ['#c2410c', '#fb923c'], ['#6d28d9', '#a78bfa'],
  ['#15803d', '#4ade80'], ['#1240e0', '#7b97ff'], ['#c2407e', '#ec8ab6'], ['#6b8a1c', '#a7c64f'], ['#b5452f', '#e3846f'],
];
export const DEFAULT_PALETTE = PALETTE_PAIRS.map(([light]) => light);

// The defaults of the --bic-* variables (src/theme.css lists them for a Host to copy). light-dark(): the light value
// on a light page, the dark one where the page says it is dark: data-theme="dark" on <html>, or a color-scheme of
// its own (layout.css follows the system unless data-theme says otherwise). In the layer "bic", declared first: any
// rule of the page wins, whatever its order or specificity. tests/theme.test.mjs keeps src/theme.css the same.
export const THEME_VARIABLES = {
  '--bic-bg': 'light-dark(#ffffff, #11162a)',
  '--bic-fg': 'light-dark(#141413, #e9ecf5)',
  '--bic-muted': 'light-dark(#73726c, #a2aac0)',
  '--bic-border': 'light-dark(#e3e0d5, #2f3846)',
  '--bic-ground': 'light-dark(#faf9f5, #151a22)',
  '--bic-primary': 'light-dark(#0e7490, #22d3ee)',
  '--bic-accent': 'light-dark(#e63e0c, #ff7a4d)',
  '--bic-success': 'light-dark(#0b7a3e, #4fd08a)',
  '--bic-error': 'light-dark(#c62a1f, #ff7b6e)',
  '--bic-warning': 'light-dark(#9a5b00, #f2b347)',
  '--bic-palette': PALETTE_PAIRS.map(([light, dark]) => `light-dark(${light}, ${dark})`).join(', '),
  '--bic-radius': '.25rem',
  '--bic-gap': '1rem',
};

const THEME_CSS = `
@layer bic {
  :root {
${Object.entries(THEME_VARIABLES).map(([name, value]) => `    ${name}: ${value};`).join('\n')}
  }
  :root[data-theme="dark"] { color-scheme: dark; }
  :root[data-theme="light"] { color-scheme: light; }
}
/* Hidden by the dashboard script (src/dashboard_script_dom.js) */
[data-bic-hidden] { display: none !important; }
/* Print: light colours whatever the theme (a browser drops the backgrounds, light text would not show), and
   three classes for the author: page-break, print-only, no-print */
@media print {
  :root, :root[data-theme="dark"] { color-scheme: light !important; }
  .page-break { break-before: page; }
  .no-print { display: none !important; }
}
@media not print {
  .print-only { display: none !important; }
}`;

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// No filter: nothing, an empty list, or a condition that asks for nothing ({ contains: "" }, { between: [null, null] })
const isEmpty = (value) => value === null || value === undefined || (Array.isArray(value) && value.length === 0) || isEmptyCondition(value);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);


export function createDashboard(engine, initialState = {}) {
  const doc = globalThis.document;
  const state = {
    filters: {},
    dateRange: null,
    options: {},
    view: {},
    variables: {},
    theme: { mode: doc?.documentElement?.dataset?.theme === 'dark' ? 'dark' : 'light', palette: DEFAULT_PALETTE },
    ...clone(initialState),
  };
  const listeners = new Set();
  // required="...": key (a dimension, or "period") -> Map(owner -> label)
  const required = new Map();

  if (doc?.head && !doc.getElementById('bic-theme')) {
    const style = doc.createElement('style');
    style.id = 'bic-theme';
    style.textContent = THEME_CSS;
    doc.head.prepend(style);
  }

  function emit(type, detail = {}) {
    for (const callback of Array.from(listeners)) {
      try {
        callback({ type, ...detail });
      }
      catch (error) {
        console.error(error);
      }
    }
  }

  // A change made in this page (click on a chart, filter component...)
  function changed(type) {
    emit(type);
    engine.onLocalChange?.({
      filters: clone(state.filters),
      dateRange: clone(state.dateRange),
      options: clone(state.options),
      view: clone(state.view),
    });
  }

  // What a script reads: rows, format, escape, labelOf, formatOf (dashboard_read.js, the same for a dashboard script)
  const read = dashboardReaders({
    state: () => state,
    answerOf: (id) => doc?.getElementById(id)?.last_result ?? null,
    formatText: (value, format) => formatValue(value, format, { locale: localeOf(doc?.documentElement) }),
  });

  const filters = {
    ...read.filters,
    set(dimension, value) {
      if (isEmpty(value)) {
        delete state.filters[dimension];
      }
      else {
        state.filters[dimension] = clone(value);
      }
      changed('filters');
    },
    // Simple click: select the value (or unselect it if it was the only one selected).
    // Ctrl/Cmd + click (`multi: true`): add / remove the value from the selection.
    // A click on a dimension that holds a condition (a range, a text) replaces it.
    toggle(dimension, value, { multi = false } = {}) {
      const asked = state.filters[dimension];
      const current = isEmpty(asked) || isObject(asked) ? [] : [].concat(asked);
      let next;
      if (multi) {
        next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
      }
      else {
        next = current.length === 1 && current[0] === value ? [] : [value];
      }
      filters.set(dimension, next.length > 1 ? next : next[0]);
    },
    clear() {
      state.filters = {};
      changed('filters');
    },
    setDateRange(range) {
      state.dateRange = range ? [String(range[0]), String(range[1])] : null;
      changed('dateRange');
    },
    // required: the components of the page wait while this filter has no value. `key` is a dimension, or
    // "period"; `owner` is who asks (a filter element), so that it is counted once. Returns a function that
    // stops it. Not an access rule: a server must not rely on it.
    require(key, label = key, owner = Symbol(key)) {
      const before = filters.missing().length;
      const owners = required.get(key) || required.set(key, new Map()).get(key);
      owners.set(owner, label);
      if (filters.missing().length !== before) {
        emit('filters');
      }
      return () => {
        if (owners.get(owner) === undefined) {
          return;
        }
        const missingBefore = filters.missing().length;
        owners.delete(owner);
        if (!owners.size) {
          required.delete(key);
        }
        if (filters.missing().length !== missingBefore) {
          emit('filters');
        }
      };
    },
    // The required filters that have no value yet: [{ key, label }]
    missing() {
      return Array.from(required).filter(([key]) => (key === 'period' ? !state.dateRange : isEmpty(state.filters[key])))
        .map(([key, owners]) => ({ key, label: owners.values().next().value }));
    },
    setOption(key, value) {
      if (value === null || value === undefined) {
        delete state.options[key];
      }
      else {
        state.options[key] = value;
      }
      changed('options');
    },
    // The view (src/view.js), read with getView: a value is a text, a number or a boolean; null removes it
    setView(name, value) {
      if (same(state.view[name] ?? null, value ?? null)) {
        return;
      }
      if (value === null || value === undefined) {
        delete state.view[name];
      }
      else {
        state.view[name] = value;
      }
      changed('view');
    },
  };

  // State pushed by the connector / the Host (STATE_SYNC). Never echoed back to the Host.
  function sync(payload = {}) {
    for (const key of ['filters', 'dateRange', 'options', 'view', 'variables', 'theme']) {
      if (payload[key] === undefined) {
        continue;
      }
      const value = key === 'theme' ? { ...state.theme, ...payload.theme } : (payload[key] ?? (key === 'dateRange' ? null : {}));
      if (same(state[key], value)) {
        continue;
      }
      state[key] = clone(value);
      if (key === 'theme' && doc?.documentElement) {
        doc.documentElement.dataset.theme = state.theme.mode;
      }
      emit(key);
    }
  }

  // Custom scripts can omit `filters` / `date_range`: the current global state is used. Every query says the
  // contract of this library, unless the script names one itself: the engine refuses one it does not answer.
  function withState(spec) {
    return {
      ...spec,
      contract: Object.hasOwn(spec, 'contract') ? spec.contract : CONTRACT,
      mode: spec.mode || (spec.table ? 'table' : 'semantic'),
      filters: spec.filters === undefined ? clone(state.filters) : spec.filters,
      date_range: spec.date_range === undefined ? clone(state.dateRange) : spec.date_range,
    };
  }

  // Resolved when the connector knows the initial state (first STATE_SYNC of a Host).
  // Queries wait for it, so that they never run with a stale state.
  const whenReady = Promise.resolve(engine.whenReady);

  // Queries in flight by their spec: two components that ask the same (a <bi-value> and a <score-card> of the same
  // measure) share one. A shared query dropped for the component that sent it (AbortError: the connector drops the
  // previous query of a key) is sent again for the other one, alone. Each gets its own copy of the answer.
  const inflight = new Map();
  const copy = (result) => (result && Array.isArray(result.rows) ? { ...result, rows: [...result.rows] } : result);
  const send = (spec, options) => {
    // The same spec with the same options (timeout...), from another component: a component that asks again
    // replaces its own query, it does not share it
    const { key = null, ...rest } = options;
    const id = typeof spec === 'object' && spec ? JSON.stringify([spec, rest]) : null;
    const shared = id ? inflight.get(id) : null;
    if (shared && shared.key !== key) {
      return shared.promise.then(copy, (error) => {
        if (error?.name === 'AbortError') {
          return engine.query(spec, { timeoutMs: 30000, ...options });
        }
        throw error;
      });
    }
    const promise = engine.query(spec, { timeoutMs: 30000, ...options });
    if (id) {
      const entry = { promise, key };
      inflight.set(id, entry);
      const done = () => {
        if (inflight.get(id) === entry) {
          inflight.delete(id);
        }
      };
      promise.then(done, done);
    }
    return promise.then(copy);
  };

  const dashboard = {
    whenReady,
    query(specOrQueryId, options = {}) {
      return whenReady.then(() => {
        const spec = typeof specOrQueryId === 'string' ? specOrQueryId : withState(specOrQueryId);
        // A result of query_data (table="q_..."): read from its entry of state in the page (state_results.js),
        // never from the engine. Without its entry, the figures were not kept: no query in its place.
        if (spec && spec.mode === 'table' && isStateResult(spec.table)) {
          const id = spec.table.trim();
          const entry = readState(doc, id);
          if (!entry) {
            throw new Error(msg('error.not_kept', { id }, doc?.documentElement));
          }
          return answerFromState(id, entry, spec);
        }
        return send(spec, options).then((answer) => {
          // An answer of another contract, or of none, is not read: its shape may not be the one the components
          // draw. The component shows the message in its place.
          if (answer?.contract !== CONTRACT) {
            throw new Error(msg('error.contract', { got: showContract(answer?.contract), contract: CONTRACT }, doc?.documentElement));
          }
          // Its `columns` describe its rows (src/answer.js): an answer without them, or with the `meta` keys of
          // contract 1, is refused with what to write instead.
          return checkAnswer(spec, answer);
        });
      });
    },
    filters,
    rows: read.rows,
    format: read.format,
    escape: read.escape,
    labelOf: read.labelOf,
    formatOf: read.formatOf,
    get variables() {
      return read.variables;
    },
    get theme() {
      return clone(state.theme);
    },
    subscribe(callback) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    registerSource(sourceConfig) {
      if (!engine.registerSource) {
        console.warn('registerSource is ignored by this connector: data sources live on the Host side.');
        return Promise.resolve();
      }
      return engine.registerSource(sourceConfig);
    },
    ready() {
      engine.ready?.();
    },
    sync,
  };
  // Only a connector able to save a file has it: a component shows its download button when it is there.
  if (engine.download) {
    dashboard.download = (file) => Promise.resolve(engine.download(file));
  }
  // Only a connector able to open a page has it: a <data-table link="..."> draws its links when it is there
  if (engine.open) {
    dashboard.open = (url) => Promise.resolve(engine.open(String(url)));
  }

  return { dashboard, sync, emit };
}


// Publishes the dashboard on `window` and wakes up the components waiting for it.
//
// A page with <url-state> gets the selection of its address here, before anyone sees the dashboard: the
// filters then find a value and leave their `default` aside, and the first queries already ask for the view
// of the link. The element does not need to be defined, nor to come before the filters: it only needs to be
// in the page, which it is when a connector installs a dashboard (the page is parsed, or a page inserted
// without reloading is in the document before its elements are connected). `address: false` (the sandboxed
// frame) leaves the address to the Host.
//
// The required filters of the page are read here too, before any component queries: a component that comes
// first in the page waits all the same.
export function installDashboard(dashboard, win = globalThis.window, { address = true } = {}) {
  const element = address ? win.document?.querySelector?.('url-state') : null;
  if (element) {
    applyAddress(dashboard, readUrlState({ ...urlStateSettings(element), window: win }));
  }
  for (const filter of win.document?.querySelectorAll?.('value-filter[required], period-filter[required]') || []) {
    const requirement = requirementOf(filter);
    if (requirement) {
      dashboard.filters.require(requirement.key, requirement.label, filter);
    }
  }
  win.dashboard = dashboard;
  win.document?.dispatchEvent(new CustomEvent('dashboard-ready'));
  return dashboard;
}


// What a filter element with `required` asks for: { key, label }, or null. Read from its attributes: it may not
// be defined yet. The key is its dimension, or "period"; the label is its `label`.
export function requirementOf(element) {
  if (!element.hasAttribute('required') || element.getAttribute('required') === 'false') {
    return null;
  }
  if (element.localName === 'value-filter') {
    const dimension = element.getAttribute('dimension');
    return dimension ? { key: dimension, label: element.getAttribute('label') || dimension } : null;
  }
  return element.localName === 'period-filter' ? { key: 'period', label: null } : null;
}

// The settings of a <url-state> element, read from its attributes: it may not be defined yet (as its
// `settings` in components/url_state.js)
function urlStateSettings(element) {
  return { prefix: element.getAttribute('prefix') || '', mode: element.getAttribute('mode') || undefined };
}

// Lays the selection of an address over the one the dashboard has, filter by filter and option by option:
// what the address does not have keeps its value (and its `default`, when it comes later).
export function applyAddress(dashboard, { filters, dateRange, options, view }) {
  const state = {
    ...(filters ? { filters: { ...dashboard.filters.getAll(), ...filters } } : {}),
    ...(dateRange ? { dateRange } : {}),
    ...(options ? { options: { ...dashboard.filters.getOptions(), ...options } } : {}),
    ...(view ? { view: { ...dashboard.filters.getView(), ...view } } : {}),
  };
  if (Object.keys(state).length) {
    dashboard.sync(state);
  }
}
