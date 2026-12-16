import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CURRENCIES, currencyOf, currencyProblem, formatDelta, formatValue, isNumberFormat, parseFormat, splitRules } from '../src/format.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/formats.json', import.meta.url), 'utf8'));
// The spaces of French numbers: narrow no-break space (thousands, before %), no-break space (before €)
const plain = (text) => text.replace(/[  ]/g, ' ');

test('currencies: the list of the fixture, which the Python package checks too', () => {
  assert.deepEqual([...CURRENCIES].sort(), [...fixture.currencies].sort());
  // Every currency is one the runtime knows: none is formatted as a plain number
  for (const code of CURRENCIES) {
    assert.equal(new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().currency, code);
  }
});

test('currencyOf: a code (any case), or currency:CODE; null for anything else', () => {
  for (const [format, code] of [['usd', 'USD'], ['USD', 'USD'], ['eur', 'EUR'], ['currency:USD', 'USD'], ['currency:gbp', 'GBP'], ['Currency : jpy', 'JPY'], [' chf ', 'CHF']]) {
    assert.equal(currencyOf(format), code, format);
  }
  for (const format of ['pct', 'int', 'dec', 'currency:XYZ', 'currency:', 'currency', 'xyz', 'dollar', '', null, undefined, '#,##0']) {
    assert.equal(currencyOf(format), null, String(format));
  }
  assert.equal(currencyProblem('currency:XYZ'), '"XYZ" is not a currency code of ISO 4217 (USD, EUR, GBP, JPY...)');
  assert.equal(currencyProblem('currency'), 'currency needs its code: currency:USD');
  assert.equal(currencyProblem('currency:usd'), null);
  assert.equal(currencyProblem('pct'), null);
  assert.ok(isNumberFormat('gbp') && isNumberFormat('pct') && !isNumberFormat('euro'));
});

test('formatValue: a currency in the locale of the page or of the component, cents below 1,000, compact', () => {
  const cases = [
    [1234.5, 'usd', {}, '$1,235'],
    [12.5, 'usd', {}, '$12.50'],
    [12.5, 'currency:USD', {}, '$12.50'],
    [1234.5, 'eur', {}, '€1,235'],
    [12.5, 'eur', {}, '€12.50'],
    [1234567, 'usd', { compact: true }, '$1.2M'],
    [1234567, 'eur', { compact: true }, '€1.2M'],
    [12.5, 'jpy', {}, '¥13'],
    [1234.5, 'gbp', { locale: 'en-GB' }, '£1,235'],
    [1234.5, 'eur', { locale: 'fr' }, '1 235 €'],
    [12.5, 'usd', { locale: 'fr' }, '12,50 $US'],
    [1234567, 'eur', { locale: 'fr', compact: true }, '1,2 M €'],
    [0.123, 'pct', { locale: 'fr' }, '12,3 %'],
    [1234567, undefined, { locale: 'fr' }, '1 234 567'],
    [1234567, undefined, {}, '1,234,567'],
    [1234.567, 'dec', { locale: 'fr' }, '1 234,57'],
  ];
  for (const [value, format, options, expected] of cases) {
    assert.equal(plain(formatValue(value, format, options)), expected, `${value} ${format} ${JSON.stringify(options)}`);
  }
  // currency:XYZ is not a currency: the number as it is (the validator reports the format)
  assert.equal(formatValue(1234, 'currency:XYZ'), '1,234');
  // A locale the runtime cannot read: English rather than an error
  assert.equal(formatValue(1234, 'usd', { locale: 'not a locale!' }), '$1,234');
  assert.equal(plain(formatDelta(0.042, { locale: 'fr' })), '+4,2 %');
  assert.equal(formatDelta(-0.042), '-4.2%');
});

test('formatValue: the page decides when the component does not (variables.locale, then <html lang>)', () => {
  globalThis.document = { documentElement: { lang: 'fr' } };
  try {
    assert.equal(plain(formatValue(1234.5, 'eur')), '1 235 €');
    globalThis.dashboard = { variables: { locale: 'en-US' } };
    assert.equal(formatValue(1234.5, 'eur'), '€1,235');
  }
  finally {
    delete globalThis.document;
    delete globalThis.dashboard;
  }
});

