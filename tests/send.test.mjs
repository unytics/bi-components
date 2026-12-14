// Sending an output (the option `send` of embedDashboard, SEND_REQ): the library renders and never sends; the Host's
// own function gets the output the viewer chose, checked and rebuilt, right after their click, and says what happened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HostBridge, embedDashboard, sanitizeSend, sendAnswer } from '../src/connectors/host-bridge.js';
import { EML, PNG, XLSX } from '../src/export.js';

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const SLACK = { text: 'Sales', blocks: [{ type: 'header', text: { type: 'plain_text', text: 'Sales' } }] };
const EMAIL = { subject: 'Sales — November', html: '<p>Sales</p><img src="cid:chart-1">', text: 'Sales', lang: 'en', images: [{ contentId: 'chart-1', filename: 'chart', content: PIXEL }], attachments: [] };
const TABLES = { sheets: [{ name: 'Sales', columns: [{ key: 'region', label: 'Region' }, { key: 'revenue', label: 'Revenue' }], rows: [{ region: 'North', revenue: 10 }] }] };

// A Host page that can tell whether the viewer just clicked; `called` is what its `send` got
function sending(options = {}, { answer = () => ({ ok: true, message: 'Sent to #sales' }), userActivation = true } = {}) {
  const sent = [];
  const called = [];
  const errors = [];
  const events = [];
  const activation = { isActive: true };
  const frame = { postMessage: (message) => sent.push(message) };
  const target = { addEventListener() {}, removeEventListener() {}, navigator: userActivation ? { userActivation: activation } : {} };
  const bridge = new HostBridge({
    iframe: { contentWindow: frame },
    target,
    resolveQuery: async () => ({ rows: [] }),
    onRuntimeError: (error) => errors.push(error.message),
    onEvent: (event) => events.push(event),
    send: async (output) => {
      called.push(output);
      return answer(output);
    },
    ...options,
  });
  const receive = (data, source = frame) => bridge.handleMessage({ source, data, origin: 'null' });
  const ask = (output, reqId = `s${sent.length}`) => receive({ type: 'SEND_REQ', reqId, output });
  const answers = () => sent.filter((message) => message.type === 'SEND_RES');
  return { bridge, sent, called, errors, events, activation, receive, ask, answers };
}

test('send: off by default; a function says send in STATE_SYNC; anything else is refused; webhooks is gone', async () => {
  const off = sending({ send: undefined });
  await off.receive({ type: 'BRIDGE_READY' });
  assert.equal(off.sent.at(-1).payload.capabilities, undefined);
  assert.equal(await off.ask({ kind: 'slack', message: JSON.stringify(SLACK) }), false);  // the message does not exist
  assert.deepEqual(off.answers(), []);
  const on = sending();
  await on.receive({ type: 'BRIDGE_READY' });
  assert.deepEqual(on.sent.at(-1).payload.capabilities, { send: true });
  // A page that cannot tell whether the viewer just clicked: nothing is offered
  const blind = sending({}, { userActivation: false });
  await blind.receive({ type: 'BRIDGE_READY' });
  assert.equal(blind.sent.at(-1).payload.capabilities, undefined);
  assert.throws(() => sending({ send: true }), /send must be a function/);
  assert.throws(() => sending({ send: undefined, webhooks: true }), /no "webhooks" option: the library no longer sends: pass send\(output\)/);
});

test('send: a card reaches the function of the Host as the JSON its channel takes, and its answer goes back', async () => {
  const { called, answers, events, ask } = sending();
  await ask({ kind: 'slack', name: 'slack', message: JSON.stringify(SLACK) });
  assert.deepEqual(called, [{ kind: 'slack', channel: 'Slack', name: 'slack', message: SLACK }]);
  assert.deepEqual(answers(), [{ type: 'SEND_RES', reqId: 's0', ok: true, message: 'Sent to #sales' }]);
  assert.deepEqual(events.filter((event) => event.type === 'send').map(({ output_kind, sent }) => ({ output_kind, sent })), [{ output_kind: 'slack', sent: true }]);
});

