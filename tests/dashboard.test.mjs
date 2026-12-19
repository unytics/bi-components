import test from 'node:test';
import assert from 'node:assert/strict';
import { createDashboard } from '../src/dashboard.js';
import { formatValue, formatVariation, parseFormat, parseFormats, parseRule, readVariation, ruleOf, splitRules } from '../src/format.js';
import { columnsFor } from '../src/answer.js';

function setup() {
  const sent = [];
  const queries = [];
  const { dashboard, sync } = createDashboard({
    query: async (spec, options) => {
      queries.push({ spec, options });
      // (a query by its name has no names the answer must describe)
      return { contract: 2, columns: typeof spec === 'string' ? [] : columnsFor(spec), rows: [], meta: {} };
    },
    onLocalChange: (state) => sent.push(state),
  });
  const changes = [];
  dashboard.subscribe((change) => changes.push(change.type));
  return { dashboard, sync, sent, queries, changes };
}

test('toggle: simple click selects, clicks again to unselect', () => {
  const { dashboard, changes } = setup();
  dashboard.filters.toggle('region', 'Bretagne');
  assert.equal(dashboard.filters.get('region'), 'Bretagne');
  dashboard.filters.toggle('region', 'Occitanie');
  assert.equal(dashboard.filters.get('region'), 'Occitanie');
  dashboard.filters.toggle('region', 'Occitanie');
  assert.equal(dashboard.filters.get('region'), undefined);
  assert.deepEqual(changes, ['filters', 'filters', 'filters']);
});

test('toggle with multi (Ctrl / Cmd + click) builds a list', () => {
  const { dashboard } = setup();
  dashboard.filters.toggle('region', 'Bretagne', { multi: true });
  assert.equal(dashboard.filters.get('region'), 'Bretagne');
  dashboard.filters.toggle('region', 'Occitanie', { multi: true });
  assert.deepEqual(dashboard.filters.get('region'), ['Bretagne', 'Occitanie']);
  dashboard.filters.toggle('region', 'Bretagne', { multi: true });
  assert.equal(dashboard.filters.get('region'), 'Occitanie');
  dashboard.filters.toggle('region', 'Occitanie', { multi: true });
  assert.deepEqual(dashboard.filters.getAll(), {});
  // A simple click on one value of a multi-selection keeps only that value
  dashboard.filters.set('region', ['Bretagne', 'Occitanie']);
  dashboard.filters.toggle('region', 'Bretagne');
  assert.equal(dashboard.filters.get('region'), 'Bretagne');
});

test('a condition is a filter; an empty one is no filter; a click replaces it', () => {
  const { dashboard, sent } = setup();
  dashboard.filters.set('amount', { between: [10, 100] });
  dashboard.filters.set('name', { contains: 'dup' });
  assert.deepEqual(dashboard.filters.getAll(), { amount: { between: [10, 100] }, name: { contains: 'dup' } });
  assert.deepEqual(sent.at(-1).filters, { amount: { between: [10, 100] }, name: { contains: 'dup' } });
  for (const empty of [{ contains: '' }, { between: [null, null] }]) {
    dashboard.filters.set('name', { contains: 'x' });
    dashboard.filters.set('name', empty);
    assert.equal(dashboard.filters.get('name'), undefined, JSON.stringify(empty));
  }
  dashboard.filters.toggle('amount', 20);
  assert.equal(dashboard.filters.get('amount'), 20);
  dashboard.filters.set('amount', { between: [10, 100] });
  dashboard.filters.toggle('amount', 20, { multi: true });
  assert.equal(dashboard.filters.get('amount'), 20);
});

test('required: missing() lists the filters with no value; each owner counts once; release stops it', () => {
  const { dashboard, changes } = setup();
  const a = {}, b = {};
  const releaseA = dashboard.filters.require('country', 'Country', a);
  const releaseB = dashboard.filters.require('country', 'Pays', b);
  dashboard.filters.require('period', null, {});
  assert.deepEqual(dashboard.filters.missing(), [{ key: 'country', label: 'Country' }, { key: 'period', label: null }]);
  assert.deepEqual(changes, ['filters', 'filters'], 'the second owner of country changes nothing');
  dashboard.filters.set('country', 'France');
  dashboard.filters.setDateRange(['2026-01-01', '2026-01-31']);
  assert.deepEqual(dashboard.filters.missing(), []);
  dashboard.filters.clear('country');
  releaseA();
  releaseA();
  assert.deepEqual(dashboard.filters.missing(), [{ key: 'country', label: 'Pays' }]);
  changes.length = 0;
  releaseB();
  assert.deepEqual(dashboard.filters.missing(), []);
  assert.deepEqual(changes, ['filters']);
});

