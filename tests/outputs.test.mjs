// The outputs (src/outputs/): selectors, what each output takes, the plan and its keys, the cards of Teams, Slack and
// Google Chat, the email and its MIME message, the Excel file, the PNG images, the escaping of each channel, the
// command line. The checks of the validator are cases of tests/fixtures/validate_dashboard.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { inflateRawSync } from 'node:zlib';
import { parseTree, elements } from '../src/outputs/tree.js';
import { parseSelectors, matches } from '../src/outputs/selector.js';
import { readOutputs, selection, parseFor } from '../src/outputs/select.js';
import { checkOutputs } from '../src/outputs/check.js';
import { verdictTable, KINDS, LIMITS } from '../src/outputs/kinds.js';
import { planOutputs, renderOutputs, handleRequest, queryKey, canonicalJson } from '../src/outputs/index.js';
import { escapeHtml, escapeTeams, escapeSlack, escapeGoogleChat, safeUrl, clip } from '../src/outputs/escape.js';
import { withText, pngSize } from '../src/outputs/png.js';
import { encodeWord } from '../src/outputs/mime.js';
import { fillPlaceholders, periodText } from '../src/outputs/text.js';
import { buildContent, flatBlocks } from '../src/outputs/content.js';

const ROOT = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, ROOT), 'utf8');
const WEEKLY = read('tests/fixtures/outputs/weekly.html');
const ANSWERS = JSON.parse(read('tests/fixtures/outputs/weekly.answers.json'));
const NOW = '2026-12-01T07:00:00Z';
const decoder = new TextDecoder();
const text = (bytes) => decoder.decode(bytes);

// One rendering of the weekly document, shared by the tests that read its files
let rendered = null;
const weekly = async () => {
  rendered ??= await renderOutputs(WEEKLY, ANSWERS, { now: NOW });
  return rendered;
};
const file = async (name) => {
  const found = (await weekly()).files.find((one) => one.name === name);
  assert.ok(found, `${name} is rendered`);
  return found;
};

// The entries of a zip file (the xlsx): { name: text }
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = {};
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extra = view.getUint16(offset + 28, true);
    const name = text(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extra;
    const data = bytes.subarray(start, start + size);
    out[name] = text(method === 8 ? inflateRawSync(data) : data);
    offset = start + size;
  }
  return out;
}

test('selectors: types, ids, classes, attributes and descendants; what is not supported is refused', () => {
  const root = parseTree('<section id="a" class="kpi big"><bar-chart horizontal by="x"></bar-chart></section><bar-chart id="b"></bar-chart>');
  const [section, inner, outer] = Array.from(elements(root));
  const match = (selector, node) => matches(node, parseSelectors(selector).selectors[0]);
  assert.ok(match('#a', section));
  assert.ok(match('section.kpi.big', section));
  assert.ok(match('bar-chart[horizontal]', inner));
  assert.ok(match('bar-chart[by="x"]', inner));
  assert.ok(match('#a bar-chart', inner));
  assert.ok(!match('#a bar-chart', outer));
  assert.ok(!match('.small', section));
  assert.deepEqual(parseSelectors('#a, #b').selectors.map((one) => one.text), ['#a', '#b']);
  for (const [value, reason] of [['section > bar-chart', '">" is not supported'], ['a:hover', '":" is not supported'], ['#', '"#" must be followed by a name'], [' , ', 'an empty list'], ['#a,', 'an empty selector']]) {
    assert.equal(parseSelectors(value).error?.reason, reason, value);
  }
});

test('selection: include picks in document order, an ancestor brings its descendants, for keeps an element out', () => {
  const root = parseTree(WEEKLY);
  const outputs = readOutputs(root);
  assert.deepEqual(outputs.map((one) => one.name), ['data', 'chart', 'email', 'teams', 'slack', 'google_chat']);
  const email = outputs.find((one) => one.kind === 'email');
  assert.deepEqual(selection(root, email).nodes.map((node) => node.attrs.id), ['kpis', 'detail']);
  // Without include: the whole page, minus what `for` keeps for other outputs (#annex is for xlsx)
  const all = selection(parseTree(WEEKLY.replace(' include="#kpis, #detail"', '')), { ...email, attrs: {} });
  assert.ok(!all.nodes.some((node) => node.attrs?.id === 'annex'));
  assert.ok(all.nodes.some((node) => node.attrs?.id === 'kpis'));
  assert.deepEqual(parseFor('xlsx, #data dashboard sms'), { kinds: ['xlsx', 'dashboard'], ids: ['data'], unknown: ['sms'] });
});

test('the weekly document of the spec validates with warnings only', () => {
  const problems = checkOutputs(parseTree(WEEKLY));
  assert.deepEqual(problems.filter((one) => one.level === 'error'), []);
  assert.deepEqual(problems.map((one) => one.code).sort(), ['output-experimental', 'output-experimental', 'output-simplified', 'output-simplified', 'output-simplified']);
});

test('the verdict table: every component, every output, the refusals the spec names', () => {
  const table = verdictTable();
  for (const [tag, verdicts] of Object.entries(table)) {
    assert.deepEqual(Object.keys(verdicts), KINDS, tag);
  }
  assert.equal(table['scatter-chart'].teams, 'refused');
  assert.equal(table['scatter-chart'].email, 'pass');
  assert.equal(table['data-table'].png, 'refused');
  assert.equal(table['measures-explorer'].xlsx, 'refused');
  assert.equal(table['bar-chart-grid'].slack, 'refused');
  assert.equal(table['waterfall-chart'].teams, 'simplified');
});

test('the verdict table of docs/reference/outputs.md is the one of src/outputs/kinds.js', () => {
  const markdown = read('docs/reference/outputs.md');
  const start = markdown.indexOf('| Component | Email | Teams | Slack | Google Chat | Excel | PNG |');
  assert.ok(start !== -1, 'the table is in the reference');
  const rows = markdown.slice(start).split('\n').slice(2).filter((line) => line.startsWith('| `<'));
  const words = { pass: 'yes', simplified: 'simplified', refused: 'no' };
  const written = Object.fromEntries(rows.map((line) => {
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    return [cells[0].replace(/^`<|>`$/g, ''), cells.slice(1)];
  }));
  // Every component, in the order of the library, and no other
  assert.deepEqual(Object.keys(written), Object.keys(verdictTable()));
  for (const [tag, verdicts] of Object.entries(verdictTable())) {
    assert.deepEqual(written[tag], KINDS.map((kind) => words[verdicts[kind]]), tag);
  }
});

