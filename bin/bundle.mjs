// bi-components bundle <entry.js> -o <folder>/bi-components-<name>.js: a page bundle of your own, the core of the
// library with the components the entry imports (docs/reference/bundle.md):
//
//   import 'bi-components/core';                     // define, the dashboard, the filters, the connectors: no component
//   import 'bi-components/tags/bar-chart';           // one per component of the library (src/components/<tag>/)
//   import './acme-store-map.js';                     // components of your own: import { define } from 'bi-components/core'
//
// It writes, in the folder of the bundle:
// - the bundle, one classic script, without the texts of the declarations (bin/strip_texts.mjs), as dist/bi-components.js;
// - its manifest, <name>.manifest.json: what `bi-components manifest` writes (contract, library_version, tags and
//   components of your own) and `builtins`, the components of the library it holds. The validator (--bundle), the
//   reference of a model, the outputs and the Python package (components=) read it: a tag of the library outside the
//   bundle is "not available in this bundle";
// - the files it loads from its folder: echarts.js (when a chart is drawn, never otherwise), ssf.js, the tabs of the
//   outputs, layout.css and the font Inter, copied from dist/.
//
// The components of the entry are read in Node too, to write the manifest: the entry is bundled a second time for
// Node, where bi-components/core gives define (the registry of this process) and bi-components/tags/<tag> the
// definition this process registered. A module of components must then not use the page when it is imported (draw in render; import a
// library that needs the page inside it). The tags a component writes (uses of measures-explorer...) must be in
// the bundle: else it fails, with the imports to add.
//
// esbuild and acorn are dependencies of the project that builds the bundle, not of the library: npm install --save-dev esbuild acorn.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripTextsPlugin } from './strip_texts.mjs';
import { componentModules, definitionKeysPlugin } from './define_keys.mjs';
import { BUILTIN_TAGS } from '../src/components/index.js';
import { CONTRACT } from '../src/capabilities.js';
import { definitionOf, definitions } from '../src/registry.js';
import { MANIFEST } from '../src/manifest.js';
import { componentsData } from '../src/outputs/kinds.js';
import { LIBRARIES } from '../src/libraries.js';

export const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(PACKAGE, 'package.json'));
const JSDELIVR = /^https:\/\/cdn\.jsdelivr\.net\/npm\/((?:@[\w.-]+\/)?[\w.-]+)@(\d+\.\d+\.\d+)(\/.*)$/;

export const packageVersion = () => JSON.parse(readFileSync(path.join(PACKAGE, 'package.json'), 'utf8')).version;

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

// ECharts, which src/components/echarts.js imports for the modules used without a build, is not in a bundle: an empty
// module takes its place, and the bundle loads echarts.js from its folder when the first chart renders.
export const ECHARTS_MODULE = 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.esm.min.js';

// The addresses of jsDelivr the modules of src/ import, taken from node_modules (the versions written in the code)
export const librariesPlugin = {
  name: 'libraries-from-node-modules',
  setup(build) {
    build.onResolve({ filter: /^https?:\/\// }, (args) => {
      // DuckDB-WASM stays on jsDelivr: imported when a page reads a file, never in a frame
      if (args.path.includes('/@duckdb/')) {
        return { path: args.path, external: true };
      }
      if (args.path === ECHARTS_MODULE) {
        return { path: args.path, namespace: 'loaded-on-demand' };
      }
      return { path: installed(args.path) };
    });
    // (`init` is what echarts.js looks at: undefined, the library is not here)
    build.onLoad({ filter: /.*/, namespace: 'loaded-on-demand' }, () => ({ contents: 'export const init = undefined;', loader: 'js' }));
  },
};

// An import() of an address known only when the code runs (DuckDB-WASM, from jsDelivr) is for the browser. A bundler
// of an application that bundles the built file (webpack: Docusaurus, Next.js) would otherwise take it for one of
// its own modules, and replace it with one that fails ("Cannot find module"). esbuild drops the comments that tell
// bundlers so when it minifies: they are put back here, in the built file.
const LEAVE_TO_THE_BROWSER = '/* webpackIgnore: true */ /* @vite-ignore */ ';
export function leaveImportsToTheBrowser(code) {
  return code.replace(/\bimport\((?=\s*[A-Za-z_$][\w$]*\s*\))/g, `import(${LEAVE_TO_THE_BROWSER}`);
}

// The options of a page bundle, dist/bi-components.js as a bundle of your own
export const pageOptions = {
  bundle: true, minify: true, target: 'es2020', format: 'iife', legalComments: 'inline', logLevel: 'silent',
  // (the components of the library without outputs.block, which only the outputs run, and without their texts)
  plugins: [librariesPlugin, definitionKeysPlugin('page', { filter: componentModules(PACKAGE), texts: {}, prune: true }), stripTextsPlugin(PACKAGE)],
};

