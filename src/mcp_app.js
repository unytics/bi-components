// MCP Apps: a dashboard in the conversation of an assistant (Claude, ChatGPT, VS Code...) that speaks the
// MCP Apps extension of the Model Context Protocol (https://modelcontextprotocol.io/docs/extensions/apps).
//
// The interface of the MCP App is a Host, as in the sandbox setup: the dashboard, written by a model, runs in
// the sandboxed frame of `embedDashboard`, one level below. The interface speaks the protocol to the client
// (JSON-RPC over postMessage, no SDK) and the dashboard never does:
//
//   client <-> interface (showMcpDashboard: ui/initialize, tools/call, size-changed, update-model-context)
//                 <-> frame of embedDashboard <-> dashboard (QUERY_REQ, FILTER_SET, SIZE)
//
// Why: in the interface, a script of the dashboard could call ui/message (write in the conversation as the
// user), ui/open-link, ui/update-model-context and any tool the client lets the interface call. In the frame
// it has the messages of iframe-bridge.js only, and every query passes sanitizeSpec here, then the server.
//
// On the server, `mcpAppResource({ script })` writes the resource of the interface (ui://...). On the page of
// that resource, `showMcpDashboard(element)` shows the dashboard of each result of the tool `show_dashboard`
// (its `structuredContent.html`, which the server checked) and asks the tool `run_queries` for the data.

import { embedDashboard } from './connectors/host-bridge.js';
import { describeView } from './host_view.js';

export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app';
export const MCP_APP_PROTOCOL_VERSION = '2026-01-26';

const BATCH_WINDOW_MS = 10;           // the queries of one render leave in one call, as with <source-api>
const MAX_QUERIES_PER_CALL = 100;
const CONTEXT_DELAY_MS = 1000;        // the model is told what is on screen 1 s after the last change
const MAX_ANSWERS = 50;               // the latest answers kept for describeView


// ---------------------------------------------------------------------------
// The resource, written on the server
// ---------------------------------------------------------------------------

// `script` and `resources` are addresses of files; the client lets the interface load them from their
// origins only (`_meta.ui.csp.resourceDomains`).
function origin(url, label) {
  let parsed;
  try {
    parsed = new URL(url);
  }
  catch {
    throw new Error(`${label} must be a full address, got ${String(url).slice(0, 100)}`);
  }
  if (!/^https?:$/.test(parsed.protocol)) {
    throw new Error(`${label} must be an http(s) address, got ${String(url).slice(0, 100)}`);
  }
  return parsed.origin;
}

