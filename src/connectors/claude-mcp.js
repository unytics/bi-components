// Claude connector: `window.dashboard` for a page shown as a Claude artifact, whose queries are answered by an MCP
// connector of the person who looks at it, with their own connection and rights. No server of your own, no tag:
//
//   <script src=".../bi-components.js" defer></script>
//   <score-card measure="revenue"></score-card>
//
// In a page where `window.claude.use` exists (a Claude artifact) and that names no source (<source-api>,
// <source-table>, <source-view>, <source-cube>, <source-supabase>), bi-components.js installs this connector itself
// (chooseConnector, src/connectors/no_source.js): the same tags as in a frame of embedDashboard, and one script line. The server is the
// first connector of the page whose tools include `run_queries` (`mcp.listTools()`), never one of the artifact itself.
//
// The page asks Claude for its MCP capability (`await window.claude.use("mcp")`, null when it cannot run here), then
// calls `run_queries` with the same protocol as <source-api>:
//
//   run_queries({ "queries": { id: QuerySpec } })  ->  structuredContent { "answers": { id: { contract, columns, rows, meta } | { contract, error } } }
//
// The artifact declares what it calls: { mcp: { servers: [{ server: "Sales MCP", tools: ["run_queries"] }] } }.
//
// Each batch of queries is one watch (`mcp.watchTool`), whose identity is its input: the queries of the batch, under
// ids that depend on the queries only. Claude keeps the answers (5 minutes fresh, a day kept): a dashboard opened
// again shows the figures it kept at once, then the fresh ones when they arrive. When a watch brings new figures, the
// components ask again and are answered from the watch, with no call. A component that asks for a query a watch holds
// is answered from it too: going back to a filter costs nothing. The watches no component uses any more are closed,
// and a page never holds more than 48 (Claude allows 64 per view).
//
// Errors: a transient one (the server does not answer, a rate limit) keeps the figures shown; a refusal (the
// connector to reconnect, a policy, an approval to give) takes them away. A watch never asks the person for their
// approval: on approval_required, the status bar at the top of the page shows an "Allow" button, which makes one
// call (`mcp.callTool`), the one that opens the request. The bar shows what the person can do (allow, retry,
// reconnect), and the document gets a `bic:claude-mcp` event, whose `detail` is the `status` of the dashboard:
// { state, code, message, action, computedAt, storedAt }.
//
// The page runs in the viewer's browser: the MCP server checks every query and applies the rights of the
// connected user itself. This connector decides nothing about security.

import { createDashboard, installDashboard } from '../dashboard.js';
import { saveFile } from '../export.js';
import { formatValue } from '../format.js';
import { msg } from '../i18n.js';
import { clock, describeQuery, emitEvent, since } from '../events.js';
import { CONTRACT } from '../capabilities.js';
import { createPageViews } from '../views.js';

const BATCH_WINDOW_MS = 10;
const MAX_QUERIES_PER_REQUEST = 100;
// Claude allows 64 watches per view: some are left to the scripts of the page
const MAX_WATCHES = 48;
export const TOOL = 'run_queries';
// How long the figures Claude keeps are fresh, then kept unused: fixed
export const STALE_TIME_MS = 5 * 60 * 1000;
export const GC_TIME_MS = 24 * 60 * 60 * 1000;
// `claude.use("mcp")` may take a minute to say null (a viewer that never answers): past this, the page says where
// to open the dashboard rather than wait for ever. listTools() gets less.
export const USE_TIMEOUT_MS = 90 * 1000;
export const LIST_TIMEOUT_MS = 30 * 1000;

