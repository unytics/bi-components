// The examples with two sources, static and sandbox (docs/todo/simplification.md, §3.0). The site runs one version
// of each; its page links both folders, and a reader copies one of them. So:
// - each folder is an app of its own: a package.json, a lock file, a README, and no import from another example;
//   or, for a page of plain HTML, an index.html on the library of the repository (src/, dist/) and the sample data;
// - where both sources show a dashboard written as HTML, their dashboard.html are the same file, copied: the same
//   dashboard, another way of showing it. A static page that holds its dashboard (one file, nothing to load) marks
//   it, between "<!-- The dashboard" and "<!-- End of the dashboard -->": the same text as the dashboard.html;
// - the page of the example links both folders.
// Their browser tests: tests/apps.e2e.mjs and tests/svelte.e2e.mjs (one per source), in the job `apps` of tests.yml;
// the sales dashboard and its sandbox in tests/e2e/run.mjs; fastapi-sandbox, and fastapi-direct.md as the site
// builds it, in tests/apps.e2e.mjs; cube.md as the site builds it, and cube-sandbox, against a real Cube in
// tests/cube.live.mjs (job `cube`); the Supabase page and its sandbox in tests/e2e/run.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPS } from '../scripts/build_apps.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLES = path.join(ROOT, 'docs/examples');
const GITHUB = 'https://github.com/unytics/bi-components';

// The page of each example (docs/examples/<page>) and its two sources: a folder, or the Markdown page itself
const PAIRS = [
  { page: 'react-app.md', static: 'react-static', sandbox: 'react-sandbox' },
  { page: 'vue-app.md', static: 'vue-static', sandbox: 'vue-sandbox' },
  { page: 'svelte-app.md', static: 'svelte-static', sandbox: 'svelte-sandbox' },
  // Plain HTML, no build. The static page holds its dashboard; the sandbox shows the same in a frame.
  { page: 'sales-dashboard/index.html', static: 'sales-dashboard', sandbox: 'sales-dashboard-sandbox', plain: true },
  // The static source is a page of the site, written in Markdown
  { page: 'fastapi-direct.md', static: 'fastapi-direct.md', sandbox: 'fastapi-sandbox', plain: true },
  { page: 'cube.md', static: 'cube.md', sandbox: 'cube-sandbox', plain: true },
  // The live demo of Supabase: the static page holds its dashboard, the sandbox shows the same in a frame
  { page: 'supabase/index.html', static: 'supabase', sandbox: 'supabase-sandbox', plain: true },
];
// Files a source keeps a copy of, to stand alone: the same text in both
const SAME_FILES = [['supabase/accounts.js', 'supabase-sandbox/accounts.js']];
// The sandboxed dashboard answered by the FastAPI server of the playground: the same HTML, as a model writes it
const SAME_DASHBOARD = ['react-sandbox/src/dashboard.html', 'vue-sandbox/src/dashboard.html', 'svelte-sandbox/src/lib/dashboard.html', 'fastapi-sandbox/dashboard.html'];

const isFolder = (source) => !source.endsWith('.md');
const read = (file) => readFileSync(path.join(EXAMPLES, file), 'utf8');
const github = (source) => `${GITHUB}/${isFolder(source) ? 'tree' : 'blob'}/main/docs/examples/${source}`;

