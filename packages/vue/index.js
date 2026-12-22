// BI Components for Vue 3: one component per tag, a <Dashboard> for the events of the page, and a
// <SandboxedDashboard> for dashboards written by someone else (embedDashboard).
//
//   import { Dashboard, SourceApi, ScoreCard, BarChart } from 'bi-components/vue';
//
//   <Dashboard @change="(state) => save(state.filters)">
//     <SourceApi url="/api/queries" :headers="() => ({ authorization: `Bearer ${token()}` })" />
//     <ScoreCard measure="revenue" compare="year" />
//     <BarChart measure="revenue" by="country" breakdown-by="channel" />
//   </Dashboard>
//
// Attributes are written as in HTML (breakdown-by) or in camelCase (:breakdownBy). Vue needs no
// `isCustomElement` setting for these components. The components are imported once, by the first wrapper
// mounted, in the browser only. No single-file component here: this file runs as it is, with no build.
import { defineComponent, h, onBeforeUnmount, onMounted, ref, shallowRef, watch, withDirectives } from 'vue';
import { TAGS, componentName, loadComponents, mountSandbox, toAttributes, watchDashboard } from '../core.js';

export { loadComponents };

function render(tag, attrs, slots, element) {
  const { class: className, style, ...rest } = attrs;
  const { attributes, listeners } = toAttributes(rest);
  const props = { ref: element, ...listeners, ...attributes };
  if (className) {
    props.class = className;
  }
  if (style) {
    props.style = style;
  }
  return h(tag, props, slots.default?.());
}

function wrap(tag) {
  return defineComponent({
    name: componentName(tag),
    inheritAttrs: false,
    setup(_, { attrs, slots, expose }) {
      const element = ref(null);
      expose({ element });
      onMounted(loadComponents);
      return () => render(tag, attrs, slots, element);
    },
  });
}

// <source-api> and <source-cube>: `headers` (an object, or a function called for each request) is a property,
// not an attribute. The element gets one function, set before its first request, which reads the latest prop.
// A directive, whose `created` runs before Vue puts the element in the page
const headersDirective = {
  created(element, binding) {
    element.headers = (dashboard) => {
      const headers = binding.instance.$props.headers;
      return typeof headers === 'function' ? headers(dashboard) : headers || {};
    };
  },
};

function withHeaders(tag) {
  return defineComponent({
    name: componentName(tag),
    inheritAttrs: false,
    props: { headers: { type: [Object, Function], default: undefined } },
    setup(_, { attrs, slots, expose }) {
      const element = ref(null);
      expose({ element });
      onMounted(loadComponents);
      return () => withDirectives(render(tag, attrs, slots, element), [[headersDirective]]);
    },
  });
}
export const SourceApi = withHeaders('source-api');
export const SourceCube = withHeaders('source-cube');

// <source-supabase>: `client`, the supabase-js client of the application, is a property: its session gives the
// user's JWT. Set before Vue puts the element in the page; another client makes the components ask again.
const clientDirective = {
  created(element, binding) {
    if (binding.value !== undefined) {
      element.client = binding.value;
    }
  },
  updated(element, binding) {
    if (binding.value !== undefined && element.client !== binding.value) {
      element.client = binding.value;
    }
  },
};

export const SourceSupabase = defineComponent({
  name: 'SourceSupabase',
  inheritAttrs: false,
  props: { client: { type: Object, default: undefined } },
  setup(props, { attrs, slots, expose }) {
    const element = ref(null);
    expose({ element });
    onMounted(loadComponents);
    return () => withDirectives(render('source-supabase', attrs, slots, element), [[clientDirective, props.client]]);
  },
});

// <source-table>: `data`, a list of records, instead of `url`. A new list loads the table again.
export const SourceTable = defineComponent({
  name: 'SourceTable',
  inheritAttrs: false,
  props: { data: { type: Array, default: undefined } },
  setup(props, { attrs, slots, expose }) {
    const element = ref(null);
    expose({ element });
    const give = () => {
      const table = element.value;
      if (!table || props.data === undefined) {
        return;
      }
      table.data = props.data;
      // Not defined yet: it reads `data` when it starts. Defined: it loads again.
      if (typeof table.load === 'function') {
        table.load(true);
      }
    };
    onMounted(() => {
      give();
      loadComponents();
    });
    watch(() => props.data, give);
    return () => render('source-table', attrs, slots, element);
  },
});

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

