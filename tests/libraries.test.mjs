// The libraries bi-components.js loads on demand (src/libraries.js), and the size check of the build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIBRARIES, LIBRARY_FILES, createLoader, fallbackNotice, librariesFolder, libraryOn, libraryUrl, loadError } from '../src/libraries.js';
import { installed, leaveImportsToTheBrowser, sizeProblem } from '../scripts/build.mjs';

const FOLDER = 'https://cdn.test/npm/bi-components@1.23.0/dist/';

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
    win[library.global] = { name: library.global, [library.uses]: () => {} };
  };
  return { win, loaded, loadScript };
}

const PAGE = 'https://app.test/sales/report.html';
const at = (folder, from) => ({ folder, from });

test('the folder: the one of bi-components.js, of any script in a sandboxed frame, else none (jsDelivr)', () => {
  assert.deepEqual(librariesFolder({ script: { src: `${FOLDER}bi-components.js` } }), at(FOLDER, 'script'));
  assert.deepEqual(librariesFolder({ script: { src: 'https://app.test/static/bi-components.min.js?v=2' } }), at('https://app.test/static/', 'script'));
  // A frame: the Host allowed the files next to the script it gave, whatever its name
  assert.deepEqual(librariesFolder({ script: { src: 'https://app.test/static/bic.js' }, embedded: true }), at('https://app.test/static/', 'frame'));
  // A module of src/ (no currentScript), an inline script, or bi-components.js inside the bundle of an application
  assert.deepEqual(librariesFolder(), at(null, 'none'));
  assert.deepEqual(librariesFolder({ script: { src: '' } }), at(null, 'none'));
  assert.deepEqual(librariesFolder({ script: { src: 'https://app.test/assets/main.3f2a.js' } }), at(null, 'none'));
});

test('the folder given by the page wins over the guess, except in a sandboxed frame', () => {
  const bundle = { src: 'https://app.test/assets/main.3f2a.js' };
  // Relative to the page, with or without the last slash
  assert.deepEqual(librariesFolder({ script: bundle, setting: '/assets/bic/', base: PAGE }), at('https://app.test/assets/bic/', 'setting'));
  assert.deepEqual(librariesFolder({ script: bundle, setting: 'vendor', base: PAGE }), at('https://app.test/sales/vendor/', 'setting'));
  assert.deepEqual(librariesFolder({ setting: ' https://static.test/bic ', base: PAGE }), at('https://static.test/bic/', 'setting'));
  // Over the folder of bi-components.js too: the page knows where it put the files
  assert.deepEqual(librariesFolder({ script: { src: `${FOLDER}bi-components.js` }, setting: '/assets/bic/', base: PAGE }), at('https://app.test/assets/bic/', 'setting'));
  // "jsdelivr": the CDN, on purpose (no message)
  assert.deepEqual(librariesFolder({ script: bundle, setting: 'jsdelivr', base: PAGE }), at(null, 'jsdelivr'));
  assert.deepEqual(librariesFolder({ script: { src: `${FOLDER}bi-components.js` }, setting: 'JSDelivr', base: PAGE }), at(null, 'jsdelivr'));
  // Empty: no setting
  assert.deepEqual(librariesFolder({ script: bundle, setting: '  ', base: PAGE }), at(null, 'none'));
  // In a frame, a setting (which the dashboard could write) is not read: the Host allowed one folder
  assert.deepEqual(librariesFolder({ script: { src: 'https://app.test/static/bic.js' }, embedded: true, setting: 'https://evil.test/', base: PAGE }), at('https://app.test/static/', 'frame'));
  // Not a folder
  assert.throws(() => librariesFolder({ setting: 'data:text/javascript,1', base: PAGE }), /is an http\(s\) folder or "jsdelivr", got "data:/);
  assert.throws(() => librariesFolder({ setting: '/assets/?v=2', base: PAGE }), /http\(s\) folder/);
  assert.throws(() => librariesFolder({ setting: 'relative/' }), /is an address or "jsdelivr", got "relative\/"/);
});

test('the message when jsDelivr is used because nothing said where the libraries are', () => {
  const text = fallbackNotice('echarts');
  assert.match(text, /^bi-components\.js loads echarts\.js from jsDelivr \(cdn\.jsdelivr\.net\)/);
  assert.match(text, /<meta name="bi-components-libraries" content="\/assets\/bi-components\/">/);
  assert.match(text, /BIComponents\.librariesFolder\('\/assets\/bi-components\/'\)/);
  assert.match(text, /content="jsdelivr"/);
});

test('the address of a library: next to bi-components.js, or the same file on jsDelivr', () => {
  assert.equal(libraryUrl('echarts', FOLDER), `${FOLDER}echarts.js`);
  assert.equal(libraryUrl('ssf', FOLDER), `${FOLDER}ssf.js`);
  assert.equal(libraryUrl('echarts', null), 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.min.js');
  assert.equal(libraryUrl('ssf', null), 'https://cdn.jsdelivr.net/npm/ssf@0.11.2/ssf.js');
  assert.throws(() => libraryUrl('d3', FOLDER), /Unknown library "d3": echarts, ssf/);
  assert.deepEqual(LIBRARY_FILES, ['echarts.js', 'ssf.js', 'bi-components-outputs.js']);
});

test('the jsDelivr addresses name the versions installed, which the build copies into dist/', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const [name, { cdn, own }] of Object.entries(LIBRARIES)) {
    if (own) {
      // Built from src/: the address names the version of the package
      assert.ok(cdn.includes(`/bi-components@${pkg.version}/`), cdn);
      continue;
    }
    // (echarts is an optional dependency: the render of the outputs draws its PNG images with it on a server)
    assert.ok(cdn.includes(`/${name}@${pkg.devDependencies[name] ?? pkg.optionalDependencies[name]}/`), cdn);
    assert.ok(installed(cdn));  // throws when node_modules holds another version
  }
});

