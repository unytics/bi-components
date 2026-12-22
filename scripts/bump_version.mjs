#!/usr/bin/env node
// Changes the version of BI Components, from the one of package.json to a new one, everywhere it is the version of
// this library: package.json and package-lock.json, the lock files of the examples (their entry of bi-components),
// the addresses of the docs (bi-components@X, bi-components==X, @vX), the code and the tests that pin it. The Python
// package takes its version from package.json (python/setup.py): nothing to change there.
//
//   node scripts/bump_version.mjs 1.26.0     changes the files, then fails if the old version is left somewhere
//   node scripts/bump_version.mjs --check    changes nothing: rehearses the next patch, minor and major (rehearse())
//
// Each place is a rule, never a blind replace: a dependency range that happens to read the same ("jiti": ">=1.21.0")
// or another package of a lock file at the same number stays as it is. After the bump, every file that still holds the
// old version fails the run, unless it is in KEEP (where an old version is history, or someone else's number): a
// new place is noticed, and gets a rule here. The files of tests/ are never changed (UNTOUCHED): a fixture may hold
// any version, and a release that rewrote one would break its own tests. tests/bump_version.test.mjs rehearses the
// bumps to the next patch, minor and major on the repository (rehearse(): the bump, then the check of the release at
// the new version), so a pull request that adds such a place fails there, not on the day of the release.
//
// The release workflow (.github/workflows/release.yml) runs it; nobody bumps by hand.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = /^\d+\.\d+\.\d+$/;

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The version, not the start of a longer one (1.2.0 in 1.2.01 or 1.2.0-beta)
const exactly = (version) => `${escape(version)}(?![\\w-]|\\.\\d)`;

// One rule: where (a test on the path, relative to the root, with / as separator) and what (a pattern whose group
// `before` is kept, followed by the version).
export const RULES = [
  { name: 'an address or a command of the package: bi-components@X, @vX (jsDelivr, npx, npm install)',
    files: () => true, before: 'bi-components@v?' },
  { name: 'the Python package pinned: bi-components==X', files: () => true, before: 'bi-components==' },
  { name: 'a dependency on the package: "bi-components": "X"', files: () => true, before: '"bi-components": "' },
  { name: '"in version X", "BI Components X"', files: (file) => file.endsWith('.md'), before: '(?:in version |BI Components )' },
  { name: 'the tag `vX`', files: (file) => file.endsWith('.md'), before: '`v' },
  { name: 'the version in a table: `X`', files: (file) => file === 'docs/reference/install.md', before: '`' },
  { name: '__version__ in the Python reference: `"X"`', files: (file) => file === 'docs/reference/python/index.md', before: '`"' },
  { name: 'the version of package.json and of the root of package-lock.json',
    files: (file) => file === 'package.json' || file === 'package-lock.json', before: '^  "version": "', flags: 'm' },
  { name: 'the root package of package-lock.json', files: (file) => file === 'package-lock.json',
    before: '"": \\{\\s*"name": "bi-components",\\s*"version": "' },
  { name: 'the entry of bi-components in the lock file of an example (only that entry)',
    files: (file) => file.endsWith('package-lock.json'), before: '"node_modules/bi-components": \\{\\s*"version": "' },
  { name: 'library_version in an example of the docs or of the Python package: "library_version": "X"',
    files: (file) => file.endsWith('.md') || file.startsWith('python/src/'), before: '"library_version": "' },
  { name: 'the version of the library in a recorded conversation of the example server',
    files: (file) => /^docs\/examples\/server\/data\/conversations\/[^/]+\.json$/.test(file), before: '"version": "' },
];

// Where an old version legitimately stays. Each with its reason.
export const KEEP = [
  { files: (file) => file === 'CHANGELOG.md', why: 'the history of every version' },
  { files: (file) => file.startsWith('changes/'), why: 'the changelog fragments of the next version may name older ones' },
  { files: (file) => file.startsWith('docs/examples/server/data/artifacts/'), why: 'the version each recorded artifact was written with (record.py keeps it)' },
  { files: (file) => file.endsWith('package-lock.json'),
    why: 'other packages of a lock file may have the same number, or depend on a range that reads the same (jiti >=1.21.0); the entries of bi-components have their rules' },
];

