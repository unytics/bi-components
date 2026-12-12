// The words of a static output: the period written in clear, the selection line, "Data at", the placeholders of a
// subject. Pure module (Intl only), browser and Node.
import { msg } from '../i18n.js';

const DAY_MS = 86400000;
const parseDay = (text) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? ''));
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
};

const dateFormat = (locale, options) => {
  try {
    return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options });
  }
  catch {
    return new Intl.DateTimeFormat('en', { timeZone: 'UTC', ...options });
  }
};

// "2026-12-07" -> "7 December 2026" (en), "7 décembre 2026" (fr). `year: false` leaves the year out, `month: 'short'`.
export function dayText(day, lang, { year = true, month = 'long' } = {}) {
  const time = parseDay(day);
  if (time === null) {
    return String(day ?? '');
  }
  const parts = dateFormat(lang, { day: 'numeric', month, ...(year ? { year: 'numeric' } : {}) }).formatToParts(new Date(time));
  const get = (type) => parts.find((part) => part.type === type)?.value ?? '';
  // Day first in every language: "7 December 2026" is read the same in London, Paris and New York
  return [get('day'), get('month').replace(/\.$/, ''), year ? get('year') : ''].filter(Boolean).join(' ');
}

const monthText = (time, lang) => {
  const text = dateFormat(lang, { month: 'long', year: 'numeric' }).format(new Date(time));
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// A period in clear: "Week of 7 to 13 December 2026", "December 2026", "28 November to 13 December 2026", "2026"
export function periodText(range, lang = 'en') {
  if (!Array.isArray(range) || range.length !== 2) {
    return null;
  }
  const [start, end] = range.map(parseDay);
  if (start === null || end === null) {
    return null;
  }
  const first = new Date(start);
  const last = new Date(end);
  const sameYear = first.getUTCFullYear() === last.getUTCFullYear();
  const sameMonth = sameYear && first.getUTCMonth() === last.getUTCMonth();
  const wholeYear = first.getUTCMonth() === 0 && first.getUTCDate() === 1 && last.getUTCMonth() === 11 && last.getUTCDate() === 31 && sameYear;
  if (wholeYear) {
    return String(first.getUTCFullYear());
  }
  const lastOfMonth = new Date(end + DAY_MS).getUTCDate() === 1;
  if (sameMonth && first.getUTCDate() === 1 && lastOfMonth) {
    return monthText(start, lang);
  }
  const startText = sameMonth ? String(first.getUTCDate()) : dayText(range[0], lang, { year: !sameYear });
  const endText = dayText(range[1], lang);
  if (end - start === 6 * DAY_MS && first.getUTCDay() === 1) {
    return msg('output.week', { start: startText, end: endText }, lang);
  }
  if (start === end) {
    return dayText(range[0], lang);
  }
  const text = msg('output.range', { start: startText, end: endText }, lang);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// The short period of {period}: "week of 7 Dec", "December 2026", "7–13 Dec 2026"
export function shortPeriod(range, lang = 'en') {
  if (!Array.isArray(range) || range.length !== 2) {
    return '';
  }
  const [start, end] = range.map(parseDay);
  if (start === null || end === null) {
    return '';
  }
  const first = new Date(start);
  const last = new Date(end);
  if (end - start === 6 * DAY_MS && first.getUTCDay() === 1) {
    return msg('output.week_short', { start: dayText(range[0], lang, { year: false, month: 'short' }) }, lang);
  }
  const sameMonth = first.getUTCFullYear() === last.getUTCFullYear() && first.getUTCMonth() === last.getUTCMonth();
  if (sameMonth && first.getUTCDate() === 1 && new Date(end + DAY_MS).getUTCDate() === 1) {
    return monthText(start, lang);
  }
  if (start === end) {
    return dayText(range[0], lang, { month: 'short' });
  }
  return sameMonth
    ? `${first.getUTCDate()}–${dayText(range[1], lang, { month: 'short' })}`
    : `${dayText(range[0], lang, { month: 'short', year: first.getUTCFullYear() !== last.getUTCFullYear() })} – ${dayText(range[1], lang, { month: 'short' })}`;
}

// "2026-12-14T06:58:00Z" in a zone -> "14 December 2026, 07:58 (Europe/Paris)"
export function dateTimeText(iso, lang = 'en', timezone = 'UTC') {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return String(iso ?? '');
  }
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  }
  catch {
    return dateTimeText(iso, lang, 'UTC');
  }
  const get = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${dayText(`${get('year')}-${get('month')}-${get('day')}`, lang)}, ${get('hour')}:${get('minute')} (${timezone})`;
}

// Today in a zone: "YYYY-MM-DD"
export function todayIn(timezone = 'UTC', now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  }
  catch {
    return now.toISOString().slice(0, 10);
  }
}

// The selection line: "Week of 7 to 13 December 2026 · Channel: Web"
export function selectionLine(selection, lang = 'en') {
  return selection.map((item) => (item.kind === 'period' ? periodText(item.range, lang) : `${item.label}: ${item.values.join(', ')}`)).filter(Boolean).join(' · ');
}

// subject="Weekly sales · {period}" -> "Weekly sales · week of 7 Dec"
export function fillPlaceholders(template, { period = '', asOf = '', title = '' } = {}) {
  return String(template ?? '').replace(/\{\s*(period|as_of|title)\s*\}/g, (_, name) => ({ period, as_of: asOf, title })[name] ?? '')
    .replace(/\s+/g, ' ').replace(/\s*·\s*$/, '').trim();
}
