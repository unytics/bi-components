// Builds the bundle of this example, build/bi-components-custom.js, and its manifest, with what `bi-components bundle`
// runs (bin/bundle.mjs). Not committed (.gitignore); run by `npm run build:examples` after `npm run build`, or alone:
//
//   node docs/examples/custom-bundle/build.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBundle } from '../../../bin/bundle.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export async function buildCustomBundle() {
  return buildBundle({ entry: path.join(HERE, 'entry.js'), outfile: path.join(HERE, 'build/bi-components-custom.js') });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { manifest } = await buildCustomBundle();
  console.log(`Built docs/examples/custom-bundle/build/bi-components-custom.js: ${[...manifest.builtins, ...Object.keys(manifest.tags)].join(', ')}`);
}
