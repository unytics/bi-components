// The library renders the outputs and never sends them: no option to send, no message to ask the Host to send, no
// button to send in the tabs. `webhooks` (1.16.0) is refused with what to do instead: sending and scheduling are the
// job of the server (docs/examples/server, sending.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HostBridge, embedDashboard } from '../src/connectors/host-bridge.js';

const frameDoc = () => ({ createElement: () => ({ setAttribute() {}, getAttribute: () => 'allow-scripts', style: {}, contentWindow: { postMessage() {} } }), defaultView: { addEventListener() {}, removeEventListener() {}, navigator: { userActivation: { isActive: true } } } });
const options = { components: 'https://cdn.example/dist/bi-components.js', resolveQuery: async () => ({ rows: [] }) };

test('webhooks (1.16.0) is refused with a pointer to server-side sending; send is no option', () => {
  const container = { ownerDocument: frameDoc(), append() {} };
  const pointer = /no "webhooks" option: the library renders the outputs and never sends them: sending and scheduling are the job of your server.*guides\/outputs\//;
  assert.throws(() => embedDashboard(container, { ...options, webhooks: true }), pointer);
  assert.throws(() => new HostBridge({ iframe: { contentWindow: {} }, target: { addEventListener() {} }, resolveQuery: async () => ({}), webhooks: ['slack'] }), pointer);
  const dashboard = embedDashboard(container, options);
  assert.throws(() => dashboard.configure({ webhooks: true }), pointer);
  assert.throws(() => embedDashboard(container, { ...options, send: async () => ({ ok: true }) }), /embedDashboard has no "send" option/);
  assert.throws(() => dashboard.configure({ send: () => undefined }), /configure takes the rules of embedDashboard .*not "send"/);
});

test('a Host never offers to send, and a request to send is an unknown message', async () => {
  const sent = [];
  const frame = { postMessage: (message) => sent.push(message) };
  const bridge = new HostBridge({ iframe: { contentWindow: frame }, target: { addEventListener() {}, navigator: { userActivation: { isActive: true } } }, resolveQuery: async () => ({ rows: [] }) });
  bridge.setState();
  assert.equal(sent.at(-1).payload.capabilities?.send, undefined);
  for (const type of ['SEND_REQ', 'WEBHOOK_REQ']) {
    assert.equal(await bridge.handleMessage({ source: frame, data: { type, reqId: 's1', output: { kind: 'slack', message: '{}' } }, origin: 'null' }), false);
  }
  assert.equal(sent.some((message) => ['SEND_RES', 'WEBHOOK_RES'].includes(message.type)), false);
});

test('no text, code or official tool of sending left in the library', async () => {
  const { MESSAGES: TEXTS } = await import('../src/i18n.js');
  for (const lang of ['en', 'fr']) {
    assert.equal(Object.keys(TEXTS[lang]).some((key) => /^output\.(send|sent|sending|not_sent|webhook|open_in)/.test(key)), false, lang);
  }
  for (const file of ['src/outputs/ui.js', 'src/connectors/iframe-bridge.js', 'src/connectors/host-bridge.js']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    for (const gone of ['SEND_REQ', 'sendOutput', 'block-kit-builder', 'adaptivecards.microsoft.com', 'uikit/builder']) {
      assert.equal(source.includes(gone), false, `${file}: ${gone}`);
    }
  }
});
