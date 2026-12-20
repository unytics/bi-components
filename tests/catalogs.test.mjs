// The catalogs of generative UI frameworks (packages/a2ui, packages/json-render): written from the manifest,
// accepted by the packages of A2UI and json-render, and checked by the validator of the library, each problem
// with the id of the component the agent gave. In a browser: tests/e2e/run.mjs ("conversation · ...").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANIFEST } from '../src/manifest.js';
import { dashboardToHtml } from '../src/dashboard_json.js';
import { catalogComponents, propDescription, propsToNode } from '../packages/catalog_core.js';
import { a2uiCatalog, a2uiToDashboardJson, validateA2ui, CATALOG_ID, DICTIONARY_SLOT, problemsText } from '../packages/a2ui/index.js';
import { biComponents, biRules, validateSpec, specToDashboardJson } from '../packages/json-render/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const json = (file) => JSON.parse(read(file));
const measures = json('docs/examples/data/measures.json');
// The recorded conversations of the site (docs/examples/generative-ui): every reply passes, but the first reply of
// the third turn, which names a measure the file does not have
const A2UI_TURNS = json('docs/examples/generative-ui/a2ui-conversation.json').turns;
const SPEC_TURNS = json('docs/examples/generative-ui/json-render-conversation.json').turns;
const A2UI_REFUSED = A2UI_TURNS[2].replies[0];
const SPEC = SPEC_TURNS[0].replies[0];
const SPEC_REFUSED = SPEC_TURNS[2].replies[0];
const EXAMPLE_CATALOG = 'https://unytics.io/bi-components/examples/generative-ui/catalog.json';
// A message with two problems, the second with a suggestion
const A2UI_TWO_PROBLEMS = [{ version: '1.0', createSurface: { surfaceId: 'margin', catalogId: EXAMPLE_CATALOG, components: [
  { id: 'root', component: 'Dashboard', children: ['margin_card', 'by_country'] },
  { id: 'margin_card', component: 'ScoreCard', title: 'Gross margin', measure: 'gross_margin', compare: 'year' },
  { id: 'by_country', component: 'BarChart', measure: 'revenue', by: 'contry' },
] } }];

test('the components of the catalogs: the tags an agent places, with named measures only', () => {
  const components = catalogComponents();
  const names = components.map((component) => component.name);
  assert.ok(names.includes('BarChart') && names.includes('ScoreCard') && names.includes('DataTable') && names.includes('PeriodFilter'));
  for (const left of ['SourceApi', 'SourceTable', 'SourceView', 'UrlState', 'TablesList', 'TableColumns', 'BarChartGrid']) {
    assert.ok(!names.includes(left), `${left} is the application's`);
  }
  // The output tags (<output-email>...) are left out of the A2UI and json-render catalogs: frozen, they draw
  // nothing in a conversation
  assert.ok(!components.some((component) => component.tag.startsWith('output-') || MANIFEST.tags[component.tag].kind === 'output'));
  assert.ok(Object.values(MANIFEST.tags).some((tag) => tag.kind === 'output'));
  // Commentary (<bi-markdown>, <bi-value>) neither: those protocols write text with a component of their own
  assert.ok(!components.some((component) => ['bi-markdown', 'bi-value', 'inline-value'].includes(component.tag)));
  for (const component of components) {
    assert.ok(MANIFEST.tags[component.tag], component.tag);
    for (const prop of component.props) {
      assert.ok(!['table', 'sql'].includes(prop.definition.type) && prop.definition.only !== 'table' && !prop.definition.internal, `${component.name}.${prop.name}`);
      assert.match(prop.name, /^[a-z][A-Za-z0-9]*$/);
    }
  }
  const bar = components.find((component) => component.name === 'BarChart');
  assert.ok(bar.props.some((prop) => prop.name === 'breakdownBy' && prop.attribute === 'breakdown-by'));
  assert.deepEqual(bar.requires, [['measure']]);
});

