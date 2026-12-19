// The components a dashboard defines in its own <script>, read as text and never run (src/inline_definitions.js):
// what is read, what is not, and what is not a definition of the library. The validator and the outputs made on a
// server use it; tests/fixtures/validate_dashboard.json holds the cases both validators (JavaScript, Python) share.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inlineDefinitions, scriptsOf } from '../src/inline_definitions.js';
import { SHARED_ATTRIBUTES } from '../src/manifest.js';
import { planOutputs, renderOutputs, checkOutputs, parseTree } from '../src/outputs/index.js';
import { checkOutputs as checkInPage } from '../src/outputs/check.js';

const read = (html) => inlineDefinitions(scriptsOf(html), { attributes: SHARED_ATTRIBUTES, tags: ['bar-chart'] });

test('inline definitions: the scripts that hold code, never a file, data or a comment', () => {
  const html = [
    '<!-- <script>define({ tag: "x-commented" })</script> -->',
    '<script src="app.js"></script>',
    '<script type="application/json">{"tag": "x-data"}</script>',
    '<script type="module">define({ tag: \'x-module\' })</script>',
    '<SCRIPT>BIComponents.define({ tag: "x-classic" })</SCRIPT>',
  ].join('\n');
  assert.deepEqual(read(html).definitions.map((definition) => definition.tag), ['x-module', 'x-classic']);
});

test('inline definitions: define of the library only, outside strings, templates (their expressions too), comments and regular expressions', () => {
  const html = `<script>
    customElements.define('x-element', class extends HTMLElement {});
    function define(x) { return x; }
    const text = "define({ tag: 'x-string' })";
    const template = \`define({ tag: 'x-template' }) \${ define({ tag: 'x-inside', manifest: {} }) }\`;
    const pattern = /define\\({ tag: 'x-regex' }\\)/;
    other.define({ tag: 'x-other' });
    BIComponents.define(make());
    window.BIComponents.define({ tag: 'x-window', manifest: { kind: 'table', summary: 's', example: 'e', attributes: {} }, html: { render: () => '' } });
  </script>`;
  const { definitions, unread } = read(html);
  assert.deepEqual(definitions.map((definition) => definition.tag), ['x-window']);
  // A definition that is not written as an object: its tag is not known
  assert.deepEqual(unread, [html.indexOf('define(make())')]);
  assert.deepEqual(definitions[0].problems, []);
  assert.equal(definitions[0].level, 'html');
});

test('inline definitions: values and the attributes of the library are read, anything computed is not', () => {
  const html = `<script>
    define({
      tag: 'my-bars', query: { multi: false },
      manifest: { kind: 'table', summary: 'Bars, "in" HTML.\\n', example: \`<my-bars measure="x"></my-bars>\`, requires: attributes.MEASURE_REQUIRED,
        attributes: { ...BIComponents.attributes.SHAPE_QUERY, 'bar-color': { type: 'color', description: 'The colour.', values: ['red', 1.5e2, true, null] } } },
      html: { render(answer, ctx) { return ''; } },
    });
    define({ tag: 'my-map', manifest: { kind: 'chart', summary: \`\${name}\`, example: 'e', attributes: { ...mine } }, element: class {} });
  </script>`;
  const [bars, map] = read(html).definitions;
  assert.deepEqual([bars.manifest.kind, bars.manifest.summary, bars.manifest.example, bars.manifest.requires, bars.multi], ['table', 'Bars, "in" HTML.\n', '<my-bars measure="x"></my-bars>', [['measure']], false]);
  assert.deepEqual(bars.manifest.attributes['bar-color'], { type: 'color', description: 'The colour.', values: ['red', 150, true, null] });
  assert.deepEqual(bars.manifest.attributes.measure, SHARED_ATTRIBUTES.SHAPE_QUERY.measure);
  assert.deepEqual([map.manifest.summary, map.manifest.attributes, map.level, map.problems], ['', null, 'element', []]);
});

test('inline definitions: the outputs made on a server draw a table of their data, a page reads them from its registry', async () => {
  const html = `<script>(window.BIComponentsReady ||= []).push(({ define, attributes }) => define({ tag: 'my-bars', manifest: { kind: 'table', summary: 's', example: 'e', attributes: attributes.SHAPE_QUERY }, html: { render: () => '' } }));</script>
<my-bars id="bars" measure="revenue" by="country"></my-bars>
<output-email include="#bars"></output-email>
<output-png include="#bars"></output-png>`;
  const plan = planOutputs(html, { today: '2026-12-14' });
  assert.deepEqual(plan.queries.map((query) => [query.spec.measures, query.spec.dimensions]), [[['revenue'], ['country']]]);
  const problems = checkOutputs(parseTree(html));
  assert.deepEqual(problems.map((problem) => `${problem.level} ${problem.code} ${problem.message}`), [
    'warning output-simplified <my-bars id="bars"> is defined in a script of the page: the email shows a table of its data.',
    'error output-refused <my-bars id="bars"> is defined in a script of the page: <output-png> draws the charts of the library and of the components it loads.',
    'error output-refused <output-png> draws charts, and its selection has none: include a chart (include="#countries").',
  ]);
  // In a page (bi-components-outputs.js), the registry holds what its scripts defined: nothing is read
  assert.deepEqual(checkInPage(parseTree(html)).filter((problem) => problem.tag === 'my-bars'), []);
  const key = plan.queries[0].key;
  const answers = { contract: 2, computed_at: '2026-12-14T08:00:00Z', as_of: '2026-12-14', timezone: 'UTC', state: plan.state, answers: { [key]: { contract: 2, columns: [{ name: 'country' }, { name: 'revenue' }], rows: [{ country: 'France', revenue: 12 }] } }, errors: {} };
  const { report, files } = await renderOutputs(html, answers, { outputs: ['email'] });
  assert.equal(report.outputs[0].ok, true);
  // Its rows as a table, in the text of the email (base64)
  assert.ok(Buffer.from(files[0].bytes).toString('utf8').includes(Buffer.from('France | 12\n').toString('base64')));
});
