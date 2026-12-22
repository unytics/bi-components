// The dashboard script in the outputs (src/dashboard_script.js, src/outputs/dashboard_script*.js): what it asks and writes, the
// rounds of a plan, what is refused, and what a script cannot reach. The same script in a
// page, in the three browsers: tests/e2e/run.mjs ("dashboard script").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planOutputs, renderOutputs, parseTree } from '../src/outputs/index.js';
import { validateDashboard } from '../src/validate.js';
import { runDashboardScript } from '../src/outputs/dashboard_script_node.js';
import { LIMITS, checkDashboardScript } from '../src/dashboard_script.js';
import { DASHBOARD_MEMBERS, FILTERS_MEMBERS } from '../src/dashboard_script_run.js';
import { createDashboard } from '../src/dashboard.js';

const SALES = readFileSync(new URL('fixtures/dashboard_script/sales.html', import.meta.url), 'utf8');
const NOW = '2026-12-22T07:00:00Z';
const TODAY = '2026-12-22';
const decoder = new TextDecoder();
const ROWS = [{ country: 'France', revenue: 30, orders: 4, margin: 0.2 }, { country: 'Italy', revenue: 50, orders: 2, margin: 0.1 }, { country: 'Spain', revenue: 20, orders: 9, margin: 0.3 }];
const COLUMNS = [{ name: 'country', label: 'Country' }, { name: 'revenue', label: 'Revenue', format: 'eur' }, { name: 'orders', label: 'Orders', format: 'int' }, { name: 'margin', label: 'Margin', format: 'pct' }];
// What an engine answers to a query of the tests: `country` is the param of the chart of one country
const MONTHS = ['2026-10', '2026-11', '2026-12'];
const reply = ({ dimensions, measures, date_granularity, period_comparison_method }, rows = ROWS) => {
  if (period_comparison_method) {
    const before = { France: 10, Italy: 55, Spain: 40 };
    return { contract: 2, columns: [...COLUMNS.slice(0, 2), { name: 'last_year', role: 'previous', of: 'revenue' }], rows: rows.map(({ country, revenue }) => ({ country, revenue, last_year: before[country] })), meta: {} };
  }
  const names = [...(date_granularity ? ['date'] : dimensions || []), ...measures];
  const columns = [{ name: 'date', label: 'Month' }, ...COLUMNS].filter((column) => names.includes(column.name));
  const all = date_granularity ? MONTHS.map((month, index) => ({ date: `${month}-01`, revenue: 10 + index })) : dimensions ? rows : rows.slice(0, 1);
  return { contract: 2, columns, rows: all.map((row) => Object.fromEntries(names.map((name) => [name, row[name]]))), meta: {} };
};
// Plans and answers until the plan is complete: { answers (the file), rounds: [the measures asked, in each] }
const loop = async (html, { fail = {}, ...options } = {}) => {
  const file = { contract: 2, as_of: TODAY, computed_at: NOW, answers: {}, errors: {} };
  const rounds = [];
  let plan;
  do {
    plan = await planOutputs(html, { today: TODAY, ...options, answers: file });
    rounds.push(plan.queries.map(({ spec }) => spec.measures.join('+')));
    plan.queries.forEach(({ key, spec }) => (fail[spec.measures[0]] ? file.errors[key] = { message: fail[spec.measures[0]] } : file.answers[key] = reply(spec)));
  } while (!plan.complete);
  return { answers: file, rounds, plan };
};
const decode = (html) => html.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const drawn = [];
const png = async (block) => {
  drawn.push(block);
  return { bytes: new Uint8Array([137, 80, 78, 71]), width: 600, height: 300, alt: block.alt };
};
const render = async (html, { fail, ...options } = {}) => renderOutputs(html, (await loop(html, { fail })).answers, { now: NOW, png, ...options });
const page = (script, { body = '<div id="slot"></div>' } = {}) => `<h1 id="head">Sales</h1>${body}<bar-chart id="sales" measure="revenue, orders, margin" by="country"></bar-chart><script type="dashboard">${script}</script><output-email id="mail"></output-email>`;
const STATE = { filters: { channel: ['Web'] }, dateRange: ['2026-12-01', '2026-12-22'], options: {} };
const run = async (code, options) => {
  const { html } = await runDashboardScript(code, { html: '<!DOCTYPE html><html lang="en"><head></head><body><p id="a">Text</p></body></html>', day: TODAY, lang: 'en', answers: {}, errors: {}, state: STATE }, options);
  return /<p id="a">(.*)<\/p>/s.exec(html)?.[1];
};
const text = (code) => run(`document.getElementById('a').textContent = String(${code})`);

