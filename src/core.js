// The core of the library, without any data component: BIComponents.define, the dashboard (window.dashboard), the
// connectors, the filters, the tabs, the commentary and the outputs. src/bi-components.js is this core with every
// component of the library (dist/bi-components.js); a bundle of your own is this core with the components it chooses,
// as bi-components/core and bi-components/tags/<tag> (docs/reference/bundle.md):
//
//   import 'bi-components/core';
//   import 'bi-components/tags/bar-chart';
//   import './acme-store-map.js';
//
// Where it runs decides where the data comes from (src/bi-components.js says each case).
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

// The components wait for `window.dashboard` (the "dashboard-ready" event): its connector may come after them.
// BIComponents.define and the classes of the levels (src/registry.js); the data components of the library are not
// here: src/bi-components.js adds them all, a bundle of your own those it imports (bi-components/tags/<tag>, src/components/<tag>/index.js)
import './components/defined.js';
import './components/filters.js';
import './components/static_data.js';
import './components/tabs.js';
import './components/markdown.js';
import './components/outputs.js';

// <script type="dashboard">: the dashboard script (src/dashboard_script_dom.js), once the page is read and its connector is there
import { startDashboardScript } from './dashboard_script_dom.js';

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startDashboardScript, { once: true });
}
else {
  setTimeout(startDashboardScript, 0);
}
document.addEventListener('dashboard-ready', () => document.readyState !== 'loading' && setTimeout(startDashboardScript, 0));

// The texts of the interface (src/i18n.js): BIComponents.setMessages('fr', { 'table.search': 'Chercher' }) adds or
// replaces texts of a language; BIComponents.messages holds the shipped ones (English and French)
import { MESSAGES, setMessages } from './i18n.js';

window.BIComponents = Object.assign(window.BIComponents || {}, { setMessages, messages: MESSAGES });

// What a module of a bundle of your own uses to define its components, as window.BIComponents gives it:
//   import { define } from 'bi-components/core';
export { define } from './registry.js';
