// Rows written in the page, <static-data name="gaps">[...]</static-data> (src/static_data.js): read by the components of
// the page and by the outputs, as they are. The messages: tests/fixtures/validate_dashboard.json, "static-data: ...".
import test from 'node:test';
import assert from 'node:assert/strict';
import { staticAnswer } from '../src/static_data.js';
import { createDashboard } from '../src/dashboard.js';
import { buildQuerySpec } from '../src/query_spec.js';
import { planOutputs, renderOutputs } from '../src/outputs/index.js';

const ROWS = '[{"country": "France", "gap": 1200, "share": 0.4}, {"country": "Italy & co", "gap": -300}]';
const spec = (attrs, options) => buildQuerySpec({ table: 'gaps', ...attrs }, {}, options);
const ANSWERS = { contract: 2, computed_at: '2026-12-22T00:00:00Z', as_of: '2026-12-22', answers: {}, errors: {} };

test('the rows are shown as they are: columns, labels, sort and limit', () => {
  const answer = staticAnswer('gaps', ROWS, spec({ by: 'country', measure: 'gap as Gap, share', 'sort-by': 'gap' }, { multi: true }));
  assert.equal(answer.contract, 2);
  assert.deepEqual(answer.columns.map(({ name, label }) => [name, label]), [['country', undefined], ['gap as Gap', 'Gap'], ['share', undefined]]);
  assert.deepEqual(answer.rows, [{ country: 'France', 'gap as Gap': 1200, share: 0.4 }, { country: 'Italy & co', 'gap as Gap': -300, share: null }]);
  assert.equal(staticAnswer('gaps', ROWS, spec({ by: 'country', measure: 'gap', limit: '1' })).rows.length, 1);
});

test('no rows yet: an empty answer, whatever the columns', () => {
  for (const text of ['', '  \n', '[]']) {
    assert.deepEqual(staticAnswer('gaps', text, spec({ by: 'country', measure: 'gap' })).rows, []);
  }
});

test('window.dashboard.query reads them in the page, and asks the engine for another table', async () => {
  const asked = [];
  const element = { textContent: ROWS, getAttribute: () => 'gaps' };
  const document = { querySelectorAll: (selector) => (selector === 'static-data' ? [element] : []), documentElement: null, head: null };
  const before = globalThis.document;
  globalThis.document = document;
  const { dashboard } = createDashboard({ query: async (one) => { asked.push(one.table); return { contract: 2, columns: [{ name: 'n' }], rows: [], meta: {} }; } });
  globalThis.document = before;
  assert.equal((await dashboard.query({ table: 'gaps', dimensions: ['country'], measures: ['gap'] })).rows.length, 2);
  await assert.rejects(dashboard.query({ table: 'gaps', dimensions: ['country'], measures: ['sum(gap)'] }), /has no column sum\(gap\)/);
  assert.deepEqual(asked, []);
  await dashboard.query({ table: 'orders', measures: ['n'] });
  assert.deepEqual(asked, ['orders']);
});

test('every output draws them, with no query, and no filter or period on them', async () => {
  const html = `<period-filter default="30d"></period-filter><value-filter dimension="country" default="France"></value-filter>
<static-data name="gaps">${ROWS.replace('&', '&amp;')}</static-data>
<bar-chart table="gaps" by="country" measure="gap"></bar-chart>
<output-email id="m"></output-email><output-teams></output-teams><output-slack></output-slack><output-google-chat></output-google-chat><output-xlsx id="x"></output-xlsx><output-png id="p"></output-png>`;
  const plan = await planOutputs(html, { today: '2026-12-22' });
  assert.deepEqual([plan.complete, plan.queries], [true, []]);
  const { ok, results } = await renderOutputs(html, ANSWERS);
  assert.equal(ok, true);
  assert.match(results.m.text, /highest 1,200 \(France\)/);
  assert.match(results.m.text, /lowest -300 \(Italy & co\)/);
  assert.doesNotMatch(results.m.html, /&quot;gap&quot;|"gap":/);  // the JSON itself is not content
  for (const kind of ['teams', 'slack', 'google_chat']) {
    assert.match(JSON.stringify(results[kind].payload), /Italy &(amp;)? co/);
  }
  assert.equal(results.p.files.length, 1);
});

test('what the rows cannot give is an error of the output, with its reason', async () => {
  const html = `<static-data name="gaps">${ROWS.replace('&', '&amp;')}</static-data><score-card table="gaps" measure="gap" compare="year"></score-card><output-email></output-email>`;
  const { ok, report } = await renderOutputs(html, ANSWERS);
  assert.equal(ok, false);
  assert.match(report.messages.find(({ level }) => level === 'error').message, /compare on <score-card table="gaps">: .*shown as they are/);
});

test('a dashboard script writes rows and the chart that draws them, in the outputs too', async () => {
  const html = `<div id="top"></div><output-email id="m"></output-email>
<script type="dashboard">
  const rows = [{ country: 'a<b "c" & d', gap: 2 }, { country: 'Spain', gap: 5 }];
  document.getElementById('top').innerHTML = \`<static-data name="calc">\${dashboard.escape(JSON.stringify(rows))}</static-data><data-table table="calc" by="country" measure="gap"></data-table>\`;
</script>`;
  const { results } = await renderOutputs(html, ANSWERS);
  assert.match(results.m.text, /a<b "c" & d \| 2/);
  const asks = html.replace('const rows', "await dashboard.query({ table: 'calc', measures: ['gap'] }); const rows").replace('<div id="top">', '<static-data name="calc">[]</static-data><div id="top">');
  await assert.rejects(planOutputs(asks, { today: '2026-12-22' }), /its rows are in the page/);
});
