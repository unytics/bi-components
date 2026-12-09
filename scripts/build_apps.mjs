// Builds the apps of the examples for the documentation site and the browser tests: the React, Vue and SvelteKit apps
// (docs/examples/react, docs/examples/vue, docs/examples/svelte) with Vite, the Docusaurus site (docs/examples/docusaurus)
// with Docusaurus. Each app has its own package.json: it is what a reader copies. Their builds
// (docs/examples/<app>/dist) are not committed; the site publishes them at /examples/<app>/
// (on_post_build in mkdocs_hooks.py, then versioned_library.py points them at the library of the site).
//
//   npm run build && npm run build:apps
//   npm run build:apps -- react vue svelte          some of them only
//
// The Vite apps have a lock file: `npm ci`. The Docusaurus site has none (some 18,500 lines to keep up to date):
// `npm install` takes the latest versions its package.json allows, as a new site does, so a breaking release of one
// of its dependencies shows in its tests (tests.yml: when it or the library changes, and every week).
//
// The apps take the library from this repository: `bi-components: file:../../..`, installed as a copy (install-links in
// their .npmrc), not a link, which would make the repository a folder of itself for mkdocs. So dist/ is built first,
// and the copy is made again each time, from the dist/ of this build.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const APPS = ['react', 'vue', 'svelte', 'docusaurus'];
const WITHOUT_LOCK_FILE = ['docusaurus'];

// The address of an app on the site: /bi-components/examples/svelte for https://unytics.io/bi-components/ (site_url of
// mkdocs.yml). The React and Vue builds use relative addresses and need none; SvelteKit needs it (paths.base): its
// router reads the address of each page, and the pages it prerenders name their files from there.
function basePath(app) {
  const siteUrl = readFileSync(path.join(ROOT, 'mkdocs.yml'), 'utf8').match(/^site_url:\s*['"]?([^'"\s]+)/m)[1];
  return `${new URL(siteUrl).pathname.replace(/\/$/, '')}/examples/${app}`;
}

export function buildApps(apps = APPS) {
  if (!existsSync(path.join(ROOT, 'dist/bi-components.js'))) {
    throw new Error('dist/ is missing: run `npm run build` first');
  }
  const unknown = apps.filter((app) => !APPS.includes(app));
  if (unknown.length) {
    throw new Error(`No such app: ${unknown.join(', ')} (the apps: ${APPS.join(', ')})`);
  }
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  for (const app of apps) {
    const cwd = path.join(ROOT, 'docs/examples', app);
    if (WITHOUT_LOCK_FILE.includes(app)) {
      // Neither reads nor writes a lock file (one written by a local `npm install` is ignored by git). The copy of the
      // library goes first: npm install would keep it, as it has the same version
      rmSync(path.join(cwd, 'node_modules/bi-components'), { recursive: true, force: true });
      execFileSync(npm, ['install', '--no-package-lock', '--no-audit', '--no-fund'], { cwd, stdio: 'inherit' });
    } else {
      execFileSync(npm, ['ci', '--no-audit', '--no-fund'], { cwd, stdio: 'inherit' });
    }
    execFileSync(npm, ['run', 'build'], { cwd, stdio: 'inherit', env: { ...process.env, BASE_PATH: basePath(app) } });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const apps = process.argv.length > 2 ? process.argv.slice(2) : APPS;
  buildApps(apps);
  console.log(`Built ${apps.map((app) => `docs/examples/${app}/dist/`).join(', ')}`);
}