// The files a page bundle loads from its own folder (src/libraries.js, src/page_style.js), copied next to it
export const BESIDE = [...Object.values(LIBRARIES).map((library) => library.file), 'layout.css', 'inter.woff2', 'inter-LICENSE.txt'];

export class BundleError extends Error {}

const fileUrl = (relative) => pathToFileURL(path.join(PACKAGE, relative)).href;
const inside = (file, folder) => !path.relative(folder, file).startsWith('..') && !path.isAbsolute(path.relative(folder, file));

// The specifiers of the library in an entry: bi-components/core and bi-components/tags/<tag>
function librarySpecifier(specifier) {
  if (specifier === 'bi-components/core') {
    return { core: true };
  }
  const tag = specifier.match(/^bi-components\/tags\/(.+)$/)?.[1];
  if (tag !== undefined) {
    if (!BUILTIN_TAGS.includes(tag)) {
      return { error: `bi-components/tags/${tag}: <${tag}> is not a component of the library. They are: ${BUILTIN_TAGS.join(', ')}.` };
    }
    return { tag };
  }
  // The name of the entries in an earlier draft (bi-components/components/<tag>)
  const before = specifier.match(/^bi-components\/components\/(.+)$/)?.[1];
  if (before !== undefined) {
    return { error: `${specifier}: a component of the library is imported as bi-components/tags/<tag>: import 'bi-components/tags/${before}';` };
  }
  if (specifier === 'bi-components/components' || specifier === 'bi-components') {
    return { error: `${specifier} is ${specifier === 'bi-components' ? 'the Host' : 'every component (dist/bi-components.js)'}: a bundle imports bi-components/core, then bi-components/tags/<tag> for each component it holds.` };
  }
  return null;
}

// In the page: the modules of this package
const pagePlugin = {
  name: 'bi-components-page',
  setup(build) {
    build.onResolve({ filter: /^bi-components(\/.*)?$/ }, (args) => {
      const found = librarySpecifier(args.path);
      if (!found) {
        return undefined;
      }
      if (found.error) {
        return { errors: [{ text: found.error }] };
      }
      return { path: path.join(PACKAGE, 'src', found.core ? 'core.js' : `components/${found.tag}/index.js`) };
    });
  },
};

