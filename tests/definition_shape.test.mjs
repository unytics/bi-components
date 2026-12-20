// PROTOTYPE (branch claude/proto-two-types): the short shape of a definition (src/definition_shape.js), and the same
// cases read by the Python package (python/tests/test_definition_shape.py, tests/fixtures/definition_shape.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fromShape, typedAttributes } from '../src/definition_shape.js';
import { define, definitionOf } from '../src/registry.js';
import { readBlock } from '../src/definition_blocks.js';
import { SHARED_ATTRIBUTES, componentsReference } from '../src/manifest.js';
import { optionContext, attrOf } from '../src/definition_context.js';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/definition_shape.json', import.meta.url), 'utf8'));

test('the short shape: the manifest and the query derived, as the fixture says (Python reads the same)', () => {
  for (const { definition, result, error } of FIXTURE.cases) {
    if (error) {
      assert.throws(() => fromShape(definition, FIXTURE.shared), (thrown) => thrown.message === error, definition.tag);
    }
    else {
      assert.deepEqual(JSON.parse(JSON.stringify(fromShape(definition, FIXTURE.shared))), result, definition.tag);
    }
  }
});

test('the short shape: attributes typed, with their defaults', () => {
  const attributes = { measure: { type: 'measures' }, max: { type: 'integer', default: 100 }, on: { type: 'boolean' }, name: { type: 'text' } };
  assert.deepEqual(typedAttributes(attributes, { measure: 'sum(a), round(avg(b), 2)', max: '250', 'param-x': '1' }), { measure: ['sum(a)', 'round(avg(b), 2)'], max: 250, on: false, name: null, 'param-x': '1' });
  assert.deepEqual(typedAttributes(attributes, { max: 'abc', on: '' }).max, 100);
  assert.equal(typedAttributes(attributes, { on: '' }).on, true);
});

test('the short shape: a gauge of ten lines, defined, in the reference, drawn from ready values', () => {
  define({
    tag: 'acme-short-gauge',
    type: 'echarts',
    summary: 'A measure against its maximum, as a gauge.',
    attributes: { measure: { required: true }, max: { type: 'integer', default: 100, description: 'The end of the gauge.' } },
    render: ({ value, attrs }, { format }) => ({ series: [{ type: 'gauge', max: attrs.max, data: [{ value }], detail: { formatter: format(value) } }] }),
  });
  const definition = definitionOf('acme-short-gauge');
  assert.equal(definition.level, 'option');
  assert.equal(definition.manifest.kind, 'chart');
  assert.match(componentsReference(), /<acme-short-gauge>: A measure against its maximum, as a gauge\./);
  const answer = { columns: [{ name: 'nps', format: 'pct' }], rows: [{ nps: 0.42 }], meta: {} };
  const option = definition.option(answer, optionContext(answer, { spec: { measures: ['nps'] }, attr: attrOf({ measure: 'nps' }) }));
  assert.deepEqual(option.series[0].max, 100);
  assert.deepEqual(option.series[0].data, [{ value: 0.42 }]);
  assert.equal(option.series[0].detail.formatter, '42%');
  assert.throws(() => define({ tag: 'acme-short-two', type: 'echarts', summary: 's', option: () => ({}) }), /<acme-short-two> of type echarts has no option: it takes/);
  assert.throws(() => define({ tag: 'acme-short-three', type: 'element', summary: 's' }), /<acme-short-three> of type element needs render\(data, ctx\)/);
});

test('the short shape in a block of JSON: read as a manifest, what is code refused', () => {
  const block = (data) => readBlock(JSON.stringify(data), { attributes: SHARED_ATTRIBUTES, tags: ['bar-chart'] });
  const read = block({ tag: 'my-gauge', type: 'echarts', summary: 'A gauge.', attributes: { measure: { required: true } } });
  assert.deepEqual(read.problems, []);
  assert.deepEqual(read.definition.manifest.requires, [['measure']]);
  assert.equal(read.definition.manifest.attributes.measure.type, 'measure');
  assert.deepEqual(block({ tag: 'my-gauge', type: 'echarts', summary: 'A gauge.', render: 'x' }).problems, ["BIComponents.define refuses <my-gauge>: its block holds tag, type, kind, summary, example, attributes, check, query, uses, scope: write render in define({ tag: 'my-gauge', render }) of its script."]);
  assert.deepEqual(block({ tag: 'my-gauge', type: 'svg', summary: 'A gauge.' }).problems, ['BIComponents.define refuses <my-gauge>: type is "echarts" (render returns an ECharts option) or "element" (render returns HTML, or mount and update draw), not "svg".']);
});
