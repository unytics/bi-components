// The charts of a Teams card, as JSON: the colours of the theme, bars of several series on one scale, a long
// x axis with a few labels, the unit of the values on the y axis
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { teamsCard, TEAMS_COLORS, axisLabels } from '../src/outputs/teams.js';
import { renderOutputs } from '../src/outputs/index.js';

const card = (block) => teamsCard({ title: 'Sales', lang: 'en', locale: 'en', blocks: [{ type: 'chart', alt: 'A chart', title: null, ...block }] }).body[1];
const COUNTRIES = ['France', 'Germany'];
const CHANNELS = [
  { name: 'Store', kind: 'main', values: [272000.4, 150321.25], format: 'eur' },
  { name: 'Web', kind: 'main', values: [180000, 90000.5], format: 'eur' },
  { name: 'Marketplace', kind: 'main', values: [72727.4, 40000], format: 'eur' },
];

test('Teams: stacked horizontal bars by value stay horizontal: the totals on one scale, then the split, a line per row', () => {
  const body = teamsCard({ title: 'Sales', lang: 'en', locale: 'en', blocks: [{ type: 'chart', alt: 'A chart', title: 'Revenue by country', categoryLabel: 'Country', tag: 'bar-chart', horizontal: true, stacked: 'value', categories: COUNTRIES, series: CHANNELS, format: 'eur' }] }).body;
  const { fallback, ...chart } = body[1];
  assert.deepEqual(chart, {
    type: 'Chart.HorizontalBar',
    title: 'Revenue by country',
    yAxisTitle: 'Total (€)',
    color: 'categoricalTeal',
    data: [{ x: 'France', y: 524728 }, { x: 'Germany', y: 280322 }],
  });
  assert.equal(fallback.text, 'A chart');
  assert.deepEqual(body[2], { type: 'FactSet', spacing: 'Small', facts: [
    { title: 'France', value: 'Store €272,000 · Web €180,000 · Marketplace €72,727 · Total €524,728' },
    { title: 'Germany', value: 'Store €150,321 · Web €90,001 · Marketplace €40,000 · Total €280,322' },
  ] });
});

test('Teams: horizontal bars side by side stay horizontal: the first series on one scale, then every series, a line per row', () => {
  const body = teamsCard({ title: 'Sales', lang: 'en', locale: 'en', blocks: [{ type: 'chart', alt: 'A chart', title: null, tag: 'bar-chart', horizontal: true, stacked: null, categories: COUNTRIES, series: CHANNELS.slice(0, 2), format: 'eur' }] }).body;
  assert.equal(body[1].type, 'Chart.HorizontalBar');
  assert.equal(body[1].yAxisTitle, 'Store (€)');
  assert.deepEqual(body[1].data.map((point) => point.y), [272000, 150321]);
  assert.equal(body[2].facts[0].value, 'Store €272,000 · Web €180,000');
});

test('Teams: vertical stacked bars stay vertical, on one scale, in the colours of the theme', () => {
  const chart = card({ tag: 'bar-chart', horizontal: false, stacked: 'value', categories: COUNTRIES, series: CHANNELS, format: 'eur' });
  assert.equal(chart.type, 'Chart.VerticalBar.Grouped');
  assert.equal(chart.stacked, true);
  assert.deepEqual(chart.data.map((series) => series.color), ['categoricalTeal', 'divergingGray', 'categoricalMarigold']);
});

test('Teams: one series of horizontal bars is a horizontal bar chart on one scale', () => {
  const chart = card({ tag: 'bar-chart', horizontal: true, categories: COUNTRIES, series: CHANNELS.slice(0, 1), format: 'eur' });
  assert.equal(chart.type, 'Chart.HorizontalBar');
  assert.equal(chart.displayMode, undefined);  // AbsoluteWithAxis, the default
  assert.equal(chart.color, 'categoricalTeal');
});

