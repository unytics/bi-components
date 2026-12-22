// The dashboard script in the outputs (src/dashboard_script.js, src/outputs/dashboard_script*.js): what it reads and writes, a component
// drawn from the answer of another (from="id"), what is refused, and what a script cannot reach. The same script in a
// page, in the three browsers: tests/e2e/run.mjs ("dashboard script").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planOutputs, renderOutputs, parseTree } from '../src/outputs/index.js';
import { validateDashboard } from '../src/validate.js';
import { runDashboardScript } from '../src/outputs/dashboard_script_node.js';
import { answerFrom, checkDashboardScript } from '../src/dashboard_script.js';
import { DASHBOARD_MEMBERS, FILTERS_MEMBERS } from '../src/dashboard_script_run.js';
import { createDashboard } from '../src/dashboard.js';

const SALES = readFileSync(new URL('fixtures/dashboard_script/sales.html', import.meta.url), 'utf8');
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
const decode = (html) => html.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const drawn = [];
const png = async (block) => {
  drawn.push(block);
  return { bytes: new Uint8Array([137, 80, 78, 71]), width: 600, height: 300, alt: block.alt };
};
const render = (html, options) => renderOutputs(html, answersOf(planOutputs(html, { today: TODAY })), { now: NOW, png, ...options });
const page = (script, { attributes = 'reads="sales"', body = '<div id="slot"></div>' } = {}) => `<h1 id="head">Sales</h1>${body}<bar-chart id="sales" measure="revenue, orders, margin" by="country"></bar-chart><script type="dashboard" ${attributes}>${script}</script><output-email id="mail"></output-email>`;
const run = async (code, { rows = { sales: ROWS }, ...options } = {}) => {
  const html = await runDashboardScript(code, { html: '<!DOCTYPE html><html lang="en"><head></head><body><p id="a">Text</p></body></html>', day: TODAY, lang: 'en', reads: null, ids: Object.keys(rows), answers: Object.fromEntries(Object.entries(rows).map(([id, list]) => [id, { columns: COLUMNS, rows: list }])), state: { filters: { channel: ['Web'] }, dateRange: ['2026-12-01', '2026-12-22'], options: {} } }, options);
  return /<p id="a">(.*)<\/p>/s.exec(html)?.[1];
};
const text = (code) => run(`document.getElementById('a').textContent = String(${code})`);

test('the plan has the query of the script once, for every output', () => {
  const plan = planOutputs(SALES, { today: TODAY });
  assert.deepEqual(plan.queries.map((query) => query.components), [['#sales']]);
  assert.ok(plan.outputs.length === 5 && plan.outputs.every((output) => output.queries.length === 1 && output.queries[0] === plan.queries[0].key));
  assert.deepEqual(plan.queries[0].spec.measures, ['revenue', 'orders', 'margin']);
});

