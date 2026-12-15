// Evaluations (src/evals.js, bin/eval.mjs): the scoring of the queries a dashboard sends, and the public set of cases
// with its recorded answers. Rendering needs a browser: CI runs it in the evals job of tests.yml.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  evalPrompt, extractDashboard, describeSentQuery, fieldMatches, matchQuery, scoreQueries, clipPeriod,
  checkCase, caseResult, summary, markdownTable, regressions, approximateTokens, scoreOutputs, scoreMarkdown,
} from '../src/evals.js';
import { loadSuite } from '../bin/eval.mjs';
import { validateDashboard } from '../src/validate.js';
import { measuresDictionary, measuresCapabilities } from '../src/measures.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'evals/public');
const ANSWERS = path.join(ROOT, 'evals/answers/reference-run');
const BASELINE = path.join(ROOT, 'evals/results/reference-run.json');

const sent = (fields) => describeSentQuery({ mode: 'semantic', measures: ['revenue'], dimensions: null, ...fields });

test('the prompt of a set: the reference, the dictionary and today filled in', () => {
  const text = evalPrompt('Today is {{today}}.\n{{reference}}\n# Data\n{{dictionary}}\n', { reference: '# Tags\n', dictionary: '- revenue\n', today: '2026-12-01' });
  assert.equal(text, 'Today is 2026-12-01.\n# Tags\n# Data\n- revenue\n');
});

test('the dashboard of an answer: the html block, another block with tags, or the whole text', () => {
  assert.equal(extractDashboard('Here it is.\n```html\n<score-card measure="revenue"></score-card>\n```\nDone.'), '<score-card measure="revenue"></score-card>');
  assert.equal(extractDashboard('```json\n{}\n```\n```\n<bar-chart></bar-chart>\n```'), '<bar-chart></bar-chart>');
  assert.equal(extractDashboard('  <h1>Plain</h1>\n'), '<h1>Plain</h1>');
  assert.equal(extractDashboard(null), '');
});

test('a query of the page in the words of the cases', () => {
  assert.deepEqual(describeSentQuery({
    mode: 'semantic', measures: ['revenue'], dimensions: ['country'], date_granularity: 'month', period_comparison_method: 'yoy',
    date_range: ['2026-01-01', '2026-11-30'], filters: { channel: 'Web' }, sort_by: 'revenue', sort_ascending: false, limit: 5, params: { returning_only: true },
  }), {
    mode: 'semantic', measures: ['revenue'], dimensions: ['country'], time: 'month', comparison: 'yoy', period: '2026-01-01..2026-11-30',
    filters: { channel: 'Web' }, sort: 'revenue desc', limit: 5, params: { returning_only: true }, bins: null,
  });
});

test('fields: measures are a subset, dimensions an exact set, the rest equal or one of a list', () => {
  const query = sent({ measures: ['revenue', 'orders'], dimensions: ['channel', 'country'], date_granularity: 'week' });
  assert.ok(fieldMatches('measures', ['orders'], query));
  assert.ok(!fieldMatches('measures', ['orders', 'units'], query));
  assert.ok(fieldMatches('dimensions', ['country', 'channel'], query));
  assert.ok(!fieldMatches('dimensions', ['country'], query));
  assert.ok(fieldMatches('dimensions', [], sent({})));
  assert.ok(fieldMatches('time', ['month', 'week'], query));
  assert.ok(!fieldMatches('time', 'month', query));
  assert.ok(fieldMatches('time', null, sent({})));
  assert.ok(!fieldMatches('time', null, query));
});

test('fields: comparisons by the names of the tags or of the queries, sort desc by default', () => {
  assert.ok(fieldMatches('comparison', 'year', sent({ period_comparison_method: 'yoy' })));
  assert.ok(fieldMatches('comparison', ['previous', 'mom'], sent({ period_comparison_method: 'mom' })));
  assert.ok(!fieldMatches('comparison', 'year', sent({})));
  assert.ok(fieldMatches('sort', 'revenue', sent({ sort_by: 'revenue' })));
  assert.ok(fieldMatches('sort', 'revenue desc', sent({ sort_by: 'revenue' })));
  assert.ok(!fieldMatches('sort', 'revenue asc', sent({ sort_by: 'revenue' })));
  assert.ok(fieldMatches('limit', [5, 10], sent({ limit: 10 })));
});

