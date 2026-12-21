// The validator on what the repository shows: every dashboard of docs/examples/ and every HTML block of
// docs/reference/components.md validates without error. A false error is a bug of the validator or of the manifest:
// fix it there, never by loosening the example.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDashboard } from '../src/validate.js';
import { MANIFEST } from '../src/manifest.js';
import { define } from '../src/registry.js';
import defineCustomComponents from '../docs/examples/custom-components/components/index.js';

// The components an example defines outside the library (BIComponents.define): its pages are checked with them, as
// `bi-components validate --components` does
defineCustomComponents({ define });

const ROOT = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, ROOT), 'utf8');

// Files of docs/examples/ whose components are not all meant to be right
const NOT_DASHBOARDS = {
  // A server: it names <source-api> in a comment
  'docs/examples/server/server.py': true,
  // The data of the server, and what the model is told of them: a sentence names <period-filter>
  'docs/examples/server/demo_data.py': true,
  // Applications on A2UI, json-render and Markdoc: they name the tags in comments, and write them from the props or the text
  'docs/examples/generative-ui/a2ui.js': true,
  'docs/examples/generative-ui/json-render.js': true,
  'docs/examples/generative-ui/markdoc.js': true,
  // The script of the recorded conversations of the playground: their frozen visuals cite the results of query_data
  // by their order ("$q1"), which record.py replaces with the names the tool gave. Their artifacts are checked by
  // docs/examples/server/tests/test_playground.py, and are cases of tests/fixtures/validate_dashboard.json.
  'docs/examples/server/record.py': true,
  // The tests of the playground: they name tags in strings, to find them in its prompt and its interface
  'docs/examples/server/tests/test_playground.py': true,
  // The tests of the MCP server: they write dashboards that cite the results the server names (table="{name}"),
  // and dashboards written to be refused
  'docs/examples/server/tests/test_mcp.py': true,
  // The toy model of the Streamlit example: it writes the tags of a visual from the result query_data named
  // (table="{result}"); the tests of the example check what it writes (docs/examples/streamlit/test_app.py)
  'docs/examples/streamlit/toy_model.py': true,
  // Components written outside the library: they name their tags (and <output-png>) in the texts of their verdicts.
  // Their pages are checked, with the components defined (below).
  ...Object.fromEntries(['beeswarm_plot', 'bubble_map', 'choropleth_map', 'target_bars', 'tile_map'].map((name) => [`docs/examples/custom-components/components/${name}.js`, true])),
  // (PROTOTYPE: their class form, docs/proto/classes-vs-objects.md)
  ...Object.fromEntries(['choropleth_map', 'tile_map'].map((name) => [`docs/examples/custom-components/classes/${name}.js`, true])),
  'docs/examples/custom-components/README.md': 'blocks',
  // A text about the components, where tags are named without their attributes. Its HTML blocks are checked.
  'docs/examples/server/system_prompt.md': 'blocks',
  'docs/examples/README.md': 'blocks',
  'docs/examples/server/README.md': 'blocks',
  'docs/examples/streamlit/README.md': 'blocks',
};

// Components written to be refused, to show the refusal: the only errors the examples may give
const REFUSED_ON_PURPOSE = [
  /^docs\/examples\/sandbox-direct-queries\/index\.html:\d+  invalid-table-query  Forbidden keyword "select" in expression: \(select count\(\*\) from read_csv/,
];

const COMPONENT = new RegExp(`<(${Object.keys(MANIFEST.tags).join('|')})[\\s>]`);

function files(folder) {
  return readdirSync(new URL(folder, ROOT), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(html|md|js|py)$/.test(entry.name))
    .map((entry) => path.relative(fileURLToPath(ROOT), path.join(entry.parentPath || entry.path, entry.name)).split(path.sep).join('/'))
    .filter((file) => !/(^|\/)(node_modules|\.next)\//.test(file))  // what npm install and next build write in an example
    .filter((file) => !/^docs\/examples\/((react|vue|svelte)-(static|sandbox)|docusaurus)\/(dist|public|static|\.svelte-kit|\.docusaurus)\//.test(file))  // what the apps build (npm run build:apps)
    .filter((file) => !file.endsWith('.bundle.js') && !file.includes('/build/'))  // what esbuild writes in an example
    .sort();
}

// The ``` html blocks of a Markdown text, with the line of each
function htmlBlocks(markdown) {
  return [...markdown.matchAll(/^([ \t]*)```\s*html[^\n]*\n([\s\S]*?)^\1```/gm)].map((match) => ({
    line: markdown.slice(0, match.index).split('\n').length + 1,
    html: match[2],
  }));
}

const problems = (file, html, options, firstLine = 1) => validateDashboard(html, options).errors.map((error) => `${file}:${error.line + firstLine - 1}  ${error.code}  ${error.message}`);

test('every dashboard of docs/examples/ validates without error', () => {
  const checked = [];
  const found = [];
  for (const file of files('docs/examples/')) {
    const text = read(file);
    if (!COMPONENT.test(text) || NOT_DASHBOARDS[file] === true) {
      continue;
    }
    checked.push(file);
    if (NOT_DASHBOARDS[file] === 'blocks') {
      for (const block of htmlBlocks(text)) {
        found.push(...problems(file, block.html, {}, block.line));
      }
      continue;
    }
    // A page of the site is Markdown around its dashboard: `<bar-chart>` in a sentence is not a component
    const html = file.endsWith('.md') ? text.replace(/`[^`\n]+`/g, (code) => ' '.repeat(code.length)) : text;
    found.push(...problems(file, html, {}));
  }
  assert.deepEqual(found.filter((problem) => !REFUSED_ON_PURPOSE.some((refused) => refused.test(problem))), []);
  assert.equal(found.length, REFUSED_ON_PURPOSE.length, 'what is refused on purpose is reported');
  // The examples are found: a change of folder must not empty this test
  for (const expected of ['docs/examples/sales-dashboard/index.html', 'docs/examples/sandbox-semantic-layer/presets.js', 'docs/examples/streamlit/app.py', 'docs/examples/conference-proposals.md']) {
    assert.ok(checked.includes(expected), expected);
  }
});

test('every HTML block of docs/reference/components.md validates without error', () => {
  const blocks = htmlBlocks(read('docs/reference/components.md'));
  assert.ok(blocks.length >= 10, `${blocks.length} blocks found`);
  for (const block of blocks) {
    assert.deepEqual(problems('docs/reference/components.md', block.html, {}, block.line), []);
  }
});

test('every example of the manifest validates without error', () => {
  for (const [name, tag] of Object.entries(MANIFEST.tags)) {
    assert.deepEqual(problems(name, tag.example, {}), []);
  }
});
