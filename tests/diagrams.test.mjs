// The diagrams of the documentation (docs/assets/diagrams/): hand-written SVG, one file per diagram, with the kit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIR, diagrams, kit, withKit } from '../scripts/diagrams.mjs';

for (const name of diagrams()) {
  const svg = readFileSync(join(DIR, name), 'utf8');
  const id = name.replace(/\.svg$/, '');
  test(`${name}: an accessible SVG with the kit`, () => {
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" class="dg" width="\d+" height="\d+" viewBox="0 0 \d+ \d+" role="img" aria-label="[^"]{20,}">/,
      'starts with <svg xmlns class="dg" width height viewBox role="img" aria-label="...">');
    assert.equal(svg, withKit(svg), 'the <style> is the kit: run node scripts/diagrams.mjs');
    // A blank line would end the block of HTML in which Markdown leaves the diagram as it is
    assert.doesNotMatch(svg, /\n\s*\n/, 'no blank line');
    // Drawn for a phone, 340 wide: on a screen of 360 pixels, text of 13 is drawn at 12 pixels or more
    // (tests/docs_phone.e2e.mjs measures it in the pages). The same drawing serves the computer
    const width = Number(svg.match(/viewBox="0 0 (\d+)/)[1]);
    assert.ok(width <= 340, `at most 340 wide (${width})`);
    for (const [, size] of svg.matchAll(/font-size:\s*([\d.]+)px/g)) assert.ok(Number(size) >= 13, `no text under 13 (${size}px)`);
    // Dashes say "written by a model or a user": only dg-untrusted draws them
    assert.doesNotMatch(svg.replace(/<style>[\s\S]*?<\/style>/, ''), /stroke-dasharray/, 'no dashes of its own: dg-untrusted has them');
    // Several diagrams in one page: their markers must not take each other's place
    for (const [, markerId] of svg.matchAll(/ id="([^"]+)"/g)) assert.ok(markerId.startsWith(`${id}-`), `id ${markerId} starts with ${id}-`);
    assert.doesNotMatch(svg, /<script|on\w+=/i, 'no script');
  });
}

test('kit.css: dark only when the page is dark, boxes as outlines', () => {
  const css = kit();
  // On a phone set to dark, a light page keeps light diagrams: no rule on the system setting alone inside a page
  assert.doesNotMatch(css, /:root:not\(/, 'no dark theme for a page that has none');
  assert.match(css, /@media \(prefers-color-scheme:dark\)\{\.dg:root\{/, 'the file alone (an image) follows the system');
  assert.match(css, /\[data-md-color-scheme="slate"\] \.dg/, 'the dark theme of the site');
  assert.match(css, /\.dg \.dg-box\{fill:none;/, 'a box is an outline');
  assert.match(css, /\.dg \.dg-untrusted\{fill:none;[^}]*stroke-dasharray/, 'untrusted: dashed outline');
});