test('fields: filters on the dimensions given, a value or a list as a set; params', () => {
  const query = sent({ filters: { country: 'France', category: ['Sunglasses', 'Glasses'], order_amount: { between: [10, 50] } } });
  assert.ok(fieldMatches('filters', { country: 'France' }, query));
  assert.ok(fieldMatches('filters', { country: ['France'] }, query));
  assert.ok(fieldMatches('filters', { category: ['Glasses', 'Sunglasses'] }, query));
  assert.ok(!fieldMatches('filters', { category: 'Glasses' }, query));
  assert.ok(fieldMatches('filters', { order_amount: { between: [10, 50] } }, query));
  assert.ok(!fieldMatches('filters', { channel: 'Web' }, query));
  assert.ok(fieldMatches('filters', { channel: null }, query));
  assert.ok(fieldMatches('params', { returning_only: true }, sent({ params: { returning_only: true } })));
  assert.ok(!fieldMatches('params', { returning_only: true }, sent({})));
});

test('periods are compared on the days that have data', () => {
  const dataRange = ['2025-06-01', '2026-11-30'];
  assert.equal(clipPeriod('2026-01-01..2026-12-31', dataRange), '2026-01-01..2026-11-30');
  assert.equal(clipPeriod(null, dataRange), '2025-06-01..2026-11-30');
  assert.equal(clipPeriod('2026-01-01..2026-12-31'), '2026-01-01..2026-12-31');
  assert.ok(fieldMatches('period', '2026-01-01..2026-12-31', sent({ date_range: ['2026-01-01', '2026-12-01'] }), { dataRange }));
  assert.ok(fieldMatches('period', null, sent({ date_range: ['2025-01-01', '2026-12-31'] }), { dataRange }));
  assert.ok(!fieldMatches('period', '2026-01-01..2026-12-31', sent({}), { dataRange }));
  assert.ok(!fieldMatches('period', '2026-01-01..2026-12-31', sent({ date_range: ['2026-01-01', '2026-12-01'] })));
});

test('a case scores the best query for each expected one, partial matches counted', () => {
  const expect = { queries: [
    { measures: ['revenue'], dimensions: ['country'], sort: 'revenue desc', limit: 5 },
    { measures: ['revenue'], comparison: 'year' },
  ] };
  const queries = [
    { mode: 'semantic', measures: ['revenue'], dimensions: ['country'] },
    { mode: 'semantic', measures: ['revenue'], dimensions: ['country'], sort_by: 'revenue', limit: 10 },
  ];
  const { score, expected } = scoreQueries(expect, queries);
  assert.deepEqual(expected.map((item) => item.score), [0.75, 0.5]);
  assert.deepEqual(expected[0].missed, ['limit']);
  assert.deepEqual(expected[1].missed, ['comparison']);
  assert.equal(score, 0.625);
  assert.equal(matchQuery({ measures: ['revenue'] }, describeSentQuery(queries[0])).score, 1);
  // Other measures in the right shape: nothing
  assert.deepEqual(matchQuery({ measures: ['orders'], dimensions: ['country'] }, describeSentQuery(queries[0])), { score: 0, missed: ['measures'] });
});

test('anyOf: the best alternative counts; no query at all scores 0', () => {
  const expect = { queries: [{ anyOf: [{ measures: ['revenue'], params: { returning_only: true } }, { measures: ['revenue'], filters: { customer_type: 'Returning' } }] }] };
  assert.equal(scoreQueries(expect, [{ measures: ['revenue'], filters: { customer_type: 'Returning' } }]).score, 1);
  assert.equal(scoreQueries(expect, [{ measures: ['revenue'] }]).score, 0.5);
  const none = scoreQueries(expect, []);
  assert.equal(none.score, 0);
  assert.deepEqual(none.expected[0].missed, ['measures', 'params']);
});

