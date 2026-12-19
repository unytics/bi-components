// Builds the published files:
//
// - dist/bi-components.js: every component, as a classic script that starts itself (src/bi-components.js). A page
//   of your own loads it with a <script> tag; each frame of embedDashboard too.
// - dist/echarts.js and dist/ssf.js: Apache ECharts (whole) and SSF, as classic scripts. bi-components.js loads
//   them from its own folder when a component needs them (src/libraries.js): ECharts for the first chart.
// - dist/layout.css: the page around the components (rows, cards), src/layout.css as it is. Optional in a page of
//   your own; embedDashboard gives it to its frames unless `layout: false`.
// - dist/inter.woff2 (and inter-LICENSE.txt): the font Inter, which bi-components.js adds to a page of its own,
//   with layout.css, when its <script> is a classic one (src/page_style.js).
// - dist/chat.css (and dist/conversation.css, its former name, the same file): the look of a conversation with a model
//   (thread, messages, visuals, cards of dashboards, the panel) and of the chat kit, src/chat.css as it is.
// - dist/bi-components-chat.js: the chat kit (createChat, src/bi-components-chat.js), optional; it imports the
//   bi-components-host.js next to it.
// - dist/bi-components-host.js: embedDashboard and restrictFilters, a small module (src/bi-components-host.js). By default,
//   its frames load the bi-components.js next to it, and may load the libraries next to that.
//
//   npm run build                  builds, and fails when bi-components.js grew by more than 5% (scripts/sizes.json)
//   npm run build -- --sizes       builds, and records the new sizes in scripts/sizes.json: commit it on purpose
//
// The modules of src/ stay usable as they are, without any build, in a page of your own: they import
// their libraries from jsDelivr. Here the same addresses are taken from node_modules, so the built file
// holds exactly the versions written in the code.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build, transform } from 'esbuild';
import { MANIFEST, componentsReference } from '../src/manifest.js';
import { componentsData } from '../src/outputs/kinds.js';
import { wrapperTypes } from './wrapper_types.mjs';
import { a2uiCatalog } from '../packages/a2ui/index.js';
import { markdocSchema } from '../packages/markdoc/index.js';
import { LIBRARIES } from '../src/libraries.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const JSDELIVR = /^https:\/\/cdn\.jsdelivr\.net\/npm\/((?:@[\w.-]+\/)?[\w.-]+)@(\d+\.\d+\.\d+)(\/.*)$/;

// 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.esm.min.js' -> node_modules/echarts/dist/echarts.esm.min.js
export function installed(url) {
  const match = url.match(JSDELIVR);
  if (!match) {
    throw new Error(`${url} is not a jsDelivr address with an exact version: it cannot be put in the build`);
  }
  const [, name, version, file] = match;
  const manifest = require.resolve(`${name}/package.json`);
  const found = JSON.parse(readFileSync(manifest, 'utf8')).version;
  if (found !== version) {
    throw new Error(`The code imports ${name}@${version} but ${found} is installed: align package.json and run npm install`);
  }
  // "+esm" is the module jsDelivr builds from a package: the package itself is the same thing here
  return file === '/+esm' ? require.resolve(name) : path.join(path.dirname(manifest), file);
}

// ECharts, which src/components/echarts.js imports for the modules used without a build, is not in the bundle: an
// empty module takes its place, and bi-components.js loads dist/echarts.js when the first chart renders.
const ECHARTS_MODULE = 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.esm.min.js';

const libraries = {
  name: 'libraries-from-node-modules',
  setup(build) {
    build.onResolve({ filter: /^https?:\/\// }, (args) => {
      // DuckDB-WASM stays on jsDelivr: imported when a page reads a file, never in a frame
      if (args.path.includes('/@duckdb/')) {
        return { path: args.path, external: true };
      }
      if (args.path === ECHARTS_MODULE) {
        installed(args.path);  // the version written in the code is the one installed
        return { path: args.path, namespace: 'loaded-on-demand' };
      }
      return { path: installed(args.path) };
    });
    // (`init` is what echarts.js looks at: undefined, the library is not here)
    build.onLoad({ filter: /.*/, namespace: 'loaded-on-demand' }, () => ({ contents: 'export const init = undefined;', loader: 'js' }));
  },
};

