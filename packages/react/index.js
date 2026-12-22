// BI Components for React: one component per tag, a <Dashboard> for the callbacks of the page, and a
// <SandboxedDashboard> for dashboards written by someone else (embedDashboard).
//
//   import { Dashboard, SourceApi, ScoreCard, BarChart } from 'bi-components/react';
//
//   <Dashboard onChange={(state) => save(state.filters)}>
//     <SourceApi url="/api/queries" headers={() => ({ authorization: `Bearer ${token()}` })} />
//     <ScoreCard measure="revenue" compare="year" />
//     <BarChart measure="revenue" by="country" breakdownBy="channel" />
//   </Dashboard>
//
// Props are the attributes of the tag, in camelCase (breakdownBy) or as in HTML ('breakdown-by'). The components
// are imported once, by the first wrapper shown, in the browser only: server rendering (Next.js) writes the tags
// and the browser draws them. React 18 and 19. No JSX here: this file runs as it is, with no build.
import { createElement, forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, Fragment } from 'react';
import { TAGS, componentName, loadComponents, mountSandbox, toAttributes, watchDashboard } from '../core.js';

export { loadComponents };

// useLayoutEffect warns in server rendering, where it never runs anyway
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

// The element, for the wrapper and for the `ref` of the application
function useElement(ref) {
  const element = useRef(null);
  useImperativeHandle(ref, () => element.current, []);
  return element;
}

function render(tag, element, props) {
  const { children, className, style, ...rest } = props;
  const { attributes, listeners } = toAttributes(rest);
  // `class`, not className: React 18 writes className as is on a custom element
  return createElement(tag, { ref: element, class: className, style, ...listeners, ...attributes }, children);
}

function wrap(tag) {
  const Component = forwardRef(function Tag(props, ref) {
    const element = useElement(ref);
    useEffect(() => {
      loadComponents();
    }, []);
    return render(tag, element, props);
  });
  Component.displayName = componentName(tag);
  return Component;
}

// <source-api> and <source-cube>: `headers` (an object, or a function called for each request) is a property,
// not an attribute. The element gets one function, set before its first request, which reads the latest
// props: a new function at each render never makes the components ask again.
function withHeaders(tag) {
  const Component = forwardRef(function Source({ headers, ...props }, ref) {
    const element = useElement(ref);
    const latest = useRef(headers);
    latest.current = headers;
    useIsomorphicLayoutEffect(() => {
      element.current.headers = (dashboard) => (typeof latest.current === 'function' ? latest.current(dashboard) : latest.current || {});
    }, []);
    useEffect(() => {
      loadComponents();
    }, []);
    return render(tag, element, props);
  });
  Component.displayName = componentName(tag);
  return Component;
}
const SourceApi = withHeaders('source-api');
const SourceCube = withHeaders('source-cube');

// <source-supabase>: `client`, the supabase-js client of the application, is a property: its session gives the
// user's JWT. Set before the first query; another client makes the components ask again.
const SourceSupabase = forwardRef(function SourceSupabase({ client, ...props }, ref) {
  const element = useElement(ref);
  useIsomorphicLayoutEffect(() => {
    if (client !== undefined && element.current.client !== client) {
      element.current.client = client;
    }
  }, [client]);
  useEffect(() => {
    loadComponents();
  }, []);
  return render('source-supabase', element, props);
});
SourceSupabase.displayName = 'SourceSupabase';

// <source-table>: `data`, a list of records from the state of the application, instead of `url`. A new list
// loads the table again and refreshes its components.
const SourceTable = forwardRef(function SourceTable({ data, ...props }, ref) {
  const element = useElement(ref);
  useIsomorphicLayoutEffect(() => {
    if (data === undefined) {
      return;
    }
    const table = element.current;
    table.data = data;
    // Not defined yet (the components are still loading): it reads `data` when it starts. Defined: it was
    // connected without the data, or with the previous list, and loads again.
    if (typeof table.load === 'function') {
      table.load(true);
    }
  }, [data]);
  useEffect(() => {
    loadComponents();
  }, []);
  return render('source-table', element, props);
});
SourceTable.displayName = 'SourceTable';

