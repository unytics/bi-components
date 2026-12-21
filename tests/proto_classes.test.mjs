// PROTOTYPE (docs/proto/classes-vs-objects.md): components written as classes of the library's bases, read outside
// the page as their objects are: the registry, the manifest, the validator, the reference, the outputs, the CLI.
// In a process of its own (node --test runs each file alone): the classes take the tags of the object form.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { define, definitionOf } from '../src/registry.js';
import '../src/definition_check.js';
import { BASES, EChartsElement, Element, definitionOfClass } from '../src/component_class.js';
import { componentsReference } from '../src/manifest.js';
import { validateDashboard } from '../src/validate.js';
import { planOutputs, renderOutputs, verdictTable } from '../src/outputs/index.js';
import defineAll from '../docs/examples/custom-components/classes/index.js';
import gauge from '../docs/examples/custom-components/classes/gauge.js';
import makeObjectGauge from '../docs/examples/custom-components/components/gauge.js';

const FOLDER = new URL('../docs/examples/custom-components/', import.meta.url);
const CLI = new URL('../bin/bi-components.mjs', import.meta.url).pathname;
const MODULE = new URL('classes/index.js', FOLDER).pathname;
const defined = defineAll({ define, ...BASES });

test('classes: read into the same definition as their object, in Node without a DOM', () => {
  assert.deepEqual(defined.map((entry) => entry.tag), ['my-gauge', 'my-choropleth-map', 'my-tile-map']);
  // The class and the object of <my-gauge>: the same data
  const fromClass = definitionOfClass(gauge(BASES));
  const fromObject = makeObjectGauge();
  for (const key of ['tag', 'type', 'summary', 'attributes']) {
    assert.deepEqual(fromClass[key], fromObject[key], key);
  }
  assert.equal(typeof fromClass.render, 'function');
  // update and unmount are the methods of the element
  const tiles = definitionOf('my-tile-map');
  assert.equal(tiles.type, 'element');
  assert.equal(typeof tiles.update, 'function');
  assert.equal(typeof tiles.unmount, 'function');
  assert.deepEqual(definitionOf('score-card').manifest.kind, 'value');
});

test('classes: what a class gets wrong, said when it is defined', () => {
  assert.throws(() => define(class extends EChartsElement {
    static tag = 'acme-wrong';
    static summary = 's';
    render() {
      return {};
    }
  }), /<acme-wrong>: render is static/);
  assert.throws(() => define(class extends EChartsElement {
    static tag = 'acme-mapped';
    static summary = 's';
    static render() {
      return {};
    }

    update() {}
  }), /update and unmount are hooks of an Element/);
  assert.throws(() => define(class extends Element {
    static tag = 'bar-gauge';
    static summary = 's';
    static render() {
      return '';
    }
  }), /starts with "bar-", a prefix of the library/);
  assert.throws(() => define(class NotOurs {}), /takes one object|is not the name/);
});

test('classes: in the reference a model reads, and the validator checks their attributes', () => {
  const reference = componentsReference();
  assert.match(reference, /<my-gauge>: A measure against its maximum, as a gauge\./);
  assert.match(reference, /<my-tile-map>: The countries coloured by a measure over the tiles of a map/);
  const page = validateDashboard(readFileSync(new URL('classes.html', FOLDER), 'utf8'));
  assert.deepEqual(page.errors, []);
  const wrong = validateDashboard('<my-tile-map measure="revenue" by="country" tiles="http://x"></my-tile-map><my-gauge measure="revenue" maxx="3"></my-gauge>');
  assert.match(wrong.errors[0].message, /<my-tile-map>: tiles is an https address/);
  assert.match(wrong.warnings.find((one) => one.code === 'unknown-attribute').message, /<my-gauge> has no "maxx" attribute.*Did you mean "max"/);
});

test('classes: a page that writes its data in a block of JSON and its drawing as a class, read without running it', () => {
  const html = readFileSync(new URL('inline-class.html', FOLDER), 'utf8');
  const result = validateDashboard(html);
  assert.deepEqual(result.errors, []);
  const wrong = validateDashboard(html.replace(' target="2000000"', ''));
  assert.match(wrong.errors.map((one) => one.message).join('\n'), /<acme-target-gauge> needs a "target" attribute/);
});

// The answers of the plan of a document: a row per country
function answersOf(plan) {
  const answers = { contract: 2, computed_at: '2026-12-01T06:00:00Z', as_of: '2026-12-01', answers: {} };
  const COUNTRIES = { France: 64036, Germany: 47935, Spain: 30021, Italy: 32340 };
  for (const query of plan.queries) {
    const by = query.spec.dimensions?.length;
    answers.answers[query.key] = {
      columns: [...(by ? [{ name: 'country', label: 'Country' }] : []), { name: 'revenue', label: 'Revenue', format: 'eur' }],
      rows: by ? Object.entries(COUNTRIES).map(([country, revenue]) => ({ country, revenue })) : [{ revenue: 174332 }],
      meta: {},
    };
  }
  return answers;
}

test('classes: the outputs draw the echarts ones in Node, from their static render', async () => {
  const table = verdictTable();
  assert.equal(table['my-gauge'].png, 'pass');
  assert.equal(table['my-tile-map'].png, 'refused');
  const html = `
    <my-choropleth-map id="map" measure="revenue" by="country"></my-choropleth-map>
    <my-gauge id="gauge" measure="revenue" max="250000"></my-gauge>
    <output-email include="#map, #gauge"></output-email>
    <output-png include="#map, #gauge"></output-png>`;
  const rendered = await renderOutputs(html, answersOf(planOutputs(html, { today: '2026-12-01' })), { now: '2026-12-01T07:00:00Z' });
  const report = JSON.parse(new TextDecoder().decode(rendered.files.find((one) => one.name === 'report.json').bytes));
  assert.deepEqual(report.outputs.flatMap((output) => output.messages.filter((one) => one.level === 'error')), []);
  const email = new TextDecoder().decode(rendered.files.find((one) => one.name === 'email.html').bytes);
  assert.equal((email.match(/<img /g) || []).length, 2);
  const png = rendered.files.find((one) => one.type === 'image/png' && !one.name.startsWith('email/'));
  assert.ok(png && png.bytes.length > 10000, 'a PNG of the map and the gauge');
});

test('classes: the CLI loads a module of classes (--components): manifest, validate, render', () => {
  const manifest = JSON.parse(execFileSync(process.execPath, [CLI, 'manifest', '--components', MODULE], { encoding: 'utf8' }));
  assert.equal(manifest.tags['my-gauge'].kind, 'chart');
  assert.equal(manifest.tags['my-tile-map'].attributes.tiles.default, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  let output = '';
  try {
    execFileSync(process.execPath, [CLI, 'validate', '-', '--components', MODULE], { input: '<my-gauge measure="revenue" max="x"></my-gauge>', encoding: 'utf8' });
  }
  catch (error) {
    output = error.stdout;
  }
  assert.match(output, /max="x" is not a whole number/);
});
