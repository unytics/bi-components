// src/manifest.js describes every tag and attribute for models and tools. These tests keep it true: what the
// components define and read is in the manifest, what the manifest says exists is read by a component, and
// what a dashboard may use is in docs/reference/components.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { MANIFEST, componentsReference } from '../src/manifest.js';
import { validateDashboard } from '../src/validate.js';
import { definitions } from '../src/registry.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const sources = [
  ...readdirSync(new URL('../src/components/', import.meta.url), { recursive: true }).filter((file) => file.endsWith('.js')).map((file) => read(`../src/components/${file}`)),
  read('../src/connectors/http-api.js'),
  read('../src/connectors/cube.js'),
  read('../src/connectors/supabase.js'),
  read('../src/connectors/claude-mcp.js'),
  read('../src/query_spec.js'),
];
const documentation = read('../docs/reference/components.md');

// Names the extraction below takes for attributes and that are not: options of the page given as the second
// argument of choice() in query_spec.js, with their default
// (from: a component the page script writes in a slot, never one of the page: docs/reference/outputs.md, The page script)
// (for: an attribute of any element, read by src/components/outputs.js, not of one tag: docs/reference/components.md, Attributes of the output tags)
const NOT_ATTRIBUTES = new Set(['date_granularity', 'period_comparison_method', 'month', 'for', 'from']);

// Every attribute a component reads: getAttribute('x'), hasAttribute('x'), this.attr('x', 'y'), and in
// query_spec.js get('x', 'y'), flag('x'), choice('x', 'y'). (as tests/components_properties.test.mjs)
function attributesRead() {
  const names = new Set();
  for (const source of sources) {
    // (get, flag and choice are the helpers of buildQuerySpec: `map.get('x')` or `customElements.get('x')` reads no attribute)
    for (const [, args] of source.matchAll(/(?:\b(?:getAttribute|hasAttribute|attr)|(?<![.\w])(?:get|flag|choice))\(((?:\s*'[\w-]+'\s*,?)+)\)/g)) {
      for (const [, name] of args.matchAll(/'([\w-]+)'/g)) {
        names.add(name);
      }
    }
    for (const [, list] of source.matchAll(/observedAttributes\(\)\s*\{\s*return \[([^\]]*)\]/g)) {
      for (const [, name] of list.matchAll(/'([\w-]+)'/g)) {
        names.add(name);
      }
    }
  }
  return new Set([...names].filter((name) => !NOT_ATTRIBUTES.has(name)));
}

