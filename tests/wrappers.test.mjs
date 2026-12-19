// The React and Vue wrappers (packages/) and the theme file (src/theme.css): their tags follow the manifest,
// their props become the attributes an author would write, their types compile, and the theme file names
// every variable the components read. In a browser: tests/e2e/run.mjs ("wrappers", "theme file").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANIFEST } from '../src/manifest.js';
import { TAGS, attributeName, componentName, toAttributes } from '../packages/core.js';
import { wrapperTypes } from '../scripts/wrapper_types.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const require = createRequire(import.meta.url);
const installed = (name) => {
  try {
    require.resolve(name);
    return true;
  }
  catch {
    return false;
  }
};

test('every tag of the manifest has a wrapper, and no other', () => {
  assert.deepEqual([...TAGS].sort(), Object.keys(MANIFEST.tags).sort());
  assert.equal(componentName('bar-chart-grid'), 'BarChartGrid');
  assert.equal(componentName('score-card'), 'ScoreCard');
});

test('packages/attributes.d.ts is the one the manifest gives (npm run build writes it)', () => {
  assert.equal(read('packages/attributes.d.ts'), wrapperTypes(MANIFEST));
});

test('props become the attributes an author would write', () => {
  assert.equal(attributeName('breakdownBy'), 'breakdown-by');
  assert.equal(attributeName('breakdownLimit'), 'breakdown-limit');
  assert.equal(attributeName('breakdown-by'), 'breakdown-by');
  assert.equal(attributeName('data-id'), 'data-id');
  const onClick = () => {};
  assert.deepEqual(toAttributes({
    measure: 'revenue', breakdownBy: 'channel', horizontal: true, stacked: false, compare: null, title: undefined,
    limit: 10, body: { workspace: 'emea' }, headers: () => ({}), onClick, 'sort-by': 'revenue desc',
  }), {
    attributes: { measure: 'revenue', 'breakdown-by': 'channel', horizontal: '', limit: '10', body: '{"workspace":"emea"}', 'sort-by': 'revenue desc' },
    listeners: { onClick },
  });
});

test('the exports of the package point to files that exist', () => {
  const pkg = JSON.parse(read('package.json'));
  for (const [name, target] of Object.entries(pkg.exports)) {
    for (const file of typeof target === 'string' ? [target] : Object.values(target)) {
      if (!file.includes('*') && !file.startsWith('./dist/')) {
        assert.ok(existsSync(path.join(ROOT, file)), `${name}: ${file}`);
      }
    }
  }
  assert.ok(pkg.files.includes('packages'));
  assert.deepEqual(Object.keys(pkg.peerDependenciesMeta).sort(), ['@a2ui/web_core', '@json-render/core', '@json-render/react', '@markdoc/markdoc', 'esbuild', 'lit', 'react', 'vue', 'zod']);
  assert.ok(Object.values(pkg.peerDependenciesMeta).every((meta) => meta.optional), 'React, Vue, A2UI, Lit, Zod, json-render, Markdoc and esbuild (bi-components bundle) are never installed with the package');
});

test('each wrapper module and its types declare every component', () => {
  const names = TAGS.map(componentName);
  for (const framework of ['react', 'vue']) {
    const types = read(`packages/${framework}/index.d.ts`);
    for (const name of [...names, 'Dashboard', 'SandboxedDashboard', 'loadComponents']) {
      assert.match(types, new RegExp(`export declare (const|function) ${name}\\b`), `${framework}: ${name}`);
    }
  }
});

