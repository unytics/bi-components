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
// The class of the type element (src/core.js loads it in a page), then the components
await import('../src/components/element.js');
await import('../src/components/score-card/index.js');
await import('../src/components/bi-value/index.js');
await import('../src/components/data-table/index.js');

// An element of a tag, with its attributes, that draws into a plain object
function element(tag, attributes = {}) {
  const made = Object.create(customElements.get(tag).prototype);
  made.getAttribute = (name) => attributes[name] ?? null;
  made.hasAttribute = (name) => Object.hasOwn(attributes, name);
  Object.defineProperty(made, 'attributes', { value: Object.entries(attributes).map(([name, value]) => ({ name, value })) });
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

// What the render of <bi-value> writes, from the answer and the attributes, as its element gives them
const { definitionOf } = await import('../src/registry.js');
const { optionContext, renderData } = await import('../src/definition_context.js');
const { formatVariation } = await import('../src/format.js');
const { formatOf } = await import('../src/answer.js');
const valueHtml = (answer, measure, attributes = {}) => {
  const attr = (name) => attributes[name] ?? null;
  const ctx = { ...optionContext(answer, { spec: { measures: [measure] }, attr }), variationText: (variation, format) => formatVariation(variation, format, { locale: 'en' }) };
  const data = renderData(answer, ctx, {}, attributes);
  return definitionOf('bi-value').render({ ...data, format: attributes.format ?? formatOf(answer, measure) }, ctx);
};
// Its visible text, and its words for screen readers
const visible = (html) => html.replace(/<span class="bic-sr-only"[^>]*>.*?<\/span>/, '').replace(/<[^>]*>/g, '');
const spoken = (html) => /<span class="bic-sr-only" part="spoken">(.*?)<\/span>/.exec(html)[1];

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
  assert.equal(visible(await valueHtml({ ...RATE, previous: null }, 'placement_rate', { compare: 'year', show: 'change' })), '+2.0 pts');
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

test('frozen figures: a cited result shows the variation of the engine, never one recomputed from its previous value', async () => {
  const { answerFromState } = await import('../src/state_results.js');
  // As query_data keeps it with compare: -0.9 % like-for-like, while (900 - 1000) / 1000 is -10 %
  const entry = {
    contract: 2,
    columns: [
      { name: 'store', type: 'text' },
      { name: 'revenue', type: 'number', label: 'Revenue', format: 'eur' },
      { name: 'revenue_prev', type: 'number', role: 'previous', of: 'revenue' },
      { name: 'revenue_variation', type: 'number', role: 'variation', of: 'revenue' },
    ],
    rows: [{ store: 'Paris', revenue: 900, revenue_prev: 1000, revenue_variation: -0.009 }],
    meta: { computed_at: '2026-12-09T10:00:00Z', row_count: 1 },
  };
  // <data-table table="q_..." by="store" measure="revenue">: no compare, the column Δ comes from the result
  const spec = { mode: 'table', table: 'q_1a2b3c4d', dimensions: ['store'], measures: ['revenue'] };
  const table = element('data-table', {});
  table.generate_html(answerFromState('q_1a2b3c4d', entry, spec), spec);
  assert.match(table.contentElement.innerHTML, /<td class="number down">-0\.9%<\/td>/);
  assert.doesNotMatch(table.contentElement.innerHTML, /10\.0%|-10%/);
  // <score-card table="q_..." measure="revenue" compare>, on a result of one row
  const one = { ...entry, columns: entry.columns.slice(1), rows: [{ revenue: 900, revenue_prev: 1000, revenue_variation: -0.009 }] };
  const cardSpec = { mode: 'table', table: 'q_1a2b3c4d', measures: ['revenue'] };
  const card = element('score-card', { compare: '' });
  await card.generate_html({ ...answerFromState('q_1a2b3c4d', one, cardSpec), previous: null, trend: null }, cardSpec);
  assert.match(card.contentElement.innerHTML, />-0\.9%</);
  assert.doesNotMatch(card.contentElement.innerHTML, /10\.0%|-10%/);
});

// The answer of an engine that chooses its comparison itself, and says which in `note`: shown on hover only
const NOTED = {
  ...LIKE_FOR_LIKE,
  columns: [
    ...LIKE_FOR_LIKE.columns.slice(0, 2),
    { name: 'revenue_prev', role: 'previous', of: 'revenue', note: 'Comparable days, constant scope' },
    { name: 'revenue_variation', role: 'variation', of: 'revenue', note: 'Comparable days, constant scope' },
  ],
};

test('<score-card>: the note of the comparison is the tooltip and the description of the badge, never written', async () => {
  const html = await cardHtml(NOTED, 'revenue');
  assert.match(html, /<p class="delta-row" title="Comparable days, constant scope">/);
  assert.match(html, /role="img" aria-label="\+1\.5% [^"]*" aria-description="Comparable days, constant scope">\+1\.5%</);
  // the text of the card is unchanged: no note between the tags
  assert.doesNotMatch(html.replace(/<[^>]*>/g, ''), /Comparable/);
  // without a note, no title
  assert.doesNotMatch(await cardHtml(LIKE_FOR_LIKE, 'revenue'), /title=|aria-description/);
});

test('<bi-value>: the note on hover of the change or of the previous value, and in the words for screen readers', async () => {
  const draw = (attributes) => valueHtml({ ...NOTED, previous: null }, 'revenue', { compare: 'year', ...attributes });
  const both = await draw({});
  assert.match(both, /<span part="change" class="bic-change good" title="Comparable days, constant scope">\+1\.5%<\/span>/);
  assert.equal(visible(both).includes('Comparable'), false);
  assert.match(spoken(both), /\(Comparable days, constant scope\)$/);
  assert.match(await draw({ show: 'previous' }), /<span part="value" title="Comparable days, constant scope">/);
  // show="value": no comparison shown, no note
  const value = await draw({ show: 'value' });
  assert.doesNotMatch(value, /title=/);
  assert.equal(spoken(value), '');
});

test('<data-table>: the note on hover of the header "Δ" (described to screen readers) and of its cells', () => {
  const html = tableHtml(NOTED, 'revenue');
  assert.match(html, /<th class="number" title="Comparable days, constant scope" aria-description="Comparable days, constant scope">Δ<\/th>/);
  assert.match(html, /<td class="number up" title="Comparable days, constant scope">\+1\.5%<\/td>/);
  // the other columns have none
  assert.match(html, /<td class="number">€1,067|<td class="number">1,067/);
  assert.doesNotMatch(html.replace(/<[^>]*>/g, ''), /Comparable/);
});

test('frozen figures: the note of a cited result is kept, and shown on hover', async () => {
  const { answerFromState } = await import('../src/state_results.js');
  const entry = {
    contract: 2,
    columns: [
      { name: 'revenue', type: 'number', label: 'Revenue', format: 'eur' },
      { name: 'revenue_prev', type: 'number', role: 'previous', of: 'revenue', note: 'Date to date' },
      { name: 'revenue_variation', type: 'number', role: 'variation', of: 'revenue', note: 'Date to date' },
    ],
    rows: [{ revenue: 900, revenue_prev: 1000, revenue_variation: -0.009 }],
    meta: { computed_at: '2026-12-09T10:00:00Z', row_count: 1 },
  };
  const spec = { mode: 'table', table: 'q_1a2b3c4d', measures: ['revenue'] };
  const answer = answerFromState('q_1a2b3c4d', entry, spec);
  assert.deepEqual(answer.columns.map((column) => column.note), [undefined, 'Date to date', 'Date to date']);
  const card = element('score-card', { compare: '' });
  await card.generate_html({ ...answer, previous: null, trend: null }, spec);
  assert.match(card.contentElement.innerHTML, /title="Date to date"/);
});
