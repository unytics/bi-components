// Browser test harness: serves the repository over HTTP and opens pages in headless Chromium.
//
// The components import ECharts / DuckDB-WASM from the jsDelivr CDN. When the dev dependencies are
// installed (`npm install`), CDN requests are answered from node_modules, so the tests also run offline.

import http from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, copyFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MODULES = path.join(ROOT, 'node_modules');
const VENDOR = path.join(ROOT, 'tests/e2e/.vendor');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.csv': 'text/csv', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.parquet': 'application/octet-stream',
};

export async function loadPlaywright() {
  for (const from of [import.meta.url, 'file:///opt/node-tools/']) {
    try {
      return createRequire(from)('playwright');
    }
    catch {
      // try the next location
    }
  }
  return null;
}

// Plain static file server (no CORS header, like `python3 -m http.server`).
export function startServer() {
  const server = http.createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = path.join(ROOT, pathname.endsWith('/') ? pathname + 'index.html' : pathname);
    try {
      if (!file.startsWith(ROOT)) {
        throw new Error('outside root');
      }
      const body = await readFile(file);
      // CORS: a sandboxed frame (opaque origin) may be given modules to load from here
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'access-control-allow-origin': '*' });
      response.end(body);
    }
    catch {
      response.writeHead(404).end('Not found');
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

// jsDelivr path -> local file
async function vendorFiles() {
  if (!existsSync(path.join(MODULES, 'echarts')) || !existsSync(path.join(MODULES, 'esbuild'))) {
    return null;
  }
  mkdirSync(VENDOR, { recursive: true });
  const duckdb = path.join(VENDOR, 'duckdb.mjs');
  if (!existsSync(duckdb)) {
    const esbuild = createRequire(import.meta.url)('esbuild');
    const bundle = (entry, outfile) => esbuild.build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'browser', logLevel: 'error' });
    await bundle(path.join(MODULES, '@duckdb/duckdb-wasm/dist/duckdb-browser.mjs'), duckdb);
  }
  // Any other file of a package (echarts/dist/echarts.min.js, ssf/ssf.js...): the one of node_modules
  return (pathname) => {
    if (/^\/npm\/@duckdb\/duckdb-wasm@[^/]+\/\+esm$/.test(pathname)) return duckdb;
    const match = pathname.match(/^\/npm\/((?:@[^/]+\/)?[^/@]+)@[^/]+\/(.+)$/);
    return match ? path.join(MODULES, match[1], match[2]) : null;
  };
}

export async function launch() {
  const playwright = await loadPlaywright();
  if (!playwright) {
    return null;
  }
  // BROWSER=chromium (default) | firefox | webkit
  const browser = await playwright[process.env.BROWSER || 'chromium'].launch();
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  await context.addInitScript(COUNT_RENDERS);
  const resolveVendor = await vendorFiles();
  if (resolveVendor) {
    await context.route('https://cdn.jsdelivr.net/**', (route) => {
      const file = resolveVendor(new URL(route.request().url()).pathname);
      if (!file || !existsSync(file)) {
        return route.fulfill({ status: 404, body: 'not vendored' });
      }
      return route.fulfill({
        status: 200,
        body: readFileSync(file),
        headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'access-control-allow-origin': '*' },
      });
    });
  }
  return { browser, context, offline: Boolean(resolveVendor) };
}

// The third parties a page of the built site loads (docs/site_theme_overrides/main.html, the theme): the audience
// measurement (Plausible), the fonts (Google Fonts) and the API of GitHub: the facts of the repository in the header
// (its stars, its latest release) and the example of the stars of a repository (conference-proposals), which the API
// refuses the runners of CI once their quota is spent. Out of the test: answered here, empty, so that the answer of a
// host outside (a 403 from a runner it refuses) is never a console error of the page.
export const SITE_THIRD_PARTIES = /^https:\/\/(plausible\.io|fonts\.googleapis\.com|fonts\.gstatic\.com|api\.github\.com)\//;

export async function stubSiteThirdParties(context) {
  await context.route(SITE_THIRD_PARTIES, (route) => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname === 'fonts.googleapis.com') {
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    }
    if (hostname === 'api.github.com') {
      // A repository, its latest release, its stars by week; anything else an empty object, said in the log
      const answer = /^\/repos\/[^/]+\/[^/]+$/.test(pathname) ? { stargazers_count: 0, forks_count: 0 }
        : /^\/repos\/[^/]+\/[^/]+\/releases\/latest$/.test(pathname) ? { tag_name: 'v0.0.0', name: 'v0.0.0' }
        : /^\/repos\/[^/]+\/[^/]+\/stargazers(\/history)?$/.test(pathname) ? []
        : null;
      if (answer === null) {
        console.log(`  api.github.com stubbed with {}: ${pathname}`);
      }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer ?? {}) });
    }
    if (hostname === 'plausible.io' && pathname.endsWith('.js')) {
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    }
    return route.fulfill({ status: 204, body: '' });
  });
}

// Logs each answer with an HTTP error, with its address: the console error a page shows for it ("Failed to load
// resource: the server responded with a status of 403") does not name it
export function logFailedResponses(context) {
  context.on('response', (response) => {
    if (response.status() >= 400) {
      console.log(`  HTTP ${response.status()}: ${response.url().slice(0, 200)}`);
    }
  });
}

