import test from 'node:test';
import assert from 'node:assert/strict';
import { describeChart } from '../src/describe.js';
// The name of a chart comes from its definition: the page registers those it draws, here every declaration
import '../src/components/declarations.js';
import { columnLabel } from '../src/format.js';

const plain = (text) => text.replace(/[  ]/g, ' ');
const COUNTRIES = [
  { country: 'France', revenue: 4500 },
  { country: 'Spain', revenue: 1200 },
  { country: 'Germany', revenue: 3000 },
];
const MONTHS = [
  { month: '2026-01-01', orders: 120 },
  { month: '2026-02-01', orders: 90 },
  { month: '2026-03-01', orders: 150 },
];

test('describeChart: a bar chart, its measure by its dimension, its extremes and its total', () => {
  const text = describeChart({
    tag: 'bar-chart',
    measures: [{ key: 'revenue', label: 'Revenue', format: 'usd' }],
    dimensions: ['country'],
    dimensionLabel: 'Country',
    rows: COUNTRIES,
  });
  assert.equal(text, 'Bar chart, Revenue by Country. 3 points. Revenue: lowest $1,200 (Spain), highest $4,500 (France), total $8,700.');
});

test('describeChart: a time series gives its first and last values; a title comes first', () => {
  const text = describeChart({
    tag: 'line-chart',
    title: 'Orders per month',
    measures: [{ key: 'orders', label: 'Orders', format: 'int' }],
    dimensions: ['month'],
    dimensionLabel: 'month',
    rows: MONTHS,
    time: true,
  });
  assert.equal(text, 'Line chart: Orders per month, Orders by month. 3 points. Orders: first 120 (2026-01-01), last 150 (2026-03-01), lowest 90 (2026-02-01), highest 150 (2026-03-01).');
});

test('describeChart: in French, numbers in the French way', () => {
  const text = plain(describeChart({
    tag: 'pie-chart',
    measures: [{ key: 'revenue', label: 'Chiffre d\'affaires', format: 'eur' }],
    dimensions: ['country'],
    dimensionLabel: 'Pays',
    rows: COUNTRIES,
    lang: 'fr',
  }));
  assert.equal(text, 'Graphique en secteurs, Chiffre d\'affaires par Pays. 3 points. Chiffre d\'affaires : minimum 1 200 € (Spain), maximum 4 500 € (France), total 8 700 €.');
});

test('describeChart: no total for a ratio, nor for a chart whose values do not add up; one point; no value', () => {
  const ratio = describeChart({ tag: 'bar-chart', measures: [{ key: 'rate', label: 'Rate', format: 'pct' }], dimensions: ['country'], dimensionLabel: 'Country', rows: [{ country: 'France', rate: 0.25 }] });
  assert.equal(ratio, 'Bar chart, Rate by Country. 1 point. Rate: lowest 25% (France), highest 25% (France).');
  const scatter = describeChart({ tag: 'scatter-chart', measures: [{ key: 'revenue', label: 'Revenue' }], dimensions: ['country'], rows: COUNTRIES });
  assert.doesNotMatch(scatter, /total/);
  assert.match(scatter, /^Scatter chart, Revenue\. 3 points\./);
  const unknown = describeChart({ tag: 'my-chart', measures: [{ key: 'x', label: 'X' }], dimensions: ['country'], rows: [{ country: 'France', x: null }] });
  assert.equal(unknown, 'Chart, X. 1 point.');
});

test('describeChart: two dimensions name a point together (a breakdown, a heatmap)', () => {
  const text = describeChart({
    tag: 'heatmap-chart',
    measures: [{ key: 'orders', label: 'Orders', format: 'int' }],
    dimensions: ['country', 'channel'],
    dimensionLabel: 'Country, Channel',
    rows: [{ country: 'France', channel: 'Web', orders: 12 }, { country: 'Spain', channel: 'Store', orders: 30 }],
  });
  assert.equal(text, 'Heatmap, Orders by Country, Channel. 2 points. Orders: lowest 12 (France · Web), highest 30 (Spain · Store).');
});

test('describeChart: a time series without a label is described by its grain, a label of the server wins', () => {
  const rows = [{ date: '2026-11-01', co2: 3 }, { date: '2026-11-02', co2: 5 }];
  const describe = (columns, grain, lang) => {
    const answer = { columns };
    const spec = { measures: ['co2'], date_granularity: grain };
    return plain(describeChart({
      tag: 'line-chart',
      measures: [{ key: 'co2', label: columnLabel(answer, 'co2') }],
      dimensions: ['date'],
      dimensionLabel: columnLabel(answer, 'date', { spec, lang, lower: true }),
      rows,
      time: true,
      lang,
    }));
  };
  const unlabelled = [{ name: 'date' }, { name: 'co2', label: 'CO2' }];
  assert.match(describe(unlabelled, 'day', 'en'), /^Line chart, CO2 by day\. 2 points\./);
  assert.match(describe(unlabelled, 'day', 'fr'), /^Graphique en courbes, CO2 par jour\. 2 points\./);
  assert.match(describe(unlabelled, 'month', 'en'), /^Line chart, CO2 by month\./);
  assert.match(describe(unlabelled, 'month', 'fr'), /^Graphique en courbes, CO2 par mois\./);
  const labelled = [{ name: 'date', label: 'Sale day' }, { name: 'co2', label: 'CO2' }];
  assert.match(describe(labelled, 'day', 'en'), /^Line chart, CO2 by Sale day\./);
  assert.match(describe(labelled, 'day', 'fr'), /^Graphique en courbes, CO2 par Sale day\./);
});

test('describeChart: the name of a chart comes from its definition, in the language of the chart; describe.<tag> of the dictionary wins', async () => {
  const { setMessages } = await import('../src/i18n.js');
  const options = { tag: 'line-chart', measures: [{ key: 'r', label: 'R' }], dimensions: ['c'], dimensionLabel: 'C', rows: [{ c: 'a', r: 1 }] };
  assert.match(describeChart({ ...options, lang: 'fr-CA' }), /^Graphique en courbes, /);
  setMessages('de', { 'describe.line-chart': 'Liniendiagramm' });
  assert.match(describeChart({ ...options, lang: 'de' }), /^Liniendiagramm, /);
  assert.match(describeChart({ ...options, lang: 'en' }), /^Line chart, /);
});
