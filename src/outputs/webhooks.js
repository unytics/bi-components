// A test send of a card to the webhook of a channel: which addresses each channel takes, and the request the Host makes.
// Pure module, read by the frame (src/outputs/ui.js: the field says at once when an address is not one) and by the Host
// (src/connectors/host-bridge.js: the only side that sends, with the option `webhooks`, and that checks it all again).
//
// The library renders and never sends; the Host may send a test, right after a click of the viewer, to an address the
// viewer pasted, of one of these three hosts only. Each answers a browser (CORS):
// - Slack, an incoming webhook: https://hooks.slack.com/services/T…/B…/…. Its preflight answers 404, so the message goes
//   as a form (payload=<json>), a request without preflight, as Slack's own legacy webhooks take it; its answer carries
//   Access-Control-Allow-Origin: *, "ok" or the error ("invalid_blocks", "no_team"...).
// - Teams, a workflow (Power Automate): https://<env>.environment.api.powerplatform.com/powerautomate/automations/direct/
//   workflows/<id>/triggers/manual/paths/invoke?…&sig=…, or the older https://<region>.logic.azure.com/workflows/<id>/…
//   (Azure Logic Apps). JSON, the message holding the Adaptive Card ({ type: 'message', attachments }); 202 Accepted.
// - Google Chat, the webhook of a space: https://chat.googleapis.com/v1/spaces/<space>/messages?key=…&token=…. JSON.
//
// The address is a secret (whoever has it posts in the channel): never logged, never in an event, an error or the
// address of a page, never stored.

export const WEBHOOK_KINDS = ['teams', 'slack', 'chat'];

// What a message may weigh (the cards of the outputs are 28 to 40 KB at most)
export const MAX_WEBHOOK_BYTES = 100 * 1024;
const MAX_WEBHOOK_URL = 2048;

const SLACK_PATH = /^\/services\/T[A-Z0-9]{2,30}\/B[A-Z0-9]{2,30}\/[A-Za-z0-9]{8,64}$/;
const CHAT_PATH = /^\/v1\/spaces\/[A-Za-z0-9_-]{1,100}\/messages$/;
const CHAT_PARAMS = ['key', 'token', 'threadKey', 'messageReplyOption'];
const POWER_HOST = /^[a-z0-9-]{1,80}\.[a-z0-9]{1,10}\.environment\.api\.powerplatform\.com$/;
const POWER_PATH = /^\/powerautomate\/automations\/direct\/(?:[A-Za-z0-9_-]{1,80}\/)?workflows\/[A-Za-z0-9-]{1,80}\/triggers\/manual\/paths\/invoke$/;
const LOGIC_HOST = /^prod-[0-9]{1,3}\.[a-z0-9]{2,40}\.logic\.azure\.com$/;
const LOGIC_PATH = /^\/workflows\/[A-Za-z0-9-]{1,80}\/triggers\/manual\/paths\/invoke$/;

// What the field shows for each channel: where an address starts
export const WEBHOOK_EXAMPLES = {
  teams: 'https://….environment.api.powerplatform.com/powerautomate/automations/direct/workflows/…',
  slack: 'https://hooks.slack.com/services/T…/B…/…',
  chat: 'https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…',
};

// The address of a webhook of this channel, as an URL, or null: https, port 443, no user, no fragment, the host and the
// path of the channel. Compared as a parsed address: https://hooks.slack.com.evil.com or https://hooks.slack.com@evil.com
// are not Slack's.
export function webhookUrl(kind, text) {
  if (!WEBHOOK_KINDS.includes(kind) || typeof text !== 'string' || !text.trim() || text.length > MAX_WEBHOOK_URL || /[\s\u0000-\u001f\u007f]/.test(text.trim())) {
    return null;
  }
  let url;
  try {
    url = new URL(text.trim());
  }
  catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) {
    return null;
  }
  const params = Array.from(url.searchParams.keys());
  if (kind === 'slack') {
    return url.hostname === 'hooks.slack.com' && SLACK_PATH.test(url.pathname) && !url.search ? url : null;
  }
  if (kind === 'chat') {
    return url.hostname === 'chat.googleapis.com' && CHAT_PATH.test(url.pathname) && url.searchParams.get('key') && url.searchParams.get('token')
      && params.every((name) => CHAT_PARAMS.includes(name)) ? url : null;
  }
  const power = POWER_HOST.test(url.hostname) && POWER_PATH.test(url.pathname);
  const logic = LOGIC_HOST.test(url.hostname) && LOGIC_PATH.test(url.pathname);
  return (power || logic) && url.searchParams.get('sig') ? url : null;
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// The message to send, parsed from the JSON the frame gave, or throws: JSON of 100 KB at most, of the shape each channel
// takes. Teams: { type: 'message', attachments: [Adaptive Card] }; Slack: { blocks, text? }; Chat: { cardsV2 | text }.
export function webhookMessage(kind, text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_WEBHOOK_BYTES) {
    throw new Error('The message is not a text of 100 KB at most');
  }
  let message;
  try {
    message = JSON.parse(text);
  }
  catch {
    throw new Error('The message is not JSON');
  }
  if (!isObject(message)) {
    throw new Error('The message is not a JSON object');
  }
  const ok = kind === 'teams'
    ? message.type === 'message' && Array.isArray(message.attachments) && message.attachments.length >= 1 && message.attachments.length <= 10
      && message.attachments.every((one) => isObject(one) && one.contentType === 'application/vnd.microsoft.card.adaptive' && isObject(one.content) && one.content.type === 'AdaptiveCard')
    : kind === 'slack'
      ? Array.isArray(message.blocks) && message.blocks.length <= 50 && message.blocks.every(isObject) && (message.text === undefined || typeof message.text === 'string')
      : kind === 'chat'
        ? (Array.isArray(message.cardsV2) && message.cardsV2.every(isObject)) || typeof message.text === 'string'
        : false;
  if (!ok) {
    throw new Error(`Not a message of ${kind}`);
  }
  return message;
}

// The request the Host makes: no cookie, no referrer, no redirect. Slack as a form (no preflight), the others as JSON
export function webhookRequest(kind, message) {
  const json = JSON.stringify(message);
  const init = { method: 'POST', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store' };
  if (kind === 'slack') {
    return { ...init, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `payload=${encodeURIComponent(json)}` };
  }
  return { ...init, headers: { 'Content-Type': kind === 'chat' ? 'application/json; charset=UTF-8' : 'application/json' }, body: json };
}

// What the frame is told: { ok: true, confirmed: true } when the channel said so, { ok: true, confirmed: false } when its
// answer could not be read (sent, check the channel), { ok: false, status, error } with the channel's own words, on one
// line and short (never the address)
export async function webhookAnswer(kind, response) {
  let body = '';
  try {
    body = (await response.text()).slice(0, 2000);
  }
  catch {
    body = '';
  }
  if (response.ok && (kind !== 'slack' || body.trim() === 'ok' || body.trim() === '')) {
    return { ok: true, confirmed: true, status: response.status };
  }
  let error = body.trim();
  try {
    const parsed = JSON.parse(body);
    error = parsed?.error?.message || parsed?.error?.code || parsed?.message || error;
  }
  catch {
    // a text answer (Slack): kept as it is
  }
  error = String(error).replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  return { ok: false, status: response.status, error: error || `HTTP ${response.status}` };
}
