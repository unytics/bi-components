// A test send of a card to a webhook (src/outputs/webhooks.js, the option `webhooks` of embedDashboard): the addresses
// each channel takes, the message of each, the request the Host makes, what the frame is told. No real webhook: the
// Host's fetch is a function of the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { webhookUrl, webhookMessage, webhookRequest, webhookAnswer, WEBHOOK_KINDS } from '../src/outputs/webhooks.js';
import { HostBridge, embedDashboard } from '../src/connectors/host-bridge.js';
import { renderTeams } from '../src/outputs/teams.js';

// Made-up addresses of the shape each channel gives (no real secret)
const SLACK = 'https://hooks.slack.com/services/TFAKE/BFAKE/notarealtoken';
const POWER = 'https://default0123456789abcdef0123456789ab.cd.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/0123456789abcdef0123456789abcdef/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=AbCdEf123';
const LOGIC = 'https://prod-12.westeurope.logic.azure.com:443/workflows/0123456789abcdef/triggers/manual/paths/invoke?api-version=2016-06-01&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=AbCdEf123';
const CHAT = 'https://chat.googleapis.com/v1/spaces/AAAAexample/messages?key=AIzaExample&token=tok3n';

const CARD = { type: 'AdaptiveCard', version: '1.5', body: [{ type: 'TextBlock', text: 'Sales' }] };
const MESSAGES = {
  teams: { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: CARD }] },
  slack: { text: 'Sales', blocks: [{ type: 'header', text: { type: 'plain_text', text: 'Sales' } }] },
  chat: { text: 'Sales', cardsV2: [{ cardId: 'bi-components', card: { header: { title: 'Sales' }, sections: [] } }] },
};
const ADDRESSES = { teams: POWER, slack: SLACK, chat: CHAT };

test('webhookUrl: the address of a webhook of each channel, and nothing else', () => {
  assert.equal(webhookUrl('slack', SLACK).href, SLACK);
  assert.equal(webhookUrl('slack', `  ${SLACK}  `).href, SLACK);
  assert.ok(webhookUrl('teams', POWER));
  assert.ok(webhookUrl('teams', LOGIC));
  assert.ok(webhookUrl('chat', CHAT));
  assert.ok(webhookUrl('chat', `${CHAT}&messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD&threadKey=weekly`));
  const refused = {
    slack: [
      SLACK.replace('https:', 'http:'), SLACK.replace('hooks.slack.com', 'hooks.slack.com.evil.com'), SLACK.replace('https://', 'https://hooks.slack.com@evil.com/'),
      SLACK.replace('hooks.slack.com', 'hooks.slack.com:8443'), `${SLACK}?x=1`, `${SLACK}#x`, SLACK.replace('/services/', '/triggers/'),
      'https://hooks.slack.com/services/T0/B0/x/../../../api', 'https://slack.com/api/chat.postMessage', `${SLACK.slice(0, 30)}\n${SLACK.slice(30)}`, `${SLACK} x`, '', 'javascript:alert(1)',
      CHAT, POWER,
    ],
    teams: [
      POWER.replace('sig=AbCdEf123', 'x=1'), POWER.replace('environment.api.powerplatform.com', 'environment.api.powerplatform.com.evil.com'),
      POWER.replace('https://', 'https://user:pw@'), 'https://evil.com/powerautomate/automations/direct/workflows/0/triggers/manual/paths/invoke?sig=1',
      'https://outlook.office.com/webhook/abc/IncomingWebhook/def/ghi', LOGIC.replace('/workflows/', '/admin/'), SLACK,
    ],
    chat: [CHAT.replace('&token=tok3n', ''), `${CHAT}&callback=x`, CHAT.replace('chat.googleapis.com', 'chat.googleapis.com.evil.com'), CHAT.replace('/messages', '/members'), SLACK],
  };
  for (const [kind, list] of Object.entries(refused)) {
    for (const url of list) {
      assert.equal(webhookUrl(kind, url), null, `${kind}: ${url}`);
    }
  }
  for (const value of [undefined, null, 42, {}, 'x'.repeat(3000)]) {
    assert.equal(webhookUrl('slack', value), null);
  }
  assert.equal(webhookUrl('email', SLACK), null);
  assert.deepEqual(WEBHOOK_KINDS, ['teams', 'slack', 'chat']);
});

