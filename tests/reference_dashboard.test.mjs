// The reference dashboard of the examples (docs/examples/data/dashboard.html): the sandbox apps show the file as it
// is; the static React, Vue and Svelte apps write it with their components, first, before what each one adds. Their
// list of components (tag, title, measure, by, time, breakdown, dimension) must be the one of the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../docs/examples/${file}`, import.meta.url), 'utf8');
const KEYS = ['title', 'measure', 'by', 'time', 'breakdown-by', 'dimension'];
const kebab = (name) => name.replace(/[A-Z]/g, (letter, index) => `${index ? '-' : ''}${letter.toLowerCase()}`);

// Every element of a component of the library, in order, with the attributes that say what it shows
function components(text) {
  const list = [];
  for (const [, tag, attributes] of text.matchAll(/<([A-Za-z][\w-]*)\b([^<>]*?)\/?>/g)) {
    const name = kebab(tag);
    if (!/^(score-card|bar-chart|line-chart|pie-chart|data-table|period-filter|value-filter)$/.test(name)) continue;
    const values = Object.fromEntries([...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [kebab(key), value]));
    list.push([name, ...KEYS.map((key) => values[key] ?? '')].join(' | '));
  }
  return list;
}

const between = (text, start, end) => text.slice(text.indexOf(start), text.indexOf(end));
const reference = components(read('data/dashboard.html'));

test('the reference dashboard has filters, score cards, charts and a table', () => {
  assert.ok(reference.length >= 10, reference.join('\n'));
});

for (const [app, text] of [
  ['react-static', between(read('react-static/src/App.jsx'), '<BiDashboard>', '</BiDashboard>')],
  ['vue-static', between(read('vue-static/src/App.vue'), '<BiDashboard>', '</BiDashboard>')],
  ['svelte-static', between(read('svelte-static/src/routes/+page.svelte'), '<bi-dashboard>', '</bi-dashboard>')],
]) {
  test(`${app} writes the reference dashboard`, () => {
    assert.deepEqual(components(text), reference);
  });
}
