// The components of docs/examples/custom-components, written outside the library with the public API only: the
// reference a model reads lists them, the validator checks them, the outputs draw them (a map as an SVG of its own,
// bars, a table of the answer). And what the library gives such components: `images` of embedDashboard, the tables of
// the outputs, `bi-components validate --components`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { define } from '../src/registry.js';
import * as attributes from '../src/attributes.js';
import { componentsReference } from '../src/manifest.js';
import { validateDashboard } from '../src/validate.js';
import { planOutputs, renderOutputs, verdictTable } from '../src/outputs/index.js';
import { definedSvg } from '../src/outputs/chart_option.js';
import { buildSrcdoc } from '../src/connectors/host-bridge.js';
import defineAll from '../docs/examples/custom-components/components/index.js';

const FOLDER = new URL('../docs/examples/custom-components/', import.meta.url);
const TAGS = ['my-choropleth-map', 'my-bubble-map', 'my-beeswarm', 'my-target-bars', 'my-tile-map', 'acme-gauge'];
const defined = defineAll({ define, attributes });

const COUNTRIES = { France: [64036, 0.327], Germany: [47935, 0.282], Spain: [30021, 0.318], Italy: [32340, 0.382], Belgium: [16133, 0.326], Atlantis: [10, 0.1] };
// The answers of the plan of a document: a row per country, a row per country and day for a time series
function answersOf(plan) {
  const answers = { contract: 2, computed_at: '2026-12-01T06:00:00Z', as_of: '2026-12-01', answers: {} };
  for (const query of plan.queries) {
    const { measures, date_granularity: grain } = query.spec;
    const rows = grain
      ? Object.keys(COUNTRIES).flatMap((country, at) => [1, 2, 3].map((day) => ({ country, date: `2026-07-0${day}`, revenue: 100 * (at + day) })))
      : Object.entries(COUNTRIES).map(([country, [revenue, share]]) => ({ country, revenue, ...(measures.includes('web_share') ? { web_share: share } : {}) }));
    answers.answers[query.key] = {
      columns: [{ name: 'country', label: 'Country' }, ...(grain ? [{ name: 'date' }] : []), ...measures.map((name) => ({ name, label: name === 'revenue' ? 'Revenue' : 'Web share', format: name === 'revenue' ? 'eur' : 'pct' }))],
      rows,
      meta: {},
    };
  }
  return answers;
}

test('custom components: defined with the public API, in the reference a model reads', () => {
  assert.deepEqual(defined.map((definition) => definition.tag), TAGS);
  const reference = componentsReference();
  for (const tag of TAGS) {
    assert.match(reference, new RegExp(`<${tag}>: `));
  }
  assert.match(reference, /<my-target-bars measure="revenue" by="country" targets="France:120000, \*:60000"><\/my-target-bars>/);
  assert.match(reference, /- targets: The target of each value, \* for the others/);
  // (PROTOTYPE: the short shape) the example made from the required attributes, a default said
  assert.match(reference, /<acme-gauge measure="revenue"><\/acme-gauge>/);
  assert.match(reference, /- names: Values of by that are not English names of countries/);
});

test('custom components: the validator accepts the example pages and reports what is wrong, with their own words', () => {
  for (const file of ['index.html', 'embed-dashboard.html']) {
    const result = validateDashboard(readFileSync(new URL(file, FOLDER), 'utf8'));
    assert.deepEqual(result.errors, [], file);
    assert.deepEqual(result.warnings.filter((warning) => warning.tag?.startsWith('my-') && warning.code !== 'output-simplified'), [], file);
  }
  const wrong = validateDashboard(`
    <my-choropleth-map measure="revenue" by="country" namez="Deutschland:Germany"></my-choropleth-map>
    <my-target-bars measure="revenue" by="country" targets="France=12"></my-target-bars>
    <my-tile-map measure="revenue" by="country" tiles="http://example.com/tiles"></my-tile-map>
    <my-bubble-map measure="revenue, orders, units" by="country"></my-bubble-map>
    <my-beeswarm measure="revenue"></my-beeswarm>`);
  assert.deepEqual(wrong.warnings.filter((warning) => warning.code === 'unknown-attribute').map((warning) => warning.message), ['<my-choropleth-map> has no "namez" attribute: it is ignored. Did you mean "names"?']);
  assert.deepEqual(wrong.errors.map((error) => error.message), [
    '<my-target-bars>: targets is a list of value:target: targets="France:120000, *:60000".',
    '<my-tile-map>: tiles is an https address with {z}, {x} and {y}, or "none": tiles="https://tile.openstreetmap.org/{z}/{x}/{y}.png".',
    '<my-bubble-map> takes two measures at most, the size then the colour: measure="revenue, orders".',
    '<my-beeswarm> needs a "by" attribute. As in <my-beeswarm measure="revenue" by="country" time="day"></my-beeswarm>',
  ]);
});