test('webhookMessage: the message of each channel, as its webhook takes it; anything else is refused', () => {
  for (const kind of WEBHOOK_KINDS) {
    assert.deepEqual(webhookMessage(kind, JSON.stringify(MESSAGES[kind])), MESSAGES[kind]);
  }
  // The message the Teams output renders is the envelope of a workflow: an attachment of the Adaptive Card
  const { payload } = renderTeams({ title: 'Sales', blocks: [], selection: [] });
  assert.deepEqual(webhookMessage('teams', JSON.stringify(payload)).attachments[0].contentType, 'application/vnd.microsoft.card.adaptive');
  assert.throws(() => webhookMessage('teams', JSON.stringify(CARD)), /Not a message of teams/);  // a card alone
  assert.throws(() => webhookMessage('teams', JSON.stringify({ type: 'message', attachments: [{ contentType: 'text/html', content: CARD }] })), /Not a message of teams/);
  assert.throws(() => webhookMessage('slack', JSON.stringify({ text: 'x', channel: '#general' })), /Not a message of slack/);
  assert.throws(() => webhookMessage('chat', JSON.stringify({ cardsV2: 'x' })), /Not a message of chat/);
  assert.throws(() => webhookMessage('slack', '[1]'), /not a JSON object/);
  assert.throws(() => webhookMessage('slack', 'payload=x'), /not JSON/);
  assert.throws(() => webhookMessage('slack', JSON.stringify({ blocks: [], text: 'x'.repeat(110 * 1024) })), /100 KB/);
  assert.throws(() => webhookMessage('slack', { blocks: [] }), /100 KB/);
});

test('webhookRequest: Slack as a form (no preflight), Teams and Chat as JSON; no cookie, no referrer, no redirect', () => {
  const slack = webhookRequest('slack', MESSAGES.slack);
  assert.equal(slack.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.deepEqual(JSON.parse(new URLSearchParams(slack.body).get('payload')), MESSAGES.slack);
  assert.equal(webhookRequest('chat', MESSAGES.chat).headers['Content-Type'], 'application/json; charset=UTF-8');
  const teams = webhookRequest('teams', MESSAGES.teams);
  assert.equal(teams.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(teams.body), MESSAGES.teams);
  for (const init of [slack, teams]) {
    assert.deepEqual([init.method, init.mode, init.credentials, init.referrerPolicy, init.redirect], ['POST', 'cors', 'omit', 'no-referrer', 'error']);
  }
});

test('webhookAnswer: what the channel said, on one short line', async () => {
  const response = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body });
  assert.deepEqual(await webhookAnswer('slack', response(200, 'ok')), { ok: true, confirmed: true, status: 200 });
  assert.deepEqual(await webhookAnswer('slack', response(400, 'invalid_blocks')), { ok: false, status: 400, error: 'invalid_blocks' });
  assert.deepEqual(await webhookAnswer('teams', response(202, '')), { ok: true, confirmed: true, status: 202 });
  assert.deepEqual(await webhookAnswer('teams', response(401, '{"error":{"code":"WorkflowNotFound","message":"The workflow could not be found."}}')), { ok: false, status: 401, error: 'The workflow could not be found.' });
  assert.deepEqual(await webhookAnswer('chat', response(400, '{"error":{"code":400,"message":"API key not valid.\\n\\u202eevil"}}')), { ok: false, status: 400, error: 'API key not valid. evil' });
  assert.deepEqual(await webhookAnswer('chat', response(500, '')), { ok: false, status: 500, error: 'HTTP 500' });
});

// A Host page that can fetch: `fetched` is what it sent, `activation.isActive` whether the viewer just clicked
function sending(options = {}, { answer = () => ({ ok: true, status: 200, text: async () => 'ok' }), userActivation = true } = {}) {
  const sent = [];
  const fetched = [];
  const errors = [];
  const events = [];
  const logs = [];
  const activation = { isActive: true };
  const frame = { postMessage: (message) => sent.push(message) };
  const target = {
    addEventListener() {},
    removeEventListener() {},
    navigator: userActivation ? { userActivation: activation } : {},
    fetch: async (url, init) => {
      fetched.push({ url, init });
      return answer(url, init);
    },
  };
  const bridge = new HostBridge({
    iframe: { contentWindow: frame },
    target,
    resolveQuery: async () => ({ rows: [] }),
    onRuntimeError: (error) => errors.push(error.message),
    onEvent: (event) => events.push(event),
    onLog: (entry) => logs.push(JSON.stringify(entry)),
    webhooks: true,
    ...options,
  });
  const receive = (data, source = frame) => bridge.handleMessage({ source, data, origin: 'null' });
  const ask = (kind, extra = {}) => receive({ type: 'WEBHOOK_REQ', reqId: `w${sent.length}`, kind, url: ADDRESSES[kind], text: JSON.stringify(MESSAGES[kind]), ...extra });
  const answers = () => sent.filter((message) => message.type === 'WEBHOOK_RES');
  return { bridge, sent, fetched, errors, events, logs, activation, receive, ask, answers };
}

