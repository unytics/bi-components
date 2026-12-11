// The diagrams of the documentation (docs/assets/diagrams/): hand-written SVG, one file per diagram, with the kit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIR, diagrams, withKit } from '../scripts/diagrams.mjs';

for (const name of diagrams()) {
  const svg = readFileSync(join(DIR, name), 'utf8');
  const id = name.replace(/\.svg$/, '');
  test(`${name}: an accessible SVG with the kit`, () => {
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" class="dg" width="\d+" height="\d+" viewBox="0 0 \d+ \d+" role="img" aria-label="[^"]{20,}">/,
      'starts with <svg xmlns class="dg" width height viewBox role="img" aria-label="...">');
    assert.equal(svg, withKit(svg), 'the <style> is the kit: run node scripts/diagrams.mjs');
    // A blank line would end the block of HTML in which Markdown leaves the diagram as it is
    assert.doesNotMatch(svg, /\n\s*\n/, 'no blank line');
    // Drawn for a phone: the same drawing serves the computer
    const width = Number(svg.match(/viewBox="0 0 (\d+)/)[1]);
    assert.ok(width <= 380, `at most 380 wide (${width})`);
    // Several diagrams in one page: their markers must not take each other's place
    for (const [, markerId] of svg.matchAll(/ id="([^"]+)"/g)) assert.ok(markerId.startsWith(`${id}-`), `id ${markerId} starts with ${id}-`);
    assert.doesNotMatch(svg, /<script|on\w+=/i, 'no script');
  });
}