test('custom components: the queries they ask, in the plan of the outputs', () => {
  const plan = planOutputs(`
    <my-beeswarm id="s" measure="revenue" by="country" time="week"></my-beeswarm>
    <my-bubble-map id="b" measure="revenue" by="city" lat="lat" lon="lon"></my-bubble-map>
    <output-email include="#s, #b"></output-email>`, { today: '2026-12-01' });
  const specs = plan.queries.map((query) => query.spec);
  assert.equal(specs[0].date_granularity, 'week');
  assert.deepEqual(specs[0].dimensions, ['country']);
  assert.deepEqual(specs[1].dimensions, ['city', 'lat', 'lon']);
});

test('custom components: what the outputs do with each', async () => {
  const table = verdictTable();
  assert.deepEqual(table['my-choropleth-map'], { email: 'pass', png: 'pass', xlsx: 'pass', slack: 'simplified', teams: 'simplified', google_chat: 'simplified' });
  assert.equal(table['my-tile-map'].png, 'refused');
  assert.equal(table['my-bubble-map'].png, 'refused');

  const html = `<h1>Revenue</h1>
    <my-choropleth-map id="map" title="Revenue by country" measure="revenue" by="country"></my-choropleth-map>
    <my-bubble-map id="bubbles" measure="revenue, web_share" by="country"></my-bubble-map>
    <my-beeswarm id="swarm" measure="revenue" by="country" time="day"></my-beeswarm>
    <my-target-bars id="targets" measure="revenue" by="country" targets="France:128000, *:40000"></my-target-bars>
    <my-tile-map id="tiles" measure="revenue" by="country"></my-tile-map>
    <output-slack include="#map, #bubbles, #targets, #tiles"></output-slack>
    <output-email include="#map, #bubbles, #swarm, #targets, #tiles"></output-email>
    <output-png include="#map"></output-png>`;
  const rendered = await renderOutputs(html, answersOf(planOutputs(html, { today: '2026-12-01' })), { now: '2026-12-01T07:00:00Z' });
  const file = (name) => rendered.files.find((one) => one.name === name);
  // Slack: a table of the map (PROTOTYPE: an echarts definition without outputs.shape), bars of the targets (Slack
  // draws them), a table of the bubbles and of the tile map
  const slack = JSON.parse(new TextDecoder().decode(file('slack.json').bytes));
  assert.deepEqual(slack.blocks.map((block) => block.type), ['header', 'context', 'section', 'table', 'table', 'data_visualization', 'context', 'table']);
  const [targets] = slack.blocks.filter((block) => block.type === 'data_visualization');
  assert.deepEqual(targets.chart.series[0].data.slice(0, 2).map((point) => [point.label, point.value]), [['France', 0.5], ['Germany', 1.198]]);
  // The email: the map as an image, the bubbles and the tile map as tables, no error
  const email = new TextDecoder().decode(file('email.html').bytes);
  assert.equal((email.match(/<img /g) || []).length, 3);
  assert.match(email, /Web share/);
  const report = JSON.parse(new TextDecoder().decode(file('report.json').bytes));
  assert.deepEqual(report.outputs.flatMap((output) => output.messages.filter((one) => one.level === 'error')), []);
  const png = rendered.files.find((one) => one.type === 'image/png' && !one.name.startsWith('email/'));
  if (png) {
    assert.equal(new DataView(png.bytes.buffer, png.bytes.byteOffset).getUint32(16), 1200);
  }
});

