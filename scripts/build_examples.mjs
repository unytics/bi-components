// Bundles the examples that import npm packages (A2UI, Lit, json-render, React, Markdoc), for the documentation site and
// to run them locally. The bundles are not committed (.gitignore): the docs jobs run this after `npm run build`.
//
// - docs/examples/generative-ui/build/: the three conversation pages of the site (a2ui.html, json-render.html, markdoc.html).
//   Code splitting: the components of BI Components (dist/bi-components.js) are a chunk of their own, loaded
//   when the first surface is drawn, and only these pages load the renderers.
// - docs/examples/{a2ui,json-render,markdoc}/app.bundle.js: the examples of the repository,
//   which the site does not publish (see exclude_docs in mkdocs.yml).
//
//   npm run build && npm run build:examples
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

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
  for (const name of ['a2ui', 'json-render', 'markdoc']) {
    await build({ ...common, entryPoints: [`docs/examples/${name}/app.js`], outfile: path.join(ROOT, `docs/examples/${name}/app.bundle.js`) });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildExamples();
  console.log('Built docs/examples/generative-ui/build/ and the app.bundle.js of docs/examples/a2ui, docs/examples/json-render and docs/examples/markdoc');
}
