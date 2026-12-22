// The page script in the outputs (src/page_script.js, src/outputs/page_script*.js): what it reads and writes, a component
// drawn from the answer of another (from="id"), what is refused, and what a script cannot reach. The same script in a
// page, in the three browsers: tests/e2e/run.mjs ("page script").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planOutputs, renderOutputs, parseTree } from '../src/outputs/index.js';
import { validateDashboard } from '../src/validate.js';
import { runPageScript } from '../src/outputs/page_script_node.js';
import { answerFrom, checkPageScript } from '../src/page_script.js';

const SALES = readFileSync(new URL('fixtures/page_script/sales.html', import.meta.url), 'utf8');
const NOW = '2026-12-22T07:00:00Z';
const TODAY = '2026-12-22';
const decoder = new TextDecoder();
const ROWS = [{ country: 'France', revenue: 30, orders: 4, margin: 0.2 }, { country: 'Italy', revenue: 50, orders: 2, margin: 0.1 }, { country: 'Spain', revenue: 20, orders: 9, margin: 0.3 }];
const COLUMNS = [{ name: 'country', label: 'Country' }, { name: 'revenue', label: 'Revenue', format: 'eur' }, { name: 'orders', label: 'Orders', format: 'int' }, { name: 'margin', label: 'Margin', format: 'pct' }];
const SOURCE = { id: 'sales', spec: { mode: 'semantic', measures: ['revenue', 'orders', 'margin'], dimensions: ['country'] }, answer: { contract: 2, columns: COLUMNS, rows: ROWS, meta: {} } };

const answersOf = (plan, rows = ROWS) => ({
  contract: 2, as_of: TODAY, computed_at: NOW,
  answers: Object.fromEntries(plan.queries.map(({ key, spec }) => {
    const names = [...(spec.dimensions || []), ...spec.measures];
    return [key, { contract: 2, columns: COLUMNS.filter((column) => names.includes(column.name)), rows: rows.map((row) => Object.fromEntries(names.map((name) => [name, row[name]]))), meta: {} }];
  })),
  errors: {},
});
const drawn = [];
const png = async (block) => {
  drawn.push(block);
  return { bytes: new Uint8Array([137, 80, 78, 71]), width: 600, height: 300, alt: block.alt };
};
const render = (html, options) => renderOutputs(html, answersOf(planOutputs(html, { today: TODAY })), { now: NOW, png, ...options });
const page = (script, { attributes = 'reads="sales"', body = '<script-slot id="slot"></script-slot>' } = {}) => `<h1 id="head">Sales</h1>${body}<bar-chart id="sales" measure="revenue, orders, margin" by="country"></bar-chart><script type="text/bi-page" ${attributes}>${script}</script><output-email id="mail"></output-email>`;
const input = { date: TODAY, lang: 'en', reads: 'sales', rows: { sales: ROWS } };
const run = (code, options) => runPageScript(code, input, options);

test('the plan has the query of the script once, for every output', () => {
  const plan = planOutputs(SALES, { today: TODAY });
  assert.deepEqual(plan.queries.map((query) => query.components), [['#sales']]);
  assert.ok(plan.outputs.length === 5 && plan.outputs.every((output) => output.queries.length === 1 && output.queries[0] === plan.queries[0].key));
  assert.deepEqual(plan.queries[0].spec.measures, ['revenue', 'orders', 'margin']);
});

test('a loop fills a slot with one chart per measure, in every output, from one answer', async () => {
  drawn.length = 0;
  const { ok, files, report, results } = await render(SALES);
  assert.equal(ok, true, JSON.stringify(report.messages));
  assert.equal(report.messages.some((one) => one.code === 'output-literal-figure'), false);
  const { subject, html, text } = results.mail;
  assert.equal(subject, 'Italy: €50.00');
  assert.match(html, /<h1[^>]*>Italy leads<\/h1>/);
  assert.match(html, /<strong>Italy<\/strong> makes 50% of €100/);
  assert.match(html, /Stock alert/);
  assert.match(text, /Italy makes/);
  // Each chart: its measure alone, in the order of the source, with the label and the format of the source
  assert.deepEqual(drawn.map((block) => [block.series.map((one) => [one.name, one.format, one.values]), block.categories]), [
    [[['Revenue', 'eur', [30, 50, 20]]], ['France', 'Italy', 'Spain']],
    [[['Orders', 'int', [4, 2, 9]]], ['France', 'Italy', 'Spain']],
    [[['Margin', 'pct', [0.2, 0.1, 0.3]]], ['France', 'Italy', 'Spain']],
  ]);
  const json = Object.fromEntries(files.filter((file) => file.name.endsWith('.json')).map((file) => [file.name, decoder.decode(file.bytes)]));
  for (const name of ['teams.json', 'slack.json', 'google_chat.json']) {
    assert.match(json[name], /Italy leads/, name);
    assert.ok(['Revenue', 'Orders', 'Margin'].every((label) => json[name].includes(label)), name);
  }
  assert.equal(results.xlsx.sheets.length >= 3, true);
});