test('props become the attributes of the tag', () => {
  const bar = catalogComponents().find((component) => component.name === 'BarChart');
  const { node } = propsToNode(bar, { measure: ['revenue', 'orders'], by: 'country', breakdownBy: null, horizontal: true, stacked: false, params: { scope: 'lfl' }, span: 2 });
  assert.deepEqual(node, { tag: 'bar-chart', measure: 'revenue, orders', by: 'country', horizontal: true, 'param-scope': 'lfl', class: 'col-span-2' });
  assert.equal(propDescription('sort-by', MANIFEST.tags['bar-chart'].attributes['sort-by']), 'A measure or a dimension, with an optional direction: sortBy: "revenue desc".');
});

test('A2UI: the catalog in the package is the one the manifest gives (npm run build writes it)', () => {
  assert.deepEqual(json('packages/a2ui/bi-components.catalog.json'), a2uiCatalog());
  const catalog = a2uiCatalog();
  assert.equal(catalog.catalogId, CATALOG_ID);
  assert.equal(catalog.protocolVersion, '1.0');
  assert.ok(catalog.instructions.endsWith(DICTIONARY_SLOT));
  assert.deepEqual(catalog.components.BarChart.properties.component, { const: 'BarChart' });
  assert.deepEqual(catalog.components.Dashboard.required, ['component', 'children']);
});

test('A2UI: with the measures of an application, its dictionary and its names', () => {
  const catalog = a2uiCatalog({ catalogId: EXAMPLE_CATALOG, measures });
  assert.equal(catalog.catalogId, EXAMPLE_CATALOG);
  assert.match(catalog.instructions, /- web_share: Web share, pct\./);
  assert.ok(!catalog.instructions.includes(DICTIONARY_SLOT));
  assert.deepEqual(catalog.$defs.Measure.enum, measures.measures.map((item) => item.name));
  assert.deepEqual(catalog.components.ScoreCard.properties.measure, { $ref: '#/$defs/Measure' });
  assert.deepEqual(catalog.components.BarChart.properties.measure, { anyOf: [{ $ref: '#/$defs/Measure' }, { type: 'array', items: { $ref: '#/$defs/Measure' }, minItems: 1 }] });
});

test('A2UI: @a2ui/web_core loads the catalog, and its schemas accept what the agent writes', async () => {
  const { Catalog } = await import('@a2ui/web_core');
  const loaded = Catalog.fromJson(a2uiCatalog({ catalogId: EXAMPLE_CATALOG, measures }));
  assert.equal(loaded.id, EXAMPLE_CATALOG);
  assert.ok(loaded.components.has('Dashboard') && loaded.components.has('BarChart'));
  const bar = loaded.components.get('BarChart').schema;
  assert.ok(bar.safeParse({ measure: ['revenue', 'orders'], by: 'country', horizontal: true }).success);
  assert.ok(!bar.safeParse({ measure: 'gross_margin', by: 'country' }).success, 'a measure out of the dictionary');
});

test('A2UI: the recorded conversation passes, turn by turn, and gives the tags', () => {
  // The page checks each reply with the messages it accepted before: the last turn updates a surface of the fourth
  const accepted = [];
  for (const [index, turn] of A2UI_TURNS.entries()) {
    const reply = turn.replies.at(-1);
    accepted.push(...reply);
    assert.deepEqual(validateA2ui(accepted, { catalogId: EXAMPLE_CATALOG, measures }).errors, [], `turn ${index + 1}`);
  }
  const html = dashboardToHtml(a2uiToDashboardJson(A2UI_TURNS[1].replies[0]));
  assert.match(html, /<div class="grid grid-cols-2 gap-4">/);
  assert.match(html, /<bar-chart title="Revenue by country and channel" measure="revenue" by="country" breakdown-by="channel" stacked horizontal><\/bar-chart>/);
  assert.match(html, /<p>Click a bar to filter every answer on a country.<\/p>/, 'a Text of the basic catalog');
  assert.match(dashboardToHtml(a2uiToDashboardJson(A2UI_TURNS[3].replies[0])), /<data-table title="By category" measure="revenue, orders, web_share" by="category" totals class="col-span-2"><\/data-table>/);
});