function filesOf(folder) {
  return readdirSync(path.join(EXAMPLES, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(path.join(EXAMPLES, folder), path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .filter((file) => !/^(node_modules|dist|public|static|\.svelte-kit)\//.test(file));  // what npm ci and the build write
}

// The dashboard a source shows, as HTML: its dashboard.html, or the part of its page marked as the dashboard
function dashboardOf(folder) {
  const file = filesOf(folder).find((name) => name.endsWith('/dashboard.html') || name === 'dashboard.html');
  if (file) {
    return { file: `${folder}/${file}`, html: read(`${folder}/${file}`) };
  }
  const page = existsSync(path.join(EXAMPLES, folder, 'index.html')) ? read(`${folder}/index.html`) : '';
  const marked = page.match(/\n( *)<!-- The dashboard\b[^\n]*-->\n([\s\S]*?)\n\1<!-- End of the dashboard -->\n/);
  if (!marked) {
    return null;
  }
  const html = marked[2].split('\n').map((line) => (line.startsWith(marked[1]) ? line.slice(marked[1].length) : line)).join('\n');
  return { file: `${folder}/index.html (its marked dashboard)`, html: `${html}\n` };
}

test('each source is an app of its own, which a reader can copy', () => {
  for (const folder of PAIRS.filter((pair) => !pair.plain).flatMap((pair) => [pair.static, pair.sandbox])) {
    for (const file of ['package.json', 'package-lock.json', 'README.md', 'vite.config.js']) {
      assert.ok(existsSync(path.join(EXAMPLES, folder, file)), `${folder}/${file}`);
    }
    assert.ok(APPS.includes(folder), `${folder} is built by scripts/build_apps.mjs, so its browser test runs`);
    const name = JSON.parse(read(`${folder}/package.json`)).name;
    assert.equal(JSON.parse(read(`${folder}/package-lock.json`)).name, name, `${folder}: the lock file is the one of this app`);
    // A relative import stays in the folder; the sample data of the examples (docs/examples/data) is the one exception
    for (const file of filesOf(folder).filter((file) => /\.(jsx?|vue|svelte)$/.test(file))) {
      for (const [, address] of read(`${folder}/${file}`).matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const target = path.relative(EXAMPLES, path.resolve(EXAMPLES, folder, path.dirname(file), address.split('?')[0])).split(path.sep).join('/');
        assert.ok(target.startsWith(`${folder}/`) || target.startsWith('data/'), `${folder}/${file} imports ${address}, outside its folder`);
      }
    }
  }
});

test('a source of plain HTML is a page on the library of the repository and the sample data, which a reader can copy', () => {
  for (const folder of PAIRS.filter((pair) => pair.plain).flatMap((pair) => [pair.static, pair.sandbox]).filter(isFolder)) {
    assert.ok(existsSync(path.join(EXAMPLES, folder, 'index.html')), `${folder}/index.html`);
    // What a browser loads (a README or an SQL script names files from the root of the repository)
    for (const file of filesOf(folder).filter((name) => /\.(html|m?js|css)$/.test(name))) {
      const text = read(`${folder}/${file}`);
      // Every relative address: a file of the folder, the sample data, the library (src/, dist/), or a link to another example
      for (const [, address] of text.matchAll(/(?:\b(?:src|href|url)=|from\s*|fetch\()\s*\(?['"](\.{0,2}\/?[^'":]+?)['"]/g)) {
        if (/^(\/|#)/.test(address) || !/\.(js|css|csv|json|parquet|html)$/.test(address.split('?')[0])) {
          continue;  // a link to a page (../, ../sales-dashboard/), an anchor
        }
        const target = path.relative(EXAMPLES, path.resolve(EXAMPLES, folder, path.dirname(file), address.split('?')[0])).split(path.sep).join('/');
        assert.ok(target.startsWith(`${folder}/`) || target.startsWith('data/') || /^\.\.\/(src|dist)\//.test(target), `${folder}/${file} loads ${address}, outside its folder`);
        assert.ok(existsSync(path.join(EXAMPLES, target)) || target.startsWith('../dist/'), `${folder}/${file} loads ${address}, which does not exist`);
      }
    }
  }
});

test('the two sources of an example show the same dashboard.html, each with its copy', () => {
  for (const pair of PAIRS.filter((each) => isFolder(each.static))) {
    const [inStatic, inSandbox] = [pair.static, pair.sandbox].map(dashboardOf);
    if (pair.plain) {
      assert.ok(inSandbox, `${pair.sandbox} has its dashboard.html`);
      assert.ok(inStatic, `${pair.static} holds the same dashboard, marked`);
    }
    if (inStatic && inSandbox) {
      assert.equal(inStatic.html, inSandbox.html, `${inStatic.file} and ${inSandbox.file} differ`);
    }
  }
  for (const [one, other] of SAME_FILES) {
    assert.equal(read(other), read(one), `${other} is not ${one}: each source keeps the same copy`);
  }
  const [first, ...others] = SAME_DASHBOARD;
  for (const other of others) {
    assert.equal(read(other), read(first), `${other} is not ${first}: the three apps show the same sandboxed dashboard`);
  }
});

test('the page of each example links its two sources', () => {
  for (const pair of PAIRS) {
    const page = read(pair.page);
    const [toStatic, toSandbox] = [github(pair.static), github(pair.sandbox)];
    const line = pair.page.endsWith('.md')
      ? `Source: [static](${toStatic}) · [sandbox](${toSandbox})`
      : `Source: <a href="${toStatic}">static</a> · <a href="${toSandbox}">sandbox</a>`;
    assert.ok(page.includes(line), `${pair.page} links its two sources: ${line}`);
  }
  // The sandbox page links them too
  for (const pair of PAIRS.filter((each) => each.plain)) {
    assert.ok(read(`${pair.sandbox}/index.html`).includes(`Source: <a href="${github(pair.static)}">static</a> · <a href="${github(pair.sandbox)}">sandbox</a>`), pair.sandbox);
  }
});