// The format written by docs/examples/streamlit/events_to_cases.py (python/tests/test_events_to_cases.py)
test('a case made from logged events: filtered dimensions, whatever their values', () => {
  const testCase = {
    id: 'case-001', question: 'Revenue by country for store <code> vs last year', dictionary: { measures: ['revenue'] },
    expect: { queries: [{ measures: ['revenue', 'orders'], dimensions: ['country'], time: null, period: '2026-06-01..2026-11-29', filtered: ['store'] }] },
  };
  assert.deepEqual(checkCase(testCase), []);
  const query = { measures: ['revenue', 'orders'], dimensions: ['country'], date_range: ['2026-06-01', '2026-11-29'], filters: { store: 'M042' } };
  assert.equal(scoreQueries(testCase.expect, [query]).score, 1);
  assert.equal(scoreQueries(testCase.expect, [{ ...query, filters: null }]).score, 0.8);
});

test('a case written by hand is checked', () => {
  assert.deepEqual(checkCase({ id: 'en-01', question: 'Revenue?', expect: { queries: [{ measures: ['revenue'] }] } }), []);
  const problems = checkCase({ id: 'a b', question: '', expect: { queries: [{ measure: 'revenue' }] } });
  assert.equal(problems.length, 4);
  assert.match(problems.join('\n'), /unknown field measure/);
  assert.match(checkCase({ id: 'x', question: 'q', expect: {} })[0], /expect.queries/);
  const outputs = checkCase({ id: 'x', question: 'q', expect: { queries: [{ measures: ['revenue'] }], outputs: [{ kind: 'fax', attachment: 'xlsx' }] } });
  assert.equal(outputs.length, 2);
  assert.match(outputs.join('\n'), /unknown field attachment/);
  assert.match(outputs.join('\n'), /kind is one of email, teams/);
});

// expect.outputs: read from the HTML, never rendered. Each expected output scores the share of its checks that pass
test('the expected outputs of a case: declared, accepted, attach, without', () => {
  const page = (outputs) => `<h1>Sales</h1>
<score-card measure="revenue"></score-card>
<bar-chart id="countries" measure="revenue" by="country"></bar-chart>
<section id="detail" for="dashboard, xlsx"><data-table measure="revenue" by="country, category"></data-table></section>
<scatter-chart id="scatter" x="revenue" y="orders" by="country"></scatter-chart>
${outputs}`;
  const expect = { outputs: [{ kind: 'email', attach: ['xlsx'], without: ['data-table'] }, { kind: 'teams' }] };
  const good = scoreOutputs(expect, page('<output-xlsx id="data"></output-xlsx><output-email attach="#data" include="#countries"></output-email><output-teams include="#countries"></output-teams>'));
  assert.equal(good.score, 1);
  assert.deepEqual(good.expected.map((item) => item.label), ['output email attach xlsx without data-table', 'output teams']);
  // No Teams card, no attachment, a table the email takes (with no for on its section)
  const half = scoreOutputs(expect, page('<output-email include="#countries, #detail"></output-email>').replace(' for="dashboard, xlsx"', ''));
  assert.deepEqual(half.expected.map((item) => item.missed), [['attach xlsx', 'without data-table'], ['declared', 'accepted']]);
  // A selector that the for of its element contradicts: an error of the validator, the output is not accepted
  const conflict = scoreOutputs({ outputs: [{ kind: 'email' }] }, page('<output-email include="#detail"></output-email>'));
  assert.deepEqual(conflict.expected[0].missed, ['accepted']);
  // A component the channel refuses: the output is declared, not accepted
  const refused = scoreOutputs({ outputs: [{ kind: 'slack' }] }, page('<output-slack include="#scatter"></output-slack>'));
  assert.deepEqual(refused.expected[0].missed, ['accepted']);
  assert.equal(refused.score, 0.5);
  assert.deepEqual(scoreOutputs({}, '<h1>x</h1>'), { score: 1, expected: [] });
  // In the result of a case: one mean over the expected queries and outputs
  const testCase = { id: 'en-99', question: 'q', expect: { queries: [{ measures: ['revenue'] }], outputs: [{ kind: 'google_chat' }] } };
  const row = caseResult({ testCase, html: '<score-card measure="revenue"></score-card>', prompt: '', answer: '', validation: { errors: [], warnings: [] }, queries: [{ measures: ['revenue'] }] });
  assert.equal(row.correctness, 0.5);
  assert.deepEqual(row.expected[1], { label: 'output google_chat', score: 0, missed: ['declared', 'accepted'] });
});