test('Teams: shares of 100% keep the stacked horizontal bars of Teams, each part in its colour', () => {
  const chart = card({ tag: 'bar-chart', horizontal: true, stacked: 'percent', categories: COUNTRIES, series: CHANNELS.slice(0, 2), format: 'eur' });
  assert.equal(chart.type, 'Chart.HorizontalBar.Stacked');
  assert.deepEqual(chart.data[0], { title: 'France', data: [{ legend: 'Store', value: 272000, color: 'categoricalTeal' }, { legend: 'Web', value: 180000, color: 'divergingGray' }] });
});

test('Teams: a long time series gives its days as ISO dates (a time axis in Teams), and the unit of its measure', () => {
  const days = Array.from({ length: 100 }, (_, index) => new Date(Date.UTC(2024, 11, 2 + 7 * index)).toISOString().slice(0, 10));
  const chart = card({ tag: 'line-chart', categories: days.map((day) => `label ${day}`), days, series: [{ name: 'Revenue', kind: 'main', values: days.map((_, index) => 1000 + index), format: 'eur' }] });
  assert.equal(chart.type, 'Chart.Line');
  assert.equal(chart.yAxisTitle, 'Revenue (€)');
  assert.equal(chart.data[0].color, 'categoricalTeal');
  assert.deepEqual(chart.data[0].values.slice(0, 2), [{ x: '2024-12-02', y: 1000 }, { x: '2024-12-09', y: 1001 }]);
  assert.equal(chart.data[0].values.length, 100);
  // A short one, or one of categories, keeps its labels
  assert.deepEqual(axisLabels(['2 Dec 2024', '9 Dec 2024'], ['2024-12-02', '2024-12-09']), ['2 Dec 2024', '9 Dec 2024']);
  assert.deepEqual(axisLabels(Array.from({ length: 20 }, (_, index) => `C${index}`)).at(-1), 'C19');
});

test('Teams: a pie gives each slice the colour of its rank; only named colours of Teams', () => {
  const chart = card({ tag: 'pie-chart', categories: ['Store', 'Web', 'Marketplace'], series: [{ name: 'Revenue', kind: 'main', values: [3, 2, 0], format: 'eur' }] });
  assert.deepEqual(chart.data.map((item) => item.color), ['categoricalTeal', 'divergingGray']);
  const allowed = new Set(['good', 'warning', 'attention', 'neutral', ...['Red', 'Purple', 'Lavender', 'Blue', 'LightBlue', 'Teal', 'Green', 'Lime', 'Marigold'].map((name) => `categorical${name}`),
    ...Array.from({ length: 8 }, (_, index) => `sequential${index + 1}`), ...['Blue', 'LightBlue', 'Cyan', 'Teal', 'Yellow', 'Peach', 'LightRed', 'Red', 'Maroon', 'Gray'].map((name) => `diverging${name}`)]);
  assert.ok(TEAMS_COLORS.every((color) => allowed.has(color)));
});

test('Teams: the line by day of tests/fixtures/outputs/every.html gives its days as ISO dates, in the colours of the theme', async () => {
  const html = readFileSync(new URL('fixtures/outputs/every.html', import.meta.url), 'utf8').replace('include="#figures, #bars, #grouped, #pie, #table"', 'include="#line"');
  const answers = JSON.parse(readFileSync(new URL('fixtures/outputs/every.answers.json', import.meta.url), 'utf8'));
  const { files } = await renderOutputs(html, answers, { now: new Date('2026-12-01T08:00:00Z'), outputs: ['teams'] });
  const card = JSON.parse(new TextDecoder().decode(files.find((one) => one.name === 'teams.json').bytes));
  const line = card.body.find((element) => element.type === 'Chart.Line');
  assert.deepEqual(line.data.map((series) => series.color), ['categoricalTeal', 'divergingGray']);
  assert.ok(line.data[0].values.length > 12);
  assert.ok(line.data[0].values.every((point) => /^\d{4}-\d{2}-\d{2}$/.test(point.x)));
});
