// The JSON form of the tags (src/dashboard_json.js): one to one with the HTML, both ways, its errors with their
// path, and its JSON Schema, checked with Ajv against the examples of every tag.
import test from 'node:test';
import assert from 'node:assert/strict';
import Ajv2020 from 'ajv/dist/2020.js';
import { dashboardToHtml, dashboardFromHtml, validateDashboardJson, dashboardJsonSchema, DashboardJsonError, LAYOUT_TAGS } from '../src/dashboard_json.js';
import { MANIFEST } from '../src/manifest.js';

const DASHBOARD = [
  { tag: 'period-filter', presets: 'ytd, last_year' },
  {
    tag: 'div',
    class: 'grid grid-cols-2 gap-4',
    children: [
      { tag: 'h2', class: 'text-lg', children: ['Sales & margin <by country>'] },
      { tag: 'score-card', measure: 'revenue', compare: 'year' },
      { tag: 'bar-chart', measure: 'revenue', by: 'country', horizontal: true, limit: 10, 'param-scope': 'web' },
      { tag: 'value-filter', dimension: 'channel', type: 'segmented', label: '' },
    ],
  },
  { tag: 'p', children: ['Revenue of ', { tag: 'bi-value', measure: 'revenue' }, ', all channels.'] },
  { tag: 'source-view', name: 'big', children: ["select * from orders where revenue > 100 and note <> 'a&b'"] },
];

test('JSON -> HTML: one element per line, attributes escaped, true without a value, text inline', () => {
  assert.equal(dashboardToHtml(DASHBOARD), [
    '<period-filter presets="ytd, last_year"></period-filter>',
    '<div class="grid grid-cols-2 gap-4">',
    '  <h2 class="text-lg">Sales &amp; margin &lt;by country&gt;</h2>',
    '  <score-card measure="revenue" compare="year"></score-card>',
    '  <bar-chart measure="revenue" by="country" horizontal limit="10" param-scope="web"></bar-chart>',
    '  <value-filter dimension="channel" type="segmented" label=""></value-filter>',
    '</div>',
    '<p>Revenue of <bi-value measure="revenue"></bi-value>, all channels.</p>',
    '<source-view name="big">select * from orders where revenue &gt; 100 and note &lt;&gt; \'a&amp;b\'</source-view>',
  ].join('\n'));
  assert.equal(dashboardToHtml({ tag: 'score-card', measure: 'a"b', title: false, format: null }), '<score-card measure="a&quot;b"></score-card>');
  assert.equal(dashboardToHtml({ dashboard: [{ tag: 'pie-chart', measure: 'revenue', by: 'channel' }] }), '<pie-chart measure="revenue" by="channel"></pie-chart>');
  // A script is written as it is: the validator decides whether the dashboard may have one
  assert.equal(dashboardToHtml([{ tag: 'script', children: ['if (a < b) {}'] }]), '<script>if (a < b) {}</script>');
});

test('the round trip: JSON -> HTML -> JSON gives the same JSON, and HTML -> JSON -> HTML the same HTML', () => {
  assert.deepEqual(dashboardFromHtml(dashboardToHtml(DASHBOARD)), DASHBOARD);
  const html = dashboardToHtml(DASHBOARD);
  assert.equal(dashboardToHtml(dashboardFromHtml(html)), html);
  // The example of every tag of the manifest
  for (const [name, tag] of Object.entries(MANIFEST.tags)) {
    const json = dashboardFromHtml(tag.example);
    assert.equal(json[0].tag, name);
    assert.deepEqual(dashboardFromHtml(dashboardToHtml(json)), json, name);
  }
});

test('HTML -> JSON: numbers for integers, true for an attribute without a value, comments and blank text left out', () => {
  assert.deepEqual(dashboardFromHtml(`
    <!-- a comment -->
    <div class="grid">
      <data-table measure="revenue" by="store" page-size="50" totals search title="10"></data-table>
      <bar-chart measure='a &amp; b' by=country></bar-chart>
    </div>
    <score-card measure="revenue" />
    <hr>
    <p>a <strong>b</strong></p>
  `), [
    { tag: 'div', class: 'grid', children: [
      { tag: 'data-table', measure: 'revenue', by: 'store', 'page-size': 50, totals: true, search: true, title: '10' },
      { tag: 'bar-chart', measure: 'a & b', by: 'country' },
    ] },
    { tag: 'score-card', measure: 'revenue' },
    { tag: 'hr' },
    { tag: 'p', children: ['a ', { tag: 'strong', children: ['b'] }] },
  ]);
  // Not closed: closed by its parent, or at the end; a stray closing tag is ignored
  assert.deepEqual(dashboardFromHtml('<div><p>a</div></span><bar-chart measure="x">'), [
    { tag: 'div', children: [{ tag: 'p', children: ['a'] }] },
    { tag: 'bar-chart', measure: 'x' },
  ]);
  // `tag` and `children` are the keys of the form: an attribute of that name is left out
  assert.deepEqual(dashboardFromHtml('<div tag="x" children="y"></div>'), [{ tag: 'div' }]);
});

