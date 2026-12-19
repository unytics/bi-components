// A component defined outside the library (BIComponents.define, src/registry.js): the reference a model reads knows
// it, the validator checks it as any tag, the plan of the outputs asks its query and the outputs draw it, with the
// defaults of its level (an image of its option, a table of its answer in a message). And what define refuses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { define, definitionOf, queryOf } from '../src/registry.js';
import * as ATTRIBUTES from '../src/attributes.js';
import { MANIFEST, componentsReference } from '../src/manifest.js';
import { validateDashboard } from '../src/validate.js';
import { planOutputs, renderOutputs, verdictTable } from '../src/outputs/index.js';
import { refuse } from '../src/components/chart_shapes.js';

// A gauge: one measure, drawn by ECharts, with its own check
const GAUGE = define({
  tag: 'acme-gauge',
  manifest: {
    kind: 'chart',
    summary: 'One measure on a dial, from 0 to max.',
    example: '<acme-gauge measure="nps" max="100"></acme-gauge>',
    requires: [['measure']],
    attributes: {
      ...ATTRIBUTES.SHAPE_CHART,
      max: { type: 'integer', description: 'The end of the dial (100).' },
    },
  },
  query: {
    check({ max }) {
      if (max !== undefined && !(Number(max) > 0)) {
        throw refuse('invalid-value', 'max takes a number above 0: max="100".');
      }
    },
  },
  option(answer, ctx) {
    const measure = ctx.spec.measures[0];
    const value = answer.rows[0]?.[measure] ?? null;
    return {
      series: [{
        type: 'gauge',
        min: 0,
        max: Number(ctx.attr('max')) || 100,
        itemStyle: { color: ctx.colors.primary },
        detail: { formatter: () => ctx.format(value, ctx.formatOf(measure)), color: ctx.colors.text },
        data: [{ value, name: ctx.label(measure) }],
      }],
    };
  },
});

// A key figure of its own, and an element the outputs cannot draw
define({
  tag: 'acme-big-number',
  manifest: { kind: 'value', summary: 'A figure, very large.', example: '<acme-big-number measure="revenue"></acme-big-number>', requires: [['measure']], attributes: { ...ATTRIBUTES.VALUE_QUERY } },
  figure: { css: '.big { font-size: 4em; }', html: (figure, ctx) => `<p class="big">${ctx.escape(figure.value)}</p>` },
});
define({
  tag: 'acme-notes',
  manifest: { kind: 'explore', summary: 'Notes on the page.', example: '<acme-notes></acme-notes>', attributes: { title: ATTRIBUTES.title } },
  element: class {},
});

test('define: the manifest and the reference a model reads know the new tags', () => {
  assert.equal(MANIFEST.tags['acme-gauge'], GAUGE.manifest);
  const reference = componentsReference();
  assert.match(reference, /<acme-gauge measure="nps" max="100"><\/acme-gauge>\n<acme-gauge>: One measure on a dial, from 0 to max\./);
  assert.match(reference, /- max: The end of the dial \(100\)\./);
  assert.match(reference, /<acme-big-number>: A figure, very large\./);
});

test('define: the validator checks the new tag as any other, with its own checks', () => {
  const ok = validateDashboard('<acme-gauge measure="nps" max="10"></acme-gauge>');
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.warnings.filter((warning) => /not a component/.test(warning.message)), []);
  const missing = validateDashboard('<acme-gauge></acme-gauge>');
  assert.deepEqual(missing.errors.map((error) => error.code), ['missing-attribute']);
  const wrong = validateDashboard('<acme-gauge measure="nps" max="0" maxx="10"></acme-gauge>');
  assert.deepEqual(wrong.errors.map((error) => [error.code, error.message]).filter(([code]) => code === 'invalid-value'), [['invalid-value', 'max takes a number above 0: max="100".']]);
  // An attribute that looks like one of its own: "Did you mean max?"
  assert.deepEqual(wrong.warnings.map((warning) => warning.message), ['<acme-gauge> has no "maxx" attribute: it is ignored. Did you mean "max"?']);
});