// The events of the dashboard of the page (the tags of this app, with <SourceApi> or <SourceTable>):
// - change (state, change): the viewer changed a filter, the period, an option; state is
//   { filters, dateRange, options, view, variables, theme } and change.type says what changed;
// - event (event): what happens, to log it (query, query_refused, first_figure...: see Observability);
// - ready (dashboard): the dashboard, once per <SourceApi> (window.dashboard: filters.set(), query()...).
// It renders its children as they are, with no element around them.
export const Dashboard = defineComponent({
  name: 'Dashboard',
  emits: ['change', 'event', 'ready'],
  setup(_, { emit, slots }) {
    let stop = () => {};
    onMounted(() => {
      loadComponents();
      stop = watchDashboard(() => ({
        onChange: (state, change) => emit('change', state, change),
        onEvent: (event) => emit('event', event),
        onReady: (dashboard) => emit('ready', dashboard),
      }));
    });
    onBeforeUnmount(() => stop());
    return () => slots.default?.();
  },
});

// A dashboard written by someone else (a model, a user), in a sandboxed frame: embedDashboard in a <div>.
// Props are the options of embedDashboard (html, resolveQuery, components, resources, css, theme, lang, state,
// downloads, links...); its callbacks are events: @state-change, @event, @ready (with the dashboard),
// @runtime-error, @log.
// - A new `html` loads it in the same frame; a new `theme` changes the mode without reloading.
// - The other options are read once: give the component another `key` to start again with new ones.
// The ref exposes `dashboard`, the one of embedDashboard (setState, load, print, emit...), null until shown.
const OPTION_PROPS = [
  'html', 'components', 'resources', 'css', 'theme', 'lang', 'title', 'base',
  'resolveQuery', 'state', 'valuesMeasure', 'comparisons', 'maxLimit', 'sanitizeParams', 'maxPendingQueries',
  'downloads', 'print', 'autoHeight', 'links', 'dashboardId',
];
// true, false or a value: written as a bare attribute (auto-height), it is true
const FLAGS = { downloads: [Boolean, Function], print: Boolean, autoHeight: [Boolean, Number] };
const EVENTS = { onStateChange: 'state-change', onEvent: 'event', onReady: 'ready', onRuntimeError: 'runtime-error', onLog: 'log' };

export const SandboxedDashboard = defineComponent({
  name: 'SandboxedDashboard',
  props: Object.fromEntries(OPTION_PROPS.map((name) => [name, { type: FLAGS[name], default: undefined }])),
  emits: Object.values(EVENTS),
  setup(props, { emit, expose }) {
    const container = ref(null);
    const dashboard = shallowRef(null);
    expose({ dashboard });
    let sandbox;
    const options = () => ({
      ...Object.fromEntries(OPTION_PROPS.map((name) => [name, props[name]])),
      ...Object.fromEntries(Object.entries(EVENTS).map(([option, event]) => [option, (...args) => emit(event, ...args)])),
    });
    onMounted(() => {
      const first = { html: props.html, theme: props.theme };
      sandbox = mountSandbox(container.value, options);
      sandbox.ready.then((shown) => {
        dashboard.value = shown;
        // Changed while the Host module was loading
        if (shown && props.html !== first.html) {
          shown.load(props.html);
        }
        if (shown && props.theme && props.theme !== first.theme) {
          shown.setState({ theme: { mode: props.theme } });
        }
      });
    });
    onBeforeUnmount(() => sandbox?.destroy());
    watch(() => props.html, (html) => dashboard.value?.load(html));
    watch(() => props.theme, (mode) => mode && dashboard.value?.setState({ theme: { mode } }));
    // 600px high unless the frame takes the height of its dashboard (autoHeight)
    return () => h('div', { ref: container, style: props.autoHeight ? undefined : { height: '600px' } });
  },
});
