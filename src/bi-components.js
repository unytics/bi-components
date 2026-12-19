// The components, as one script that starts itself: `npm run build` turns this file into
// dist/bi-components.js, a classic script. It loads ECharts (echarts.js) and SSF (ssf.js) when a component needs
// them, from its own folder or the one the page gives (src/libraries.js): a page without charts never downloads ECharts.
//
//   <script src="https://cdn.jsdelivr.net/npm/bi-components@1.25.0/dist/bi-components.js" defer></script>
//
// Where it runs decides where the data comes from:
// - in a page of your own with <source-table> or <source-view>: DuckDB-WASM, in the browser, on the files of
//   <source-table> (downloaded from jsDelivr when the first table or query needs it). Only these tags install it;
// - in a page of your own with <source-api url="/api/queries">: your backend, one POST per batch of queries
//   (http-api.js). Each <source-api> added to the page installs it, with a fresh state, and each
//   <source-table> puts DuckDB-WASM back: a site that changes pages without reloading them (instant
//   navigation) gets the right connector on every page. <url-state> keeps the selection in the address;
// - in a page of your own with <source-cube url="https://.../cubejs-api/v1">: Cube, called from the browser with
//   a token for the viewer (cube.js);
// - in a page of your own with <source-supabase url="https://<project>.supabase.co">: Postgres, through the
//   function bi.bi_query, with the session of the signed-in user (supabase.js);
// - in a Claude artifact (window.claude.use exists) with no source tag: an MCP connector of the person who looks
//   at it, the first that answers run_queries, through the capability of the page window.claude.use("mcp")
//   (claude-mcp.js), with no tag;
// - in a page of your own with no source tag, outside Claude: no data. Each component says "No data source"
//   (no_source.js), and a source tag added later installs its connector in its place;
// - in a frame of embedDashboard, which says so with <meta name="bi-components" content="embedded"> before
//   the dashboard: the Host, through postMessage (iframe-bridge.js). The frame has no other network access,
//   and the connectors of a page are never run there.
//
// Without any build, this file also works as a module:
// <script type="module" src=".../src/bi-components.js">.
//
// Outside a frame, in a page of its own, it also brings the look of a dashboard: layout.css and the font Inter, from
// its own folder (page_style.js), unless the page links a layout.css itself.
import { addPageStyle } from './page_style.js';

const embedded = document.querySelector('meta[name="bi-components"]')?.content === 'embedded';
if (embedded) {
  import('./connectors/iframe-bridge.js');
}
else {
  addPageStyle();
  import('./connectors/http-api.js');
  import('./connectors/cube.js');
  import('./connectors/supabase.js');
  import('./components/source_tables.js');  // <source-table> and <source-view>: DuckDB-WASM, never installed otherwise
  // No source tag: the connector of Claude in a page of Claude, else a dashboard that says "No data source"
  import('./connectors/no_source.js').then(({ chooseConnector }) => chooseConnector());
  import('./components/url_state.js');  // <url-state>: a frame cannot read or write the address of the page
}

// The components wait for `window.dashboard` (the "dashboard-ready" event): its connector may come after them
import './components/echarts.js';
import './components/chart_types.js';
import './components/score_cards.js';
// The components written as definitions (src/registry.js), and BIComponents.define for those of a page
import './components/defined.js';
import './components/datatable.js';
import './components/filters.js';
import './components/bar_chart_grid.js';
import './components/measures_explorer.js';
import './components/tabs.js';
import './components/markdown.js';
import './components/outputs.js';

// The texts of the interface (src/i18n.js): BIComponents.setMessages('fr', { 'table.search': 'Chercher' }) adds or
// replaces texts of a language; BIComponents.messages holds the shipped ones (English and French)
import { MESSAGES, setMessages } from './i18n.js';

window.BIComponents = Object.assign(window.BIComponents || {}, { setMessages, messages: MESSAGES });
