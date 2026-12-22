// A bundle of your own (bin/bundle.mjs, `bi-components bundle`): the components it holds and its manifest, which the
// validator, the reference of a model and the outputs read (src/bundle.js, bundleManifest of src/manifest.js); what
// it refuses. The bundles are built in a folder of the system's temporary files, removed after.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBundle, BundleError } from '../bin/bundle.mjs';
import { readBundle } from '../src/bundle.js';
import { bundleManifest, componentsReference } from '../src/manifest.js';
import { validateDashboard } from '../src/validate.js';
import { planOutputs, checkOutputs, parseTree } from '../src/outputs/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const built = existsSync(path.join(ROOT, 'dist', 'bi-components.js'));
const folder = mkdtempSync(path.join(os.tmpdir(), 'bi-components-bundle-test-'));
test.after(() => rmSync(folder, { recursive: true, force: true }));

const STORE_MAP = `import { define } from 'bi-components/core';
define({
  tag: 'acme-store-map',
  type: 'element',
  kind: 'chart',
  summary: 'The stores on a map.',
  attributes: { measure: { required: true }, zoom: { type: 'integer', description: 'The zoom.' } },
  render: (data) => '<svg></svg>',
});
`;
const write = (name, text) => {
  const file = path.join(folder, name);
  writeFileSync(file, text);
  return file;
};

test('bundle: the components the entry imports, its own, and a manifest the validator, the reference and the outputs read', { skip: !built && 'npm run build first' }, async () => {
  write('store_map.js', STORE_MAP);
  const entry = write('entry.js', "import 'bi-components/core';\nimport 'bi-components/tags/score-card';\nimport 'bi-components/tags/data-table';\nimport './store_map.js';\n");
  const { file, manifestFile, manifest } = await buildBundle({ entry, outfile: path.join(folder, 'out', 'bi-components-acme.js') });
  assert.deepEqual([manifest.contract, manifest.builtins, Object.keys(manifest.tags)], [2, ['score-card', 'data-table'], ['acme-store-map']]);
  assert.equal(manifest.components['acme-store-map'].type, 'element');
  assert.deepEqual(JSON.parse(readFileSync(manifestFile, 'utf8')), manifest);
  // The files it loads from its folder are beside it
  for (const beside of ['echarts.js', 'ssf.js', 'bi-components-outputs.js', 'layout.css', 'inter.woff2']) {
    assert.ok(existsSync(path.join(folder, 'out', beside)), beside);
  }
  const page = readFileSync(file, 'utf8');
  const library = readFileSync(path.join(ROOT, 'dist', 'bi-components.js'), 'utf8');
  assert.ok(page.length < library.length * 0.9, `${page.length} / ${library.length}`);
  assert.ok(page.includes('acme-store-map') && page.includes('score-card') && !page.includes('"waterfall-chart"'));

  // The validator: its own component checked, a component of the library it does not hold an error
  const html = '<score-card measure="revenue"></score-card>\n<acme-store-map measure="revenue" zoom="x"></acme-store-map>\n<bar-chart measure="revenue" by="country"></bar-chart>';
  const result = validateDashboard(html, { bundle: manifest });
  assert.deepEqual(result.errors.map((problem) => `${problem.code} ${problem.tag}`), ['invalid-value acme-store-map', 'not-in-bundle bar-chart']);
  // The reference of a model: its components only
  const reference = componentsReference(bundleManifest(manifest));
  assert.match(reference, /<acme-store-map>: The stores on a map\./);
  assert.doesNotMatch(reference, /^<bar-chart>:/m);
  assert.match(reference, /^<score-card>:/m);
  // The outputs: a component of the library it does not hold is asked nothing, and drawn nowhere (its own, an
  // element without an image of its own, is drawn by the live page only)
  const document = `${html}\n<output-email></output-email>`;
  const plan = await planOutputs(document, { today: '2026-12-14', bundle: manifest });
  assert.deepEqual(plan.queries.flatMap((query) => query.components), ['score-card:1']);
  assert.deepEqual(checkOutputs(parseTree(document), { bundle: manifest }).filter((problem) => problem.code === 'not-in-bundle').map((problem) => problem.tag), ['bar-chart']);
});

test('bundle: the CLI writes it, and its manifest is an option of validate and reference', { skip: !built && 'npm run build first' }, () => {
  write('store_map.js', STORE_MAP);
  const entry = write('cli_entry.js', "import 'bi-components/core';\nimport 'bi-components/tags/score-card';\nimport './store_map.js';\n");
  const cli = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'bin', 'bi-components.mjs'), ...args], { encoding: 'utf8', cwd: folder });
  const made = cli('bundle', entry, '-o', path.join(folder, 'cli', 'bi-components-cli.js'));
  assert.equal(made.status, 0, made.stderr);
  assert.match(made.stdout, /1 components of the library \(score-card\), 1 of your own \(acme-store-map\)/);
  const manifest = path.join(folder, 'cli', 'bi-components-cli.manifest.json');
  const page = write('page.html', '<score-card measure="revenue"></score-card>\n<data-table measure="revenue" by="country"></data-table>\n');
  const validated = cli('validate', page, '--bundle', manifest, '--json');
  assert.equal(validated.status, 1);
  assert.deepEqual(JSON.parse(validated.stdout).errors.map((problem) => `${problem.code} ${problem.line} ${problem.tag}`), ['not-in-bundle 2 data-table']);
  const reference = cli('reference', '--bundle', manifest);
  assert.match(reference.stdout, /<acme-store-map>/);
  assert.doesNotMatch(reference.stdout, /^<data-table>:/m);
  // A name the bundle cannot find its files by, and an entry without the core
  assert.match(cli('bundle', entry, '-o', path.join(folder, 'cli', 'acme.js')).stderr, /name it bi-components-<name>\.js/);
  assert.match(cli('bundle', entry, '-o', path.join(folder, 'cli', 'bi-components-host.js')).stderr, /bi-components-host\.js is a file of the library, not a page bundle/);
  const bare = write('bare.js', "import 'bi-components/tags/score-card';\n");
  assert.match(cli('bundle', bare, '-o', path.join(folder, 'cli', 'bi-components-bare.js')).stderr, /does not import bi-components\/core/);
});