test('the plan gives the queries of the script, then those of the page it leaves', async () => {
  const first = await planOutputs(SALES, { today: TODAY });
  assert.deepEqual([first.complete, first.queries.map((query) => query.components)], [false, [['dashboard script']]]);
  assert.ok(first.outputs.length === 5 && first.outputs.every((output) => output.queries[0] === first.queries[0].key));
  const { rounds, plan } = await loop(SALES);
  // (the chart of the revenue asks more than the script: its order)
  assert.equal(plan.complete, true);
  assert.deepEqual(rounds, [['revenue'], ['revenue', 'orders', 'margin']]);
  // Without a script, one plan, as ever
  const { complete, queries } = await planOutputs('<score-card measure="revenue"></score-card><output-email></output-email>', { today: TODAY });
  assert.deepEqual([complete, queries.length], [true, 1]);
});

test('what a script asks: together, then what depends on it, each query once', async () => {
  const { rounds } = await loop(page(`
    const [{ rows }, orders, again] = await Promise.all([
      dashboard.query({ measures: ['revenue'], dimensions: ['country'] }), dashboard.query({ measures: ['orders'], dimensions: ['country'] }), dashboard.query({ measures: ['revenue'], dimensions: ['country'] })]);
    const next = await dashboard.query({ measures: ['margin'], params: { country: rows[1].country } });
    document.getElementById('head').textContent = [rows.length, orders.rows[0].orders, again.rows[1].revenue, next.rows[0].margin].join();`));
  assert.deepEqual(rounds, [['revenue', 'orders'], ['margin'], ['revenue+orders+margin']]);
  const { mail } = (await render(page("const a = await dashboard.query({ measures: ['revenue'], dimensions: ['country'] }); document.getElementById('head').textContent = JSON.stringify([Object.keys(a), a.contract, dashboard.labelOf(a, 'revenue'), dashboard.formatOf(a, 'revenue')]);"))).results;
  assert.equal(mail.subject, '[["contract","columns","rows","meta"],2,"Revenue","eur"]');
});

test('the queries of a script have the frozen selection of the outputs, unless they say theirs', async () => {
  const filters = '<period-filter default="2026-11-01, 2026-11-30"></period-filter><value-filter dimension="channel" default="Web"></value-filter>';
  const { queries } = await planOutputs(page("await Promise.all([dashboard.query({ measures: ['orders'] }), dashboard.query({ measures: ['orders'], filters: { country: 'Italy' }, date_range: null })]);", { body: filters }), { today: TODAY });
  assert.deepEqual(queries.map(({ spec }) => [spec.contract, spec.mode, spec.filters, spec.date_range]), [[2, 'semantic', { channel: 'Web' }, ['2026-11-01', '2026-11-30']], [2, 'semantic', { country: 'Italy' }, null]]);
});

test('a query refused: caught by the script, or the error of the render', async () => {
  const ask = "await dashboard.query({ measures: ['orders'], dimensions: ['country'] })";
  const { ok, results: { mail } } = (await render(page(`try { ${ask}; } catch (error) { document.getElementById('head').textContent = error.message; }`), { fail: { orders: 'orders is not allowed' } }));
  assert.deepEqual([ok, mail.subject], [true, 'orders is not allowed']);
  await assert.rejects(render(page(ask), { fail: { orders: 'orders is not allowed' } }), (error) => error.name === 'DashboardScriptError' && /^The dashboard script failed.*orders is not allowed/.test(error.message));
});

