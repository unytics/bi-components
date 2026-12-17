// The component of bi_components.streamlit.dashboard (python/src/bi_components/frontend/dashboard_component.js),
// without Streamlit nor a browser: it runs next to a stand-in of bi-components-host.js, which records the
// resolveQuery it is given. The answers Python computes reach that resolveQuery whole: the library checks them
// (checkAnswer), and an answer without its columns is refused. In a browser: tests/example_apps.live.mjs (Streamlit).
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const folder = mkdtempSync(join(tmpdir(), 'bic-streamlit-'));
copyFileSync(new URL('../python/src/bi_components/frontend/dashboard_component.js', import.meta.url), join(folder, 'dashboard_component.js'));
writeFileSync(join(folder, 'bi-components-host.js'), `
export const embedded = [];
export function embedDashboard(root, options) {
  const dashboard = { options, state: { options: {} }, load() {}, setState() {}, destroy() {} };
  embedded.push(dashboard);
  return dashboard;
}`);
// layout.css and Inter cannot be read here: the frame would link them, as by default
const realFetch = globalThis.fetch;
globalThis.fetch = async () => ({ ok: false, statusText: 'Not here' });
const { default: mount } = await import(pathToFileURL(join(folder, 'dashboard_component.js')));
const { embedded } = await import(pathToFileURL(join(folder, 'bi-components-host.js')));
globalThis.fetch = realFetch;
rmSync(folder, { recursive: true, force: true });

test('streamlit component: an answer of Python reaches the dashboard whole, with its columns', async () => {
  const root = { style: {} };
  const parentElement = { querySelector: () => root };
  const sent = [];
  const data = { html: '<score-card measure="revenue"></score-card>', height: 400, state: {}, settled_queries: {} };
  mount({ parentElement, data, setStateValue: (name, value) => sent.push([name, value]) });
  const { resolveQuery } = embedded.at(-1).options;
  const spec = { contract: 2, mode: 'semantic', measures: ['revenue'] };
  const answer = resolveQuery(spec);
  const refused = resolveQuery({ ...spec, measures: ['margin'] });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(sent, [['pending_queries', { seq: 1, queries: { r1: spec, r2: { ...spec, measures: ['margin'] } } }]]);
  // The rerun of Python delivers the batch
  const settled = {
    r1: { contract: 2, columns: [{ name: 'revenue', label: 'Revenue', format: '#,##0' }], rows: [{ revenue: 1 }], meta: { cached: true } },
    r2: { contract: 2, error: 'Unknown measure: margin' },
  };
  mount({ parentElement, data: { ...data, settled_queries: settled }, setStateValue: () => {} });
  assert.deepEqual(await answer, settled.r1);
  await assert.rejects(refused, /Unknown measure: margin/);
});