test('the key of a query: the cases of tests/fixtures/frozen_keys.json, which Python checks too', () => {
  const fixture = JSON.parse(read('tests/fixtures/frozen_keys.json'));
  assert.ok(fixture.cases.length >= 8);
  for (const { spec, canonical, key } of fixture.cases) {
    assert.equal(canonicalJson(spec), canonical);
    assert.equal(queryKey(spec), key);
    assert.match(key, /^[0-9a-f]{16}$/);
  }
  // Filter values in any order, the same key; measures in another order, another key
  assert.equal(queryKey({ measures: ['a'], filters: { c: ['x', 'y'] } }), queryKey({ filters: { c: ['y', 'x'] }, measures: ['a'] }));
  assert.notEqual(queryKey({ measures: ['a', 'b'] }), queryKey({ measures: ['b', 'a'] }));
});

test('the plan: filters frozen at their default, one query once, the outputs that need each', async () => {
  const plan = await planOutputs(WEEKLY, { today: '2026-12-01' });
  assert.equal('version' in plan, false);
  assert.ok(plan.queries.every((query) => query.spec.contract === 2), 'every query says its contract');
  assert.equal(plan.as_of, '2026-12-01');
  assert.deepEqual(plan.state, { filters: { channel: 'Web' }, dateRange: ['2026-11-23', '2026-11-29'], options: {} });
  const keys = plan.queries.map((query) => query.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const query of plan.queries) {
    assert.equal(query.key, queryKey(query.spec));
  }
  assert.deepEqual(Object.keys(ANSWERS.answers).sort(), [...keys].sort());
  const teams = plan.outputs.find((one) => one.kind === 'teams');
  assert.ok(teams.queries.every((key) => keys.includes(key)));
  // Only some outputs: fewer queries
  const slack = await planOutputs(WEEKLY, { today: '2026-12-01', outputs: ['slack'] });
  assert.deepEqual(slack.outputs.map((one) => one.kind), ['slack']);
  assert.ok(slack.queries.length < plan.queries.length);
  await assert.rejects(planOutputs(WEEKLY, { today: '1 December' }), /today is a day/);
});

test('render: every output of the weekly document, with a report', async () => {
  const { ok, files, report } = await weekly();
  assert.equal(ok, true);
  assert.deepEqual(files.map((one) => one.name), [
    'weekly-sales.xlsx', 'countries.png', 'countries.alt.txt', 'email.eml', 'email.html', 'email/chart-1.png', 'email/chart-2.png',
    'teams.json', 'teams.message.json', 'slack.json', 'google_chat.json', 'report.json',
  ]);
  assert.deepEqual(report.outputs.map((one) => [one.name, one.ok]), [['data', true], ['chart', true], ['email', true], ['teams', true], ['slack', true], ['google_chat', true]]);
  assert.equal(report.verdicts.refused, 0);
  assert.equal(report.computed_at, '2026-12-01T06:58:00Z');
  assert.deepEqual(JSON.parse(text((await file('report.json')).bytes)), report);
});

test('render is deterministic: the same answers, the same files', async () => {
  const again = await renderOutputs(WEEKLY, ANSWERS, { now: NOW });
  for (const [index, one] of (await weekly()).files.entries()) {
    assert.deepEqual(again.files[index].bytes, one.bytes, one.name);
  }
});

test('the answers file says its contract: another, none, or the version of before is refused', async () => {
  assert.equal('version' in (await weekly()).report, false);
  const { contract: _, ...before } = { ...ANSWERS, version: 1 };
  const current = ANSWERS;
  for (const [answers, message] of [
    [{ ...current, contract: 1 }, 'answers file: contract is 2 (this version of BI Components), not 1'],
    [{ ...current, contract: '2' }, 'answers file: contract is 2 (this version of BI Components), not "2"'],
    [{ ...current, contract: undefined }, 'answers file: contract is 2 (this version of BI Components), not none'],
    [before, 'answers file: contract is 2 (this version of BI Components), not none'],
    [{ ...before, contract: '1' }, 'answers file: contract is 2 (this version of BI Components), not "1"'],
    [undefined, 'answers file: an object { "contract": 2, "answers": { key: { "columns", "rows", "meta" } } }'],
  ]) {
    await assert.rejects(renderOutputs(WEEKLY, answers, { now: NOW }), (error) => error instanceof TypeError && error.message === message, JSON.stringify(answers?.contract));
  }
  // An answer copied as the engine gave it may say its contract: the same one
  const key = Object.keys(ANSWERS.answers)[0];
  const copied = { ...ANSWERS, answers: { ...ANSWERS.answers, [key]: { contract: 2, ...ANSWERS.answers[key] } } };
  assert.equal((await renderOutputs(WEEKLY, copied, { now: NOW })).ok, true);
  const other = { ...ANSWERS, answers: { ...ANSWERS.answers, [key]: { ...ANSWERS.answers[key], contract: 1 } } };
  await assert.rejects(renderOutputs(WEEKLY, other, { now: NOW }), new RegExp(`^TypeError: answers file: contract is 2 \\(this version of BI Components\\), not 1 in the answer ${key}$`));
});

test('a query that failed: the output is not rendered, unless allowErrors', async () => {
  const key = Object.keys(ANSWERS.answers)[0];
  const failing = { ...ANSWERS, answers: { ...ANSWERS.answers }, errors: { [key]: { message: 'Access denied on store' } } };
  delete failing.answers[key];
  const refused = await renderOutputs(WEEKLY, failing, { now: NOW, outputs: ['teams', 'slack', 'google_chat', 'data'] });
  assert.equal(refused.ok, false);
  assert.ok(refused.report.outputs.some((one) => !one.ok && one.messages.some((message) => /Access denied on store/.test(message.message))));
  const allowed = await renderOutputs(WEEKLY, failing, { now: NOW, outputs: ['teams', 'slack', 'google_chat', 'data'], allowErrors: true });
  assert.equal(allowed.ok, true);
  assert.match(text(allowed.files.find((one) => one.name === 'teams.json').bytes), /Not available/);
});