test('hide leaves an element out of every output, and an output that names it still renders', async () => {
  const html = page("page.hide('head'); page.hide('note');", { body: '<p id="note">Kept out</p><h1>Second</h1>' }).replace('id="mail"', 'id="mail" include="#note, #sales"');
  const { ok, results } = await render(html);
  assert.equal(ok, true);
  assert.doesNotMatch(results.mail.html, /Kept out/);
  assert.equal(results.mail.subject, 'Second');
});

test('without reads, every component with an id is loaded', async () => {
  const html = page("page.text('head', String(page.rows('kpi')[0].revenue));", { attributes: '', body: '<score-card id="kpi" measure="revenue" for="dashboard"></score-card>' });
  assert.deepEqual(planOutputs(html, { today: TODAY }).queries.map((query) => query.components), [['#sales'], ['#kpi']]);
  assert.equal((await render(html)).results.mail.subject, '30');
});

test('what a script gets wrong fails the render, with what to write', async () => {
  const chart = (attributes) => page(`page.fill('slot', '<bar-chart ${attributes}></bar-chart>')`);
  for (const [html, message] of [
    [page('null.x'), /^The page script failed \(line 1\): TypeError/],
    [page('\n\nconst = 1'), /^The page script failed \(line 3\): SyntaxError/],
    [page('while (true) {}'), /^The page script did not end within 1000 ms/],
    [page("page.rows('stores')"), /page\.rows\("stores"\): the script loaded sales; add it to reads="sales"/],
    [page("page.hide('nope')"), /page\.hide\("nope"\): no element of the page has this id/],
    [page("page.fill('head', 'x')"), /<h1 id="head"> is not a slot/],
    [page("page.text('sales', 'x')"), /is not a text/],
    [page("page.subject('head', 'x')"), /has no subject/],
    [page("page.text('head')"), /a text is missing/],
    [page("page.fill('slot', '<img src=x>')"), /<img> is not allowed in a slot/],
    [page("page.fill('slot', '<p onclick=x>a</p>')"), /onclick on <p> is not allowed/],
    [page("page.fill('slot', '<a href=\"javascript:x\">a</a>')"), /is not a link/],
    [page("page.fill('slot', '<bar-chart measure=\"revenue\" by=\"country\"></bar-chart>')"), /would ask a new query\. Reuse a loaded answer: from="sales"/],
    [chart('from="stores" measure="revenue" by="country"'), /the script loaded sales\. Name one of them, or add "stores" to reads/],
    [chart('from="sales" measure="cost" by="country"'), /"sales" did not load the measure "cost"\. Add it there: measure="revenue, orders, margin, cost"/],
    [chart('from="sales" measure="revenue" by="city"'), /"sales" did not load the dimension "city"\. Add it there: by="country, city"/],
    [chart('from="sales" measure="revenue" by="country" time="month"'), /did not load its periods\. Add time="month" there/],
    [chart('from="sales" measure="revenue" by="country" where="x = 1"'), /where on <bar-chart> belongs to the query of "sales"/],
    [chart('from="sales" by="country"'), /measure/],
    [page("page.fill('slot', '<data-table from=\"sales\" measure=\"revenue\" by=\"country\" totals></data-table>')"), /totals on <data-table> asks another query/],
    [page("page.fill('slot', '<leaderboard-table from=\"sales\" measure=\"revenue\" by=\"country\"></leaderboard-table>')"), /asks several queries/],
    [`${page('')}<script type="text/bi-page"></script>`, /Two <script type="text\/bi-page">: one per page/],
  ]) {
    await assert.rejects(async () => render(html), (error) => error.name === 'PageScriptError' && message.test(error.message), String(message));
  }
  const failed = answersOf(planOutputs(page(''), { today: TODAY }));
  failed.errors = { [Object.keys(failed.answers)[0]]: { message: 'Query failed' } };
  await assert.rejects(renderOutputs(page(''), failed, { now: NOW, allowErrors: true }), /The page script reads <bar-chart id="sales">, whose query failed \(Query failed\)/);
});