// Never changed, never reported: the tests and their fixtures may hold any version, the current one included (a
// fixture of tests/bump_version.test.mjs rewritten by the bump once broke a release). A test that needs the version
// of the library reads package.json.
export const UNTOUCHED = [
  { files: (file) => file.startsWith('tests/'), why: 'the tests and their fixtures: versions of their own' },
];
export const untouched = (file) => UNTOUCHED.find((entry) => entry.files(file));

// The files that must change on every bump: a rule that stopped matching them is a bug of this script
const REQUIRED = ['package.json', 'package-lock.json'];

// The text of one file, at the new version, and how many places changed
export function bumpText(file, text, from, to) {
  let count = 0;
  if (untouched(file)) {
    return { text, count };
  }
  for (const rule of RULES) {
    if (!rule.files(file)) {
      continue;
    }
    const pattern = new RegExp(`(${rule.before})${exactly(from)}`, `g${rule.flags || ''}`);
    text = text.replace(pattern, (match, before) => {
      count += 1;
      return `${before}${to}`;
    });
  }
  return { text, count };
}

// Another package at the same number is its version, not ours: `@duckdb/duckdb-wasm@X` (an address, an import),
// and in a package.json `"@duckdb/duckdb-wasm": "X"` (a dependency). bi-components is never another package.
const OTHER_ADDRESS = /(?:^|[^\w@.-])((?:@[\w.-]+\/)?[\w.-]+)@v?$/;
const OTHER_DEPENDENCY = /"((?:@[\w.-]+\/)?[\w.-]+)":\s*"$/;
// A Python requirement: `duckdb>=X`, `pandas==X` (requirements.txt, pyproject.toml, setup.py)
const OTHER_REQUIREMENT = /(?:^|[^\w.-])([A-Za-z][\w.-]*)(?:\[[\w,.-]+\])?\s*(?:===?|>=|<=|~=|!=|>|<)\s*$/;
// A package named in code in a page, then its version: `@modelcontextprotocol/ext-apps` X
const OTHER_NAMED = /`((?:@[\w.-]+\/)?[\w.-]+)` $/;
function otherPackage(before, file) {
  const address = OTHER_ADDRESS.exec(before) || OTHER_REQUIREMENT.exec(before) || OTHER_NAMED.exec(before);
  if (address) {
    return address[1] !== 'bi-components';
  }
  const dependency = file && path.basename(file) === 'package.json' ? OTHER_DEPENDENCY.exec(before) : null;
  return Boolean(dependency) && !['bi-components', 'version'].includes(dependency[1]);
}

// The places of a text where the version is still written: [{ line, text }]. `file` (relative to the root): where the
// text is, for the dependencies of a package.json.
// A milestone, not the version of the library: "until 2.0.0", "before 2.0.0", "from 2.0.0" (the promise of
// compatibility). Never changed by a bump, nor reported.
const MILESTONE = /\b(?:before|until|from) $/i;

export function occurrences(text, version, file = null) {
  const pattern = new RegExp(exactly(version), 'g');
  return text.split('\n').flatMap((line, index) => {
    const ours = [...line.matchAll(pattern)].some((match) => {
      const before = line.slice(0, match.index);
      return !otherPackage(before, file) && !MILESTONE.test(before);
    });
    return ours ? [{ line: index + 1, text: line.trim().slice(0, 160) }] : [];
  });
}

export const kept = (file) => KEEP.find((entry) => entry.files(file));

