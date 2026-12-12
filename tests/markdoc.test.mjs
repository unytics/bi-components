// BI Components as Markdoc tags (packages/markdoc): written from the manifest, rendered by Markdoc as the elements
// of the library, checked by Markdoc and by the validator of the library, each problem with its line in the text.
// In a browser: tests/e2e/run.mjs ("conversation · Markdoc").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Markdoc from '@markdoc/markdoc';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MANIFEST } from '../src/manifest.js';
import { dashboardFromHtml } from '../src/dashboard_json.js';
import { markdocConfig, markdocSchema, renderMarkdoc, validateMarkdoc } from '../packages/markdoc/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const measures = JSON.parse(read('docs/examples/data/measures.json'));

test('the schema in the package is the one the manifest gives (npm run build writes it)', () => {
  assert.deepEqual(JSON.parse(read('packages/markdoc/bi-components.markdoc.json')), markdocSchema());
  const { tags } = markdocSchema();
  // Every tag but <bi-markdown>: a Markdoc page is already Markdown
  assert.deepEqual(Object.keys(tags), Object.keys(MANIFEST.tags).filter((tag) => !MANIFEST.tags[tag].internal && tag !== 'bi-markdown'));
  for (const [tag, schema] of Object.entries(tags)) {
    assert.equal(schema.render, tag);
    for (const attribute of Object.keys(schema.attributes)) {
      assert.ok(attribute === 'params' || (MANIFEST.tags[tag].attributes[attribute] && !MANIFEST.tags[tag].attributes[attribute].internal), `${tag} ${attribute}`);
    }
  }
  assert.equal(tags['bar-chart'].attributes.measure.required, true);
  assert.equal(tags['bar-chart'].attributes.horizontal.type, 'Boolean');
  assert.deepEqual(tags['bar-chart'].attributes.time.matches, ['day', 'week', 'month', 'quarter', 'year', true, false]);
  assert.equal(tags['bar-chart'].attributes.compare.matches, undefined, 'compare takes the comparisons an engine declares');
  assert.equal(tags['tab-group'].selfClosing, undefined);
  assert.equal(tags['source-view'].selfClosing, undefined);
  assert.equal(tags['bar-chart'].selfClosing, true);
});

const PAGE = `# Sales

{% period-filter default="365d" /%}

Revenue: {% bi-value measure="revenue" format="eur" /%}.

{% score-card measure="revenue" compare=true params={scope: "like_for_like"} .wide /%}

{% bar-chart measure=["revenue", "orders"] by="country" horizontal=true stacked=false limit=10 /%}

{% tab-group %}
## Trend
{% line-chart measure="revenue" time="month" /%}
## Table
{% data-table by="category" measure="revenue" totals=true /%}
{% /tab-group %}

{% source-view name="big_orders" %}
\`\`\`sql
select * from orders where revenue > 100
\`\`\`
{% /source-view %}
`;

test('a page: each tag becomes its element, with its attributes as HTML has them', () => {
  const html = renderMarkdoc(PAGE);
  assert.match(html, /<h1>Sales<\/h1>/);
  assert.match(html, /<p>Revenue: <bi-value measure="revenue" format="eur"><\/bi-value>.<\/p>/);
  // true: the attribute alone; false: left out; a list: joined with commas; params: param-*
  assert.match(html, /<score-card class="wide" measure="revenue" compare="" param-scope="like_for_like"><\/score-card>/);
  assert.match(html, /<bar-chart measure="revenue, orders" by="country" limit="10" horizontal=""><\/bar-chart>/);
  // Each heading of a tab group starts a section; the SQL of a view is its text
  assert.match(html, /<tab-group><section><h2>Trend<\/h2><line-chart measure="revenue" time="month"><\/line-chart><\/section><section><h2>Table<\/h2><data-table measure="revenue" by="category" totals=""><\/data-table><\/section><\/tab-group>/);
  assert.match(html, /<source-view name="big_orders">select \* from orders where revenue &gt; 100<\/source-view>/);
  // The JSON form of the library reads the same tags
  const tags = [];
  const walk = (nodes) => nodes.forEach((node) => { if (typeof node === 'object') { tags.push(node.tag); walk(node.children || []); } });
  walk(dashboardFromHtml(html));
  for (const tag of ['period-filter', 'bi-value', 'score-card', 'bar-chart', 'tab-group', 'line-chart', 'data-table', 'source-view']) {
    assert.ok(tags.includes(tag), tag);
  }
});

