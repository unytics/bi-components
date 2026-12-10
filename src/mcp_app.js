// MCP Apps: a dashboard in the conversation of an assistant (Claude, ChatGPT, VS Code...) that speaks the
// MCP Apps extension of the Model Context Protocol (https://modelcontextprotocol.io/docs/extensions/apps).
//
// The interface of the MCP App is a Host, as in the sandbox setup: the dashboard, written by a model, runs in
// the sandboxed frame of `embedDashboard`, one level below. The interface speaks the protocol to the client
// (JSON-RPC over postMessage, no SDK) and the dashboard never does:
//
//   client <-> interface (showMcpDashboard: ui/initialize, size-changed)
//                 <-> frame of embedDashboard <-> dashboard (QUERY_REQ, SIZE)
//
// Why: in the interface, a script of the dashboard could call ui/message (write in the conversation as the
// user), ui/open-link, ui/update-model-context and any tool the client lets the interface call. In the frame
// it has the messages of iframe-bridge.js only.
//
// The server (docs/examples/mcp-app/server.py, in Python with FastMCP) writes the resource of the interface
// (ui://..., bi_components.mcp_app). On the page of that resource, `showMcpDashboard(element)` shows the dashboard
// of each result of the tool `show_dashboard` (its `structuredContent.html`, which the server checked): frozen
// figures only. A tag that cites a result of query_data (table="q_...") reads the rows the server wrote in that HTML
// (src/state_results.js). No query leaves the conversation: a tag that cites none is refused with a message. A live
// dashboard is an artifact (a Claude artifact asks the tool `run_queries` itself, src/connectors/claude-mcp.js).

import { embedDashboard } from './connectors/host-bridge.js';

export const MCP_APP_PROTOCOL_VERSION = '2026-01-26';

// Where a published version of the library is: a result of show_dashboard carries the version that checked it, and
// is shown with that version, so that a visual of an old conversation still renders after the API changed
export const CDN = 'https://cdn.jsdelivr.net/npm/bi-components@';
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const PROBE_MS = 5000;

// The bi-components.js the frame of a result loads: that of `version` on jsDelivr, or `components` (the files of
// the server) when the result has no version, or the server's own (`own`), or one that is not a version.
export function componentsFor(version, { components, own } = {}) {
  if (typeof version !== 'string' || !VERSION.test(version) || version === own) {
    return components;
  }
  return `${CDN}${version}/dist/bi-components.js`;
}

// Whether a script can be loaded, without running it (a preload): an unpublished version answers 404 on jsDelivr
function canLoad(url, win, ms = PROBE_MS) {
  const doc = win.document;
  if (!doc?.createElement || !doc.head) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const link = doc.createElement('link');
    const done = (ok) => {
      win.clearTimeout(timer);
      link.remove();
      resolve(ok);
    };
    const timer = win.setTimeout(() => done(false), ms);
    link.rel = 'preload';
    link.as = 'script';
    link.crossOrigin = 'anonymous';
    link.onload = () => done(true);
    link.onerror = () => done(false);
    link.href = url;
    doc.head.append(link);
  });
}

// What a tag of the conversation that reads no result of query_data shows: no engine answers in the conversation
export const NO_ENGINE = 'A visual of the conversation shows the results of query_data only (table="q_..."): ask for a live dashboard as an artifact.';


// ---------------------------------------------------------------------------
// The interface, in the frame of the client
// ---------------------------------------------------------------------------

// The style variables of the client (`hostContext.styles.variables`) the components read
const STYLE_VARIABLES = {
  '--color-background-primary': '--bic-bg',
  '--color-text-primary': '--bic-fg',
  '--color-border-primary': '--bic-border',
  '--color-text-info': '--bic-primary',
  '--color-text-success': '--bic-success',
  '--color-text-danger': '--bic-error',
};

// A value of the client in a CSS declaration: one value, which cannot end the rule nor open another
const cssValue = (value) => typeof value === 'string' && value.length <= 300 && !/[;{}<>\\]|\/\*/.test(value);

// The CSS of the client for the dashboard: its colors (often light-dark(), hence color-scheme) and its font.
// `html:root[data-theme]` wins over the defaults the components add to the document.
export function hostStyles(hostContext = {}) {
  const variables = hostContext?.styles?.variables || {};
  const declarations = Object.entries(STYLE_VARIABLES)
    .filter(([name]) => cssValue(variables[name]))
    .map(([name, target]) => `${target}: ${variables[name]};`);
  const font = cssValue(variables['--font-sans']) ? `html:root body { font-family: ${variables['--font-sans']}; }` : '';
  if (!declarations.length && !font) {
    return '';
  }
  return [
    'html[data-theme="light"] { color-scheme: light; }',
    'html[data-theme="dark"] { color-scheme: dark; }',
    declarations.length ? `html:root[data-theme] { ${declarations.join(' ')} }` : '',
    font,
  ].filter(Boolean).join('\n');
}