test('parseFormat: currencies, short or with currency:, for every measure or one column', () => {
  assert.deepEqual(parseFormat('usd'), { shared: 'usd', entries: [] });
  assert.deepEqual(parseFormat('currency:USD'), { shared: 'currency:USD', entries: [] });
  assert.deepEqual(parseFormat(' currency : gbp '), { shared: 'currency : gbp', entries: [] });
  const [entry] = parseFormat('revenue:currency:USD:bar').entries;
  assert.deepEqual([entry.column, entry.format, entry.cell], ['revenue', 'currency:USD', 'bar']);
  const [short] = parseFormat('revenue:gbp:delta').entries;
  assert.deepEqual([short.column, short.format, short.cell], ['revenue', 'gbp', 'delta']);
  const both = parseFormat('currency:EUR, margin:pct:line').entries;
  assert.deepEqual(both.map((one) => [one.column, one.format]), [['margin', 'pct']]);
  assert.equal(parseFormat('currency:EUR, margin:pct:line').shared, 'currency:EUR');
  // A key figure: the rules after the currency
  assert.deepEqual(splitRules('currency:USD:bad<0').format, 'currency:USD');
});

test('measure formats of the fixture: the same as the Python package', async () => {
  const { loadMeasures } = await import('../src/connectors/measures_engine.js');
  const file = (format) => ({ contract: 1, table: 'orders', measures: [{ name: 'revenue', sql: 'sum(revenue)', format }] });
  for (const format of fixture.measure_formats.valid) {
    assert.doesNotThrow(() => loadMeasures(file(format)), format);
  }
  for (const format of fixture.measure_formats.invalid) {
    assert.throws(() => loadMeasures(file(format)), /is not eur, pct, int, dec, a currency/, format);
  }
});

test('spreadsheet patterns follow the separators of the language: 7,4 and 29 683 in French', async () => {
  const { localizeDigits } = await import('../src/format.js');
  assert.equal(localizeDigits('29,683', '#,##0', 'fr'), '29 683');
  assert.equal(localizeDigits('7.4', '0.0', 'fr-FR'), '7,4');
  assert.equal(localizeDigits('$1,234.5k', '$#,##0.0,"k"', 'de'), '$1.234,5k');
  assert.equal(localizeDigits('7.4', '0.0', 'en'), '7.4');
  // A date or a time keeps its dots
  assert.equal(localizeDigits('10.12.2026', 'dd.mm.yyyy', 'fr'), '10.12.2026');
  assert.equal(localizeDigits('1.5 h', '0.0 "h"', 'fr'), '1,5 h');
});

test('axis graduations keep the decimals that tell them apart: 2, 2,025, 2,05 (not 2, 2, 2,1)', async () => {
  const { formatValue, unitless } = await import('../src/format.js');
  const axis = (value, format) => formatValue(value, format, { compact: true, axis: true, locale: 'fr' });
  assert.deepEqual([2, 2.025, 2.05, 2.075, 2.1].map((value) => axis(value, 'dec')), ['2', '2,025', '2,05', '2,075', '2,1']);
  assert.deepEqual([0.12, 0.125, 0.13].map((value) => axis(value, 'pct')).map((text) => text.replace(/\s/g, ' ')), ['12 %', '12,5 %', '13 %']);
  assert.equal(axis(0.1 + 0.2), '0,3');
  assert.equal(axis(25000, 'int'), '25 k');
  // Elsewhere, as before
  assert.equal(formatValue(2.025, 'dec', { compact: true, locale: 'fr' }), '2');
  assert.equal(unitless('380'), '380px');
  assert.equal(unitless(' 12.5 '), '12.5px');
  assert.equal(unitless('380px'), null);
  assert.equal(unitless(''), null);
});

test('isDateText: a day, optionally followed by a time and a time zone; not a text that only starts like a day', async () => {
  const { isDateText } = await import('../src/format.js');
  for (const text of ['2026-03-15', '2026-03-15T13:45', '2026-03-15T13:45:30Z', '2026-03-15T13:45:30.123Z', '2026-03-15 13:45:30',
    '2026-03-15T13:45:30+02:00', '2026-03-15T13:45:30+0200', '2026-03-15T13:45:30-05', '2026-03-15 13:45:30.123456']) {
    assert.equal(isDateText(text), true, text);
  }
  for (const value of ['2026-01-01 promo', '2026-1-1', '20260101', '2026-03-15T', '2026-03-15T13', ' 2026-03-15', 20260101, null, undefined]) {
    assert.equal(isDateText(value), false, String(value));
  }
});

test('isDateColumn: every value there is a date text, nulls ignored; a column of nulls only is not one', async () => {
  const { isDateColumn } = await import('../src/format.js');
  assert.equal(isDateColumn(['2026-01-01', null, '2026-01-03']), true);
  assert.equal(isDateColumn(['2026-03-15T13:45:30.000Z', undefined]), true);
  assert.equal(isDateColumn([null, null]), false);
  assert.equal(isDateColumn(['2026-01-01', 'France']), false);
  assert.equal(isDateColumn(['2026-01-01 promo']), false);
  assert.equal(isDateColumn([]), false);
});
