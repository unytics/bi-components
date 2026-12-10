// The components, as one script that starts itself: `npm run build` turns this file into
// dist/bi-components.js, a classic script. It loads ECharts (echarts.js) and SSF (ssf.js) when a component needs
// them, from its own folder or the one the page gives (src/libraries.js): a page without charts never downloads ECharts.
//
//   <script src="https://cdn.jsdelivr.net/npm/bi-components@1.11.0/dist/bi-components.js" defer></script>
//
// Where it runs decides where the data comes from:
// - in a page of your own: DuckDB-WASM, in the browser, on the files of <source-table> (downloaded from
//   jsDelivr when the first table or query needs it);
// - in a page of your own with <source-api url="/api/queries">: your backend, one POST per batch of queries
//   (http-api.js). Each <source-api> added to the page installs it, with a fresh state, and each
//   <source-table> puts DuckDB-WASM back: a site that changes pages without reloading them (instant
//   navigation) gets the right connector on every page. <url-state> keeps the selection in the address;
// - in a page of your own with <source-cube url="https://.../cubejs-api/v1">: Cube, called from the browser with
//   a token for the viewer (cube.js);
// - in a page of your own with <source-supabase url="https://<project>.supabase.co">: Postgres, through the
//   function bi.bi_query, with the session of the signed-in user (supabase.js);
// - in a Claude artifact with <source-claude-mcp server="Sales MCP">: an MCP connector of the person who looks at
//   it, through the capability of the page window.claude.use("mcp") (claude-mcp.js);
// - in a frame of embedDashboard, which says so with <meta name="bi-components" content="embedded"> before
//   the dashboard: the Host, through postMessage (iframe-bridge.js). The frame has no other network access,
//   and the connectors of a page are never run there.
//
// Without any build, this file also works as a module:
// <script type="module" src=".../src/bi-components.js">.
const embedded = document.querySelector('meta[name="bi-components"]')?.content === 'embedded';
if (embedded) {
  import('./connectors/iframe-bridge.js');
}
else {
  import('./connectors/http-api.js');
  import('./connectors/cube.js');
  import('./connectors/supabase.js');
  import('./connectors/claude-mcp.js');
  import('./connectors/duckdb-wasm.js');  // installed at once unless the page has a <source-api>, <source-cube>, <source-supabase> or <source-claude-mcp>
  import('./components/source_tables.js');
  import('./components/url_state.js');  // <url-state>: a frame cannot read or write the address of the page
}

// The components wait for `window.dashboard` (the "dashboard-ready" event): its connector may come after them
import './components/echarts.js';
import './components/chart_types.js';
import './components/score_cards.js';
import './components/datatable.js';
import './components/filters.js';
import './components/bar_chart_grid.js';
import './components/metrics_explorer.js';
import './components/tabs.js';

// The texts of the interface (src/i18n.js): BIComponents.setMessages('fr', { 'table.search': 'Chercher' }) adds or
// replaces texts of a language; BIComponents.messages holds the shipped ones (English and French)
import { MESSAGES, setMessages } from './i18n.js';

window.BIComponents = Object.assign(window.BIComponents || {}, { setMessages, messages: MESSAGES });