const themeOf = (hostContext) => (hostContext?.theme === 'dark' ? 'dark' : 'light');
const langOf = (hostContext, fallback) => (typeof hostContext?.locale === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(hostContext.locale) ? hostContext.locale : fallback);

// The text of the result shown when there is no dashboard (an error of the tool, a cancelled call)
const resultText = (result) => (Array.isArray(result?.content) ? result.content : [])
  .filter((block) => block?.type === 'text' && typeof block.text === 'string')
  .map((block) => block.text).join('\n').slice(0, 2000);

// The protocol and the Host. `showMcpDashboard` is the public API; this is its body, with the window and the
// function that embeds given, for the tests.
//
// options: { container, win, embed, components, version, resources, css, hostStyles, lang, timeoutMs,
//            initializeTimeoutMs, probe, onError }
// - version: the version of the library the server serves (its `components`); probe(url): whether a file of another
//   version can be loaded (a preload by default)
export function startMcpApp(options) {
  const {
    container, win, embed, components, resources = [], css = '', lang = 'en', hostStyles: adoptHostStyles = true,
    timeoutMs = 30000, initializeTimeoutMs = 10000, version: own, probe = (url) => canLoad(url, win),
  } = options;
  const client = win.parent;
  const pending = new Map();   // id of a request -> { resolve, reject, timer }
  let sequence = 0;            // of the requests to the client
  let hostContext = {};
  let hostCapabilities = {};
  let dashboard = null;
  let shownWith = null;        // the bi-components.js of the frame shown
  let showing = 0;             // the latest result: an earlier one still probing is not shown
  let closed = false;

  const post = (message) => client.postMessage({ jsonrpc: '2.0', ...message }, '*');
  const notify = (method, params = {}) => post({ method, params });

  function request(method, params, ms = timeoutMs) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = win.setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method}: no answer after ${ms} ms`));
      }, ms);
      pending.set(id, { resolve, reject, timer });
      post({ id, method, params });
    });
  }

  function message(text) {
    const paragraph = container.ownerDocument.createElement('p');
    paragraph.textContent = text;  // text of the client or the server: never HTML
    paragraph.style.cssText = 'margin: 1rem; font: 14px/1.4 system-ui, sans-serif; opacity: .75;';
    container.replaceChildren(paragraph);
  }

  // --- queries: none. The figures of the conversation are in the page; a tag that cites none gets a message ---

  const resolveQuery = () => Promise.reject(new Error(NO_ENGINE));

  // --- the dashboard ---

  // The result is shown with the version of the library that checked it (`structuredContent.version`), from
  // jsDelivr; the files of the server when it has none, when it is the server's own, or when jsDelivr cannot give it
  async function showResult(content) {
    const html = content?.html;
    if (typeof html !== 'string' || !html.trim()) {
      message('The tool result holds no dashboard.');
      return;
    }
    const turn = ++showing;
    let file = componentsFor(content.version, { components, own });
    if (file !== components && !(await probe(file))) {
      file = components;
    }
    if (turn === showing && !closed) {
      show(html, file);
    }
  }

  function show(html, file) {
    if (dashboard && file === shownWith) {
      dashboard.load(html);
      return;
    }
    dashboard?.destroy();
    shownWith = file;
    const dimensions = hostContext.containerDimensions || {};
    const fixed = Number.isFinite(dimensions.height);
    container.replaceChildren();
    // A fixed height: the frame fills it. Otherwise the frame takes the height of the dashboard, within the
    // bound of the client, and the interface tells the client its new size.
    container.style.height = fixed ? '100vh' : '';
    dashboard = embed(container, {
      ...(file ? { components: file } : {}),
      html,
      resources,
      // The colours and the font of the client, unless the server gives the dashboard its own look (hostStyles:
      // false, and its stylesheets in resources): the light or dark theme of the client applies either way
      css: [adoptHostStyles ? hostStyles(hostContext) : '', css].filter(Boolean).join('\n'),
      theme: themeOf(hostContext),
      lang: langOf(hostContext, lang),
      title: 'Dashboard',
      autoHeight: fixed ? false : (Number.isFinite(dimensions.maxHeight) && dimensions.maxHeight > 0 ? Math.min(dimensions.maxHeight, 5000) : true),
      resolveQuery,
      onRuntimeError: (error) => options.onError?.(error),
    });
  }

  function applyContext(changes) {
    const theme = themeOf(hostContext);
    hostContext = { ...hostContext, ...(changes && typeof changes === 'object' ? changes : {}) };
    if (dashboard && themeOf(hostContext) !== theme) {
      dashboard.setState({ theme: { ...dashboard.state.theme, mode: themeOf(hostContext) } });
    }
  }

  // --- the size of the interface, for a client that lets the content decide its height ---

  function reportSize() {
    const doc = container.ownerDocument;
    const root = doc.documentElement;
    if (typeof win.ResizeObserver !== 'function' || !root) {
      return;
    }
    let scheduled = false;
    let last = '';
    const measure = () => {
      scheduled = false;
      const height = root.style.height;
      root.style.height = 'max-content';
      const size = { width: Math.ceil(win.innerWidth), height: Math.ceil(root.getBoundingClientRect().height) };
      root.style.height = height;
      if (JSON.stringify(size) !== last) {
        last = JSON.stringify(size);
        notify('ui/notifications/size-changed', size);
      }
    };
    const observer = new win.ResizeObserver(() => {
      if (!scheduled) {
        scheduled = true;
        win.requestAnimationFrame(measure);
      }
    });
    observer.observe(root);
    if (doc.body) {
      observer.observe(doc.body);
    }
  }

  // --- messages of the client ---

  let markReady;
  const ready = new Promise((resolve) => {
    markReady = resolve;
  });

  const NOTIFICATIONS = {
    // The arguments the model wrote are never shown: the server checked the result, not them
    'ui/notifications/tool-input': () => {},
    'ui/notifications/tool-input-partial': () => {},
    'ui/notifications/tool-result': async (result) => {
      await ready;
      if (result?.isError) {
        message(resultText(result) || 'The dashboard was refused.');
      }
      else {
        await showResult(result?.structuredContent);
      }
    },
    'ui/notifications/tool-cancelled': () => message('The tool call was cancelled.'),
    'ui/notifications/host-context-changed': (changes) => applyContext(changes),
  };

  function listener(event) {
    if (closed || event.source !== client) {
      return;  // the frame of the dashboard, or any other window, is not the client
    }
    const data = event.data;
    if (!data || typeof data !== 'object' || data.jsonrpc !== '2.0') {
      return;
    }
    if (typeof data.method === 'string' && data.id !== undefined) {
      // A request of the client: ping, and teardown before the interface is removed
      if (data.method === 'ping' || data.method === 'ui/resource-teardown') {
        post({ id: data.id, result: {} });
      }
      else {
        post({ id: data.id, error: { code: -32601, message: `Method not found: ${data.method.slice(0, 100)}` } });
      }
      return;
    }
    if (typeof data.method === 'string') {
      NOTIFICATIONS[data.method]?.(data.params);
      return;
    }
    const waiting = pending.get(data.id);
    if (waiting) {
      pending.delete(data.id);
      win.clearTimeout(waiting.timer);
      if (data.error) {
        waiting.reject(new Error(String(data.error.message || 'Error').slice(0, 500)));
      }
      else {
        waiting.resolve(data.result);
      }
    }
  }
  win.addEventListener('message', listener);

  message('Loading the dashboard…');
  request('ui/initialize', {
    appInfo: { name: 'bi-components', version: '1' },
    appCapabilities: { availableDisplayModes: ['inline'] },
    protocolVersion: MCP_APP_PROTOCOL_VERSION,
  }, initializeTimeoutMs).then((result) => {
    hostContext = result?.hostContext && typeof result.hostContext === 'object' ? result.hostContext : {};
    hostCapabilities = result?.hostCapabilities || {};
    notify('ui/notifications/initialized');
    reportSize();
    markReady();
  }, (error) => {
    message(`No MCP Apps client answered: ${error.message}`);
  });

  return {
    get dashboard() {
      return dashboard;
    },
    get hostContext() {
      return hostContext;
    },
    get hostCapabilities() {
      return hostCapabilities;
    },
    destroy() {
      closed = true;
      win.removeEventListener('message', listener);
      pending.forEach(({ timer }) => win.clearTimeout(timer));
      dashboard?.destroy();
    },
  };
}

// Shows, in `container`, the dashboard of each result of the tool `show_dashboard`, in the interface of an
// MCP App: frozen figures, whose rows the server wrote in it, with the version of the library that checked them.
// options: { components, version, resources, css, hostStyles, lang, timeoutMs, onError }
// - resources: stylesheets, scripts and fonts every dashboard gets (embedDashboard), besides layout.css;
// - hostStyles: false to keep the look of the library (or of `resources`) rather than the colours and the font the
//   client gives (`hostContext.styles`). The theme, light or dark, is the client's either way.
export function showMcpDashboard(container, options = {}) {
  if (!container || typeof container.append !== 'function') {
    throw new Error('showMcpDashboard needs the element the dashboard goes in');
  }
  return startMcpApp({ ...options, container, win: container.ownerDocument.defaultView, embed: embedDashboard });
}
