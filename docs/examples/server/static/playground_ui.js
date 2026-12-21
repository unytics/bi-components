// The interface of the playground, a host of the chat kit of BI Components built with its public bricks only
// (bi-components-chat.js): createChat with `sidebar: false` (the thread, the composer, the calls of the model, the
// frozen visuals, the panel of the live dashboards), createClient for the routes of the kit, the cards of the
// Artifacts and Skills views. What is the playground's own is around them: its sidebar and its recents, its pages
// (Artifacts, Skills), the account menu (who is signed in, who is looking), its Measures engine, Destinations and
// theme of the dashboards, "How it works" (with what the model is given, from the server), the recorded
// conversations, Cube asked from this page. Every request of the page goes through one function, `request` (startHttp,
// at the end): the ID token of the user is added there, and nowhere else.
//
// As in Claude: each visual of an answer (a result of show_dashboard) is a sandboxed frame of its own, its figures
// frozen in it (mountVisual); a live dashboard (a result of save_artifact) is in the panel (mountArtifactPanel), its
// queries sent to the server (api/queries) with the rights of the viewer, by the engine they chose, one request per
// query. Dashboard HTML never goes in this page: only in <iframe sandbox="allow-scripts">, created by embedDashboard.
//
// Served by docs/examples/server. The routes of the chat kit (create_chat_app), by the client (createClient): GET
// api/settings once (the model), POST api/queries for each query of the panel, api/conversations for the
// conversations of a signed-in user (the engine and the example they went on from in their `metadata`), GET
// api/artifacts for their dashboards in the Artifacts view (each with its outline, its outputs and its conversation;
// the examples' come with api/config) and api/artifacts/{id} for a dashboard opened by its address (artifact/<id>,
// with its versions), api/skills for the Skills view (the certified, demo and, signed in, their own skills, as the
// model of the user reads them; DELETE for one of theirs), GET api/model-input for "How it works", POST api/ask for a
// question (the playground's own route, which keeps the contract of the kit's: sign-in, quotas). The playground's own
// routes, by account.request: GET api/config once (playground.py), GET and POST api/artifacts/{id}/schedule for
// "Schedule", POST api/artifacts/{id}/send for its "Send now" (sending.py), api/me/... for the account
// (account_api.py): who they are, their destinations, the Admin view.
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
import { artifactCardHtml, artifactOutline, artifactsOf, createChat, createClient, defaultRequest, escapeHtml, newId, savedConversation, skillCardHtml, textHtml } from "__BI_COMPONENTS_CHAT__";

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
ICONS.engine = '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>';
ICONS.theme = '<circle cx="12" cy="12" r="10"/><path d="M12 18a6 6 0 0 0 0-12v12z"/>';
ICONS.shield = '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>';
ICONS.trash = '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>';
ICONS.pencil = '<path d="M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>';
ICONS.more = '<circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/><circle cx="5" cy="12" r="1.5"/>';
ICONS.artifacts = '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>';
ICONS.search = '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>';
ICONS.certified = '<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"/><path d="m9 12 2 2 4-4"/>';
ICONS.back = '<path d="m15 18-6-6 6-6"/>';
ICONS.chat = '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>';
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
<path class="dg-arrow" d="M170 120V148" marker-end="url(#pg-how-a)"/><text class="dg-note" x="178" y="140">Agent</text>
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

