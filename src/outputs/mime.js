// An email as a MIME message (.eml, RFC 5322 and 2045-2047): multipart/mixed ⊃ multipart/alternative (text/plain,
// multipart/related (text/html, the PNG of each chart by Content-ID)), then the attachments. No From, To or
// Message-ID: the host sets them when it sends (SMTP, or Microsoft Graph sendMail with the message base64-encoded).
// Pure module, browser and Node.
import { sha256Hex } from './key.js';

const encoder = new TextEncoder();
const CRLF = '\r\n';

export function base64(bytes) {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}

// Lines of 76 characters
const wrap = (text) => text.replace(/.{76}/g, `$&${CRLF}`).replace(/\r\n$/, '');

// A header value: as it is when ASCII, else RFC 2047 encoded words (UTF-8, base64), each 75 characters at most
export function encodeWord(text) {
  const value = String(text ?? '').replace(/[\r\n]+/g, ' ');
  if (/^[\x20-\x7e]*$/.test(value)) {
    return value;
  }
  const words = [];
  let chunk = [];
  let size = 0;
  for (const char of Array.from(value)) {
    const bytes = encoder.encode(char);
    // 45 bytes of UTF-8 give 60 characters of base64: with "=?UTF-8?B?" and "?=", under 75
    if (size + bytes.length > 45) {
      words.push(chunk);
      chunk = [];
      size = 0;
    }
    chunk.push(...bytes);
    size += bytes.length;
  }
  words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${base64(Uint8Array.from(word))}?=`).join(`${CRLF} `);
}

// A file name parameter: plain when ASCII, else RFC 2231 (filename*=UTF-8''...)
function nameParameter(key, name) {
  if (/^[\x20-\x7e]*$/.test(name) && !/["\\]/.test(name)) {
    return `${key}="${name}"`;
  }
  return `${key}*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

// RFC 5322 date: "Mon, 14 Dec 2026 07:58:00 +0000"
export function mailDate(date) {
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getUTCDay()];
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][date.getUTCMonth()];
  const pad = (value) => String(value).padStart(2, '0');
  return `${day}, ${date.getUTCDate()} ${month} ${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} +0000`;
}

const part = (headers, body) => `${headers.join(CRLF)}${CRLF}${CRLF}${body}`;
const multipart = (type, boundary, parts) => part(
  [`Content-Type: multipart/${type}; boundary="${boundary}"`],
  `${parts.map((one) => `--${boundary}${CRLF}${one}`).join(CRLF)}${CRLF}--${boundary}--`,
);
const textPart = (type, text) => part(
  [`Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: base64'],
  wrap(base64(encoder.encode(text))),
);

// email: { subject, html, text, images: [{ contentId, filename, bytes }], attachments: [{ filename, type, bytes }] }
// -> the bytes of the message. The boundaries come from the content, so one email gives the same bytes each time.
export function toEml(email, { date = new Date() } = {}) {
  const seed = sha256Hex(encoder.encode(`${email.subject}\n${email.html}`)).slice(0, 24);
  const boundary = (name) => `=_bic_${name}_${seed}`;
  const images = (email.images || []).map((image) => part([
    `Content-Type: image/png; ${nameParameter('name', image.filename)}`,
    'Content-Transfer-Encoding: base64',
    `Content-ID: <${image.contentId}>`,
    `Content-Disposition: inline; ${nameParameter('filename', image.filename)}`,
  ], wrap(base64(image.bytes))));
  const html = textPart('text/html', email.html);
  const related = images.length ? multipart('related', boundary('related'), [html, ...images]) : html;
  const alternative = multipart('alternative', boundary('alternative'), [textPart('text/plain', email.text), related]);
  const attachments = (email.attachments || []).map((file) => part([
    `Content-Type: ${file.type}; ${nameParameter('name', file.filename)}`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; ${nameParameter('filename', file.filename)}`,
  ], wrap(base64(file.bytes))));
  const body = attachments.length ? multipart('mixed', boundary('mixed'), [alternative, ...attachments]) : alternative;
  const headers = [`Subject: ${encodeWord(email.subject)}`, `Date: ${mailDate(date)}`, 'MIME-Version: 1.0'];
  return encoder.encode(`${headers.join(CRLF)}${CRLF}${body}${CRLF}`);
}
