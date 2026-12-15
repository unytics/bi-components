// The interface of the playground: the chat kit of BI Components (createChat of bi-components-chat.js: the thread,
// the composer, the calls of the model, the frozen visuals, the panel of the live dashboards), with what is the
// playground's own around it: the sidebar and its recents, the account menu (who is signed in, who is looking),
// Settings (the metrics engine, the theme, the destinations), "How it works" (with what the model is given, from the
// server), the recorded conversations, Cube asked from this page.
//
// As in Claude: each visual of an answer (a result of show_dashboard) is a sandboxed frame of its own, its figures
// frozen in it (mountVisual); a live dashboard (a result of save_artifact) is in the panel (mountArtifactPanel), its
// queries sent to the server (api/queries) with the rights of the viewer, by the engine they chose, one request per
// query. Dashboard HTML never goes in this page: only in <iframe sandbox="allow-scripts">, created by embedDashboard.
//
// Served by docs/examples/server (playground.py): GET api/config once, POST api/queries for each query of the panel,
// POST api/ask for a question, GET api/artifacts/{id} for a dashboard opened by its address (?artifact=...),
// GET api/model-input for "How it works", GET and POST api/artifacts/{id}/schedule for "Schedule", POST
// api/artifacts/{id}/send for its "Send now" (sending.py), api/me/... for the account (account_api.py).
//
// The demo is open: no account to read the recorded conversations and their dashboards. Asking the model, Send now
// and Schedule need one: they open a sign-in dialog, then go on (playground_account.js, appended to this module).
//
// The library renders and never sends: the tabs of the outputs show them. The server renders them again with the
// Python package and sends them, on a schedule or at once ("Send now", which goes through the same code).
//
// One engine is not on the server: Cube. With it, this page answers the queries of the panel itself, as a Host with
// DuckDB-WASM does: each query of the frame, checked by embedDashboard, goes to Cube with the token of the viewer
// (createCubeEngine of bi-components/cube). The frame keeps no network access and never sees a token.
import { createChat, escapeHtml } from "__BI_COMPONENTS_CHAT__";

// The Cube engine of BI Components (src/connectors/cube.js), loaded when Cube is first chosen
const CUBE_MODULE = "__BI_COMPONENTS_CUBE__";

// What every dashboard gets besides BI Components, layout.css and Inter (`resources` of embedDashboard)
const RESOURCES = __RESOURCES__;

const ICONS = {
  sidebar: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  book: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  sparkles: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
  code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  external: '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
  chevrons: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
};
const icon = (name, size = 16, stroke = 1.75) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
ICONS.user = '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>';
ICONS.send = '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>';
ICONS.settings = '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>';
ICONS.shield = '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>';
ICONS.trash = '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>';
ICONS.pencil = '<path d="M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>';
ICONS.more = '<circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/><circle cx="5" cy="12" r="1.5"/>';
ICONS.logout = '<path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>';
const narrow = () => window.matchMedia("(max-width: 920px)").matches;

// The GitHub mark, for the link to the source
const SOURCE_MARK = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';

// The diagram of "How it works" (docs/assets/diagrams/playground.svg), with the model of this server
function howDiagram(model) {
  return `<svg xmlns="http://www.w3.org/2000/svg" class="dg pg-how-diagram" viewBox="0 0 340 600" role="img" aria-label="You ask a question: the FastAPI server (sign-in, quotas) runs ${escapeHtml(model)}, which calls the tools of the MCP server in memory; the tools ask the engine. In the thread, the figures are frozen; in the panel, a saved dashboard asks the FastAPI server, which asks the engine with your rights.">
<defs><marker id="pg-how-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="dg-head" d="M0,0L10,5L0,10z"/></marker><marker id="pg-how-b" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="dg-head dg-back" d="M0,0L10,5L0,10z"/></marker></defs>
<rect class="dg-box" x="80" y="8" width="180" height="40" rx="20"/><text class="dg-title" x="170" y="33" text-anchor="middle">You ask a question</text>
<path class="dg-arrow" d="M170 48V76" marker-end="url(#pg-how-a)"/><text class="dg-note dg-mono" x="178" y="68">POST /api/ask</text>
<rect class="dg-box" x="30" y="80" width="280" height="40" rx="10"/><text class="dg-title" x="46" y="105">FastAPI server</text><text class="dg-note" x="294" y="105" text-anchor="end">sign-in, quotas</text>
<path class="dg-arrow" d="M170 120V148" marker-end="url(#pg-how-a)"/><text class="dg-note" x="178" y="140">run_turn</text>
<rect class="dg-box" x="30" y="152" width="280" height="40" rx="10"/><text class="dg-title" x="170" y="177" text-anchor="middle">${escapeHtml(model)}</text>
<path class="dg-arrow" d="M170 192V220" marker-end="url(#pg-how-a)"/><text class="dg-note" x="178" y="212">calls tools, in memory</text>
<rect class="dg-yours" x="1" y="224" width="338" height="124" rx="12"/><text class="dg-title" x="16" y="248">MCP server</text><text class="dg-note" x="16" y="266">the same server Claude reaches at /mcp</text>
<rect class="dg-pill" x="10" y="280" width="186" height="24" rx="12"/><text class="dg-label" x="103" y="296" text-anchor="middle">bi_components_reference</text>
<rect class="dg-pill" x="202" y="280" width="92" height="24" rx="12"/><text class="dg-label" x="248" y="296" text-anchor="middle">query_data</text>
<rect class="dg-pill" x="10" y="312" width="120" height="24" rx="12"/><text class="dg-label" x="70" y="328" text-anchor="middle">show_dashboard</text>
<rect class="dg-pill" x="136" y="312" width="100" height="24" rx="12"/><text class="dg-label" x="186" y="328" text-anchor="middle">save_artifact</text>
<path class="dg-arrow" d="M90 348V380" marker-end="url(#pg-how-a)"/>
<path class="dg-arrow" d="M260 348V380" marker-end="url(#pg-how-a)"/>
<path class="dg-arrow" d="M10 348V552" marker-end="url(#pg-how-a)"/>
<rect class="dg-box" x="22" y="384" width="140" height="56" rx="12"/><text class="dg-title" x="34" y="406">In the thread</text><text class="dg-note" x="34" y="426">frozen figures</text>
<rect class="dg-untrusted" x="180" y="384" width="159" height="56" rx="12"/><text class="dg-title" x="194" y="406">In the panel</text><text class="dg-note" x="194" y="426">a live dashboard</text>
<path class="dg-arrow dg-back" d="M260 440V468" marker-end="url(#pg-how-b)"/><text class="dg-label" x="252" y="460" text-anchor="end">your rights</text>
<rect class="dg-box" x="180" y="472" width="159" height="52" rx="10"/><text class="dg-title" x="194" y="494">FastAPI server</text><text class="dg-note dg-mono" x="194" y="514">POST /api/queries</text>
<path class="dg-arrow dg-back" d="M260 524V552" marker-end="url(#pg-how-b)"/>
<rect class="dg-box" x="1" y="556" width="338" height="40" rx="10"/><text class="dg-title" x="170" y="581" text-anchor="middle">Engine</text>
</svg>`;
}

