// scripts/assemble_changelog.mjs: the fragments of changes/ become the section of a version in CHANGELOG.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemble, fragmentNames, insertSection, parseFragment, run } from '../scripts/assemble_changelog.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SIDEBAR = `The page of the chat app has a sidebar.

### Added

- \`createChat(root, { sidebar: true })\`: a sidebar before the thread.
- The routes of the sidebar,
  each on a store.

### Changed: \`newChatButton\` is gone

| Before | Now |
|---|---|
| \`newChatButton: true\` | \`sidebar: true\` |
`;

const TOOLS = `How a live dashboard is shown depends on the entry point.

### Fixed

- The text that closes a skill.

### Added

- \`create_chat_server(engine)\`.

### Changed: \`DEFAULT_TOOLS\` is gone

Write \`tools=TOOLS\`:

\`\`\`python
# a comment, not a heading
create_mcp_server(engine, tools=TOOLS)
\`\`\`

#### The tools of a host

Each in \`tools\`.
`;

const DOCS = `### Fixed

- A link of the reference.
`;

test('a section: the intros, then one Added, one Fixed, then each Changed whole, the fragments in the order of their names', () => {
  const section = assemble([{ name: 'tools.md', text: TOOLS }, { name: 'docs.md', text: DOCS }, { name: 'sidebar.md', text: SIDEBAR }], '1.26.0', '2026-12-19');
  assert.equal(section, `## 1.26.0 (2026-12-19)

The page of the chat app has a sidebar.

How a live dashboard is shown depends on the entry point.

### Added

- \`createChat(root, { sidebar: true })\`: a sidebar before the thread.
- The routes of the sidebar,
  each on a store.
- \`create_chat_server(engine)\`.

### Fixed

- A link of the reference.
- The text that closes a skill.

### Changed: \`newChatButton\` is gone

| Before | Now |
|---|---|
| \`newChatButton: true\` | \`sidebar: true\` |

### Changed: \`DEFAULT_TOOLS\` is gone

Write \`tools=TOOLS\`:

\`\`\`python
# a comment, not a heading
create_mcp_server(engine, tools=TOOLS)
\`\`\`

#### The tools of a host

Each in \`tools\`.
`);
});

test('a fragment with an unknown heading, a section that is not a list, an empty Changed or nothing at all is refused', () => {
  assert.throws(() => parseFragment('a.md', '### Removed\n\n- x\n'), /changes\/a\.md, line 1: "### Removed" is not a heading of a fragment/);
  assert.throws(() => parseFragment('a.md', '## Unreleased\n\n### Added\n\n- x\n'), /line 1: "## Unreleased"/);
  assert.throws(() => parseFragment('a.md', '### Changed\n\nx\n'), /"### Changed" is not a heading/);
  assert.throws(() => parseFragment('a.md', '### Added\n\nA paragraph.\n'), /### Added is a list/);
  assert.throws(() => parseFragment('a.md', '### Changed: a title\n\n'), /is empty: say what breaks/);
  assert.throws(() => parseFragment('a.md', '\n\n'), /changes\/a\.md is empty/);
});

test('no fragment: nothing to release', () => {
  assert.throws(() => assemble([], '1.26.0', '2026-12-19'), /No fragment in changes\/: nothing to release/);
});

const CHANGELOG = `# Changelog

The API is still settling.

## 1.2.0 (2026-12-18)

### Added

- Something.
`;

test('the section goes after the paragraphs at the top, before the previous version', () => {
  const section = assemble([{ name: 'docs.md', text: DOCS }], '1.26.0', '2026-12-19');
  assert.equal(insertSection(CHANGELOG, section, '1.26.0'), `# Changelog

The API is still settling.

## 1.26.0 (2026-12-19)

### Fixed

- A link of the reference.

## 1.2.0 (2026-12-18)

### Added

- Something.
`);
  assert.throws(() => insertSection(CHANGELOG, section, '1.2.0'), /already has a section for 1\.2\.0/);
  assert.throws(() => insertSection(CHANGELOG.replace('## 1.2.0', '## Unreleased\n\n## 1.2.0'), section, '1.26.0'), /"## Unreleased": move it to a fragment/);
});

test('run: CHANGELOG.md written, the fragments deleted, the README of changes/ kept', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'changelog-'));
  try {
    mkdirSync(path.join(root, 'changes'));
    writeFileSync(path.join(root, 'CHANGELOG.md'), CHANGELOG);
    writeFileSync(path.join(root, 'changes', 'README.md'), '# Changelog fragments\n');
    writeFileSync(path.join(root, 'changes', 'docs.md'), DOCS);
    writeFileSync(path.join(root, 'changes', 'sidebar.md'), SIDEBAR);
    const { names } = run(root, '1.26.0', '2026-12-19');
    assert.deepEqual(names, ['docs.md', 'sidebar.md']);
    assert.deepEqual(fragmentNames(path.join(root, 'changes')), []);
    assert.ok(existsSync(path.join(root, 'changes', 'README.md')));
    assert.match(readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), /^## 1\.26\.0 \(2026-12-19\)\n\nThe page of the chat app has a sidebar\.\n/m);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the latest section of CHANGELOG.md, written as one fragment, comes back the same', () => {
  const changelog = readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  const match = /^## (\d+\.\d+\.\d+) \((\d{4}-\d{2}-\d{2})\)\n\n([\s\S]*?)\n## /m.exec(changelog);
  assert.ok(match);
  const [, version, date, body] = match;
  assert.equal(assemble([{ name: 'all.md', text: body }], version, date), `## ${version} (${date})\n\n${body}`);
});

test('this repository: CHANGELOG.md has no Unreleased section, and every fragment of changes/ can be assembled', () => {
  assert.doesNotMatch(readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'), /^## Unreleased/m);
  const folder = path.join(ROOT, 'changes');
  for (const name of fragmentNames(folder)) {
    parseFragment(name, readFileSync(path.join(folder, name), 'utf8'));
  }
});
