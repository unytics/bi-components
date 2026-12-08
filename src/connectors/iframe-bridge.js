// Sandboxed connector: `window.dashboard` for a page running inside
// <iframe sandbox="allow-scripts" srcdoc="..."> with a CSP `connect-src 'none'`.
//
// No network call, no shared memory: everything goes through `window.postMessage`
// with the parent page (the Host), which runs the queries and owns the state.
//
//   iframe -> Host : BRIDGE_READY, QUERY_REQ, FILTER_SET, DASHBOARD_READY, RUNTIME_ERROR
//   Host -> iframe : QUERY_RES, STATE_SYNC
//   iframe -> Host : DOWNLOAD_REQ, only for a Host that said it takes them (`capabilities` of STATE_SYNC)
//   iframe -> Host : OPEN_REQ, a link to open in a new tab, only for a Host that said it takes them
//   Host -> iframe : PRINT_REQ, answered with PRINT_RES { html }: a static copy of the page, which the Host
//                    checks and prints. Only for a Host that said it prints (`capabilities.print`).
//   iframe -> Host : SIZE { height }, the height of the dashboard, used by a Host with the `autoHeight` option
//
// One exception: a Host whose engine is Cube can let the frame call it itself. It names Cube in the policy of the
// frame (embedDashboard({ connect: ['https://cube.example.com/cubejs-api/v1/'] })) and puts a
// <source-cube url="..." token="..."> in the dashboard, with the token of the viewer: the queries then go to Cube
// (cube.js), which applies its own rules, and nothing else changes (state, theme, downloads go through the Host).
// Without `connect`, the policy refuses any request: a <source-cube> is ignored, the Host answers.

import { createDashboard, installDashboard } from '../dashboard.js';
import { snapshotHtml, whenSettled } from '../print.js';
import { formatValue } from '../format.js';
import { msg } from '../i18n.js';

// Subscribers are all notified in the same tick: a few milliseconds are enough to gather the score cards.
const BATCH_WINDOW_MS = 4;

// Semantic queries without dimensions (score cards) return a single row: those that are identical
// apart from their metrics can be merged. The key is the whole spec minus `metrics`, so any field,
// including ones this library knows nothing about, keeps two different queries apart.
// (`sort_by` and `limit` mean nothing on a single row and are left out.)
function batchKey(spec) {
  if (spec?.mode !== 'semantic' || spec.dimensions?.length || spec.attributes?.length || spec.date_granularity) {
    return null;
  }
  const { metrics, sort_by, sort_ascending, limit, ...context } = spec;
  return JSON.stringify(Object.keys(context).sort().map((key) => [key, context[key]]));
}

// Gives back to a batched caller only what belongs to its own metrics.
function slice({ rows, meta }, metrics) {
  const related = metrics.map((metric) => meta.comparisons?.[metric]).filter(Boolean);
  const mine = (key) => metrics.some((metric) => key === metric || key.startsWith(`${metric}_`)) || related.includes(key);
  const pick = (object = {}) => Object.fromEntries(Object.entries(object).filter(([key]) => mine(key)));
  const picked = { ...meta };
  for (const key of ['formats', 'comparisons', 'labels']) {
    if (meta[key]) {
      picked[key] = pick(meta[key]);
    }
  }
  return { rows: rows.map(pick), meta: picked };
}


// The height of the content, sent to the Host when it changes, at most once per frame drawn. Measured with
// `height: max-content` on <html>, so that a page written with `html, body { height: 100% }` reports its
// content and not the height of the frame, which would never shrink.
function reportHeight(win, post) {
  const root = win.document?.documentElement;
  if (!root || typeof win.ResizeObserver !== 'function') {
    return;
  }
  let scheduled = false;
  let last = null;
  const measure = () => {
    scheduled = false;
    const height = root.style.height;
    root.style.height = 'max-content';
    const value = Math.ceil(root.getBoundingClientRect().height);
    root.style.height = height;
    if (value !== last) {
      last = value;
      post({ type: 'SIZE', height: value });
    }
  };
  const observer = new win.ResizeObserver(() => {
    if (!scheduled) {
      scheduled = true;
      win.requestAnimationFrame(measure);
    }
  });
  observer.observe(root);
  if (win.document.body) {
    observer.observe(win.document.body);
  }
}

