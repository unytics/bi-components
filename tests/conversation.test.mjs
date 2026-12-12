// The conversation loop (src/conversation.js), with a fake model: no key, no network.
// The cases of tests/fixtures/conversation.json also run in Python (python/tests/test_conversation.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createConversation, systemPrompt, dictionaryText, extractHtml, correctionMessage, DEFAULT_INSTRUCTIONS, MODEL_WARNINGS,
} from '../src/conversation.js';
import { MANIFEST, componentsReference } from '../src/manifest.js';

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/conversation.json', import.meta.url), 'utf8'));
// The file of measures of the guide: revenue (synonyms sales, turnover), orders, country...
const measures = JSON.parse(readFileSync(new URL('./fixtures/measures.json', import.meta.url), 'utf8'))[0].model;

// A model that answers from a list, and remembers what it was sent
function fakeModel(replies) {
  const calls = [];
  const model = async ({ system, messages }) => {
    calls.push({ system, messages });
    if (!replies.length) {
      throw new Error('The fake model has no answer left');
    }
    return replies.shift();
  };
  return { model, calls };
}

const block = (html) => `\`\`\`html\n${html}\n\`\`\``;

for (const fixture of fixtures.extract) {
  test(`extractHtml: ${fixture.name}`, () => {
    assert.deepEqual(extractHtml(fixture.text), { html: fixture.html, reply: fixture.reply });
  });
}

for (const fixture of fixtures.correction) {
  test(`correctionMessage: ${fixture.name}`, () => {
    assert.equal(correctionMessage(fixture.problems), fixture.message);
  });
}

for (const fixture of fixtures.dictionary_text) {
  test(`dictionaryText: ${fixture.name}`, () => {
    assert.equal(dictionaryText(fixture.source), fixture.text);
  });
}

for (const fixture of fixtures.prompt) {
  test(`systemPrompt: ${fixture.name}`, () => {
    assert.equal(systemPrompt(fixture.options), fixture.prompt);
  });
}

for (const fixture of fixtures.ask) {
  test(`ask: ${fixture.name}`, async () => {
    const { model, calls } = fakeModel([...fixture.replies]);
    const conversation = createConversation({ ...fixture.options, model, system: 'SYSTEM', id: 'c' });
    const answer = await conversation.ask(fixture.question, fixture.history);
    const { expected } = fixture;
    assert.equal(answer.id, expected.id);
    assert.equal(answer.ok, expected.ok);
    assert.equal(answer.html, expected.html);
    assert.equal(answer.reply, expected.reply);
    assert.equal(answer.corrections, expected.corrections);
    assert.deepEqual(answer.problems.map((problem) => problem.code), expected.problems);
    assert.deepEqual(calls.map((call) => call.messages.slice(fixture.history.length)), expected.calls);
    assert.ok(calls.every((call) => call.system === 'SYSTEM'));
    assert.deepEqual(calls.map((call) => call.messages.slice(0, fixture.history.length)), calls.map(() => fixture.history));
    assert.deepEqual(answer.history, [...fixture.history, ...expected.history]);
    assert.equal(answer.attempts.length, expected.corrections + 1);
  });
}

test('the default system prompt: the instructions, the reference of the tags, the dictionary of the file', () => {
  const prompt = createConversation({ model: () => '', measures }).system;
  assert.ok(prompt.startsWith(DEFAULT_INSTRUCTIONS));
  // The dashboard runs in a sandboxed frame (setup): the reference of a sandbox
  assert.ok(prompt.includes(componentsReference(MANIFEST, { setup: 'sandbox' })));
  assert.ok(prompt.endsWith(`## Data dictionary\n\n${dictionaryText({ measures })}`));
  assert.equal(createConversation({ model: () => '', system: 'Mine' }).system, 'Mine');
  assert.ok(createConversation({ model: () => '', instructions: 'Use daisyUI.' }).system.startsWith('Use daisyUI.\n\n# BI Components'));
});

test('the history: kept by the conversation, one question and its last answer per turn', async () => {
  const { model, calls } = fakeModel([
    block('<score-card measure="turnover"></score-card>'),
    block('<score-card measure="revenue"></score-card>'),
    `By country.\n${block('<bar-chart measure="revenue" by="country"></bar-chart>')}`,
  ]);
  const conversation = createConversation({ model, measures, id: 'sales' });
  const first = await conversation.ask('Revenue');
  assert.equal(first.id, 'sales-1');
  assert.equal(first.corrections, 1);
  const second = await conversation.ask('By country');
  assert.equal(second.id, 'sales-2');
  assert.equal(second.html, '<bar-chart measure="revenue" by="country"></bar-chart>');
  // The corrections of the first turn are not sent again
  assert.deepEqual(calls[2].messages.map((message) => message.content), ['Revenue', block('<score-card measure="revenue"></score-card>'), 'By country']);
  assert.equal(conversation.history.length, 4);
  // A conversation started from a stored history goes on from it
  const again = createConversation({ model: fakeModel([block('<score-card measure="orders"></score-card>')]).model, measures, id: 'sales', history: conversation.history });
  assert.equal((await again.ask('Orders')).id, 'sales-3');
});