// The tags of the elements of the page: customElements.define in a component, or a definition (src/registry.js),
// whose element src/components/defined.js defines
function tagsDefined() {
  const names = new Set(definitions().map((definition) => definition.tag));
  for (const source of sources) {
    for (const [, name] of source.matchAll(/customElements\.define\(\s*["']([\w-]+)["']/g)) {
      names.add(name);
    }
  }
  return names;
}

const tags = Object.entries(MANIFEST.tags);
const shown = (item) => !item.internal;
const sorted = (names) => [...names].sort();

test('the manifest has every tag the components define, and no other', () => {
  assert.deepEqual(sorted(Object.keys(MANIFEST.tags).filter((name) => !MANIFEST.tags[name].css)), sorted(tagsDefined()));
});

test('the tags of layout.css are in layout.css, with no attribute', () => {
  const layout = readFileSync(new URL('../src/layout.css', import.meta.url), 'utf8');
  const css = tags.filter(([, tag]) => tag.css);
  assert.deepEqual(css.map(([name]) => name).sort(), ['bi-dashboard', 'bi-row', 'script-slot']);
  for (const [name, tag] of css) {
    assert.equal(tag.kind, 'layout', name);
    assert.deepEqual(tag.attributes, {}, name);
    assert.match(layout, new RegExp(`:where\\([^)]*\\b${name}\\b`), name);
  }
  // The classes they replaced are gone (1.12.0)
  assert.doesNotMatch(layout, /\.bic-(row|dashboard)\b/);
});

test('the manifest has every attribute the components read, and no other', () => {
  const declared = new Set();
  for (const [, tag] of tags) {
    for (const [name, attribute] of Object.entries(tag.attributes)) {
      declared.add(name);
    }
  }
  const read_ = attributesRead();
  assert.deepEqual(sorted(read_).filter((name) => !declared.has(name)), [], 'read by a component, missing from src/manifest.js');
  assert.deepEqual(sorted(declared).filter((name) => !read_.has(name)), [], 'in src/manifest.js, read by no component');
});

test('every tag and attribute is well formed', () => {
  const types = ['measure', 'measures', 'dimension', 'dimensions', 'table', 'sql', 'enum', 'boolean', 'integer', 'css-length', 'format', 'formats', 'text', 'json', 'url'];
  const kinds = ['chart', 'value', 'table', 'filter', 'layout', 'source', 'explore', 'output'];
  for (const [name, tag] of tags) {
    assert.ok(kinds.includes(tag.kind), `${name}: kind`);
    assert.ok(tag.summary && tag.example, `${name}: summary and example`);
    assert.ok(!('deprecated' in tag) && !('replacedBy' in tag), `${name}: no old name is kept`);
    for (const group of tag.requires || []) {
      for (const attribute of group) {
        assert.ok(attribute in tag.attributes, `${name}: requires "${attribute}", which it does not have`);
      }
    }
    for (const [attribute, definition] of Object.entries(tag.attributes)) {
      assert.ok(types.includes(definition.type), `${name} ${attribute}: type`);
      assert.ok(definition.description, `${name} ${attribute}: description`);
      assert.ok(!('aliases' in definition), `${name} ${attribute}: no old spelling is kept`);
      assert.equal(['enum', 'formats'].includes(definition.type), Array.isArray(definition.values), `${name} ${attribute}: values go with enum and formats`);
      assert.ok(definition.draws === undefined || (definition.type === 'formats' && Array.isArray(definition.draws)), `${name} ${attribute}: draws go with formats`);
      assert.ok(definition.list === undefined || definition.type === 'enum', `${name} ${attribute}: list goes with enum`);
      assert.ok(definition.open === undefined || definition.type === 'enum', `${name} ${attribute}: open goes with enum`);
      assert.ok([undefined, 'table', 'semantic'].includes(definition.only), `${name} ${attribute}: only`);
    }
  }
});

// <tag a="1" b>  ->  ['a', 'b']
function attributesOf(openingTag) {
  const inside = openingTag.replace(/^<[\w-]+/, '').replace(/>$/, '');
  return [...inside.matchAll(/([\w-]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/g)].map((match) => match[1]);
}

test('each example uses its own tag, closed, and attributes it has', () => {
  for (const [name, tag] of tags) {
    const opening = tag.example.match(/^<([\w-]+)[^>]*>/);
    assert.equal(opening?.[1], name, `${name}: example`);
    assert.ok(tag.example.endsWith(`</${name}>`), `${name}: the example closes its tag`);
    for (const attribute of attributesOf(opening[0])) {
      // (id is an attribute of every element: an output is named by it in attach and for)
      assert.ok(tag.attributes[attribute] || attribute === 'id', `${name}: the example uses "${attribute}"`);
    }
    for (const group of tag.requires || []) {
      assert.ok(group.some((attribute) => attributesOf(opening[0]).includes(attribute)), `${name}: the example has none of ${group.join(', ')}`);
    }
  }
});

test('docs/reference/components.md mentions every tag and attribute a dashboard may use', () => {
  const missing = [];
  for (const [name, tag] of tags.filter(([, tag]) => shown(tag))) {
    const uses = [...documentation.matchAll(new RegExp(`<${name}(?![\\w-])[^>]*>`, 'g'))].map((match) => match[0]);
    if (!uses.length) {
      missing.push(`<${name}>`);
    }
    const used = new Set(uses.flatMap(attributesOf));
    for (const [attribute, definition] of Object.entries(tag.attributes)) {
      // in an example of the tag, or named in a text or a table: `attribute`, `attribute="..."`
      const named = new RegExp('`' + attribute + '(`|=)').test(documentation);
      if (shown(definition) && !used.has(attribute) && !named) {
        missing.push(`${name} ${attribute}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

// The size of the reference for a model, in characters (about 4 per token): a measure, not a freeze (the freeze
// of 1.8.0 was lifted on 8 December 2026). A change that makes the reference longer raises the budget, and says
// why. 1.8.0: 15,809 characters with a version. <tab-group> and the line on the layout
// (layout.css): 350 more. <source-cube> (Cube from the browser): 420 more. compare takes the comparisons an engine
// declares (yoy_364): 50 more. <measures-explorer> (every measure by every dimension, inspired by Rill): 920 more.
// <source-supabase> (Supabase from the browser): 700 more. <bi-row>, a tag with its example, instead of a class
// named in the line of <tab-group> (1.12.0): 18,337 -> 18,440, 105 more. <source-claude-mcp> came (18,807) and went:
// a page of Claude gets its connector with no tag, 18,440 again. The output tags (1.15.0, docs/reference/outputs.md: one
// page, every output): a group "Outputs" of six tags, their six shared attributes once, 2,650 more (21,082); a host
// that does not render outputs leaves it out with { outputs: false }. <bi-markdown> and <bi-value> (docs/reference/components.md):
// commentary in Markdown with its figures, in place of <inline-value>, 756 more (21,838); a line that repeats the line of
// an earlier tag is printed "as <tag>". <output-chat> renamed <output-google-chat>, its kind google_chat: 29 more (21,879).
// The tag of the explorer named after its measures (1.18.0): 3 more (21,882). The attribute variation of <score-card>,
// <bi-value> and <data-table>, a change read in points (answer contract 2): 210 more (22,092). The explorer made of
// components (view values, the prototype of a composed definition): <leaderboard-table>, <period-table> and
// <active-filters>, option-filter variable, score-card compact, delta, sets, selected and sparkline-compare: 2,936
// more (25,028). <script-slot> (1.45.0): 86 more (25,114). How a dashboard defines a component of its own when no tag fits is not in it: { define: true } adds it,
// for a Host that shows such dashboards (1,390 more).
const REFERENCE_BUDGET = 25114;

test('the reference for a model is short and leaves out what is internal', () => {
  const reference = componentsReference(MANIFEST, { version: '0.0.0' });
  // It goes in a prompt: what counts is its size, about 5,000 tokens at most, not its number of lines
  assert.ok(reference.length <= REFERENCE_BUDGET, `${reference.length} characters, for a budget of ${REFERENCE_BUDGET}: it goes in a prompt`);
  for (const [name, tag] of tags) {
    assert.equal(reference.includes(`<${name}`), shown(tag), name);
  }
  for (const hidden of ['select_tool', 'normalized']) {
    assert.ok(!reference.includes(hidden), hidden);
  }
  assert.match(reference, /^- compare \(year \| month \| previous\)/m);
});

test('the reference says each thing once: one format line, no attribute that repeats a measure name', () => {
  const reference = componentsReference(MANIFEST);
  assert.equal(reference.match(/^- format:/gm).length, 1);
  for (const removed of ['measures', 'formats', 'lines', 'right-axis', 'reference-line', 'reference-label', 'target-label', 'granularity', 'sparkline-granularity', 'sparkline-by', 'time-by', 'options']) {
    assert.doesNotMatch(reference, new RegExp(`^- ${removed}[ :]`, 'm'), removed);
    for (const [name, tag] of tags) {
      assert.ok(!(removed in tag.attributes), `${name} ${removed}`);
    }
  }
  for (const removed of ['ui-filter', 'date-range-filter', 'simple-value', 'tables-list-chart', 'table-description-chart', 'table-chart', 'date-range-picker', 'generic-chart', 'unytics-app']) {
    assert.ok(!MANIFEST.tags[removed], removed);
  }
});

test('the reference prints a list of shared attributes once, then names the tag it was printed for', () => {
  const reference = componentsReference(MANIFEST);
  const lists = reference.split('\n').filter((line) => line.startsWith('Shared attributes: ') && !line.includes(' as <'));
  assert.equal(new Set(lists).size, lists.length, 'a list printed twice');
  assert.match(reference, /<line-chart>: .*\nShared attributes: as <bar-chart>\.\n/);
  assert.match(reference, /<doughnut-chart>: .*\nShared attributes: as <pie-chart>\.\n/);
  // what a tag lacks, when that is shorter than what it has
  assert.match(reference, /<bar-chart>: .*\nShared attributes: all except variation, max-height\.\n/);
  assert.match(reference, /<data-table>: .*\nShared attributes: table, measure, sort-by, /);
});

test('the reference given with the capabilities of an engine leaves out what it refuses', () => {
  const full = componentsReference(MANIFEST);
  const named = componentsReference(MANIFEST, { capabilities: { modes: ['semantic'] } });
  assert.ok(named.length < full.length - 2000, `${named.length} characters, ${full.length} with everything`);
  // Named measures only: no SQL, no source (the engine is connected), no tag that lists the tables of the engine
  for (const absent of [/^- table:/m, /^- where:/m, /^- date-column:/m, /^- bins:/m, /table="/, /<source-/, /<tables-list/, /<table-columns/, /Only (with|without) table/]) {
    assert.doesNotMatch(named, absent);
  }
  assert.match(named, /^measure and by are names the server knows\./m);
  assert.match(named, /^<histogram-chart measure="orders" by="order_amount" bin-width="50"><\/histogram-chart>$/m);
  assert.match(named, /^<bar-chart-grid measure="orders" /m);
  assert.match(named, /^- compare \(year \| month \| previous\): /m);
  // SQL expressions only: no attribute only for named measures
  const sql = componentsReference(MANIFEST, { capabilities: { modes: ['table'] } });
  assert.match(sql, /^- where: /m);
  assert.match(sql, /<table-columns table="orders">/);
  assert.doesNotMatch(sql, /^- compare \(year \| month \| previous\): A comparison/m);
  assert.match(sql, /^- compare \(year \| month \| previous\): The change against a period/m);  // a key figure compares with table too
  assert.doesNotMatch(sql, /<source-/);
  // The examples for named measures are valid for such an engine
  for (const [name, tag] of tags.filter(([, definition]) => definition.semanticExample)) {
    const { errors } = validateDashboard(tag.semanticExample, { setup: 'sandbox', capabilities: { modes: ['semantic'] } });
    assert.deepEqual(errors, [], name);
  }
  // An engine that does not say (null): everything
  assert.equal(componentsReference(MANIFEST, { capabilities: null }), full);
  assert.equal(componentsReference(MANIFEST, { capabilities: { modes: ['semantic', 'table'] } }).includes('<source-table'), false);
});

test('the reference of a sandboxed dashboard leaves out what the frame refuses or ignores', () => {
  const full = componentsReference(MANIFEST);
  const sandboxed = componentsReference(MANIFEST, { setup: 'sandbox' });
  // The Host keeps the selection in the address; the frame has no network and refuses free SQL
  for (const absent of [/<url-state/, /<source-/, /^- where:/m]) {
    assert.match(full, absent);
    assert.doesNotMatch(sandboxed, absent);
  }
  assert.match(sandboxed, /^- table:/m);
  assert.equal(componentsReference(MANIFEST, { setup: 'page' }), full);
  const evals = componentsReference(MANIFEST, { setup: 'sandbox', capabilities: { modes: ['semantic'] } });
  assert.ok(evals.length < componentsReference(MANIFEST, { capabilities: { modes: ['semantic'] } }).length - 300);
});

test('the reference is the same from the published JSON manifest', () => {
  const published = JSON.parse(JSON.stringify(MANIFEST));
  assert.equal(componentsReference(published), componentsReference(MANIFEST));
});

test('a tag only lists the attributes it honours', () => {
  const has = (tag, attribute) => attribute in MANIFEST.tags[tag].attributes;
  // a table has no time column; a value alone has no title, no variation and no time series
  assert.deepEqual(['time'].filter((name) => has('data-table', name)), []);
  assert.deepEqual(['title', 'time', 'by', 'limit'].filter((name) => has('bi-value', name)), []);
  assert.deepEqual(Object.keys(MANIFEST.tags['bi-markdown'].attributes), []);
  assert.deepEqual(['time'].filter((name) => has('score-card', name)), []);
  // only key figures run spreadsheet patterns (one format); charts and tables draw their own words
  assert.equal(MANIFEST.tags['score-card'].attributes.format.type, 'format');
  assert.deepEqual(MANIFEST.tags['bar-chart'].attributes.format.draws, ['line', 'right']);
  assert.deepEqual(MANIFEST.tags['data-table'].attributes.format.draws, ['bar', 'heatmap', 'delta', 'sparkline']);
  assert.deepEqual(MANIFEST.tags['pie-chart'].attributes.format.draws, []);
  // several measures on bars, lines, areas, scatters, funnels, waterfalls and tables only
  assert.deepEqual(tags.filter(([, tag]) => shown(tag) && tag.attributes.measure?.type === 'measures').map(([name]) => name), ['bar-chart', 'line-chart', 'area-chart', 'scatter-chart', 'funnel-chart', 'waterfall-chart', 'data-table', 'measures-explorer']);
  assert.deepEqual(MANIFEST.tags['bar-chart-grid'].requires, [['measure']]);
});