// In every page and frame, before its scripts: the renders of the components still running (window.bicRendering),
// for `settle`. A component is any custom element with a `render` method; its render may be async (a query, the
// drawing of a chart, a library loaded on demand).
const COUNT_RENDERS = () => {
  if (!window.customElements || window.bicRendering !== undefined) {
    return;
  }
  window.bicRendering = 0;
  const define = customElements.define.bind(customElements);
  const wrapped = new WeakSet();
  customElements.define = (name, element, options) => {
    for (let proto = element?.prototype; proto && proto !== HTMLElement.prototype; proto = Object.getPrototypeOf(proto)) {
      const own = Object.getOwnPropertyDescriptor(proto, 'render');
      if (own && typeof own.value === 'function' && !wrapped.has(own.value)) {
        const render = own.value;
        const counted = function (...args) {
          window.bicRendering += 1;
          let result;
          try {
            result = render.apply(this, args);
          }
          catch (error) {
            window.bicRendering -= 1;
            throw error;
          }
          const over = () => { window.bicRendering -= 1; };
          Promise.resolve(result).then(over, over);
          return result;
        };
        wrapped.add(counted);
        Object.defineProperty(proto, 'render', { ...own, value: counted });
      }
    }
    return define(name, element, options);
  };
};

// Opens a page and records everything that goes wrong in it (console errors, exceptions, failed requests).
export async function open(context, url) {
  const page = await context.newPage();
  page.problems = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      page.problems.push(`console.error: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  page.on('requestfailed', (request) => page.problems.push(`request failed: ${request.url().slice(0, 120)} (${request.failure()?.errorText})`));
  await page.goto(url);
  return page;
}

// In-page helpers, available as `window.bic` in the page and in every frame.
export const HELPERS = () => {
  const all = (root = document, found = []) => {
    for (const element of root.querySelectorAll('*')) {
      found.push(element);
      if (element.shadowRoot) {
        all(element.shadowRoot, found);
      }
    }
    return found;
  };
  const components = () => all().filter((element) => element.localName.includes('-') && typeof element.render === 'function');
  window.bic = {
    components,
    states: () => components().map((element) => `${element.localName}:${element.dataset.state}`),
    settled: () => components().length > 0 && components().every((element) => ['ready', 'empty', 'error', 'waiting'].includes(element.dataset.state)),
    // No render running (when the page counts them: COUNT_RENDERS), and no chart animating
    drawn: () => (window.bicRendering ?? 0) === 0 && components().every((element) => !element.chart?.getZr?.()?.animation || element.chart.getZr().animation.isFinished()),
    find: (selector, index = 0) => all().filter((element) => element.matches(selector))[index],
    // Pixel position (in the viewport) of a category of a chart
    point(selector, label, index = 0) {
      const element = window.bic.find(selector, index);
      const option = element.chart.getOption();
      const horizontal = option.yAxis[0].type === 'category';
      const labels = (horizontal ? option.yAxis : option.xAxis)[0].data;
      const position = labels.indexOf(label);
      const value = option.series[0].data[position];
      const [x, y] = element.chart.convertToPixel({ seriesIndex: 0 }, horizontal ? [value / 2, position] : [position, value / 2]);
      const box = element.contentElement.getBoundingClientRect();
      return { x: box.x + x, y: box.y + y };
    },
    text: (selector, index = 0) => { const root = window.bic.find(selector, index).shadowRoot; return (root.querySelector('.bic-body') || root.querySelector('.bic-content')).textContent.replace(/\s+/g, ' ').trim(); },
  };
};

// Every component is in a final state, its render over and its chart drawn, and still so 150 ms later: a change
// may reach the frame a moment after the action that made it (a message of the Host). In a frame the init script of
// the context did not reach (window.bicRendering undefined), a fixed wait for the animations of the charts instead.
export async function settle(frame, timeout = 60000) {
  await frame.evaluate(HELPERS);
  await frame.waitForFunction(() => window.bic.settled(), null, { timeout });
  if (await frame.evaluate(() => window.bicRendering === undefined)) {
    await frame.waitForTimeout(350);  // chart animations
    return;
  }
  await frame.evaluate(() => { window.bicSettle = { since: null, rendered: null }; });
  await frame.waitForFunction(() => {
    const now = performance.now();
    const quiet = window.bicSettle;
    if (!window.bic.settled() || window.bicRendering !== 0) {
      quiet.since = null;
      quiet.rendered = null;
      return false;
    }
    quiet.rendered ??= now;
    // A chart out of sight may animate slowly (no frame painted): 3 s at most for the animations
    if (!window.bic.drawn() && now - quiet.rendered < 3000) {
      quiet.since = null;
      return false;
    }
    quiet.since ??= now;
    return now - quiet.since >= 150;
  }, null, { timeout, polling: 20 });
}

// The frame holding the dashboard: it is nested in the frame given by the Host (see embedDashboard).
// Each look is bounded: a frame can go away while it is asked (the hostile preset adds a nested frame that
// the frame's lockdown removes at once), and Firefox may then never answer, where Chromium throws.
export async function dashboardFrame(page, timeout = 30000) {
  const started = Date.now();
  const unanswered = (ms) => new Promise((resolve) => setTimeout(() => resolve(false), ms));
  for (;;) {
    for (const frame of page.frames().slice(1)) {
      if (frame.isDetached()) {
        continue;
      }
      const found = await Promise.race([
        frame.evaluate(() => typeof window.dashboard?.query === 'function').catch(() => false),
        unanswered(2000),
      ]);
      if (found) {
        return frame;
      }
    }
    if (Date.now() - started > timeout) {
      throw new Error('No dashboard frame found');
    }
    await page.waitForTimeout(100);
  }
}
