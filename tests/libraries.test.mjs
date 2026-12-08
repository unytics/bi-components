// The libraries bi-components.js loads on demand (src/libraries.js), and the size check of the build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIBRARIES, LIBRARY_FILES, createLoader, librariesFolder, libraryUrl, loadError } from '../src/libraries.js';
import { installed, sizeProblem } from '../scripts/build.mjs';

const FOLDER = 'https://cdn.test/npm/bi-components@1.8.0/dist/';

// A window, and a loadScript that "runs" a script by setting its global, after a turn of the event loop
function fakePage({ fail = [] } = {}) {
  const win = {};
  const loaded = [];
  const loadScript = async (url) => {
    loaded.push(url);
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (fail.some((part) => url.includes(part))) {
      throw new Error('404');
    }
    const library = Object.values(LIBRARIES).find((entry) => url.endsWith(entry.file) || url === entry.cdn);
    win[library.global] = { name: library.global };
  };
  return { win, loaded, loadScript };
}

test('the folder: the one of bi-components.js, of any script in a sandboxed frame, else none (jsDelivr)', () => {
  assert.equal(librariesFolder({ src: `${FOLDER}bi-components.js` }), FOLDER);
  assert.equal(librariesFolder({ src: 'https://app.test/static/bi-components.min.js?v=2' }), 'https://app.test/static/');
  // A frame: the Host allowed the files next to the script it gave, whatever its name
  assert.equal(librariesFolder({ src: 'https://app.test/static/bic.js' }, { embedded: true }), 'https://app.test/static/');
  // A module of src/ (no currentScript), an inline script, or bi-components.js inside the bundle of an application
  assert.equal(librariesFolder(null), null);
  assert.equal(librariesFolder({ src: '' }), null);
  assert.equal(librariesFolder({ src: 'https://app.test/assets/main.3f2a.js' }), null);
});

test('the address of a library: next to bi-components.js, or the same file on jsDelivr', () => {
  assert.equal(libraryUrl('echarts', FOLDER), `${FOLDER}echarts.js`);
  assert.equal(libraryUrl('ssf', FOLDER), `${FOLDER}ssf.js`);
  assert.equal(libraryUrl('echarts', null), 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.min.js');
  assert.equal(libraryUrl('ssf', null), 'https://cdn.jsdelivr.net/npm/ssf@0.11.2/ssf.js');
  assert.throws(() => libraryUrl('d3', FOLDER), /Unknown library "d3": echarts, ssf/);
  assert.deepEqual(LIBRARY_FILES, ['echarts.js', 'ssf.js']);
});

test('the jsDelivr addresses name the versions installed, which the build copies into dist/', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const [name, { cdn }] of Object.entries(LIBRARIES)) {
    assert.ok(cdn.includes(`/${name}@${pkg.devDependencies[name]}/`), cdn);
    assert.ok(installed(cdn));  // throws when node_modules holds another version
  }
});

test('a library is loaded once, whoever asks first, and only when asked', async () => {
  const { win, loaded, loadScript } = fakePage();
  const load = createLoader({ win, folder: FOLDER, loadScript });
  assert.deepEqual(loaded, []);  // nothing at start-up
  const [first, second] = await Promise.all([load('echarts'), load('echarts')]);
  assert.equal(first, second);
  assert.equal(await load('echarts'), first);
  assert.deepEqual(loaded, [`${FOLDER}echarts.js`]);
  await load('ssf');
  assert.deepEqual(loaded, [`${FOLDER}echarts.js`, `${FOLDER}ssf.js`]);
});

test('a library already on the page is used as it is', async () => {
  const { win, loaded, loadScript } = fakePage();
  const own = { name: 'the page own ECharts' };
  win.echarts = own;
  const load = createLoader({ win, folder: FOLDER, loadScript });
  assert.equal(await load('echarts'), own);
  assert.deepEqual(loaded, []);
});

test('without a folder, the file of jsDelivr', async () => {
  const { win, loaded, loadScript } = fakePage();
  await createLoader({ win, folder: null, loadScript })('ssf');
  assert.deepEqual(loaded, ['https://cdn.jsdelivr.net/npm/ssf@0.11.2/ssf.js']);
});

test('a file that cannot be loaded says to copy it next to bi-components.js, and the next call tries again', async () => {
  const page = fakePage({ fail: ['echarts'] });
  const load = createLoader({ ...page, folder: FOLDER });
  await assert.rejects(load('echarts'), { message: `bi-components.js loads echarts.js from the same folder: copy it next to it (${FOLDER}echarts.js could not be loaded)` });
  await assert.rejects(load('echarts'));
  assert.equal(page.loaded.length, 2);
  // A script that runs but sets nothing is refused the same way
  const empty = createLoader({ win: {}, folder: FOLDER, loadScript: async () => {} });
  await assert.rejects(empty('ssf'), /loads ssf\.js from the same folder/);
  assert.match(loadError('echarts', 'https://cdn.jsdelivr.net/x.js', null).message, /^echarts\.js could not be loaded from https:\/\/cdn\.jsdelivr\.net\/x\.js$/);
});

test('the build fails when bi-components.js grows by more than 5% over the size recorded', () => {
  const recorded = { 'bi-components.js': { bytes: 200000, gzip: 70000 }, 'echarts.js': { bytes: 1, gzip: 1 } };
  assert.equal(sizeProblem({ 'bi-components.js': { gzip: 73500 } }, recorded), null);  // +5%: accepted
  assert.equal(sizeProblem({ 'bi-components.js': { gzip: 60000 } }, recorded), null);
  // Only bi-components.js is watched: ECharts is the version written in the code
  assert.equal(sizeProblem({ 'bi-components.js': { gzip: 70000 }, 'echarts.js': { gzip: 400000 } }, recorded), null);
  assert.match(sizeProblem({ 'bi-components.js': { gzip: 73600 } }, recorded), /bi-components\.js weighs 73\.6 kB compressed, 5\.1% more than the 70\.0 kB recorded.*npm run build -- --sizes/);
});

test('scripts/sizes.json records every published script', () => {
  const sizes = JSON.parse(readFileSync(new URL('../scripts/sizes.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(sizes).sort(), ['bi-components-host.js', 'bi-components.js', 'echarts.js', 'ssf.js']);
  // What the roadmap asks: the components and what they need, ECharts aside, under 250 kB compressed
  assert.ok(sizes['bi-components.js'].gzip + sizes['ssf.js'].gzip < 250000);
});