test('React: server rendering writes the tags with their attributes, and nothing of the browser runs', { skip: !installed('react-dom/server') }, async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const R = await import('../packages/react/index.js');
  for (const name of TAGS.map(componentName)) {
    assert.ok(R[name], name);
  }
  const html = renderToStaticMarkup(createElement(R.Dashboard, { onChange: () => {} },
    createElement(R.SourceApi, { url: '/api/queries', body: { workspace: 'emea' }, headers: () => ({ authorization: 'Bearer x' }) }),
    createElement(R.SourceCube, { url: 'https://cube.example.com/cubejs-api/v1', tokenUrl: '/cube-token', headers: () => ({}) }),
    createElement(R.BarChart, { measure: 'revenue', breakdownBy: 'channel', horizontal: true, stacked: false, limit: 5, className: 'wide', 'data-id': 'chart' }),
    createElement(R.SourceView, { name: 'top' }, 'select 1'),
    createElement(R.SandboxedDashboard, { html: '<score-card measure="revenue"></score-card>', resolveQuery: () => ({ rows: [] }) }),
  ));
  assert.equal(html, [
    '<source-api url="/api/queries" body="{&quot;workspace&quot;:&quot;emea&quot;}"></source-api>',
    '<source-cube url="https://cube.example.com/cubejs-api/v1" token-url="/cube-token"></source-cube>',
    '<bar-chart class="wide" measure="revenue" breakdown-by="channel" horizontal="" limit="5" data-id="chart"></bar-chart>',
    '<source-view name="top">select 1</source-view>',
    '<div style="height:600px"></div>',
  ].join(''));
});

test('Vue: server rendering writes the tags with their attributes, and nothing of the browser runs', { skip: !installed('vue') }, async () => {
  const { createSSRApp, h } = await import('vue');
  const { renderToString } = await import('vue/server-renderer');
  const V = await import('../packages/vue/index.js');
  for (const name of TAGS.map(componentName)) {
    assert.ok(V[name], name);
  }
  const app = createSSRApp({
    render: () => h(V.Dashboard, { onChange: () => {} }, () => [
      h(V.SourceApi, { url: '/api/queries', headers: () => ({}) }),
      h(V.BarChart, { measure: 'revenue', 'breakdown-by': 'channel', labels: true, stacked: false, class: 'wide' }),
      h(V.SourceTable, { name: 'teams', data: [{ team: 'a', points: 1 }] }),
      h(V.SandboxedDashboard, { html: '<score-card measure="revenue"></score-card>', resolveQuery: () => ({ rows: [] }) }),
    ]),
  });
  const html = (await renderToString(app)).replace(/<!--\[-->|<!--\]-->/g, '');
  assert.equal(html, [
    '<source-api url="/api/queries"></source-api>',
    '<bar-chart measure="revenue" breakdown-by="channel" labels class="wide"></bar-chart>',
    '<source-table name="teams"></source-table>',
    '<div style="height:600px;"></div>',
  ].join(''));
});

test('the types of the wrappers compile, and refuse an attribute that does not exist', { skip: !installed('typescript') || !installed('@types/react/package.json') }, () => {
  const tsc = path.join(path.dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
  try {
    execFileSync(process.execPath, [tsc, '--project', path.join(ROOT, 'tests/fixtures/wrappers/tsconfig.json')], { cwd: ROOT, encoding: 'utf8' });
  }
  catch (error) {
    assert.fail(error.stdout || error.message);
  }
});

test('the theme file names every --bic-* variable the components read', () => {
  const theme = read('src/theme.css');
  const used = new Set();
  const walk = (directory) => {
    for (const entry of readdirSync(path.join(ROOT, directory), { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(file);
      }
      else if (file.endsWith('.js')) {
        for (const [, name] of read(file).matchAll(/(--bic-[a-z-]+[a-z])/g)) {
          used.add(name);
        }
      }
    }
  };
  walk('src');
  assert.ok(used.has('--bic-palette') && used.has('--bic-font') && used.has('--bic-radius') && used.has('--bic-gap'), [...used].join(' '));
  for (const name of used) {
    assert.ok(theme.includes(`${name}:`), `src/theme.css does not name ${name}`);
  }
  // Each one is in the reference of the theme too
  const guide = read('docs/reference/theme.md');
  for (const name of used) {
    assert.ok(guide.includes(name), `docs/reference/theme.md does not name ${name}`);
  }
});