test('bundle: a composition whose components are not in the bundle, a tag that is not one of the library', { skip: !built && 'npm run build first' }, async () => {
  const explorer = write('explorer.js', "import 'bi-components/core';\nimport 'bi-components/tags/measures-explorer';\n");
  await assert.rejects(buildBundle({ entry: explorer, outfile: path.join(folder, 'x', 'bi-components-x.js') }), (error) => {
    assert.ok(error instanceof BundleError);
    assert.match(error.message, /^<measures-explorer> draws with <score-card>, .*not in the bundle: add import 'bi-components\/tags\/score-card';/);
    return true;
  });
  const unknown = write('unknown.js', "import 'bi-components/core';\nimport 'bi-components/tags/gauge-chart';\n");
  await assert.rejects(buildBundle({ entry: unknown, outfile: path.join(folder, 'x', 'bi-components-x.js') }), /<gauge-chart> is not a component of the library/);
  // The name of the entries before: refused, with the import to write
  const before = write('before.js', "import 'bi-components/core';\nimport 'bi-components/components/score-card';\n");
  await assert.rejects(buildBundle({ entry: before, outfile: path.join(folder, 'x', 'bi-components-x.js') }), /bi-components\/components\/score-card: a component of the library is imported as bi-components\/tags\/<tag>: import 'bi-components\/tags\/score-card';/);
});

test('bundle: its manifest is saved and read by other versions: another contract, or none, is refused', () => {
  const manifest = { contract: 2, library_version: '1.28.0', builtins: ['score-card'], tags: {}, components: {} };
  assert.deepEqual(readBundle(manifest).builtins, ['score-card']);
  assert.ok(readBundle(manifest).absent.includes('bar-chart'));
  assert.throws(() => readBundle({ ...manifest, contract: 1 }), /bundle: the file has contract 1, this version of BI Components reads contract 2\. Build it again with this version/);
  assert.throws(() => readBundle({ ...manifest, contract: undefined }), /bundle: the file has no contract/);
  assert.throws(() => readBundle({ ...manifest, builtins: ['gauge-chart'] }), /builtins is the list of the components of the library the bundle holds/);
  assert.throws(() => bundleManifest({ ...manifest, tags: { 'score-card': {} }, components: { 'score-card': {} } }), /<score-card> is a tag of the library/);
  // A file of 1.30 says level, type now
  assert.throws(() => readBundle({ ...manifest, tags: { 'acme-gauge': {} }, components: { 'acme-gauge': { level: 'option', verdicts: {} } } }), /<acme-gauge> has level, written by an earlier version \(type now\): build it again/);
  // Without builtins (bi-components manifest --components): every component of the library
  assert.deepEqual(readBundle({ contract: 2, tags: {}, components: {} }).absent, []);
});

test('bundle: the render draws an image of a component of the bundle with its module only, and says so without it', { skip: !built && 'npm run build first' }, async () => {
  const module = write('gauge.mjs', `export default ({ define }) => define({
  tag: 'acme-gauge',
  type: 'echarts',
  summary: 'A gauge.',
  attributes: { measure: { required: true } },
  render: ({ value }) => ({ series: [{ type: 'gauge', data: [{ value }] }] }),
});
`);
  const entry = write('gauge_entry.js', `import { define } from 'bi-components/core';\nimport 'bi-components/tags/score-card';\nimport gauge from './gauge.mjs';\ngauge({ define });\n`);
  const { manifestFile } = await buildBundle({ entry, outfile: path.join(folder, 'gauge', 'bi-components-gauge.js') });
  const cli = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'bin', 'bi-components.mjs'), ...args], { encoding: 'utf8', cwd: folder });
  const page = write('gauge.html', '<acme-gauge table="orders" measure="sum(revenue)"></acme-gauge>\n<output-email subject="Revenue"></output-email>\n');
  const plan = JSON.parse(cli('render', 'plan', page, '--bundle', manifestFile, '--today', '2026-12-14').stdout);
  const answers = write('gauge_answers.json', JSON.stringify({ contract: 2, computed_at: '2026-12-14T06:58:00Z', as_of: '2026-12-14', timezone: 'UTC', state: plan.state,
    answers: { [plan.queries[0].key]: { contract: 2, columns: [{ name: 'sum(revenue)' }], rows: [{ 'sum(revenue)': 12 }], meta: {} } } }));
  const without = cli('render', page, '--bundle', manifestFile, '--answers', answers, '--out', path.join(folder, 'gauge', 'out'));
  assert.equal(without.status, 2);
  assert.match(without.stderr, /^No image for <acme-gauge>: the module that draws it is not loaded\. Give it to the render: --components <module>/);
  const drawn = cli('render', page, '--bundle', manifestFile, '--components', module, '--answers', answers, '--out', path.join(folder, 'gauge', 'out'));
  assert.equal(drawn.status, 0, drawn.stderr);
  assert.ok(existsSync(path.join(folder, 'gauge', 'out', 'email', 'chart-1.png')));
});
