// Bundles components/frame.js as one classic script, build/frame-components.js, for the sandboxed frame of
// embed.html: a frame loads classic scripts only, each named by its policy. Not committed (.gitignore); run by
// `npm run build:examples`, or alone:
//
//   node docs/examples/custom-components/build.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export async function buildCustomComponents() {
  await build({
    entryPoints: [path.join(HERE, 'components/frame.js')],
    outfile: path.join(HERE, 'build/frame-components.js'),
    bundle: true, format: 'iife', platform: 'browser', target: 'es2020', minify: true, legalComments: 'none', logLevel: 'warning',
    banner: { js: '/* Components of docs/examples/custom-components, with d3-geo (ISC), Leaflet (BSD-2-Clause) and Natural Earth shapes (public domain): vendor/LICENSES.txt */' },
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildCustomComponents();
  console.log('Built docs/examples/custom-components/build/frame-components.js');
}
