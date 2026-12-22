// Value formatting helpers shared by the components. Pure functions (browser + Node).
import { answerColumn, labelKey, previousColumn, variationColumn, variationFormat } from './answer.js';
import { displayName, splitAlias } from './query_spec.js';
import { MESSAGES, msg } from './i18n_core.js';

// Numbers follow `variables.locale`, else the language of the page (<html lang>), else English. A component
// gives its own (the language of the element: i18n.js, localeOf) with the `locale` option.
const pageLocale = () => globalThis.dashboard?.variables?.locale || globalThis.document?.documentElement?.lang || 'en-US';

export const NAMED_FORMATS = ['eur', 'pct', 'int', 'dec'];

// The currencies of ISO 4217 a format may name: format="usd", format="revenue:gbp", or format="currency:USD".
// Written here rather than read from Intl.supportedValuesOf, which old browsers lack and which differs between
// them: a format valid in one browser is valid in all, and in the Python package (python/src/bi_components/measures.py,
// the same list, checked by tests/format.test.mjs).
export const CURRENCIES = new Set((
  'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF ' +
  'CLP CNY COP CRC CUC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL ' +
  'HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD ' +
  'MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR ' +
  'RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD ' +
  'TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XDR XOF XPF XSU YER ZAR ZMW ZWG ZWL'
).split(' '));

// "currency:USD" (any case, spaces allowed around the colon): the explicit form of a currency
const EXPLICIT_CURRENCY = /^currency\s*:\s*([A-Za-z]+)$/i;

// The currency a format names, as its ISO code: "usd", "USD", "currency:usd" -> "USD". null for any other format,
// and for "currency:XYZ" when XYZ is not a currency (the validator reports it: currencyProblem).
export function currencyOf(format) {
  const text = String(format ?? '').trim();
  const code = (EXPLICIT_CURRENCY.exec(text)?.[1] ?? text).toUpperCase();
  return /^[A-Z]{3}$/.test(code) && CURRENCIES.has(code) ? code : null;
}

// What is wrong with a format that tries to name a currency, or null: "currency:XYZ", "currency:".
export function currencyProblem(format) {
  const text = String(format ?? '').trim();
  const explicit = /^currency\s*(:\s*(.*))?$/i.exec(text);
  if (!explicit || currencyOf(text)) {
    return null;
  }
  const code = (explicit[2] ?? '').trim();
  return code ? `"${code}" is not a currency code of ISO 4217 (USD, EUR, GBP, JPY...)` : 'currency needs its code: currency:USD';
}

// A number format: one of NAMED_FORMATS, or a currency
export function isNumberFormat(format, named = NAMED_FORMATS) {
  return named.includes(format) || currencyOf(format) !== null;
}

// How a <data-table> draws the cells of a column, after its number format: format="revenue:eur:bar".
// sparkline adds a column after the measure, with its line over time: it goes with one of the others.
export const CELL_FORMATS = ['bar', 'heatmap', 'delta', 'sparkline'];

// A color when a value crosses a threshold: format="margin_rate:pct:bad<0.1:good>=0.3" on a table,
// format="pct:bad<0.1" on a key figure. The level is a color of the theme.
export const RULE_LEVELS = ['good', 'bad', 'warn'];

// A word with an operator is a rule, valid or not: "bad<ten" is read as a rule the validator reports, not as
// a number format
const RULE = /^([A-Za-z_]+)\s*(<=|>=|<|>|=)\s*(.*)$/;
const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

// "bad<0.1" -> { level: "bad", operator: "<", value: 0.1, word: "bad<0.1" }, null when the word is not a rule.
// An unknown level or a value that is not a number gives a rule that never matches (`valid: false`).
export function parseRule(word) {
  const match = String(word ?? '').trim().match(RULE);
  if (!match) {
    return null;
  }
  const level = match[1].toLowerCase();
  const value = NUMBER.test(match[3].trim()) ? Number(match[3]) : NaN;
  return { level, operator: match[2], value, word: String(word).trim(), valid: RULE_LEVELS.includes(level) && Number.isFinite(value) };
}

// The level of the first rule a value matches, or null. A rule compares the raw value, not its text.
export function ruleOf(value, rules) {
  const number = typeof value === 'bigint' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) {
    return null;
  }
  const test = { '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, '=': (a, b) => a === b };
  return (rules || []).find((rule) => rule.valid && test[rule.operator](number, rule.value))?.level ?? null;
}

