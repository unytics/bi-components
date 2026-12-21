// dist/lib/: the public entries of the package that read the components of the library (package.json "exports"), built
// so that an application that bundles them (webpack, Vite, esbuild...) gets their data and never what draws them.
//
// A component of the library is one object in one file (src/components/<tag>/index.js): its data and what draws it.
// Read from src/, bi-components/manifest would bring the drawing of every component with it; here the modules of the
// components lose the keys the entry does not run (bin/define_keys.mjs), as in dist/bi-components-host.js.
//
// Only what reads the components is built: the modules that import src/components/index.js, directly or not. Every
// other module stays the one of src/ (or packages/), imported by its path from here (../../src/registry.js), so that
// an application that imports bi-components/manifest and bi-components/core shares one registry, one dashboard, one
// set of messages. A component defined in both (src/ next to dist/lib/) is completed in its place (defineBuiltin).
//
//   entries of the Host side (data only): manifest, validate, conversation, dashboard-json, a2ui, a2ui-lit,
//                                          json-render, json-render-react, markdoc
//   entry of the outputs (data and outputs.block): render
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { componentModules, definitionKeysPlugin } from '../bin/define_keys.mjs';

// name in dist/lib/ -> the module of the package it is built from (package.json "exports" points to dist/lib/<name>.js)
export const LIB_ENTRIES = {
  host: {
    manifest: 'src/manifest.js',
    validate: 'src/validate.js',
    conversation: 'src/conversation.js',
    'dashboard-json': 'src/dashboard_json.js',
    a2ui: 'packages/a2ui/index.js',
    'a2ui-lit': 'packages/a2ui/lit.js',
    'json-render': 'packages/json-render/index.js',
    'json-render-react': 'packages/json-render/react.js',
    markdoc: 'packages/markdoc/index.js',
  },
  outputs: {
    render: 'src/outputs/index.js',
  },
};

// The export of package.json of each: bi-components/<export>
export const LIB_EXPORTS = {
  manifest: './manifest', validate: './validate', render: './render', conversation: './conversation', 'dashboard-json': './dashboard-json',
  a2ui: './a2ui', 'a2ui-lit': './a2ui/lit', 'json-render': './json-render', 'json-render-react': './json-render/react', markdoc: './markdoc',
};

// The modules only a page runs: none of them is in what an application bundles of an entry of dist/lib/
export const DRAWING_MODULES = ['base_chart', 'echarts', 'element', 'datatable', 'score_cards', 'series_option', 'libraries', 'panels', 'pivot']
  .map((name) => `src/components/${name}.js`);

const LIST = path.join('src', 'components', 'index.js');
const isRelative = (specifier) => specifier.startsWith('./') || specifier.startsWith('../');
// A package (a peer dependency, a library from jsDelivr), not an entry nor a file: on Windows an absolute path
// (D:\\a\\...) starts with neither . nor /, so the filter alone would take the entries for packages
const isPackage = (args) => args.kind !== 'entry-point' && !path.isAbsolute(args.path);
const packagesOutside = (b) => b.onResolve({ filter: /^[^./]/ }, (args) => (isPackage(args) ? { path: args.path, external: true } : undefined));

// The modules of the package (absolute paths) that import the list of the components, directly or not
async function readersOfTheComponents(root, entries) {
  const result = await build({
    entryPoints: entries.map((entry) => path.join(root, entry)), bundle: true, write: false, metafile: true, format: 'esm',
    outdir: path.join(root, '.lib-graph'), splitting: true, logLevel: 'silent', absWorkingDir: root,
    plugins: [{ name: 'only-the-package', setup: packagesOutside }],
  });
  const imports = new Map(Object.entries(result.metafile.inputs).map(([file, input]) => [path.resolve(root, file), input.imports.filter((one) => !one.external).map((one) => path.resolve(root, one.path))]));
  const list = path.resolve(root, LIST);
  const readers = new Set([list]);
  let more = true;
  while (more) {
    more = false;
    for (const [file, imported] of imports) {
      if (!readers.has(file) && imported.some((one) => readers.has(one))) {
        readers.add(file);
        more = true;
      }
    }
  }
  return readers;
}

export async function buildLib(root, outdir = path.join(root, 'dist', 'lib')) {
  const all = Object.values(LIB_ENTRIES).flatMap((entries) => Object.values(entries));
  const readers = await readersOfTheComponents(root, all);
  const components = componentModules(root);
  for (const [target, entries] of Object.entries(LIB_ENTRIES)) {
    await build({
      entryPoints: Object.fromEntries(Object.entries(entries).map(([name, file]) => [name, path.join(root, file)])),
      outdir,
      bundle: true,
      splitting: true,
      format: 'esm',
      target: 'es2020',
      // Read by the bundler of an application, which minifies: kept readable
      minify: false,
      chunkNames: `${target}-[hash]`,
      legalComments: 'inline',
      logLevel: 'warning',
      absWorkingDir: root,
      plugins: [
        {
          name: 'the-rest-from-src',
          setup(b) {
            // A package (a peer dependency, a library from jsDelivr): as written
            packagesOutside(b);
            // A module of the package that does not read the components: the one of src/ (or packages/), by its path
            b.onResolve({ filter: /^\.\.?\// }, (args) => {
              const file = path.resolve(args.resolveDir, args.path);
              if (readers.has(file) || components.test(file)) {
                return undefined;
              }
              const relative = path.relative(outdir, file).split(path.sep).join('/');
              return { path: isRelative(relative) ? relative : `./${relative}`, external: true };
            });
          },
        },
        definitionKeysPlugin(target, { filter: components, prune: true }),
      ],
    });
  }
  return outdir;
}

// What an application gets of each public entry of dist/lib/: the entry bundled by esbuild as it is, without any
// plugin, the packages it imports left out -> { 'bi-components/manifest': { bytes, gzip, inputs } }
export async function measureEntries(root) {
  const exported = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).exports;
  const sizes = {};
  for (const name of Object.values(LIB_EXPORTS)) {
    const result = await build({
      entryPoints: [path.join(root, exported[name])], bundle: true, minify: true, format: 'esm', platform: 'neutral', write: false, metafile: true,
      logLevel: 'silent', absWorkingDir: root,
      plugins: [{ name: 'packages-outside', setup: packagesOutside }],
    });
    const bytes = result.outputFiles[0].contents;
    sizes[`bi-components/${name.slice(2)}`] = { bytes: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length, inputs: Object.keys(result.metafile.inputs).map((file) => path.relative(root, path.resolve(root, file)).split(path.sep).join('/')) };
  }
  return sizes;
}
