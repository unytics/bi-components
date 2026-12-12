// Cloudflare Worker in front of unytics.io, deployed by unytics/terraform (cloudflare/bi_components.tf: routes,
// variables, compatibility date) from this file at a commit set there:
// - the Python examples, the Cube of the Cube example and the example applications (the chat of the AI SDK, and the
//   example server: the MCP server and the API of the playground, one service) are forwarded to their Cloud Run
//   service (see APPS), WebSockets included.
//   The path is kept as is: each application is served under its path (BASE_URL_PATH).
// - addresses from before the project was renamed and its site reorganized are redirected for good:
//     /static_bi/...                        -> /bi-components/...
//     /bi-components/docs/...               -> /bi-components/...        (pages used to live under /docs)
//     examples that were renamed            -> their new name
//     the page host.html of the two model-written dashboards -> the index.html of their folder
//     the CopilotKit chat, removed          -> the AI SDK chat
//     the Streamlit playground, offline     -> the playground
//     Cube through your backend, offline    -> the page of the Cube example
//     the React, Vue and Svelte apps        -> the one of their two versions the site runs
// Other pages under /bi-components/examples are passed through to the static site untouched.
//
// Cloudflare never keeps what a Cloud Run service answers. A fetch() from a Worker reads through the cache of the
// Worker's zone, with the zone's cache rules, under the URL of the service (*.run.app), not the unytics.io one: a zone
// rule that caches everything for 2 hours served the answer of /api/config from before a deploy for 2 hours, at some
// edges, whatever the service said (no-cache), and a purge of unytics.io/bi-components did not reach it.
// So every forwarded request bypasses that cache (NO_EDGE_CACHE), and the answers of APIs are sent with
// Cache-Control: no-store (see API_PATHS). The static site keeps the cache rules of the zone.
//
// Only the Worker may call the services: each also answers at its own address (*.run.app). Every forwarded request,
// WebSocket handshakes included, carries the secret ORIGIN_AUTH of the Worker (given by unytics/terraform, the same
// value as the secret of the services) in the header X-Origin-Auth, and the services that check it refuse any request
// without it (docs/examples/server/origin_auth.py, docs/examples/ai-sdk/proxy.ts, the Streamlit app). A value of that
// header sent by the client is never passed on to them, and the static site never gets the secret.