test('from never adds up, and keeps the comparison, the periods, the order and the limit', () => {
  const spec = (more) => ({ mode: 'semantic', measures: ['revenue'], dimensions: ['country'], ...more });
  const two = { ...SOURCE, spec: { ...SOURCE.spec, dimensions: ['country', 'city'] } };
  assert.throws(() => answerFrom(spec(), two), /"sales" is loaded by "country", "city", and "city" is left out here\. An answer is never added up again/);
  assert.throws(() => answerFrom(spec(), { ...SOURCE, spec: { ...SOURCE.spec, date_granularity: 'month' } }), /is loaded with time="month": write time="month" here too/);
  assert.throws(() => answerFrom(spec({ period_comparison_method: 'yoy' }), SOURCE), /did not load this comparison/);
  const compared = { ...SOURCE, spec: { ...SOURCE.spec, period_comparison_method: 'yoy' }, answer: { columns: [...COLUMNS, { name: 'revenue_prev', role: 'previous', of: 'revenue' }], rows: ROWS.map((row) => ({ ...row, revenue_prev: 1 })) } };
  assert.deepEqual(answerFrom(spec(), compared).columns.map((column) => column.name), ['country', 'revenue']);
  assert.deepEqual(answerFrom(spec({ period_comparison_method: 'yoy' }), compared).columns.map((column) => column.name), ['country', 'revenue', 'revenue_prev']);
  const top = answerFrom(spec({ sort_by: 'revenue', sort_ascending: false, limit: 2 }), SOURCE);
  assert.deepEqual(top.rows, [{ country: 'Italy', revenue: 50 }, { country: 'France', revenue: 30 }]);
  assert.deepEqual(answerFrom(spec(), SOURCE).rows.map((row) => row.country), ['France', 'Italy', 'Spain']);
});

test('a script has the whole language, and nothing of the machine', async () => {
  const text = async (code) => (await run(`page.text('a', ${code})`))[0].value;
  assert.equal(await text("[typeof process, typeof require, typeof fetch, typeof document, typeof window, typeof globalThis, typeof console, typeof setTimeout, typeof Intl, typeof WebAssembly, typeof eval, typeof Function].join()"), Array(12).fill('undefined').join());
  assert.equal(await text("new Date('2026-12-22').getUTCDay()"), '2');
  assert.equal(await text('page.random()'), await text('page.random()'));
  assert.equal(await text("page.format(1234.5, 'eur') + page.date + page.lang"), '€1,2352026-12-22en');
  assert.equal(await text("page.escape('<b>\"')"), '&lt;b&gt;&quot;');
  assert.equal(await text("Object.isFrozen(page)"), 'true');
  assert.equal(await text("(() => { class A { #x = 1; get x() { return this.#x; } } return [new A().x, ...new Set([1, 1])].map((n) => n ** 2).at(-1) + (null ?? 'z'); })()"), '1z');
  for (const code of ['Date.now()', 'new Date()', 'Math.random()', 'new Date(0).getHours()', '(1).toLocaleString()', 'new Date(0).constructor.now()', "'a'.localeCompare('b')"]) {
    await assert.rejects(run(code), /is not available in a page script: use /, code);
  }
  for (const code of ["(() => 0).constructor('return 1')()", "(0, eval)('1')", "import('node:fs').then((fs) => page.text('a', fs))", 'const f = () => f() + 1; f();', "const a = []; while (true) { a.push('x'.repeat(1e6) + a.length); }"]) {
    const result = await run(code).catch((error) => error.name);
    assert.ok(result === 'PageScriptError' || JSON.stringify(result) === '[]', `${code}: ${JSON.stringify(result)}`);
  }
});

test('a script that never ends is stopped at its deadline, whatever it does', async () => {
  for (const code of ['while (true) {}', "/(a+)+$/.test('a'.repeat(40) + 'b')", "for (;;) 'x'.repeat(1e6)"]) {
    const start = performance.now();
    await assert.rejects(run(code, { ms: 200 }), /did not end within 200 ms/, code);
    assert.ok(performance.now() - start < 5000, code);
  }
});

test('ordinary scripts are left as they are, and a page without a page script needs nothing', async () => {
  const html = '<h1>Sales</h1><script>window.x = 1</script><p>Read this</p><output-email id="mail"></output-email>';
  assert.equal(validateDashboard(html).errors.length, 0);
  const { results } = await renderOutputs(html, { contract: 2, answers: {} }, { now: NOW, runScript: () => assert.fail('not run') });
  assert.match(results.mail.html, /Read this/);
  assert.deepEqual(checkPageScript(parseTree('<p>a</p>')), []);
});