test('the expected commentary of a case: a valid <bi-markdown>, its values, no figure typed by hand', () => {
  const expect = { markdown: { values: [{ measure: 'revenue', compare: 'year' }, { measure: 'orders' }], typedFigures: 0 } };
  const good = scoreMarkdown(expect, '<score-card measure="revenue"></score-card>\n<bi-markdown>\n## Sales\n\nRevenue: <bi-value measure="revenue" compare="year"></bi-value>, from <bi-value measure="orders"></bi-value> orders in 2026.\n</bi-markdown>');
  assert.equal(good.score, 1);
  assert.deepEqual(good.expected.map((item) => item.label), ['commentary with revenue, orders']);
  // Typed figures, a value without its comparison, a value written outside the text
  const bad = scoreMarkdown(expect, '<bi-markdown>Revenue: €851,204, <bi-value measure="revenue"></bi-value>.</bi-markdown><p><bi-value measure="orders"></bi-value></p>');
  assert.deepEqual(bad.expected[0].missed, ['bi-value revenue compare year', 'bi-value orders', 'at most 0 typed figures']);
  assert.equal(bad.score, 0.25);
  // No block, or a block the validator refuses (an element inside)
  assert.equal(scoreMarkdown(expect, '<p>Revenue</p>').score, 0.25);
  assert.deepEqual(scoreMarkdown({ markdown: {} }, '<bi-markdown><b>x</b></bi-markdown>').expected[0].missed, ['bi-markdown']);
  assert.deepEqual(scoreMarkdown({}, '<h1>x</h1>'), { score: 1, expected: [] });
  assert.deepEqual(checkCase({ id: 'x', question: 'q', expect: { queries: [{ measures: ['revenue'] }], markdown: { value: [] } } }), ['case x, expect.markdown: unknown field value. The fields are: values, typedFigures']);
});