function skeleton(data) {
  const { links } = data;
  return `
<aside class="pg-nav">
  <div class="pg-nav-top">
    <a class="pg-brand" href="${escapeHtml(links.docs)}" target="_blank" rel="noopener"><img src="${escapeHtml(data.logo)}" alt=""><span>BI Components</span></a>
    <button class="pg-icon-btn" data-action="toggle-nav" title="Close sidebar" aria-label="Close sidebar">${icon("sidebar", 18)}</button>
  </div>
  <button class="pg-nav-item pg-new" data-action="new-chat"><span class="pg-plus">${icon("plus", 14, 2.25)}</span>New chat</button>
  <button class="pg-nav-item" data-action="how-it-works">${icon("sparkles")}How it works</button>
  <div class="pg-recents">
    <section data-slot="mine-section" aria-labelledby="pg-mine-label" hidden><h2 class="pg-label" id="pg-mine-label">Your conversations</h2><div data-slot="mine"></div></section>
    <section aria-labelledby="pg-examples-label"><h2 class="pg-label" id="pg-examples-label">Examples</h2><div data-slot="recents"></div></section>
  </div>
  <div class="pg-menu pg-row-menu" data-slot="row-menu" role="menu" aria-label="Conversation" hidden>
    <button class="pg-menu-item pg-menu-action" role="menuitem" tabindex="-1" data-row="rename">${icon("pencil")}<span>Rename</span></button>
    <button class="pg-menu-item pg-menu-action pg-menu-danger" role="menuitem" tabindex="-1" data-row="delete">${icon("trash")}<span>Delete</span></button>
  </div>
  <div class="pg-account">
    <div class="pg-menu" data-slot="menu" role="menu" aria-label="Account" hidden></div>
    <button class="pg-account-btn" data-action="toggle-menu" aria-haspopup="menu" aria-expanded="false" data-slot="account"></button>
  </div>
</aside>
<div class="pg-chat"></div>
<div class="pg-modal" data-slot="how" data-action="close-modal" hidden>
  <div class="pg-dialog" role="dialog" aria-modal="true" aria-labelledby="pg-how-title">
    <button class="pg-icon-btn pg-close" data-action="close-modal" aria-label="Close">${icon("close", 18)}</button>
    <h2 id="pg-how-title">How this playground works</h2>
    ${howDiagram(data.model ? `Model (${data.model}, or recorded)` : "Model (recorded)")}
    <p>${data.model ? `A model, ${escapeHtml(data.model)},` : "A model"} calls the ${["", "one", "two", "three", "four", "five", "six"][(data.tools || []).length] || "four"} tools of an MCP server${data.mcp_url ? `: the same server Claude can connect to, at <code>${escapeHtml(data.mcp_url)}</code>` : ""}. The examples are recorded; signed in, your questions go to the model${data.model ? " live" : ", once one is connected"}. Everything after the model is real.</p>
    <p>Figures in the thread are frozen. A saved dashboard holds none: it asks again, with the rights of the profile in the account menu.</p>
    <p>Reading needs no account. Asking the model, Send now and Schedule ask you to sign in: you send to yourself only, within a daily quota.</p>
    <details class="pg-model-input" data-slot="model-input">
      <summary>What the model is given</summary>
      <p>Produced by this server, as it is sent with each question: the system prompt, then the tools of the MCP server with their descriptions.</p>
      <div data-slot="model-input-body"><p class="pg-hint">Loading…</p></div>
    </details>
    <p><b>Try it</b></p>
    <ol>
      <li>In the account menu, pick <b>Western Europe</b>: three countries left.</li>
      <li>Open a dashboard, then <b>Code</b>: the HTML the model wrote.</li>
      <li>Open <b>Stress test: a hostile dashboard</b>.</li>
    </ol>
    <div class="pg-dialog-actions">
      <a class="pg-primary" href="${escapeHtml(links.readme)}" target="_blank" rel="noopener">How it is built</a>
      <a class="pg-secondary" href="${escapeHtml(links.docs)}" target="_blank" rel="noopener">Documentation</a>
    </div>
    <p class="pg-how-links"><a href="${escapeHtml(links.source)}" target="_blank" rel="noopener">${SOURCE_MARK}Source on GitHub</a><a href="${escapeHtml(links.guide)}" target="_blank" rel="noopener">Guide: a model in your app</a></p>
  </div>
</div>
<div class="pg-modal" data-slot="form" hidden></div>
<div class="pg-modal" data-slot="modal" data-action="close-modal" hidden>
  <div class="pg-dialog" role="dialog" aria-modal="true" aria-labelledby="pg-dialog-title">
    <button class="pg-icon-btn pg-close" data-action="close-modal" aria-label="Close">${icon("close", 18)}</button>
    <h2 id="pg-dialog-title">This playground is not connected to a model</h2>
    <p>The conversations in the sidebar are <b>recorded examples</b>: no language model is running behind this page, so it cannot answer a new request.</p>
    <p>Everything else is real. The recorded calls go through the tools of the MCP server: the figures of each visual come from query_data, and each dashboard of the panel runs in a sandboxed frame, its figures computed on the server with the rights of the person looking at it.</p>
    <p><b>Connecting a model takes two things</b>: a function that calls it with the tools (How it works shows what it is given), and your own measures in place of this sample data.</p>
    <p>Want this on your company's data?</p>
    <div class="pg-dialog-actions">
      <a class="pg-primary" href="${escapeHtml(data.contact.url)}" target="_blank" rel="noopener">${escapeHtml(data.contact.label)}</a>
      <a class="pg-secondary" href="${escapeHtml(links.readme)}" target="_blank" rel="noopener">How it is built</a>
    </div>
  </div>
</div>`;
}

// What answered the last query, in the note at the bottom of the menu
const BATCH_ENGINES = { "MetricFlow": "MetricFlow and DuckDB", "dbt Semantic Layer": "the dbt Semantic Layer" };