// In Node, to read the definitions: bi-components/core gives define of the registry of this process, a component of
// the library its module (registered already by this process: src/components/index.js), and window.BIComponentsReady runs at once. The modules of src/ stay those this process
// loaded (external, by their file address), so that what the entry defines is in its registry.
const NODE = 'bi-components-node';
function nodePlugin(entry) {
  return {
    name: NODE,
    setup(build) {
      build.onResolve({ filter: /^bic:entry$/ }, () => ({ path: 'entry', namespace: NODE }));
      build.onResolve({ filter: /^bic:setup$/ }, () => ({ path: 'setup', namespace: NODE }));
      build.onResolve({ filter: /^https?:\/\// }, (args) => ({ path: args.path, external: true }));
      // The modules of this process, by their file address
      build.onResolve({ filter: /^file:\/\// }, (args) => ({ path: args.path, external: true }));
      build.onResolve({ filter: /^bi-components(\/.*)?$/ }, (args) => {
        const found = librarySpecifier(args.path);
        if (!found) {
          return undefined;
        }
        if (found.error) {
          return { errors: [{ text: found.error }] };
        }
        return { path: found.core ? 'core' : `tag:${found.tag}`, namespace: NODE };
      });
      // A module of this package imported by its path: the one this process loaded
      build.onResolve({ filter: /^\.{0,2}\// }, (args) => {
        if (args.namespace === NODE || !args.resolveDir) {
          return undefined;
        }
        const absolute = path.resolve(args.resolveDir, args.path);
        if (inside(absolute, path.join(PACKAGE, 'src'))) {
          return { path: pathToFileURL(absolute.endsWith('.js') ? absolute : `${absolute}.js`).href, external: true };
        }
        return undefined;
      });
      build.onLoad({ filter: /.*/, namespace: NODE }, (args) => {
        const registry = JSON.stringify(fileUrl('src/registry.js'));
        if (args.path === 'entry') {
          return { contents: `import 'bic:setup';\nimport ${JSON.stringify(entry)};\n`, loader: 'js', resolveDir: path.dirname(entry) };
        }
        if (args.path === 'setup') {
          return {
            contents: [
              `import { define } from ${registry};`,
              'const api = { define };',
              'const window = globalThis.window ??= {};',
              'const waiting = Array.isArray(window.BIComponentsReady) ? window.BIComponentsReady : [];',
              'window.BIComponents = api;',
              'window.BIComponentsReady = { push: (...callbacks) => callbacks.forEach((callback) => callback(api)) };',
              'waiting.forEach((callback) => callback(api));',
            ].join('\n'),
            loader: 'js',
          };
        }
        if (args.path === 'core') {
          return { contents: `export { define } from ${registry};\n`, loader: 'js' };
        }
        const tag = args.path.slice('tag:'.length);
        return {
          contents: `import ${JSON.stringify(fileUrl(`src/components/${tag}/index.js`))};\n`,
          loader: 'js',
        };
      });
    },
  };
}

async function loadEsbuild() {
  for (const from of [PACKAGE, process.cwd()]) {
    try {
      return await import(pathToFileURL(createRequire(path.join(from, 'package.json')).resolve('esbuild')).href);
    }
    catch {
      // the next place
    }
  }
  throw new BundleError('bi-components bundle builds with esbuild, a dependency of your project: npm install --save-dev esbuild acorn');
}

// The messages of a failed build of esbuild, one line each
const buildMessages = (error) => (error.errors?.length
  ? error.errors.map((one) => `${one.location ? `${one.location.file}:${one.location.line}: ` : ''}${one.text}`).join('\n')
  : error.message);

// The definitions the entry adds, read in Node: those of the library it imports (by their declaration) and its own
async function readDefinitions(esbuild, entry) {
  const before = new Set(definitions().filter((definition) => !definition.builtin).map((definition) => definition.tag));
  const file = path.join(os.tmpdir(), `bi-components-bundle-${process.pid}-${Date.now()}.mjs`);
  let created = false;
  try {
    await esbuild.build({
      entryPoints: ['bic:entry'], bundle: true, platform: 'node', format: 'esm', outfile: file, logLevel: 'silent',
      loader: { '.css': 'empty', '.svg': 'empty', '.png': 'empty', '.woff2': 'empty' }, plugins: [nodePlugin(entry)],
    });
    created = globalThis.window === undefined;
    await import(pathToFileURL(file).href);
  }
  catch (error) {
    if (error.errors) {
      throw new BundleError(buildMessages(error));
    }
    throw new BundleError(`${entry}: reading its components in Node failed: ${error.message}. A module of components must not use the page when it is imported: draw in render (or mount), and import a library that needs the page inside it (await import(...)).`);
  }
  finally {
    rmSync(file, { force: true });
    if (created) {
      delete globalThis.window;
    }
  }
  return definitions().filter((definition) => !definition.builtin && !before.has(definition.tag));
}

// The tags a component writes (uses) that the bundle lacks: the lines of the message
function missingRequired(definitionsOfBundle, available) {
  const lines = [];
  for (const definition of definitionsOfBundle) {
    const missing = (definition.uses || []).filter((tag) => !available.has(tag));
    if (missing.length) {
      const imports = missing.map((tag) => (BUILTIN_TAGS.includes(tag) ? `import 'bi-components/tags/${tag}';` : `the module that defines <${tag}>`));
      lines.push(`<${definition.tag}> draws with ${missing.map((tag) => `<${tag}>`).join(', ')}, not in the bundle: add ${imports.join(' ')}`);
    }
  }
  return lines;
}

// Builds the bundle of `entry` into `outfile`, its manifest and the files beside it -> { file, manifestFile, manifest }
export async function buildBundle({ entry, outfile, esbuild = null }) {
  const name = path.basename(outfile);
  if (!/^bi-components(?:-[\w.-]+)?\.js$/.test(name)) {
    throw new BundleError(`-o ${outfile}: name it bi-components-<name>.js (bi-components-acme.js): a bundle finds the files beside it (echarts.js, layout.css) by that name, as dist/bi-components.js does`);
  }
  // The other files of the library: the validator and embedDashboard know a bundle by its name (src/page_tags.js)
  if (/^bi-components-(?:host|chat|outputs|duckdb)(?:\.min)?\.js$/.test(name)) {
    throw new BundleError(`-o ${outfile}: ${name} is a file of the library, not a page bundle: name it bi-components-<name>.js (bi-components-acme.js)`);
  }
  if (!existsSync(entry)) {
    throw new BundleError(`${entry}: no such file`);
  }
  const dist = path.join(PACKAGE, 'dist');
  const missingFiles = BESIDE.filter((file) => !existsSync(path.join(dist, file)));
  if (missingFiles.length) {
    throw new BundleError(`${dist} has no ${missingFiles.join(', ')}: build the library first (npm run build)`);
  }
  esbuild ??= await loadEsbuild();
  const absoluteEntry = path.resolve(entry);
  let built;
  try {
    built = await esbuild.build({
      ...pageOptions,
      plugins: [pagePlugin, ...pageOptions.plugins],
      entryPoints: [absoluteEntry],
      outfile: path.resolve(outfile),
      write: false,
      metafile: true,
      banner: { js: `/*! A bundle of BI Components ${packageVersion()} (MIT, https://github.com/unytics/bi-components): the core and the components of ${path.basename(entry)}; it loads echarts.js (Apache ECharts, Apache-2.0) and ssf.js (SSF, Apache-2.0) from the same folder */` },
    });
  }
  catch (error) {
    throw new BundleError(buildMessages(error));
  }
  // The components of the library in the bundle: the modules of their drawing it holds
  const inputs = new Set(Object.keys(built.metafile.inputs).map((input) => path.resolve(input)));
  if (!inputs.has(path.join(PACKAGE, 'src', 'core.js'))) {
    throw new BundleError(`${entry} does not import bi-components/core: a bundle starts with import 'bi-components/core';`);
  }
  const builtins = BUILTIN_TAGS.filter((tag) => inputs.has(path.join(PACKAGE, 'src', 'components', tag, 'index.js')));
  const own = await readDefinitions(esbuild, absoluteEntry);
  // Every tag that is not a data component of the library or of the bundle is in the core: filters, layout, outputs
  const core = Object.keys(MANIFEST.tags).filter((tag) => !BUILTIN_TAGS.includes(tag) && !definitionOf(tag));
  const available = new Set([...core, ...builtins, ...own.map((definition) => definition.tag)]);
  const problems = missingRequired([...builtins.map(definitionOf), ...own], available);
  if (problems.length) {
    throw new BundleError(problems.join('\n'));
  }
  const manifest = {
    contract: CONTRACT,
    library_version: packageVersion(),
    builtins,
    tags: Object.fromEntries(own.map((definition) => [definition.tag, definition.manifest])),
    components: componentsData(own, { layout: false }),
  };
  const folder = path.dirname(path.resolve(outfile));
  mkdirSync(folder, { recursive: true });
  for (const output of built.outputFiles) {
    writeFileSync(output.path, output.path.endsWith('.js') ? leaveImportsToTheBrowser(output.text) : output.contents);
  }
  for (const file of BESIDE) {
    copyFileSync(path.join(dist, file), path.join(folder, file));
  }
  const manifestFile = path.join(folder, name.replace(/\.js$/, '.manifest.json'));
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  return { file: path.resolve(outfile), manifestFile, manifest };
}

export const USAGE = `Usage: bi-components bundle <entry.js> -o <folder>/bi-components-<name>.js

Builds a page bundle of your own: the core of the library and the components the entry imports, one classic script.

  // entry.js
  import 'bi-components/core';
  import 'bi-components/tags/bar-chart';
  import 'bi-components/tags/score-card';
  import './acme-store-map.js';      // components of your own: import { define } from 'bi-components/core'

Writes, in the folder of the bundle: the bundle; its manifest, bi-components-<name>.manifest.json, for the validator
(--bundle), the reference of a model, the outputs and the Python package (components=); and the files it loads from
its folder (echarts.js, ssf.js, bi-components-outputs.js, layout.css, inter.woff2). Needs esbuild and acorn in your project:
npm install --save-dev esbuild acorn.

Options:
  -o, --out file.js              The bundle to write, named bi-components-<name>.js
`;

export async function bundleCommand(args, UsageError) {
  let entry = null;
  let out = null;
  for (let index = 0; index < args.length; index += 1) {
    const [name, inline] = args[index].startsWith('--') ? args[index].split(/=(.*)/s) : [args[index]];
    if (name === '-o' || name === '--out') {
      out = inline ?? args[index += 1];
      if (!out) {
        throw new UsageError(`${name} needs a value`);
      }
    }
    else if (name.startsWith('-')) {
      throw new UsageError(`Unknown option: ${name}`);
    }
    else if (entry) {
      throw new UsageError('One entry at a time');
    }
    else {
      entry = name;
    }
  }
  if (!entry || !out) {
    throw new UsageError(!entry ? 'Which entry? bi-components bundle entry.js -o dist/bi-components-acme.js' : '-o: the bundle to write, bi-components-<name>.js');
  }
  try {
    const { file, manifestFile, manifest } = await buildBundle({ entry, outfile: out });
    const own = Object.keys(manifest.tags);
    console.log(`${path.relative(process.cwd(), file)}: ${manifest.builtins.length} components of the library (${manifest.builtins.join(', ') || 'none'})${own.length ? `, ${own.length} of your own (${own.join(', ')})` : ''}`);
    console.log(`${path.relative(process.cwd(), manifestFile)}: its manifest, for bi-components validate --bundle, the reference and the outputs`);
    return 0;
  }
  catch (error) {
    if (error instanceof BundleError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
}