test('A2UI: problems go back with the id of their component, in the words of the catalog', () => {
  const refused = validateA2ui(A2UI_REFUSED, { catalogId: EXAMPLE_CATALOG, measures });
  assert.equal(refused.ok, false);
  assert.deepEqual(refused.errors.map((error) => [error.surfaceId, error.componentId, error.code, error.prop]), [['baskets', 'countries', 'unknown-measure', 'measure']]);

  const result = validateA2ui(A2UI_TWO_PROBLEMS, { catalogId: EXAMPLE_CATALOG, measures });
  assert.deepEqual(result.errors.map((error) => [error.surfaceId, error.componentId, error.code, error.prop]), [
    ['margin', 'margin_card', 'unknown-measure', 'measure'],
    ['margin', 'by_country', 'unknown-dimension', 'by'],
  ]);
  assert.match(result.errors[1].message, /Did you mean "country"\?/);
  assert.match(problemsText(result.errors), /^The components have problems[^\n]*\n- margin_card: "gross_margin" is not a measure/);

  const surface = (components) => [{ version: '1.0', createSurface: { surfaceId: 's', catalogId: CATALOG_ID, components } }];
  const check = (components) => validateA2ui(surface(components), { measures }).errors.map((error) => `${error.componentId}: ${error.message}`);
  assert.deepEqual(check([
    { id: 'root', component: 'Dashboard', children: ['chart'] },
    { id: 'chart', component: 'BarChart', measure: 'revenue', by: 'country', breakdwnBy: 'channel' },
  ]), ['chart: BarChart has no "breakdwnBy" attribute: it is ignored. Did you mean "breakdownBy"?']);
  assert.deepEqual(check([
    { id: 'root', component: 'Dashboard', children: ['chart'] },
    { id: 'chart', component: 'BarGraph', measure: 'revenue' },
    { id: 'lost', component: 'ScoreCard', measure: 'revenue' },
  ]).map((line) => line.slice(0, 50)), [
    'chart: BarGraph is not a component of this catalog',
    'lost: ScoreCard "lost" is in no Dashboard: give it',
  ]);
  assert.deepEqual(check([{ id: 'main', component: 'Dashboard', children: [] }]), ['null: the surface has no component with the id "root"']);
});

// A text attribute written as a number by the agent (binWidth: 50, height: 300): the validator takes it, so the
// schemas of the catalogs must take it too, or the renderer refuses a message the validator let through
test('A2UI and json-render: a number for a prop of text passes the validator and the schemas of the frameworks', async () => {
  const components = [
    { id: 'root', component: 'Dashboard', children: ['amounts'] },
    { id: 'amounts', component: 'HistogramChart', measure: 'orders', by: 'order_amount', binWidth: 50, height: 300 },
  ];
  const messages = [{ version: '1.0', createSurface: { surfaceId: 's', catalogId: EXAMPLE_CATALOG, components } }];
  assert.deepEqual(validateA2ui(messages, { catalogId: EXAMPLE_CATALOG, measures }).errors, []);
  assert.equal(a2uiToDashboardJson(messages).dashboard[0].children[0]['bin-width'], 50);
  const { Catalog, MessageProcessor } = await import('@a2ui/web_core');
  const processor = new MessageProcessor([Catalog.fromJson(a2uiCatalog({ catalogId: EXAMPLE_CATALOG, measures }))]);
  assert.doesNotThrow(() => processor.processMessages(messages));
  assert.throws(() => new MessageProcessor([Catalog.fromJson(a2uiCatalog({ catalogId: EXAMPLE_CATALOG, measures }))])
    .processMessages([{ version: '1.0', createSurface: { surfaceId: 't', catalogId: EXAMPLE_CATALOG, components: [components[0], { ...components[1], binWidth: true }] } }]), /binWidth/);

  const spec = { root: 'root', elements: { root: { type: 'Dashboard', props: {}, children: ['amounts'] }, amounts: { type: 'HistogramChart', props: { measure: 'orders', by: 'order_amount', binWidth: 50, height: 300 }, children: [] } } };
  assert.deepEqual(validateSpec(spec, { measures }).errors, []);
  assert.ok(biComponents({ measures }).HistogramChart.props.safeParse(spec.elements.amounts.props).success);
});