test('the validator: the names of a file of measures and their synonyms, or the capabilities of an engine', async () => {
  const { model, calls } = fakeModel([block('<score-card measure="turnover"></score-card>'), block('<score-card measure="revenue"></score-card>')]);
  const answer = await createConversation({ model, measures }).ask('Turnover');
  assert.ok(answer.ok);
  assert.match(calls[1].messages[2].content, /Did you mean "revenue"\?/);

  const capabilities = { contract: '1', modes: ['semantic'], comparisons: [], dictionary: { measures: [{ name: 'sales' }], dimensions: [{ name: 'store' }] } };
  const refused = await createConversation({ model: fakeModel([block('<line-chart measure="sales" time="month" compare="year"></line-chart>')]).model, capabilities, maxCorrections: 0 }).ask('Sales');
  assert.equal(refused.ok, false);
  assert.ok(refused.problems.length > 0);
  assert.match(createConversation({ model: () => '', capabilities }).system, /- sales\./);
  // The reference of an engine of named measures: no table, no SQL, no source
  const { system } = createConversation({ model: () => '', capabilities });
  assert.ok(system.includes(componentsReference(MANIFEST, { capabilities, setup: 'sandbox' }).trim()));
  assert.doesNotMatch(system, /table="|<source-table|^- where:|<url-state/m);
  // On a page of your own, <url-state> is in it
  assert.match(createConversation({ model: () => '', capabilities, setup: 'page' }).system, /<url-state>/);
});

test('warnings: an unknown tag or attribute is a problem for a model, the others are kept apart', async () => {
  assert.deepEqual(MODEL_WARNINGS, ['unknown-tag', 'unknown-attribute', 'markdown-figure']);
  const validate = () => ({ errors: [], warnings: [{ code: 'unknown-attribute', line: 1, message: 'A' }, { code: 'other', line: 2, message: 'B' }] });
  const strict = await createConversation({ model: async () => block('<p></p>'), validate, maxCorrections: 0 }).ask('?');
  assert.deepEqual(strict.problems.map((problem) => problem.code), ['unknown-attribute']);
  assert.deepEqual(strict.warnings.map((warning) => warning.code), ['other']);
  const loose = await createConversation({ model: async () => block('<p></p>'), validate, strictWarnings: [] }).ask('?');
  assert.ok(loose.ok);
  assert.equal(loose.warnings.length, 2);
});

test('events: the question, each validation and correction, the answer; never a row', async () => {
  const events = [];
  const { model } = fakeModel([block('<score-card measure="profit"></score-card>'), block('<score-card measure="revenue"></score-card>')]);
  await createConversation({ model, measures, id: 'c', onEvent: (event) => events.push(event) }).ask('Profit');
  assert.deepEqual(events.map((event) => event.type), ['question', 'validation', 'correction', 'validation', 'answer']);
  assert.ok(events.every((event) => event.dashboard === 'c-1' && typeof event.time === 'string'));
  assert.deepEqual(events[0], { ...events[0], question: 'Profit', turn: 1 });
  assert.equal(events[1].ok, false);
  assert.equal(events[2].reason, 'validation');
  assert.equal(events[2].attempt, 1);
  const answer = events[4];
  assert.deepEqual({ ok: answer.ok, corrections: answer.corrections, html: answer.html, question: answer.question }, { ok: true, corrections: 1, html: '<score-card measure="revenue"></score-card>', question: 'Profit' });
  assert.ok(Number.isInteger(answer.duration_ms) && Number.isInteger(answer.model_ms));
});

test('a model that fails: the error goes to the application, after a model_error event', async () => {
  const events = [];
  const conversation = createConversation({ model: async () => { throw new Error('rate limited'); }, onEvent: (event) => events.push(event) });
  await assert.rejects(conversation.ask('Revenue'), /rate limited/);
  assert.deepEqual(events.map((event) => event.type), ['question', 'model_error']);
  assert.equal(events[1].message, 'rate limited');
  assert.deepEqual(conversation.history, []);
  await assert.rejects(createConversation({ model: async () => ({ text: 'x' }) }).ask('?'), /model must return the text/);
});

test('wrong options are refused at once', () => {
  assert.throws(() => createConversation({}), /needs model/);
  assert.throws(() => createConversation({ model: () => '', maxCorrections: -1 }), /maxCorrections/);
});

test('a refused query or a runtime error goes back as the next question', async () => {
  const { model, calls } = fakeModel([block('<score-card measure="revenue"></score-card>'), block('<score-card measure="orders"></score-card>')]);
  const conversation = createConversation({ model, measures });
  await conversation.ask('Revenue');
  const fixed = await conversation.ask(correctionMessage(['Access denied: no access to any region']));
  assert.ok(fixed.ok);
  assert.match(calls[1].messages[2].content, /^The dashboard has problems[\s\S]*- Access denied: no access to any region$/);
});

test('bi-components-host.js exports the conversation loop', async () => {
  const host = await import('../src/bi-components-host.js');
  for (const name of ['createConversation', 'systemPrompt', 'dictionaryText', 'extractHtml', 'correctionMessage']) {
    assert.equal(typeof host[name], 'function', name);
  }
  const answer = await host.createConversation({ model: async () => block('<score-card measure="revenue"></score-card>'), dictionary: { metrics: ['revenue'] } }).ask('Revenue');
  assert.ok(answer.ok);
});