test('webhooks: off by default; true says the three channels in STATE_SYNC; a list says some', async () => {
  const off = sending({ webhooks: undefined });
  await off.receive({ type: 'BRIDGE_READY' });
  assert.equal(off.sent.at(-1).payload.capabilities, undefined);
  assert.equal(await off.ask('slack'), false);  // the message does not exist
  assert.deepEqual([off.fetched, off.answers()], [[], []]);
  const on = sending();
  await on.receive({ type: 'BRIDGE_READY' });
  assert.deepEqual(on.sent.at(-1).payload.capabilities, { webhooks: ['teams', 'slack', 'chat'] });
  const some = sending({ webhooks: ['slack'] });
  await some.receive({ type: 'BRIDGE_READY' });
  assert.deepEqual(some.sent.at(-1).payload.capabilities, { webhooks: ['slack'] });
  await some.ask('teams');
  assert.deepEqual(some.fetched, []);
  assert.deepEqual(some.answers(), [{ type: 'WEBHOOK_RES', reqId: 'w1', ok: false, error: 'not a channel this Host sends to' }]);
  // A page without the activation of a click cannot tell: nothing is said, nothing sent
  const blind = sending({}, { userActivation: false });
  await blind.receive({ type: 'BRIDGE_READY' });
  assert.equal(blind.sent.at(-1).payload.capabilities, undefined);
  assert.throws(() => sending({ webhooks: 'yes' }), /webhooks must be true, false or a list of channels/);
  assert.throws(() => sending({ webhooks: ['email'] }), /webhooks must be/);
});

test('webhooks: each channel posted to its address, for the click; the address never in a log, an event or an error', async () => {
  for (const kind of WEBHOOK_KINDS) {
    const { fetched, answers, events, logs, errors, ask } = sending({}, { answer: () => ({ ok: true, status: kind === 'teams' ? 202 : 200, text: async () => (kind === 'slack' ? 'ok' : '{}') }) });
    await ask(kind);
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0].url, new URL(ADDRESSES[kind]).href);
    assert.equal(fetched[0].init.credentials, 'omit');
    assert.deepEqual(answers(), [{ type: 'WEBHOOK_RES', reqId: 'w0', ok: true, confirmed: true, status: kind === 'teams' ? 202 : 200 }]);
    assert.deepEqual(events.filter((event) => event.type === 'webhook').map(({ type, channel, sent, confirmed }) => ({ type, channel, sent, confirmed })), [{ type: 'webhook', channel: kind, sent: true, confirmed: true }]);
    const secret = new URL(ADDRESSES[kind]).pathname.split('/').at(kind === 'chat' ? 3 : -1);
    for (const text of [...logs, JSON.stringify(events), ...errors]) {
      assert.ok(!text.includes(secret) && !text.includes('sig=') && !text.includes('token='), text.slice(0, 200));
    }
    assert.ok(logs.some((line) => line.includes('the address of the webhook, hidden')));
  }
});

test('webhooks: without a click nothing is sent; a channel that refuses, or no readable answer, is said', async () => {
  const idle = sending();
  idle.activation.isActive = false;
  await idle.ask('slack');
  assert.deepEqual(idle.fetched, []);
  assert.deepEqual(idle.answers(), [{ type: 'WEBHOOK_RES', reqId: 'w0', ok: false, error: 'no click of the viewer just before' }]);
  assert.deepEqual(idle.errors, ['Rejected WEBHOOK_REQ: no click of the viewer just before']);

  const refused = sending({}, { answer: () => ({ ok: false, status: 400, text: async () => 'invalid_blocks' }) });
  await refused.ask('slack');
  assert.deepEqual(refused.answers(), [{ type: 'WEBHOOK_RES', reqId: 'w0', ok: false, status: 400, error: 'invalid_blocks' }]);

  const opaque = sending({}, { answer: () => { throw new TypeError('Failed to fetch'); } });
  await opaque.ask('teams');
  assert.deepEqual(opaque.answers(), [{ type: 'WEBHOOK_RES', reqId: 'w0', ok: true, confirmed: false }]);
});