test('json-render: the definitions, the catalog of @json-render/core and its prompt', async () => {
  const definitions = biComponents({ measures });
  assert.deepEqual(Object.keys(definitions), ['Dashboard', ...catalogComponents().map((component) => component.name)]);
  assert.deepEqual(definitions.Dashboard.slots, ['default']);
  const bar = definitions.BarChart.props;
  assert.ok(bar.safeParse({ measure: ['revenue', 'orders'], by: 'country', horizontal: true, stacked: null }).success);
  assert.ok(!bar.safeParse({ measure: 'gross_margin' }).success, 'a measure out of the dictionary');
  assert.ok(biComponents().BarChart.props.safeParse({ measure: 'gross_margin' }).success, 'without a dictionary, any name: the validator decides');

  const { defineCatalog } = await import('@json-render/core');
  const { schema } = await import('@json-render/react/schema');
  const catalog = defineCatalog(schema, { components: definitions });
  assert.ok(catalog.validate(SPEC_TURNS[2].replies[1]).success, 'a spec of the components of BI Components only');
  const prompt = catalog.prompt({ customRules: biRules({ measures }) });
  assert.match(prompt, /- BarChart: \{ measure\?: "revenue" \| "orders"/);
  assert.match(prompt, /never write a figure/);
  assert.match(prompt, /- web_share: Web share, pct\./);
  assert.match(biRules({ reference: true }).join('\n'), /breakdownBy \(a text\): A second dimension/);
});

test('json-render: the recorded conversation passes; problems come back with the key of their element', () => {
  for (const [index, turn] of SPEC_TURNS.entries()) {
    assert.deepEqual(validateSpec(turn.replies.at(-1), { measures }).errors, [], `turn ${index + 1}`);
  }
  assert.match(dashboardToHtml(specToDashboardJson(SPEC)), /<score-card title="Revenue" measure="revenue" compare="year"><\/score-card>/);
  const refused = validateSpec(SPEC_REFUSED, { measures });
  assert.deepEqual(refused.errors.map((error) => [error.componentId, error.code]), [['countries', 'unknown-measure']]);
  assert.deepEqual(validateSpec({ elements: {} }).errors.map((error) => error.message), ['a spec is { root, elements }']);
  // An element of another catalog (a Card of shadcn): left to it, what it holds is checked
  const mixed = validateSpec({ root: 'card', elements: {
    card: { type: 'Card', props: { title: 'Sales' }, children: ['dashboard'] },
    dashboard: { type: 'Dashboard', props: {}, children: ['revenue'] },
    revenue: { type: 'ScoreCard', props: { measure: 'revenu' }, children: [] },
  } }, { measures });
  assert.deepEqual(mixed.errors.map((error) => [error.componentId, error.code]), [['revenue', 'unknown-measure']]);
});

test('installing bi-components pulls none of A2UI, Lit, React, Zod, json-render or Markdoc', () => {
  const pkg = json('package.json');
  assert.equal(pkg.dependencies, undefined);
  for (const name of ['@a2ui/web_core', 'lit', 'zod', '@json-render/core', '@json-render/react', '@markdoc/markdoc', 'react']) {
    assert.ok(pkg.peerDependencies[name], name);
    assert.equal(pkg.peerDependenciesMeta[name]?.optional, true, name);
  }
  // Built from packages/ without what draws the components (scripts/build_lib.mjs)
  assert.equal(pkg.exports['./a2ui'], './dist/lib/a2ui.js');
  assert.equal(pkg.exports['./json-render/react'], './dist/lib/json-render-react.js');
  assert.equal(pkg.exports['./markdoc'], './dist/lib/markdoc.js');
  assert.equal(pkg.exports['./markdoc/schema.json'], './packages/markdoc/bi-components.markdoc.json');
  // The pure modules import no framework: an agent in Node checks messages with bi-components alone
  for (const file of ['packages/a2ui/index.js', 'packages/catalog_core.js']) {
    assert.doesNotMatch(read(file), /from '(@a2ui|lit|zod|react|@json-render)/, file);
  }
  for (const file of ['dist/lib/a2ui.js']) {
    assert.doesNotMatch(read(file), /from "(@a2ui|lit|zod|react|@json-render)/, file);
  }
});
