// Builds the apps of the examples for the documentation site and the browser tests: the React, Vue and SvelteKit apps
// with Vite, two of each (docs/examples/react-static, docs/examples/react-sandbox...), and the Docusaurus site
// (docs/examples/docusaurus) with Docusaurus. Each app has its own package.json: it is what a reader copies. Their
// builds (docs/examples/<app>/dist) are not committed.
//
// Each framework has two sources, one way of showing a dashboard each: static (the components in the app) and sandbox
// (a dashboard someone else wrote, in a sandboxed frame). The site runs one of them (APPS in versioned_library.py:
// react-sandbox, vue-static, svelte-static), at /examples/<app>/ (on_post_build in mkdocs_hooks.py, then
// versioned_library.py points it at the library of the site); the browser tests build and open both.
//
//   npm run build && npm run build:apps
//   npm run build:apps -- react-sandbox vue-static        some of them only
//   npm run build:apps -- react vue svelte                both sources of these frameworks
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
export const APPS = ['react-static', 'react-sandbox', 'vue-static', 'vue-sandbox', 'svelte-static', 'svelte-sandbox', 'docusaurus'];
const WITHOUT_LOCK_FILE = ['docusaurus'];

// The address of an app on the site: /bi-components/examples/svelte-static for https://unytics.io/bi-components/
// (site_url of mkdocs.yml), and the tests serve the other apps the same way. The React and Vue builds use relative
// addresses and need none; SvelteKit needs it (paths.base): its router reads the address of each page, and the pages
// it prerenders name their files from there.
function basePath(app) {
  const siteUrl = readFileSync(path.join(ROOT, 'mkdocs.yml'), 'utf8').match(/^site_url:\s*['"]?([^'"\s]+)/m)[1];
  return `${new URL(siteUrl).pathname.replace(/\/$/, '')}/examples/${app}`;
}

// The apps named: an app, or a framework for both of its sources (`react`: react-static and react-sandbox)
export function appsNamed(names) {
  return [...new Set(names.flatMap((name) => (APPS.includes(name) ? [name] : APPS.filter((app) => app.startsWith(`${name}-`)))))];
}

export function buildApps(names = APPS) {
  if (!existsSync(path.join(ROOT, 'dist/bi-components.js'))) {
    throw new Error('dist/ is missing: run `npm run build` first');
  }
  const apps = appsNamed(names);
  const unknown = names.filter((name) => !appsNamed([name]).length);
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
  const apps = appsNamed(process.argv.length > 2 ? process.argv.slice(2) : APPS);
  buildApps(apps);
  console.log(`Built ${apps.map((app) => `docs/examples/${app}/dist/`).join(', ')}`);
}
