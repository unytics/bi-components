import test from 'node:test';
import assert from 'node:assert/strict';
import { describeChart } from '../src/describe.js';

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
