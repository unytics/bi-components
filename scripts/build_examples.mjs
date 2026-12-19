// Bundles the examples that import npm packages (A2UI, Lit, json-render, React, Markdoc), for the documentation site and
// to run them locally. The bundles are not committed (.gitignore): the docs jobs run this after `npm run build`.
//
// docs/examples/custom-components/build/: the components of that example as one classic script, for its sandboxed
// frame (embed.html).
// docs/examples/custom-bundle/build/: a bundle of your own (bi-components bundle), its manifest and the files beside it.
// docs/examples/generative-ui/build/: the three conversation pages of the site (a2ui.html, json-render.html, markdoc.html).
// Code splitting: the components of BI Components (dist/bi-components.js) are a chunk of their own, loaded
// when the first surface is drawn, and only these pages load the renderers.
//
//   npm run build && npm run build:examples
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { buildCustomComponents } from '../docs/examples/custom-components/build.mjs';
import { buildCustomBundle } from '../docs/examples/custom-bundle/build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const common = {
  bundle: true, format: 'esm', platform: 'browser', target: 'es2020', minify: true, legalComments: 'none',
  logLevel: 'warning', absWorkingDir: ROOT, define: { 'process.env.NODE_ENV': '"production"' },
};

export async function buildExamples() {
  const folder = 'docs/examples/generative-ui';
  await build({
    ...common,
    entryPoints: [`${folder}/a2ui.js`, `${folder}/json-render.js`, `${folder}/markdoc.js`],
    outdir: path.join(ROOT, folder, 'build'),
    splitting: true,
    chunkNames: 'chunks/[name]-[hash]',
  });
  await buildCustomComponents();
  await buildCustomBundle();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildExamples();
  console.log('Built docs/examples/generative-ui/build/, docs/examples/custom-components/build/ and docs/examples/custom-bundle/build/');
}