const SITE = '/bi-components';
// Path of each application -> name of the variable holding the URL of its Cloud Run service
const APPS = [
  // The example server (docs/examples/server): one service for the playground's page and API, and the MCP endpoint
  [`${SITE}/examples/playground`, 'SERVER_ORIGIN'],
  // The Streamlit example (docs/examples/streamlit); its service and its variable keep the names of streamlit-basic
  [`${SITE}/examples/streamlit`, 'STREAMLIT_BASIC_ORIGIN'],
  // the REST API of Cube (docs/examples/cube), which the page examples/cube/ calls from the browser
  [`${SITE}/examples/cube-api`, 'CUBE_ORIGIN'],
  // The example applications (.github/workflows/deploy-example-apps.yml), under the page of their example, which
  // stays on the static site: examples/ai-sdk/ is the page, examples/ai-sdk/live/ the app
  [`${SITE}/examples/ai-sdk/live`, 'AI_SDK_ORIGIN'],
  [`${SITE}/examples/mcp-app/mcp`, 'SERVER_ORIGIN'],           // the MCP endpoint, for Claude or another client
];
// Never kept at the edge, whatever the cache rules of the zone say (a negative TTL means "do not cache"; it takes
// precedence over cache rules since compatibility date 2025-04-02, set in unytics/terraform)
export const NO_EDGE_CACHE = { cacheEverything: false, cacheTtlByStatus: { '100-599': -1 } };
// Paths, under an application, whose answers change at every deploy or every call: the API of the playground, the
// internal endpoints of Streamlit (health, host configuration, its WebSocket), the whole of Cube's REST API, and of
// the example applications: the routes of the chat (api/) and the MCP endpoint. Browsers must not keep them either.
const API_PATHS = ['/api', '/_stcore'];
const API_APPS = [`${SITE}/examples/cube-api`, `${SITE}/examples/mcp-app/mcp`];
const MOVED = [
  ['/static_bi', SITE],
  [`${SITE}/docs`, SITE],
  // The Streamlit example was streamlit-basic: its former address leads to it
  [`${SITE}/examples/streamlit-basic`, `${SITE}/examples/streamlit`],
  [`${SITE}/examples/01-duckdb-wasm-standalone`, `${SITE}/examples/sales-dashboard`],
  [`${SITE}/examples/02-iframe-semantic-playground`, `${SITE}/examples/sandbox-semantic-layer`],
  [`${SITE}/examples/03-iframe-duckdb-host-worker`, `${SITE}/examples/sandbox-direct-queries`],
  // The two model-written dashboards: their page was host.html, it is now the index.html of their folder. After the
  // two rules above, so that an address of before them goes there in the same hop.
  [`${SITE}/examples/sandbox-semantic-layer/host.html`, `${SITE}/examples/sandbox-semantic-layer/`],
  [`${SITE}/examples/sandbox-direct-queries/host.html`, `${SITE}/examples/sandbox-direct-queries/`],
  // examples that were removed lead to the list of examples
  [`${SITE}/examples/gcp_release_notes`, `${SITE}/examples`],
  [`${SITE}/examples/gcp-release-notes`, `${SITE}/examples`],
  // GitHub stars is now a section of Data from any API, the page of Conference proposals. Its page,
  // examples/github-stars/, is left to mkdocs-redirects (mkdocs.yml), which leads to the section itself.
  [`${SITE}/examples/github_stars`, `${SITE}/examples/conference-proposals`],
  [`${SITE}/examples/conference_hall/forward_data_conference`, `${SITE}/examples/conference-proposals`],
  // the CopilotKit chat was removed (in the history, see CHANGELOG.md): its app leads to the same chat on the AI SDK.
  // Its page, examples/copilotkit/, is redirected by mkdocs-redirects (mkdocs.yml).
  [`${SITE}/examples/copilotkit/live`, `${SITE}/examples/ai-sdk/live`],
  // The prototype of a conversation that keeps its figures (a static page, its server simulated) became the
  // playground: its thread, its panel and its tools are those of the MCP server
  [`${SITE}/examples/conversation-artifacts`, `${SITE}/examples/playground`],
  // Two services that showed an example a second time are no longer online (their code stays in the repository):
  // the playground served by Streamlit leads to the playground, and Cube through your backend, page and app, to the
  // page of the Cube example, which describes it (mkdocs-redirects also redirects the page, for other hosts).
  [`${SITE}/examples/playground-streamlit`, `${SITE}/examples/playground`],
  [`${SITE}/examples/cube-backend/app`, `${SITE}/examples/cube`],
  [`${SITE}/examples/cube-backend`, `${SITE}/examples/cube`],
  // The React, Vue and Svelte apps were split in two, one source each for static and sandbox (docs/examples/react-static,
  // react-sandbox...). The site runs one version of each: React in its sandbox, Vue and Svelte static. The old app,
  // which had both (examples/react/#sandbox, examples/svelte/sandbox/), leads to it. The sandbox route of Svelte goes
  // first: the next rule would make it examples/svelte-static/sandbox.
  [`${SITE}/examples/react`, `${SITE}/examples/react-sandbox`],
  [`${SITE}/examples/vue`, `${SITE}/examples/vue-static`],
  [`${SITE}/examples/svelte/sandbox`, `${SITE}/examples/svelte-static`],
  [`${SITE}/examples/svelte`, `${SITE}/examples/svelte-static`],
];

export const ORIGIN_AUTH_HEADER = 'X-Origin-Auth';

const under = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`);

// Where a path lives today (the rules chain: /static_bi/docs/examples/streamlit/ goes straight to /bi-components/examples/streamlit/)
export function currentPath(path) {
  for (const [from, to] of MOVED) {
    if (under(path, from)) {
      path = to + path.slice(from.length);
    }
  }
  return path;
}

export function isApi(path, prefix) {
  return API_APPS.includes(prefix) || API_PATHS.some((api) => under(path, prefix + api));
}

async function forward(request, target, api, secret) {
  const forwarded = new Request(target, request);
  forwarded.headers.delete(ORIGIN_AUTH_HEADER);
  if (secret) {
    forwarded.headers.set(ORIGIN_AUTH_HEADER, secret);
  }
  const response = await fetch(forwarded, { cf: NO_EDGE_CACHE });
  // A WebSocket handshake (101) is passed on as is: its headers cannot be rewritten
  if (!api || response.status === 101 || response.webSocket) {
    return response;
  }
  const answer = new Response(response.body, response);
  answer.headers.set('Cache-Control', 'no-store');
  answer.headers.delete('Expires');
  return answer;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const path = currentPath(url.pathname);
    if (path !== url.pathname) {
      url.pathname = path;
      return Response.redirect(url.toString(), 301);
    }

    for (const [prefix, variable] of APPS) {
      if (under(url.pathname, prefix)) {
        if (!env[variable]) {
          return new Response('This application is not configured', { status: 503 });
        }
        const target = new URL(url.pathname + url.search, env[variable]);
        return forward(request, target, isApi(url.pathname, prefix), env.ORIGIN_AUTH);
      }
    }

    return fetch(request);  // any other page the routes cover: served by the static site, untouched
  },
};