test('set / clear / date range / options notify subscribers and the connector', () => {
  const { dashboard, sent, changes } = setup();
  dashboard.filters.set('channel', 'Web');
  dashboard.filters.setDateRange(['2026-01-01', '2026-11-30']);
  dashboard.filters.setOption('show_forecast', true);
  assert.deepEqual(sent.at(-1), { filters: { channel: 'Web' }, dateRange: ['2026-01-01', '2026-11-30'], options: { show_forecast: true }, view: {} });
  dashboard.filters.set('channel', null);
  dashboard.filters.clear();
  dashboard.filters.setDateRange(null);
  assert.deepEqual(dashboard.filters.getAll(), {});
  assert.equal(dashboard.filters.getDateRange(), null);
  assert.deepEqual(dashboard.filters.getOptions(), { show_forecast: true });
  assert.deepEqual(changes, ['filters', 'dateRange', 'options', 'filters', 'filters', 'dateRange']);
});

test('getters return copies', () => {
  const { dashboard } = setup();
  dashboard.filters.set('region', ['a', 'b']);
  dashboard.filters.getAll().region.push('c');
  dashboard.filters.get('region').push('c');
  assert.deepEqual(dashboard.filters.get('region'), ['a', 'b']);
  assert.throws(() => {
    'use strict';
    dashboard.variables.x = 1;
  });
});

test('sync (state pushed by the Host) notifies only what changed and is not echoed back', () => {
  const { dashboard, sync, sent, changes } = setup();
  sync({ filters: { region: 'Bretagne' }, dateRange: null, options: {}, variables: { profile: 'idf' }, theme: { mode: 'dark' } });
  assert.deepEqual(changes, ['filters', 'variables', 'theme']);
  assert.equal(dashboard.theme.mode, 'dark');
  assert.ok(dashboard.theme.palette.length > 0);
  assert.equal(dashboard.variables.profile, 'idf');
  sync({ filters: { region: 'Bretagne' }, theme: { mode: 'dark' } });
  assert.equal(changes.length, 3);
  assert.equal(sent.length, 0);
});

test('query fills the global filters and date range for custom scripts', async () => {
  const { dashboard, queries } = setup();
  dashboard.filters.set('region', 'Bretagne');
  dashboard.filters.setDateRange(['2026-01-01', '2026-01-31']);
  await dashboard.query({ measures: ['revenue'] });
  await dashboard.query({ table: 't', measures: ['count(*)'], filters: {}, date_range: null });
  await dashboard.query('top_days');
  assert.deepEqual(queries[0].spec, { measures: ['revenue'], contract: 2, mode: 'semantic', filters: { region: 'Bretagne' }, date_range: ['2026-01-01', '2026-01-31'] });
  assert.equal(queries[0].options.timeoutMs, 30000);
  assert.deepEqual(queries[1].spec, { table: 't', measures: ['count(*)'], contract: 2, mode: 'table', filters: {}, date_range: null });
  assert.equal(queries[2].spec, 'top_days');  // a name: the connector writes the query, with its contract
});

