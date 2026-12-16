// The variation a <score-card>, a <bi-value> and the "Δ" column of a <data-table> show, drawn in Node: the elements
// are made without a page (a few globals stand for it) and their drawing methods called on an answer.
// A column of role variation is authoritative: it is shown as it is, never recomputed from the previous value.
import test from 'node:test';
import assert from 'node:assert/strict';

const defined = {};
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { define: (name, element) => { defined[name] = element; }, get: (name) => defined[name], whenDefined: async () => {} };
globalThis.window ??= globalThis;
globalThis.document ??= { createElement: () => ({ setAttribute() {} }), querySelector: () => null, querySelectorAll: () => [], documentElement: { lang: 'en' }, addEventListener() {}, baseURI: 'http://localhost/' };
await import('../src/components/score_cards.js');
await import('../src/components/datatable.js');

// An element of a tag, with its attributes, that draws into a plain object
function element(tag, attributes = {}) {
  const made = Object.create(customElements.get(tag).prototype);
  made.getAttribute = (name) => attributes[name] ?? null;
  made.hasAttribute = (name) => Object.hasOwn(attributes, name);
  made.contentElement = { innerHTML: '', querySelector: () => null, replaceChildren(...nodes) { this.nodes = nodes; }, removeAttribute() {}, setAttribute() {} };
  made.dashboard = { filters: { get: () => undefined, getOptions: () => ({}) } };
  return made;
}

// The answer of a comparison, like-for-like: the value and the previous one of all the stores (+6.7 %), the
// variation of the stores open both years (+1.5 %)
const LIKE_FOR_LIKE = {
  contract: 2,
  columns: [
    { name: 'store' },
    { name: 'revenue', label: 'Revenue', format: 'eur' },
    { name: 'revenue_prev', role: 'previous', of: 'revenue' },
    { name: 'revenue_variation', role: 'variation', of: 'revenue' },
  ],
  rows: [{ store: 'Paris', revenue: 1067, revenue_prev: 1000, revenue_variation: 0.015 }],
  meta: {},
};

// A rate read in points: 30 % to 32 %
const RATE = {
  contract: 2,
  columns: [
    { name: 'store' },
    { name: 'placement_rate', label: 'Placement rate', format: 'pct', variation: 'absolute' },
    { name: 'placement_rate_prev', role: 'previous', of: 'placement_rate' },
  ],
  rows: [{ store: 'Paris', placement_rate: 0.32, placement_rate_prev: 0.30 }],
  meta: {},
};

const cardHtml = async (answer, measure, attributes = {}) => {
  const card = element('score-card', { compare: 'year', ...attributes });
  await card.generate_html({ ...answer, previous: null, trend: null }, { measures: [measure] });
  return card.contentElement.innerHTML;
};

const tableHtml = (answer, measure, attributes = {}) => {
  const table = element('data-table', { compare: 'year', ...attributes });
  table.generate_html(answer, { mode: 'semantic', dimensions: ['store'], measures: [measure] });
  return table.contentElement.innerHTML;
};

test('<score-card>: a column of variation is shown as it is, +1.5 %, not the +6.7 % of the previous value', async () => {
  const html = await cardHtml(LIKE_FOR_LIKE, 'revenue');
  assert.match(html, />\+1\.5%</);
  assert.doesNotMatch(html, /6\.7%/);
  assert.match(html, /<p class="title"[^>]*>Revenue</);
});

test('<data-table>: the "Δ" column shows the column of variation as it is', () => {
  const html = tableHtml(LIKE_FOR_LIKE, 'revenue');
  assert.match(html, /<th class="number">Δ<\/th>/);
  assert.match(html, /<td class="number up">\+1\.5%<\/td>/);
  assert.doesNotMatch(html, /6\.7%/);
  assert.match(html, /<button type="button" class="bic-sort">Revenue</);
});

test('<score-card> and <data-table>: without a column of variation, it is computed from the previous value', async () => {
  const answer = { ...LIKE_FOR_LIKE, columns: LIKE_FOR_LIKE.columns.slice(0, 3), rows: [{ store: 'Paris', revenue: 1067, revenue_prev: 1000 }] };
  assert.match(await cardHtml(answer, 'revenue'), />\+6\.7%</);
  assert.match(tableHtml(answer, 'revenue'), />\+6\.7%</);
});

test('a rate read in points: +2.0 pts in the score card, the value and the table, from the column or the attribute', async () => {
  assert.match(await cardHtml(RATE, 'placement_rate'), />\+2\.0 pts</);
  assert.match(tableHtml(RATE, 'placement_rate'), />\+2\.0 pts</);
  const value = element('bi-value', { compare: 'year', show: 'change' });
  value.spokenElement = { textContent: '' };
  await value.generate_html({ ...RATE, previous: null }, { measures: ['placement_rate'] });
  assert.equal(value.contentElement.nodes.map((node) => node.textContent ?? node).join(''), '+2.0 pts');
  // variation="ratio" on the tag wins over the column: +6.7 %
  assert.match(await cardHtml(RATE, 'placement_rate', { variation: 'ratio' }), />\+6\.7%</);
  // variation="absolute" on a measure the server reads as a ratio
  const ratio = { ...RATE, columns: [RATE.columns[0], { name: 'placement_rate', format: 'pct' }, RATE.columns[2]] };
  assert.match(tableHtml(ratio, 'placement_rate', { variation: 'absolute' }), />\+2\.0 pts</);
});

test('<score-card> in table mode: the variation of the two answers, in the format of the tag', async () => {
  const card = element('score-card', { compare: 'year', variation: 'absolute', format: 'pct' });
  const current = { contract: 2, columns: [{ name: 'avg(rate)' }], rows: [{ 'avg(rate)': 0.32 }], meta: { sql: 'a' } };
  const previous = { contract: 2, columns: [{ name: 'avg(rate)' }], rows: [{ 'avg(rate)': 0.30 }], meta: { sql: 'b' } };
  await card.generate_html({ ...current, previous, trend: null }, { mode: 'table', measures: ['avg(rate)'] });
  assert.match(card.contentElement.innerHTML, />\+2\.0 pts</);
  // The same SQL for both periods: no variation
  const same = element('score-card', { compare: 'year' });
  await same.generate_html({ ...current, previous: { ...previous, meta: { sql: 'a' } }, trend: null }, { mode: 'table', measures: ['avg(rate)'] });
  assert.doesNotMatch(same.contentElement.innerHTML, /class="delta /);
});
