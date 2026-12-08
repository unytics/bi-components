// Builds the apps of the examples for the documentation site and the browser tests: the React and Vue apps
// (docs/examples/react, docs/examples/vue) with Vite, the Docusaurus site (docs/examples/docusaurus) with Docusaurus. Each app has its own package.json and lock file: it is what a reader
// copies. Their builds (docs/examples/<app>/dist) are not committed; the site publishes them at /examples/<app>/
// (on_post_build in mkdocs_hooks.py, then versioned_library.py points them at the library of the site).
//
//   npm run build && npm run build:apps
//
// The apps take the library from this repository: `bi-components: file:../../..`, installed as a copy (install-links in
// their .npmrc), not a link, which would make the repository a folder of itself for mkdocs. So dist/ is built first,
// and `npm ci` runs each time, to copy the dist/ of this build.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const APPS = ['react', 'vue', 'docusaurus'];

export function buildApps() {
  if (!existsSync(path.join(ROOT, 'dist/bi-components.js'))) {
    throw new Error('dist/ is missing: run `npm run build` first');
  }
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  for (const app of APPS) {
    const cwd = path.join(ROOT, 'docs/examples', app);
    execFileSync(npm, ['ci', '--no-audit', '--no-fund'], { cwd, stdio: 'inherit' });
    execFileSync(npm, ['run', 'build'], { cwd, stdio: 'inherit' });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildApps();
  console.log(`Built ${APPS.map((app) => `docs/examples/${app}/dist/`).join(', ')}`);
}