test('an answer of another contract, or of none, is not read: the component shows why', async () => {
  const answers = [{ contract: 2, columns: [{ name: 'a' }], rows: [{ a: 1 }], meta: {} }, { contract: 1, rows: [], meta: {} }, { rows: [], meta: {} }, { contract: '2', rows: [] }];
  const seen = [];
  const { dashboard } = createDashboard({ query: async (spec) => (seen.push(spec), answers.shift()) });
  assert.deepEqual((await dashboard.query({ measures: ['a'] })).rows, [{ a: 1 }]);
  const message = (got) => `The engine answered contract ${got}, this page reads contract 2: update the engine or the version of BI Components on the page.`;
  await assert.rejects(dashboard.query({ measures: ['b'] }), { message: message('1') });
  await assert.rejects(dashboard.query({ measures: ['c'] }), { message: message('none') });
  await assert.rejects(dashboard.query({ measures: ['d'] }), { message: message('"2"') });
  // A script that names a contract keeps it: the engine refuses it, never a silent guess
  dashboard.query({ contract: 1, measures: ['e'] }).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve));
  assert.deepEqual(seen.map((spec) => spec.contract), [2, 2, 2, 2, 1]);
  // In French too
  const { msg } = await import('../src/i18n.js');
  assert.equal(msg('error.contract', { got: 2, contract: 1 }, 'fr'), 'Le moteur a répondu le contrat 2, cette page lit le contrat 1 : mettez à jour le moteur ou la version de BI Components de la page.');
});

test('query checks each answer against its query: columns that describe its rows, never the meta of contract 1', async () => {
  const answers = [
    { contract: 2, rows: [{ revenue: 1 }], meta: {} },
    { contract: 2, columns: [{ name: 'revenue' }], rows: [], meta: { formats: { revenue: 'eur' } } },
    { contract: 2, columns: [{ name: 'country' }], rows: [], meta: {} },
    { contract: 2, columns: [{ name: 'revenue', label: 'Revenue', format: 'eur' }], rows: [{ revenue: 1 }], meta: { sql: 'select 1' } },
  ];
  const { dashboard } = createDashboard({ query: async () => answers.shift() });
  await assert.rejects(dashboard.query({ measures: ['revenue'] }), { message: /^The answer has no columns: contract 2 describes each column of the rows in "columns"/ });
  await assert.rejects(dashboard.query({ measures: ['revenue'] }), { message: 'meta.formats is contract 1: write it as "format" on the column revenue (contract 2).' });
  await assert.rejects(dashboard.query({ measures: ['revenue'] }), { message: 'The answer does not describe revenue in "columns": each name of the query has a column.' });
  // An answer that describes its rows keeps its contract, its columns and its meta
  const answer = await dashboard.query({ measures: ['revenue'] });
  assert.deepEqual(answer, { contract: 2, columns: [{ name: 'revenue', label: 'Revenue', format: 'eur' }], rows: [{ revenue: 1 }], meta: { sql: 'select 1' } });
  // A script reads the label and the format of a column there, never the structure of the answer
  assert.equal(dashboard.labelOf(answer, 'revenue'), 'Revenue');
  assert.equal(dashboard.labelOf(answer, 'orders'), 'orders');
  assert.equal(dashboard.formatOf(answer, 'revenue'), 'eur');
  assert.equal(dashboard.formatOf(answer, 'revenue', 'usd'), 'usd');
  assert.equal(dashboard.formatOf(answer, 'orders'), null);
});

test('identical queries of two components are sent once; a shared query dropped for its sender is sent again for the other', async () => {
  const sent = [];
  const pending = [];
  const { dashboard } = createDashboard({
    query: (spec, options) => {
      sent.push(options.key);
      return new Promise((resolve, reject) => pending.push({ resolve, reject }));
    },
  });
  const spec = { measure: 'revenue', measures: ['revenue'] };
  const card = dashboard.query(spec, { key: 'card' });
  const value = dashboard.query(spec, { key: 'value' });
  await new Promise((resolve) => setTimeout(resolve));
  assert.deepEqual(sent, ['card']);
  pending[0].resolve({ contract: 2, columns: [{ name: 'revenue' }], rows: [{ revenue: 1 }], meta: {} });
  const [a, b] = await Promise.all([card, value]);
  assert.deepEqual(a.rows, b.rows);
  assert.notEqual(a.rows, b.rows, 'each its own copy');
  // The same component asks again: its own query, not the one in flight
  dashboard.query(spec, { key: 'card' }).catch(() => {});
  dashboard.query(spec, { key: 'card' }).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve));
  assert.deepEqual(sent, ['card', 'card', 'card']);
  // Dropped for its sender (a newer query of that key): the other component gets its answer anyway
  const shared = dashboard.query(spec, { key: 'value' });
  await new Promise((resolve) => setTimeout(resolve));
  pending[2].reject(Object.assign(new Error('replaced'), { name: 'AbortError' }));
  await new Promise((resolve) => setTimeout(resolve));
  assert.deepEqual(sent, ['card', 'card', 'card', 'value']);
  pending[3].resolve({ contract: 2, columns: [{ name: 'revenue' }], rows: [{ revenue: 2 }], meta: {} });
  assert.deepEqual((await shared).rows, [{ revenue: 2 }]);
});