// The engines in "How it works": which answer the dashboards, and a button to the Measures engine dialog
function howEngines(engines = []) {
  if (engines.length < 2) { return ""; }
  const names = engines.map((item) => `<b>${escapeHtml(item.name)}</b>`);
  return `<p>The same dashboards run on several measures engines: ${names.slice(0, -1).join(", ")} or ${names.at(-1)}. Switch in the account menu, <button type="button" class="pg-link" data-action="how-engine">Measures engine</button>: only the queries change.</p>`;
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
  <button class="pg-nav-item" data-action="artifacts" data-slot="artifacts-item" aria-current="false">${icon("artifacts")}Artifacts</button>
  <button class="pg-nav-item" data-action="skills" data-slot="skills-item" aria-current="false" hidden>${icon("book")}Skills</button>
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
<main class="pg-library" data-slot="library" aria-labelledby="pg-library-title" hidden>
  <header class="pg-library-head">
    <button class="pg-icon-btn pg-open-nav" data-action="toggle-nav" title="Open sidebar" aria-label="Open sidebar">${icon("sidebar", 18)}</button>
    <h1 id="pg-library-title" tabindex="-1">Artifacts</h1>
  </header>
  <div class="pg-library-body">
    <p class="pg-library-lead">The dashboards of your conversations and of the examples. Open one to see it live, in its conversation. <b>Certified</b> ones are reviewed and kept in the repository, for everyone; the others are personal: yours, and demos anyone can open.</p>
    <label class="pg-search" data-slot="library-search-box" hidden>${icon("search")}<input type="search" data-slot="library-search" placeholder="Search artifacts" aria-label="Search artifacts by title" autocomplete="off" spellcheck="false"></label>
    <div class="pg-art-filter" data-slot="library-filter" role="group" aria-label="Filter artifacts by output"></div>
    <p class="pg-library-count" data-slot="library-count" role="status" aria-live="polite"></p>
    <div data-slot="library-list"></div>
  </div>
</main>
<main class="pg-library pg-skills" data-slot="skills" aria-labelledby="pg-skills-title" hidden>
  <header class="pg-library-head">
    <button class="pg-icon-btn pg-open-nav" data-action="toggle-nav" title="Open sidebar" aria-label="Open sidebar">${icon("sidebar", 18)}</button>
    <h1 id="pg-skills-title" tabindex="-1">Skills</h1>
    <button type="button" class="pg-secondary pg-head-action" data-action="new-skill">${icon("plus", 16, 2)}New skill</button>
  </header>
  <div class="pg-library-body" data-slot="skills-index">
    <p class="pg-library-lead">A skill teaches the model a specific analysis, step by step. The model reads one when a question calls for it (get_skill), and keeps yours when you ask (save_skill). <b>Certified</b> skills are reviewed and kept in the repository, for everyone; the others are personal.</p>
    <label class="pg-search" data-slot="skills-search-box" hidden>${icon("search")}<input type="search" data-slot="skills-search" placeholder="Search skills" aria-label="Search skills by name and description" autocomplete="off" spellcheck="false"></label>
    <p class="pg-library-count" data-slot="skills-count" role="status" aria-live="polite"></p>
    <div data-slot="skills-list"></div>
  </div>
  <article class="pg-library-body pg-skill-page" data-slot="skill-page" aria-live="polite" hidden></article>
</main>
<div class="pg-modal" data-slot="how" data-action="close-modal" hidden>
  <div class="pg-dialog" role="dialog" aria-modal="true" aria-labelledby="pg-how-title">
    <button class="pg-icon-btn pg-close" data-action="close-modal" aria-label="Close">${icon("close", 18)}</button>
    <h2 id="pg-how-title">How this playground works</h2>
    ${howDiagram(data.model ? `Model (${data.model}, or recorded)` : "Model (recorded)")}
    <p>${data.model ? `A model, ${escapeHtml(data.model)},` : "A model"} calls the ${["", "one", "two", "three", "four", "five", "six"][(data.tools || []).length] || "four"} tools of an MCP server${data.mcp_url ? `: the same server Claude can connect to, at <code>${escapeHtml(data.mcp_url)}</code>` : ""}. The examples are recorded; signed in, your questions go to the model${data.model ? " live" : ", once one is connected"}. Everything after the model is real.</p>
    <p>Figures in the thread are frozen. A saved dashboard holds none: it asks again, with the rights of the profile in the account menu.</p>
    ${howEngines(data.engines)}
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
    <p class="pg-how-links"><a href="${escapeHtml(links.source)}" target="_blank" rel="noopener">${SOURCE_MARK}Source on GitHub</a><a href="${escapeHtml(links.guide)}" target="_blank" rel="noopener">Guide: a model in your app</a><a href="${escapeHtml(privacyUrl(links))}" target="_blank" rel="noopener">Privacy</a></p>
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

function create(root, data, { api, request, client, settings, auth }) {
  root.innerHTML = skeleton(data);
  const slot = (name) => root.querySelector(`[data-slot="${name}"]`);
  // The recorded ones, and those started here when a model is connected (`live`: their history goes to the model)
  const conversations = [...data.conversations];
  // What the root of the playground opens: the first example (the kit then gives it its address, chat/<id>)
  const opened = conversations[0];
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
  let periodDefault = false;
  // The conversation the engine was last chosen for: a conversation written for Cube or the exploration is shown with
  // that engine, from its first dashboard, however it is opened (the sidebar, its address, Back)
  let engineFor = null;
  function engineOfOpened(conversation) {
    if (conversation && conversation.id !== engineFor) { engineFor = conversation.id; ui.engine = engineOf(conversation) || ui.engine; }
  }
  // A conversation the kit opened by itself (a new one, at the address new): one of this page's, with a title to ask
  function adopt(conversation) {
    if (conversations.includes(conversation)) { return; }
    Object.assign(conversation, { live: true, untitled: !conversation.messages.length, source: conversation.source ?? null });
    conversations.unshift(conversation);
  }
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

  // The queries of the panel: one request per query (POST api/queries of the kit, by the client), each component draws
  // as soon as its own answer arrives, with the viewer and the engine of the page beside it (Playground.caller reads
  // them) and the dashboard it is of. A query on a view of the dashboard carries its SQL (`view`, added by the panel,
  // read in the HTML: the frame never gets it); the server checks it again at each run, as for the page of a saved artifact
  async function resolveQuery(spec, { artifact } = {}) {
    // Checked by embedDashboard (sanitizeSpec) like any other, then asked to Cube from this page
    if (viaCube()) { const { view, ...plain } = spec; return askCube(plain); }
    const excludeDiscounts = spec.params?.exclude_discounts === true || chat.panel.dashboard.state.options.exclude_discounts === true;
    const payload = { ...spec, params: excludeDiscounts ? { exclude_discounts: true } : {} };
    const rpcId = `r${++rpcSeq}`;
    const body = await client.queries({ [rpcId]: payload }, { artifact, body: { profile: ui.profile, engine: ui.engine } });
    data.last_batch = body.last_batch;
    const note = engineOpen?.querySelector("[data-last-query]");
    if (note) { note.innerHTML = lastQuery(); }
    const answer = body.answers?.[rpcId];
    if (!answer || answer.error) { throw new Error(answer?.error || "No answer"); }
    return { columns: answer.columns, rows: answer.rows, meta: answer.meta };
  }

  const model = data.model;
  // The account first: the one request function of the page reads its ID token (playground_account.js)
  const account = createAccount({ data, api, request, openDialog, toast: (text) => chat.toast(text), onChange: accountChanged });
  auth.token = account.token;
  const chat = createChat(root.querySelector(".pg-chat"), {
    conversation: opened,
    // One address per conversation and per artifact (chat/<id>, artifact/<id>, new), under the path of the playground
    // (api/settings of the kit gives it): reload, Back and Forward. The Artifacts and Skills pages are the playground's,
    // under the same path: the kit gives them to it (onRoute), the playground opens them with chat.navigate
    history: settings.history,
    titleSuffix: " · BI Components playground",
    onRoute: route,
    // The conversations the kit opens by their address: the examples and those of this visit, then those the user
    // keeps on the server (signed in)
    conversations: { open: openById },
    // The routes of the kit, through the one request function of the page; the shell is the playground's: no sidebar
    // of the kit, and its conversations are kept by api/conversations of the kit when signed in (keep(), below)
    api,
    request,
    sidebar: false,
    save: false,
    // The model of the server, as GET api/settings names it: its name as the status, or "No model connected"
    models: settings.models,
    // A question goes to POST api/ask (the playground's own route, which keeps the contract of the kit's) with the
    // engine and the viewer: the server runs the loop of the package, the model calling the tools of the MCP server.
    // It goes with the ID token of the user (`request`): the server counts it in their quota. The first answer of a
    // conversation of theirs comes with a short title the model wrote (`title`: one more short call, counted too).
    // The answer streams (Server-Sent Events): the kit shows the thinking, the text and the calls as they come; Stop
    // aborts it
    ask: (question, { onEvent, signal } = {}) => {
      const conversation = chat.conversation;
      return client.ask(question, { onEvent, signal, body: { engine: ui.engine, profile: ui.profile, title: Boolean(conversation.untitled) } })
        .then((answer) => {
          if (conversation.untitled && answer.title) { conversation.title = answer.title; conversation.untitled = false; }
          return answer;
        });
    },
    resolveQuery,
    note: model
      ? `The model calls the tools of the MCP server: ${escapeHtml((data.tools || []).join(", "))}. Queries are served by ${escapeHtml(data.server)}.`
      : `Recorded demo, no model connected. The tools, the visuals and the queries are real, served by ${escapeHtml(data.server)}.`,
    // The words of the panel are texts of the kit too
    texts: {
      noModel: "No model is connected to this playground",
      offline: "No model connected",
      empty: "No dashboard yet",
      emptyText: "No dashboard yet. Ask for one to filter, explore or keep: the model saves it with save_artifact, and it opens here.",
      codeText: "The HTML the model gave save_artifact: the same as a Claude artifact.",
    },
    // The frames load the bundle of the app, if api/settings gives one (`visual`, `dashboard`)
    visual: { ...settings.visual, resources: RESOURCES, lang: "en" },
    // The panel: the sandboxed frame of the live dashboard, and the rules every query of it goes through
    dashboard: {
      ...settings.dashboard,
      resources: RESOURCES,
      lang: "en",
      // A dashboard with output tags shows a tab per output (Email, Teams, Slack...), for one output too, the messages
      // first and open (a preview), and the files it renders are saved by this page, checked by embedDashboard (the
      // frame cannot download)
      outputs: "preview",
      downloads: true,
      // The links of a dashboard: the frame opens nothing itself, this page opens the guides only
      links: ["https://unytics.io/bi-components/guides/"],
      valuesMeasure: "orders",
      sanitizeParams: (params) => (params.exclude_discounts === true ? { exclude_discounts: true } : {}),
      state: { dateRange: rangeOf(ui.engine), theme: { mode: ui.theme }, variables: { profile: ui.profile, engine: ui.engine, locale: "en-GB" } },
    },
    // Another dashboard: the selection is reset; theme, viewer and engine are kept
    state(artifact, current) {
      engineOfOpened(chat?.conversation);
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
      adopt(chat.conversation);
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
      if (conversation.live) { adopt(conversation); }
      engineOfOpened(conversation);
      renderNav();
      renderMenu();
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
  // each to a destination of the user (their address, the webhooks of their Destinations). Kept on their copy of the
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
  // `kept`: what the dialog showed before Destinations opened over it (frequency, the destination of each output)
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
      <p class="pg-hint">You send to yourself only: your sign-in address, and your webhooks of <button type="button" class="pg-link" data-my-destinations>Destinations</button>, kept encrypted on the server.</p>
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
      // A new webhook, from the row of its output: the same API as the Destinations dialog, then chosen on that row (and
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
            const answer = await account.request("me/destinations", { method: "POST", json: { name: name.value.trim(), kind: one.dataset.kind, url: url.value.trim() } });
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
      // Destinations, over this dialog; then this dialog again, as it was
      dialog.querySelector("[data-my-destinations]").addEventListener("click", async () => {
        const state = { frequency: frequency.value, chosen: Object.fromEntries(deliveries().map((item) => [item.output, item.destination])) };
        close(undefined);
        await openDestinations();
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
            method: "POST", json: { deliveries: deliveries(), profile: ui.profile, engine: ui.engine },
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
            method: "POST", json: { frequency: frequency.value || null, deliveries: deliveries(), profile: ui.profile, engine: ui.engine },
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
  // What the playground keeps with a conversation of theirs, beside what the kit keeps: the engine it was written
  // with and the example it went on from (« from Sales overview »), its `metadata`, listed and given back with it
  function keep(conversation) {
    if (!account.state.user || !conversation.live) { return; }
    if (!conversation.mine) { conversation.mine = true; renderNav(); }   // kept on the server, under the id it was given
    conversation.metadata = { engine: ui.engine, source: conversation.source || null };
    client.conversations.save(conversation.id, savedConversation(conversation)).catch((error) => chat.toast(error.message));
  }
  let listed = false;
  async function accountChanged(state, pending) {
    renderSignIn();
    if (state.user && !listed) {
      listed = true;
      const { conversations: kept = [] } = await client.conversations.list({ limit: 100 }).catch(() => ({}));
      for (const summary of kept.reverse()) {
        if (conversations.some((item) => item.id === summary.id)) { continue; }
        conversations.unshift({ id: summary.id, title: summary.title, source: summary.metadata?.source || null, live: true, mine: true, stub: true, messages: [], history: [] });
      }
      renderNav();
    }
    if (!state.user && listed) {
      listed = false;
      for (let index = conversations.length - 1; index >= 0; index -= 1) { if (conversations[index].mine) { conversations.splice(index, 1); } }
      if (chat.conversation.mine) { openConversation(conversations.find((item) => !item.live) || conversations[0]); }
      renderNav();
    }
    if (libraryOpen) { loadMine(); renderLibrary(); }
    // Who reads the skills changed: the list (theirs, or none) is asked again, and what their model is told of them
    loadSkills({ fresh: true });
    modelInput = null;
    if (skillsOpen) {
      if (openedSkill) { showSkill(openedSkill, { focus: false }); } else { renderSkills(); }
    }
    if (pending?.action === "ask" && pending.question) {
      const input = chat.composer.querySelector("textarea");
      input.value = pending.question;
      input.dispatchEvent(new Event("input"));
    }
  }
  // The account, at the bottom of the sidebar: one button (who is signed in, or who is looking), and its menu, as in
  // the assistants: the address, the viewer to switch to, the Measures engine (its name beside it), Destinations, the theme of the
  // dashboards (a toggle in the menu: two choices, applied at once, no dialog), Admin, How it works, then Sign in or Sign out
  function renderSignIn() {
    renderNav();
    renderMenu();
  }

  const initials = (email) => (email.split("@")[0].split(/[._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("") || email[0] || "?").toUpperCase();

  function renderNav() {
    const entry = (conversation) => {
      const current = !libraryOpen && !skillsOpen && conversation.id === chat.conversation.id;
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
      ${(data.engines || []).length > 1 ? `<button class="pg-menu-item pg-menu-action" role="menuitem" tabindex="-1" data-action="engine" aria-haspopup="dialog">${icon("engine")}<span>Measures engine</span><small class="pg-menu-value">${escapeHtml(engineName())}</small></button>` : ""}
      <button class="pg-menu-item pg-menu-action" role="menuitem" tabindex="-1" data-action="destinations" aria-haspopup="dialog">${icon("send")}<span>Destinations</span>${account.state.me?.destinations ? `<small class="pg-menu-value">${account.state.me.destinations.length}</small>` : ""}</button>
      <div class="pg-menu-theme" role="group" aria-labelledby="pg-theme-label">${icon("theme")}<span id="pg-theme-label">Dashboard theme</span><span class="pg-menu-seg">${["light", "dark"].map((mode) =>
        `<button class="pg-menu-item" role="menuitemradio" tabindex="-1" data-action="theme" data-mode="${mode}" aria-checked="${mode === ui.theme}">${mode === "light" ? "Light" : "Dark"}</button>`).join("")}</span></div>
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

  // The choices of the account menu, each in a dialog of its own: Measures engine (what answers the queries, the last
  // query under it) and Destinations (where Send now and the schedules send); the theme of the dashboards is a toggle
  // in the menu itself
  function setEngine(id) {
    if (id === ui.engine) { return; }
    // Another engine: the dashboard asks again (a variable changed), and the server, or Cube from this page, answers;
    // on the period of that engine when its data have their own dates (Cube)
    const range = rangeOf(id);
    const moved = !periodDefault && JSON.stringify(range) !== JSON.stringify(rangeOf(ui.engine));
    ui.engine = id;
    const dashboard = chat.panel.dashboard;
    dashboard.setState({ variables: { ...dashboard.state.variables, engine: ui.engine }, ...(moved ? { dateRange: range } : {}) });
    renderMenu();
  }
  function setTheme(mode) {
    // Pushed to the running dashboards: no reload, no flicker, no query
    ui.theme = mode;
    chat.setTheme(ui.theme);
    renderMenu();
  }
  function lastQuery() {
    const batch = data.last_batch;
    return viaCube()
      ? "Queries go from this page to Cube, with the viewer's token."
      : batch ? `Last query: ${batch.engine_ms} ms in ${escapeHtml(BATCH_ENGINES[batch.engine] || "DuckDB")}` : "No query yet";
  }
  const engineName = () => (data.engines || []).find((item) => item.id === ui.engine)?.name || "";
  function openEngine() {
    const engines = data.engines || [];
    return openDialog(`<h2 id="pg-form-title">Measures engine</h2>
      <p class="pg-section-lead" id="pg-engine-lead">What answers the queries of the dashboards. The dashboards stay the same.</p>
      <div class="pg-cards" role="radiogroup" aria-labelledby="pg-form-title" aria-describedby="pg-engine-lead">${engines.map((item) => `<label class="pg-card${item.disabled ? " pg-off" : ""}"${item.disabled ? ` title="${escapeHtml(item.disabled)}"` : ""}>
        <input type="radio" name="engine" value="${escapeHtml(item.id)}"${item.id === ui.engine ? " checked data-focus" : ""}${item.disabled ? " disabled" : ""}>
        <span class="pg-card-text"><b>${escapeHtml(item.name)}</b><small>${item.disabled ? "Not configured on this server" : escapeHtml(item.description)}</small></span>
        <span class="pg-card-check">${icon("check", 16, 2.5)}</span></label>`).join("")}</div>
      <p class="pg-dialog-foot" data-last-query>${lastQuery()}</p>`,
    (dialog) => {
      dialog.classList.add("pg-engine-dialog");
      dialog.addEventListener("change", (event) => { if (event.target.name === "engine") { setEngine(event.target.value); } });
      engineOpen = dialog;
    }).finally(() => { engineOpen = null; });
  }
  let engineOpen = null;  // the Measures engine dialog, while it is open: its last query follows the dashboard
  async function openDestinations() {
    if (account.state.user) { await account.refresh(); }
    return openDialog(`<h2 id="pg-form-title">Destinations</h2>
      <p class="pg-section-lead">Where Send now and the schedules deliver: your email, your Slack, Teams or Google Chat webhooks. Dashboards are only sent to you.</p>
      <div data-destinations></div>`,
    (dialog, close) => {
      dialog.classList.add("pg-dest-dialog");
      renderDestinations(dialog.querySelector("[data-destinations]"), account, data.links.docs, () => { close(undefined); account.need("add destinations", openDestinations); });
    });
  }

  // Resolves true once the conversation is open (one of theirs is read from the server first)
  async function openKept(conversation) {
    try {
      const full = await client.conversations.open(conversation.id);
      Object.assign(conversation, { title: full.title, messages: full.messages, history: full.history, metadata: full.metadata,
                                    engine: full.metadata.engine, source: full.metadata.source || conversation.source, stub: false });
    }
    catch (error) { chat.toast(error.message); return false; }
    return openConversation(conversation);
  }

  function openConversation(conversation) {
    closeLibrary();
    closeSkills();
    if (conversation.stub) { return openKept(conversation); }
    // A conversation written for Cube or the exploration is shown with that engine
    engineOfOpened(conversation);
    chat.open(conversation);
    renderNav();
    renderMenu();
    return Promise.resolve(true);
  }

  // A conversation with the connected model: a new one, or one that goes on from a recorded conversation. Its id is
  // its own from the start (its address, chat/<id>, and its key on the server once kept)
  // A copy of an example is made once, at its first question: it is then the conversation open, and every question
  // after it (one resumed after signing in, a retry) goes on in it. Its title comes with its first answer
  function startLive(from = null) {
    const live = {
      id: newId(), title: from ? from.title : "New chat", live: true, untitled: true, source: from ? from.title : null,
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
    if (model) { if (empty) { openConversation(chat.conversation); } else { startLive(); } chat.composer.querySelector("textarea").focus(); }
    else { slot("modal").hidden = false; }
  }


  // ---------------------------------------------------------------- the Artifacts view
  // Every dashboard the user can open: theirs (GET api/artifacts of the kit, signed in), those of the conversations of this
  // visit not kept yet, and those of the examples (api/config). A card each: its outline (the rows of its components,
  // read from its HTML by the server: no frame, no query), its title, the conversation it comes from, its date and
  // version, the outputs it declares. A card opens its conversation, the dashboard in the panel. A search box filters
  // the titles of a long list; a row of chips, the outputs (artifacts?tab=email): a dashboard with two
  // outputs is under each, "Web only" is one that declares none. Three sections: Yours, Certified (the examples
  // reviewed and kept in the repository, for everyone) and Shared demos (the other examples: personal dashboards,
  // open to everyone, not certified); the search and the chips filter the three.
  let libraryOpen = false;
  let mineCards = null;       // the user's, from the server: null until asked
  let mineError = "";
  let mineRequest = 0;
  let mineFor = null;         // the user they are of (asked once for a sign-in, again each time the view opens)
  let mineLoading = null;
  const LIBRARY_SEARCH = 7;   // the search box, from this many artifacts
  // The kinds of the outputs, in the order of their tabs (src/outputs/kinds.js): the chips of the filter, the labels
  // of a card. The tag of each is output-<kind>, "_" written "-"
  const OUTPUT_LABELS = { email: "Email", teams: "Teams", slack: "Slack", google_chat: "Google Chat", xlsx: "Excel", png: "PNG" };
  const OUTPUT_FILTERS = { "": "All", ...OUTPUT_LABELS, web: "Web only" };
  let libraryOutput = "";     // the chip chosen: "" for all
  const localOutputs = new Map();   // id@version -> its kinds: the HTML of a card not saved yet, read once
  // The kinds a dashboard of this visit declares, read from its HTML as the server reads the others (stores.output_kinds)
  function outputsOf(part) {
    const key = `${part.id}@${part.version}`;
    if (!localOutputs.has(key)) {
      const page = new DOMParser().parseFromString(String(part.html || ""), "text/html");
      localOutputs.set(key, Object.keys(OUTPUT_LABELS).filter((kind) => page.querySelector(`output-${kind.replace("_", "-")}`)));
    }
    return localOutputs.get(key);
  }
  const outputsIn = (card, filter) => !filter || (filter === "web" ? !card.outputs?.length : Boolean(card.outputs?.includes(filter)));
  // Its address, under the playground: artifacts, and the chip chosen, ?tab=<kind> (changed in place: no new entry of the history)
  const libraryAddress = (output = libraryOutput) => `artifacts${output ? `?tab=${encodeURIComponent(output)}` : ""}`;
  const day = (when) => {
    const date = when ? new Date(when) : null;
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
  };
  // Titles compared without case nor accents
  const folded = (text) => String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  // The cards of the dashboards of the conversations of this visit that the server does not list (signed out, or not
  // kept yet): read from their messages
  function localCards(known) {
    const cards = [];
    for (const conversation of conversations) {
      if (!conversation.live || conversation.stub) { continue; }
      for (const [id, versions] of artifactsOf(conversation)) {
        const last = versions.at(-1);
        if (known.has(id)) { continue; }
        known.add(id);
        cards.push({ id, title: last.title || "Dashboard", version: last.version, conversation: { id: conversation.id, title: conversation.title }, outline: artifactOutline(last.html), outputs: outputsOf(last), local: true });
      }
    }
    return cards;
  }

  function librarySections() {
    const examples = data.artifacts || [];
    const known = new Set(examples.map((card) => card.id));
    // A dashboard of an example the user scheduled is in their store too: shown once, with the examples
    const mine = (mineCards || []).filter((card) => !known.has(card.id));
    mine.forEach((card) => known.add(card.id));
    const certified = examples.filter((card) => card.certified);
    const demos = examples.filter((card) => !card.certified);
    return { mine: [...mine, ...localCards(known)], certified, demos, all: [...mine, ...certified, ...demos] };
  }

  // Under a card: « Certified », or « Request certification » for any other dashboard or skill (yours or a demo)
  const certifiedMark = `<span class="pg-certified">${icon("certified", 15)}Certified</span>`;
  const certifyButton = (kind, id, title, style = "pg-certify") => `<button type="button" class="${style}" data-action="request-certification" data-kind="${kind}" data-id="${escapeHtml(id)}" data-title="${escapeHtml(title)}">Request certification</button>`;

  function renderLibrary() {
    const { mine, certified, demos, all } = librarySections();
    const total = all.length;
    const search = slot("library-search");
    slot("library-search-box").hidden = total < LIBRARY_SEARCH && !search.value;
    const query = folded(search.value.trim());
    const titled = (card) => !query || folded(card.title).includes(query);
    const match = (card) => titled(card) && outputsIn(card, libraryOutput);
    renderOutputFilter(all, titled);
    const card = (item) => {
      const from = item.conversation?.title ? `from ${item.conversation.title}` : item.local ? "" : "Opened on its own";
      const meta = [day(item.updated_at || item.created_at), item.version > 1 ? `version ${item.version}` : "", item.local ? "not saved yet" : ""].filter(Boolean).join(" · ");
      // The card of the kit (artifactCardHtml of bi-components/chat): its outline, its title, the kinds of its outputs
      return artifactCardHtml(item, { tags: (item.outputs || []).map((kind) => OUTPUT_LABELS[kind] || kind), details: [from, meta],
                                      foot: item.certified ? certifiedMark : certifyButton("artifact", item.id, item.title || "Dashboard") });
    };
    const section = (id, label, items, empty) => {
      const shown = items.filter(match);
      if (!shown.length && !empty) { return ""; }
      return `<section class="pg-art-section" aria-labelledby="pg-art-${id}"><h2 class="pg-art-label" id="pg-art-${id}">${label}</h2>
        ${shown.length ? `<ul class="bic-cards" role="list">${shown.map(card).join("")}</ul>` : `<p class="pg-art-empty">${empty}</p>`}</section>`;
    };
    const signedIn = Boolean(account.state.user);
    const mineEmpty = !signedIn ? "" : mineCards === null && !mineError ? "Loading your artifacts…" : mineError || (query || libraryOutput ? "" : "None yet: ask the model for a dashboard to keep, it lands here.");
    const shownCount = all.filter(match).length;
    const kind = libraryOutput === "web" ? "for the web only" : libraryOutput ? `with ${libraryOutput === "email" ? "an" : "a"} ${OUTPUT_FILTERS[libraryOutput]} output` : "";
    const none = [`No artifact${kind ? ` ${kind}` : ""}`, query ? ` matches “${escapeHtml(search.value.trim())}”` : "", "."].join("");
    slot("library-list").innerHTML = section("mine", "Yours", mine, mineEmpty) + section("certified", "Certified", certified, "") + section("demos", "Shared demos", demos, "")
      + ((query || libraryOutput) && !shownCount ? `<p class="pg-art-none">${none}${libraryOutput ? ` <button type="button" class="pg-link" data-action="library-output" data-output="">Show all artifacts</button>` : ""}</p>` : "");
    slot("library-count").textContent = query || libraryOutput ? `${shownCount} of ${total} artifact${total === 1 ? "" : "s"}` : `${total} artifact${total === 1 ? "" : "s"}`;
  }

  // The chips of the filter: All, then each kind some artifact declares (and the one chosen), with the number of the
  // artifacts of that kind whose title matches the search. One choice at a time: buttons with aria-pressed
  function renderOutputFilter(cards, titled) {
    const box = slot("library-filter");
    const chips = Object.entries(OUTPUT_FILTERS).filter(([filter]) => !filter || filter === libraryOutput || cards.some((card) => outputsIn(card, filter)));
    box.hidden = chips.length < 3 && !libraryOutput;   // All and one kind: every artifact is of it, nothing to filter
    const focused = box.contains(document.activeElement) ? document.activeElement.dataset.output : null;
    box.innerHTML = chips.map(([filter, label]) => `<button type="button" class="pg-art-chip" data-action="library-output" data-output="${filter}" aria-pressed="${filter === libraryOutput}">${escapeHtml(label)}<span class="pg-art-chip-count">${cards.filter((card) => titled(card) && outputsIn(card, filter)).length}</span></button>`).join("");
    if (focused !== null && focused !== undefined) { box.querySelector(`[data-output="${focused}"]`)?.focus(); }
  }

  function setLibraryOutput(filter) {
    libraryOutput = Object.hasOwn(OUTPUT_FILTERS, filter) ? filter : "";
    if (libraryOpen) { chat.navigate(libraryAddress(), { replace: true }); }
  }

  function loadMine({ fresh = false } = {}) {
    const uid = account.state.user?.uid || null;
    if (!uid) { mineCards = null; mineError = ""; mineFor = null; return null; }
    if (mineFor === uid && (mineLoading || (!fresh && mineCards))) { return mineLoading; }
    mineFor = uid;
    const asked = ++mineRequest;
    mineLoading = client.artifacts.list({ limit: 100 }).then(({ artifacts = [] }) => {
      if (asked === mineRequest) { mineCards = artifacts; mineError = ""; }
    }, (error) => {
      if (asked === mineRequest) { mineError = `Your artifacts could not be loaded: ${error.message}`; }
    }).finally(() => {
      if (asked === mineRequest) { mineLoading = null; if (libraryOpen) { renderLibrary(); } }
    });
    return mineLoading;
  }

  function openLibrary({ focus = true, fresh = true } = {}) {
    closeSkills();
    libraryOpen = true;
    root.dataset.view = "library";
    slot("library").hidden = false;
    slot("artifacts-item").setAttribute("aria-current", "page");
    if (narrow()) { root.dataset.nav = "closed"; }
    if (!account.state.user) { mineCards = null; }
    renderLibrary();
    renderNav();
    if (focus) { root.querySelector("#pg-library-title").focus({ preventScroll: true }); }
    account.ready.then(() => loadMine({ fresh }));
  }

  function closeLibrary() {
    if (!libraryOpen) { return; }
    libraryOpen = false;
    delete root.dataset.view;
    slot("library").hidden = true;
    slot("artifacts-item").setAttribute("aria-current", "false");
  }

  // A card: its conversation, the dashboard in the panel; one of no conversation, on its own
  async function openArtifact(id) {
    const { mine, all } = librarySections();
    const item = all.find((card) => card.id === id);
    if (!item) { return; }
    let conversation = item.conversation && conversations.find((one) => one.id === item.conversation.id);
    if (item.conversation && !conversation && mine.includes(item)) {
      conversation = { id: item.conversation.id, title: item.conversation.title, live: true, mine: true, stub: true, messages: [], history: [] };
      conversations.unshift(conversation);
    }
    // In no conversation: alone, on the whole width (artifact/<id>)
    if (!conversation) { chat.showArtifact(id).catch(() => chat.toast("This dashboard is no longer on the server")); return; }
    if (!await openConversation(conversation)) { return; }
    const version = artifactsOf(chat.conversation).get(id)?.at(-1)?.version;
    if (version !== undefined) { chat.showArtifact(id, version); }
  }

  // ---------------------------------------------------------------- the Skills view
  // The skills the model may read (get_skill), as GET api/skills of the kit lists them for whoever asks
  // (Playground.caller): the certified ones (skills/ of the repository: reviewed, read-only, everyone's), the demo ones
  // (data/skills: not certified, everyone's) and, signed in, the user's own: those save_skill keeps, from any of their
  // conversations. The section of each is the `kind` of its metadata (stores.py; theirs have none). A card each: its
  // name, its description, its date; the same search box as the Artifacts view, on the names and descriptions. A card
  // opens the skill (skills/<id>, GET api/skills/{id}): its instructions, rendered from their markdown
  // by the chat kit (textHtml escapes everything: no HTML of a skill reaches the page), « Use in a new conversation »,
  // and « Request certification » for one that is not certified. « New skill » opens a conversation that helps write
  // one, which the model keeps with save_skill. The item shows when there are skills, or when the user is signed in
  // (they may always write one).
  let skillsOpen = false;
  let skillList = null;       // from the server: null until asked
  let skillsError = "";
  let skillsRequest = 0;
  let skillsLoading = null;
  let openedSkill = null;     // the id of the skill shown, null for the list
  const SKILLS_SEARCH = 3;    // the search box, from this many skills
  const SKILL_KINDS = { mine: "Yours", certified: "Certified", demo: "Shared demo" };
  // What « New skill » starts with: the request, and the answer that frames the conversation (in its history too: the
  // model goes on from it)
  const SKILL_REQUEST = "Help me write a new skill.";
  const SKILL_GUIDE = `Let's write a skill together: a method I follow each time you ask for this kind of analysis, in any conversation.

Tell me, in your own words:
1. **The question** it answers, and when to use it.
2. **The figures**: the measures, the breakdowns (country, channel, category) and the period.
3. **The steps**, and what the answer should show.

I will draft it (a short name, a description of when to use it, the steps), try it on the data and show it to you. Once you agree, I save it with save_skill: it is then yours, under Skills.`;

  const kindOf = (skill) => skill.metadata?.kind || "mine";

  function renderSkillsItem() {
    slot("skills-item").hidden = !(skillList?.length || account.state.user);
  }

  function skillSections() {
    const listed = skillList || [];
    // Each skill has its id: two of the same name (a certified one, one of theirs) are both listed, as the model reads them
    const mine = listed.filter((skill) => kindOf(skill) === "mine");
    const certified = listed.filter((skill) => kindOf(skill) === "certified");
    const demos = listed.filter((skill) => kindOf(skill) === "demo");
    return { mine, certified, demos, all: [...mine, ...certified, ...demos] };
  }

  function renderSkills() {
    const { mine, certified, demos, all } = skillSections();
    const search = slot("skills-search");
    slot("skills-search-box").hidden = all.length < SKILLS_SEARCH && !search.value;
    const query = folded(search.value.trim());
    const match = (skill) => !query || folded(`${skill.name} ${skill.description}`).includes(query);
    const card = (skill) => skillCardHtml(skill, { details: [skill.updated_at ? `Updated ${day(skill.updated_at)}` : ""],
                                                   foot: kindOf(skill) === "certified" ? certifiedMark : certifyButton("skill", skill.id, skill.name) });
    const section = (id, label, items, empty) => {
      const shown = items.filter(match);
      if (!shown.length && !empty) { return ""; }
      return `<section class="pg-art-section" aria-labelledby="pg-skills-${id}"><h2 class="pg-art-label" id="pg-skills-${id}">${label}</h2>
        ${shown.length ? `<ul class="bic-cards pg-skill-grid" role="list">${shown.map(card).join("")}</ul>` : `<p class="pg-art-empty">${empty}</p>`}</section>`;
    };
    const signedIn = Boolean(account.state.user);
    const mineEmpty = !signedIn ? "" : skillList === null && !skillsError ? "Loading your skills…" : skillsError || (query ? "" : "None yet: ask the model to keep a way of analysing as a skill, or write one with New skill.");
    const shownCount = all.filter(match).length;
    slot("skills-list").innerHTML = section("mine", "Yours", mine, mineEmpty) + section("certified", "Certified", certified, "") + section("demos", "Shared demos", demos, "")
      + (query && !shownCount ? `<p class="pg-art-none">No skill matches “${escapeHtml(search.value.trim())}”.</p>` : "")
      + (!all.length && !signedIn ? '<p class="pg-art-empty">No skill yet.</p>' : "");
    slot("skills-count").textContent = query ? `${shownCount} of ${all.length} skill${all.length === 1 ? "" : "s"}` : `${all.length} skill${all.length === 1 ? "" : "s"}`;
  }

  // GET api/skills, at the start and each time who reads them changes; the last asked wins
  function loadSkills({ fresh = false } = {}) {
    if (skillsLoading || (!fresh && skillList)) { return skillsLoading; }
    const asked = ++skillsRequest;
    skillsLoading = account.ready.then(() => client.skills.list()).then(({ skills = [] }) => {
      if (asked === skillsRequest) { skillList = skills; skillsError = ""; }
    }, (error) => {
      if (asked === skillsRequest) { skillsError = `The skills could not be loaded: ${error.message}`; }
    }).finally(() => {
      if (asked === skillsRequest) {
        skillsLoading = null;
        renderSkillsItem();
        if (skillsOpen && !openedSkill) { renderSkills(); }
      }
    });
    return skillsLoading;
  }

  function openSkills({ focus = true, fresh = true, skill = null } = {}) {
    closeLibrary();
    skillsOpen = true;
    root.dataset.view = "library";
    slot("skills").hidden = false;
    slot("skills-item").setAttribute("aria-current", "page");
    if (narrow()) { root.dataset.nav = "closed"; }
    showSkill(skill, { focus });
    renderNav();
    loadSkills({ fresh });
  }

  function closeSkills() {
    if (!skillsOpen) { return; }
    skillsOpen = false;
    openedSkill = null;
    if (!libraryOpen) { delete root.dataset.view; }
    slot("skills").hidden = true;
    slot("skills-item").setAttribute("aria-current", "false");
  }

  // The list (id null), or one skill, read from the server by its id: certified, the user's own, or a demo, as the model reads it
  let skillRequest = 0;
  function showSkill(id, { focus = true } = {}) {
    openedSkill = id || null;
    const page = slot("skill-page");
    slot("skills-index").hidden = Boolean(openedSkill);
    page.hidden = !openedSkill;
    const asked = ++skillRequest;
    if (!openedSkill) {
      page.replaceChildren();
      renderSkills();
      if (focus) { root.querySelector("#pg-skills-title").focus({ preventScroll: true }); }
      return Promise.resolve();
    }
    const back = `<button type="button" class="pg-back" data-action="skills">${icon("back", 16, 2)}All skills</button>`;
    page.innerHTML = `${back}<p class="pg-hint">Loading…</p>`;
    return account.ready.then(() => client.skills.open(openedSkill)).then((skill) => {
      if (asked !== skillRequest) { return; }
      const kind = kindOf(skill);
      const badge = kind === "certified" ? certifiedMark : `<span class="pg-badge">${escapeHtml(SKILL_KINDS[kind] || "")}</span>`;
      page.innerHTML = `${back}
        <header class="pg-skill-head"><h2 id="pg-skill-name" tabindex="-1">${escapeHtml(skill.name)}</h2>${badge}</header>
        <p class="pg-skill-lead">${escapeHtml(skill.description)}</p>
        ${skill.updated_at ? `<p class="pg-skill-meta">Updated ${escapeHtml(day(skill.updated_at))}</p>` : ""}
        <div class="pg-skill-actions">
          <button type="button" class="pg-primary" data-action="use-skill" data-id="${escapeHtml(skill.id)}" data-name="${escapeHtml(skill.name)}">${icon("chat", 16, 2)}Use in a new conversation</button>
          ${kind === "certified" ? "" : certifyButton("skill", skill.id, skill.name, "pg-secondary")}
          ${(skill.actions || []).includes("delete") ? `<button type="button" class="pg-secondary pg-danger" data-action="delete-skill" data-id="${escapeHtml(skill.id)}" data-name="${escapeHtml(skill.name)}">${icon("trash")}Delete</button>` : ""}
        </div>
        <div class="pg-skill-body">${textHtml(skill.body)}</div>`;
      if (focus) { page.querySelector("#pg-skill-name").focus({ preventScroll: true }); }
    }, (error) => {
      if (asked !== skillRequest) { return; }
      page.innerHTML = `${back}<p class="pg-art-empty">${error.status === 404 ? `No skill has the id “${escapeHtml(openedSkill)}”${account.state.user ? "" : ": sign in to open one of yours"}.` : escapeHtml(error.message)}</p>`;
    });
  }

  // « Use in a new conversation »: a new chat, its question begun with the skill to follow; the user writes the rest
  function useSkill(id, name) {
    if (!model) { slot("modal").hidden = false; return; }
    const empty = chat.conversation.live && !chat.conversation.messages.length;
    if (empty) { openConversation(chat.conversation); } else { startLive(); }
    const input = chat.composer.querySelector("textarea");
    input.value = `Follow the skill ${name} (id ${id}): `;
    input.dispatchEvent(new Event("input"));
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  // « New skill »: a conversation of the user whose first answer frames the writing of a skill; the model ends it with
  // save_skill. It needs an account (the skill is kept for them) and a model
  async function newSkill() {
    if (!model) { slot("modal").hidden = false; return; }
    if (!await account.need("write a skill", newSkill)) { return; }
    const live = {
      id: newId(), title: "New skill", live: true, untitled: true, source: null,
      messages: [{ role: "user", text: SKILL_REQUEST }, { role: "assistant", parts: [{ type: "text", text: SKILL_GUIDE }] }],
      history: [{ role: "user", content: SKILL_REQUEST }, { role: "assistant", content: SKILL_GUIDE }],
    };
    conversations.unshift(live);
    openConversation(live);
    chat.composer.querySelector("textarea").focus();
  }

  async function deleteSkill(id, name) {
    const yes = await openDialog(`<h2 id="pg-form-title">Delete this skill?</h2>
      <p>“${escapeHtml(name)}” is deleted for good: the model no longer reads it.</p>
      <div class="pg-dialog-actions"><button type="button" class="pg-secondary" data-close>Cancel</button><button type="button" class="pg-primary pg-danger-fill" data-yes>Delete</button></div>`,
    (dialog, close) => { dialog.querySelector("[data-yes]").addEventListener("click", () => close(true)); });
    if (!yes) { return; }
    try { await client.skills.delete(id); }
    catch (error) { if (error.status !== 404) { chat.toast(error.message); return; } }
    skillList = (skillList || []).filter((skill) => skill.id !== id);
    showSkill(null);
    chat.toast("Skill deleted");
  }

  // « Request certification », on a dashboard or a skill that is not certified. In this version the page only says
  // how it will go: a review, through a pull request that adds it to the repository (the certified examples of
  // record.py, the folder skills/), approved by a maintainer. No backend yet: nothing is sent, nothing is kept.
  function requestCertification(kind, title) {
    return openDialog(`<h2 id="pg-form-title">Request certification</h2>
      <p>Certified ${kind === "skill" ? "skills" : "dashboards"} are reviewed, then kept in the repository and offered to everyone, read-only.</p>
      <p>Certifying “${escapeHtml(title)}” will go through a review: a pull request to the repository, approved by a maintainer. <b>Coming next</b>: nothing is sent yet.</p>
      <div class="pg-dialog-actions"><button type="button" class="pg-primary" data-close data-focus>OK</button></div>`,
    (dialog) => dialog.classList.add("pg-certify-dialog"));
  }

  // "How it works": what the model is given, as the server sends it (GET api/model-input of the kit, for whoever
  // asks: their skills in the prompt): the system prompt, and the tools of the MCP server with their descriptions.
  // Asked the first time the dialog opens; shown as text
  let modelInput = null;
  function loadModelInput() {
    if (modelInput) { return; }
    const body = slot("model-input-body");
    modelInput = account.ready.then(() => client.modelInput())
      .then(({ system: prompt, tools }) => {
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
        try { await client.conversations.rename(conversation.id, title); }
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
    try { await client.conversations.delete(conversation.id); }
    catch (error) { if (error.status !== 404) { chat.toast(error.message); return; } }
    conversations.splice(conversations.indexOf(conversation), 1);
    if (chat.conversation === conversation) { openConversation(conversations.find((item) => !item.live) || conversations[0]); }
    renderNav();
    chat.toast("Conversation deleted");
  }

  const actions = {
    "new-chat": newChat,
    // The pages of the playground, each at its address (a new entry of the history): route() shows them
    artifacts: () => chat.navigate(libraryAddress()),
    skills: () => chat.navigate("skills"),
    "open-skill": (target) => chat.navigate(`skills/${encodeURIComponent(target.dataset.id)}`),
    "use-skill": (target) => useSkill(target.dataset.id, target.dataset.name),
    "new-skill": () => newSkill(),
    "delete-skill": (target) => deleteSkill(target.dataset.id, target.dataset.name),
    "request-certification": (target) => requestCertification(target.dataset.kind, target.dataset.title),
    "open-artifact": (target) => openArtifact(target.dataset.id),
    "library-output": (target) => {
      const wasChip = target.classList.contains("pg-art-chip");
      setLibraryOutput(target.dataset.output);
      if (!wasChip) { slot("library-filter").querySelector('[aria-pressed="true"]')?.focus(); }
    },
    "sign-in": () => account.need("ask the model and send dashboards"),
    "sign-out": () => account.signOut(),
    engine: () => openEngine(),
    destinations: () => openDestinations(),
    theme(target) {
      // The menu stays open: the dashboards change behind it, the choice keeps the focus
      setTheme(target.dataset.mode);
      slot("menu").querySelector(`[data-action="theme"][data-mode="${target.dataset.mode}"]`)?.focus();
    },
    admin: () => openAdmin(account, openDialog, (text) => chat.toast(text)),
    "how-it-works": () => {
      howReturn = document.activeElement;
      slot("how").hidden = false;
      slot("how").querySelector(".pg-close").focus();
      loadModelInput();
    },
    "how-engine": () => { closeModals(); openEngine(); },
    "close-modal": (target, event) => {
      if (target !== slot("modal") && target !== slot("how") || event.target === target) { closeModals(); }  // not a click inside the dialog
    },
    "toggle-nav": () => { root.dataset.nav = root.dataset.nav === "open" ? "closed" : "open"; },
    "toggle-menu": () => setMenu(slot("menu").hidden),
    "row-menu": (target) => (rowMenuFor === target.dataset.id ? closeRowMenu(true) : openRowMenu(target)),
    conversation(target) {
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
    const inMenu = target && slot("menu").contains(target);
    if (!event.target.closest(".pg-account") || inMenu && target.dataset.action !== "theme") { setMenu(false, { restore: Boolean(inMenu) }); }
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

  renderSignIn();
  account.start();
  loadSkills();   // the Skills item shows once there are some (or once signed in)
  // The address of the page is the kit's to read (chat.ready: what it names is shown); then a page opened by the user
  // takes the focus
  let started = false;
  chat.ready.then(() => { started = true; });

  // A page of the playground, by its address under the path of the playground (onRoute of the kit: at the start, on
  // Back and Forward, after chat.navigate): true when it is one; null when the kit shows a conversation or an artifact
  function route(url) {
    if (url === null) { closeLibrary(); closeSkills(); renderNav(); return false; }
    const path = url.pathname.slice(settings.history.base.length);
    if (path === "artifacts") {
      libraryOutput = Object.hasOwn(OUTPUT_FILTERS, url.searchParams.get("tab") || "") ? url.searchParams.get("tab") || "" : "";
      if (libraryOpen) { renderLibrary(); } else { openLibrary({ focus: started, fresh: started }); }
      return true;
    }
    const skill = /^skills(?:\/([^/]+))?$/.exec(path);
    if (skill) {
      const id = skill[1] ? decodeURIComponent(skill[1]) : null;
      if (skillsOpen) { showSkill(id, { focus: started }); } else { openSkills({ focus: started, fresh: started, skill: id }); }
      return true;
    }
    return false;
  }

  // A conversation by its id (the address chat/<id>): an example or one of this visit, else one the user keeps on
  // the server, once the account is known. 404 for any other: the kit opens a new conversation and says so
  async function openById(id) {
    await account.ready;
    const held = conversations.find((one) => one.id === id);
    if (held && !held.stub) { return held; }
    if (held || account.state.user) {
      const full = await client.conversations.open(id);
      const conversation = held || { id, live: true, mine: true, messages: [], history: [] };
      Object.assign(conversation, { title: full.title, messages: full.messages, history: full.history, metadata: full.metadata,
                                    engine: full.metadata.engine, source: full.metadata.source || conversation.source || null, stub: false });
      if (!held) { conversations.unshift(conversation); renderNav(); }
      return conversation;
    }
    throw Object.assign(new Error("No such conversation"), { status: 404 });
  }
  slot("skills-search").addEventListener("input", renderSkills);
  slot("skills-search").addEventListener("keydown", (event) => {
    if (event.key === "Escape" && event.target.value) { event.preventDefault(); event.stopPropagation(); event.target.value = ""; renderSkills(); }
  });
  slot("library-search").addEventListener("input", renderLibrary);
  slot("library-search").addEventListener("keydown", (event) => {
    // Escape clears the search first
    if (event.key === "Escape" && event.target.value) { event.preventDefault(); event.stopPropagation(); event.target.value = ""; renderLibrary(); }
  });
  return () => {
    chat.destroy();
    root.removeEventListener("click", onClick);
    document.removeEventListener("keydown", onKey);
    root.replaceChildren();
  };
}

// ---------------------------------------------------------------- plain HTTP
// One request function for the whole page: the routes of the kit (createChat, createClient) and the playground's own
// (account.request) all go through it, and it adds the ID token of the signed-in user, once the account is made
// (`auth.token`, from playground_account.js). Then GET api/config (the playground's) and api/settings (the kit's) once.
export async function startHttp(root, { api = "api" } = {}) {
  const auth = { token: async () => null };
  const request = async (url, { headers, ...init } = {}) => {
    const token = await auth.token();
    return defaultRequest(url, { ...init, headers: { ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  };
  const client = createClient({ api, request, texts: { noModel: "No model is connected to this playground" } });
  const loadConfig = async () => {
    const response = await request(`${api}/config`);
    if (!response.ok) { throw new Error(`The playground could not load its configuration (HTTP ${response.status})`); }
    return response.json();
  };
  const [config, settings] = await Promise.all([loadConfig(), client.settings()]);
  return create(root, { ...config, model: settings.models?.[0] ?? null, last_batch: null }, { api, request, client, settings, auth });
}
