// The connector a page of its own gets (src/connectors/no_source.js): a source tag installs its own; with none, the
// connector of Claude in a page of Claude, else a dashboard that says "No data source". DuckDB-WASM never by default.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SOURCE_TAGS, chooseConnector, createNoSourceDashboard } from '../src/connectors/no_source.js';
import { inClaude } from '../src/connectors/claude-mcp.js';
import { msg } from '../src/i18n.js';

// A document as chooseConnector reads it; `installed` says what it installed
function fakePage({ claude = true, embedded = false, sources = [], readyState = 'interactive', dashboard } = {}) {
  const installed = [];
  const listeners = [];
  const doc = {
    readyState,
    querySelector(selector) {
      if (selector === 'meta[name="bi-components"]') {
        return embedded ? { content: 'embedded' } : null;
      }
      assert.equal(selector, SOURCE_TAGS);
      return sources.length ? { localName: sources[0] } : null;
    },
    addEventListener: (type, listener) => listeners.push([type, listener]),
  };
  const win = { document: doc, dashboard, ...(claude ? { claude: { use: async () => null } } : {}) };
  const options = { claude: () => installed.push('claude'), none: () => installed.push('none') };
  return { win, installed, listeners, options };
}

test('no source tag: the connector of Claude in a page of Claude, else the dashboard with no data', async () => {
  const page = fakePage();
  assert.equal(inClaude(page.win), true);
  assert.equal(await chooseConnector(page.win, page.options), 'claude');
  assert.deepEqual(page.installed, ['claude']);
  const plain = fakePage({ claude: false });
  assert.equal(inClaude(plain.win), false);
  assert.equal(await chooseConnector(plain.win, plain.options), 'none');
  assert.deepEqual(plain.installed, ['none']);
  // window.claude without use, and a frame of embedDashboard, are not Claude
  assert.equal(inClaude({ ...plain.win, claude: {} }), false);
  assert.equal(inClaude(fakePage({ embedded: true }).win), false);
});

test('a source tag, or a connector already there, keeps its own: nothing is installed', async () => {
  for (const source of ['source-api', 'source-cube', 'source-supabase', 'source-table']) {
    for (const claude of [true, false]) {
      const page = fakePage({ sources: [source], claude });
      assert.equal(await chooseConnector(page.win, page.options), null, source);
      assert.deepEqual(page.installed, [], source);
    }
  }
  // A <source-view> is no source: it gives its view to the connector chosen here
  assert.deepEqual(SOURCE_TAGS.split(', '), ['source-api', 'source-cube', 'source-supabase', 'source-table']);
  const installed = fakePage({ dashboard: { query() {} } });
  assert.equal(await chooseConnector(installed.win, installed.options), null);
  // An element with id="dashboard" is not a connector
  const element = fakePage({ claude: false, dashboard: { localName: 'div' } });
  assert.equal(await chooseConnector(element.win, element.options), 'none');
});

test('a script without defer: the choice waits for the page to be parsed', async () => {
  const early = fakePage({ readyState: 'loading', claude: false });
  const chosen = chooseConnector(early.win, early.options);
  assert.deepEqual(early.installed, []);
  assert.equal(early.listeners[0][0], 'DOMContentLoaded');
  early.listeners[0][1]();
  assert.equal(await chosen, 'none');
});

test('the dashboard with no data: every query says so, in the language of the page; filters still work', async () => {
  globalThis.CustomEvent ??= class extends Event { constructor(type, init) { super(type); this.detail = init?.detail; } };
  const dashboard = createNoSourceDashboard({ document: undefined });
  await assert.rejects(dashboard.query({ mode: 'semantic', measures: ['revenue'] }), { message: 'No data source: this page names none (<source-table>, <source-api>...).' });
  assert.match(msg('error.no_source', {}, 'fr'), /^Aucune source de données/);
  dashboard.filters.set('region', 'North');
  assert.equal(dashboard.filters.get('region'), 'North');
  assert.equal(dashboard.noSource, true);
});
