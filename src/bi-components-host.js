// The source of dist/bi-components-host.js, which `npm run build` makes from it: embedDashboard,
// restrictFilters and validateTableSpec, for a Host that shows dashboards written by someone else.
//
// Import the built file, not this one:
//
//   import { embedDashboard, restrictFilters } from 'https://cdn.jsdelivr.net/npm/bi-components@1.43.0/dist/bi-components-host.js';
//   embedDashboard(container, { html, resolveQuery });
//
// Each frame loads the built bi-components.js next to it (one classic script: a frame never loads the modules
// of src/). `components` gives another address.
import { embedDashboard as embed, restrictFilters } from './connectors/host-bridge.js';
import { validateTableSpec } from './connectors/sql_compiler.js';
import { showMcpDashboard as showMcp } from './mcp_app.js';
import { dashboardToHtml } from './dashboard_json.js';
import { validateDashboard } from './validate.js';
import { bundleManifest } from './manifest.js';

const COMPONENTS = new URL('./bi-components.js', import.meta.url).href;

// `json`: the dashboard in its JSON form (src/dashboard_json.js), in place of `html`
// `bundle`: the manifest of a bundle of your own (bi-components bundle writes it next to the bundle), with
// `components` its address: the dashboard handle validates with it (dashboard.validate(html): its components are
// known, a component of the library it does not hold is an error), as createConversation({ bundle }) does
export function embedDashboard(container, options = {}) {
  const { json, bundle = null, ...rest } = options;
  if (json !== undefined && rest.html !== undefined) {
    throw new Error('embedDashboard takes html or json, not both');
  }
  if (bundle !== null) {
    bundleManifest(bundle);  // a TypeError that says what to build again
    if (rest.components === undefined) {
      throw new Error('embedDashboard: bundle is the manifest of a bundle of your own; give its address too, in components: \'/bi/bi-components-acme.js\'');
    }
  }
  const dashboard = embed(container, { components: COMPONENTS, ...rest, ...(json === undefined ? {} : { html: dashboardToHtml(json) }) });
  // The checks of validateDashboard for a dashboard shown here: a sandboxed frame, and the components it loads
  dashboard.validate = (html, validateOptions = {}) => validateDashboard(html, { setup: 'sandbox', ...validateOptions, ...(bundle ? { bundle } : {}) });
  return dashboard;
}

// Table mode: before resolveQuery, the Host only makes the obvious checks (one expression each, no statement,
// no unsafe function). `validateTableSpec(spec, { sales: ['date', 'revenue'] })` also refuses any other table
// or column, for an engine that runs the expressions as they are.
export { restrictFilters, validateTableSpec };
// resolveQuery on an endpoint of yours, one request per query (each component draws when its answer arrives):
// embedDashboard(container, { html, resolveQuery: httpResolver('/api/queries', { body: () => ({ profile }) }) })
export { httpResolver } from './connectors/http-resolver.js';
// An answer of your own server: columnsFor(spec, { labels, formats, variations, variationColumns }) gives the
// `columns` that go with its rows (the ones compileSQL selects; variationColumns when the rows hold <m>_variation);
// labelOf(answer, column) and formatOf(answer, column) read them back.
export { columnsFor, labelOf, formatOf } from './answer.js';
// The selection in the address of the Host page, so a view can be shared as a link:
// embedDashboard(container, { html, resolveQuery, state: readUrlState(), onStateChange: writeUrlState }).
export { readUrlState, writeUrlState } from './url_state.js';

// The HTML of a dashboard, checked before it is shown: validateDashboard(html, { setup: 'sandbox', dictionary })
export { validateDashboard } from './validate.js';
// The JSON form of the tags, for a tool result or a catalog of A2UI: dashboardToHtml(json), dashboardFromHtml(html),
// validateDashboardJson(json, options) (each problem with its path), and the JSON Schema of the form
export { dashboardToHtml, dashboardFromHtml, validateDashboardJson, dashboardJsonSchema, DashboardJsonError } from './dashboard_json.js';
// <source-view> in a sandboxed dashboard: extractViews(html) gives { html, views } for your server, which checks and
// runs the views (bi_components.views). embedDashboard never sends them to the frame.
export { extractViews, extractSourceTables } from './views.js';
// <source-table> in a sandboxed dashboard: DuckDB-WASM in the Host page, which loads the tables of each dashboard
// (engine.load(html)) and answers its frame (resolveQuery: engine.resolveQuery). DuckDB-WASM itself is downloaded
// from jsDelivr when the first table needs it, never with this file.
//
//   const engine = createDuckDBEngine();
//   engine.load(html, { base });                                 // the <source-table> and <source-view> of the dashboard
//   embedDashboard(container, { html, resolveQuery: engine.resolveQuery });
//
// The engine (bi-components-duckdb.js, next to this file) is imported with its first call: this file stays small.
const DUCKDB_ENGINE = new URL('./bi-components-duckdb.js', import.meta.url).href;
export function createDuckDBEngine(settings = {}) {
  let engine;
  const real = () => {
    engine ??= import(DUCKDB_ENGINE).then((module) => module.createDuckDBEngine(settings));
    return engine;
  };
  let loaded = null;
  real().then((created) => { loaded = created; }, () => {});
  return {
    load: async (html, options) => (await real()).load(html, options),
    resolveQuery: async (spec) => (await real()).resolveQuery(spec),
    query: async (spec, options) => (await real()).query(spec, options),
    retain: async (names) => (await real()).retain(names),
    sql: async (text) => (await real()).sql(text),
    get tables() {
      return loaded ? loaded.tables : [];
    },
    get starts() {
      return loaded ? loaded.starts : 0;
    },
  };
}
// A conversation whose model calls the tools of an MCP server of dashboards (the parts of bi_components.agent): a
// frozen visual in a sandboxed frame of its own, and a live artifact in a panel with Preview | Code and its versions.
//   mountVisual(element, part, { resources, lang, theme })
//   mountArtifactPanel(element, { artifact, versions, resolveQuery, options })
export { mountVisual, mountArtifactPanel, FROZEN_MESSAGE } from './conversation_host.js';
// What the engine accepts, asked once ({ mode: 'capabilities' }), for validateDashboard(html, { capabilities }).
// null for an engine that does not answer: it keeps working, nothing more is checked.
export { fetchCapabilities } from './capabilities.js';

// MCP Apps: the interface of a dashboard in the conversation of an assistant. On the page of its resource (written
// by the server, bi_components._mcp_app in Python), showMcpDashboard shows each dashboard of the tool show_dashboard.
export function showMcpDashboard(container, options = {}) {
  return showMcp(container, { components: COMPONENTS, ...options });
}

// The conversation loop: createConversation({ model, measures }).ask(question) returns a dashboard that passes
// validateDashboard, after at most two corrections. `model` is your function: no provider is built in.
export { createConversation, systemPrompt, dictionaryText, extractHtml, correctionMessage } from './conversation.js';

// What the viewer sees, as a short text for a model: describeView(dashboard.state, answers)
export { describeView } from './host_view.js';
