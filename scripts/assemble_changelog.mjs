#!/usr/bin/env node
// Builds the section of a version in CHANGELOG.md from the fragments of changes/ (one per pull request, the format is
// in changes/README.md), then deletes them.
//
//   node scripts/assemble_changelog.mjs 1.26.0 2026-12-19    writes the section, deletes the fragments
//   node scripts/assemble_changelog.mjs --check              changes nothing: fails on a fragment it cannot read
//
// The section: the intros of the fragments, as paragraphs; one `### Added` with the items of every fragment, the same
// for `### Fixed`; then each `### Changed: ...` whole. Fragments are read in the order of their names, so the same
// fragments always give the same section. The release workflow (.github/workflows/release.yml) runs it.
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HEADINGS = '`### Added`, `### Fixed` or `### Changed: <title>`';

// One fragment: { intro, added, fixed, changed: [{ title, body }] }, each a text without blank lines around it
export function parseFragment(name, text) {
  const fragment = { intro: [], added: [], fixed: [], changed: [] };
  let current = fragment.intro;
  let fenced = false;  // in a block of code, a line that starts with # is code (a comment), not a heading
  text.replace(/\r\n/g, '\n').split('\n').forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
    }
    const heading = !fenced && /^(#{1,3})\s+(.*?)\s*$/.exec(line);
    if (!heading) {
      current.push(line);
      return;
    }
    const [, level, title] = heading;
    const changed = /^Changed:\s*(\S.*)$/.exec(title);
    if (level === '###' && title === 'Added') {
      current = fragment.added;
    } else if (level === '###' && title === 'Fixed') {
      current = fragment.fixed;
    } else if (level === '###' && changed) {
      const section = { title: changed[1], lines: [] };
      fragment.changed.push(section);
      current = section.lines;
    } else {
      throw new Error(`changes/${name}, line ${index + 1}: "${line}" is not a heading of a fragment. Write ${HEADINGS} (see changes/README.md)`);
    }
  });
  const trim = (lines) => lines.join('\n').replace(/^\s*\n|\s+$/g, '');
  const result = {
    intro: trim(fragment.intro),
    added: trim(fragment.added),
    fixed: trim(fragment.fixed),
    changed: fragment.changed.map(({ title, lines }) => ({ title, body: trim(lines) })),
  };
  for (const [key, heading] of [['added', 'Added'], ['fixed', 'Fixed']]) {
    if (result[key] && !result[key].startsWith('- ')) {
      throw new Error(`changes/${name}: the section ### ${heading} is a list, each item starting with "- "`);
    }
  }
  for (const { title, body } of result.changed) {
    if (!body) {
      throw new Error(`changes/${name}: the section ### Changed: ${title} is empty: say what breaks and what to write instead`);
    }
  }
  if (!result.intro && !result.added && !result.fixed && !result.changed.length) {
    throw new Error(`changes/${name} is empty`);
  }
  return result;
}

// The section of a version, from its fragments ([{ name, text }], in any order)
export function assemble(fragments, version, date) {
  if (!fragments.length) {
    throw new Error('No fragment in changes/: nothing to release. Each pull request writes its entry in changes/<topic>.md (see changes/README.md)');
  }
  const parsed = [...fragments].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).map(({ name, text }) => parseFragment(name, text));
  const blocks = [`## ${version} (${date})`];
  blocks.push(...parsed.map((fragment) => fragment.intro).filter(Boolean));
  for (const [key, heading] of [['added', 'Added'], ['fixed', 'Fixed']]) {
    const items = parsed.map((fragment) => fragment[key]).filter(Boolean);
    if (items.length) {
      blocks.push(`### ${heading}`, items.join('\n'));
    }
  }
  for (const { title, body } of parsed.flatMap((fragment) => fragment.changed)) {
    blocks.push(`### Changed: ${title}`, body);
  }
  return `${blocks.join('\n\n')}\n`;
}

// CHANGELOG.md with the section first, after the paragraphs at its top
export function insertSection(changelog, section, version) {
  if (/^## Unreleased\b/m.test(changelog)) {
    throw new Error('CHANGELOG.md has a section "## Unreleased": move it to a fragment, changes/<topic>.md');
  }
  if (new RegExp(`^## ${version.replace(/\./g, '\\.')}(\\s|$)`, 'm').test(changelog)) {
    throw new Error(`CHANGELOG.md already has a section for ${version}`);
  }
  const first = changelog.search(/^## /m);
  if (first < 0) {
    return `${changelog.replace(/\s*$/, '')}\n\n${section}`;
  }
  return `${changelog.slice(0, first)}${section}\n${changelog.slice(first)}`;
}

export function fragmentNames(folder) {
  return readdirSync(folder).filter((name) => name.endsWith('.md') && name !== 'README.md').sort();
}

export function run(root, version, date, { write = true } = {}) {
  const folder = path.join(root, 'changes');
  const names = fragmentNames(folder);
  const section = assemble(names.map((name) => ({ name, text: readFileSync(path.join(folder, name), 'utf8') })), version, date);
  const file = path.join(root, 'CHANGELOG.md');
  const changelog = insertSection(readFileSync(file, 'utf8'), section, version);
  if (write) {
    writeFileSync(file, changelog);
    for (const name of names) {
      rmSync(path.join(folder, name));
    }
  }
  return { section, names };
}

function main(args) {
  try {
    if (args[0] === '--check') {
      const folder = path.join(ROOT, 'changes');
      const names = fragmentNames(folder);
      for (const name of names) {
        parseFragment(name, readFileSync(path.join(folder, name), 'utf8'));
      }
      console.log(`${names.length} fragments in changes/, all readable.`);
      return;
    }
    const [version, date] = args;
    if (!/^\d+\.\d+\.\d+$/.test(version || '') || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
      console.error('Usage: node scripts/assemble_changelog.mjs <version> <date>, for instance 1.26.0 2026-12-19 (or --check)');
      process.exit(2);
    }
    const { section, names } = run(ROOT, version, date);
    console.log(section);
    console.log(`From ${names.length} fragments: ${names.join(', ')}, deleted.`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