test('webhooks: another address, another shape, too often, another window: refused, never fetched', async () => {
  const { fetched, answers, receive, ask, bridge } = sending();
  const hostile = [
    { kind: 'slack', url: 'https://evil.example/services/T0/B0/x' },
    { kind: 'slack', url: CHAT },
    { kind: 'teams', url: 'https://outlook.office.com/webhook/x' },
    { kind: 'slack', text: JSON.stringify({ text: 'only text' }) },
    { kind: 'teams', text: JSON.stringify(CARD) },
    { kind: 'chat', text: 'not json' },
    { kind: 'email' },
  ];
  for (const request of hostile) {
    bridge.webhookTimes = [];  // each one judged on its own, not on the rate
    await ask(request.kind, request);
  }
  assert.deepEqual(fetched, []);
  assert.equal(answers().length, hostile.length);
  assert.ok(answers().every((answer) => answer.ok === false && !/evil|office|googleapis/.test(answer.error)), JSON.stringify(answers()));
  // The rate: one every 2 seconds
  bridge.webhookTimes = [];
  await ask('slack');
  await ask('slack');
  assert.equal(fetched.length, 1);
  assert.match(answers().at(-1).error, /too many test sends/);
  // A request id that is not a short text, or another window: no answer at all
  for (const reqId of [undefined, 42, 'w'.repeat(51)]) {
    assert.equal(await receive({ type: 'WEBHOOK_REQ', reqId, kind: 'slack', url: SLACK, text: JSON.stringify(MESSAGES.slack) }), false);
  }
  assert.equal(await receive({ type: 'WEBHOOK_REQ', reqId: 'x', kind: 'slack', url: SLACK, text: JSON.stringify(MESSAGES.slack) }, { postMessage() {} }), false);
  assert.equal(fetched.length, 1);
});

test('webhooks: embedDashboard takes the option, configure turns it on and off', () => {
  const doc = { createElement: () => ({ setAttribute() {}, getAttribute: () => 'allow-scripts', style: {}, contentWindow: { postMessage() {} } }), defaultView: { addEventListener() {}, removeEventListener() {}, navigator: { userActivation: { isActive: false } }, fetch() {} } };
  const container = { ownerDocument: doc, append() {} };
  const dashboard = embedDashboard(container, { components: 'https://cdn.example/dist/bi-components.js', resolveQuery: async () => ({ rows: [] }), webhooks: ['teams'] });
  assert.throws(() => dashboard.configure({ webhooks: 'slack' }), /webhooks must be/);
  dashboard.configure({ webhooks: false });
  dashboard.configure({ webhooks: true });
  assert.throws(() => embedDashboard(container, { components: 'https://cdn.example/dist/bi-components.js', resolveQuery: async () => ({ rows: [] }), webhooks: 1 }), /webhooks must be/);
});

test('the dialog of Send a test: its texts in English and French, 2 to 4 steps per channel, no address of a real webhook', async () => {
  const { MESSAGES: TEXTS } = await import('../src/i18n.js');
  const keys = ['output.send_test', 'output.send_test_to', 'output.send', 'output.cancel', 'output.sending', 'output.webhook_label', 'output.webhook_secret', 'output.webhook_invalid', 'output.webhook_how', 'output.webhook_sent', 'output.webhook_accepted', 'output.webhook_unconfirmed', 'output.webhook_refused', 'output.webhook_not_sent', 'output.webhook_slack_blocks'];
  for (const lang of ['en', 'fr']) {
    for (const key of keys) {
      assert.equal(typeof TEXTS[lang][key], 'string', `${lang} ${key}`);
    }
    for (const kind of WEBHOOK_KINDS) {
      const steps = TEXTS[lang][`output.webhook_steps_${kind}`].split('\n');
      assert.ok(steps.length >= 2 && steps.length <= 4, `${lang} ${kind}`);
      assert.ok(steps.every((step) => step.trim() && !/T[A-Z0-9]{8,}\/B|sig=|token=/.test(step)));
    }
  }
});