test('a library is loaded once, whoever asks first, and only when asked', async () => {
  const { win, loaded, loadScript } = fakePage();
  const load = createLoader({ win, folder: () => at(FOLDER, 'script'), loadScript });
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
  const own = { name: 'the page own ECharts', init: () => {} };
  win.echarts = own;
  const asked = [];
  const load = createLoader({ win, folder: (name) => asked.push(name) && at(FOLDER, 'script'), loadScript });
  assert.equal(await load('echarts'), own);
  assert.deepEqual(loaded, []);
  assert.deepEqual(asked, []);  // the folder is not even looked for (no message about jsDelivr)
});

test('an element named like a library is not the library: <div id="echarts"> is window.echarts too', async () => {
  const { win, loaded, loadScript } = fakePage();
  win.echarts = { tagName: 'DIV' };
  win.SSF = { tagName: 'DIV' };
  assert.equal(libraryOn(win, 'echarts'), null);
  assert.equal(libraryOn(win, 'ssf'), null);
  const load = createLoader({ win, folder: () => at(FOLDER, 'script'), loadScript });
  assert.equal(typeof (await load('echarts')).init, 'function');
  assert.equal(typeof (await load('ssf')).format, 'function');
  assert.deepEqual(loaded, [`${FOLDER}echarts.js`, `${FOLDER}ssf.js`]);
});

test('without a folder, the file of jsDelivr', async () => {
  const { win, loaded, loadScript } = fakePage();
  await createLoader({ win, folder: () => at(null, 'none'), loadScript })('ssf');
  assert.deepEqual(loaded, ['https://cdn.jsdelivr.net/npm/ssf@0.11.2/ssf.js']);
});

