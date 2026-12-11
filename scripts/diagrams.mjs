// Copies the diagram kit (docs/assets/diagrams/kit.css) into the <style> of every diagram of docs/assets/diagrams/.
// Each diagram carries the kit, so that the same file works inline in a page of the site, as an <img> in a README
// on GitHub, and in the apps of the examples. tests/diagrams.test.mjs checks that they are in step.
//   node scripts/diagrams.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const DIR = new URL('../docs/assets/diagrams/', import.meta.url).pathname;
export const kit = () => readFileSync(join(DIR, 'kit.css'), 'utf8').trim();
export const diagrams = () => readdirSync(DIR).filter((name) => name.endsWith('.svg')).sort();
export const withKit = (svg) => svg.replace(/<style>[\s\S]*?<\/style>/, `<style>\n${kit()}\n</style>`);

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const name of diagrams()) {
    const path = join(DIR, name);
    const before = readFileSync(path, 'utf8');
    const after = withKit(before);
    if (after !== before) { writeFileSync(path, after); console.log(`${name}: kit updated`); }
  }
}