// Whether the policy of the frame lets its scripts call an address: the Host gave `connect`.
export function canConnect(doc) {
  const policy = doc?.querySelector?.('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || '';
  const directive = policy.split(';').map((part) => part.trim()).find((part) => /^connect-src\b/.test(part));
  return Boolean(directive) && directive !== "connect-src 'none'";
}

// The Cube engine of the <source-cube> of the dashboard, when the Host lets the frame call it; null otherwise.
// Built again when its attributes change (another token: another engine, /meta read again).
function directEngine(win) {
  let current = null;  // { key, engine }
  return async () => {
    const element = canConnect(win.document) ? win.document.querySelector('source-cube') : null;
    if (!element) {
      return null;
    }
    const [url, token, tokenUrl, timeDimension] = ['url', 'token', 'token-url', 'time-dimension'].map((name) => element.getAttribute(name));
    const key = JSON.stringify([url, token, tokenUrl, timeDimension]);
    if (current?.key !== key) {
      const { createCubeEngine, tokenFetcher } = await import('./cube.js');
      const base = win.document.baseURI;
      current = {
        key,
        engine: createCubeEngine({
          url: url ? new URL(url, base).href : undefined,
          token: tokenUrl ? tokenFetcher(tokenUrl, { base }) : token,
          timeDimension,
        }),
      };
    }
    return current.engine;
  };
}

export function createIframeBridge(win = window) {
  const host = win.parent;
  const pending = new Map();   // reqId -> { callers, timer }
  const latest = new Map();    // options.key (one per component) -> caller
  const batches = new Map();   // batchKey -> { spec, callers, timeoutMs }
  let sequence = 0;
  const cube = directEngine(win);
  let markSynced;
  const synced = new Promise((resolve) => {
    markSynced = resolve;
  });

  // Messages are serialized: nothing but plain JSON ever crosses the frame boundary.
  // The sandboxed iframe cannot know the origin of its Host, hence the "*" target.
  const post = (message) => host.postMessage(JSON.parse(JSON.stringify(message)), '*');

  function send(spec, callers, timeoutMs) {
    const reqId = `q${++sequence}`;
    const timer = win.setTimeout(() => settle(reqId, { error: msg('error.timeout', { seconds: formatValue(timeoutMs / 1000) }) }), timeoutMs);
    pending.set(reqId, { callers, timer });
    cube().then((engine) => {
      if (!engine) {
        post({ type: 'QUERY_REQ', reqId, spec, batched: callers.length });
        return;
      }
      // Asked to Cube by the frame itself: the options of the page that are params of Cube go with it
      engine.query(spec, { options: dashboard.filters.getOptions() })
        .then((answer) => settle(reqId, answer), (error) => settle(reqId, { error: error?.message || String(error) }));
    }, (error) => settle(reqId, { error: error?.message || String(error) }));
  }

  function settle(reqId, { rows = [], meta = {}, error }) {
    const request = pending.get(reqId);
    if (!request) {
      return;  // unknown, timed out or already answered
    }
    pending.delete(reqId);
    win.clearTimeout(request.timer);
    for (const caller of request.callers) {
      if (caller.done) {
        continue;  // replaced by a newer query of the same component
      }
      caller.done = true;
      if (latest.get(caller.key) === caller) {
        latest.delete(caller.key);
      }
      if (error) {
        caller.reject(new Error(error));
      }
      else {
        caller.resolve(caller.metrics ? slice({ rows, meta: meta || {} }, caller.metrics) : { rows, meta: meta || {} });
      }
    }
  }

  function flush(key) {
    const batch = batches.get(key);
    batches.delete(key);
    const callers = batch.callers.filter((caller) => !caller.done);
    if (callers.length) {
      const metrics = [...new Set(callers.flatMap((caller) => caller.metrics))];
      send({ ...batch.spec, metrics, sort_by: null, limit: null }, callers, batch.timeoutMs);
    }
  }

  function query(spec, { timeoutMs = 30000, key } = {}) {
    return new Promise((resolve, reject) => {
      const caller = { resolve, reject, key };
      if (key !== undefined) {
        const previous = latest.get(key);
        if (previous && !previous.done) {
          previous.done = true;
          previous.reject(Object.assign(new Error('Replaced by a newer query'), { name: 'AbortError' }));
        }
        latest.set(key, caller);
      }
      const group = batchKey(spec);
      if (group === null) {
        return send(spec, [caller], timeoutMs);
      }
      caller.metrics = spec.metrics;
      if (!batches.has(group)) {
        batches.set(group, { spec, callers: [], timeoutMs });
        win.setTimeout(() => flush(group), BATCH_WINDOW_MS);
      }
      batches.get(group).callers.push(caller);
    });
  }

  const { dashboard, sync, emit } = createDashboard({
    query,
    whenReady: synced,  // components and queries wait for the first STATE_SYNC
    onLocalChange: (state) => post({ type: 'FILTER_SET', ...state }),
    ready: () => post({ type: 'DASHBOARD_READY' }),
  });

  // A sandboxed frame cannot save a file (no `allow-downloads`): the Host does, after its own checks.
  // Nothing comes back: a file the Host refuses is reported to the Host, not to the dashboard.
  const download = ({ name, type, content }) => {
    post({ type: 'DOWNLOAD_REQ', file: { name: String(name), type: String(type), content: String(content) } });
    return Promise.resolve();
  };

  // A sandboxed frame cannot open a page (no `allow-popups`): the Host does, if the address is one it accepts.
  // Sent from the click on the link: the browser lets the Host open a tab for that click.
  const open = (url) => {
    post({ type: 'OPEN_REQ', url: String(url) });
    return Promise.resolve();
  };
  // A frame cannot print (no `allow-modals`): it gives the Host a copy of itself, once its components have
  // their answers (5 s at most). The copy is taken in the frame, with the drawings of its charts.
  let printing = false;
  async function answerPrint(reqId) {
    await whenSettled(win.document, 5000);
    let html = '';
    try {
      html = snapshotHtml(win.document);
    }
    catch (error) {
      console.error(error);
    }
    post({ type: 'PRINT_RES', reqId, html });
  }

  win.addEventListener('message', (event) => {
    if (event.source !== host || !event.data) {
      return;
    }
    if (event.data.type === 'QUERY_RES') {
      settle(event.data.reqId, event.data);
    }
    else if (event.data.type === 'PRINT_REQ') {
      if (printing && typeof event.data.reqId === 'string') {
        answerPrint(event.data.reqId);
      }
    }
    else if (event.data.type === 'STATE_SYNC') {
      printing = event.data.payload?.capabilities?.print === true;
      // `dashboard.download` exists only for a Host that accepts downloads: the components show no button otherwise
      const accepted = event.data.payload?.capabilities?.downloads === true;
      // `dashboard.open` too, for a Host that accepts links: the tables draw them as text otherwise
      const links = event.data.payload?.capabilities?.links === true;
      const changed = accepted !== Boolean(dashboard.download) || links !== Boolean(dashboard.open);
      if (accepted) {
        dashboard.download = download;
      }
      else {
        delete dashboard.download;
      }
      if (links) {
        dashboard.open = open;
      }
      else {
        delete dashboard.open;
      }
      sync(event.data.payload);
      if (changed) {
        emit('capabilities');  // the components draw again, with or without their button or links (no new query)
      }
      markSynced();
    }
  });
  win.addEventListener('error', (event) => {
    post({ type: 'RUNTIME_ERROR', message: String(event.message), line: event.lineno, stack: String(event.error?.stack || '') });
  });
  win.addEventListener('unhandledrejection', (event) => {
    post({ type: 'RUNTIME_ERROR', message: String(event.reason?.message || event.reason), stack: String(event.reason?.stack || '') });
  });

  reportHeight(win, post);
  post({ type: 'BRIDGE_READY' });  // the Host answers with the initial STATE_SYNC
  win.setTimeout(markSynced, 3000);  // do not hang forever on a silent Host
  return dashboard;
}


if (typeof window !== 'undefined' && typeof window.dashboard?.query !== 'function' && window.parent !== window) {
  // A <source-cube> of the frame is read by the bridge, never installed: the element of cube.js would replace the
  // bridge with a dashboard of its own, which the Host could no longer reach. Defined first, it keeps that one out.
  if (window.customElements && !window.customElements.get('source-cube')) {
    window.customElements.define('source-cube', class extends HTMLElement {});
  }
  installDashboard(createIframeBridge(window), window, { address: false });  // the Host reads the address of the page
}
