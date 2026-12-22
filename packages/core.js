// What the React and Vue wrappers share (packages/react, packages/vue): no framework here, only the tags.
//
// - TAGS: every tag of BI Components (src/manifest.js), with the name of its wrapper: 'bar-chart' -> BarChart.
// - toAttributes(props): the props of a wrapper as the attributes of its tag.
// - loadComponents(): imports dist/bi-components.js once, in the browser, unless the page already has it.
// - watchDashboard({ onChange, onEvent, onReady }): the callbacks of a page with <source-api> or <source-table>.
// - mountSandbox(container, options): embedDashboard, imported when the first sandbox is shown.
//
// Plain ES modules, no build: the published files are these ones. tests/wrappers.test.mjs keeps TAGS the tags of the
// manifest, in its order.

export const TAGS = [
  'bar-chart', 'line-chart', 'area-chart', 'pie-chart', 'doughnut-chart',
  'scatter-chart', 'histogram-chart', 'heatmap-chart', 'funnel-chart', 'waterfall-chart',
  'score-card', 'bi-value', 'data-table', 'leaderboard-table', 'period-table',
  'active-filters', 'bar-chart-grid', 'measures-explorer', 'tables-list', 'table-columns',
  'period-filter', 'value-filter', 'option-filter', 'tab-group', 'bi-markdown', 'bi-row', 'bi-dashboard', 'url-state', 'static-data',
  'source-table', 'source-view', 'source-api', 'source-cube', 'source-supabase',
  'output-email', 'output-teams', 'output-slack', 'output-google-chat', 'output-xlsx', 'output-png',
];

// 'bar-chart' -> 'BarChart'
export const componentName = (tag) => tag.replace(/(^|-)([a-z])/g, (_, dash, letter) => letter.toUpperCase());

// 'breakdownBy' -> 'breakdown-by'; a name already written with dashes ('breakdown-by', 'data-x') is kept
export const attributeName = (prop) => (prop.includes('-') ? prop : prop.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`));

// A listener of the framework (onClick, onDataLoaded): left to it, never written as an attribute
export const isListener = (prop) => /^on[A-Z]/.test(prop);

// The props of a wrapper -> { attributes, listeners }. Values, as an author would write them in HTML:
// - true: the attribute with no value (horizontal, search, stacked); false, null, undefined: no attribute;
// - a number: its text (limit={10});
// - an object or a list: its JSON (body={{ workspace: 'emea' }});
// - a function: left out (only `headers` of <source-api> and <source-cube> takes one, as a property: see the wrappers;
//   `client` of <source-supabase> is a property too).
export function toAttributes(props) {
  const attributes = {};
  const listeners = {};
  for (const [prop, value] of Object.entries(props)) {
    if (isListener(prop)) {
      listeners[prop] = value;
      continue;
    }
    if (value === false || value === null || value === undefined || typeof value === 'function') {
      continue;
    }
    attributes[attributeName(prop)] = value === true ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
  return { attributes, listeners };
}

// The components, once per page, in the browser only (server rendering never runs them). A page that loads
// dist/bi-components.js with a <script> tag keeps it: the tags are already defined, nothing is imported.
let loading;
export function loadComponents() {
  if (typeof window === 'undefined' || typeof customElements === 'undefined') {
    return Promise.resolve(false);
  }
  if (customElements.get('bar-chart')) {
    return Promise.resolve(true);
  }
  loading ||= import('../dist/bi-components.js').then(() => true);
  return loading;
}

// The state of a dashboard, as a Host gets it: { filters, dateRange, options, view, variables, theme }
export function dashboardState(dashboard) {
  return {
    filters: dashboard.filters.getAll(),
    dateRange: dashboard.filters.getDateRange(),
    options: dashboard.filters.getOptions(),
    variables: { ...dashboard.variables },
    theme: dashboard.theme,
  };
}

// Follows `window.dashboard` of the page, which a new <source-api> replaces (a page reached without
// reloading): `callbacks()` gives the current callbacks, so that a component never subscribes again for a
// new function. Returns a function that stops.
// - onReady(dashboard): each dashboard of the page, once;
// - onChange(state, change): a filter, the period, an option, a variable or the theme changed; `change.type` says
//   which (filters, dateRange, options, variables, theme);
// - onEvent(event): the events of observability (`bic:event`: query, query_refused, first_figure...).
export function watchDashboard(callbacks) {
  if (typeof window === 'undefined') {
    return () => {};
  }
  let current = null;
  let unsubscribe = () => {};
  const follow = () => {
    const dashboard = window.dashboard;
    if (!dashboard || dashboard === current || typeof dashboard.subscribe !== 'function') {
      return;
    }
    current = dashboard;
    unsubscribe();
    unsubscribe = dashboard.subscribe((change) => callbacks().onChange?.(dashboardState(dashboard), change));
    callbacks().onReady?.(dashboard);
  };
  const event = (domEvent) => callbacks().onEvent?.(domEvent.detail);
  document.addEventListener('dashboard-ready', follow);
  document.addEventListener('bic:event', event);
  follow();
  return () => {
    unsubscribe();
    document.removeEventListener('dashboard-ready', follow);
    document.removeEventListener('bic:event', event);
  };
}

// The options of embedDashboard a wrapper takes as props (src/connectors/host-bridge.js)
export const SANDBOX_OPTIONS = [
  'html', 'components', 'resources', 'css', 'theme', 'lang', 'title', 'base',
  'resolveQuery', 'state', 'valuesMeasure', 'comparisons', 'maxLimit', 'sanitizeParams', 'maxPendingQueries',
  'onReady', 'onStateChange', 'onRuntimeError', 'onLog', 'onEvent',
  'downloads', 'print', 'autoHeight', 'links', 'dashboardId',
];

// embedDashboard in `container`, imported the first time (the Host module stays out of a page that shows no
// sandbox). `options()` gives the current props: each function among them (resolveQuery, onStateChange...) is
// called through it, so a new function given by a render is used without creating the frame again.
// Returns { ready: Promise<dashboard | null>, dashboard, destroy() }; `ready` gives null when destroyed first.
export function mountSandbox(container, options) {
  const handle = { dashboard: null, stopped: false };
  const initial = options();
  const given = {};
  for (const name of SANDBOX_OPTIONS) {
    const value = initial[name];
    if (value === undefined) {
      continue;  // embedDashboard keeps its own default (components: the bi-components.js next to it)
    }
    given[name] = typeof value === 'function' ? (...args) => call(name, args) : value;
  }
  // The latest function of a prop; onReady also gets the dashboard, as the other wrappers' onReady
  const call = (name, args) => {
    const latest = options()[name];
    return typeof latest === 'function' ? latest(...(name === 'onReady' ? [handle.dashboard] : args)) : undefined;
  };
  handle.ready = import('../dist/bi-components-host.js').then(({ embedDashboard }) => {
    if (handle.stopped) {
      return null;
    }
    handle.dashboard = embedDashboard(container, given);
    return handle.dashboard;
  });
  handle.destroy = () => {
    handle.stopped = true;
    handle.dashboard?.destroy();
    handle.dashboard = null;
  };
  return handle;
}