test('JSON -> HTML: every problem of shape, with its path', () => {
  const bad = [
    { measure: 'revenue' },
    { tag: 'BarChart' },
    3,
    { tag: 'score-card', measure: ['revenue'], 'on click': 'x' },
    { tag: 'div', children: 'text' },
    { tag: 'hr', children: ['x'] },
    { tag: 'div', children: [{ tag: 'p', children: [null] }] },
    { tag: 'script', children: ['</script><img src=x>'] },
    { tag: 'source-view', name: 'v', children: [{ tag: 'b' }] },
  ];
  assert.throws(() => dashboardToHtml(bad), (error) => {
    assert.ok(error instanceof DashboardJsonError);
    assert.deepEqual(error.errors.map((item) => item.path), [
      'dashboard[0]', 'dashboard[1]', 'dashboard[2]', 'dashboard[3].measure', 'dashboard[3]', 'dashboard[4].children',
      'dashboard[5].children', 'dashboard[6].children[0].children[0]', 'dashboard[7].children', 'dashboard[8].children',
    ]);
    assert.match(error.message, /dashboard\[0\]: tag is missing/);
    assert.match(error.message, /dashboard\[3\]\.measure: an attribute is a text, a number or true, not a list/);
    assert.match(error.message, /dashboard\[7\]\.children: the text of <script> cannot hold <\/script/);
    return true;
  });
  assert.throws(() => dashboardToHtml([]), /dashboard: the dashboard is empty/);
  assert.throws(() => dashboardToHtml({ dashboard: [] }), /dashboard: the dashboard is empty/);
});

test('validateDashboardJson: the problems of the validator, each with the path of its node', () => {
  const dictionary = { measures: ['revenue'], dimensions: ['country', 'channel'] };
  const ok = validateDashboardJson(DASHBOARD.slice(0, 3), { setup: 'sandbox', dictionary });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.ok, true);
  assert.match(ok.html, /^<period-filter/);

  const result = validateDashboardJson({ dashboard: [
    { tag: 'score-card', measure: 'revenue' },
    { tag: 'div', children: [
      { tag: 'bar-chart', measure: 'profit', by: 'country' },
      { tag: 'p', children: ['Total ', { tag: 'bi-value', mesure: 'revenue' }] },
    ] },
  ] }, { setup: 'sandbox', dictionary });
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors.map((error) => [error.path, error.code]), [
    ['dashboard[1].children[0]', 'unknown-measure'],
    ['dashboard[1].children[1]', 'missing-attribute'],
  ]);
  assert.deepEqual(result.warnings.map((warning) => warning.path), ['dashboard[1].children[1]']);

  const shape = validateDashboardJson([{ tag: 'bar-chart', measure: 1n }]);
  assert.deepEqual(shape, { ok: false, errors: [{ code: 'json', path: 'dashboard[0].measure', message: 'an attribute is a text, a number or true, not a bigint' }], warnings: [], html: null });
});

test('the JSON Schema: the examples of every tag pass, mistakes do not', () => {
  const Ajv = Ajv2020.default || Ajv2020;
  const ajv = new Ajv({ strict: true, strictRequired: false, strictTypes: false, allErrors: true });
  const schema = dashboardJsonSchema();
  const validate = ajv.compile(schema);
  const valid = (dashboard) => validate({ dashboard });
  // A tag for a page of your own (<bi-dashboard>) is not in the schema: a model does not write it
  for (const [name, tag] of Object.entries(MANIFEST.tags).filter(([, tag]) => !tag.internal)) {
    assert.ok(valid(dashboardFromHtml(tag.example)), `${name}: ${ajv.errorsText(validate.errors)}`);
  }
  assert.ok(valid(DASHBOARD.slice(0, 3)), ajv.errorsText(validate.errors));
  assert.ok(!valid([]));
  assert.ok(!valid([{ tag: 'bar-chart', by: 'country' }]), 'measure is required');
  assert.ok(!valid([{ tag: 'bar-chart', measure: 'revenue', 'group-by': 'country' }]), 'no unknown attribute');
  assert.ok(!valid([{ tag: 'bar-chart', measure: 'revenue', horizontal: 'yes' }]), 'a boolean');
  assert.ok(!valid([{ tag: 'line-chart', measure: 'revenue', time: 'hour' }]), 'an enum');
  assert.ok(!valid([{ tag: 'div', style: 'color: red' }]), 'no style');
  assert.ok(!valid([{ tag: 'script', children: ['x'] }]), 'no script');
  assert.ok(!valid([{ tag: 'table-chart', measure: 'revenue' }]), 'no unknown tag');
  // Commentary: texts and values, nothing else
  assert.ok(valid([{ tag: 'bi-markdown', children: ['## Sales\n\nRevenue: ', { tag: 'bi-value', measure: 'revenue' }, '.'] }]), ajv.errorsText(validate.errors));
  assert.ok(!valid([{ tag: 'bi-markdown', children: [{ tag: 'strong', children: ['x'] }] }]), 'no element but a value');
  assert.ok(!valid([{ tag: 'bi-markdown', children: [{ tag: 'bar-chart', measure: 'revenue' }] }]), 'no chart');

  // Without the descriptions of the attributes: the same rules, three times smaller
  const compact = dashboardJsonSchema({ descriptions: false });
  assert.ok(JSON.stringify(compact).length * 2.5 < JSON.stringify(schema).length);
  assert.ok(ajv.compile(compact)({ dashboard: DASHBOARD.slice(0, 3) }));
  assert.deepEqual(compact.$defs.element.properties.tag.enum, LAYOUT_TAGS);
});

test('<bi-markdown> in JSON: the Markdown as texts, written unindented and escaped, and read back the same', () => {
  const json = [{ tag: 'bi-markdown', children: ['## What happened\n\nRevenue reached **', { tag: 'bi-value', measure: 'revenue', format: 'eur' }, '** & R&D <3.\n\n> A quote'] }];
  const html = dashboardToHtml(json);
  assert.equal(html, '<bi-markdown>## What happened\n\nRevenue reached **<bi-value measure="revenue" format="eur"></bi-value>** &amp; R&amp;D &lt;3.\n\n&gt; A quote</bi-markdown>');
  assert.deepEqual(dashboardFromHtml(html), json);
  assert.deepEqual(validateDashboardJson(json).errors, []);
});