test('send: the files are rebuilt by the Host (the .eml of an email, an Excel file, PNG images), as bytes', async () => {
  const email = await sanitizeSend({ kind: 'email', name: 'email', subject: EMAIL.subject, files: [{ name: 'email.eml', type: EML, content: JSON.stringify(EMAIL) }] });
  assert.equal(email.channel, 'Email');
  assert.equal(email.subject, 'Sales — November');
  assert.equal(email.files[0].name, 'email.eml');
  assert.ok(email.files[0].content instanceof Uint8Array);
  assert.match(new TextDecoder().decode(email.files[0].content), /Content-Type: multipart\//);
  const xlsx = await sanitizeSend({ kind: 'xlsx', files: [{ name: 'sales.exe', type: XLSX, content: JSON.stringify(TABLES) }] });
  assert.equal(xlsx.files[0].name, 'sales.xlsx');
  assert.deepEqual([...xlsx.files[0].content.slice(0, 2)], [0x50, 0x4b]);  // a ZIP the Host wrote
  const png = await sanitizeSend({ kind: 'png', name: 'png', files: [{ name: 'chart.png', type: PNG, content: PIXEL }] });
  assert.deepEqual([...png.files[0].content.slice(1, 4)].map((code) => String.fromCharCode(code)).join(''), 'PNG');
});

test('send: another kind, another shape, a file of another kind: refused before the function of the Host', async () => {
  const hostile = [
    { kind: 'sms', message: '{}' },
    { kind: 'slack', message: 'not json' },
    { kind: 'slack', message: '[1]' },
    { kind: 'slack', message: JSON.stringify({ text: 'x'.repeat(110 * 1024) }) },
    { kind: 'slack', message: { blocks: [] } },
    { kind: 'email', files: [] },
    { kind: 'email', files: [{ name: 'chart.png', type: PNG, content: PIXEL }] },
    { kind: 'png', files: [{ name: 'x.png', type: PNG, content: 'data:image/png;base64,AAAA' }] },
    { kind: 'xlsx', files: [{ name: 'x.csv', type: 'text/csv', content: 'a,b' }] },
    null,
  ];
  const { called, answers, ask, bridge, errors } = sending();
  for (const output of hostile) {
    bridge.sendTimes = [];  // each one judged on its own, not on the rate
    await ask(output);
  }
  assert.deepEqual(called, []);
  assert.equal(answers().length, hostile.length);
  assert.ok(answers().every((answer) => answer.ok === false && answer.message), JSON.stringify(answers()));
  assert.ok(errors.every((error) => error.startsWith('Rejected SEND_REQ: ')));
});

test('send: without a click, too often, another window or a bad request id: the function of the Host is not called', async () => {
  const idle = sending();
  idle.activation.isActive = false;
  await idle.ask({ kind: 'slack', message: JSON.stringify(SLACK) });
  assert.deepEqual(idle.called, []);
  assert.deepEqual(idle.answers(), [{ type: 'SEND_RES', reqId: 's0', ok: false, message: 'no click of the viewer just before' }]);

  const { called, answers, ask, receive } = sending();
  await ask({ kind: 'slack', message: JSON.stringify(SLACK) });
  await ask({ kind: 'slack', message: JSON.stringify(SLACK) });
  assert.equal(called.length, 1);
  assert.match(answers().at(-1).message, /too many sends/);
  for (const reqId of [undefined, 42, 's'.repeat(51)]) {
    assert.equal(await receive({ type: 'SEND_REQ', reqId, output: { kind: 'slack', message: '{}' } }), false);
  }
  assert.equal(await receive({ type: 'SEND_REQ', reqId: 'x', output: { kind: 'slack', message: '{}' } }, { postMessage() {} }), false);
  assert.equal(called.length, 1);
});

test('send: what the Host returns, on one short line; nothing when it says nothing; its error when it throws', async () => {
  assert.deepEqual(sendAnswer({ ok: true, message: 'Sent\nto #sales  ' }), { ok: true, message: 'Sent to #sales' });
  assert.deepEqual(sendAnswer({ ok: false }), { ok: false });
  assert.equal(sendAnswer({ ok: false, message: 'x'.repeat(500) }).message.length, 200);
  for (const value of [undefined, null, true, 'sent', { message: 'no ok' }]) {
    assert.deepEqual(sendAnswer(value), {});
  }
  const silent = sending({}, { answer: () => undefined });
  await silent.ask({ kind: 'teams', message: '{"type":"message","attachments":[]}' });
  assert.deepEqual(silent.answers(), [{ type: 'SEND_RES', reqId: 's0' }]);
  const failing = sending({}, { answer: () => { throw new Error('The server refused: HTTP 502'); } });
  await failing.ask({ kind: 'chat', message: '{"text":"Sales"}' });
  assert.deepEqual(failing.answers(), [{ type: 'SEND_RES', reqId: 's0', ok: false, message: 'The server refused: HTTP 502' }]);
});

test('send: embedDashboard takes the option, configure turns it on and off', () => {
  const doc = { createElement: () => ({ setAttribute() {}, getAttribute: () => 'allow-scripts', style: {}, contentWindow: { postMessage() {} } }), defaultView: { addEventListener() {}, removeEventListener() {}, navigator: { userActivation: { isActive: false } } } };
  const container = { ownerDocument: doc, append() {} };
  const options = { components: 'https://cdn.example/dist/bi-components.js', resolveQuery: async () => ({ rows: [] }) };
  const dashboard = embedDashboard(container, { ...options, send: async () => ({ ok: true }) });
  assert.throws(() => dashboard.configure({ send: 'slack' }), /send must be a function/);
  dashboard.configure({ send: undefined });
  dashboard.configure({ send: () => undefined });
  assert.throws(() => dashboard.configure({ webhooks: true }), /no "webhooks" option/);
  assert.throws(() => embedDashboard(container, { ...options, webhooks: true }), /embedDashboard has no "webhooks" option: the library no longer sends/);
});

test('the texts of Send… in English and French', async () => {
  const { MESSAGES: TEXTS } = await import('../src/i18n.js');
  for (const lang of ['en', 'fr']) {
    for (const key of ['output.send_dots', 'output.sending', 'output.sent', 'output.not_sent', 'output.send_no_answer']) {
      assert.equal(typeof TEXTS[lang][key], 'string', `${lang} ${key}`);
    }
    assert.equal(Object.keys(TEXTS[lang]).some((key) => key.startsWith('output.webhook')), false);
  }
});