test('outputs.svg: the image of a definition that draws its own SVG, and what it refuses', () => {
  const answer = { columns: [{ name: 'country' }, { name: 'revenue' }], rows: [{ country: 'France', revenue: 2 }, { country: 'Spain', revenue: 1 }], meta: {} };
  define({
    tag: 'my-svg-bars', manifest: { kind: 'chart', summary: 's', example: 'e', attributes: {} },
    html: { render: () => '' },
    outputs: { svg: (data, ctx, { width, height }) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${data.rows.map((row, at) => `<rect y="${at * 20}" width="${row.revenue * 100}" height="10"></rect>`).join('')}</svg>` },
  });
  const block = { tag: 'my-svg-bars', attrs: { measure: 'revenue', by: 'country' }, spec: { measures: ['revenue'], dimensions: ['country'] }, ...answer };
  const svg = definedSvg(block, { width: 600, height: 300 });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="600" height="300"/);
  assert.equal((svg.match(/<rect /g) || []).length, 2);
  assert.equal(definedSvg({ ...block, tag: 'bar-chart' }, { width: 600, height: 300 }), null);
  define({
    tag: 'my-broken-image', manifest: { kind: 'chart', summary: 's', example: 'e', attributes: {} },
    html: { render: () => '' }, outputs: { svg: () => '<div></div>' },
  });
  assert.throws(() => definedSvg({ ...block, tag: 'my-broken-image' }, { width: 600, height: 300 }), /<my-broken-image>: outputs\.svg returns the text of an <svg> element, not "<div><\/div>\.\.\."/);
});

test('PROTOTYPE: the choropleth of type echarts is an image of its option, its map registered, with no svg of its own', async () => {
  const { chartSvg } = await import('../src/outputs/png.js');
  const { nodePlatform } = await import('../src/outputs/png_node.js');
  const { echarts } = await nodePlatform();
  const answer = { columns: [{ name: 'country' }, { name: 'revenue', format: 'eur' }], rows: [{ country: 'France', revenue: 64036 }, { country: 'Spain', revenue: 30021 }], meta: {} };
  const block = { tag: 'my-choropleth-map', attrs: { measure: 'revenue', by: 'country' }, spec: { measures: ['revenue'], dimensions: ['country'] }, ...answer };
  assert.equal(definedSvg(block, { width: 600, height: 300 }), null);
  const svg = chartSvg(echarts, block, { width: 1200, height: 600 });
  assert.ok((svg.match(/<path /g) || []).length > 40);
  assert.match(svg, /€64K/);
});

test('outputs: a definition of kind table is written, as <leaderboard-table>', async () => {
  const html = '<leaderboard-table id="l" measure="revenue" by="country"></leaderboard-table><output-slack include="#l"></output-slack>';
  const rendered = await renderOutputs(html, answersOf(planOutputs(html, { today: '2026-12-01' })), { now: '2026-12-01T07:00:00Z' });
  const slack = JSON.parse(new TextDecoder().decode(rendered.files.find((one) => one.name === 'slack.json').bytes));
  assert.ok(slack.blocks.some((block) => block.type === 'data_visualization'));
});

test('embedDashboard images: the places a frame may show images from, in its policy, and what is refused', () => {
  const BIC = 'https://cdn.example.com/bi-components/dist/bi-components.js';
  const csp = (images) => /img-src [^;]*;/.exec(buildSrcdoc({ components: BIC, images }))[0];
  assert.equal(csp(undefined), 'img-src data: blob:;');
  assert.equal(csp(['https://tile.openstreetmap.org/']), 'img-src data: blob: https://tile.openstreetmap.org/;');
  assert.equal(csp(['https://tiles.example.com']), 'img-src data: blob: https://tiles.example.com;');
  assert.match(buildSrcdoc({ components: BIC, images: ['https://tile.openstreetmap.org/'] }), /connect-src 'none'/);
  for (const wrong of ['http://tile.openstreetmap.org/', 'https://*.tile.openstreetmap.org/', 'https://tile.openstreetmap.org/12/1', 'https://tiles.example.com/?key=1', "https://a.example.com/x;'/", 'tiles/']) {
    assert.throws(() => buildSrcdoc({ components: BIC, images: [wrong] }), /images: /, wrong);
  }
  assert.throws(() => buildSrcdoc({ components: BIC, images: 'https://tile.openstreetmap.org/' }), /images must be a list of addresses/);
});

test('bi-components validate and reference --components: the components of a module', () => {
  const cli = new URL('../bin/bi-components.mjs', import.meta.url).pathname;
  const module = new URL('components/index.js', FOLDER).pathname;
  const input = '<my-tile-map measure="revenue" by="country" tiles="http://x"></my-tile-map>';
  let output = '';
  try {
    execFileSync(process.execPath, [cli, 'validate', '-', '--components', module], { input, encoding: 'utf8' });
  }
  catch (error) {
    output = error.stdout;
    assert.equal(error.status, 1);
  }
  assert.match(output, /error {2}invalid-value {2}<my-tile-map>: tiles is an https address/);
  const reference = execFileSync(process.execPath, [cli, 'reference', '--components', module], { encoding: 'utf8' });
  assert.match(reference, /<my-tile-map>: The countries coloured by a measure over the tiles of a map/);
  const plain = execFileSync(process.execPath, [cli, 'reference'], { encoding: 'utf8' });
  assert.doesNotMatch(plain, /my-tile-map/);
});
