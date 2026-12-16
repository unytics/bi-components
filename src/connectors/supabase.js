// Supabase (Postgres behind PostgREST) answering the components straight from the browser, with the rights of
// the signed-in user: a static page, no backend of yours between the page and the database.
//
//   <source-supabase url="https://<project>.supabase.co" anon-key="sb_publishable_..."></source-supabase>
//   <script src=".../bi-components.js" defer></script>
//
// - The browser never sends SQL. Each query of the components becomes simple queries (the layer of the engines,
//   engine_layer.js: comparisons, weeks a year before, histograms, the order are computed here), and each simple
//   query is ONE call of the Postgres function bi.bi_query(spec jsonb): names of measures and dimensions, a time
//   grain, a period, filters, params, an order, a limit. sql/supabase/install.sql defines it.
// - bi.bi_query is `security invoker`: it runs as the caller (`authenticated`, the claims of the user's JWT), so
//   the row-level security policies of your tables decide which rows each user sees. It looks the names up in
//   bi.measures and bi.dimensions, which only you write, and writes values as literals.
// - The JWT of the user: from the page's supabase-js client (the `client` property), from token-url or token,
//   else from the session supabase-js keeps in localStorage (sb-<project>-auth-token). Without one, the call is
//   made as `anon`, which bi.bi_query refuses: the components say "sign in".
//
// Security: nothing here is a security boundary. Postgres is: the grants and policies of your tables, the
// functions of install.sql. See docs/reference/supabase.md, and `npx bi-components check-supabase` for an audit.
import { sanitizeSpec } from './host-bridge.js';
import { createBatchConnector } from './http-api.js';
import { installDashboard } from '../dashboard.js';
import { CONTRACT, checkQueryContract } from '../capabilities.js';
import { COMPARISON_METHODS } from './comparisons.js';
import { answerQuery, asDay } from './engine_layer.js';
import { tokenClaims, tokenFetcher } from './tokens.js';

const QUERY_KEYS = new Set([
  'contract', 'mode', 'measures', 'dimensions', 'attributes', 'date_granularity', 'date_range', 'filters',
  'period_comparison_method', 'sort_by', 'sort_ascending', 'limit', 'params', 'options', 'bins',
]);
const COMPARISONS = Object.keys(COMPARISON_METHODS);  // yoy, mom, prev_period, yoy_364: comparisons.js
// The schema of install.sql: PostgREST calls its functions with the header Content-Profile
const SCHEMA = 'bi';
const MAX_LIMIT = 10000;
const ROW_LIMIT = 50000;  // max_rows of bi.bi_query

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (object, name) => Object.hasOwn(object, name);
const fail = (message) => {
  throw new Error(message);
};

// The REST API of a project: `https://abc.supabase.co` gives `https://abc.supabase.co/rest/v1`. A PostgREST of
// your own: its address, ending with /rest/v1 or not, as you serve it (`rest-path=""` keeps it as it is).
export function supabaseRestUrl(url, restPath = '/rest/v1') {
  const base = String(url || '').replace(/\/+$/, '');
  return !restPath || base.endsWith(restPath) ? base : `${base}${restPath}`;
}

// The session supabase-js v2 keeps in localStorage, by default under `sb-<project ref>-auth-token`: its
// access_token while it is valid, else null. supabase-js refreshes it while a tab of the app is open.
export function storedSession(storage, key, { now = () => Date.now() / 1000 } = {}) {
  let session = null;
  try {
    session = JSON.parse(storage?.getItem(key) || 'null');
  }
  catch {
    return null;
  }
  session = session?.currentSession || session;  // supabase-js v1 kept { currentSession }
  const token = typeof session?.access_token === 'string' ? session.access_token : null;
  if (!token) {
    return null;
  }
  const expires = typeof session.expires_at === 'number' ? session.expires_at : tokenClaims(token).exp;
  return typeof expires === 'number' && expires <= now() ? null : token;
}