// The refusals: the figures shown are taken away (they may be those of someone else, or no longer allowed)
export const REFUSALS = new Set([
  'needs_reauth', 'server_not_connected', 'blocked_by_policy', 'approval_required', 'consent_required',
  'not_granted', 'capability_disabled', 'capability_removed', 'held_export', 'user_changed',
]);
// What the person gives with one call: the call opens the request
export const APPROVALS = new Set(['approval_required', 'consent_required']);
// What asking again cannot change: the page, the connector or a policy must change first. The others may work a
// moment later, or once the person has reconnected the connector: the status bar offers "Retry".
const FINAL = new Set(['not_in_manifest', 'server_not_found', 'bad_request', 'transform_error', 'held_export', 'capability_disabled', 'not_granted', 'blocked_by_policy']);
// The codes of the errors that have a text of their own (i18n.js: mcp.<code>)
export const ERROR_CODES = [
  'needs_reauth', 'server_not_connected', 'selection_required', 'server_not_found', 'server_unavailable',
  'not_in_manifest', 'blocked_by_policy', 'approval_required', 'tool_error', 'bad_request', 'cancelled',
  'response_too_large', 'rate_limited', 'upstream_error', 'not_granted', 'capability_disabled', 'capability_removed',
  'transform_error', 'held_export', 'consent_required', 'user_changed',
];