// The format of a key figure and its rules: "pct:bad<0.1:good>=0.3" -> { format: "pct", rules: [...] }.
// Only the trailing words that are rules are taken off: what is left is the format, so a spreadsheet pattern
// with a colon (h:mm) stays whole.
export function splitRules(raw) {
  const words = String(raw ?? '').split(':');
  const rules = [];
  while (words.length && parseRule(words[words.length - 1])) {
    rules.unshift(parseRule(words.pop()));
  }
  return { format: words.join(':').trim() || null, rules };
}

// The same, for a key figure of `measure`, which may be named first, as in a chart or a table: "revenue:eur" for
// measure="revenue" or "sum(amount) as revenue" -> { format: "eur", rules: [] }
export function figureFormat(raw, measure) {
  const text = String(raw ?? '').trim();
  const written = String(measure ?? '').trim();
  const name = written && [written, displayName(written), splitAlias(written).expression].find((one) => text.startsWith(`${one}:`));
  return splitRules(name ? text.slice(name.length + 1) : text);
}

// Whether a text is a spreadsheet pattern: #,##0.0 or $#,##0.0,"k" (a digit: 0, # or ?), h:mm, [h]:mm, dd/mm/yyyy (the
// letters of a date only). Not a word (euros), nor a pattern after the name of a measure (orders:#,##0)
export function isPattern(format) {
  const bare = String(format ?? '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, (part) => (/^\[[hms]+\]$/i.test(part) ? 'h' : ''));
  if (/[ymdhs]/i.test(bare) && /^(?:am\/pm|a\/p|[ymdhs]|[^a-z])*$/i.test(bare)) {
    return true;
  }
  const head = bare.includes(':') ? bare.slice(0, bare.indexOf(':')) : '';
  return /[0#?]/.test(bare) && !/[a-z_]{3}/i.test(bare) && !/[a-z_]/i.test(head);
}

// The width of a column: a number and a unit, format="store:14em"
export const WIDTH_UNITS = ['em', 'rem', 'ch', 'px', '%'];
const WIDTH = /^\d+(\.\d+)?(em|rem|ch|px|%)$/i;

// A length of CSS written without its unit (height="380"), read in pixels: "380px". null for any other text.
export function unitless(value) {
  const text = String(value ?? '').trim();
  return /^\d+(\.\d+)?$/.test(text) ? `${text}px` : null;
}

// A date in a result: a day, optionally followed by a time and a time zone. "2026-03-15", "2026-03-15 13:45:30",
// "2026-03-15T13:45:30.123Z" (what DuckDB-WASM gives for a timestamp), "2026-03-15T13:45:30+02:00". Not
// "2026-01-01 promo", which only starts like a day. (the same pattern as `_column_type` in
// python/src/bi_components/mcp.py)
const DATE_TEXT = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/;

export function isDateText(value) {
  return typeof value === 'string' && DATE_TEXT.test(value);
}

// The values of a column of a result are dates: at least one is there, and every one there is a date text. A null
// (a period without a value, a row of a total) does not make the column a text.
export function isDateColumn(values) {
  const present = values.filter((value) => value !== null && value !== undefined);
  return present.length > 0 && present.every(isDateText);
}

// How a chart draws a measure, after its number format: format="margin_rate:pct:line:right"
// (line: a line over the bars; right: on a second value axis, on the right)
export const SERIES_STYLES = ['line', 'right'];

const DRAWING = [...CELL_FORMATS, ...SERIES_STYLES];

// The `format` attribute of a chart or a table: one format for every measure, one per measure or column, or both.
//   "eur"                               -> { shared: "eur", entries: [] }
//   "eur, margin_rate:pct:line:right"   -> { shared: "eur", entries: [{ column: "margin_rate", format: "pct", draw: ["right", "line"], cell: null }] }
//   "revenue:eur:bar, growth:pct:delta" -> two entries, whose `cell` is "bar" and "delta"
//   "store:14em, rate:pct:bad<0.1:good>=0.3" -> a `width` ("14em"), and `rules` (see parseRule), in the order written
// Each entry is read from the end: a drawing word (bar, heatmap, delta, sparkline, line, right) is how the column
// is drawn, a rule or a width is a rule or a width, any other word the number format, in any order; what is left
// is the column, which may hold a ":". An unknown
// word is taken as a number format, which then writes the number as it is: the validator reports it. A part
// without ":" is the format of every measure.
export function parseFormat(raw) {
  const entries = [];
  let shared = null;
  for (const part of String(raw ?? '').split(',')) {
    // "currency:USD" alone is the format of every measure, not the column "currency"
    if (!part.includes(':') || EXPLICIT_CURRENCY.test(part.trim())) {
      shared = part.trim() || shared;
      continue;
    }
    const words = part.split(':').map((word) => word.trim());
    let format = null;
    let width = null;
    const draw = [];
    const rules = [];
    while (words.length > 1) {
      const last = words[words.length - 1];
      const lower = last.toLowerCase();
      if (last === '') {
        words.pop();  // revenue::bar
      }
      else if (parseRule(last)) {
        rules.unshift(parseRule(words.pop()));
      }
      else if (WIDTH.test(last) && width === null) {
        width = lower;
        words.pop();
      }
      else if (DRAWING.includes(lower) && !draw.includes(lower)) {
        draw.push(lower);
        words.pop();
      }
      else if (format === null && words.length > 2 && /^currency$/i.test(words[words.length - 2])) {
        format = `currency:${last}`;  // revenue:currency:USD
        words.splice(-2);
      }
      else if (format === null) {
        format = last;
        words.pop();
      }
      else {
        break;
      }
    }
    const column = words.join(':').trim();
    if (column && (format !== null || draw.length || rules.length || width !== null)) {
      const cell = draw.find((word) => CELL_FORMATS.includes(word) && word !== 'sparkline') ?? null;
      entries.push({ column, format, draw, cell, rules, width, sparkline: draw.includes('sparkline') });
    }
  }
  return { shared, entries };
}

// "revenue:eur, margin_rate:pct:line" -> { revenue: "eur", margin_rate: "pct" }. The drawing words are left out.
export function parseFormats(raw) {
  return Object.fromEntries(parseFormat(raw).entries.filter((entry) => entry.format !== null).map((entry) => [entry.column, entry.format]));
}

// The decimals a number is written with: 2.025 -> 3 (at most 6)
const decimalsOf = (value) => Math.min(6, (String(Number(Math.abs(value).toPrecision(12))).split('.')[1] || '').length);

function numberOptions(format, value, compact, axis) {
  // A graduation of an axis keeps the decimals that tell it from the next one: 2, 2.025, 2.05 (not 2, 2, 2.1)
  const digits = axis && Math.abs(value) < 1000 ? decimalsOf(format === 'pct' ? value * 100 : value) : 0;
  const extra = compact ? { notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: Math.max(1, digits) } : {};
  const currency = currencyOf(format);
  if (currency) {
    // No cents from 1,000 on: €1,234 rather than €1,234.00. Below, the digits of the currency (none for JPY).
    const digits = Math.abs(value) >= 1000 ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {};
    return { style: 'currency', currency, ...digits, ...extra };
  }
  switch (format) {
    case 'pct':
      return { style: 'percent', maximumFractionDigits: Math.max(1, digits) };
    case 'int':
      return { maximumFractionDigits: 0, ...extra };
    case 'dec':
      return { minimumFractionDigits: compact ? 0 : 2, maximumFractionDigits: Math.max(2, digits), ...extra };
    default:
      return { maximumFractionDigits: Number.isInteger(value) ? 0 : Math.max(2, digits), ...extra };
  }
}

// Formats a value for display. `format` is one of eur | pct | int | dec, a currency (usd, currency:USD), or empty.
// `locale`: the one of the component (its language), else the one of the page. `axis`: a graduation of an axis.
export function formatValue(value, format, { compact = false, locale, axis = false } = {}) {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  if (value instanceof Date) {
    return value.toISOString().replace('T00:00:00.000Z', '');
  }
  if (typeof value === 'bigint') {
    value = Number(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return '—';
    }
    return numberFormat(locale || pageLocale(), numberOptions(format, value, compact, axis)).format(value);
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

// An Intl.NumberFormat per locale and options: making one is slow, a table draws thousands of cells. A locale
// the browser does not know (lang="xx-invalid!") falls back to English rather than breaking the component.
const formatters = new Map();
function numberFormat(locale, options) {
  const key = JSON.stringify([locale, options]);
  if (!formatters.has(key)) {
    let formatter;
    try {
      formatter = new Intl.NumberFormat(locale, options);
    }
    catch {
      formatter = new Intl.NumberFormat('en-US', options);
    }
    formatters.set(key, formatter);
  }
  return formatters.get(key);
}

// A number written by a spreadsheet pattern (SSF writes 1,234.5 whatever the language), in the separators of
// `locale`: "29,683" -> "29 683", "7.4" -> "7,4" in French. A date or time pattern (dd.mm.yyyy) is left as it is.
export function localizeDigits(text, pattern, locale) {
  const bare = String(pattern ?? '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
  if (/[dmyhs]/i.test(bare.replace(/general/gi, ''))) {
    return text;
  }
  const parts = numberFormat(locale || pageLocale(), {}).formatToParts(12345.5);
  const group = parts.find((part) => part.type === 'group')?.value ?? ',';
  const decimal = parts.find((part) => part.type === 'decimal')?.value ?? '.';
  if (group === ',' && decimal === '.') {
    return text;
  }
  return String(text).replace(/\d[\d,]*(\.\d+)?|\.\d+/g, (number) => number.replace(/[,.]/g, (char) => (char === ',' ? group : decimal)));
}

// The displayed name of a column of an answer: its label; else, for the periods of a time series (the column date
// of a query with date_granularity, `spec`), the word of its grain in `lang` ("Month", "Mois"; lower: "month", for
// a sentence); else the alias of the query ("sum(ca) as CA" -> "CA"), else its name. A label of the server wins.
export function columnLabel(answer, name, { spec, lang, lower = false } = {}) {
  const label = answerColumn(answer, name)?.label;
  if (label) {
    return label;
  }
  const grain = name === labelKey(spec) ? spec?.date_granularity : null;
  if (grain && Object.hasOwn(MESSAGES.en, `grain.${grain}`)) {
    const word = msg(`grain.${grain}`, {}, lang);
    return lower ? word.toLowerCase() : word;
  }
  return displayName(name);
}

const finite = (value) => {
  const number = typeof value === 'bigint' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
};

// The variation of a value against its previous one, as `format` says. "ratio": (N - N-1) / |N-1|, null when one is
// missing or N-1 is 0. "absolute": N - N-1 in the unit of the measure, null only when one is missing.
// For a reader that has the two values and no column of variation: a score card or an output in table mode.
export function variationBetween(value, previous, format = 'ratio') {
  const current = finite(value);
  const before = finite(previous);
  if (current === null || before === null) {
    return null;
  }
  if (format === 'absolute') {
    return current - before;
  }
  return before === 0 ? null : (current - before) / Math.abs(before);
}

// The variation of `measure` in a row of an answer: { value, format }, with format "ratio" or "absolute" (the
// `variation` attribute of the tag, `attr`, wins over the column's). The column of role variation, when the answer
// has one, is shown as it is: it may be computed on another base than the previous value (a like-for-like
// comparison), so it is never recomputed. Without it, the variation is computed from the column of role previous.
export function readVariation(row, answer, measure, { attr } = {}) {
  const format = variationFormat(answer, measure, attr);
  if (!row) {
    return { value: null, format };
  }
  const column = variationColumn(answer, measure);
  if (column) {
    return { value: finite(row[column]), format };
  }
  const previous = previousColumn(answer, measure);
  return { value: previous ? variationBetween(row[measure], row[previous], format) : null, format };
}

// A variation for display, with its sign. A ratio: "+6.7%" ("+6,7 %" in French). Absolute, on a measure of format
// pct: in points, the value x 100 with one decimal, "+2.0 pts". Absolute, on another format: the value in the format
// of the measure, "+3", "+€1,200". "—" for no value.
export function formatVariation({ value, format } = {}, measureFormat, { locale } = {}) {
  const number = finite(value);
  if (number === null) {
    return '—';
  }
  const at = locale || pageLocale();
  if (format !== 'absolute') {
    return numberFormat(at, { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(number);
  }
  if (measureFormat === 'pct') {
    const points = numberFormat(at, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(number * 100);
    return `${points} ${msg('variation.points', {}, at)}`;
  }
  return numberFormat(at, { ...numberOptions(measureFormat, number, false, false), signDisplay: 'exceptZero' }).format(number);
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

export function slugify(text) {
  return text.replace(/[^\w ]+/g, '').replace(' ', '_');
}

export function titleify(text) {
  return text.replace(/[^\w ]+/g, ' ').toLowerCase().split(' ').map((word) => word.charAt(0).toUpperCase() + word.substring(1)).join(' ');
}