// The default storage key of supabase-js for a project URL: `sb-abc-auth-token` for https://abc.supabase.co.
export function storageKeyOf(url) {
  try {
    return `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
  }
  catch {
    return null;
  }
}

// Calls a function of the schema bi through PostgREST: `transport(name, body, headers)` resolves to the JSON it
// answers, or to `{ error: { code, message, details, hint }, status }` for an error of PostgREST or Postgres.
export function httpTransport(url, { fetch: fetchFn = globalThis.fetch?.bind(globalThis), timeoutMs = 30000, restPath } = {}) {
  const base = supabaseRestUrl(url, restPath);
  return async (name, body, headers) => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const response = await fetchFn(`${base}/rpc/${name}`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
        // The JWT is the credential: no cookie of the page goes to Supabase
        credentials: 'omit',
        signal: controller?.signal,
      });
      const text = await response.text();
      let answer = null;
      try {
        answer = JSON.parse(text);
      }
      catch {
        // not JSON
      }
      if (response.ok && answer !== null) {
        return { result: answer };
      }
      if (isObject(answer) && ('message' in answer || 'code' in answer)) {
        return { error: answer, status: response.status };
      }
      return { error: { message: `Supabase answered ${response.status}: ${text.slice(0, 200)}` }, status: response.status };
    }
    catch (error) {
      throw new Error(error?.name === 'AbortError' ? `Supabase did not answer within ${Math.round(timeoutMs / 1000)} seconds` : `Supabase cannot be reached: ${error?.message || error}`);
    }
    finally {
      clearTimeout(timer);
    }
  };
}

// An error of PostgREST or Postgres, as the components show it.
export function errorMessage(error, { signedIn = true } = {}) {
  const code = String(error?.code || '');
  const message = String(error?.message || 'no message').slice(0, 300);
  if (code === '57014') {
    return 'The query took too long: the database stopped it (statement_timeout). Ask for less: a shorter period, a coarser time, fewer dimensions';
  }
  if (!signedIn && (code === '42501' || code === 'PGRST301' || code === 'PGRST302')) {
    return 'Sign in to see this dashboard: its data is for signed-in users';
  }
  if (code === 'PGRST301' || code === 'PGRST303') {
    return 'The session has expired or is not valid: sign in again';
  }
  if (code === 'PGRST202' || code === 'PGRST106' || code === '42883' || code === '3F000') {
    return `bi.bi_query cannot be called: run sql/supabase/install.sql, and add bi to the exposed schemas of the Data API (${message})`;
  }
  if (code === '42501') {
    return `Not allowed: ${message}`;
  }
  return `Supabase cannot answer this query: ${message}`;
}

// ---------------------------------------------------------------------------------------------- the model

// What the components can ask, from the answer of bi.bi_capabilities(). Pure: no network.
export function supabaseModel(capabilities, { maxLimit = MAX_LIMIT } = {}) {
  if (!isObject(capabilities) || !Array.isArray(capabilities.measures) || !Array.isArray(capabilities.dimensions)) {
    fail('bi.bi_capabilities() gave no measures and dimensions: is install.sql installed?');
  }
  const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const words = (value) => (Array.isArray(value) && value.length ? value.filter((word) => typeof word === 'string') : null);
  const measures = {};
  for (const item of capabilities.measures) {
    measures[item.name] = {
      name: item.name, table: item.table, label: text(item.label), format: text(item.format), description: text(item.description),
      synonyms: words(item.synonyms), parts: isObject(item.parts) ? item.parts : null,
    };
  }
  const dimensions = {};
  for (const item of capabilities.dimensions) {
    // The same name in several tables: one dimension for the components, the table of the measures decides
    dimensions[item.name] ||= { name: item.name, label: text(item.label), description: text(item.description), synonyms: words(item.synonyms), tables: [] };
    dimensions[item.name].tables.push(item.table);
  }
  const params = {};
  for (const [name, item] of Object.entries(isObject(capabilities.params) ? capabilities.params : {})) {
    params[name] = { type: item.type, label: text(item.label), description: text(item.description), table: item.table };
  }
  const timeColumn = capabilities.time_column || 'date';
  const hasTime = (capabilities.tables || []).some((table) => table.time);
  return { measures, dimensions, params, timeColumn, hasTime, maxLimit, rowLimit: capabilities.max_rows || ROW_LIMIT };
}

const pick = (item, keys) => Object.fromEntries(keys.filter((name) => item[name] !== null && item[name] !== undefined).map((name) => [name, item[name]]));

// What the engine answers to { mode: 'capabilities' }: the measures and dimensions of bi.measures, the comparison
// methods of comparisons.js (computed in the browser) when a table has a time column, the params.
export function supabaseCapabilities(model) {
  return {
    modes: ['semantic'],
    comparisons: model.hasTime ? Object.entries(COMPARISON_METHODS).map(([name, label]) => ({ name, label })) : [],
    dictionary: {
      measures: Object.values(model.measures).map((item) => pick(item, ['name', 'label', 'format', 'description', 'synonyms'])),
      dimensions: Object.values(model.dimensions).map((item) => pick(item, ['name', 'label', 'description', 'synonyms'])),
    },
    params: Object.fromEntries(Object.entries(model.params).map(([name, item]) => [name, pick(item, ['type', 'label', 'description'])])),
  };
}

// { measures, dimensions, attributes, synonyms }: what validateDashboard takes as `dictionary`.
export function supabaseDictionary(model) {
  const synonyms = {};
  for (const [name, item] of [...Object.entries(model.measures), ...Object.entries(model.dimensions)]) {
    for (const word of item.synonyms || []) {
      synonyms[word] = name;
    }
  }
  return { measures: Object.keys(model.measures), dimensions: Object.keys(model.dimensions), attributes: [], synonyms };
}

// ---------------------------------------------------------------------------------------------- checking

function sanitizeParams(model, asked) {
  const unknown = Object.keys(asked).filter((name) => !own(model.params, name));
  if (unknown.length) {
    fail(`Unknown params: ${unknown.join(', ').slice(0, 100)}`);
  }
  const clean = {};
  for (const [name, value] of Object.entries(asked)) {
    const kind = model.params[name].type;
    const valid = kind === 'boolean' ? typeof value === 'boolean'
      : kind === 'string' ? typeof value === 'string' && value.length <= 256
        : kind === 'number' && typeof value === 'number' && Number.isFinite(value);
    if (!valid) {
      fail(`Invalid value for param ${name}`);
    }
    if (value !== false) {
      clean[name] = value;
    }
  }
  return clean;
}

// The query, rebuilt and checked against the model: the first line, before Postgres checks it again. Throws an
// Error whose message can be shown. `options`: the options of the page; those named in params are params.
export function checkSupabaseQuery(model, payload, { options = {} } = {}) {
  if (isObject(payload)) {
    checkQueryContract(payload);  // first: a query of another contract may mean anything else
  }
  if (!isObject(payload) || payload.mode !== 'semantic') {
    fail('Only semantic queries are accepted: measures by name (Supabase runs no SQL written in a page)');
  }
  const extra = Object.keys(payload).filter((name) => !QUERY_KEYS.has(name)).sort();
  if (extra.length) {
    fail(`Unexpected fields: ${extra.join(', ').slice(0, 100)}`);
  }
  if (payload.params !== undefined && payload.params !== null && !isObject(payload.params)) {
    fail('params must be an object');
  }
  const allOptions = { ...(isObject(payload.options) ? payload.options : {}), ...(options || {}) };
  const fromOptions = Object.fromEntries(Object.entries(allOptions).filter(([name]) => own(model.params, name)));
  const { options: _, ...rest } = payload;
  const spec = sanitizeSpec({ ...rest, params: { ...fromOptions, ...(payload.params || {}) } }, {
    maxLimit: model.maxLimit, comparisons: COMPARISONS, timeColumn: model.timeColumn, sanitizeParams: (asked) => sanitizeParams(model, asked),
  });
  const known = (names, allowed, label) => {
    const unknown = (names || []).filter((name) => !own(allowed, name));
    if (unknown.length) {
      fail(`Unknown ${label}: ${unknown.join(', ').slice(0, 100)}`);
    }
    return [...(names || [])];
  };
  const measures = known(spec.measures, model.measures, 'measures');
  const dimensions = known(spec.dimensions, model.dimensions, 'dimensions');
  if (spec.attributes?.length) {
    fail(`Unknown attributes: ${spec.attributes.join(', ').slice(0, 100)} (ask for a dimension)`);
  }
  for (const name of Object.keys(spec.filters || {})) {
    if (!own(model.dimensions, name)) {
      fail(`Unknown dimension in filters: ${name.slice(0, 100)}`);
    }
  }
  if ((spec.date_granularity || spec.date_range || spec.period_comparison_method) && !model.hasTime) {
    fail('No table of bi.tables has a time column: no period, no time series');
  }
  return { ...spec, measures, dimensions, attributes: [], filters: spec.filters || {}, params: spec.params || {} };
}

// The layer of the engines reads the model so: names, labels, formats, and how each measure is added up again
const layerOf = (model) => ({
  name: 'Supabase', timeColumn: model.timeColumn, measures: model.measures, dimensions: model.dimensions,
  rowLimit: model.rowLimit, ratioHint: ' (numerator and denominator of bi.measures, with additive = \'sum\')',
});

// A simple query of the layer, as bi.bi_query takes it: its own fields, nothing else.
export function biQuerySpec(simple) {
  const spec = {
    role: simple.role,
    measures: simple.measures,
    dimensions: simple.dimensions,
    date_granularity: simple.date_granularity,
    date_range: simple.date_range,
    filters: simple.filters,
    params: simple.params,
    order: simple.order,
    limit: simple.limit,
  };
  return Object.fromEntries(Object.entries(spec).filter(([, value]) => value !== undefined));
}

// The secret key (sb_secret_...) or the legacy service_role key (a JWT whose role is service_role): keys that skip
// row-level security, refused in a page
export function isSecretKey(key) {
  if (typeof key !== 'string' || !key) {
    return false;
  }
  return key.startsWith('sb_secret_') || (key.split('.').length === 3 && tokenClaims(key).role === 'service_role');
}

// ---------------------------------------------------------------------------------------------- the engine

// The network around the layer: bi.bi_capabilities() read once, each simple query POSTed to bi.bi_query.
//
// - url: the project (`https://abc.supabase.co`), or its REST API.
// - anonKey: the publishable key of the project (sb_publishable_..., or the legacy anon key, a JWT), sent as
//   `apikey`. Public by design: it gives the role anon, which install.sql leaves out. Never the secret key.
// - token: the user's JWT, or a function `({ refresh }) => token` (sync or async): `tokenFetcher(url)`.
// - client: a supabase-js client; its session gives the token (and is refreshed by it).
// - transport: `(name, body, headers) => answer`, to call PostgREST another way (tests).
//
// engine.query(payload, { options }) resolves to { rows, meta } (or { capabilities }), and throws an Error whose
// message can be shown.
export function createSupabaseEngine(settings = {}) {
  const { url, anonKey = null, token = null, client = null, timeoutMs = 30000, fetch: fetchFn, restPath } = settings;
  if (isSecretKey(anonKey)) {
    fail('anon-key is the secret key of the project: it skips row-level security and must never be in a page. Give the publishable key (sb_publishable_...), and rotate the secret key');
  }
  const transport = settings.transport || httpTransport(url, { fetch: fetchFn, timeoutMs, restPath });
  let model = null;
  let reading = null;

  async function userToken(refresh) {
    if (client?.auth) {
      if (refresh && typeof client.auth.refreshSession === 'function') {
        const { data } = await client.auth.refreshSession();
        return data?.session?.access_token || null;
      }
      const { data } = await client.auth.getSession();
      return data?.session?.access_token || null;
    }
    const value = typeof token === 'function' ? await token({ refresh }) : token;
    return value ? String(value).replace(/^Bearer\s+/i, '') : null;
  }

  // One call. A JWT refused (401) is asked again once, when it can be refreshed.
  async function call(name, body) {
    let refresh = false;
    for (;;) {
      const jwt = await userToken(refresh);
      // The functions of install.sql are in the schema bi: PostgREST calls them with this header
      const headers = { 'content-profile': SCHEMA };
      if (anonKey) {
        headers.apikey = anonKey;
      }
      // Only a user's JWT goes in Authorization. Without one, the apikey alone makes the call as anon: the
      // publishable key (sb_publishable_...) is not a JWT, and Supabase refuses it as a Bearer token unless it is
      // the apikey itself; the legacy anon key (a JWT) gives anon the same way.
      if (jwt) {
        headers.authorization = `Bearer ${jwt}`;
      }
      const answer = await transport(name, body, headers);
      if (!answer?.error) {
        return answer.result;
      }
      if (answer.status === 401 && jwt && !refresh && (client || typeof token === 'function')) {
        refresh = true;
        continue;
      }
      throw new Error(errorMessage(answer.error, { signedIn: Boolean(jwt) }));
    }
  }

  async function readModel() {
    if (!model) {
      reading ||= call('bi_capabilities', {}).then((found) => supabaseModel(found, settings)).finally(() => {
        reading = null;
      });
      model = await reading;
    }
    return model;
  }

  // One simple query of the layer -> its rows. Numbers are numbers in Postgres' JSON; the day is "YYYY-MM-DD".
  async function run(current, simple) {
    const answer = await call('bi_query', { spec: biQuerySpec(simple) });
    if (!isObject(answer) || !Array.isArray(answer.rows)) {
      fail('bi.bi_query gave no rows: is install.sql up to date?');
    }
    if (answer.truncated) {
      fail(`More than ${current.rowLimit} rows: ask for fewer (a coarser time, fewer dimensions, a filter)`);
    }
    if (simple.date_granularity) {
      for (const row of answer.rows) {
        row[current.timeColumn] = asDay(row[current.timeColumn]);
      }
    }
    return answer.rows;
  }

  async function query(payload, { options = {} } = {}) {
    if (isObject(payload) && payload.mode === 'capabilities') {
      checkQueryContract(payload);
      return { contract: CONTRACT, capabilities: supabaseCapabilities(await readModel()) };
    }
    const current = await readModel();
    const spec = checkSupabaseQuery(current, payload, { options });
    return answerQuery(spec, layerOf(current), (simple) => run(current, simple));
  }

  return {
    query,
    capabilities: async () => supabaseCapabilities(await readModel()),
    dictionary: async () => supabaseDictionary(await readModel()),
    model: readModel,
    // Reads bi.bi_capabilities() again at the next query: after a change of bi.measures
    refresh() {
      model = null;
    },
  };
}

// ---------------------------------------------------------------------------------------------- the connector

// `window.dashboard` answered by Supabase. settings: { url, anonKey, token, tokenUrl, client, storageKey,
// restPath }, read again when the connector is refreshed. options: { fetch, win, batchWindowMs, transport }
export function createSupabaseConnector(settings, options = {}) {
  const win = options.win || globalThis.window;
  let engine = null;
  const build = () => {
    const { url, tokenUrl, client } = settings;
    if (!url && !options.transport) {
      throw new Error('No address for Supabase: <source-supabase url="https://<project>.supabase.co" anon-key="...">');
    }
    const address = url ? new URL(url, win?.document?.baseURI).href : undefined;
    let token = settings.token || null;
    if (tokenUrl) {
      token = tokenFetcher(tokenUrl, { fetch: options.fetch, base: win?.document?.baseURI, name: 'Supabase' });
    }
    else if (!token && !client) {
      // The session supabase-js keeps for this project, read at each call: a sign-in in the page is seen
      const key = settings.storageKey || storageKeyOf(address);
      token = () => storedSession(win?.localStorage, key);
    }
    engine = createSupabaseEngine({
      url: address, anonKey: settings.anonKey || null, token, client: client || null, restPath: settings.restPath ?? undefined,
      fetch: options.fetch, transport: options.transport,
    });
    return engine;
  };
  const dashboard = createBatchConnector(async (queries) => {
    let current;
    try {
      current = engine || build();
    }
    catch (error) {
      return { answers: Object.fromEntries(Object.keys(queries).map((id) => [id, { error: error.message }])) };
    }
    const pageOptions = dashboard.filters.getOptions();
    const entries = await Promise.all(Object.entries(queries).map(async ([id, spec]) => {
      try {
        return [id, await current.query(spec, { options: pageOptions })];
      }
      catch (error) {
        return [id, { error: error?.message || String(error) }];
      }
    }));
    return { answers: Object.fromEntries(entries) };
  }, { ...options, win, refusedBy: 'supabase', views: false });
  const askAgain = dashboard.refresh;
  // Another url, key, token or client: a new engine (and the capabilities read again), then every component asks again
  dashboard.refresh = () => {
    engine = null;
    askAgain();
  };
  dashboard.supabase = () => engine || build();
  return dashboard;
}


// <source-supabase url="https://<project>.supabase.co" anon-key="sb_publishable_...">
//
// - url: the project, or a PostgREST of your own.
// - anon-key: the publishable key of the project (sb_publishable_..., or the legacy anon key): public, it is the
//   `apikey` of every call. Never the secret key (sb_secret_...), which skips row-level security.
// - token-url: an address of your backend that gives the user's JWT (GET, `{ "token": "..." }`).
// - token: a JWT written in the page (tests, demos).
// - storage-key: where supabase-js keeps the session, when not the default sb-<project>-auth-token.
// - rest-path: the path of the REST API ("/rest/v1"); "" for a PostgREST served at the url itself.
// - client (property only): the supabase-js client of the page: `element.client = supabase`. Its session gives
//   the token; a sign-in or sign-out makes every component ask again.
//
// Changing any of them makes every component ask again. `element.dashboard` is the dashboard it installed.
if (typeof HTMLElement !== 'undefined' && !customElements.get('source-supabase')) {

  class SourceSupabase extends HTMLElement {

    static get observedAttributes() {
      return ['url', 'anon-key', 'token', 'token-url', 'storage-key', 'rest-path'];
    }

    connectedCallback() {
      // A client given before the element was defined hides the accessor of the class: given again
      if (Object.prototype.hasOwnProperty.call(this, 'client')) {
        const value = this.client;
        delete this.client;
        this.client = value;
      }
      if (!this.dashboard || window.dashboard !== this.dashboard) {
        this.dashboard = createSupabaseConnector(this);
        installDashboard(this.dashboard);
      }
    }

    disconnectedCallback() {
      this._unsubscribe?.();
      this._unsubscribe = null;
    }

    attributeChangedCallback(name, before, after) {
      if (before !== after) {
        this.refresh();
      }
    }

    refresh() {
      if (this.dashboard && window.dashboard === this.dashboard) {
        this.dashboard.refresh();
      }
    }

    get client() {
      return this._client;
    }

    set client(value) {
      this._unsubscribe?.();
      this._unsubscribe = null;
      this._client = value;
      // A sign-in, a sign-out, new claims: the rows of another user
      const listening = value?.auth?.onAuthStateChange?.((event) => {
        if (['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) {
          this.refresh();
        }
      });
      const subscription = listening?.data?.subscription;
      this._unsubscribe = subscription ? () => subscription.unsubscribe() : null;
      this.refresh();
    }

    get url() {
      return this.getAttribute('url');
    }

    set url(value) {
      this.setAttribute('url', value);
    }

    get anonKey() {
      return this.getAttribute('anon-key');
    }

    set anonKey(value) {
      this.setAttribute('anon-key', value);
    }

    get token() {
      return this.getAttribute('token');
    }

    set token(value) {
      this.setAttribute('token', value);
    }

    get tokenUrl() {
      return this.getAttribute('token-url');
    }

    set tokenUrl(value) {
      this.setAttribute('token-url', value);
    }

    get storageKey() {
      return this.getAttribute('storage-key');
    }

    set storageKey(value) {
      this.setAttribute('storage-key', value);
    }

    get restPath() {
      return this.getAttribute('rest-path');
    }

    set restPath(value) {
      this.setAttribute('rest-path', value);
    }

  }

  customElements.define('source-supabase', SourceSupabase);
}