test('commentary: {% bi-value /%} stays in its paragraph, {% bi-markdown %} is refused (the page is the Markdown)', () => {
  const { tags } = markdocSchema();
  assert.equal(tags['bi-value'].inline, true);
  assert.equal(tags['bi-markdown'], undefined);
  const html = renderMarkdoc('Revenue reached **{% bi-value measure="revenue" format="eur" compare="year" /%}**, up from last year.\n\n- Orders: {% bi-value measure="orders" /%}\n');
  assert.match(html, /<p>Revenue reached <strong><bi-value measure="revenue" format="eur" compare="year"><\/bi-value><\/strong>, up from last year.<\/p>/);
  assert.match(html, /<li>Orders: <bi-value measure="orders"><\/bi-value><\/li>/);
  const { ok, errors } = validateMarkdoc('{% bi-markdown %}\nRevenue: {% bi-value measure="revenue" /%}\n{% /bi-markdown %}', { measures });
  assert.equal(ok, false);
  assert.match(errors[0].message, /write the Markdown directly in the page/);
});

test('the config goes with the tags of an application, and the React renderer of Markdoc', () => {
  const config = { ...markdocConfig(), tags: { ...markdocConfig().tags, callout: { render: 'aside', attributes: {} } } };
  const tree = Markdoc.transform(Markdoc.parse('{% callout %}\n{% score-card measure="revenue" /%}\n{% /callout %}'), config);
  assert.equal(Markdoc.renderers.html(tree), '<article><aside><score-card measure="revenue"></score-card></aside></article>');
  assert.deepEqual(validateMarkdoc('{% callout %}\n{% score-card measure="revenue" /%}\n{% /callout %}', { config, measures }).errors, []);
  const bar = Markdoc.transform(Markdoc.parse('{% bar-chart measure=["revenue", "orders"] by="country" horizontal=true /%}'), markdocConfig());
  assert.equal(renderToStaticMarkup(Markdoc.renderers.react(bar, React)), '<article><bar-chart measure="revenue, orders" by="country" horizontal=""></bar-chart></article>');
});

test('the page validates: no problem', () => {
  const result = validateMarkdoc(PAGE, { measures, setup: 'page' });
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  assert.equal(result.html, renderMarkdoc(PAGE));
});

test('an unknown attribute, a wrong type, a value that is not a choice, a missing measure: each with its line', () => {
  const text = [
    '# Sales',
    '',
    '{% bar-chart measure="revenue" group-by="country" /%}',
    '',
    '{% bar-chart measure="revenue" by="country" horizontal="yes" time="hour" /%}',
    '',
    '{% data-table title="Without columns" /%}',
    '',
    '{% pie-chart by="country" /%}',
    '',
    '{% pie_chart measure="revenue" /%}',
  ].join('\n');
  const result = validateMarkdoc(text, { measures });
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors.map((error) => [error.line, error.code, error.tag]), [
    [3, 'attribute-undefined', 'bar-chart'],
    [5, 'attribute-type-invalid', 'bar-chart'],
    [5, 'attribute-value-invalid', 'bar-chart'],
    [7, 'attribute-missing-required', 'data-table'],
    [9, 'attribute-missing-required', 'pie-chart'],
    [11, 'tag-undefined', undefined],
  ]);
  assert.equal(result.errors[0].message, "Invalid attribute: 'group-by'. Did you mean 'by'?");
  assert.match(result.errors[2].message, /'time' must match one of/);
  assert.match(result.errors[3].message, /one of 'measure', 'by', 'attributes'/);
});

test('the validator of the library: a measure not in the dictionary, what a sandbox refuses, with the line in the text', () => {
  const text = '# Sales\n\n{% source-table name="orders" url="orders.csv" /%}\n\nRevenue: {% bi-value measure="revenue" /%}\n\n{% score-card measure="gross_margin" /%}\n';
  const page = validateMarkdoc(text, { measures, setup: 'page' });
  assert.deepEqual(page.errors.map((error) => [error.line, error.code, error.tag]), [[7, 'unknown-measure', 'score-card']]);
  const sandbox = validateMarkdoc(text, { measures, setup: 'sandbox' });
  assert.deepEqual(sandbox.errors.map((error) => [error.line, error.code, error.tag]), [[3, 'not-allowed-in-sandbox', 'source-table'], [7, 'unknown-measure', 'score-card']]);
});

test('the conversation of the site (docs/examples/generative-ui): every answer validates, the refused one gives its line', () => {
  // The tag of the application the conversation uses next to those of BI Components: a button that asks the agent
  const askAgent = { render: 'button', attributes: { question: { type: String, required: true } } };
  const config = { tags: { ...markdocConfig().tags, 'ask-agent': askAgent } };
  const { turns } = JSON.parse(read('docs/examples/generative-ui/markdoc-conversation.json'));
  for (const [index, turn] of turns.entries()) {
    assert.deepEqual(validateMarkdoc(turn.replies.at(-1), { measures, setup: 'page', config }).errors, [], `turn ${index + 1}`);
  }
  const refused = validateMarkdoc(turns[2].replies[0], { measures, setup: 'page', config });
  assert.deepEqual(refused.errors.map((error) => [error.line, error.code]), [[3, 'unknown-measure']]);
});
