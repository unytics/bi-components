// Browser test harness: serves the repository over HTTP and opens pages in headless Chromium.
//
// The components import ECharts / DuckDB-WASM from the jsDelivr CDN. When the dev dependencies are
// installed (`npm install`), CDN requests are answered from node_modules, so the tests also run offline.

import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, copyFileSync, createReadStream, mkdtempSync } from 'node:fs';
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
    // The page of the chat kit at each of its addresses, as a server serves it (the checks of its history): /hist/new,
    // /hist/chat/<id>... An address rewritten by the test itself (route.continue({ url })) is a redirect in Firefox
    const file = pathname.startsWith('/hist/') ? path.join(ROOT, 'tests/e2e/pages/chat_history.html')
      : path.join(ROOT, pathname.endsWith('/') ? pathname + 'index.html' : pathname);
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

// cdn.jsdelivr.net, answered by this process from node_modules: a proxy the browser is given, which leads this host to a
// server here and any other to itself. Not a route of Playwright: it sends each file again, encoded, to each page
// (DuckDB-WASM is 34 MB), and turns the cache of the browser off
async function startCdn(resolveVendor) {
  const folder = mkdtempSync(path.join(tmpdir(), 'bic-cdn-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=cdn.jsdelivr.net',
    '-addext', 'subjectAltName=DNS:cdn.jsdelivr.net', '-keyout', path.join(folder, 'key.pem'), '-out', path.join(folder, 'cert.pem')], { stdio: 'ignore' });
  const cdn = https.createServer({ key: readFileSync(path.join(folder, 'key.pem')), cert: readFileSync(path.join(folder, 'cert.pem')) }, (request, response) => {
    const file = resolveVendor(new URL(request.url, 'https://cdn.jsdelivr.net').pathname);
    if (!file || !existsSync(file)) {
      return response.writeHead(404, { 'access-control-allow-origin': '*' }).end('not vendored');
    }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=31536000, immutable', 'cross-origin-resource-policy': 'cross-origin' });
    return createReadStream(file).pipe(response);
  });
  const proxy = http.createServer((request, response) => response.writeHead(502).end());
  proxy.on('connect', (request, socket, head) => {
    const [host, port] = request.url.split(':');
    const target = host === 'cdn.jsdelivr.net' ? net.connect(cdn.address().port, '127.0.0.1') : net.connect(Number(port) || 443, host);
    target.on('connect', () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); target.write(head); target.pipe(socket).pipe(target); });
    target.on('error', () => socket.destroy());
    socket.on('error', () => target.destroy());
  });
  for (const server of [cdn, proxy]) {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    server.unref();
  }
  return `http://127.0.0.1:${proxy.address().port}`;
}

export async function launch() {
  const playwright = await loadPlaywright();
  if (!playwright) {
    return null;
  }
  const resolveVendor = await vendorFiles();
  const cdn = resolveVendor ? await startCdn(resolveVendor) : null;
  // BROWSER=chromium (default) | firefox | webkit
  const browser = await playwright[process.env.BROWSER || 'chromium'].launch(cdn ? { proxy: { server: cdn, bypass: '127.0.0.1,localhost' } } : {});
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, ignoreHTTPSErrors: Boolean(cdn) });
  await context.addInitScript(COUNT_RENDERS);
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
// `before(page)`: listeners to set before the page loads (what it prints while loading)
export async function open(context, url, { before } = {}) {
  const page = await context.newPage();
  page.problems = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      page.problems.push(`console.error: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  page.on('requestfailed', (request) => page.problems.push(`request failed: ${request.url().slice(0, 120)} (${request.failure()?.errorText})`));
  await before?.(page);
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

// Every component is in a final state and its render over (its chart drawn), and still so 150 ms later: a change may
// reach the frame a moment after the action that made it (a message of the Host). The animations of the charts are
// not waited for (clickChart waits for them before it takes a point). In a frame the init script of the context did
// not reach (window.bicRendering undefined), a fixed wait instead.
export async function settle(frame, timeout = 60000) {
  await frame.evaluate(HELPERS);
  await frame.waitForFunction(() => window.bic.settled(), null, { timeout });
  if (await frame.evaluate(() => window.bicRendering === undefined)) {
    await frame.waitForTimeout(350);
    return;
  }
  await frame.evaluate(() => { window.bicQuietSince = null; });
  await frame.waitForFunction(() => {
    if (!window.bic.settled() || window.bicRendering !== 0) {
      window.bicQuietSince = null;
      return false;
    }
    window.bicQuietSince ??= performance.now();
    return performance.now() - window.bicQuietSince >= 150;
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
