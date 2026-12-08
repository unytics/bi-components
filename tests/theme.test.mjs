// The theme (src/theme.css, the defaults in src/dashboard.js) and the layout of the page (src/layout.css): the
// file a Host copies says what the components do, layout.css only reads variables of the theme, and the keys of
// the tabs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { THEME_VARIABLES, DEFAULT_PALETTE } from '../src/dashboard.js';
import { tabAfterKey } from '../src/components/tabs.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

test('src/theme.css gives the defaults of the components, and nothing else', () => {
  const css = withoutComments(read('src/theme.css'));
  const declared = Object.fromEntries([...css.matchAll(/(--bic-[a-z-]+)\s*:\s*([^;]+);/g)]
    .map(([, name, value]) => [name, value.replace(/\s+/g, ' ').trim()]));
  assert.deepEqual(declared, THEME_VARIABLES);
  // One accent for what matters, apart from the first colour of the palette; no daisyUI fallback
  assert.notEqual(THEME_VARIABLES['--bic-accent'], THEME_VARIABLES['--bic-primary']);
  assert.equal(DEFAULT_PALETTE.length, 10);
  assert.ok(!/--color-base|--color-primary/.test(read('src/dashboard.js')), 'no daisyUI variable in the defaults');
});

test('src/layout.css: in the layer "bic", with no specificity, and only the variables of the theme', () => {
  const css = withoutComments(read('src/layout.css'));
  assert.match(css.trim(), /^@layer bic \{[\s\S]*\}$/, 'one layer around everything');
  const outside = css.trim().replace(/^@layer bic \{/, '');
  let depth = 1;
  for (const character of outside) {
    depth += character === '{' ? 1 : character === '}' ? -1 : 0;
    assert.ok(depth >= 0);
  }
  assert.equal(depth, 0, 'nothing after the layer');
  // Every selector list is in :where() (or :root, which the theme sets at the same place), so a rule of the page wins
  for (const [, selector] of css.matchAll(/(?:^|[{};])\s*([^{};@]+?)\s*\{/g)) {
    if (/^(from|to|\d+%)$/.test(selector)) {
      continue;
    }
    assert.ok(/^:where\(/.test(selector) || selector === ':root' || /^:root\[data-theme="(dark|light)"\]$/.test(selector), `a selector with specificity: ${selector}`);
  }
  const variables = new Set([...css.matchAll(/var\((--bic-[a-z-]+)/g)].map(([, name]) => name));
  const own = new Set([...css.matchAll(/(--bic-[a-z-]+)\s*:/g)].map(([, name]) => name));
  for (const name of variables) {
    assert.ok(name in THEME_VARIABLES || name === '--bic-font' || own.has(name), `layout.css reads ${name}, which the theme does not have`);
  }
  // No colour written in it but the colours of the system, for the moment before the script sets the theme
  const colours = css.match(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/gi) || [];
  assert.deepEqual(colours, []);
});

test('tabs: arrows wrap around, Home and End go to the ends, other keys move nothing', () => {
  assert.equal(tabAfterKey('ArrowRight', 0, 3), 1);
  assert.equal(tabAfterKey('ArrowDown', 2, 3), 0);
  assert.equal(tabAfterKey('ArrowLeft', 0, 3), 2);
  assert.equal(tabAfterKey('ArrowUp', 1, 3), 0);
  assert.equal(tabAfterKey('Home', 2, 3), 0);
  assert.equal(tabAfterKey('End', 0, 3), 2);
  assert.equal(tabAfterKey('Enter', 0, 3), null);
  assert.equal(tabAfterKey('a', 0, 3), null);
  assert.equal(tabAfterKey('ArrowRight', 0, 0), null);
});
