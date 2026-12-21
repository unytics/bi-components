// scripts/bump_version.mjs: the version of the library changes everywhere it is written, and nowhere else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bump, bumpText, compare, kept, nextVersions, occurrences, rehearse, untouched } from '../scripts/bump_version.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The lock file of an example: bi-components from the repository, and packages of their own at the same number
const EXAMPLE_LOCK = `{
  "name": "bi-components-react-sandbox-example",
  "version": "0.0.0",
  "lockfileVersion": 3,
  "packages": {
    "node_modules/bi-components": {
      "version": "1.21.0",
      "resolved": "file:../../..",
      "license": "MIT"
    },
    "node_modules/tailwindcss": {
      "version": "3.4.17",
      "dependencies": {
        "jiti": ">=1.21.0",
        "other": "^1.21.0"
      },
      "peerDependencies": {
        "jiti": ">=1.21.0"
      }
    },
    "node_modules/jiti": {
      "version": "1.21.0"
    }
  }
}
`;

test('the lock file of an example: the entry of bi-components only, never a range or a package at the same number (jiti)', () => {
  const { text, count } = bumpText('docs/examples/react-sandbox/package-lock.json', EXAMPLE_LOCK, '1.21.0', '1.22.0');
  assert.equal(count, 1);
  assert.equal(text, EXAMPLE_LOCK.replace('"version": "1.21.0",\n      "resolved"', '"version": "1.22.0",\n      "resolved"'));
  assert.equal((text.match(/"jiti": ">=1\.21\.0"/g) || []).length, 2);
  assert.match(text, /"node_modules\/jiti": \{\n {6}"version": "1\.21\.0"/);
  assert.match(text, /"other": "\^1\.21\.0"/);
});

test('package.json and package-lock.json: the version of the package, not of its dependencies', () => {
  const pkg = '{\n  "name": "bi-components",\n  "version": "1.21.0",\n  "devDependencies": {\n    "jiti": "1.21.0"\n  }\n}\n';
  assert.equal(bumpText('package.json', pkg, '1.21.0', '1.22.0').text, pkg.replace('"version": "1.21.0"', '"version": "1.22.0"'));
  const lock = '{\n  "name": "bi-components",\n  "version": "1.21.0",\n  "lockfileVersion": 3,\n  "packages": {\n    "": {\n'
    + '      "name": "bi-components",\n      "version": "1.21.0",\n      "dependencies": {\n        "jiti": ">=1.21.0"\n      }\n    },\n'
    + '    "node_modules/jiti": {\n      "version": "1.21.0"\n    }\n  }\n}\n';
  const { text, count } = bumpText('package-lock.json', lock, '1.21.0', '1.22.0');
  assert.equal(count, 2);
  assert.deepEqual(occurrences(text, '1.21.0').map(({ line }) => line), [10, 14]);
});

test('the docs, the code and the tests: the addresses and the sentences that name the version', () => {
  const cases = [
    ['README.md', '<script src="https://cdn.jsdelivr.net/npm/bi-components@1.21.0/dist/bi-components.js" defer></script>'],
    ['docs/reference/install.md', 'npx bi-components@1.21.0 validate "$file"'],
    ['docs/reference/install.md', 'https://cdn.jsdelivr.net/gh/unytics/bi-components@v1.21.0/src/bi-components.js'],
    ['docs/reference/install.md', 'Their weight, in version 1.21.0:'],
    ['docs/reference/install.md', '| The version of BI Components | `1.21.0`: the tags |'],
    ['docs/guides/platform.md', 'npm install --save-exact bi-components@1.21.0'],
    ['docs/guides/platform.md', '"BI Components 1.21.0, contract 2"'],
    ['docs/examples/open-webui/requirements.txt', 'bi-components==1.21.0'],
    ['docs/examples/vue-static/README.md', 'in your app, `"bi-components": "1.21.0"`'],
    ['docs/reference/python/index.md', '| `__version__` | The version of the package (`"1.21.0"`) |'],
    ['.github/workflows/README.md', 'creates the tag `v1.21.0` and the GitHub release'],
    ['python/tests/test_mcp.py', "ARTIFACT = ('<script src=\"https://cdn.jsdelivr.net/npm/bi-components@1.21.0/dist/bi-components.js\"'"],
    ['docs/examples/server/data/conversations/sales.json', '{"type": "visual", "html": "...", "version": "1.21.0"}'],
  ];
  for (const [file, line] of cases) {
    const { text, count } = bumpText(file, line, '1.21.0', '1.22.0');
    assert.equal(count, 1, `${file}: ${line}`);
    assert.equal(text, line.replace('1.21.0', '1.22.0'));
  }
});

test('nothing else: another package, a range, a longer version, a version field outside the recordings', () => {
  const cases = [
    ['docs/reference/install.md', 'echarts@1.21.0'],
    ['docs/reference/install.md', 'bi-components@1.21.01 and bi-components@1.21.0-beta.1 and bi-components@11.21.0'],
    ['docs/examples/react-sandbox/package.json', '"jiti": ">=1.21.0"'],
    ['src/bi-components.js', 'const vegaVersion = `1.21.0`;'],
    ['tests/fixtures/answer.json', '{"version": "1.21.0"}'],
  ];
  for (const [file, line] of cases) {
    assert.deepEqual(bumpText(file, line, '1.21.0', '1.22.0'), { text: line, count: 0 }, `${file}: ${line}`);
  }
});

test('KEEP: the history, the fragments and the lock files only', () => {
  assert.ok(kept('CHANGELOG.md'));
  assert.ok(kept('changes/a-topic.md'));
  assert.ok(kept('docs/examples/vue-static/package-lock.json'));
  assert.equal(kept('docs/reference/install.md'), undefined);
  assert.equal(kept('src/libraries.js'), undefined);
});

test('tests/ is never changed nor reported: a fixture may hold any version, the current one included', () => {
  const line = "import 'https://cdn.jsdelivr.net/npm/bi-components@1.21.0/dist/bi-components.js';";
  for (const file of ['tests/bump_version.test.mjs', 'tests/fixtures/wrappers/react.tsx', 'tests/libraries.test.mjs']) {
    assert.ok(untouched(file), file);
    assert.deepEqual(bumpText(file, line, '1.21.0', '1.22.0'), { text: line, count: 0 }, file);
  }
  // Elsewhere, the same line changes: python/tests and the tests of an example are not tests/
  assert.equal(untouched('python/tests/test_mcp.py'), undefined);
  assert.equal(bumpText('python/tests/test_mcp.py', line, '1.21.0', '1.22.0').count, 1);
  const root = repository({
    'package.json': '{\n  "name": "bi-components",\n  "version": "1.21.0"\n}\n',
    'package-lock.json': '{\n  "name": "bi-components",\n  "version": "1.21.0"\n}\n',
    'tests/fixtures/page.html': `<script src="https://cdn.jsdelivr.net/npm/bi-components@1.21.0/dist/bi-components.js"></script>\nSince 1.21.0\n`,
  });
  try {
    const { changed, left } = bump(root, '1.21.0', '1.22.0', { write: true });
    assert.deepEqual(changed.map(({ file }) => file).sort(), ['package-lock.json', 'package.json']);
    assert.deepEqual(left, []);
    assert.match(readFileSync(path.join(root, 'tests/fixtures/page.html'), 'utf8'), /bi-components@1\.21\.0/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a rehearsal finds what the release would leave at the new version: another place of ours already at it', () => {
  const root = repository({
    'package.json': '{\n  "name": "bi-components",\n  "version": "1.21.0",\n  "devDependencies": {\n    "@duckdb/duckdb-wasm": "1.22.0"\n  }\n}\n',
    'package-lock.json': '{\n  "name": "bi-components",\n  "version": "1.21.0"\n}\n',
    'src/engine.js': "const DUCKDB = 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.22.0/+esm';\n",
    'docs/page.md': 'Planned for 1.22.0.\n',
  });
  try {
    // The bump itself leaves nothing of 1.21.0; once at 1.22.0, the page names a version no rule knows
    assert.deepEqual(bump(root, '1.21.0', '1.22.0').left, []);
    const { left } = rehearse(root, '1.21.0', '1.22.0');
    assert.deepEqual(left, [{ file: 'docs/page.md', line: 1, text: 'once at 1.22.0: Planned for 1.22.0.' }]);
    assert.deepEqual(rehearse(root, '1.21.0', '1.21.1').left, []);
    // Nothing written
    assert.match(readFileSync(path.join(root, 'package.json'), 'utf8'), /"version": "1\.21\.0"/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('versions compare as numbers', () => {
  assert.ok(compare('1.10.0', '1.9.0') > 0);
  assert.ok(compare('2.0.0', '1.19.3') > 0);
  assert.equal(compare('1.9.0', '1.9.0'), 0);
});

// A repository of a few files, in git
function repository(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'bump-'));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  return root;
}

test('a bump writes the files, and fails on a place no rule knows', () => {
  const root = repository({
    'package.json': '{\n  "name": "bi-components",\n  "version": "1.21.0"\n}\n',
    'package-lock.json': '{\n  "name": "bi-components",\n  "version": "1.21.0",\n  "packages": {\n    "": {\n      "name": "bi-components",\n      "version": "1.21.0"\n    }\n  }\n}\n',
    'CHANGELOG.md': '## 1.21.0 (2026-12-17)\n',
    'docs/examples/react-sandbox/package-lock.json': EXAMPLE_LOCK,
    'docs/new-page.md': 'Since 1.21.0, it works.\n',
    'README.md': 'https://cdn.jsdelivr.net/npm/bi-components@1.21.0/dist/bi-components.js\n',
  });
  try {
    const { changed, left } = bump(root, '1.21.0', '1.22.0', { write: true });
    assert.deepEqual(changed.map(({ file }) => file).sort(),
      ['README.md', 'docs/examples/react-sandbox/package-lock.json', 'package-lock.json', 'package.json']);
    assert.deepEqual(left, [{ file: 'docs/new-page.md', line: 1, text: 'Since 1.21.0, it works.' }]);
    assert.equal(readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), '## 1.21.0 (2026-12-17)\n');
    assert.match(readFileSync(path.join(root, 'docs/examples/react-sandbox/package-lock.json'), 'utf8'), /"jiti": ">=1\.21\.0"/);
    assert.match(readFileSync(path.join(root, 'package.json'), 'utf8'), /"version": "1\.22\.0"/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('another package at the same number is its version, not ours: left as it is, never reported', () => {
  const code = "const DUCKDB_URL = 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@9.8.7/+esm';\n"
    + "import 'https://cdn.jsdelivr.net/npm/bi-components@9.8.7/dist/bi-components.js';\n";
  assert.equal(bumpText('src/x.js', code, '9.8.7', '9.8.8').text, code.replace('bi-components@9.8.7', 'bi-components@9.8.8'));
  assert.deepEqual(occurrences(code, '9.8.7', 'src/x.js').map(({ line }) => line), [2]);
  const pkg = '{\n  "name": "bi-components",\n  "version": "9.8.7",\n  "devDependencies": {\n    "@duckdb/duckdb-wasm": "9.8.7"\n  }\n}\n';
  assert.deepEqual(occurrences(pkg, '9.8.7', 'package.json').map(({ line }) => line), [3]);
  // A Python requirement of another package, never one of bi-components
  assert.deepEqual(occurrences('duckdb>=9.8.7\nfastmcp[cli] == 9.8.7\nbi-components==9.8.7\n', '9.8.7', 'docs/examples/server/requirements.txt').map(({ line }) => line), [3]);
  // A package named in code, then its version
  assert.deepEqual(occurrences('`@modelcontextprotocol/ext-apps` 9.8.7, `bi-components` 9.8.7', '9.8.7', 'docs/x.md').map(({ line }) => line), [1]);
  assert.deepEqual(occurrences('`@modelcontextprotocol/ext-apps` 9.8.7', '9.8.7', 'docs/x.md'), []);
  // A milestone is not the version of the library: the promise of compatibility names 2.0.0 long before it
  assert.deepEqual(occurrences('Until 9.8.7, a minor may break. From 9.8.7, only a major; before 9.8.7, nothing.', '9.8.7', 'docs/x.md'), []);
  assert.deepEqual(occurrences('Since 9.8.7, it works.', '9.8.7', 'docs/x.md').map(({ line }) => line), [1]);
  // Elsewhere than a package.json, a key that reads as a package is not taken for a dependency
  assert.deepEqual(occurrences('{ "libraryVersion": "9.8.7" }', '9.8.7', 'docs/x.json').map(({ line }) => line), [1]);
});

test('this repository: a bump would leave the version in no file the rules do not know', () => {
  const current = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const { changed, left } = bump(ROOT, current, '999.999.999');
  assert.deepEqual(left, [], 'Add a rule to scripts/bump_version.mjs, or the file to its KEEP');
  assert.ok(changed.some(({ file }) => file === 'package.json'));
});

// The next release, whichever it is, rehearsed in memory: the bump, then the check its tests run at the new version.
// The release of 1.32.0 (@duckdb/duckdb-wasm at 1.32.0 too) would have failed here, in a pull request; the one of 1.33.0
// (a fixture of this file rewritten by the bump) cannot happen again: tests/ is UNTOUCHED.
// Only on pull requests: in the release (BUMP_LOOKAHEAD=off, release.yml), this commit is the next release, and a
// place one of the releases after it would trip on is fixed in a pull request, it does not stop this one.
test('this repository: the next patch, minor and major would pass their own check', {
  skip: process.env.BUMP_LOOKAHEAD === 'off' && 'BUMP_LOOKAHEAD=off: the release checks its own version only',
}, () => {
  const current = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  assert.deepEqual(nextVersions('1.9.3'), ['1.9.4', '1.10.0', '2.0.0']);
  for (const to of nextVersions(current)) {
    const { changed, left } = rehearse(ROOT, current, to);
    assert.deepEqual(left, [], `${current} -> ${to}: add a rule to scripts/bump_version.mjs, or the file to its KEEP`);
    assert.ok(changed.some(({ file }) => file === 'package.json'));
  }
});