const SPECIAL = { 'source-api': SourceApi, 'source-cube': SourceCube, 'source-supabase': SourceSupabase, 'source-table': SourceTable };
const COMPONENTS = Object.fromEntries(TAGS.map((tag) => [componentName(tag), SPECIAL[tag] || wrap(tag)]));

export const {
  BarChart, LineChart, AreaChart, PieChart, DoughnutChart,
  ScatterChart, HistogramChart, HeatmapChart, FunnelChart, WaterfallChart,
  ScoreCard, BiValue, DataTable, LeaderboardTable, PeriodTable,
  PeriodFilter, ValueFilter, OptionFilter, ActiveFilters, UrlState, StaticData,
  TabGroup, BiRow, BiDashboard, BiMarkdown,
  SourceView,
  BarChartGrid, MeasuresExplorer, TablesList, TableColumns,
  OutputEmail, OutputTeams, OutputSlack, OutputGoogleChat, OutputXlsx, OutputPng,
} = COMPONENTS;
export { SourceApi, SourceCube, SourceSupabase, SourceTable };

// The callbacks of the dashboard of the page (the tags rendered by this app, with <SourceApi> or <SourceTable>):
// - onChange(state, change): the viewer changed a filter, the period, an option; state is
//   { filters, dateRange, options, view, variables, theme } and change.type says what changed;
// - onEvent(event): what happens, to log it (query, query_refused, first_figure...: see Observability);
// - onReady(dashboard): the dashboard, once per <SourceApi> (window.dashboard: filters.set(), query()...).
// It renders its children as they are, with no element around them.
export function Dashboard({ children, onChange, onEvent, onReady }) {
  const latest = useRef({});
  latest.current = { onChange, onEvent, onReady };
  useEffect(() => {
    loadComponents();
    return watchDashboard(() => latest.current);
  }, []);
  return createElement(Fragment, null, children);
}

// A dashboard written by someone else (a model, a user), in a sandboxed frame: embedDashboard in a <div>.
// Props are the options of embedDashboard (html, resolveQuery, components, resources, css, theme, lang, state,
// onStateChange, onEvent, onReady, downloads, links...), plus className and style for the <div>.
// - A new `html` loads it in the same frame; a new `theme` changes the mode without reloading.
// - Functions (resolveQuery, onStateChange...) are read at each call: a new function never reloads.
// - The other options are read once: give the component another `key` to start again with new ones.
// The ref gives the dashboard of embedDashboard (setState, load, print, emit...), null until it is shown.
export const SandboxedDashboard = forwardRef(function SandboxedDashboard({ className, style, ...options }, ref) {
  const container = useRef(null);
  const latest = useRef(options);
  latest.current = options;
  const [dashboard, setDashboard] = useState(null);
  useImperativeHandle(ref, () => dashboard, [dashboard]);
  useEffect(() => {
    const sandbox = mountSandbox(container.current, () => latest.current);
    sandbox.ready.then(setDashboard);
    return () => sandbox.destroy();
  }, []);
  // Once shown, later values of html and theme go to the same frame (it was created with the first ones)
  const shown = useRef({ html: options.html, theme: options.theme });
  useEffect(() => {
    if (!dashboard) {
      return;
    }
    if (options.html !== shown.current.html) {
      dashboard.load(options.html);
    }
    if (options.theme && options.theme !== shown.current.theme) {
      dashboard.setState({ theme: { mode: options.theme } });
    }
    shown.current = { html: options.html, theme: options.theme };
  }, [dashboard, options.html, options.theme]);
  // 600px high unless the frame takes the height of its dashboard (autoHeight)
  return createElement('div', { ref: container, className, style: options.autoHeight ? style : { height: 600, ...style } });
});