// JSON in a <script>: nothing in it can close the element
const inScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// The `ui://` resource of the interface, as an entry of the `contents` of `resources/read`:
//
//   mcpAppResource({
//     script: 'https://cdn.jsdelivr.net/npm/bi-components@1.10.0/dist/bi-components-host.js',  // a pinned version
//     resources: ['https://example.com/brand/bi-components-theme.css'],                    // what every dashboard gets
//     css: ':root { --bic-primary: #4f46e5; }',
//   })
//   -> { uri, mimeType, text, _meta: { ui: { csp: { resourceDomains }, prefersBorder, domain } } }
//
// The page loads `script` (bi-components-host.js), whose frames load the bi-components.js next to it.
export function mcpAppResource({ uri = 'ui://bi-components/dashboard.html', script, resources = [], css = '', lang = 'en', prefersBorder = false, domain } = {}) {
  if (typeof uri !== 'string' || !uri.startsWith('ui://')) {
    throw new Error(`The address of an MCP App resource starts with ui://, got ${String(uri).slice(0, 100)}`);
  }
  if (typeof script !== 'string' || !/\.m?js$/.test(new URL(script, 'https://x.invalid').pathname)) {
    throw new Error('mcpAppResource needs script: the address of bi-components-host.js, with a pinned version');
  }
  if (!Array.isArray(resources) || resources.some((resource) => typeof resource !== 'string')) {
    throw new Error('resources must be a list of addresses');
  }
  const domains = Array.from(new Set([origin(script, 'script'), ...resources.map((resource) => origin(resource, 'A resource'))]));
  const text = [
    '<!doctype html>',
    `<html lang="${String(lang).replace(/[^\w-]/g, '')}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<style>html, body { margin: 0; background: transparent; } #dashboard { min-height: 2rem; }</style>',
    '</head>',
    '<body>',
    '<div id="dashboard"></div>',
    '<script type="module">',
    `import { showMcpDashboard } from ${inScript(script)};`,
    `showMcpDashboard(document.getElementById('dashboard'), ${inScript({ resources, css, lang })});`,
    '</script>',
    '</body>',
    '</html>',
  ].join('\n');
  return {
    uri,
    mimeType: MCP_APP_MIME_TYPE,
    text,
    // `domain`: the origin some clients give the interface (ChatGPT asks for it to publish an app)
    _meta: { ui: { csp: { resourceDomains: domains }, prefersBorder, ...(domain ? { domain: String(domain) } : {}) } },
  };
}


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
// options: { container, win, embed, components, resources, css, lang, timeoutMs, initializeTimeoutMs,
//            batchWindowMs, maxQueriesPerCall, contextDelayMs, describe, onError }
export function startMcpApp(options) {
  const {
    container, win, embed, components, resources = [], css = '', lang = 'en',
    timeoutMs = 30000, initializeTimeoutMs = 10000, batchWindowMs = BATCH_WINDOW_MS,
    maxQueriesPerCall = MAX_QUERIES_PER_CALL, contextDelayMs = CONTEXT_DELAY_MS, describe = true,
    queryTool = 'run_queries',
  } = options;
  const client = win.parent;
  const pending = new Map();   // id of a request -> { resolve, reject, timer }
  const answers = new Map();   // query without its selection -> { spec, rows }: the latest answer of each
  let sequence = 0;            // of the requests to the client
  let queryCount = 0;          // of the queries in a call
  const queue = [];            // queries of the next call
  let flushTimer = null;
  let contextTimer = null;
  let contextChanged = false;
  let hostContext = {};
  let hostCapabilities = {};
  let dashboard = null;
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

  // --- queries: the frame asks, the server answers through the tool `run_queries` ---

  async function flush() {
    flushTimer = null;
    const batch = queue.splice(0, maxQueriesPerCall);
    if (queue.length) {
      flushTimer = win.setTimeout(flush, 0);
    }
    const queries = Object.fromEntries(batch.map((caller) => [caller.id, caller.spec]));
    try {
      const result = await request('tools/call', { name: queryTool, arguments: { queries } });
      if (result?.isError) {
        throw new Error(resultText(result) || `${queryTool} failed`);
      }
      const answered = result?.structuredContent?.answers || {};
      for (const caller of batch) {
        const answer = answered[caller.id];
        if (!answer || typeof answer !== 'object') {
          caller.reject(new Error('No answer for this query'));
        }
        else if (answer.error) {
          caller.reject(new Error(String(answer.error).slice(0, 500)));
        }
        else {
          caller.resolve({ rows: Array.isArray(answer.rows) ? answer.rows : [], meta: answer.meta && typeof answer.meta === 'object' ? answer.meta : {} });
        }
      }
    }
    catch (error) {
      batch.forEach((caller) => caller.reject(error));
    }
  }

  // Each query the frame sent, once sanitizeSpec rebuilt it (embedDashboard calls this)
  function resolveQuery(spec) {
    return new Promise((resolve, reject) => {
      queue.push({ id: `q${++queryCount}`, spec, resolve, reject });
      if (queue.length >= maxQueriesPerCall) {
        win.clearTimeout(flushTimer);
        flush();
      }
      else if (!flushTimer) {
        flushTimer = win.setTimeout(flush, batchWindowMs);
      }
    }).then((answer) => {
      remember(spec, answer.rows);
      return answer;
    });
  }

  // --- what the model is told: the selection and the first rows, after each change, from the Host only ---

  function remember(spec, rows) {
    const { filters, date_range, ...query } = spec;  // the same chart with another selection replaces its answer
    const key = JSON.stringify(query);
    answers.delete(key);
    answers.set(key, { spec, rows });
    if (answers.size > MAX_ANSWERS) {
      answers.delete(answers.keys().next().value);
    }
    if (contextChanged) {
      scheduleContext();  // the answers of a new selection are still arriving
    }
  }

  function scheduleContext() {
    if (!describe || !dashboard) {
      return;
    }
    contextChanged = true;
    win.clearTimeout(contextTimer);
    contextTimer = win.setTimeout(() => {
      contextChanged = false;
      const text = describeView(dashboard.state, answers);
      request('ui/update-model-context', { content: [{ type: 'text', text }] }).catch((error) => options.onError?.(error));
    }, contextDelayMs);
  }

  // --- the dashboard ---

  function show(html) {
    if (typeof html !== 'string' || !html.trim()) {
      message('The tool result holds no dashboard.');
      return;
    }
    answers.clear();
    if (dashboard) {
      dashboard.load(html);
      return;
    }
    const dimensions = hostContext.containerDimensions || {};
    const fixed = Number.isFinite(dimensions.height);
    container.replaceChildren();
    // A fixed height: the frame fills it. Otherwise the frame takes the height of the dashboard, within the
    // bound of the client, and the interface tells the client its new size.
    container.style.height = fixed ? '100vh' : '';
    dashboard = embed(container, {
      ...(components ? { components } : {}),
      html,
      resources,
      css: [hostStyles(hostContext), css].filter(Boolean).join('\n'),
      theme: themeOf(hostContext),
      lang: langOf(hostContext, lang),
      title: 'Dashboard',
      autoHeight: fixed ? false : (Number.isFinite(dimensions.maxHeight) && dimensions.maxHeight > 0 ? Math.min(dimensions.maxHeight, 5000) : true),
      resolveQuery,
      onStateChange: scheduleContext,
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
        show(result?.structuredContent?.html);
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
    describe: () => describeView(dashboard?.state, answers),
    destroy() {
      closed = true;
      win.removeEventListener('message', listener);
      win.clearTimeout(flushTimer);
      win.clearTimeout(contextTimer);
      pending.forEach(({ timer }) => win.clearTimeout(timer));
      dashboard?.destroy();
    },
  };
}

// Shows, in `container`, the dashboard of each result of the tool `show_dashboard`, in the interface of an
// MCP App. options: { components, resources, css, lang, timeoutMs, describe, queryTool, onError }
export function showMcpDashboard(container, options = {}) {
  if (!container || typeof container.append !== 'function') {
    throw new Error('showMcpDashboard needs the element the dashboard goes in');
  }
  return startMcpApp({ ...options, container, win: container.ownerDocument.defaultView, embed: embedDashboard });
}
