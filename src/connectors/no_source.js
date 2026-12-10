// Which connector a page of its own gets (bi-components.js, outside a frame of embedDashboard):
//
// - a source tag installs its own: <source-api> (http-api.js), <source-cube>, <source-supabase> and <source-table>
//   (DuckDB-WASM, duckdb-wasm.js). A source tag added later (a page reached without reloading) installs
//   its connector then, in place of the one below: the components ask it again ("dashboard-ready");
// - no source tag, in a page of Claude (`window.claude.use`): the MCP connector of the viewer (claude-mcp.js);
// - no source tag anywhere else: a dashboard with no data. Its components say "No data source" rather than wait
//   for ever; filters, theme and the figures kept in the page (table="q_...") work as everywhere.
//
// DuckDB-WASM is never a connector by default: only <source-table> installs it. A <source-view> is no source: it gives
// its view to the connector chosen here (sent with the queries on its name, in a page of Claude).
import { createDashboard, installDashboard } from '../dashboard.js';
import { saveFile } from '../export.js';
import { msg } from '../i18n.js';
import { inClaude, installClaude } from './claude-mcp.js';

export const SOURCE_TAGS = 'source-api, source-cube, source-supabase, source-table';

// The dashboard of a page with no source: every query fails with a text for the person, in the language of the page
export function createNoSourceDashboard(win = globalThis.window) {
  const { dashboard } = createDashboard({
    query: () => Promise.reject(new Error(msg('error.no_source', {}, win.document?.documentElement))),
    ready: () => win.document?.dispatchEvent(new CustomEvent('dashboard-rendered')),
    download: (file) => saveFile(file, win.document),
    open: (url) => { win.open(url, '_blank', 'noopener,noreferrer'); },
  });
  dashboard.noSource = true;
  return dashboard;
}

// Once the page is parsed (a script without `defer` runs before its tags): the connector of Claude, or the dashboard
// with no data, unless a source tag is in the page or a connector already installed itself. Returns what it chose:
// 'claude', 'none', or null.
export function chooseConnector(win = globalThis.window, { claude = installClaude, none = (given) => installDashboard(createNoSourceDashboard(given), given) } = {}) {
  const doc = win.document;
  let chosen = null;
  const run = () => {
    if (doc.querySelector(SOURCE_TAGS) || typeof win.dashboard?.query === 'function') {
      return;
    }
    if (inClaude(win)) {
      chosen = 'claude';
      claude(win);
    }
    else {
      chosen = 'none';
      none(win);
    }
  };
  if (doc.readyState === 'loading') {
    return new Promise((resolve) => doc.addEventListener('DOMContentLoaded', () => resolve((run(), chosen)), { once: true }));
  }
  run();
  return Promise.resolve(chosen);
}