function create(root, data, { api = "api" }) {
  root.innerHTML = skeleton(data);
  const slot = (name) => root.querySelector(`[data-slot="${name}"]`);
  // The recorded ones, and those started here when a model is connected (`live`: their history goes to the model)
  const conversations = [...data.conversations];
  const requested = new URLSearchParams(window.location.search).get("c");
  const opened = conversations.find((conversation) => conversation.id === requested) || conversations[0];
  // The engine a conversation was written for (Cube, the exploration), when this server offers it
  const engineOf = (conversation) => (data.engines || []).some((item) => item.id === conversation.engine && !item.disabled) ? conversation.engine : null;
  // The period a live dashboard opens on: that of the engine (Cube keeps the dates of the file), or that of the server
  const rangeOf = (engine) => (data.engines || []).find((item) => item.id === engine)?.date_range || data.date_range;
  // A dashboard whose period filter has a `default` opens on it, as its outputs are rendered (the default
  // selection): this page gives it no period of its own
  const hasDefaultPeriod = (html) => Boolean(new DOMParser().parseFromString(html || "", "text/html").querySelector("period-filter[default]"));

  const ui = {
    profile: data.profiles[0].id,   // who is looking: sent with every query, applied by Python
    engine: engineOf(opened) || data.engines?.[0]?.id,  // which engine answers: the file of measures, MetricFlow, Cube...
    theme: "light",
  };
  let rpcSeq = 0;
  let liveSeq = 0;
  let periodDefault = false;
  root.dataset.nav = narrow() ? "closed" : "open";

  // Cube, asked by this page: one engine per token (it reads Cube's data model once), so a query asked for a viewer
  // goes with that viewer's token even when another one is chosen meanwhile
  const cube = () => (data.engines || []).find((item) => item.id === "cube");
  const viaCube = () => ui.engine === "cube" && cube();
  const profile = () => data.profiles.find((item) => item.id === ui.profile);
  const cubeEngines = new Map();  // token -> engine
  async function askCube(spec) {
    const token = profile().cube_token || "";
    if (!cubeEngines.has(token)) {
      const loading = import(CUBE_MODULE).then(({ createCubeEngine }) => createCubeEngine({ url: cube().url, token }));
      cubeEngines.set(token, loading.catch((error) => { cubeEngines.delete(token); throw error; }));  // tried again at the next query
    }
    const engine = await cubeEngines.get(token);
    // The options of the page that are params of Cube go with the query (option-filter values)
    return engine.query(spec, { options: chat.panel.dashboard.state.options });
  }

  // The queries of the panel: one request per query, each component draws as soon as its own answer arrives. A query
  // on a view of the dashboard carries its SQL (`view`, added by the panel, read in the HTML: the frame never gets
  // it); the server checks it again at each run, as for the page of a saved artifact
  async function resolveQuery(spec) {
    // Checked by embedDashboard (sanitizeSpec) like any other, then asked to Cube from this page
    if (viaCube()) { const { view, ...plain } = spec; return askCube(plain); }
    const excludeDiscounts = spec.params?.exclude_discounts === true || chat.panel.dashboard.state.options.exclude_discounts === true;
    const payload = { ...spec, params: excludeDiscounts ? { exclude_discounts: true } : {} };
    const rpcId = `r${++rpcSeq}`;
    const response = await fetch(`${api}/queries`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ profile: ui.profile, engine: ui.engine, queries: { [rpcId]: payload } }),
    });
    if (!response.ok) { throw new Error(`The server refused the query (HTTP ${response.status})`); }
    const body = await response.json();
    data.last_batch = body.last_batch;
    const note = settingsOpen?.querySelector("[data-last-query]");
    if (note) { note.innerHTML = lastQuery(); }
    const answer = body.answers?.[rpcId];
    if (!answer || answer.error) { throw new Error(answer?.error || "No answer"); }
    return { rows: answer.rows, meta: answer.meta };
  }

  const model = data.model;
  const chat = createChat(root.querySelector(".pg-chat"), {
    conversation: opened,
    // A question goes to <api>/ask with the engine and the viewer: the server runs the loop of the package, the model
    // calling the tools of the MCP server
    api,
    body: () => ({ engine: ui.engine, profile: ui.profile }),
    // A question goes with the ID token of the user: the server counts it in their quota. The first answer of a
    // conversation of theirs comes with a short title the model wrote (`title`: one more short call, counted too)
    ask: (request) => {
      const conversation = chat.conversation;
      return account.request("ask", { method: "POST", body: JSON.stringify({ engine: ui.engine, profile: ui.profile, title: Boolean(conversation.untitled), ...request }) })
        .then((answer) => {
          if (conversation.untitled && answer.title) { conversation.title = answer.title; conversation.untitled = false; }
          return answer;
        })
        .catch((error) => { throw new Error(error.status === 404 ? "No model is connected to this playground" : error.message); });
    },
    resolveQuery,
    status: `<i></i>${model ? escapeHtml(model) : "No model connected"}`,
    connected: Boolean(model),
    note: model
      ? `The model calls the tools of the MCP server: ${escapeHtml((data.tools || []).join(", "))}. Queries are served by ${escapeHtml(data.server)}.`
      : `Recorded demo, no model connected. The tools, the visuals and the queries are real, served by ${escapeHtml(data.server)}.`,
    labels: {
      empty: "No dashboard yet",
      emptyText: "No dashboard yet. Ask for one to filter, explore or keep: the model saves it with save_artifact, and it opens here.",
      codeText: "The HTML the model gave save_artifact: the same as a Claude artifact.",
    },
    visual: { resources: RESOURCES, lang: "en" },
    // The panel: the sandboxed frame of the live dashboard, and the rules every query of it goes through
    dashboard: {
      resources: RESOURCES,
      lang: "en",
      // A dashboard with output tags shows a tab per output (Email, Teams, Slack...), for one output too, the messages
      // first and open (a preview), and the files it renders are saved by this page, checked by embedDashboard (the
      // frame cannot download)
      outputs: "preview",
      downloads: true,
      // The links of a dashboard: the frame opens nothing itself, this page opens the guides only
      links: ["https://unytics.io/bi-components/guides/"],
      valuesMetric: "orders",
      sanitizeParams: (params) => (params.exclude_discounts === true ? { exclude_discounts: true } : {}),
      state: { dateRange: rangeOf(ui.engine), theme: { mode: ui.theme }, variables: { profile: ui.profile, engine: ui.engine, locale: "en-GB" } },
    },
    // Another dashboard: the selection is reset; theme, viewer and engine are kept
    state(artifact, current) {
      periodDefault = hasDefaultPeriod(artifact.html);
      return { dateRange: periodDefault ? null : rangeOf(ui.engine), variables: { ...current.variables, profile: ui.profile, engine: ui.engine } };
    },
    onSubmit(question) {
      if (!model) { slot("modal").hidden = false; return false; }
      if (!question || chat.asking) { return false; }
      // Asking the model needs an account: the question stays in the composer, and goes once signed in
      if (!account.state.user) {
        account.need("ask the model", () => chat.composer.requestSubmit(), { action: "ask", question });
        return false;
      }
      if (!chat.conversation.live) { startLive(chat.conversation); }
      return true;
    },
    // Retry: the question before this answer, asked again in the same conversation
    onRetry(message) {
      const messages = chat.conversation.messages;
      const question = messages.slice(0, messages.indexOf(message)).reverse().find((item) => item.role === "user")?.text;
      if (!question || chat.asking) { return; }
      const input = chat.composer.querySelector("textarea");
      input.value = question;
      input.dispatchEvent(new Event("input"));
      chat.composer.requestSubmit();
    },
    onAnswer: (conversation) => { renderNav(); keep(conversation); },
    onOpen: (conversation) => {
      const badge = root.querySelector(".pg-badge");
      if (badge) { badge.hidden = Boolean(conversation.live || conversation.saved); }
    },
    // The dashboard alone: the conversation and the sidebar step aside, and come back as they were
    onWide(wide) {
      if (wide) { root.navBeforeWide = root.dataset.nav; root.dataset.nav = "closed"; }
      else { root.dataset.nav = root.navBeforeWide || "open"; }
    },
  });
  chat.header.insertAdjacentHTML("afterbegin", `<button class="pg-icon-btn pg-open-nav" data-action="toggle-nav" title="Open sidebar" aria-label="Open sidebar">${icon("sidebar", 18)}</button>`);
  chat.title.insertAdjacentHTML("beforeend", '<i class="pg-badge" title="No model is running: this conversation was recorded">Recorded</i>');

  // A dialog of this page (Schedule): `body` its HTML, `setup(dialog, close)` its behaviour. Resolves with what
  // close() was given; Escape, the cross and Cancel close it with `cancelled()`.
  function openDialog(body, setup, cancelled = () => undefined) {
    const modal = slot("form");
    modal.innerHTML = `<div class="pg-dialog pg-form" role="dialog" aria-modal="true" aria-labelledby="pg-form-title">
      <button type="button" class="pg-icon-btn pg-close" data-close aria-label="Close">${icon("close", 18)}</button>${body}</div>`;
    modal.hidden = false;
    const dialog = modal.firstElementChild;
    const before = document.activeElement;  // focus goes back there when the dialog closes
    return new Promise((resolve) => {
      const close = (value) => {
        if (modal.hidden) { return; }
        modal.hidden = true;
        modal.replaceChildren();
        document.removeEventListener("keydown", onKey, true);
        if (before?.isConnected && !before.closest("[hidden]")) { before.focus(); }
        resolve(value);
      };
      const onKey = (event) => { if (event.key === "Escape") { event.stopPropagation(); close(cancelled()); } };
      document.addEventListener("keydown", onKey, true);
      modal.addEventListener("click", (event) => {
        if (event.target === modal || event.target.closest("[data-close]")) { close(cancelled()); }
      });
      setup?.(dialog, close);
      (dialog.querySelector("[data-focus]") || dialog.querySelector("input:not([type=radio]), select, .pg-primary") || dialog.querySelector("[data-close]")).focus();
    });
  }

  // "Schedule" in the header of the panel: how often the server renders this dashboard and sends each of its outputs,
  // each to a destination of the user (their address, the webhooks of Settings › Destinations). Kept on their copy of the
  // dashboard; POST api/run-schedules runs those that are due. "Send now" runs the same render and sends at once
  // (POST api/artifacts/{id}/send). Both need an account: the page never sees an address.
  const FREQUENCIES = { "": "Off", daily: "Every day", weekly: "Every week", monthly: "Every month" };
  const OUTPUTS = { email: "Email", teams: "Teams", slack: "Slack", google_chat: "Google Chat", xlsx: "Excel", png: "PNG" };
  // The kind of destination of each output: a card to a webhook of its channel, the files to an email destination
  const DESTINATION_KIND = { email: "email", teams: "teams", slack: "slack", google_chat: "google_chat", xlsx: "email", png: "email" };
  // A webhook added from the dialog: the name it starts with, where its address comes from, what it looks like
  const WEBHOOK_KINDS = {
    slack: { name: "My Slack", guide: "outputs-slack/#the-quick-way-a-webhook", example: "https://hooks.slack.com/services/…" },
    teams: { name: "My Teams", guide: "outputs-teams/#the-quick-way-a-workflow", example: "https://….environment.api.powerplatform.com/powerautomate/…" },
    google_chat: { name: "My Google Chat", guide: "outputs-google-chat/#the-quick-way-a-webhook", example: "https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…" },
  };
  // `kept`: what the dialog showed before Settings › Destinations opened over it (frequency, the destination of each output)
  async function scheduleArtifact(kept = null) {
    const artifact = chat.panel.artifact;
    if (!artifact) { chat.toast("Open a dashboard first"); return; }
    if (!account.state.user) { account.need("send this dashboard", () => scheduleArtifact(), { action: "schedule" }); return; }
    let current = null;
    let outputs = [];
    let destinations = [];
    try {
      ({ schedule: current, outputs = [], destinations = [] } = await account.request(`artifacts/${encodeURIComponent(artifact.id)}/schedule`));
    }
    catch (error) { chat.toast(error.status === 404 ? "This dashboard is not saved on the server" : error.message); return; }
    if (!outputs.length) { chat.toast("This dashboard has no output to send (no output tag)"); return; }
    const chosen = kept?.chosen || Object.fromEntries((current?.deliveries || []).map((item) => [item.output, item.destination]));
    const frequencyNow = kept ? kept.frequency : (current?.frequency || "");
    const ADD = "+add";  // the option that opens the form of a new webhook
    const option = (item, output) => `<option value="${escapeHtml(item.id)}"${item.off ? " disabled" : ""}${chosen[output] === item.id && !item.off ? " selected" : ""}>${escapeHtml(item.name)}${item.off ? " (off)" : ""}</option>`;
    const row = (output) => {
      const kind = DESTINATION_KIND[output];
      const webhook = WEBHOOK_KINDS[kind];
      const mine = destinations.filter((item) => item.kind === kind);
      const options = [`<option value="">Don't send</option>`, ...mine.map((item) => option(item, output)),
        ...(webhook ? [`<option value="${ADD}">+ Add a ${escapeHtml(OUTPUTS[output])} webhook…</option>`] : [])];
      const off = mine.find((item) => item.off);
      const hint = !mine.length && !webhook ? "No email destination: your sign-in address is not verified." : off ? off.off : "";
      const id = `pg-webhook-${output}`;
      return `<div class="pg-delivery" data-output="${output}" data-kind="${kind}">
        <label class="pg-field">${OUTPUTS[output]}<select name="destination"${webhook || mine.some((item) => !item.off) ? "" : " disabled"}>${options.join("")}</select></label>
        ${hint ? `<p class="pg-hint">${escapeHtml(hint)}</p>` : ""}
        ${webhook ? `<fieldset class="pg-add-webhook" hidden>
          <legend>New ${escapeHtml(OUTPUTS[output])} webhook</legend>
          <label class="pg-field" for="${id}-name">Name<input id="${id}-name" name="name" maxlength="60" autocomplete="off" value="${escapeHtml(webhook.name)}"></label>
          <label class="pg-field" for="${id}-url">Webhook address<input id="${id}-url" type="url" name="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(webhook.example)}"></label>
          <p class="pg-hint">Kept encrypted on the server, never shown again. <a href="${escapeHtml(data.links.docs)}guides/${webhook.guide}" target="_blank" rel="noopener">How to get a webhook address</a></p>
          <p class="pg-hint" data-add-status role="alert"></p>
          <div class="pg-add-actions"><button type="button" class="pg-secondary" data-cancel-add>Cancel</button><button type="button" class="pg-secondary" data-test-added disabled>Test</button><button type="button" class="pg-primary" data-add>Add</button></div>
        </fieldset>` : ""}
        <p class="pg-hint" data-status></p>
      </div>`;
    };
    const last = current?.last_run ? `<p class="pg-hint">Last run ${escapeHtml(current.last_run)}: ${Object.entries(current.last_status || {}).map(([output, status]) => `${escapeHtml(OUTPUTS[output] || output)} ${status.ok ? "✓" : "✕"} ${escapeHtml(status.message || "")}`).join(" · ")}</p>` : "";
    await openDialog(`<h2 id="pg-form-title">Schedule “${escapeHtml(artifact.title || "this dashboard")}”</h2>
      <p>At each run the server renders the dashboard once with the Python package, with the rights of <b>${escapeHtml(profile().name)}</b>, and sends each output to one of your destinations.</p>
      <label class="pg-field">Frequency<select name="frequency">${Object.entries(FREQUENCIES).map(([value, label]) => `<option value="${value}"${frequencyNow === value ? " selected" : ""}>${label}</option>`).join("")}</select></label>
      ${outputs.map(row).join("")}
      <p class="pg-hint">You send to yourself only: your sign-in address, and your webhooks of <button type="button" class="pg-link" data-my-destinations>Settings › Destinations</button>, kept encrypted on the server.</p>
      ${last}
      <p class="pg-result" role="status" aria-live="polite"></p>
      <div class="pg-dialog-actions"><button type="button" class="pg-secondary" data-close>Cancel</button><button type="button" class="pg-secondary" data-send-now>Send now</button><button type="button" class="pg-primary" data-save>Save</button></div>`,
    (dialog, close) => {
      const frequency = dialog.querySelector("select[name=frequency]");
      const rows = [...dialog.querySelectorAll(".pg-delivery")];
      const save = dialog.querySelector("[data-save]");
      const now = dialog.querySelector("[data-send-now]");
      const result = dialog.querySelector(".pg-result");
      let busy = false;
      const deliveries = () => rows.flatMap((one) => {
        const destination = one.querySelector("select").value;
        return destination && destination !== ADD ? [{ output: one.dataset.output, destination }] : [];
      });
      // A new webhook, from the row of its output: the same API as Settings › Destinations, then chosen on that row (and
      // offered on the other rows of its kind). The rest of the dialog stays as it is
      rows.forEach((one) => {
        const form = one.querySelector(".pg-add-webhook");
        if (!form) { return; }
        const select = one.querySelector("select");
        const status = form.querySelector("[data-add-status]");
        const url = form.querySelector("input[name=url]");
        const name = form.querySelector("input[name=name]");
        const tell = (text, level = "") => { status.dataset.level = level; status.textContent = text; };
        let before = select.value === ADD ? "" : select.value;
        let added = null;
        // After Add, the form shows only what was added, Test and Done; a new Add starts it again
        const fields = [name, url].map((input) => input.closest("label"));
        const addButton = form.querySelector("[data-add]");
        const cancel = form.querySelector("[data-cancel-add]");
        const fresh = (on) => {
          for (const element of [...fields, addButton]) { element.hidden = !on; }
          cancel.textContent = on ? "Cancel" : "Done";
        };
        select.addEventListener("change", () => {
          if (select.value === ADD) {
            fresh(true);
            added = null;
            form.querySelector("[data-test-added]").disabled = true;
            tell("");
            form.hidden = false;
            url.focus();
          }
          else { before = select.value; form.hidden = true; }
        });
        form.querySelector("[data-cancel-add]").addEventListener("click", () => {
          form.hidden = true;
          select.value = before;
          sync();
        });
        form.querySelector("[data-add]").addEventListener("click", async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          tell("Adding…");
          try {
            const answer = await account.request("me/destinations", { method: "POST", body: JSON.stringify({ name: name.value.trim(), kind: one.dataset.kind, url: url.value.trim() }) });
            added = answer.destination;
            destinations = answer.destinations;
            account.state.me = account.state.me ? { ...account.state.me, destinations } : account.state.me;
            for (const other of rows.filter((item) => item.dataset.kind === one.dataset.kind)) {
              const list = other.querySelector("select");
              list.querySelector(`option[value="${ADD}"]`).insertAdjacentHTML("beforebegin", option(added, other.dataset.output));
              list.disabled = false;
            }
            select.value = added.id;
            before = added.id;
            url.value = "";
            fresh(false);
            form.querySelector("[data-test-added]").disabled = false;
            tell(`✓ ${added.name} added (${added.address || added.channel}): chosen for ${OUTPUTS[one.dataset.output]}`, "ok");
            sync();
          }
          catch (error) { tell(`✕ ${error.message}`, "error"); url.focus(); }
          button.disabled = false;
        });
        form.querySelector("[data-test-added]").addEventListener("click", async (event) => {
          const button = event.currentTarget;
          if (!added) { return; }
          button.disabled = true;
          tell("Sending a sample card…");
          try {
            const sent = await account.request(`me/destinations/${encodeURIComponent(added.id)}/test`, { method: "POST" });
            tell(`${sent.ok ? "✓" : "✕"} ${sent.message}`, sent.ok ? "ok" : "error");
          }
          catch (error) { tell(`✕ ${error.message}`, "error"); }
          button.disabled = false;
        });
      });
      // Settings › Destinations, over this dialog; then this dialog again, as it was
      dialog.querySelector("[data-my-destinations]").addEventListener("click", async () => {
        const state = { frequency: frequency.value, chosen: Object.fromEntries(deliveries().map((item) => [item.output, item.destination])) };
        close(undefined);
        await account.refresh();
        await openSettings("destinations");
        scheduleArtifact(state);
      });
      const sync = () => {
        save.disabled = busy || (Boolean(frequency.value) && !deliveries().length);
        now.disabled = busy || !deliveries().length;
      };
      dialog.addEventListener("change", sync);
      sync();
      const say = (text, level = "") => { result.dataset.level = level; result.textContent = text; };
      // What each output became, on its row: "✓ Sent to Slack", "✕ Slack refused the message: ..."
      const report = (outputs = {}) => rows.forEach((one) => {
        const status = outputs[one.dataset.output];
        const line = one.querySelector("[data-status]");
        line.dataset.level = status ? (status.ok ? "ok" : "error") : "";
        line.textContent = status ? `${status.ok ? "✓" : "✕"} ${status.message || (status.ok ? "Sent" : "Not sent")}` : "";
      });
      now.addEventListener("click", async () => {
        if (now.disabled) { return; }
        busy = true;
        sync();
        report();
        say("Rendering on the server, then sending…");
        let answer;
        try {
          answer = await account.request(`artifacts/${encodeURIComponent(artifact.id)}/send`, {
            method: "POST", body: JSON.stringify({ deliveries: deliveries(), profile: ui.profile, engine: ui.engine }),
          });
        }
        catch (error) {
          answer = { ok: false, message: error.message };
        }
        busy = false;
        sync();
        report(answer.outputs);
        const counts = Object.values(answer.outputs || {});
        say(answer.message ? `✕ ${answer.message}` : `${answer.ok ? "✓" : "✕"} ${counts.filter((one) => one.ok).length} of ${counts.length} sent`, answer.ok ? "ok" : "error");
      });
      save.addEventListener("click", async () => {
        busy = true;
        sync();
        try {
          const { schedule } = await account.request(`artifacts/${encodeURIComponent(artifact.id)}/schedule`, {
            method: "POST", body: JSON.stringify({ frequency: frequency.value || null, deliveries: deliveries(), profile: ui.profile, engine: ui.engine }),
          });
          chat.toast(schedule ? `Scheduled: ${FREQUENCIES[schedule.frequency].toLowerCase()}, ${schedule.deliveries.map((item) => `${OUTPUTS[item.output]} to ${item.name}`).join(", ")}` : "No schedule");
          close(schedule);
        }
        catch (error) {
          busy = false;
          sync();
          say(`✕ ${error.message}`, "error");
        }
      });
    });
  }
  chat.panel.actions.querySelector("[data-copy]").insertAdjacentHTML("afterend",
    `<button type="button" data-pg="schedule" title="Schedule or send this dashboard (needs an account)" aria-label="Schedule">${icon("clock")}<span class="bic-long">Schedule</span></button>`);
  chat.panel.actions.querySelector('[data-pg="schedule"]').addEventListener("click", () => scheduleArtifact());

  // The account: signed in on demand (playground_account.js). Their conversations are kept on the server after each
  // answer, and listed with the recorded ones
  const account = createAccount({ data, api, openDialog, toast: (text) => chat.toast(text), onChange: accountChanged });
  const fresh = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
  function keep(conversation) {
    if (!account.state.user || !conversation.live) { return; }
    if (!conversation.mine) { conversation.id = fresh(); conversation.mine = true; renderNav(); }  // its own address on the server
    account.request(`me/conversations/${encodeURIComponent(conversation.id)}`, {
      method: "PUT", body: JSON.stringify({ title: conversation.title, messages: conversation.messages, history: conversation.history || [], engine: ui.engine, source: conversation.source || null }),
    }).catch((error) => chat.toast(error.message));
  }
  let listed = false;
  async function accountChanged(state, pending) {
    renderSignIn();
    if (state.user && !listed) {
      listed = true;
      const { conversations: kept = [] } = await account.request("me/conversations").catch(() => ({}));
      for (const summary of kept.reverse()) {
        if (conversations.some((item) => item.id === summary.id)) { continue; }
        conversations.unshift({ id: summary.id, title: summary.title, source: summary.source || null, live: true, mine: true, stub: true, messages: [], history: [] });
      }
      renderNav();
    }
    if (!state.user && listed) {
      listed = false;
      for (let index = conversations.length - 1; index >= 0; index -= 1) { if (conversations[index].mine) { conversations.splice(index, 1); } }
      if (chat.conversation.mine) { openConversation(conversations.find((item) => !item.live) || conversations[0]); }
      renderNav();
    }
    if (pending?.action === "ask" && pending.question) {
      const input = chat.composer.querySelector("textarea");
      input.value = pending.question;
      input.dispatchEvent(new Event("input"));
    }
  }
  // The account, at the bottom of the sidebar: one button (who is signed in, or who is looking), and its menu, as in
  // the assistants: the address, the viewer to switch to, Settings, Admin, How it works, then Sign in or Sign out
  function renderSignIn() {
    renderNav();
    renderMenu();
  }

  const initials = (email) => (email.split("@")[0].split(/[._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("") || email[0] || "?").toUpperCase();

  function renderNav() {
    const entry = (conversation) => {
      const current = conversation.id === chat.conversation.id;
      const from = conversation.source && conversation.source !== conversation.title ? `from ${conversation.source}` : "";
      return `<div class="pg-recent-row${from ? " pg-two-lines" : ""}" data-row-id="${escapeHtml(conversation.id)}">
        <button class="pg-recent" data-action="conversation" data-id="${escapeHtml(conversation.id)}" aria-current="${current}" title="${escapeHtml(conversation.title)}${from ? ` (${escapeHtml(from)})` : ""}">
          <span>${escapeHtml(conversation.title)}</span>${from ? `<small>${escapeHtml(from)}</small>` : ""}</button>
        ${conversation.mine ? `<button class="pg-icon-btn pg-row-more" data-action="row-menu" data-id="${escapeHtml(conversation.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="More for ${escapeHtml(conversation.title)}">${icon("more", 18, 2)}</button>` : ""}
      </div>`;
    };
    // Theirs (kept on the server once answered) above the recorded examples; nothing of theirs when signed out
    const mine = conversations.filter((conversation) => conversation.live && (account.state.user || conversation.messages.length));
    slot("mine").innerHTML = mine.map(entry).join("");
    slot("mine-section").hidden = !mine.length;
    slot("recents").innerHTML = conversations.filter((conversation) => !conversation.live).map(entry).join("");
    const email = account.state.user ? account.state.me?.email || account.state.user.email || "" : "";
    slot("account").innerHTML = email
      ? `<span class="pg-avatar pg-avatar-user">${escapeHtml(initials(email))}</span>
        <span class="pg-account-text"><b title="${escapeHtml(email)}">${escapeHtml(email)}</b><small>Viewing as ${escapeHtml(profile().name)}</small></span>${icon("chevrons")}`
      : `<span class="pg-avatar">${escapeHtml(profile().initials)}</span>
        <span class="pg-account-text"><b>${escapeHtml(profile().name)}</b><small>${escapeHtml(profile().description)}</small></span>${icon("chevrons")}`;
    slot("account").setAttribute("aria-label", `Account: ${email || "not signed in"}, viewing as ${profile().name}`);
  }

  function renderMenu() {
    const email = account.state.user ? account.state.me?.email || account.state.user.email || "" : "";
    slot("menu").innerHTML = `<div class="pg-menu-head" title="${escapeHtml(email)}">${email ? escapeHtml(email) : "Not signed in"}</div>
      <div class="pg-menu-label" id="pg-viewing-as">Viewing as</div>
      <div role="group" aria-labelledby="pg-viewing-as">${data.profiles.map((item) => `<button class="pg-menu-item" role="menuitemradio" tabindex="-1" data-action="profile" data-id="${escapeHtml(item.id)}" aria-checked="${item.id === ui.profile}">
        <span><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.description)}</small></span>${icon("check", 16, 2.25)}</button>`).join("")}</div>
      <div class="pg-menu-note">Saved dashboards ask again with this viewer's rights.</div>
      <hr role="separator">
      <button class="pg-menu-item pg-menu-action" role="menuitem" tabindex="-1" data-action="settings">${icon("settings")}<span>Settings</span></button>
      ${account.state.me?.admin ? `<button class="pg-menu-item pg-menu-action" role="menuitem" tabindex="-1" data-action="admin">${icon("shield")}<span>Admin</span></button>` : ""}
      <button class="pg-menu-item pg-menu-action" role="menuitem" tabindex="-1" data-action="how-it-works">${icon("sparkles")}<span>How it works</span></button>
      ${account.configured ? `<hr role="separator">${account.state.user
        ? `<button class="pg-menu-item pg-menu-action" role="menuitem" tabindex="-1" data-action="sign-out">${icon("logout")}<span>Sign out</span></button>`
        : `<button class="pg-menu-item pg-menu-action" role="menuitem" tabindex="-1" data-action="sign-in">${icon("user")}<span>Sign in</span></button>`}` : ""}`;
  }

  const menuItems = () => [...slot("menu").querySelectorAll('[role^="menuitem"]:not(:disabled)')];
  function setMenu(open, { focus = "checked", restore = false } = {}) {
    const menu = slot("menu");
    const wasOpen = !menu.hidden;
    menu.hidden = !open;
    slot("account").setAttribute("aria-expanded", String(open));
    if (open) {
      const items = menuItems();
      const first = focus === "last" ? items.at(-1) : focus === "first" ? items[0] : items.find((item) => item.getAttribute("aria-checked") === "true") || items[0];
      first?.focus();
    }
    else if (wasOpen && restore) { slot("account").focus(); }
  }
  // Up and Down move in the menu (and open it from its button), Home and End, Escape and Tab close it
  function onMenuKey(event) {
    const button = slot("account");
    if (event.target === button && ["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      setMenu(true, { focus: event.key === "ArrowUp" ? "last" : "first" });
      return;
    }
    if (slot("menu").hidden || !slot("menu").contains(event.target)) { return; }
    const items = menuItems();
    const at = items.indexOf(document.activeElement);
    const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
    if (move !== undefined) { event.preventDefault(); items[(move + items.length) % items.length]?.focus(); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setMenu(false, { restore: true }); }
    else if (event.key === "Tab") { setMenu(false); }
  }

  // Settings: General (the metrics engine, the theme of the dashboards, the last query) and Destinations (where Send
  // now and the schedules send). A full-height dialog: tabs on the left, on top on a phone
  function setEngine(id) {
    if (id === ui.engine) { return; }
    // Another engine: the dashboard asks again (a variable changed), and the server, or Cube from this page, answers;
    // on the period of that engine when its data have their own dates (Cube)
    const range = rangeOf(id);
    const moved = !periodDefault && JSON.stringify(range) !== JSON.stringify(rangeOf(ui.engine));
    ui.engine = id;
    const dashboard = chat.panel.dashboard;
    dashboard.setState({ variables: { ...dashboard.state.variables, engine: ui.engine }, ...(moved ? { dateRange: range } : {}) });
  }
  function setTheme(mode) {
    // Pushed to the running dashboards: no reload, no flicker, no query
    ui.theme = mode;
    chat.setTheme(ui.theme);
  }
  function lastQuery() {
    const batch = data.last_batch;
    return viaCube()
      ? "Queries go from this page to Cube, with the viewer's token."
      : batch ? `Last query: ${batch.engine_ms} ms in ${escapeHtml(BATCH_ENGINES[batch.engine] || "DuckDB")}` : "No query yet";
  }
  const SETTINGS_TABS = { general: "General", destinations: "Destinations" };
  function openSettings(tab = "general") {
    const engines = data.engines || [];
    const general = `${engines.length > 1 ? `<section class="pg-section" aria-labelledby="pg-engine-title">
        <h3 id="pg-engine-title">Metrics engine</h3>
        <p class="pg-section-lead">What answers the queries. Dashboards stay the same.</p>
        <div class="pg-cards" role="radiogroup" aria-labelledby="pg-engine-title">${engines.map((item) => `<label class="pg-card${item.disabled ? " pg-off" : ""}"${item.disabled ? ` title="${escapeHtml(item.disabled)}"` : ""}>
          <input type="radio" name="engine" value="${escapeHtml(item.id)}"${item.id === ui.engine ? " checked" : ""}${item.disabled ? " disabled" : ""}>
          <span class="pg-card-text"><b>${escapeHtml(item.name)}</b><small>${item.disabled ? "Not configured on this server" : escapeHtml(item.description)}</small></span>
          <span class="pg-card-check">${icon("check", 16, 2.5)}</span></label>`).join("")}</div>
      </section>` : ""}
      <section class="pg-section" aria-labelledby="pg-theme-title">
        <h3 id="pg-theme-title">Dashboard theme</h3>
        <p class="pg-section-lead">For the dashboards, not this page.</p>
        <div class="pg-segmented" role="radiogroup" aria-labelledby="pg-theme-title">${["light", "dark"].map((mode) => `<label><input type="radio" name="theme" value="${mode}"${mode === ui.theme ? " checked" : ""}><span>${mode === "light" ? "Light" : "Dark"}</span></label>`).join("")}</div>
      </section>`;
    return openDialog(`<header class="pg-settings-head"><h2 id="pg-form-title">Settings</h2></header>
      <div class="pg-settings">
        <div class="pg-tabs" role="tablist" aria-label="Settings">${Object.entries(SETTINGS_TABS).map(([id, label]) =>
          `<button type="button" role="tab" id="pg-tab-${id}" aria-controls="pg-panel-${id}" data-tab="${id}" aria-selected="${id === tab}" tabindex="${id === tab ? 0 : -1}"${id === tab ? " data-focus" : ""}>${icon(id === "general" ? "settings" : "send")}${label}</button>`).join("")}</div>
        <section class="pg-tab-panel" role="tabpanel" id="pg-panel-general" aria-labelledby="pg-tab-general"${tab === "general" ? "" : " hidden"}>
          <div class="pg-tab-body">${general}</div>
          <p class="pg-tab-foot" data-last-query>${lastQuery()}</p>
        </section>
        <section class="pg-tab-panel" role="tabpanel" id="pg-panel-destinations" aria-labelledby="pg-tab-destinations"${tab === "destinations" ? "" : " hidden"}>
          <div class="pg-tab-body" data-destinations></div>
        </section>
      </div>`,
    (dialog, close) => {
      dialog.classList.add("pg-settings-dialog");
      const tabs = [...dialog.querySelectorAll('[role="tab"]')];
      const show = (id, focus = false) => tabs.forEach((one) => {
        const on = one.dataset.tab === id;
        one.setAttribute("aria-selected", String(on));
        one.tabIndex = on ? 0 : -1;
        dialog.querySelector(`#${one.getAttribute("aria-controls")}`).hidden = !on;
        if (on && focus) { one.focus(); }
      });
      dialog.querySelector('[role="tablist"]').addEventListener("click", (event) => { const one = event.target.closest("[data-tab]"); if (one) { show(one.dataset.tab); } });
      dialog.querySelector('[role="tablist"]').addEventListener("keydown", (event) => {
        const at = tabs.indexOf(document.activeElement);
        const move = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
        if (move === undefined) { return; }
        event.preventDefault();
        show(tabs[(move + tabs.length) % tabs.length].dataset.tab, true);
      });
      dialog.addEventListener("change", (event) => {
        if (event.target.name === "engine") { setEngine(event.target.value); }
        if (event.target.name === "theme") { setTheme(event.target.value); }
      });
      renderDestinations(dialog.querySelector("[data-destinations]"), account, data.links.docs, () => { close(undefined); account.need("add destinations", () => openSettings("destinations")); });
      settingsOpen = dialog;
    }).finally(() => { settingsOpen = null; });
  }
  let settingsOpen = null;  // the Settings dialog, while it is open: its last query follows the dashboard

  async function openKept(conversation) {
    try {
      const full = await account.request(`me/conversations/${encodeURIComponent(conversation.id)}`);
      Object.assign(conversation, { title: full.title, messages: full.messages, history: full.history, engine: full.engine, source: full.source || conversation.source, stub: false });
    }
    catch (error) { chat.toast(error.message); return; }
    openConversation(conversation);
  }

  function openConversation(conversation) {
    if (conversation.stub) { openKept(conversation); return; }
    // A conversation written for Cube or the exploration is shown with that engine
    ui.engine = engineOf(conversation) || ui.engine;
    chat.open(conversation);
    renderNav();
    renderMenu();
  }

  // A conversation with the connected model: a new one, or one that goes on from a recorded conversation
  // A copy of an example is made once, at its first question: it is then the conversation open, and every question
  // after it (one resumed after signing in, a retry) goes on in it. Its title comes with its first answer
  function startLive(from = null) {
    const live = {
      id: `live-${++liveSeq}`, title: from ? from.title : "New chat", live: true, untitled: true, source: from ? from.title : null,
      messages: from ? [...from.messages] : [],
      history: from ? [...(from.history || [])] : [],
    };
    conversations.unshift(live);
    openConversation(live);
    return live;
  }

  function newChat() {
    // A new chat that has nothing yet is the one open: no second empty one
    const empty = chat.conversation.live && !chat.conversation.messages.length;
    if (model) { if (!empty) { startLive(); } chat.composer.querySelector("textarea").focus(); }
    else { slot("modal").hidden = false; }
  }

  // "How it works": what the model is given, as the server sends it (GET api/model-input): the system prompt, and the
  // tools of the MCP server with their descriptions. Asked the first time the dialog opens; shown as text
  let modelInput = null;
  function loadModelInput() {
    if (modelInput) { return; }
    const body = slot("model-input-body");
    modelInput = fetch(`${api}/model-input`)
      .then((response) => { if (!response.ok) { throw new Error(`HTTP ${response.status}`); } return response.json(); })
      .then(({ system_prompt: prompt, tools }) => {
        body.innerHTML = `<h3>System prompt</h3><pre class="pg-model-prompt"></pre><h3>Tools</h3><dl class="pg-model-tools">${tools.map((tool) =>
          `<dt><code>${escapeHtml(tool.name)}</code></dt><dd>${escapeHtml(tool.description || "")}</dd>`).join("")}</dl>`;
        body.querySelector("pre").textContent = prompt;
      })
      .catch(() => { modelInput = null; body.innerHTML = '<p class="pg-hint">Could not be loaded: try again later.</p>'; });
  }

  // The « … » of a conversation of theirs: Rename (in place) and Delete (asked first). A menu: arrows, Escape, the
  // focus back on its button
  let rowMenuFor = null;
  const rowMenuItems = () => [...slot("row-menu").querySelectorAll('[role="menuitem"]')];
  const rowButton = (id) => root.querySelector(`.pg-row-more[data-id="${CSS.escape(id)}"]`);
  function openRowMenu(button, focusLast = false) {
    closeRowMenu(false);
    rowMenuFor = button.dataset.id;
    const menu = slot("row-menu");
    const box = button.getBoundingClientRect();
    const nav = root.querySelector(".pg-nav").getBoundingClientRect();
    menu.hidden = false;
    const top = Math.min(box.bottom + 4, window.innerHeight - menu.offsetHeight - 8);
    menu.style.top = `${top - nav.top}px`;
    menu.style.left = `${Math.max(8, Math.min(box.right - menu.offsetWidth, nav.width - menu.offsetWidth - 8))}px`;
    button.setAttribute("aria-expanded", "true");
    button.closest(".pg-recent-row").classList.add("pg-menu-open");
    (focusLast ? rowMenuItems().at(-1) : rowMenuItems()[0]).focus();
  }
  function closeRowMenu(restore) {
    if (!rowMenuFor) { return; }
    const button = rowButton(rowMenuFor);
    rowMenuFor = null;
    slot("row-menu").hidden = true;
    button?.setAttribute("aria-expanded", "false");
    button?.closest(".pg-recent-row")?.classList.remove("pg-menu-open");
    if (restore) { button?.focus(); }
  }
  slot("row-menu").addEventListener("keydown", (event) => {
    const items = rowMenuItems();
    const at = items.indexOf(document.activeElement);
    const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
    if (move !== undefined) { event.preventDefault(); items[(move + items.length) % items.length].focus(); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeRowMenu(true); }
    else if (event.key === "Tab") { closeRowMenu(false); }
  });
  slot("row-menu").addEventListener("click", (event) => {
    const item = event.target.closest("[data-row]");
    if (!item || !rowMenuFor) { return; }
    const conversation = conversations.find((one) => one.id === rowMenuFor);
    closeRowMenu(item.dataset.row !== "rename");
    if (conversation) { (item.dataset.row === "rename" ? renameConversation : deleteConversation)(conversation); }
  });
  root.addEventListener("keydown", (event) => {
    // Down or Up on a « … » opens its menu
    const more = event.target.closest?.(".pg-row-more");
    if (more && ["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); openRowMenu(more, event.key === "ArrowUp"); }
  });

  function renameConversation(conversation) {
    const row = root.querySelector(`.pg-recent-row[data-row-id="${CSS.escape(conversation.id)}"]`);
    if (!row) { return; }
    row.classList.add("pg-renaming");
    row.innerHTML = `<input class="pg-rename" maxlength="200" aria-label="Rename conversation" value="${escapeHtml(conversation.title)}">`;
    const input = row.querySelector("input");
    input.select();
    input.focus();
    let done = false;
    const finish = async (save) => {
      if (done) { return; }
      done = true;
      const title = input.value.trim().replace(/\s+/g, " ");
      const before = conversation.title;
      if (save && title && title !== before) {
        conversation.title = title;
        conversation.untitled = false;
        if (chat.conversation === conversation) { chat.title.querySelector('[data-slot="title"]')?.replaceChildren(title); }
        try { await account.request(`me/conversations/${encodeURIComponent(conversation.id)}`, { method: "PATCH", body: JSON.stringify({ title }) }); }
        catch (error) { conversation.title = before; chat.toast(error.message); }
      }
      renderNav();
      rowButton(conversation.id)?.focus();
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); finish(true); }
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(false); }
    });
    input.addEventListener("blur", () => finish(true));
  }

  async function deleteConversation(conversation) {
    const yes = await openDialog(`<h2 id="pg-form-title">Delete this conversation?</h2>
      <p>“${escapeHtml(conversation.title)}” and its dashboards' place in it are deleted for good.</p>
      <div class="pg-dialog-actions"><button type="button" class="pg-secondary" data-close>Cancel</button><button type="button" class="pg-primary pg-danger-fill" data-yes>Delete</button></div>`,
    (dialog, close) => { dialog.querySelector("[data-yes]").addEventListener("click", () => close(true)); });
    if (!yes) { return; }
    try { await account.request(`me/conversations/${encodeURIComponent(conversation.id)}`, { method: "DELETE" }); }
    catch (error) { if (error.status !== 404) { chat.toast(error.message); return; } }
    conversations.splice(conversations.indexOf(conversation), 1);
    if (chat.conversation === conversation) { openConversation(conversations.find((item) => !item.live) || conversations[0]); }
    renderNav();
    chat.toast("Conversation deleted");
  }

  const actions = {
    "new-chat": newChat,
    "sign-in": () => account.need("ask the model and send dashboards"),
    "sign-out": () => account.signOut(),
    settings: async () => { if (account.state.user) { await account.refresh(); } openSettings(); },
    admin: () => openAdmin(account, openDialog, (text) => chat.toast(text)),
    "how-it-works": () => {
      howReturn = document.activeElement;
      slot("how").hidden = false;
      slot("how").querySelector(".pg-close").focus();
      loadModelInput();
    },
    "close-modal": (target, event) => {
      if (target !== slot("modal") && target !== slot("how") || event.target === target) { closeModals(); }  // not a click inside the dialog
    },
    "toggle-nav": () => { root.dataset.nav = root.dataset.nav === "open" ? "closed" : "open"; },
    "toggle-menu": () => setMenu(slot("menu").hidden),
    "row-menu": (target) => (rowMenuFor === target.dataset.id ? closeRowMenu(true) : openRowMenu(target)),
    conversation(target) {
      window.history.replaceState(null, "", `?c=${encodeURIComponent(target.dataset.id)}`);
      if (narrow()) { root.dataset.nav = "closed"; }
      openConversation(conversations.find((conversation) => conversation.id === target.dataset.id));
    },
    profile(target) {
      if (target.dataset.id !== ui.profile) {
        // Another viewer: the dashboard asks again, and the server answers with the rights of that viewer (with Cube,
        // this page asks Cube with their token, and Cube applies the rights it carries)
        ui.profile = target.dataset.id;
        const dashboard = chat.panel.dashboard;
        dashboard.setState({ variables: { ...dashboard.state.variables, profile: ui.profile }, filters: {} });
      }
      renderNav();
      renderMenu();
    },
  };

  const onClick = (event) => {
    const target = event.target.closest("[data-action]");
    // A choice of the menu closes it, focus back on its button (a dialog it opens gives it back there when it closes)
    if (rowMenuFor && !event.target.closest('.pg-row-menu, [data-action="row-menu"]')) { closeRowMenu(false); }
    if (!event.target.closest(".pg-account") || target && slot("menu").contains(target)) { setMenu(false, { restore: Boolean(target && slot("menu").contains(target)) }); }
    if (narrow() && root.dataset.nav === "open" && !event.target.closest(".pg-nav, [data-action='toggle-nav']")) { root.dataset.nav = "closed"; }
    // The actions of the chat (its composer, its panel, its cards) are the kit's
    const own = target && (!chat.root.contains(target) || target.dataset.action === "toggle-nav");
    if (own && !target.disabled && actions[target.dataset.action]) { actions[target.dataset.action](target, event); }
  };
  let howReturn = null;
  function closeModals() {
    const open = !slot("how").hidden || !slot("modal").hidden;
    slot("modal").hidden = true;
    slot("how").hidden = true;
    if (open && howReturn?.isConnected) { howReturn.focus(); }
    howReturn = null;
  }
  const onKey = (event) => {
    if (event.key === "Escape") { closeModals(); setMenu(false); }
  };
  root.addEventListener("click", onClick);
  root.querySelector(".pg-account").addEventListener("keydown", onMenuKey);
  document.addEventListener("keydown", onKey);

  openConversation(opened);
  renderSignIn();
  account.start();

  // A dashboard opened by its address (save_artifact gives ?artifact=...): shown in the panel, on its own
  const address = new URLSearchParams(window.location.search);
  if (address.get("artifact")) {
    // Once the account is known: a dashboard of the user is found with their token, a recorded one without
    const version = address.get("version");
    account.ready.then(() => account.request(`artifacts/${encodeURIComponent(address.get("artifact"))}${version ? `?version=${encodeURIComponent(version)}` : ""}`)).then((saved) => {
      const part = { type: "artifact", id: saved.id, version: saved.version, title: saved.title, html: saved.html };
      const text = { type: "text", text: `A dashboard saved with save_artifact, version ${saved.version} of ${saved.versions}.` };
      const conversation = { id: `artifact-${saved.id}`, title: saved.title, saved: true, messages: [{ role: "assistant", parts: [text, part] }], history: [] };
      conversations.unshift(conversation);
      openConversation(conversation);
    }, () => chat.toast("This dashboard is no longer on the server"));
  }
  return () => {
    chat.destroy();
    root.removeEventListener("click", onClick);
    document.removeEventListener("keydown", onKey);
    root.replaceChildren();
  };
}

// ---------------------------------------------------------------- plain HTTP
// GET <api>/config once; the chat asks POST <api>/ask for each question, POST <api>/queries for each query of the panel.
export async function startHttp(root, { api = "api" } = {}) {
  const config = await fetch(`${api}/config`);
  if (!config.ok) { throw new Error(`The playground could not load its configuration (HTTP ${config.status})`); }
  return create(root, { ...await config.json(), last_batch: null }, { api });
}