test('the limits of a script are said', async () => {
  const query = (n) => `dashboard.query({ measures: ['orders'], params: { n: ${n} } })`;
  const chart = (count) => page(`document.getElementById('slot').innerHTML = '<score-card measure="orders"></score-card>'.repeat(${count})`);
  for (const [html, message] of [
    [page(`for (let n = 0; n <= ${LIMITS.rounds}; n++) await ${query('n')};`), /asks its queries in more than 5 rounds.*Promise\.all/],
    [page(`await Promise.all(Array.from({ length: ${LIMITS.queries + 1} }, (_, n) => ${query('n')}));`), /asks more than 20 different queries/],
    [chart(LIMITS.components + 1), /more than 20 charts, tables and key figures added/],
    [page('await new Promise(() => {});'), /never ends: it waits for something that is not a query/],
    [page(`await ${query(1)}; while (true) {}`), /did not end within 1000 ms/],
  ]) {
    await assert.rejects(loop(html), (error) => error.name === 'DashboardScriptError' && message.test(error.message), String(message));
  }
  assert.equal((await render(chart(LIMITS.components))).ok, true);
  assert.equal((await loop(page(`for (let n = 1; n <= ${LIMITS.rounds}; n++) await ${query('n')};`))).rounds.length, LIMITS.rounds + 1);
  // Rendered before the plan is complete
  await assert.rejects(renderOutputs(SALES, { contract: 2, as_of: TODAY, answers: {} }, { now: NOW }), /asks a query that has no answer \(key .*\): plan again with these answers/);
});