// dist/echarts.js and dist/ssf.js: the files of node_modules at the versions of src/libraries.js. ECharts is its
// own minified file, with its license; SSF is minified here, and keeps its global `SSF` (a classic script).
async function writeLibraries(outdir) {
  copyFileSync(installed(LIBRARIES.echarts.cdn), path.join(outdir, LIBRARIES.echarts.file));
  const ssf = await transform(readFileSync(installed(LIBRARIES.ssf.cdn), 'utf8'), { minify: true, target: 'es2015', legalComments: 'none' });
  const ssfVersion = LIBRARIES.ssf.cdn.match(/@(\d+\.\d+\.\d+)\//)[1];
  writeFileSync(path.join(outdir, LIBRARIES.ssf.file), `/*! SSF ${ssfVersion} (C) 2013-present SheetJS | Apache-2.0 | https://github.com/SheetJS/ssf */\n${ssf.code}`);
}

// An import() of an address known only when the code runs (DuckDB-WASM, from jsDelivr) is for the browser. A bundler
// of an application that bundles bi-components.js (webpack: Docusaurus, Next.js) would otherwise take it for one of
// its own modules, and replace it with one that fails ("Cannot find module"). esbuild drops the comments that tell
// bundlers so when it minifies: they are put back here, in the built file.
const LEAVE_TO_THE_BROWSER = '/* webpackIgnore: true */ /* @vite-ignore */ ';
export function leaveImportsToTheBrowser(code) {
  return code.replace(/\bimport\((?=\s*[A-Za-z_$][\w$]*\s*\))/g, `import(${LEAVE_TO_THE_BROWSER}`);
}

const version = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const banner = (what) => `/*! BI Components ${version} (${what}) | MIT | https://github.com/unytics/bi-components */`;
const common = { bundle: true, minify: true, target: 'es2020', legalComments: 'inline', logLevel: 'warning', absWorkingDir: ROOT };

export async function buildAll(outdir = path.join(ROOT, 'dist')) {
  await build({
    ...common,
    entryPoints: ['src/bi-components.js'],
    outfile: path.join(outdir, 'bi-components.js'),
    format: 'iife',
    plugins: [libraries],
    banner: { js: banner('the components; they load echarts.js (Apache ECharts, Apache-2.0) and ssf.js (SSF, Apache-2.0) from the same folder') },
  });
  const components = path.join(outdir, 'bi-components.js');
  writeFileSync(components, leaveImportsToTheBrowser(readFileSync(components, 'utf8')));
  await build({
    ...common,
    entryPoints: ['src/bi-components-host.js'],
    outfile: path.join(outdir, 'bi-components-host.js'),
    format: 'esm',
    banner: { js: banner('embedDashboard and restrictFilters: dashboards in a sandboxed frame, which loads bi-components.js') },
  });
  const host = path.join(outdir, 'bi-components-host.js');
  writeFileSync(host, leaveImportsToTheBrowser(readFileSync(host, 'utf8')));
  // The chat kit (createChat): optional, its own file. It imports bi-components-host.js next to it, not a copy
  await build({
    ...common,
    entryPoints: ['src/bi-components-chat.js'],
    outfile: path.join(outdir, 'bi-components-chat.js'),
    format: 'esm',
    external: ['./bi-components-host.js'],
    banner: { js: banner('the chat kit: createChat, a thread, a composer and a panel; it imports bi-components-host.js from the same folder') },
  });
  // The engine of a Host for <source-table> (createDuckDBEngine): imported by bi-components-host.js when first used
  await build({
    ...common,
    entryPoints: ['src/bi-components-duckdb.js'],
    outfile: path.join(outdir, 'bi-components-duckdb.js'),
    format: 'esm',
    banner: { js: banner('createDuckDBEngine: DuckDB-WASM in a Host page, for the frames of embedDashboard; it loads DuckDB-WASM from jsDelivr') },
  });
  // The tabs of the outputs: loaded by bi-components.js when a page declares two outputs or more
  await build({
    ...common,
    entryPoints: ['src/bi-components-outputs.js'],
    outfile: path.join(outdir, LIBRARIES.outputs.file),
    format: 'iife',
    banner: { js: banner('the tabs of the outputs of a page: email, Teams, Slack, Google Chat, Excel, PNG; loaded by bi-components.js') },
  });
  const duckdbEngine = path.join(outdir, 'bi-components-duckdb.js');
  writeFileSync(duckdbEngine, leaveImportsToTheBrowser(readFileSync(duckdbEngine, 'utf8')));
  // For models and tools: the tags and attributes as data, and as a short text for a system prompt.
  // (.txt, not .md: the site publishes dist/, and mkdocs would take a Markdown file for one of its pages)
  // (components: what the outputs do with each component, for the Python package: src/outputs/kinds.js)
  writeFileSync(path.join(outdir, 'bi-components.manifest.json'), `${JSON.stringify({ name: 'bi-components', version, ...MANIFEST, components: componentsData() }, null, 2)}\n`);
  writeFileSync(path.join(outdir, 'components-reference.txt'), componentsReference(MANIFEST, { version }));
  // The attributes of the tags for the types of the React and Vue wrappers (packages/), kept in the repository
  writeFileSync(path.join(ROOT, 'packages', 'attributes.d.ts'), wrapperTypes(MANIFEST));
  // The A2UI catalog without a dictionary: in the package (bi-components/a2ui/catalog.json), and published
  // at its catalogId (https://unytics.io/bi-components/dist/bi-components.catalog.json)
  const catalog = `${JSON.stringify(a2uiCatalog(), null, 2)}\n`;
  writeFileSync(path.join(ROOT, 'packages', 'a2ui', 'bi-components.catalog.json'), catalog);
  writeFileSync(path.join(outdir, 'bi-components.catalog.json'), catalog);
  // The Markdoc tags as JSON (bi-components/markdoc/schema.json), for tools that read a schema without running
  // JavaScript: an editor, a language server, another language
  const markdoc = `${JSON.stringify(markdocSchema(), null, 2)}\n`;
  writeFileSync(path.join(ROOT, 'packages', 'markdoc', 'bi-components.markdoc.json'), markdoc);
  writeFileSync(path.join(outdir, 'bi-components.markdoc.json'), markdoc);
  await writeLibraries(outdir);
  // The layout of a dashboard page (src/layout.css): linked by a page of your own, given to every frame by embedDashboard
  copyFileSync(path.join(ROOT, 'src', 'layout.css'), path.join(outdir, 'layout.css'));
  // The look of a conversation with a model and of the chat kit (src/chat.css), also under its former name
  copyFileSync(path.join(ROOT, 'src', 'chat.css'), path.join(outdir, 'chat.css'));
  copyFileSync(path.join(ROOT, 'src', 'chat.css'), path.join(outdir, 'conversation.css'));
  // The font of a page of its own (src/page_style.js): Inter, latin, every weight, with its license (SIL OFL)
  const inter = path.dirname(require.resolve('@fontsource-variable/inter/package.json'));
  copyFileSync(path.join(inter, 'files', 'inter-latin-wght-normal.woff2'), path.join(outdir, 'inter.woff2'));
  copyFileSync(path.join(inter, 'LICENSE'), path.join(outdir, 'inter-LICENSE.txt'));
  return outdir;
}

// ---------------------------------------------------------------------------
// The weight of each file, compressed as a server sends it (gzip). scripts/sizes.json records it; the build fails
// when bi-components.js grows by more than 5%, and the weights are published in docs/reference/install.md.
// ---------------------------------------------------------------------------

export const SIZES_FILE = path.join(ROOT, 'scripts', 'sizes.json');
export const WATCHED = 'bi-components.js';
export const TOLERANCE = 0.05;
const MEASURED = ['bi-components.js', ...Object.values(LIBRARIES).map((library) => library.file), 'bi-components-host.js', 'bi-components-duckdb.js', 'bi-components-chat.js', 'layout.css', 'chat.css'];

export function measure(outdir) {
  return Object.fromEntries(MEASURED.map((name) => {
    const bytes = readFileSync(path.join(outdir, name));
    return [name, { bytes: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length }];
  }));
}

// null when the size is within the tolerance, else the message of the failure
export function sizeProblem(sizes, recorded, { watched = WATCHED, tolerance = TOLERANCE } = {}) {
  const before = recorded?.[watched]?.gzip;
  const now = sizes[watched]?.gzip;
  if (!before || !now || now <= before * (1 + tolerance)) {
    return null;
  }
  const kb = (value) => `${(value / 1000).toFixed(1)} kB`;
  return `${watched} weighs ${kb(now)} compressed, ${((now / before - 1) * 100).toFixed(1)}% more than the ${kb(before)} recorded in scripts/sizes.json (at most ${tolerance * 100}%). `
    + 'If the growth is wanted, record it on purpose: npm run build -- --sizes, and commit scripts/sizes.json.';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outdir = await buildAll();
  const sizes = measure(outdir);
  for (const [name, { bytes, gzip }] of Object.entries(sizes)) {
    console.log(`${path.relative(ROOT, outdir)}/${name}: ${(bytes / 1000).toFixed(1)} kB, ${(gzip / 1000).toFixed(1)} kB compressed`);
  }
  console.log('Also built bi-components.manifest.json, components-reference.txt, bi-components.catalog.json (A2UI), bi-components.markdoc.json (Markdoc) and packages/attributes.d.ts');
  if (process.argv.includes('--sizes')) {
    writeFileSync(SIZES_FILE, `${JSON.stringify(sizes, null, 2)}\n`);
    console.log(`Recorded in ${path.relative(ROOT, SIZES_FILE)}`);
  }
  else {
    const problem = sizeProblem(sizes, JSON.parse(readFileSync(SIZES_FILE, 'utf8')));
    if (problem) {
      console.error(problem);
      process.exit(1);
    }
  }
}
