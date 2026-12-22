// The components a dashboard defines itself (src/definition_blocks.js): what the validators read is a block of JSON,
// <script type="application/json" data-bi-definition>, never the script that draws. The outputs made on a server read
// the same block. tests/fixtures/validate_dashboard.json holds the cases both validators (JavaScript, Python) share.
import test from 'node:test';
import assert from 'node:assert/strict';
import { definitionBlocks, oldDefinitions, readBlock } from '../src/definition_blocks.js';
import { SHARED_ATTRIBUTES, componentsReference, DEFINE_TEXT } from '../src/manifest.js';
import { validateDashboard } from '../src/validate.js';
import { planOutputs, renderOutputs, checkOutputs, parseTree } from '../src/outputs/index.js';
import { checkOutputs as checkInPage } from '../src/outputs/check.js';

const BARS = '<script type="application/json" data-bi-definition>{"tag": "my-bars", "type": "element", "summary": "s", "attributes": {"measure": {"required": true}, "by": {}}}</script>';

test('definition blocks: the blocks of a page, never in a comment, nor a script of JSON without the attribute', () => {
  const html = [
    '<!-- <script type="application/json" data-bi-definition>{"tag": "x-commented"}</script> -->',
    '<script type="application/json">{"tag": "x-data"}</script>',
    '<SCRIPT TYPE="Application/JSON" data-bi-definition="">{"tag": "x-upper"}</SCRIPT>',
    BARS,
  ].join('\n');
  assert.deepEqual(definitionBlocks(html).map((block) => JSON.parse(block.text).tag), ['x-upper', 'my-bars']);
});

test('definition blocks: the attributes of the library are named, the keys written over them, a type replaces them', () => {
  const { definition, problems } = readBlock('{"tag": "my-gauge", "type": "echarts", "summary": "s", "attributes": {"measure": {"required": true}, "max": {"type": "integer", "description": "The end."}, "height": {"type": "text", "description": "Mine."}, "download": false, "title": {"default": "NPS"}}}', { attributes: SHARED_ATTRIBUTES });
  assert.deepEqual(problems, []);
  assert.equal(definition.type, 'echarts');
  assert.equal(definition.manifest.kind, 'chart');
  assert.equal(definition.manifest.example, '<my-gauge measure="revenue"></my-gauge>');
  assert.deepEqual(definition.manifest.requires, [['measure']]);
  assert.equal(definition.manifest.attributes.measure, SHARED_ATTRIBUTES.LIBRARY.measure);
  assert.deepEqual(definition.manifest.attributes.height, { type: 'text', description: 'Mine.' });
  assert.deepEqual(definition.manifest.attributes.title, { ...SHARED_ATTRIBUTES.LIBRARY.title, default: 'NPS' });
  assert.ok(!('download' in definition.manifest.attributes));
  assert.deepEqual(Object.keys(definition.manifest.attributes), ['measure', 'max', 'height', 'title', 'table', 'where', 'date-column', 'format']);
  assert.equal(definition.query.multi, false);
  // The code is in the script; an earlier shape says what to write
  assert.match(readBlock('{"tag": "my-gauge", "type": "echarts", "summary": "s", "render": 1}', { attributes: SHARED_ATTRIBUTES }).problems[0], /write render in define\(\{ tag: 'my-gauge', render \}\) of its script/);
  assert.match(readBlock('{"tag": "my-gauge", "manifest": {}}', { attributes: SHARED_ATTRIBUTES }).problems[0], /manifest is not written any more/);
});

test('definition blocks: a script whose data is in the code is an earlier form, refused; define() of another library is not one', () => {
  const html = `<script>
  (window.BIComponentsReady ||= []).push(({ define }) => define({ tag: 'my-bars', type: 'element', summary: 'Bars.', render: () => '' }));
</script>
<script>define(['jquery'], function ($) { return {}; });</script>
<script src="components.js"></script>`;
  assert.deepEqual(oldDefinitions(html), [0]);
  const { errors } = validateDashboard(html);
  assert.deepEqual(errors.map((error) => `${error.code} ${error.line}`), ['invalid-definition 1']);
  assert.match(errors[0].message, /<script type="application\/json" data-bi-definition> before it/);
});

test('definition blocks: the reference a model reads says how to write one only when the Host asks', () => {
  assert.ok(!componentsReference().includes('## Components of your own'));
  assert.ok(componentsReference(undefined, { define: true }).endsWith(`${DEFINE_TEXT}\n`));
  // Its example is a dashboard the validator accepts
  const example = DEFINE_TEXT.split('\n').filter((line) => !line.startsWith('#') && !line.startsWith('- ') && !line.startsWith('When ')).join('\n');
  const { errors, warnings } = validateDashboard(`${example}\n<my-gauge measure="nps" max="80"></my-gauge>`, { setup: 'sandbox' });
  assert.deepEqual([errors, warnings], [[], []]);
});

test('definition blocks: the outputs made on a server draw a table of their data, a page reads them from its registry', async () => {
  const html = `${BARS}
<script>(window.BIComponentsReady ||= []).push(({ define }) => define({ tag: 'my-bars', render: () => '' }));</script>
<my-bars id="bars" measure="revenue" by="country"></my-bars>
<output-email include="#bars"></output-email>
<output-png include="#bars"></output-png>`;
  const plan = await planOutputs(html, { today: '2026-12-14' });
  assert.deepEqual(plan.queries.map((query) => [query.spec.measures, query.spec.dimensions]), [[['revenue'], ['country']]]);
  const problems = checkOutputs(parseTree(html));
  assert.deepEqual(problems.map((problem) => `${problem.level} ${problem.code} ${problem.message}`), [
    'warning output-simplified <my-bars id="bars"> is defined in a script of the page: the email shows a table of its data.',
    'error output-refused <my-bars id="bars"> is defined in a script of the page: <output-png> draws the charts of the library and of the components it loads.',
    'error output-refused <output-png> draws charts, and its selection has none: include a chart (include="#countries").',
  ]);
  // In a page (bi-components-outputs.js), the registry holds what the page defined: nothing is read
  assert.deepEqual(checkInPage(parseTree(html)).filter((problem) => problem.tag === 'my-bars'), []);
  const key = plan.queries[0].key;
  const answers = { contract: 2, computed_at: '2026-12-14T08:00:00Z', as_of: '2026-12-14', timezone: 'UTC', state: plan.state, answers: { [key]: { contract: 2, columns: [{ name: 'country' }, { name: 'revenue' }], rows: [{ country: 'France', revenue: 12 }] } }, errors: {} };
  const { report, files } = await renderOutputs(html, answers, { outputs: ['email'] });
  assert.equal(report.outputs[0].ok, true);
  // Its rows as a table, in the text of the email (base64)
  assert.ok(Buffer.from(files[0].bytes).toString('utf8').includes(Buffer.from('France | 12\n').toString('base64')));
});