test('the results of a run: a line per case, a summary, a Markdown table, and the regressions', () => {
  const testCase = { id: 'en-01', lang: 'en', level: 'simple', question: 'Revenue?', expect: { queries: [{ measures: ['revenue'], dimensions: [] }] } };
  const good = caseResult({ testCase, html: '<score-card measure="revenue"></score-card>', prompt: 'x'.repeat(400), answer: 'y'.repeat(41), validation: { errors: [], warnings: [] }, queries: [{ measures: ['revenue'] }] });
  assert.equal(good.correctness, 1);
  assert.equal(good.prompt_tokens, 100);
  assert.equal(good.answer_tokens, 11);
  assert.deepEqual(good.sent, [{ measures: ['revenue'] }]);
  const bad = caseResult({ testCase: { ...testCase, id: 'fr-01', lang: 'fr' }, html: '<score-card measure="sales"></score-card>', prompt: '', answer: '', validation: { errors: [{ code: 'unknown-measure', message: 'm', line: 1 }], warnings: [] }, queries: [] });
  assert.equal(bad.valid, false);
  assert.equal(bad.correctness, 0);
  const total = summary([good, bad], { model: 'm', set: 'public' });
  assert.equal(total.valid, 1);
  assert.equal(total.correctness, 0.5);
  assert.equal(total.by_lang.fr.cases, 1);
  const table = markdownTable(total, [good, bad]);
  assert.match(table, /^### m on public/);
  assert.match(table, /\| All \| 2 \| 1 \(50 %\) \| 1 \(50 %\) \| 0\.50 \|/);
  assert.match(table, /\| fr-01 \| no \(unknown-measure\) \| 0\.00 \| revenue \[measures, dimensions\] \|/);
  // Not rendered: no correctness, a dash in the table
  const unrendered = caseResult({ testCase, html: '<h1>x</h1>', prompt: '', answer: '', validation: { errors: [], warnings: [] }, rendered: false });
  assert.equal(unrendered.correctness, null);
  assert.equal(summary([unrendered]).correctness, null);
  assert.match(markdownTable(summary([unrendered]), [unrendered]), /\| All \| 1 \| 1 \(100 %\) \| - \| - \| - \|/);
  assert.deepEqual(regressions({ results: [{ ...good, valid: true }, { ...bad, id: 'fr-01', correctness: 0.5 }] }, [{ ...good, valid: false }, bad]), {
    invalid: [{ id: 'en-01', errors: good.errors }],
    lower: [{ id: 'fr-01', before: 0.5, after: 0 }],
  });
  assert.equal(approximateTokens(''), 0);
});

test('the public set: 60 cases, 44 in English and 16 in French, each with a recorded answer', () => {
  const set = loadSuite(PUBLIC);
  assert.equal(set.cases.length, 60);
  assert.equal(set.cases.filter((item) => item.lang === 'en').length, 44);
  assert.equal(set.cases.filter((item) => item.lang === 'fr').length, 16);
  assert.equal(set.cases.filter((item) => item.expect.markdown).length, 4);
  assert.match(set.system, /<bi-markdown> after the components it comments on, with a <bi-value> for every figure/);
  for (const testCase of set.cases) {
    assert.ok(existsSync(path.join(ANSWERS, `${testCase.id}.html`)), `no recorded answer for ${testCase.id}`);
  }
  assert.match(set.system, /Today is 2026-12-01/);
  assert.match(set.system, /<score-card>/);  // the reference
  assert.match(set.system, /- revenue: Revenue, eur/);  // the dictionary
  assert.doesNotMatch(set.system, /\{\{/);
});

// The same check as the evals job of CI, without a browser: an answer the grammar accepted must stay accepted
test('every recorded answer valid in the last results is still valid', () => {
  const set = loadSuite(PUBLIC);
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const options = { setup: set.suite.setup, dictionary: measuresDictionary(set.measures), capabilities: measuresCapabilities(set.measures) };
  for (const row of baseline.results.filter((item) => item.valid)) {
    const html = readFileSync(path.join(ANSWERS, `${row.id}.html`), 'utf8');
    const { errors } = validateDashboard(html, options);
    assert.deepEqual(errors, [], `${row.id} was valid in evals/results/reference-run.json`);
  }
});

test('bi-components eval: usage errors exit with 2, --no-render needs no browser', () => {
  const run = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'bin/bi-components.mjs'), 'eval', ...args], { encoding: 'utf8', cwd: ROOT });
  const missing = run('evals/public');
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /Where do the answers come from/);
  const both = run('evals/public', '--answers', 'a', '--command', 'b');
  assert.equal(both.status, 2);
  const nowhere = run('docs', '--answers', 'a');
  assert.equal(nowhere.status, 2);
  assert.match(nowhere.stderr, /has no suite.json/);
  const replay = run('evals/public', '--answers', 'evals/answers/reference-run', '--no-render', '--only', 'fr-0', '--json');
  assert.equal(replay.status, 0, replay.stderr);
  const output = JSON.parse(replay.stdout);
  assert.equal(output.summary.cases, 9);
  assert.equal(output.summary.valid, 9);
  assert.equal(output.summary.correctness, null);
  const command = run('evals/public', '--command', 'cat "evals/answers/reference-run/$BIC_EVAL_CASE.html"', '--no-render', '--only', 'en-01', '--json');
  assert.equal(command.status, 0, command.stderr);
  assert.equal(JSON.parse(command.stdout).results[0].valid, true);
  const prompt = run('evals/public', '--print-prompt');
  assert.equal(prompt.status, 0);
  assert.equal(prompt.stdout.trim(), loadSuite(PUBLIC).system.trim());
});