test('formats', () => {
  const nbsp = (text) => text.replace(/[\u00a0\u202f]/g, ' ');
  // English by default
  assert.equal(formatValue(1234567.8, 'eur'), '€1,234,568');
  assert.equal(formatValue(245.5, 'eur'), '€245.50');
  assert.equal(formatValue(0.5812, 'pct'), '58.1%');
  assert.equal(formatValue(1234.4, 'int'), '1,234');
  assert.equal(formatValue(12.3, 'dec'), '12.30');
  assert.equal(formatValue(1234567), '1,234,567');
  assert.equal(formatValue(null, 'eur'), '—');
  assert.equal(formatVariation({ value: 0.042, format: 'ratio' }), '+4.2%');
  // Another locale: `variables.locale`
  globalThis.dashboard = { variables: { locale: 'fr-FR' } };
  try {
    assert.equal(nbsp(formatValue(1234567.8, 'eur')), '1 234 568 €');
    assert.equal(nbsp(formatValue(0.5812, 'pct')), '58,1 %');
    assert.equal(nbsp(formatVariation({ value: -0.018, format: 'ratio' })), '-1,8 %');
    assert.equal(nbsp(formatVariation({ value: 0.02, format: 'absolute' }, 'pct')), '+2,0 pts');
  }
  finally {
    delete globalThis.dashboard;
  }
  assert.deepEqual(parseFormats('revenue:eur, margin_rate:pct'), { revenue: 'eur', margin_rate: 'pct' });
  const compared = { columns: [{ name: 'ca' }, { name: 'ca_prev', role: 'previous', of: 'ca' }, { name: 'ca_variation', role: 'variation', of: 'ca' }] };
  assert.equal(readVariation({ ca: 110, ca_prev: 100 }, { columns: compared.columns.slice(0, 2) }, 'ca').value, 0.1);
  assert.equal(readVariation({ ca: 110, ca_prev: 100, ca_variation: -0.2 }, compared, 'ca').value, -0.2);
  assert.equal(readVariation({ ca: 110 }, { columns: [{ name: 'ca' }] }, 'ca').value, null);
});

test('parseFormat: a number format and how to draw it, per column, in any order', () => {
  const plain = { rules: [], width: null, sparkline: false };
  assert.deepEqual(parseFormat('Revenue:eur:bar, Price:heatmap, Growth:delta:pct, Orders:int').entries, [
    { column: 'Revenue', format: 'eur', draw: ['bar'], cell: 'bar', ...plain },
    { column: 'Price', format: null, draw: ['heatmap'], cell: 'heatmap', ...plain },
    { column: 'Growth', format: 'pct', draw: ['delta'], cell: 'delta', ...plain },
    { column: 'Orders', format: 'int', draw: [], cell: null, ...plain },
  ]);
  // On a chart: line and right, in any order, after the number format
  assert.deepEqual(parseFormat('margin_rate:pct:line:right, orders:right:int').entries, [
    { column: 'margin_rate', format: 'pct', draw: ['right', 'line'], cell: null, ...plain },
    { column: 'orders', format: 'int', draw: ['right'], cell: null, ...plain },
  ]);
  // A part without ":" is the format of every measure; a column without a format is left out
  assert.deepEqual(parseFormat('eur, margin_rate:pct'), { shared: 'eur', entries: [{ column: 'margin_rate', format: 'pct', draw: [], cell: null, ...plain }] });
  assert.deepEqual(parseFormat(':eur'), { shared: null, entries: [] });
  assert.deepEqual(parseFormat(null), { shared: null, entries: [] });
  assert.deepEqual(parseFormats('Revenue:eur:bar, Price:heatmap'), { Revenue: 'eur' });
});