test('a loop writes one chart per measure, in every output, from one answer', async () => {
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

test('an element removed, or hidden, is in no output, and one moved or written again keeps its answer', async () => {
  const body = '<p id="note">Kept out</p><p id="far">Far</p><h1>Second</h1><section id="part"><h2>Part</h2><score-card id="kpi" measure="orders"></score-card></section>';
  const { ok, results } = await render(page(`
    document.getElementById('head').hidden = true;
    document.getElementById('note').remove();
    document.getElementById('far').style.display = 'none';
    document.querySelector('h1:not([id])').after(document.getElementById('sales'));
    const part = document.getElementById('part');
    part.innerHTML = part.innerHTML.replace('Part', 'Orders of all');`, { attributes: '', body }));
  assert.equal(ok, true);
  assert.doesNotMatch(results.mail.html, /Kept out|Far/);
  assert.equal(results.mail.subject, 'Second');
  assert.match(results.mail.html, /Orders of all[\s\S]*Orders/);
});

test('without reads, every component with an id is loaded', async () => {
  const html = page("document.getElementById('head').textContent = dashboard.rows('kpi')[0].revenue;", { attributes: '', body: '<score-card id="kpi" measure="revenue" for="dashboard"></score-card>' });
  assert.deepEqual(planOutputs(html, { today: TODAY }).queries.map((query) => query.components), [['#sales'], ['#kpi']]);
  assert.equal((await render(html)).results.mail.subject, '30');
});

test('what a script gets wrong fails the render, with what to write', async () => {
  const fill = (markup) => page(`document.getElementById('slot').innerHTML = ${JSON.stringify(markup).replace(/<\//g, '<\\/')}`);
  const chart = (attributes) => fill(`<bar-chart ${attributes}></bar-chart>`);
  for (const [html, message] of [
    [page('null.x'), /^The dashboard script failed \(line 1\): TypeError/],
    [page('\n\nconst = 1'), /^The dashboard script failed \(line 3\): SyntaxError/],
    [page('\nfetch("x")'), /^The dashboard script failed \(line 2\): fetch is not available in a dashboard script: it has no network/],
    [page('while (true) {}'), /^The dashboard script did not end within 1000 ms/],
    [page("dashboard.rows('stores')"), /the answer of "stores" is not available in a dashboard script: the script loaded sales; add it to reads="sales"/],
    [page("document.getElementById('nope').textContent = 'x'"), /TypeError/],
    [page("document.getElementById('sales').remove()"), null],
    [page("document.getElementById('mail').remove()"), /<output-email id="mail"> cannot be removed/],
    [page("document.getElementById('sales').setAttribute('measure', 'cost')"), /measure of <bar-chart id="sales"> cannot be changed: the script reads its answer/],
    [page("document.body.append(document.createElement('script'))"), /<script> cannot be added: no script, of any type/],
    [fill('<script type="text/javascript">x</script>'), /<script> cannot be added/],
    [fill('<iframe src="x"></iframe>'), /<iframe> cannot be added/],
    [fill('<p onclick=x>a</p>'), /onclick on <p>: it cannot add code to the page/],
    [page("document.getElementById('head').setAttribute('onclick', 'x')"), /onclick on <h1 id="head">/],
    [fill('<a href="javascript:x">a</a>'), /is code, not an address/],
    [fill('<value-filter dimension="country"></value-filter>'), /<value-filter> cannot be added/],
    [fill('<source-api url="/x"></source-api>'), /<source-api> cannot be added/],
    [fill('<bar-chart measures="revenue" by="country"></bar-chart>'), /./],
    [`${page('')}<script type="dashboard"></script>`, /Two <script type="dashboard">: one per page/],
  ]) {
    if (message) {
      await assert.rejects(async () => render(html), (error) => error.name === 'DashboardScriptError' && message.test(error.message), String(message));
    }
    else {
      assert.equal((await render(html)).ok, true);
    }
  }
  // Refused inside a try or an async function: said too
  for (const code of ['try { fetch(1); } catch {}', '(async () => { fetch(1); })()']) {
    await assert.rejects(render(page(code)), /fetch is not available/, code);
  }
  const failed = answersOf(planOutputs(page(''), { today: TODAY }));
  failed.errors = { [Object.keys(failed.answers)[0]]: { message: 'Query failed' } };
  await assert.rejects(renderOutputs(page(''), failed, { now: NOW, allowErrors: true }), /The dashboard script reads <bar-chart id="sales">, whose query failed \(Query failed\)/);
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
  assert.equal(await text("[1, 1].map((n) => n ** 2).at(-1) + (null ?? 'z') + [3, 1, 2].toSorted().join('') + (() => { class A { #x = 7; get x() { return this.#x; } } return new A().x; })()"), '1z1237');
  assert.equal(await text("document === window.document && dashboard === window.dashboard"), 'true');
  for (const [code, message] of [
    ...['process', 'require', 'globalThis', 'self', 'eval', 'Function', 'WebAssembly', 'console', 'location', 'navigator', 'localStorage', 'Image', 'runDashboardScript'].map((name) => [name, new RegExp(`${name} is not available in a dashboard script: `)]),
    ['setTimeout(() => {}, 1)', /setTimeout is not available.*runs once, from top to bottom/],
    ['window.innerWidth', /window\.innerWidth is not available/], ['innerWidth', /no screen/], ['total = 3', /declare a variable with const or let/],
    ['dashboard.query({})', /dashboard\.query is not available.*dashboard\.rows\('id'\)/], ['dashboard.sql("x")', /dashboard\.rows/], ['dashboard.subscribe(() => {})', /dashboard\.subscribe/],
    ["dashboard.filters.set('channel', 'x')", /dashboard\.filters\.set.*never changes it/], ['dashboard.x = 1', /read only/],
    ['new Intl.NumberFormat("fr")', /Intl is not available.*dashboard\.format/], ['(1).toLocaleString()', /dashboard\.format/], ['new Date().toLocaleDateString()', /toISOString/],
    ["new Date('12/22/2026')", /2026-12-31/],
    ["document.body.addEventListener('click', () => {})", /addEventListener is not available.*write the code directly/], ['document.body.onclick = () => {}', /onclick/], ["document.addEventListener('x', 1)", /addEventListener/],
    ["document.write('x')", /insertAdjacentHTML/], ['document.body.getBoundingClientRect()', /no screen/], ['document.body.offsetWidth', /no screen/], ['document.defaultView', /use window/],
  ]) {
    await assert.rejects(run(code), message, code);
  }
  for (const code of ["(() => 0).constructor('return 1')()", "import('node:fs').then((fs) => { document.body.textContent = 'out'; })", 'const f = () => f() + 1; f();', "const a = []; while (true) { a.push('x'.repeat(1e6) + a.length); }"]) {
    const result = await run(code).catch((error) => error.name);
    assert.ok(result === 'DashboardScriptError' || result === 'Text', `${code}: ${result}`);
  }
});

test('its clock is the day of the render at 00:00 UTC, its chance the same each time', async () => {
  assert.equal(await text('new Date().toISOString()'), '2026-12-22T00:00:00.000Z');
  assert.equal(await text('[Date.now() === +new Date(), new Date().getHours(), new Date().getTimezoneOffset(), new Date(2026, 0, 31).toISOString(), new Date("2026-12-22T10:00").getHours()].join()'), 'true,0,0,2026-01-31T00:00:00.000Z,10');
  assert.equal(await text('new Date(2026, 11, 22)'), 'Tue Dec 22 2026 00:00:00 GMT+0000 (Coordinated Universal Time)');
  assert.equal(await text("(new Date() - new Date('2026-12-01')) / 864e5 + ',' + (new Date() instanceof Date) + ',' + JSON.stringify(new Date(0)) + ',' + new Date('x'.slice(1) || NaN).getTime()"), '21,true,"1970-01-01T00:00:00.000Z",NaN');
  assert.equal(await text('new Date(new Date().constructor.now()).getDate()'), '22');
  const chance = await text('[Math.random(), Math.random(), Math.max(1, 2)].join()');
  assert.equal(chance, await text('[Math.random(), Math.random(), Math.max(1, 2)].join()'));
  const [one, two, max] = chance.split(',').map(Number);
  assert.ok(one >= 0 && one < 1 && one !== two && max === 2);
});

test('the DOM of a script on a server: tables, text and templates as in a browser', async () => {
  assert.equal(await run("const t = document.createElement('table'); const row = t.insertRow(); row.insertCell().textContent = 'b'; row.insertCell(0).innerText = '<a>'; t.createTHead().insertRow().insertCell().textContent = 'h'; document.getElementById('a').replaceChildren(t);"),
    '<table><thead><tr><td>h</td></tr></thead><tbody><tr><td>&lt;a&gt;</td><td>b</td></tr></tbody></table>');
  assert.equal(await run("document.getElementById('a').insertAdjacentHTML('beforeend', ['x', 'y'].map((n) => `<b class=\"k\">${n}</b>`).join('')); document.querySelector('.k').classList.add('z');"), 'Text<b class="k z">x</b><b class="k">y</b>');
});

// The rule: a script finds nothing in its `dashboard` that window.dashboard does not have, with the same answer
test('every member of the dashboard of a script is one of window.dashboard, and answers the same', async (t) => {
  const result = { columns: COLUMNS, rows: ROWS };
  const doc = { getElementById: (id) => (id === 'sales' ? { last_result: result } : null), documentElement: null };
  globalThis.document = doc;
  t.after(() => delete globalThis.document);
  const { dashboard, sync } = createDashboard({ query: async () => null });
  sync({ filters: { channel: ['Web'] }, dateRange: ['2026-12-01', '2026-12-22'] });
  assert.deepEqual(DASHBOARD_MEMBERS.filter((name) => !(name in dashboard)), []);
  assert.deepEqual(FILTERS_MEMBERS.filter((name) => typeof dashboard.filters[name] !== 'function'), []);
  assert.equal(await text("Object.keys(dashboard).join() + ' ' + Object.keys(dashboard.filters).join()"), `${DASHBOARD_MEMBERS.join()} ${FILTERS_MEMBERS.join()}`);
  for (const code of [
    "dashboard.rows('sales')", "dashboard.format(1234.5, 'eur')", "dashboard.format(0.5, 'pct')", 'dashboard.format(null)', 'dashboard.format(1234.5)', "dashboard.escape('<b>&\\'')", "dashboard.labelOf('sales', 'revenue')", "dashboard.formatOf('sales', 'margin')",
    'dashboard.filters.getAll()', "dashboard.filters.get('channel')", 'dashboard.filters.getDateRange()', 'dashboard.filters.getOptions()', 'dashboard.filters.getView()', 'dashboard.variables',
  ]) {
    const own = new Function('dashboard', `return JSON.stringify(${code})`)(dashboard);
    assert.equal(decode(await text(`JSON.stringify(${code})`)), String(own), code);
  }
  dashboard.rows('sales')[0].revenue = 0;
  assert.equal(result.rows[0].revenue, 30);
  assert.throws(() => dashboard.rows('nope'), /no answer of a component with id="nope"/);
});

test('a script that never ends is stopped at its deadline, whatever it does', async () => {
  for (const code of ['while (true) {}', "/(a+)+$/.test('a'.repeat(40) + 'b')", "for (;;) 'x'.repeat(1e6)"]) {
    const start = performance.now();
    await assert.rejects(run(code, { ms: 200 }), /did not end within 200 ms/, code);
    assert.ok(performance.now() - start < 5000, code);
  }
});

test('ordinary scripts are left as they are, and a page without a dashboard script needs nothing', async () => {
  const html = '<h1>Sales</h1><script>window.x = 1</script><p>Read this</p><output-email id="mail"></output-email>';
  assert.equal(validateDashboard(html).errors.length, 0);
  const { results } = await renderOutputs(html, { contract: 2, answers: {} }, { now: NOW, runScript: () => assert.fail('not run') });
  assert.match(results.mail.html, /Read this/);
  assert.deepEqual(checkDashboardScript(parseTree('<p>a</p>')), []);
});
