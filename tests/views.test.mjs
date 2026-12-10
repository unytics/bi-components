// <source-view> in a sandboxed dashboard: what src/views.js says, case by case (tests/fixtures/views.json, which
// python/tests/test_views.py reads too), and what embedDashboard sends to the frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractViews, viewProblems } from '../src/views.js';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/views.json', import.meta.url), 'utf8'));

test('extractViews takes the views out of a dashboard', () => {
  for (const item of FIXTURE.extract) {
    const { html, views } = extractViews(item.html);
    assert.deepEqual(views.map(({ offset, ...view }) => view), item.views, item.name);
    assert.equal(html, item.html_without, item.name);
    for (const view of views) {
      assert.ok(item.html.slice(view.offset).toLowerCase().startsWith('<source-view'), item.name);
    }
  }
});

test('viewProblems says what can be said without reading the SQL', () => {
  for (const item of FIXTURE.problems) {
    assert.deepEqual(viewProblems(item.views, { tables: FIXTURE.tables }).map((problem) => problem.code), item.codes, item.name);
  }
  const many = Array.from({ length: 3 }, (_, index) => ({ name: `v${index}`, sql: 'select 1', line: index + 1 }));
  assert.deepEqual(viewProblems(many, { maxViews: 2 }).map((problem) => [problem.code, problem.line]), [['view-limit', 3]]);
});

test('withView: a table-mode query on a view gets its SQL, in the shape of run_queries', async () => {
  const { withView } = await import('../src/views.js');
  const views = { top: { name: 'top', sql: 'select 1', date_column: 'day', line: 3 } };
  assert.deepEqual(withView({ mode: 'table', table: 'top' }, views), { mode: 'table', table: 'top', view: { sql: 'select 1', date_column: 'day' } });
  assert.deepEqual(withView({ mode: 'table', table: 'top' }, new Map([['top', { sql: 'select 2' }]])), { mode: 'table', table: 'top', view: { sql: 'select 2' } });
  const other = { mode: 'table', table: 'orders' };
  assert.equal(withView(other, views), other);
  assert.equal(withView({ mode: 'semantic', table: 'top' }, views).view, undefined);
  assert.equal(withView({ mode: 'table', table: 'toString' }, views).view, undefined);
});