export function compare(a, b) {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

// The tracked files that hold the version (git grep: fast, and only what the repository has)
function filesWith(root, version) {
  try {
    return execFileSync('git', ['grep', '-l', '-I', '-F', version], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch (error) {
    if (error.status === 1) {
      return [];
    }
    throw error;
  }
}

// The bump of a repository: { changed: [{ file, count }], left: [{ file, line, text }], texts: Map(file, new text) }.
// Writes only when write is true. `files` and `read`: the files that hold `from` and their text, in place of the
// repository on disk (rehearse() passes the texts of a bump made in memory).
export function bump(root, from, to, { write = false, files = null, read = null } = {}) {
  const changed = [];
  const left = [];
  const texts = new Map();
  for (const file of files || filesWith(root, from)) {
    if (untouched(file)) {
      continue;
    }
    const before = read ? read(file) : readFileSync(path.join(root, file), 'utf8');
    // The release pushes with the GITHUB_TOKEN, which may not change a file of .github/workflows/: none names the version
    if (file.startsWith('.github/workflows/')) {
      left.push(...occurrences(before, from, file).map((place) => ({ ...place, file, text: `the release may not change .github/workflows/: write <version> there, not the version (${place.text})` })));
      continue;
    }
    const { text, count } = bumpText(file, before, from, to);
    if (count) {
      changed.push({ file, count });
      texts.set(file, text);
      if (write) {
        writeFileSync(path.join(root, file), text);
      }
    }
    if (!kept(file)) {
      left.push(...occurrences(text, from, file).map((place) => ({ file, ...place })));
    }
  }
  for (const file of REQUIRED) {
    if (!changed.some((entry) => entry.file === file)) {
      left.push({ file, line: 0, text: `the version ${from} was not found in ${file}: is package.json at ${from}?` });
    }
  }
  return { changed, left, texts };
}

// A release rehearsed in memory, nothing written: the bump from `from` to `to`, then, on the files as the bump left
// them, the check the tests of the release run at `to` (a bump from `to`). The places left by either: a release to
// `to` would fail at them (1.32.0 failed at the second: @duckdb/duckdb-wasm was at 1.32.0 too).
export function rehearse(root, from, to) {
  const first = bump(root, from, to);
  const after = (file) => first.texts.get(file) ?? readFileSync(path.join(root, file), 'utf8');
  const files = [...new Set([...filesWith(root, to), ...first.texts.keys()])].filter((file) => after(file).includes(to));
  const next = to === '999.999.999' ? '999.999.1000' : '999.999.999';
  const second = bump(root, to, next, { files, read: after });
  return {
    changed: first.changed,
    left: [...first.left, ...second.left.map((place) => ({ ...place, text: `once at ${to}: ${place.text}` }))],
  };
}

// The next patch, minor and major of a version
export const nextVersions = (version) => {
  const [major, minor, patch] = version.split('.').map(Number);
  return [`${major}.${minor}.${patch + 1}`, `${major}.${minor + 1}.0`, `${major + 1}.0.0`];
};

export function leftMessage(left, from) {
  return `The old version ${from} is still written in places no rule of scripts/bump_version.mjs knows:\n`
    + left.map(({ file, line, text }) => `  ${file}:${line}: ${text}`).join('\n')
    + '\nIf it is the version of this library, add a rule to RULES; if it must stay (history, another package), add the file to KEEP, with why.';
}

function main(args) {
  const current = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  if (args[0] === '--check') {
    // The next releases, rehearsed: the bump, then the check of the release at the new version
    let failed = false;
    for (const to of nextVersions(current)) {
      const { changed, left } = rehearse(ROOT, current, to);
      if (left.length) {
        console.error(`${current} -> ${to}: ${leftMessage(left, current)}`);
        failed = true;
      } else {
        console.log(`${current} -> ${to}: ${changed.length} files changed, the version left nowhere else.`);
      }
    }
    process.exit(failed ? 1 : 0);
  }
  const [to] = args;
  if (!VERSION.test(to || '')) {
    console.error('Usage: node scripts/bump_version.mjs <version>, for instance 1.26.0 (or --check)');
    process.exit(2);
  }
  if (compare(to, current) <= 0) {
    console.error(`${to} is not after the version of package.json, ${current}`);
    process.exit(1);
  }
  const { changed, left } = bump(ROOT, current, to, { write: true });
  for (const { file, count } of changed) {
    console.log(`${file}: ${count}`);
  }
  if (left.length) {
    console.error(leftMessage(left, current));
    process.exit(1);
  }
  console.log(`${current} -> ${to}: ${changed.length} files.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