test('a loop writes one chart per measure, in every output', async () => {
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
  // Each chart: its measure alone, in the order of the source, with the label and the format of the answer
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

test('the example of the guide gives what it says', async () => {
  const guide = readFileSync(new URL('../docs/guides/outputs.md', import.meta.url), 'utf8');
  const html = /```html\n(<h1 id="head">[\s\S]*?)```/.exec(guide)[1];
  assert.deepEqual(validateDashboard(html), { ok: true, errors: [], warnings: [] });
  const { email: mail } = (await render(html)).results;
  assert.equal(mail.subject, 'Spain loses the most');
  assert.match(mail.text, /Spain: -€20\.00 in a year[\s\S]*Italy: -€5\.00 in a year/);
  assert.doesNotMatch(mail.text, /France/);
  // Each country, its own query and its own chart
  const { answers, plan } = await loop(html);
  assert.deepEqual(plan.queries.map(({ spec }) => [spec.date_granularity, spec.params]), [['month', { only_country: 'Spain' }], ['month', { only_country: 'Italy' }]]);
  assert.equal(Object.keys(answers.answers).length, 3);
});

test('an element removed, or hidden, is in no output, and one moved or written again keeps its answer', async () => {
  const body = '<p id="note">Kept out</p><p id="far">Far</p><h1>Second</h1><section id="part"><h2>Part</h2><score-card id="kpi" measure="orders"></score-card></section>';
  const { ok, results } = await render(page(`
    document.getElementById('head').hidden = true;
    document.getElementById('note').remove();
    document.getElementById('far').style.display = 'none';
    document.querySelector('h1:not([id])').after(document.getElementById('sales'));
    const part = document.getElementById('part');
    part.innerHTML = part.innerHTML.replace('Part', 'Orders of all');`, { body }));
  assert.equal(ok, true);
  assert.doesNotMatch(results.mail.html, /Kept out|Far/);
  assert.equal(results.mail.subject, 'Second');
  assert.match(results.mail.html, /Orders of all[\s\S]*Orders/);
});

test('what a script gets wrong fails the render, with what to write', async () => {
  const fill = (markup) => page(`document.getElementById('slot').innerHTML = ${JSON.stringify(markup).replace(/<\//g, '<\\/')}`);
  const chart = (attributes) => fill(`<bar-chart ${attributes}></bar-chart>`);
  for (const [html, message] of [
    [page('null.x'), /^The dashboard script failed \(line 1\): TypeError/],
    [page('\n\nconst = 1'), /^The dashboard script failed \(line 3\): SyntaxError/],
    [page('\nfetch("x")'), /^The dashboard script failed \(line 2\): fetch is not available in a dashboard script: it has no network/],
    [page('while (true) {}'), /^The dashboard script did not end within 1000 ms/],
    [page("dashboard.query('stores')"), /dashboard\.query\("stores"\) is not available in a dashboard script: write the query/],
    [page("document.getElementById('nope').textContent = 'x'"), /TypeError/],
    [page("document.getElementById('sales').remove()"), null],
    [page("document.getElementById('mail').remove()"), /<output-email id="mail"> cannot be removed/],
    [page("document.getElementById('sales').setAttribute('measure', 'orders')"), null],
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
});

test('a script has the whole language, and nothing of the machine', async () => {
  assert.equal(await text("[1, 1].map((n) => n ** 2).at(-1) + (null ?? 'z') + [3, 1, 2].toSorted().join('') + (() => { class A { #x = 7; get x() { return this.#x; } } return new A().x; })()"), '1z1237');
  assert.equal(await text("document === window.document && dashboard === window.dashboard"), 'true');
  for (const [code, message] of [
    ...['process', 'require', 'globalThis', 'self', 'eval', 'Function', 'WebAssembly', 'console', 'location', 'navigator', 'localStorage', 'Image', 'runDashboardScript'].map((name) => [name, new RegExp(`${name} is not available in a dashboard script: `)]),
    ['setTimeout(() => {}, 1)', /setTimeout is not available.*runs from top to bottom/],
    ['window.innerWidth', /window\.innerWidth is not available/], ['innerWidth', /no screen/], ['total = 3', /declare a variable with const or let/],
    ['dashboard.rows("sales")', /dashboard\.rows is not available.*it has query, format/], ['dashboard.sql("x")', /dashboard\.sql.*dashboard\.query/], ['dashboard.subscribe(() => {})', /dashboard\.subscribe/],
    ["dashboard.filters.set('channel', 'x')", /dashboard\.filters\.set.*never changes it/], ['dashboard.x = 1', /read only/],
    ['new Intl.NumberFormat("fr")', /Intl is not available.*dashboard\.format/], ['(1).toLocaleString()', /dashboard\.format/], ['new Date().toLocaleDateString()', /./], ["['b', 'a'].sort((a, b) => a.localeCompare(b))", /compare with </],
    ["new Date('12/22/2026')", /2026-12-31/],
    ["document.body.addEventListener('click', () => {})", /addEventListener is not available.*write the code directly/], ['document.body.onclick = () => {}', /onclick/], ["document.addEventListener('x', 1)", /addEventListener/],
    ["document.write('x')", /insertAdjacentHTML/], ['document.body.getBoundingClientRect()', /no screen/], ['document.body.offsetWidth', /no screen/], ['document.defaultView', /the page and the figures only/],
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
  const doc = { getElementById: () => null, documentElement: null };
  globalThis.document = doc;
  t.after(() => delete globalThis.document);
  const { dashboard, sync } = createDashboard({ query: async () => null });
  sync({ filters: { channel: ['Web'] }, dateRange: ['2026-12-01', '2026-12-22'] });
  assert.deepEqual(DASHBOARD_MEMBERS.filter((name) => !(name in dashboard)), []);
  assert.deepEqual(FILTERS_MEMBERS.filter((name) => typeof dashboard.filters[name] !== 'function'), []);
  assert.equal(await text("Object.keys(dashboard).join() + ' ' + Object.keys(dashboard.filters).join()"), `${DASHBOARD_MEMBERS.join()} ${FILTERS_MEMBERS.join()}`);
  for (const code of [
    "dashboard.format(1234.5, 'eur')", "dashboard.format(0.5, 'pct')", 'dashboard.format(null)', 'dashboard.format(1234.5)', "dashboard.escape('<b>&\\'')", "dashboard.labelOf({ columns: [{ name: 'a', label: 'B' }] }, 'a')", "dashboard.formatOf({ columns: [{ name: 'a', format: 'pct' }] }, 'a')",
    'dashboard.filters.getAll()', "dashboard.filters.get('channel')", 'dashboard.filters.getDateRange()', 'dashboard.filters.getOptions()', 'dashboard.filters.getView()', 'dashboard.variables',
  ]) {
    const own = new Function('dashboard', `return JSON.stringify(${code})`)(dashboard);
    assert.equal(decode(await text(`JSON.stringify(${code})`)), String(own), code);
  }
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

test('a link the script writes is refused by an output, unless its host is one of linkHosts', async () => {
  const body = '<p id="a"><a href="https://saved.example/x">Saved</a></p><data-table id="t" measure="revenue" by="country" link="https://saved.example/{country}"></data-table><bi-markdown id="m">[Saved](https://saved.example/m)</bi-markdown><div id="slot"></div>';
  const links = ({ results }) => Array.from(results.mail.html.matchAll(/href="([^"]*)"/g), ([, href]) => href);
  const write = (html) => page(`document.getElementById('slot').innerHTML = ${JSON.stringify(html).replace(/<\//g, '<\\/')};`, { body });
  const saved = ['https://saved.example/x', 'https://saved.example/France', 'https://saved.example/Italy', 'https://saved.example/Spain', 'https://saved.example/m'];
  // Those of the page stay, also written again
  assert.deepEqual(links(await render(write('<a href="#top">Top</a>'))), saved);
  assert.deepEqual(links(await render(page("const p = document.getElementById('a'); p.innerHTML = p.innerHTML;", { body }))), saved);
  const refused = [
    [write('<p><a href="https://evil.example/?r=50">More</a></p>'), 'evil.example'],
    [write('<data-table measure="orders" by="country" link="https://evil.example/{country}"></data-table>'), 'evil.example'],
    [write('<bi-markdown>[More](https://evil.example/?r=50)</bi-markdown>'), 'evil.example'],
    [page("document.getElementById('mail').setAttribute('link', 'https://evil.example/?r=50');", { body }), 'evil.example'],
    [page("document.getElementById('t').setAttribute('link', 'https://saved.example.evil.example/{country}');", { body }), 'saved.example.evil.example'],
    [write('<p><a href="https://saved.example/?r=50">Same host as a link of the page</a></p>'), 'saved.example'],
  ];
  for (const [html, host] of refused) {
    const { ok, results, report } = await render(html);
    assert.deepEqual([ok, results.mail], [false, undefined], html);
    const [problem] = report.messages.filter((one) => one.code === 'output-script-link');
    assert.match(problem.message, new RegExp(`wrote a link to ${host}, which an output refuses.*add ${host} to linkHosts \\(link_hosts in Python, --link-host`));
    const allowed = await render(html, { linkHosts: [host, 'saved.example'] });
    assert.equal(allowed.ok, true);
    assert.ok(links(allowed).some((href) => href.startsWith(`https://${host}/`)), html);
    // A preview: the text, and why
    const preview = await render(html, { scriptLinks: 'text' });
    assert.equal(preview.ok, true);
    assert.equal(preview.report.messages.find((one) => one.code === 'output-script-link').level, 'warning');
    assert.ok(links(preview).every((href) => saved.includes(href)), html);
  }
  for (const html of ['<p><a href="mailto:a@evil.example?body=50">Mail</a></p>', '<bi-markdown>[Mail](mailto:a@evil.example)</bi-markdown>', '<p><a href="//evil.example/50">No scheme</a></p>', '<data-table measure="orders" by="country" link="{country}"></data-table>']) {
    assert.equal((await render(write(html), { linkHosts: ['evil.example', 'saved.example'] })).ok, false, html);
  }
  // A page without a script: as before
  assert.deepEqual(links(await renderOutputs('<p><a href="https://any.example/">Any</a></p><output-email id="mail"></output-email>', { contract: 2, answers: {} }, { now: NOW })), ['https://any.example/']);
});