test('a file that cannot be loaded says to copy it next to bi-components.js, and the next call tries again', async () => {
  const page = fakePage({ fail: ['echarts'] });
  const load = createLoader({ ...page, folder: () => at(FOLDER, 'script') });
  await assert.rejects(load('echarts'), { message: `bi-components.js loads echarts.js from the same folder: copy it next to it (${FOLDER}echarts.js could not be loaded)` });
  await assert.rejects(load('echarts'));
  assert.equal(page.loaded.length, 2);
  // A script that runs but sets nothing is refused the same way
  const empty = createLoader({ win: {}, folder: () => at(FOLDER, 'script'), loadScript: async () => {} });
  await assert.rejects(empty('ssf'), /loads ssf\.js from the same folder/);
  assert.match(loadError('echarts', 'https://cdn.jsdelivr.net/x.js', at(null, 'none')).message, /^echarts\.js could not be loaded from https:\/\/cdn\.jsdelivr\.net\/x\.js$/);
  // A folder given by the page, without the file in it
  assert.equal(loadError('ssf', 'https://app.test/assets/bic/ssf.js', at('https://app.test/assets/bic/', 'setting')).message,
    'bi-components.js loads ssf.js from the folder given by "bi-components-libraries": copy it there (https://app.test/assets/bic/ssf.js could not be loaded)');
});

test('the build fails when bi-components.js grows by more than 5% over the size recorded', () => {
  const recorded = { 'bi-components.js': { bytes: 200000, gzip: 70000 }, 'echarts.js': { bytes: 1, gzip: 1 } };
  assert.equal(sizeProblem({ 'bi-components.js': { gzip: 73500 } }, recorded), null);  // +5%: accepted
  assert.equal(sizeProblem({ 'bi-components.js': { gzip: 60000 } }, recorded), null);
  // Only bi-components.js is watched: ECharts is the version written in the code
  assert.equal(sizeProblem({ 'bi-components.js': { gzip: 70000 }, 'echarts.js': { gzip: 400000 } }, recorded), null);
  assert.match(sizeProblem({ 'bi-components.js': { gzip: 73600 } }, recorded), /bi-components\.js weighs 73\.6 kB compressed, 5\.1% more than the 70\.0 kB recorded.*npm run build -- --sizes/);
});

// The build measures every file a page loads (MEASURED in scripts/build.mjs), layout.css included since 1.10.0
// and conversation.css since 1.12.0 (chat.css, its new name, with the chat kit), bi-components-outputs.js since the outputs,
// and --sizes records them all: the file and the build agree
test('scripts/sizes.json records every published file', () => {
  const sizes = JSON.parse(readFileSync(new URL('../scripts/sizes.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(sizes).sort(), ['bi-components-chat.js', 'bi-components-duckdb.js', 'bi-components-host.js', 'bi-components-outputs.js', 'bi-components.js', 'chat.css', 'echarts.js', 'layout.css', 'ssf.js']);
  // What the roadmap asks: the components and what they need, ECharts aside, under 250 kB compressed
  assert.ok(sizes['bi-components.js'].gzip + sizes['ssf.js'].gzip < 250000);
});

// DuckDB-WASM is imported from jsDelivr by an address in a variable: a bundler of the application (webpack in
// Docusaurus or Next.js) must leave that import() to the browser, and esbuild drops the comments that say so
test('an import() of an address in a variable is left to the browser by the bundlers of applications', () => {
  assert.equal(
    leaveImportsToTheBrowser('async start(){let t=await import(fu),n=await import("./a.js");return import( url )}'),
    'async start(){let t=await import(/* webpackIgnore: true */ /* @vite-ignore */ fu),n=await import("./a.js");return import(/* webpackIgnore: true */ /* @vite-ignore */  url )}',
  );
  const built = new URL('../dist/bi-components.js', import.meta.url);
  let code;
  try {
    code = readFileSync(built, 'utf8');
  }
  catch {
    return;  // dist/ is not built (npm run build): the function above is what the build runs
  }
  const bare = code.match(/\bimport\(\s*[A-Za-z_$][\w$]*\s*\)/g);
  assert.equal(bare, null, `dist/bi-components.js: ${bare}`);
  assert.match(code, /import\(\/\* webpackIgnore: true \*\/ \/\* @vite-ignore \*\/ \w+\)/);
});
