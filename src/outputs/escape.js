// A value of the data, a label or a title, written into the markup of a channel: always as inert text. Each channel
// has its own markup, so its own escaping (docs/reference/outputs.md, "Security"). Pure module.

// HTML (the email): every text and attribute
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

// The Markdown of a Teams TextBlock: a backslash before what would format, link or list. HTML is not read by Teams.
export function escapeTeams(value) {
  return String(value ?? '')
    .replace(/[\\*_`[\]#>~|]/g, (char) => `\\${char}`)
    .replace(/^(\s*)([-+])(?=\s)/gm, '$1\\$2')
    .replace(/^(\s*\d+)\.(?=\s)/gm, '$1\\.');
}

// Zero width joiner: put after a formatting character, it no longer pairs with the next one
const ZWJ = '\u200d';

// Slack mrkdwn: &, < and > as entities, so that <!channel>, <@U123>, <#C123> and <https://x|y> written in the data
// can neither notify nor link; *, _, ~ and ` neutralised
export function escapeSlack(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[*_~`]/g, (char) => `${char}${ZWJ}`);
}

// Google Chat (textParagraph, decoratedText): <, > and & escaped (its formatting is a few HTML tags), *, _ and ~
// neutralised. No <users/...> mention can be formed.
export function escapeGoogleChat(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[*_~`]/g, (char) => `${char}${ZWJ}`);
}

// A plain text of a channel that takes no markup (a chart label, a Slack raw_text, a header): one line, clipped
export function plainText(value, max = Infinity) {
  const text = String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return clip(text, max);
}

// Cut to `max` characters, with an ellipsis
export function clip(text, max) {
  const chars = Array.from(String(text ?? ''));
  return chars.length > max ? `${chars.slice(0, Math.max(0, max - 1)).join('')}…` : chars.join('');
}

// An address a static output may link to: https (http allowed for a host that says so), no credentials, no control
export function safeUrl(url, { http = false } = {}) {
  const text = String(url ?? '').trim();
  if (!text || /[\u0000- \u007f]/.test(text)) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(text);
  }
  catch {
    return null;
  }
  if (!(parsed.protocol === 'https:' || (http && parsed.protocol === 'http:')) || parsed.username || parsed.password) {
    return null;
  }
  return parsed.href;
}
