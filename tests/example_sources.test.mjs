// The examples with two sources, static and sandbox (docs/todo/simplification.md, §3.0). The site runs one version
// of each; its page links both folders, and a reader copies one of them. So:
// - each folder is an app of its own: a package.json, a lock file, a README, and no import from another example;
// - where both sources show a dashboard written as HTML, their dashboard.html are the same file, copied: the same
//   dashboard, another way of showing it;
// - the page of the example links both folders.
// Their browser tests: tests/apps.e2e.mjs and tests/svelte.e2e.mjs (one per source), in the job `apps` of tests.yml.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPS } from '../scripts/build_apps.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLES = path.join(ROOT, 'docs/examples');
const GITHUB = 'https://github.com/unytics/bi-components/tree/main/docs/examples';

// The page of each example (docs/examples/<page>.md) and its two folders
const PAIRS = [
  { page: 'react-app', static: 'react-static', sandbox: 'react-sandbox' },
  { page: 'vue-app', static: 'vue-static', sandbox: 'vue-sandbox' },
  { page: 'svelte-app', static: 'svelte-static', sandbox: 'svelte-sandbox' },
];
// The sandboxed dashboard of the three frameworks: the same HTML, as a model writes it
const SAME_DASHBOARD = ['react-sandbox/src/dashboard.html', 'vue-sandbox/src/dashboard.html', 'svelte-sandbox/src/lib/dashboard.html'];

const sources = PAIRS.flatMap((pair) => [pair.static, pair.sandbox]);
const read = (file) => readFileSync(path.join(EXAMPLES, file), 'utf8');

function filesOf(folder) {
  return readdirSync(path.join(EXAMPLES, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(path.join(EXAMPLES, folder), path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .filter((file) => !/^(node_modules|dist|public|static|\.svelte-kit)\//.test(file));  // what npm ci and the build write
}

test('each source is an app of its own, which a reader can copy', () => {
  for (const folder of sources) {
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

test('the two sources of an example show the same dashboard.html, each with its copy', () => {
  for (const pair of PAIRS) {
    const [inStatic, inSandbox] = [pair.static, pair.sandbox].map((folder) => filesOf(folder).find((file) => file.endsWith('/dashboard.html') || file === 'dashboard.html'));
    if (inStatic && inSandbox) {
      assert.equal(read(`${pair.static}/${inStatic}`), read(`${pair.sandbox}/${inSandbox}`), `${pair.static}/${inStatic} and ${pair.sandbox}/${inSandbox} differ`);
    }
  }
  const [first, ...others] = SAME_DASHBOARD;
  for (const other of others) {
    assert.equal(read(other), read(first), `${other} is not ${first}: the three apps show the same sandboxed dashboard`);
  }
});

test('the page of each example links its two sources', () => {
  for (const pair of PAIRS) {
    const page = read(`${pair.page}.md`);
    assert.match(page, new RegExp(`Source: \\[static\\]\\(${GITHUB}/${pair.static}\\) · \\[sandbox\\]\\(${GITHUB}/${pair.sandbox}\\)`), pair.page);
  }
});