test('Teams: an Adaptive Card 1.5, native charts with a text fallback, under 28 KB, and its Workflows message', async () => {
  const card = JSON.parse(text((await file('teams.json')).bytes));
  assert.equal(card.type, 'AdaptiveCard');
  assert.equal(card.version, '1.5');
  assert.equal(card.msteams?.width, 'Full');
  const flat = JSON.stringify(card);
  assert.ok(flat.length < LIMITS.teamsCard);
  const charts = [];
  const walk = (value) => {
    if (Array.isArray(value)) {
      value.forEach(walk);
    }
    else if (value && typeof value === 'object') {
      if (String(value.type).startsWith('Chart.')) {
        charts.push(value);
      }
      Object.values(value).forEach(walk);
    }
  };
  walk(card.body);
  assert.ok(charts.length >= 1);
  for (const chart of charts) {
    assert.equal(chart.fallback?.type, 'TextBlock');
    assert.ok(chart.fallback.text.length > 10);
  }
  assert.match(flat, /Data at/);
  const message = JSON.parse(text((await file('teams.message.json')).bytes));
  assert.equal(message.type, 'message');
  assert.equal(message.attachments[0].contentType, 'application/vnd.microsoft.card.adaptive');
  assert.deepEqual(message.attachments[0].content, card);
});

test('Slack: blocks with a notification text, two charts at most, tables in the shared budget, no image', async () => {
  const message = JSON.parse(text((await file('slack.json')).bytes));
  assert.ok(message.text.length > 0);
  assert.ok(message.blocks.length <= LIMITS.slackBlocks);
  assert.ok(message.blocks.filter((block) => block.type === 'data_visualization').length <= LIMITS.slackCharts);
  assert.ok(!message.blocks.some((block) => block.type === 'image'));
  assert.ok(!('channel' in message));
  assert.equal(message.blocks[0].type, 'header');
});

test('Google Chat: a cardsV2 card, under 32,000 bytes, no image', async () => {
  const message = JSON.parse(text((await file('google_chat.json')).bytes));
  assert.equal(message.cardsV2.length, 1);
  const card = message.cardsV2[0].card;
  assert.ok(card.header.title);
  assert.ok(Buffer.byteLength(JSON.stringify(message)) < LIMITS.googleChatBytes);
  assert.doesNotMatch(JSON.stringify(message), /"image"/);
});