test('parseFormat: rules, widths and sparkline in a table', () => {
  const rule = (level, operator, value) => ({ level, operator, value, word: `${level}${operator}${value}`, valid: true });
  const [store, revenue, rate] = parseFormat('store:14em, Revenue:eur:bar:sparkline, Margin_rate:pct:bad<0.1:warn<0.2:good>=0.3').entries;
  assert.deepEqual(store, { column: 'store', format: null, draw: [], cell: null, rules: [], width: '14em', sparkline: false });
  // sparkline goes with another cell format: the cell keeps its bar
  assert.deepEqual(revenue, { column: 'Revenue', format: 'eur', draw: ['sparkline', 'bar'], cell: 'bar', rules: [], width: null, sparkline: true });
  // The rules keep the order they are written in: the first that matches wins
  assert.deepEqual(rate.rules, [rule('bad', '<', 0.1), rule('warn', '<', 0.2), rule('good', '>=', 0.3)]);
  assert.equal(rate.format, 'pct');
  // In any order, and with a width in %
  assert.deepEqual(parseFormat('x:good>1:25%:int').entries[0], { column: 'x', format: 'int', draw: [], cell: null, rules: [rule('good', '>', 1)], width: '25%', sparkline: false });
  // A rule word that is wrong is still a rule, never a number format: it never matches, the validator reports it
  const [wrong] = parseFormat('x:pct:bad<ten').entries;
  assert.equal(wrong.format, 'pct');
  assert.deepEqual(wrong.rules.map((one) => [one.level, one.valid]), [['bad', false]]);
  assert.equal(parseRule('great>1').valid, false);
  assert.equal(parseRule('bad<').valid, false);
  assert.equal(parseRule('pct'), null);
  assert.equal(parseRule('#,##0'), null);
  // A width with another unit is not a width: the validator reports it as a format
  assert.equal(parseFormat('store:14pt').entries[0].format, '14pt');
});

test('ruleOf: the first rule a raw value matches', () => {
  const { rules } = parseFormat('r:bad<0.1:warn<0.2:good>=0.3').entries[0];
  assert.equal(ruleOf(0.05, rules), 'bad');
  assert.equal(ruleOf(0.1, rules), 'warn');  // not bad: 0.1 is not below 0.1
  assert.equal(ruleOf(0.25, rules), null);
  assert.equal(ruleOf(0.3, rules), 'good');
  assert.equal(ruleOf(-3, rules), 'bad');
  assert.equal(ruleOf(5n, parseFormat('r:good=5').entries[0].rules), 'good');
  for (const value of [null, undefined, '0.05', NaN, Infinity]) {
    assert.equal(ruleOf(value, rules), null);
  }
  assert.equal(ruleOf(0, []), null);
  assert.equal(ruleOf(0, parseFormat('r:bad<ten').entries[0].rules), null);
  assert.equal(ruleOf(1, parseFormat('r:bad<=1:good>=1').entries[0].rules), 'bad');
});

test('splitRules: the format of a key figure and its trailing rules', () => {
  assert.deepEqual(splitRules('pct:bad<0.1:good>=0.3').format, 'pct');
  assert.deepEqual(splitRules('pct:bad<0.1:good>=0.3').rules.map((one) => one.word), ['bad<0.1', 'good>=0.3']);
  // A spreadsheet pattern with a colon stays whole
  assert.deepEqual(splitRules('h:mm'), { format: 'h:mm', rules: [] });
  assert.deepEqual(splitRules('[h]:mm:warn>8').format, '[h]:mm');
  assert.deepEqual(splitRules('[<1000]0:bad<0').format, '[<1000]0');
  assert.deepEqual(splitRules('eur'), { format: 'eur', rules: [] });
  assert.deepEqual(splitRules(null), { format: null, rules: [] });
  // Rules alone: no format
  assert.deepEqual(splitRules(':bad<0').format, null);
  assert.deepEqual(splitRules('bad<0').format, null);
  assert.deepEqual(splitRules('bad<0').rules.map((one) => one.word), ['bad<0']);
});