// The same queries give the same text, whatever the order of their keys: the identity of a query, and of a watch
export function stableKey(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableKey(item === undefined ? null : item)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((key) => value[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${stableKey(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

// A rejection of the capability, as an object { code, message, retryable? }, whatever it was thrown as
export function mcpError(error) {
  if (error && typeof error === 'object' && typeof error.code === 'string') {
    return error;
  }
  return { code: 'unknown', message: String(error?.message || error || '') };
}

// The answers of a result of the tool: its structuredContent, else its payload (the first text block read as JSON)
export function readAnswers(result) {
  let payload = result?.structuredContent ?? result?.payload;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    }
    catch {
      payload = null;
    }
  }
  if (!payload || typeof payload.answers !== 'object' || payload.answers === null || Array.isArray(payload.answers)) {
    throw Object.assign(new Error('The answer of the tool has no answers: is it run_queries?'), { code: 'transform_error' });
  }
  return payload.answers;
}

const iso = (time) => (Number.isFinite(time) ? new Date(time).toISOString() : undefined);

// The connector that answers `tool`, from what `mcp.listTools()` gives: { servers: [{ server, kind, authStatus,
// tools: [{ name, description }] }] }. The first one whose tools include it; Claude's own servers of the artifact
// (kind "artifact") never. null when none does.
export function findServer(list, tool = TOOL) {
  const servers = Array.isArray(list?.servers) ? list.servers : Array.isArray(list) ? list : [];
  for (const entry of servers) {
    if (!entry || entry.kind === 'artifact' || typeof entry.server !== 'string' || !entry.server) {
      continue;
    }
    const tools = Array.isArray(entry.tools) ? entry.tools : [];
    if (tools.some((item) => (typeof item === 'string' ? item : item?.name) === tool)) {
      return entry.server;
    }
  }
  return null;
}

// A promise that settles with `fallback` (a value, or an error to throw) when `promise` takes longer than `ms`
function deadline(win, promise, ms, fallback) {
  let timer;
  const expired = new Promise((resolve, reject) => {
    timer = win.setTimeout(() => (fallback instanceof Error || fallback?.code ? reject(fallback) : resolve(fallback)), ms);
  });
  return Promise.race([promise, expired]).finally(() => win.clearTimeout(timer));
}


// The connector of a page of Claude: the server is the first connector whose tools include run_queries (findServer).
// options: { win, lang (of the texts), batchWindowMs, maxQueriesPerRequest, maxWatches, onStatus, useTimeoutMs,
// listTimeoutMs }
export function createClaudeMcpConnector(options = {}) {
  const win = options.win || globalThis.window;
  const batchWindowMs = options.batchWindowMs ?? BATCH_WINDOW_MS;
  const maxQueries = options.maxQueriesPerRequest || MAX_QUERIES_PER_REQUEST;
  const maxWatches = options.maxWatches || MAX_WATCHES;
  const useTimeoutMs = options.useTimeoutMs ?? USE_TIMEOUT_MS;
  const listTimeoutMs = options.listTimeoutMs ?? LIST_TIMEOUT_MS;
  const tool = () => TOOL;
  let detected = null;        // the server listTools() gave
  let detection = null;       // its promise
  let detectionError = null;
  const server = () => detected || '';
  const text = (key, params = {}) => msg(key, { server: server(), tool: TOOL, ...params }, options.lang);

  const latest = new Map();   // options.key (one per component) -> caller
  const current = new Map();  // options.key -> the query it shows
  const pinned = new Set();   // the queries asked without a key (the values of a filter)
  const index = new Map();    // query -> the watch that holds it
  const watches = new Set();
  let waiting = [];
  let timer = null;
  let rerender = null;
  let used = 0;
  let mcpPromise = null;
  let mcp;                    // undefined: not asked yet or on its way; null: not available here
  let status = null;
  const loadedAt = clock();
  let figureShown = false;
  const report = (type, fields) => emitEvent((detail) => win.document?.dispatchEvent(new CustomEvent('bic:event', { detail })), null, type, fields);

  // --- the capability ---

  function getMcp() {
    if (!mcpPromise) {
      update();
      mcpPromise = deadline(win, Promise.resolve().then(() => (typeof win.claude?.use === 'function' ? win.claude.use('mcp') : null)), useTimeoutMs, null)
        .catch(() => null)
        .then((capability) => {
          mcp = capability || null;
          update();
          return mcp;
        });
    }
    return mcpPromise;
  }

  // The server of the queries: the first connector that answers the tool. Rejects
  // with { code, message } when none does, or when listTools() fails.
  function getServer(capability) {
    if (detected) {
      return Promise.resolve(detected);
    }
    if (!detection) {
      detectionError = null;
      const timeout = { code: 'server_unavailable', message: 'listTools did not answer', retryable: true };
      detection = deadline(win, Promise.resolve().then(() => capability.listTools()), listTimeoutMs, timeout)
        .then((list) => {
          const found = findServer(list, tool());
          if (!found) {
            throw { code: 'no_server', message: '' };
          }
          detected = found;
          return found;
        })
        .catch((error) => {
          detectionError = mcpError(error);
          detection = null;  // asked again by the next queries, or "Retry"
          update();
          throw detectionError;
        });
      update();
    }
    return detection;
  }

  // --- the answers ---

  // The answer goes on with its contract, which window.dashboard checks
  function settle(caller, { contract, columns, rows = [], meta = {}, error, capabilities } = {}) {
    if (caller.done) {
      return;
    }
    caller.done = true;
    win.clearTimeout(caller.timer);
    if (error) {
      report('query_refused', { ...describeQuery(caller.spec), refused_by: 'server', error: String(error).slice(0, 500), duration_ms: since(caller.started) });
    }
    else {
      report('query', { ...describeQuery(caller.spec), row_count: Array.isArray(rows) ? rows.length : 0, duration_ms: since(caller.started) });
      if (!figureShown && !capabilities) {
        figureShown = true;
        report('first_figure', { duration_ms: since(loadedAt) });
      }
    }
    if (latest.get(caller.key) === caller) {
      latest.delete(caller.key);
    }
    if (error) {
      caller.reject(new Error(String(error)));
    }
    else if (capabilities) {
      caller.resolve({ contract, capabilities });
    }
    else {
      // columns as the server wrote them: window.dashboard refuses an answer without, with what to write
      caller.resolve({ contract, ...(columns === undefined ? {} : { columns }), rows: Array.isArray(rows) ? rows : [], meta: meta || {} });
    }
  }

  // A caller gets what its watch holds: the answer to its query, the error of the watch, or it waits
  function serve(caller, watch) {
    if (caller.done) {
      return;
    }
    watch.used = ++used;
    if (watch.answers) {
      const answer = watch.answers[watch.ids.get(caller.specKey)];
      if (!answer || typeof answer !== 'object') {
        settle(caller, { error: 'No answer from the server for this query' });
      }
      else if (answer.error) {
        settle(caller, { error: answer.error });
      }
      else {
        const meta = answer.meta && typeof answer.meta === 'object' ? answer.meta : {};
        const stored = iso(watch.storedAt);
        settle(caller, { ...answer, meta: { ...meta, ...(meta.computed_at || !stored ? {} : { computed_at: stored }), ...(stored ? { stored_at: stored } : {}) } });
      }
    }
    else if (watch.error) {
      settle(caller, { error: errorText(watch.error) });
    }
    else {
      watch.callers.add(caller);
      if (!caller.timer) {
        caller.timer = win.setTimeout(() => {
          watch.missed = true;  // its answer, when it comes, draws the components again
          settle(caller, { error: msg('error.timeout', { seconds: formatValue(caller.timeoutMs / 1000) }, options.lang) });
        }, caller.timeoutMs);
      }
    }
  }

  // The text of an error, for the person: its own, or the message of the server
  function errorText(error) {
    const params = { message: String(error.message || '').slice(0, 300) };
    const own = text(`mcp.${error.code}`, params);
    if (own !== `mcp.${error.code}`) {
      return own;
    }
    // listTools() failed: what the page cannot say of a server it does not know
    return server() ? text('mcp.unknown', params) : text('mcp.no_server', params);
  }

  const inUse = (watch) => Array.from(watch.ids.keys()).some((key) => pinned.has(key) || Array.from(current.values()).includes(key));

  // The components ask again, and are answered from the watches
  function redraw() {
    if (!rerender) {
      rerender = win.setTimeout(() => {
        rerender = null;
        emit('variables');
      }, 0);
    }
  }

  function onWatch(watch, event) {
    if (watch.closed) {
      return;
    }
    if (event?.type === 'data') {
      let answers;
      try {
        answers = readAnswers(event.result);
      }
      catch (error) {
        onWatch(watch, { type: 'error', error: mcpError(error) });
        return;
      }
      // The time each answer was computed changes at every call: only new figures draw the components again
      const figures = stableKey(Object.fromEntries(Object.entries(answers).map(([id, answer]) => [id, answer && typeof answer === 'object' ? { ...answer, meta: { ...answer.meta, computed_at: undefined } } : answer])));
      // New figures, or figures after an error or a timeout the components showed
      const redrawn = (watch.answers && figures !== watch.figures) || Boolean(watch.error) || watch.missed;
      watch.missed = false;
      watch.answers = answers;
      watch.figures = figures;
      watch.error = null;
      watch.storedAt = Number.isFinite(event.result?.cache?.storedAt) ? event.result.cache.storedAt : Date.now();
      watch.revalidating = Boolean(event.result?.cache?.revalidating);
      watch.computedAt = Object.values(answers).map((answer) => answer?.meta?.computed_at).filter((time) => typeof time === 'string').sort().at(-1) || iso(watch.storedAt);
      flushCallers(watch);
      if (redrawn && inUse(watch)) {
        redraw();
      }
    }
    else if (event?.type === 'error') {
      const error = mcpError(event.error);
      const refused = REFUSALS.has(error.code);
      const hadFigures = Boolean(watch.answers);
      watch.error = error;
      if (refused) {
        watch.answers = null;
        watch.figures = null;
      }
      flushCallers(watch);
      if (refused && hadFigures && inUse(watch)) {
        redraw();
      }
    }
    update();
  }

  function flushCallers(watch) {
    const callers = Array.from(watch.callers);
    watch.callers.clear();
    callers.forEach((caller) => serve(caller, watch));
  }

  function close(watch) {
    watch.closed = true;
    watches.delete(watch);
    for (const key of watch.ids.keys()) {
      if (index.get(key) === watch) {
        index.delete(key);
        pinned.delete(key);
      }
    }
    try {
      watch.unsubscribe?.();
    }
    catch {
      // already closed by Claude
    }
    // Callers still waiting go to the next batch
    const callers = Array.from(watch.callers).filter((caller) => !caller.done);
    watch.callers.clear();
    if (callers.length) {
      callers.forEach((caller) => {
        win.clearTimeout(caller.timer);
        caller.timer = null;
      });
      waiting.push(...callers);
      timer ||= win.setTimeout(flush, batchWindowMs);
    }
  }

  // Room for a new watch: those no component uses are closed, then the oldest
  function makeRoom() {
    for (const watch of Array.from(watches)) {
      if (!watch.callers.size && !inUse(watch)) {
        close(watch);
      }
    }
    while (watches.size >= maxWatches) {
      close(Array.from(watches).sort((a, b) => a.used - b.used)[0]);
    }
  }

  function open(capability, keys, callersOf) {
    makeRoom();
    const queries = {};
    const ids = new Map();
    keys.forEach((key, position) => {
      ids.set(key, `q${position + 1}`);
      queries[`q${position + 1}`] = callersOf.get(key)[0].spec;
    });
    const input = { queries };
    const watch = { input, ids, callers: new Set(), answers: null, error: null, used: ++used };
    watches.add(watch);
    keys.forEach((key) => index.set(key, watch));
    keys.forEach((key) => callersOf.get(key).forEach((caller) => serve(caller, watch)));
    try {
      const unsubscribe = capability.watchTool(server(), tool(), input, (event) => onWatch(watch, event), cacheOptions(true));
      if (watch.closed) {
        unsubscribe?.();
      }
      else {
        watch.unsubscribe = unsubscribe;
      }
    }
    catch (error) {
      onWatch(watch, { type: 'error', error: mcpError(error) });
    }
  }

  function cacheOptions(watching) {
    return { cache: { staleTime: STALE_TIME_MS, gcTime: GC_TIME_MS } };
  }

  async function flush() {
    timer = null;
    const callers = waiting.filter((caller) => !caller.done);
    waiting = [];
    if (!callers.length) {
      return;
    }
    const capability = await getMcp();
    if (!capability) {
      callers.forEach((caller) => settle(caller, { error: text('mcp.unavailable') }));
      return;
    }
    try {
      await getServer(capability);
    }
    catch (error) {
      callers.forEach((caller) => settle(caller, { error: errorText(mcpError(error)) }));
      return;
    }
    // A watch opened meanwhile may hold some of them
    const callersOf = new Map();
    for (const caller of callers) {
      const watch = index.get(caller.specKey);
      if (caller.done) {
        continue;
      }
      if (watch) {
        serve(caller, watch);
      }
      else if (callersOf.has(caller.specKey)) {
        callersOf.get(caller.specKey).push(caller);
      }
      else {
        callersOf.set(caller.specKey, [caller]);
      }
    }
    const keys = Array.from(callersOf.keys()).sort();
    for (let start = 0; start < keys.length; start += maxQueries) {
      open(capability, keys.slice(start, start + maxQueries), callersOf);
    }
    update();
  }

  function query(spec, { timeoutMs = 30000, key } = {}) {
    return new Promise((resolve, reject) => {
      if (typeof spec === 'string') {
        // A query the server defines, by its name: it gets the selection of the page
        const filters = dashboard.filters.getAll();
        spec = { contract: CONTRACT, mode: 'named', name: spec, filters: Object.keys(filters).length ? filters : null, date_range: dashboard.filters.getDateRange() };
      }
      // A query on a <source-view> of the page leaves with its SQL, which the server checks at each run
      spec = pageViews.attach(spec);
      const caller = { spec, specKey: stableKey(spec), resolve, reject, key, timeoutMs, started: clock() };
      if (key !== undefined) {
        const previous = latest.get(key);
        if (previous && !previous.done) {
          previous.done = true;
          win.clearTimeout(previous.timer);
          previous.reject(Object.assign(new Error('Replaced by a newer query'), { name: 'AbortError' }));
        }
        latest.set(key, caller);
        current.set(key, caller.specKey);
      }
      else {
        pinned.add(caller.specKey);
      }
      if (mcp === null) {
        settle(caller, { error: text('mcp.unavailable') });
        return;
      }
      const watch = index.get(caller.specKey);
      if (watch) {
        serve(caller, watch);
        update();
        return;
      }
      waiting.push(caller);
      // Fixed window, opened by the first query and never restarted
      timer ||= win.setTimeout(flush, batchWindowMs);
    });
  }

  // --- what the person sees and can do ---

  function compute() {
    if (mcp === undefined) {
      return { state: 'connecting', message: text('mcp.connecting') };
    }
    if (mcp === null) {
      return { state: 'unavailable', code: 'unavailable', message: text('mcp.unavailable') };
    }
    if (!server()) {
      if (detectionError) {
        // A connector added or allowed meanwhile is found by "Retry"
        return { state: 'error', code: detectionError.code, message: errorText(detectionError), action: 'retry' };
      }
      return detection ? { state: 'connecting', message: text('mcp.connecting') } : { state: 'ready' };
    }
    const shown = Array.from(watches).filter(inUse);
    const failed = shown.filter((watch) => watch.error);
    // The one the person can act on first: an approval, then a refusal, then the others
    const rank = (watch) => (APPROVALS.has(watch.error.code) ? 0 : REFUSALS.has(watch.error.code) ? 1 : 2);
    const error = failed.sort((a, b) => rank(a) - rank(b))[0]?.error;
    const stored = shown.map((watch) => watch.storedAt).filter(Number.isFinite);
    const computed = shown.map((watch) => watch.computedAt).filter(Boolean).sort();
    const times = { ...(stored.length ? { storedAt: Math.max(...stored) } : {}), ...(computed.length ? { computedAt: computed.at(-1) } : {}) };
    if (error) {
      const message = errorText(error);
      const action = APPROVALS.has(error.code) ? 'allow' : (error.retryable || !FINAL.has(error.code)) ? 'retry' : null;
      const kept = !REFUSALS.has(error.code) && failed.some((watch) => watch.answers);
      return { state: 'error', code: error.code, message, ...(action ? { action } : {}), ...(kept ? { kept: true } : {}), ...times };
    }
    if (shown.some((watch) => !watch.answers)) {
      return { state: 'loading', ...times };
    }
    return { state: 'ready', ...(shown.some((watch) => watch.revalidating) ? { revalidating: true } : {}), ...times };
  }

  function update() {
    const next = compute();
    if (stableKey(next) !== stableKey(status)) {
      status = next;
      options.onStatus?.(status);
    }
  }

  // The figures asked again: Claude forgets what it kept, the watches that failed are opened again
  async function refresh() {
    const capability = await (mcpPromise || getMcp());
    detectionError = null;
    for (const watch of Array.from(watches)) {
      if (watch.error && !watch.answers) {
        close(watch);
      }
    }
    try {
      if (server()) {
        await capability?.invalidate?.(server(), tool());
      }
    }
    catch {
      // nothing kept
    }
    update();
    emit('variables');
  }

  // "Allow": one call, which opens the request for approval. Its answer goes to the watch, the other watches that
  // waited for it are opened again.
  async function approve() {
    const capability = await (mcpPromise || getMcp());
    const blocked = Array.from(watches).filter((watch) => watch.error && APPROVALS.has(watch.error.code));
    if (!capability || !blocked.length) {
      return false;
    }
    const [first, ...others] = blocked.sort((a, b) => Number(inUse(b)) - Number(inUse(a)));
    try {
      const result = await capability.callTool(server(), tool(), first.input, cacheOptions(false));
      onWatch(first, { type: 'data', result });
    }
    catch (error) {
      onWatch(first, { type: 'error', error: mcpError(error) });
      return false;
    }
    others.forEach(close);
    update();
    emit('variables');
    return true;
  }

  const pageViews = createPageViews(() => emit('variables'));
  const { dashboard, emit } = createDashboard({
    query,
    ready: () => {
      report('ready', { duration_ms: since(loadedAt) });
      win.document?.dispatchEvent(new CustomEvent('dashboard-rendered'));
    },
    download: (file) => saveFile(file, win.document),
    open: (url) => { win.open(url, '_blank', 'noopener,noreferrer'); },
    // <source-view>: kept here, sent with the queries on its name
    registerSource: (source) => {
      if (!pageViews.register(source) && typeof source?.sql !== 'string') {
        console.warn('registerSource is ignored by this connector: <source-table> installs its own (DuckDB-WASM).');
      }
    },
  });
  Object.assign(dashboard, { refresh, approve });
  Object.defineProperties(dashboard, {
    status: { get: () => status || compute() },
    server: { get: () => server() || null },
    watchCount: { get: () => watches.size },
  });
  return dashboard;
}


// A page of Claude: `window.claude.use` exists (an artifact of claude.ai), and it is not a frame of embedDashboard
export function inClaude(win = globalThis.window) {
  return typeof win?.claude?.use === 'function' && win.document?.querySelector?.('meta[name="bi-components"]')?.content !== 'embedded';
}

const BAR_CSS = `
  :host { display: block; }
  :host([hidden]) { display: none; }
  .status { display: flex; flex-wrap: wrap; align-items: center; gap: .5em 1em; padding: .5em .75em; font: inherit; font-size: .875em;
    color: var(--bic-fg, CanvasText); background: var(--bic-bg, Canvas); border: 1px solid var(--bic-border, #e3e0d5); border-radius: var(--bic-radius, .25rem); }
  :host([data-state="error"]) .message { color: var(--bic-error, #c62a1f); }
  button { font: inherit; padding: .25em .9em; min-height: 2.25em; border-radius: var(--bic-radius, .25rem); cursor: pointer;
    border: 1px solid var(--bic-primary, #0e7490); background: var(--bic-primary, #0e7490); color: var(--bic-bg, #fff); }
  button:focus-visible { outline: 2px solid var(--bic-primary, #0e7490); outline-offset: 2px; }
  button[hidden] { display: none; }
`;
// A connection that takes this long is said
const CONNECTING_DELAY_MS = 1500;

// The connector, as `window.dashboard`, and what the viewer sees of it: a bar at the start of the body, hidden while
// all is well (a plain <div data-bic-claude-status>, not a tag of the library). Its texts are in the language of the
// page. Returns the dashboard; `dashboard.statusBar` is the bar.
export function installClaude(win = globalThis.window) {
  const doc = win.document;
  const bar = doc.createElement('div');
  bar.setAttribute('data-bic-claude-status', '');
  bar.hidden = true;
  const root = bar.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${BAR_CSS}</style><div class="status" part="status" role="status" aria-live="polite"><span class="message" part="message"></span><button type="button" part="action" hidden></button></div>`;
  const button = root.querySelector('button');
  let connecting = null;
  let dashboard;

  function show(status) {
    win.clearTimeout(connecting);
    bar.dataset.state = status.state;
    if (status.state === 'connecting') {
      connecting = win.setTimeout(() => dashboard?.status?.state === 'connecting' && show({ ...status, state: 'slow' }), CONNECTING_DELAY_MS);
    }
    bar.hidden = !['error', 'unavailable', 'slow'].includes(status.state);
    root.querySelector('.message').textContent = bar.hidden ? '' : status.message || '';
    button.hidden = !status.action;
    if (status.action) {
      bar.dataset.action = status.action;
      button.textContent = msg(status.action === 'allow' ? 'mcp.allow' : 'mcp.retry', {}, doc.documentElement);
    }
    else {
      delete bar.dataset.action;
    }
    if (status.state !== 'slow') {
      doc.dispatchEvent(new CustomEvent('bic:claude-mcp', { detail: status }));
    }
  }

  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await (bar.dataset.action === 'allow' ? dashboard.approve() : dashboard.refresh());
    }
    finally {
      button.disabled = false;
    }
  });
  doc.body.prepend(bar);
  dashboard = createClaudeMcpConnector({ win, lang: doc.documentElement, onStatus: show });
  dashboard.statusBar = bar;
  installDashboard(dashboard, win);
  return dashboard;
}