test('the email: tables and inline styles, images by cid with their alt text, no script', async () => {
  const html = text((await file('email.html')).bytes);
  assert.match(html, /<table role="presentation"/);
  assert.doesNotMatch(html, /<script|<style|class="/i);
  const images = [...html.matchAll(/<img [^>]*>/g)].map((match) => match[0]);
  assert.equal(images.length, 2);
  for (const image of images) {
    assert.match(image, /src="cid:chart-\d@bi-components"/);
    assert.match(image, /alt="[^"]{10,}"/);
    assert.match(image, /width="\d+"/);
  }
  assert.match(html, /Data at/);
});

test('the .eml: multipart/mixed, related images by Content-ID, the attachments, an encoded subject', async () => {
  const eml = text((await file('email.eml')).bytes);
  const [head] = eml.split('\r\n\r\n');
  assert.match(head, /^Subject: Weekly sales$/m);
  assert.match(head, /^MIME-Version: 1\.0$/m);
  assert.match(head, /^Date: /m);
  assert.doesNotMatch(head, /^(From|To):/m);
  assert.match(head, /Content-Type: multipart\/mixed; boundary="=_bic_mixed_/);
  assert.match(eml, /Content-Type: multipart\/alternative/);
  assert.match(eml, /Content-Type: multipart\/related/);
  assert.match(eml, /Content-ID: <chart-1@bi-components>/);
  assert.match(eml, /Content-Disposition: attachment; filename="weekly-sales\.xlsx"/);
  assert.match(eml, /Content-Disposition: attachment; filename="countries\.png"/);
  assert.ok(eml.split('\r\n').every((line) => line.length <= 998));
  assert.equal(encodeWord('Ventes · décembre'), '=?UTF-8?B?VmVudGVzIMK3IGTDqWNlbWJyZQ==?=');
  assert.equal(encodeWord('Weekly sales'), 'Weekly sales');
});

test('the Excel file: one sheet per chart or table, the key figures, an About sheet', async () => {
  const entries = unzip((await file('weekly-sales.xlsx')).bytes);
  const workbook = entries['xl/workbook.xml'];
  const names = [...workbook.matchAll(/<sheet name="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(names, ['Countries', 'Daily', 'Detail Table', 'About']);
  assert.match(Object.values(entries).join(''), /France/);
});

test('PNG: a valid image, its size, the alt text in the file', async () => {
  const png = (await file('countries.png')).bytes;
  assert.deepEqual(Array.from(png.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  const { width, height } = pngSize(png);
  assert.equal(width, 1200);
  assert.ok(height > 300);
  assert.match(text(png.subarray(0, 4000)), /tEXt(Title|Description)/);
  assert.match(text((await file('countries.alt.txt')).bytes), /France/);
  const tagged = withText(png, { Comment: 'x' });
  assert.equal(tagged.length, png.length + 12 + 'Comment'.length + 1 + 1);
});

test('escaping: what the data writes is inert text in every channel', () => {
  assert.equal(escapeHtml('<img src=x onerror=alert(1)> & "'), '&lt;img src=x onerror=alert(1)&gt; &amp; &quot;');
  assert.equal(escapeTeams('**big** [link](javascript:alert(1)) # title'), '\\*\\*big\\*\\* \\[link\\](javascript:alert(1)) \\# title');
  assert.equal(escapeTeams('- item\n1. first'), '\\- item\n1\\. first');
  assert.equal(escapeSlack('<!channel> <@U123> *bold*'), '&lt;!channel&gt; &lt;@U123&gt; *‍bold*‍');
  assert.equal(escapeGoogleChat('<users/all> _x_'), '&lt;users/all&gt; _‍x_‍');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('https://user:pass@example.com/'), null);
  assert.equal(safeUrl('http://example.com/'), null);
  assert.equal(safeUrl('https://example.com/a b'), null);
  assert.equal(safeUrl('https://example.com/d?x=1'), 'https://example.com/d?x=1');
  assert.equal(clip('abcdef', 4), 'abc…');
});

test('an injection in the data and the titles reaches no channel as markup', async () => {
  const html = `<h1>Sales &lt;script&gt;alert(1)&lt;/script&gt; *now*</h1>
<bar-chart id="countries" measure="revenue" by="country"></bar-chart>
<output-email include="#countries"></output-email>
<output-teams include="#countries"></output-teams>
<output-slack include="#countries"></output-slack>
<output-google-chat include="#countries"></output-google-chat>`;
  const plan = await planOutputs(html, { today: '2026-12-01' });
  const evil = ['<script>alert(1)</script>', '<!channel>', '[x](javascript:alert(1))', '<users/all>', '*bold*'];
  const answers = { contract: 2, computed_at: NOW, answers: Object.fromEntries(plan.queries.map((query) => [query.key, { columns: [{ name: 'country' }, { name: 'revenue' }], rows: evil.map((country, index) => ({ country, revenue: 10 - index })), meta: {} }])) };
  const { files } = await renderOutputs(html, answers, { now: NOW, png: async () => ({ bytes: new Uint8Array([137, 80, 78, 71]), width: 600, height: 300, alt: 'chart' }) });
  const out = Object.fromEntries(files.map((one) => [one.name, text(one.bytes)]));
  assert.doesNotMatch(out['email.html'], /<script/i);
  assert.match(out['email.html'], /<th scope="col"|&lt;script&gt;/);
  // The texts each channel reads as markup: mrkdwn of Slack (and its notification), TextBlock of Teams, the text of Chat
  const marked = (value, keep) => {
    const found = [];
    const walk = (item) => {
      if (Array.isArray(item)) {
        item.forEach(walk);
      }
      else if (item && typeof item === 'object') {
        if (keep(item) && typeof item.text === 'string') {
          found.push(item.text);
        }
        Object.values(item).forEach(walk);
      }
    };
    walk(value);
    return found.join('\n');
  };
  const slack = JSON.parse(out['slack.json']);
  const slackMarkup = `${slack.text}\n${marked(slack.blocks, (item) => item.type === 'mrkdwn')}`;
  assert.doesNotMatch(slackMarkup, /<!channel>|<script/);
  assert.doesNotMatch(slackMarkup, /\*now\*/);
  const teams = marked(JSON.parse(out['teams.json']).body, (item) => item.type === 'TextBlock' || item.type === 'TextRun');
  assert.ok(!teams.includes('[x](javascript'));
  assert.match(teams, /\\\*now\\\*/);
  const chat = marked(JSON.parse(out['google_chat.json']).cardsV2, () => true);
  assert.doesNotMatch(chat, /<users\/all>|<script|<!channel>/);
  // In a chart, a label is plain text: Slack and Teams draw it as it is
});

test('texts: the period, the placeholders', () => {
  assert.equal(periodText(['2026-11-01', '2026-11-30'], 'en'), 'November 2026');
  assert.equal(fillPlaceholders('Sales · {period} ({as_of}) {title}', { period: 'November 2026', asOf: '1 December 2026', title: 'Weekly' }), 'Sales · November 2026 (1 December 2026) Weekly');
});

test('the JSON protocol of the Python package: plan and render in, base64 files out, a usage error says so', async () => {
  const plan = await handleRequest({ command: 'plan', html: WEEKLY, options: { today: '2026-12-01' } });
  assert.equal(plan.ok, true);
  assert.equal(plan.plan.queries.length, Object.keys(ANSWERS.answers).length);
  const result = await handleRequest({ command: 'render', html: WEEKLY, answers: ANSWERS, options: { outputs: ['teams'], now: NOW } });
  assert.equal(result.ok, true);
  assert.deepEqual(result.files.map((one) => one.name), ['teams.json', 'teams.message.json', 'report.json']);
  assert.equal(JSON.parse(Buffer.from(result.files[0].data, 'base64').toString()).type, 'AdaptiveCard');
  assert.equal((await handleRequest({ command: 'send', html: WEEKLY })).usage, true);
  // An answers file of another contract is a wrong usage: the host wrote it for another version
  const other = await handleRequest({ command: 'render', html: WEEKLY, answers: { ...ANSWERS, contract: 1 }, options: { outputs: ['teams'] } });
  assert.deepEqual([other.ok, other.usage, other.error], [false, true, 'answers file: contract is 2 (this version of BI Components), not 1']);
  assert.equal((await handleRequest({})).usage, true);
  assert.equal((await handleRequest({ command: 'plan', html: '<p>No output</p>', options: { outputs: ['teams'] } })).usage, true);
});

test('the command line: plan, render into a folder, exit codes', () => {
  const cli = new URL('../bin/bi-components.mjs', import.meta.url).pathname;
  const fixture = new URL('fixtures/outputs/weekly.html', import.meta.url).pathname;
  const plan = JSON.parse(execFileSync(process.execPath, [cli, 'render', 'plan', fixture, '--today', '2026-12-01', '--output', 'teams']));
  assert.deepEqual(plan.outputs.map((one) => one.kind), ['teams']);
  const usage = spawnSync(process.execPath, [cli, 'render', 'plan', fixture, '--nope']);
  assert.equal(usage.status, 2);
  const missing = spawnSync(process.execPath, [cli, 'render', fixture]);
  assert.equal(missing.status, 2);
  const request = JSON.stringify({ command: 'render', html: WEEKLY, answers: ANSWERS, options: { outputs: ['google_chat'] } });
  const done = spawnSync(process.execPath, [cli, 'render', '--stdin'], { input: request });
  assert.equal(done.status, 0);
  assert.equal(JSON.parse(done.stdout).ok, true);
});

test('embedDashboard outputs: false: the frame document turns the tabs of the outputs off', async () => {
  const { buildDashboardDocument, buildSrcdoc } = await import('../src/connectors/host-bridge.js');
  assert.doesNotMatch(buildDashboardDocument({ body: '<p></p>' }), /bi-components-outputs/);
  assert.match(buildDashboardDocument({ body: '<p></p>', outputs: false }), /<meta name="bi-components-outputs" content="off">/);
  assert.match(buildSrcdoc({ body: '<p></p>', components: 'https://example.com/dist/bi-components.js', outputs: false }), /bi-components-outputs&quot; content=&quot;off|bi-components-outputs" content="off/);
});

test('every component in every output: tests/fixtures/outputs/every.html, with the answers of the engine of the examples', async () => {
  const html = read('tests/fixtures/outputs/every.html');
  const answers = JSON.parse(read('tests/fixtures/outputs/every.answers.json'));
  // The answers were recorded for this plan: a change of a query shows here first
  assert.deepEqual((await planOutputs(html, { today: '2026-12-01' })).queries.map((query) => query.key).sort(), Object.keys(answers.answers).sort());
  const { ok, files, report } = await renderOutputs(html, answers, { now: NOW });
  assert.equal(ok, true, JSON.stringify(report.messages.filter((one) => one.level === 'error')));
  const out = Object.fromEntries(files.map((one) => [one.name, one]));
  assert.equal(files.filter((one) => /^email\/chart-\d+\.png$/.test(one.name)).length, 16);
  assert.equal(files.filter((one) => !one.name.startsWith('email/') && one.name.endsWith('.png')).length, 12);
  assert.ok(out['every-november-2026.xlsx']);
  // Teams: the comparison as a second series, the bars of several series on one scale (never the stacked
  // horizontal bars of Teams, shares of their row), a table of 10 rows at most
  const card = JSON.parse(text(out['teams.json'].bytes));
  const types = JSON.stringify(card.body).match(/"type":"[A-Za-z.]+"/g).map((one) => one.slice(8, -1));
  assert.ok(types.includes('Chart.VerticalBar.Grouped'));
  assert.ok(!types.includes('Chart.HorizontalBar.Stacked'));
  assert.ok(types.includes('Chart.Pie'));
  assert.ok(types.includes('Table'));
  assert.ok(out['teams.json'].bytes.length < LIMITS.teamsCard);
  // Slack: two charts, the waterfall as a table whose first column is named, the line with its last 20 days
  const slack = JSON.parse(text(out['slack.json'].bytes));
  const charts = slack.blocks.filter((block) => block.type === 'data_visualization');
  assert.equal(charts.length, 2);
  const line = charts.find((block) => block.chart.type === 'line');
  assert.equal(line.chart.axis_config.categories.length, 20);
  assert.equal(line.chart.axis_config.categories.at(-1), '30 Nov 2026');
  const tables = slack.blocks.filter((block) => block.type === 'table');
  assert.equal(tables[0].rows[0][0].text, 'Category');
  assert.ok(tables.reduce((sum, block) => sum + block.rows.flat().reduce((n, cell) => n + cell.text.length, 0), 0) <= LIMITS.slackTableCharacters);
  assert.equal(slack.text, 'Every component: November 2026');
  // Google Chat: text bars, sparklines, grids, the tabs as sections; under its limits
  const chat = JSON.parse(text(out['google_chat.json'].bytes));
  assert.ok(out['google_chat.json'].bytes.length < LIMITS.googleChatBytes);
  const widgets = chat.cardsV2[0].card.sections.flatMap((section) => section.widgets);
  assert.ok(widgets.length <= LIMITS.googleChatWidgets);
  assert.ok(widgets.some((widget) => widget.grid));
  assert.match(JSON.stringify(widgets), /█/);
  // The email: its 16 charts by cid, a link, the KPIs side by side at the same width
  const email = text(out['email.html'].bytes);
  assert.equal((email.match(/src="cid:chart-\d+@bi-components"/g) || []).length, 16);
  assert.match(email, /href="https:\/\/example\.com\/dashboards\/every"/);
  assert.match(email, /<td valign="top" width="50%"/);
  assert.ok(out['email.html'].bytes.length < LIMITS.emailHtml);
});

test('the tabs of a preview: the messages first in the order of the page, then the dashboard, then the files', async () => {
  const { tabOrder } = await import('../src/outputs/ui.js');
  const outputs = readOutputs(parseTree('<output-xlsx id="data"></output-xlsx><output-slack></output-slack><output-png id="chart"></output-png><output-email></output-email><output-teams></output-teams>'));
  const names = (order) => order.map((one) => (one ? one.name : 'dashboard'));
  assert.deepEqual(names(tabOrder(outputs, { preview: true })), ['slack', 'email', 'teams', 'dashboard', 'data', 'chart']);
  // A published dashboard: the dashboard first, then each kind in the usual order
  assert.deepEqual(names(tabOrder(outputs)), ['dashboard', 'email', 'teams', 'slack', 'data', 'chart']);
  // Files only: the dashboard first in a preview too
  assert.deepEqual(names(tabOrder(readOutputs(parseTree('<output-png></output-png>')), { preview: true })), ['dashboard', 'png']);
});

test('the Code view: what each official tool takes, then the whole message', async () => {
  const ui = await import('../src/outputs/ui.js');
  const { cardJson, codeForms } = ui;
  const teams = { card: { type: 'AdaptiveCard', body: [] }, payload: { type: 'message' } };
  const slack = { payload: { text: 'fallback', blocks: [{ type: 'section', text: { type: 'mrkdwn', text: '&lt;img src=x onerror=alert(1)&gt;' } }] } };
  const chat = { payload: { text: 'x', cardsV2: [{ cardId: 'bi-components', card: { header: { title: 'T' }, sections: [] } }] } };
  assert.equal(cardJson('teams', teams), teams.card);
  assert.deepEqual(cardJson('slack', slack), { blocks: slack.payload.blocks });
  assert.deepEqual(Object.keys(cardJson('slack', slack)), ['blocks']);  // what the Block Kit Builder takes, nothing else
  assert.equal(cardJson('google_chat', chat), chat.payload.cardsV2[0].card);
  // Code: the form the official tool takes first (Card | Blocks), then the whole message a webhook takes (Message)
  for (const [kind, data] of [['teams', teams], ['slack', slack], ['google_chat', chat]]) {
    const forms = codeForms(kind, data);
    assert.deepEqual(forms.map((form) => form.id), ['card', 'message']);
    assert.deepEqual(forms[0].json, cardJson(kind, data));
    assert.equal(forms[1].json, data.payload);
    assert.equal(forms[0].label, kind === 'slack' ? 'output.code_blocks' : 'output.code_card');
  }
  // No button to open them: Copy, and the viewer pastes it
  assert.equal(ui.officialToolUrl, undefined);
});

test('the mock-ups write the data as text: innerHTML only for the cleaned email, every message of their UI in each language', async () => {
  const source = read('src/outputs/ui.js');
  assert.deepEqual(source.match(/\.innerHTML\b|insertAdjacentHTML|outerHTML|document\.write/g), ['.innerHTML']);
  assert.match(source, /attachShadow\(\{ mode: 'open' \}\)\.innerHTML = sanitizeSnapshot\(html\)/);
  // The email preview is as high as the email, never a box that scrolls inside the page: the frame keeps sandbox=""
  // (its height measured on a cleaned copy), the cleaned email of a sandboxed dashboard has no fixed height
  assert.match(source, /fitFrame\(doc, el\(doc, 'iframe', \{ class: `\$\{UI\}-frame`, sandbox: '', srcdoc: html/);
  assert.doesNotMatch(source, /allow-same-origin|allow-scripts/);
  assert.match(source, /\.\$\{UI\}-preview \{[^}]*height: auto;[^}]*overflow-y: hidden;/);
  const { MESSAGES } = await import('../src/i18n.js');
  for (const key of ['output.copy', 'output.copied_short', 'output.copy_keys', 'output.view_preview', 'output.view_code', 'output.code_message', 'output.bot_name', 'output.show_more', 'output.show_less', 'output.approximate']) {
    for (const lang of Object.keys(MESSAGES)) {
      assert.ok(MESSAGES[lang][key], `${lang}: ${key}`);
    }
    assert.match(source, new RegExp(`'${key.replace('.', '\\.')}'`));
  }
  // Each form of the Code view says, in one line, what it is for, in each language
  for (const lang of Object.keys(MESSAGES)) {
    for (const kind of ['teams', 'slack', 'google_chat']) {
      for (const form of ['card', 'message']) {
        assert.ok(MESSAGES[lang][`output.code_${kind}_${form}`], `${lang}: ${kind} ${form}`);
      }
    }
  }
});

// Commentary (<bi-markdown>, docs/reference/outputs.md): the text of a <bi-markdown> in every message, its values formatted, one query
// per distinct value, and what the author or the data writes as Markdown reaches no channel as markup
const COMMENTARY = `<h1>Weekly sales</h1>
<score-card id="card" measure="revenue" compare="previous"></score-card>
<bi-markdown id="comment">
  ## What happened

  Revenue reached **<bi-value measure="revenue" compare="previous"></bi-value>**, orders <bi-value measure="orders" compare="previous" show="change" compare-label="vs last week"></bi-value>.

  3. Web: *steady*, see [the report](https://example.com/report) or [write](mailto:team@example.com)
  4. Stores
     - Paris <bi-value measure="revenue" show="previous" compare="previous"></bi-value>

  > Read [x](javascript:alert) &lt;!channel> &lt;@U123> \\*bold\\* &lt;https://x|y> &lt;script&gt;
</bi-markdown>
<output-email include="#card, #comment"></output-email>
<output-teams include="#comment"></output-teams>
<output-slack include="#comment"></output-slack>
<output-google-chat include="#comment"></output-google-chat>
<output-xlsx include="#comment"></output-xlsx>`;

const commentaryAnswers = (plan, values = {}) => ({
  contract: 2,
  computed_at: NOW,
  answers: Object.fromEntries(plan.queries.map((query) => {
    const measure = query.spec.measures[0];
    const row = { [measure]: values[measure] ?? (measure === 'revenue' ? 851204 : 4210), [`${measure}__previous`]: measure === 'revenue' ? 816900 : 4400 };
    // The column of the period compared with says its role: its name means nothing
    const columns = [{ name: measure, format: measure === 'revenue' ? 'eur' : 'int' }, { name: `${measure}__previous`, role: 'previous', of: measure }];
    return [query.key, { columns, rows: [row], meta: {} }];
  })),
});

test('the note of a comparison (columns[i].note) is in no output: a tooltip of the page, never a text', async () => {
  const plan = await planOutputs(COMMENTARY, { today: '2026-12-01' });
  const answers = commentaryAnswers(plan);
  for (const answer of Object.values(answers.answers)) {
    answer.columns = answer.columns.map((column) => (column.role ? { ...column, note: 'Comparable days, constant scope' } : column));
  }
  const { ok, files, report } = await renderOutputs(COMMENTARY, answers, { now: NOW, png: async () => ({ bytes: new Uint8Array([137, 80, 78, 71]), width: 600, height: 300, alt: 'chart' }) });
  assert.ok(ok, JSON.stringify(report));
  // (the Excel file unzipped, the parts of the mail in base64 decoded)
  const read = (one) => (one.name.endsWith('.xlsx') ? Object.values(unzip(one.bytes)).join('')
    : one.name.endsWith('.png') ? '' : text(one.bytes).replace(/^[A-Za-z0-9+/=\r\n]{40,}$/gm, (part) => Buffer.from(part.replace(/\s/g, ''), 'base64').toString('utf8')));
  assert.ok(files.some((one) => one.name.endsWith('.xlsx')) && files.some((one) => one.name.endsWith('.eml')));
  for (const one of files) {
    const content = read(one);
    if (one.name !== 'report.json') {
      assert.match(content, /851,204|851204|4\.2%/, one.name);  // the figures are there, the note of their comparison is not
    }
    assert.doesNotMatch(content, /Comparable days/, one.name);
  }
});

test('commentary: one query per distinct value, the text in every message, the values formatted', async () => {
  const plan = await planOutputs(COMMENTARY, { today: '2026-12-01' });
  // The card and two values ask the same revenue: one query; orders: one
  assert.equal(plan.queries.length, 2);
  const { ok, files, report } = await renderOutputs(COMMENTARY, commentaryAnswers(plan), { now: NOW, png: async () => ({ bytes: new Uint8Array([137, 80, 78, 71]), width: 600, height: 300, alt: 'chart' }) });
  assert.ok(ok, JSON.stringify(report));
  const out = Object.fromEntries(files.map((one) => [one.name, one.name.endsWith('.xlsx') ? one.bytes : text(one.bytes)]));
  const email = out['email.html'];
  assert.match(email, /<h2[^>]*>What happened<\/h2>/);
  assert.match(email, /Revenue reached <strong>€851,204<\/strong><strong> \(<\/strong><span style="color:#15803d"><strong>\+4\.2%<\/strong><\/span><strong>\)<\/strong>, orders <span style="color:#b42318">-4\.3%<\/span> vs last week\./);
  assert.match(email, /<ol start="3"[^>]*><li>Web: <em>steady<\/em>/);
  assert.match(email, /<a href="https:\/\/example\.com\/report"[^>]*>the report<\/a>/);
  assert.match(email, /<a href="mailto:team@example\.com"[^>]*>write<\/a>/);
  assert.match(email, /<li>Stores<ul[^>]*><li>Paris €816,900<\/li><\/ul><\/li>/);
  assert.match(email, /<blockquote[^>]*>.*Read x &lt;!channel&gt; &lt;@U123&gt; \*bold\* &lt;https:\/\/x\|y&gt; &lt;script&gt;/s);
  assert.doesNotMatch(email, /javascript:|<script/i);
  // The plain text of the mail: a link to an address keeps the address
  const plain = Buffer.from(out['email.eml'].split('Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.match(plain, /^3\. Web: steady, see the report or write \(team@example\.com\)\n4\. Stores\n {3}◦ Paris €816,900\n> Read x <!channel> <@U123> \*bold\* <https:\/\/x\|y> <script>$/m);

  const teams = JSON.stringify(JSON.parse(out['teams.json']).body);
  assert.match(teams, /"text":"Revenue reached \*\*€851,204 \(\+4\.2%\)\*\*, orders -4\.3% vs last week\."/);
  assert.match(teams, /"text":"3\. _Web: steady_|"text":"3\. Web: _steady_, see \[the report\]\(https:\/\/example\.com\/report\) or write \(team@example\.com\)"/);
  assert.match(teams, /"text":"\u00a0{3}◦ Paris €816,900","wrap":true,"spacing":"None"/);
  assert.match(teams, /"type":"Container","style":"emphasis"/);
  assert.ok(!teams.includes('javascript'));

  const slack = JSON.parse(out['slack.json']);
  const mrkdwn = slack.blocks.filter((block) => block.text?.type === 'mrkdwn').map((block) => block.text.text).join('\n');
  assert.match(mrkdwn, /3\. Web: _steady_, see <https:\/\/example\.com\/report\|the report> or <mailto:team@example\.com\|write>/);
  assert.match(mrkdwn, /\n {4}◦ Paris €816,900/);
  assert.match(mrkdwn, /^> Read x &lt;!channel&gt; &lt;@U123&gt; \*‍bold\*‍ &lt;https:\/\/x\|y&gt; &lt;script&gt;$/m);
  assert.doesNotMatch(mrkdwn, /<!channel>|<@U123>|<https:\/\/x\|y>|javascript/);

  const chat = out['google_chat.json'];
  assert.match(chat, /<font color=\\"#15803d\\"><b>\+4\.2%<\/b><\/font>/);
  assert.match(chat, /write \(team@example\.com\)/);
  assert.doesNotMatch(chat, /<!channel>|<script|javascript/);

  // The file: the values of the text in "Key figures"; the text is left out, with a warning
  const sheets = unzip(out['comment.xlsx'] || files.find((one) => one.name.endsWith('.xlsx')).bytes);
  assert.ok(Object.values(sheets).some((xml) => xml.includes('851204')));
  assert.ok(report.outputs.find((one) => one.kind === 'xlsx').messages.some((one) => one.level === 'warning' && /leaves its text out/.test(one.message)));
});

test('a <bi-value compare> with table asks the period compared, as a key figure does, and shares its queries', async () => {
  const html = `<source-table name="orders" url="orders.csv" date-column="date"></source-table>
<period-filter default="last_week"></period-filter>
<score-card table="orders" measure="sum(revenue)" compare="previous"></score-card>
<bi-markdown>Revenue: <bi-value table="orders" measure="sum(revenue)" compare="previous"></bi-value></bi-markdown>
<output-email></output-email>`;
  const plan = await planOutputs(html, { today: '2026-12-01' });
  assert.equal(plan.queries.length, 2);
  assert.notDeepEqual(plan.queries[0].spec.date_range, plan.queries[1].spec.date_range);
});

test('a chart by a date column is described as a time series: with a null period, and with timestamps', async () => {
  const html = `<line-chart id="daily" measure="revenue" by="day"></line-chart>
<output-slack include="#daily"></output-slack>`;
  const plan = await planOutputs(html, { today: '2026-12-01' });
  const described = async (days) => {
    const answers = { contract: 2, computed_at: NOW, answers: Object.fromEntries(plan.queries.map((query) => [query.key, { contract: 2, columns: [{ name: 'day' }, { name: 'revenue' }], rows: days.map((day, index) => ({ day, revenue: 10 + index })), meta: {} }])) };
    const { files } = await renderOutputs(html, answers, { now: NOW, png: async () => ({ bytes: new Uint8Array([137, 80, 78, 71]), width: 600, height: 300, alt: 'chart' }) });
    return text(files.find((one) => one.name === 'slack.json').bytes);
  };
  // A time series gives its first and last values, not a total
  const withNull = await described(['2026-11-01', null, '2026-11-03']);
  assert.match(withNull, /first /);
  assert.doesNotMatch(withNull, /total /);
  const timestamps = await described(['2026-03-15T13:45:30.000Z', '2026-03-16T13:45:30.000Z']);
  assert.match(timestamps, /first /);
  assert.doesNotMatch(timestamps, /total /);
});

// A document with a key figure and a table that compare, and the outputs that show them
const COMPARED = `<score-card id="rate" measure="placement_rate" compare="year"></score-card>
<data-table id="stores" measure="placement_rate" by="store" compare="year"></data-table>
<output-email include="#rate, #stores"></output-email>
<output-teams include="#rate, #stores"></output-teams>
<output-xlsx id="data" include="#rate, #stores" file-name="rates"></output-xlsx>`;

// The answers of a plan: the columns a query asks, with `describe` for the measure and the roles of a comparison
const comparedAnswers = async (html, measure, describe, values) => {
  const plan = await planOutputs(html, { today: '2026-12-01' });
  return {
    contract: 2,
    computed_at: NOW,
    answers: Object.fromEntries(plan.queries.map((query) => {
      const byStore = (query.spec.dimensions || []).includes('store');
      const columns = [...(byStore ? [{ name: 'store' }] : []), { name: measure, ...describe }, ...Object.keys(values).filter((key) => key !== measure).map((key) => ({ name: key, role: key.endsWith('lfl') ? 'variation' : 'previous', of: measure }))];
      return [query.key, { columns, rows: [{ ...(byStore ? { store: 'Paris' } : {}), ...values }], meta: {} }];
    })),
  };
};

test('a rate read in points: the email, Teams and the Excel file show +2.0 pts, as the page does', async () => {
  const answers = await comparedAnswers(COMPARED, 'placement_rate', { label: 'Placement rate', format: 'pct', variation: 'absolute' }, { placement_rate: 0.32, placement_rate_ly: 0.30 });
  const { ok, files, report } = await renderOutputs(COMPARED, answers, { now: NOW });
  assert.ok(ok, JSON.stringify(report.messages));
  const out = Object.fromEntries(files.map((one) => [one.name, one]));
  const email = text(out['email.html'].bytes);
  assert.match(email, /▲ \+2\.0 pts/);
  assert.match(email, />\+2\.0 pts</);
  assert.doesNotMatch(email, /6\.7%/);
  const teams = JSON.stringify(JSON.parse(text(out['teams.json'].bytes)).body);
  assert.match(teams, /▲ \+2\.0 pts/);
  assert.match(teams, /"text":"\+2\.0 pts"/);
  // The file: the change in points, its value x 100, in the key figures and in the column of the table
  const sheets = unzip(out['rates.xlsx'].bytes);
  assert.match(sheets['xl/styles.xml'], /formatCode="\+0\.0 &quot;pts&quot;;-0\.0 &quot;pts&quot;;0\.0 &quot;pts&quot;"/);
  const cells = Object.entries(sheets).filter(([name]) => name.startsWith('xl/worksheets/')).map(([, xml]) => xml).join('');
  assert.match(cells, /<v>2\.0000\d*<\/v>/);
  assert.doesNotMatch(cells, /<v>0\.02\d*<\/v>/);
});

test('a column of variation is authoritative: Teams shows its +1.5 %, never the +6.7 % of the previous value', async () => {
  const answers = await comparedAnswers(COMPARED.replaceAll('placement_rate', 'revenue'), 'revenue', { label: 'Revenue', format: 'eur' }, { revenue: 1067, revenue_ly: 1000, revenue_lfl: 0.015 });
  const { ok, files } = await renderOutputs(COMPARED.replaceAll('placement_rate', 'revenue'), answers, { now: NOW });
  assert.ok(ok);
  for (const name of ['teams.json', 'email.html']) {
    const body = text(files.find((one) => one.name === name).bytes);
    assert.match(body, /\+1\.5%/, name);
    assert.doesNotMatch(body, /6\.7%/, name);
  }
  const teams = JSON.stringify(JSON.parse(text(files.find((one) => one.name === 'teams.json').bytes)).body);
  assert.match(teams, /▲ \+1\.5%/);
  assert.match(teams, /"text":"\+1\.5%"/);
});

test('an answer without columns, or with the meta of contract 1, is an error of its query, with what to write', async () => {
  const plan = await planOutputs(COMPARED, { today: '2026-12-01' });
  const answers = { contract: 2, computed_at: NOW, answers: Object.fromEntries(plan.queries.map((query) => [query.key, { rows: [{ placement_rate: 0.3 }], meta: { formats: { placement_rate: 'pct' } } }])) };
  const { ok, report } = await renderOutputs(COMPARED, answers, { now: NOW });
  assert.equal(ok, false);
  assert.ok(report.messages.some((one) => /meta\.formats is contract 1: write it as "format" on the column placement_rate \(contract 2\)/.test(one.message)), JSON.stringify(report.messages));
});

test('a time series names its periods by their grain: the alt text, the head of its categories, its sheet; a label of the server wins', async () => {
  const html = `<line-chart id="co2" measure="co2" time="month"></line-chart>
<output-slack include="#co2"></output-slack>
<output-xlsx include="#co2"></output-xlsx>`;
  const plan = await planOutputs(html, { today: '2026-12-01' });
  const answersOf = (date) => Object.fromEntries(plan.queries.map((query) => [query.key, { contract: 2, columns: [date, { name: 'co2', label: 'CO2' }], rows: [{ date: '2026-10-01', co2: 3 }, { date: '2026-11-01', co2: 5 }], meta: {} }]));
  const chartOf = (date, lang) => {
    const root = parseTree(html);
    const content = buildContent(root, readOutputs(root)[0], { answers: answersOf(date), state: plan.state, lang, ref: (node) => `#${node.attrs.id}` });
    return [...flatBlocks(content.blocks)].find((block) => block.type === 'chart');
  };
  const en = chartOf({ name: 'date' }, 'en');
  assert.match(en.alt, /^Line chart, CO2 by month\. 2 points\./);
  assert.equal(en.categoryLabel, 'Month');
  const fr = chartOf({ name: 'date' }, 'fr');
  assert.match(fr.alt, /^Graphique en courbes, CO2 par mois\. 2 points\./);
  assert.equal(fr.categoryLabel, 'Mois');
  const labelled = chartOf({ name: 'date', label: 'Mois de vente' }, 'fr');
  assert.match(labelled.alt, /^Graphique en courbes, CO2 par Mois de vente\./);
  assert.equal(labelled.categoryLabel, 'Mois de vente');
  // The sheet of the chart in Excel: its column of periods headed by the grain
  const { files } = await renderOutputs(html, { contract: 2, computed_at: NOW, answers: answersOf({ name: 'date' }) }, { now: NOW, lang: 'fr' });
  const sheets = Object.entries(unzip(files.find((one) => one.name.endsWith('.xlsx')).bytes)).filter(([name]) => name.startsWith('xl/worksheets/')).map(([, xml]) => xml).join('');
  assert.match(sheets, />Mois</);
  assert.doesNotMatch(sheets, />date</);
});

test('note: who sent it, first in the email and the cards, escaped, in the language of the render', async () => {
  const outputs = ['email', 'teams', 'slack', 'google_chat'];
  const said = async (note, lang) => {
    const { files } = await renderOutputs(WEEKLY, ANSWERS, { now: NOW, outputs, note, lang, png: async () => ({ bytes: new Uint8Array([137, 80, 78, 71]), width: 600, height: 300, alt: 'chart' }) });
    return Object.fromEntries(files.filter((file) => /\.(html|json)$/.test(file.name) && file.name !== 'report.json').map((file) => [file.name, new TextDecoder().decode(file.bytes)]));
  };
  const all = Object.values(await said({ by: 'ana@x.com', scheduled: true, rights_of: '<b>Bob</b>' }, 'fr'));
  assert.ok(all.length >= 4, Object.keys(all).join());
  for (const text of all) {
    assert.match(text, /Planifié par ana@x\.com, chiffres calculés avec les droits de/);
  }
  assert.ok(all.filter((text) => text.startsWith('<!DOCTYPE')).every((text) => text.includes('&lt;b&gt;Bob') && !text.includes('<b>Bob')));
  assert.ok(Object.values(await said({ by: 'ana@x.com' }, 'en')).every((text) => text.includes('Sent by ana@x.com') && !text.includes('rights of')));
  assert.ok(Object.values(await said('Weekly mail of the team')).every((text) => text.includes('Weekly mail of the team')));
});