test('define: its query is the same in the page and in the plan of the outputs', () => {
  const attrs = { measure: 'nps', max: '10' };
  assert.deepEqual(queryOf(definitionOf('acme-gauge'), attrs, {}), queryOf(GAUGE, attrs, {}));
  const plan = planOutputs('<acme-gauge id="g" measure="nps"></acme-gauge><output-email include="#g"></output-email>', { today: '2026-12-01' });
  assert.equal(plan.queries.length, 1);
  assert.deepEqual(plan.queries[0].spec.measures, ['nps']);
  assert.deepEqual(plan.queries[0].components, ['#g']);
});

test('define: the outputs draw it with the defaults of its level', async () => {
  const table = verdictTable();
  assert.deepEqual(table['acme-gauge'], { email: 'pass', teams: 'simplified', slack: 'simplified', google_chat: 'simplified', xlsx: 'pass', png: 'pass' });
  assert.deepEqual(table['acme-big-number'], { email: 'pass', teams: 'pass', slack: 'pass', google_chat: 'pass', xlsx: 'pass', png: 'refused' });
  assert.deepEqual(new Set(Object.values(table['acme-notes'])), new Set(['refused']));

  const html = `<h1>NPS</h1>
<acme-gauge id="g" measure="nps" format="int"></acme-gauge>
<acme-big-number id="b" measure="revenue" format="eur"></acme-big-number>
<output-slack include="#g, #b"></output-slack>
<output-png include="#g"></output-png>`;
  const plan = planOutputs(html, { today: '2026-12-01' });
  const answers = { contract: 2, computed_at: '2026-12-01T06:00:00Z', as_of: '2026-12-01', answers: {} };
  for (const query of plan.queries) {
    answers.answers[query.key] = query.spec.measures[0] === 'nps'
      ? { columns: [{ name: 'nps', label: 'NPS' }], rows: [{ nps: 42 }], meta: {} }
      : { columns: [{ name: 'revenue', label: 'Revenue' }], rows: [{ revenue: 1234 }], meta: {} };
  }
  const rendered = await renderOutputs(html, answers, { now: '2026-12-01T07:00:00Z' });
  const slack = JSON.parse(new TextDecoder().decode(rendered.files.find((file) => file.name === 'slack.json').bytes));
  // The gauge, a table of its answer; the figure, a key figure
  const table_ = slack.blocks.find((block) => block.type === 'table');
  assert.deepEqual(table_.rows.map((row) => row.map((cell) => cell.text)), [['NPS'], ['42']]);
  assert.ok(slack.blocks.some((block) => block.type === 'section' && block.fields?.some((field) => /Revenue\n\*€1,234\*/.test(field.text))));
  // The PNG: the option of the gauge, drawn by ECharts in Node, at the size of the image
  const png = rendered.files.find((file) => file.type === 'image/png');
  if (png) {
    assert.equal(new DataView(png.bytes.buffer, png.bytes.byteOffset).getUint32(16), 1200);
  }
  else {
    assert.ok(rendered.reports.some((report) => /echarts|resvg/i.test(JSON.stringify(report))), 'without ECharts in Node, the PNG says why');
  }
});

test('define: what it refuses, with what to write instead', () => {
  const base = { manifest: { kind: 'chart', summary: 's', example: 'e', attributes: {} }, option: () => ({}) };
  assert.throws(() => define({ ...base, tag: 'gauge' }), /is not the name of a custom element/);
  assert.throws(() => define({ ...base, tag: 'acme-gauge' }), /<acme-gauge> is already defined/);
  assert.throws(() => define({ ...base, tag: 'score-card' }), /<score-card> is already defined/);
  // The prefixes of the library are kept for the tags it may add
  assert.throws(() => define({ ...base, tag: 'bar-gauge' }), /starts with "bar-", a prefix of the library.*acme-gauge/);
  assert.throws(() => define({ ...base, tag: 'bi-gauge' }), /prefix of the library/);
  assert.throws(() => define({ ...base, tag: 'data-gauge' }), /prefix of the library/);
  assert.throws(() => define({ ...base, tag: 'acme-x', manifest: { ...base.manifest, kind: 'layout' } }), /manifest\.kind is one of chart, value, table, explore, filter/);
  assert.throws(() => define({ ...base, tag: 'acme-y', figure: { html: () => '' } }), /draws with one of option.*it has option and figure/);
  assert.throws(() => define({ tag: 'acme-z', manifest: base.manifest }), /it has none/);
});
