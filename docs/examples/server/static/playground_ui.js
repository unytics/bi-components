// The interface of the playground: a chat assistant whose answers are written with the tools of the MCP server, and
// a side panel for the dashboards it saves. The same model as in Claude:
//
//   - the thread: the messages stay in this page. Each visual of an answer (a result of show_dashboard) is a sandboxed
//     frame of its own, under the text, with the figures the server wrote in it (table="q_..."): frozen, it asks
//     nothing, as a visual of a conversation in Claude;
//   - the panel: a live dashboard (a result of save_artifact), shown as the page of a saved artifact shows it, whose
//     queries go to the server (api/queries) with the rights of the viewer, by the engine they chose.
//
// It runs in the page, with the privileges of the page, so it never puts dashboard HTML in the page itself: a
// dashboard only ever lives in <iframe sandbox="allow-scripts">, created by embedDashboard. The look is
// conversation.css of the library (the thread, the visuals, the cards, the panel), which the page of a saved artifact
// links too, and layout.css and Inter in every frame.
//
// Served by docs/examples/server (playground.py). It talks to the server through two functions:
//   - `send(batch)`: the queries of the panel still waiting for an answer, `{ seq, profile, engine, queries: { id: query } }`
//   - `settle(inst, answers)`: their answers, `{ id: { rows, meta } | { error } }`
// `startHttp` plugs them on plain HTTP: GET api/config once, POST api/queries for each batch, POST api/ask for a
// question, GET api/artifacts/{id} for a dashboard opened by its address (?artifact=...).
//
// One engine is not on the server: Cube. With it, this page answers the queries of the panel itself, as a Host with
// DuckDB-WASM does: each query of the frame, checked by embedDashboard, goes to Cube with the token of the viewer
// (createCubeEngine of bi-components/cube). The frame keeps no network access and never sees a token.
import { embedDashboard, extractViews } from "__BI_COMPONENTS_HOST__";

// The Cube engine of BI Components (src/connectors/cube.js), loaded when Cube is first chosen
const CUBE_MODULE = "__BI_COMPONENTS_CUBE__";

// What every dashboard gets besides BI Components, layout.css and Inter (`resources` of embedDashboard)
const RESOURCES = __RESOURCES__;
const COALESCING_WINDOW_MS = 10;
// What a tag of a visual of the conversation that cites no result shows: a visual asks nothing (as src/mcp_app.js)
const FROZEN = 'A visual of the conversation shows the results of query_data only (table="q_..."): ask for a live dashboard.';

const ICONS = {
  sidebar: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  book: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  sparkles: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
  code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  external: '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
  chevrons: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  retry: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  send: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  expand: '<path d="M15 3h6v6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/><path d="M9 21H3v-6"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  dashboard: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
};
const icon = (name, size = 16, stroke = 1.75) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
const escapeHtml = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const paragraphs = (text) => text.split(/\n{2,}/).map((part) => `<p>${escapeHtml(part)}</p>`).join("");
const narrow = () => window.matchMedia("(max-width: 920px)").matches;

// Colors for the "Code" view (<span data-token> of conversation.css). The source is escaped first: it is shown as
// text, never interpreted.
function highlight(source) {
  return escapeHtml(source)
    .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span data-token="comment">$1</span>')
    .replace(/(&lt;\/?)([a-zA-Z][\w-]*)/g, '$1<span data-token="tag">$2</span>')
    .replace(/([\w-]+)=(&quot;[^&]*?&quot;)/g, '<span data-token="attr">$1</span>=<span data-token="string">$2</span>');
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
  <a class="pg-nav-item" href="${escapeHtml(links.readme)}" target="_blank" rel="noopener">${icon("code")}How it is built<span class="pg-ext">${icon("external", 14)}</span></a>
  <a class="pg-nav-item" href="${escapeHtml(links.docs)}" target="_blank" rel="noopener">${icon("book")}Documentation<span class="pg-ext">${icon("external", 14)}</span></a>
  <a class="pg-nav-item" href="${escapeHtml(links.source)}" target="_blank" rel="noopener">${icon("code")}Source on GitHub<span class="pg-ext">${icon("external", 14)}</span></a>
  <div class="pg-recents"><div class="pg-label">Recents</div><div data-slot="recents"></div></div>
  <div class="pg-account">
    <div class="pg-menu" data-slot="menu" role="menu" hidden></div>
    <button class="pg-account-btn" data-action="toggle-menu" aria-haspopup="menu" aria-expanded="false" data-slot="account"></button>
  </div>
</aside>
<main class="pg-main">
  <bi-panel-header>
    <button class="pg-icon-btn pg-open-nav" data-action="toggle-nav" title="Open sidebar" aria-label="Open sidebar">${icon("sidebar", 18)}</button>
    <bi-panel-title class="pg-title"><span data-slot="title"></span><i class="pg-badge" data-slot="recorded" title="No model is running: this conversation was recorded">Recorded</i></bi-panel-title>
    <bi-panel-actions><button data-action="open-panel" data-slot="open-panel" hidden>${icon("dashboard")}Dashboard</button></bi-panel-actions>
  </bi-panel-header>
  <div class="pg-scroll"><bi-conversation class="pg-thread" data-slot="thread"></bi-conversation></div>
  <div class="pg-composer-wrap">
    <form class="pg-composer">
      <textarea rows="1" placeholder="Reply..." aria-label="Reply"></textarea>
      <div class="pg-composer-bar">
        <button type="button" class="pg-icon-btn" data-action="new-chat" title="Add content" aria-label="Add content">${icon("plus", 18)}</button>
        <span class="pg-model"${data.model ? ' data-connected="true"' : ""}><i></i>${data.model ? escapeHtml(data.model) : "No model connected"}</span>
        <button type="submit" class="pg-send" title="Send" aria-label="Send" disabled>${icon("send", 18, 2.25)}</button>
      </div>
    </form>
    <p class="pg-note">${data.model
      ? `The model calls the tools of the MCP server: ${escapeHtml((data.tools || []).join(", "))}. Queries are served by ${escapeHtml(data.server)}.`
      : `Recorded demo, no model connected. The tools, the visuals and the queries are real, served by ${escapeHtml(data.server)}.`}</p>
  </div>
</main>
<bi-artifact-panel role="region" aria-label="Dashboard">
  <bi-panel-header>
    <button class="pg-back" data-action="close-panel" title="Back to the conversation" aria-label="Back to the conversation">${icon("left", 18)}<span class="pg-back-label">Chat</span></button>
    <bi-segmented role="group" aria-label="View">
      <button data-action="view" data-view="preview">Preview</button>
      <button data-action="view" data-view="code">Code</button>
      <button data-action="view" data-view="prompt">Prompt</button>
    </bi-segmented>
    <bi-panel-title data-slot="panel-title"></bi-panel-title>
    <bi-versions>
      <button data-action="version" data-step="-1" title="Previous version" aria-label="Previous version">${icon("left")}</button>
      <span data-slot="version"></span>
      <button data-action="version" data-step="1" title="Next version" aria-label="Next version">${icon("right")}</button>
    </bi-versions>
    <bi-panel-actions>
      <button data-action="copy-code" data-slot="copy" title="Copy" aria-label="Copy">${icon("copy")}<span class="pg-long">Copy</span></button>
      <button class="pg-wide-on" data-action="toggle-wide" title="Show the dashboard alone, without the conversation">${icon("expand")}Expand</button>
      <button class="pg-wide-off" data-action="toggle-wide" title="Bring the conversation back">${icon("chat")}Show conversation</button>
      <button class="pg-icon-btn" data-action="close-panel" title="Close" aria-label="Close the dashboard">${icon("close", 18)}</button>
    </bi-panel-actions>
  </bi-panel-header>
  <bi-panel-body>
    <div class="bic-host-root" data-view="preview"></div>
    <bi-code-view data-view="empty" hidden><p>No dashboard yet. Ask for one to filter, explore or keep: the model saves it with save_artifact, and it opens here.</p></bi-code-view>
    <bi-code-view data-view="code" hidden><p>The HTML the model gave save_artifact: the same as a Claude artifact.</p><pre data-slot="code"></pre></bi-code-view>
    <bi-code-view data-view="prompt" hidden>
      <p>What a model is given: the system prompt of this page, and what the tool bi_components_reference answers with the engine chosen. The tools are those of the MCP server.</p>
      <pre data-slot="prompt"></pre>
    </bi-code-view>
  </bi-panel-body>
</bi-artifact-panel>
<div class="pg-modal" data-slot="how" data-action="close-modal" hidden>
  <div class="pg-dialog" role="dialog" aria-modal="true" aria-labelledby="pg-how-title">
    <button class="pg-icon-btn pg-close" data-action="close-modal" aria-label="Close">${icon("close", 18)}</button>
    <h2 id="pg-how-title">How this playground works</h2>
    <img class="pg-how-diagram" src="${escapeHtml(links.docs)}assets/diagrams/playground.svg" alt="You ask a question; the model calls the tools of the MCP server; figures in the thread are frozen, a saved dashboard in the panel asks again with your rights.">
    <p>A model calls three tools of an MCP server. The conversations are recorded; everything after the model is real.</p>
    <p>Figures in the thread are frozen. A saved dashboard holds none: it asks again, with the rights of the profile in the account menu.</p>
    <p><b>Try it</b></p>
    <ol>
      <li>In the account menu, pick <b>Western Europe</b>: three countries left.</li>
      <li>Open a dashboard, then <b>Code</b>: the HTML the model wrote.</li>
      <li>Open <b>Stress test: a hostile dashboard</b>.</li>
    </ol>
    <div class="pg-dialog-actions">
      <a class="pg-primary" href="${escapeHtml(links.readme)}" target="_blank" rel="noopener">How it is built</a>
      <a class="pg-secondary" href="${escapeHtml(links.guide)}" target="_blank" rel="noopener">Guide: Sandbox</a>
    </div>
  </div>
</div>
<div class="pg-modal" data-slot="modal" data-action="close-modal" hidden>
  <div class="pg-dialog" role="dialog" aria-modal="true" aria-labelledby="pg-dialog-title">
    <button class="pg-icon-btn pg-close" data-action="close-modal" aria-label="Close">${icon("close", 18)}</button>
    <h2 id="pg-dialog-title">This playground is not connected to a model</h2>
    <p>The conversations in the sidebar are <b>recorded examples</b>: no language model is running behind this page, so it cannot answer a new request.</p>
    <p>Everything else is real. The recorded calls go through the tools of the MCP server: the figures of each visual come from query_data, and each dashboard of the panel runs in a sandboxed frame, its figures computed on the server with the rights of the person looking at it.</p>
    <p><b>Connecting a model takes two things</b>: a function that calls it with the tools (the Prompt view of the panel shows what it is given), and your own measures in place of this sample data.</p>
    <p>Want this on your company's data?</p>
    <div class="pg-dialog-actions">
      <a class="pg-primary" href="${escapeHtml(data.contact.url)}" target="_blank" rel="noopener">${escapeHtml(data.contact.label)}</a>
      <a class="pg-secondary" href="${escapeHtml(links.readme)}" target="_blank" rel="noopener">How it is built</a>
    </div>
  </div>
</div>`;
}

// The dashboards of the panel in a conversation: each artifact (id), with its versions in the order they were saved
function artifactsOf(conversation) {
  const found = new Map();
  for (const message of conversation.messages) {
    for (const part of message.parts || []) {
      if (part.type === "artifact") {
        const versions = found.get(part.id) || [];
        versions.push(part);
        found.set(part.id, versions);
      }
    }
  }
  return found;
}

// The calls of the model, one line each: what it sent (never the HTML, shown by the visual or the panel) and what came back
function toolCalls(calls) {
  const names = [...new Set(calls.map((call) => call.name))].join(", ");
  const refused = calls.filter((call) => call.error).length;
  return `<bi-tool-calls><details><summary>${calls.length} ${calls.length === 1 ? "call" : "calls"}: ${escapeHtml(names)}${refused ? ` (${refused} refused)` : ""}</summary><ol>${calls.map((call) =>
    `<li${call.error ? " data-error" : ""}><b>${escapeHtml(call.name)}</b>${call.input ? `<code>${escapeHtml(call.input)}</code>` : ""}<code>${escapeHtml(call.output)}</code></li>`).join("")}</ol></details></bi-tool-calls>`;
}

function create(root, data, send, ask, loadArtifact, loadReference) {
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
  const openingRange = (html, engine) => (hasDefaultPeriod(html) ? null : rangeOf(engine));

  const inst = {
    root, data, send, ask, unsettledSpecs: new Map(), inFlight: new Map(), timer: null, toast: null,
    batchSeq: 0, rpcSeq: 0, liveSeq: 0, asking: false, loaded: null, visuals: [], views: {},
    ui: {
      conversation: opened,
      shown: {},                      // conversation id -> { id, version } of the dashboard in the panel (the last one by default)
      view: "preview",
      profile: data.profiles[0].id,   // who is looking: sent with every batch, applied by Python
      engine: engineOf(opened) || data.engines?.[0]?.id,  // which engine answers: the file of measures, MetricFlow, Cube...
      theme: "light",
    },
  };
  root.dataset.nav = narrow() ? "closed" : "open";
  root.dataset.wide = "false";  // "true": the dashboard alone, without the conversation

  // Cube, asked by this page: one engine per token (it reads Cube's data model once), so a query asked for a viewer
  // goes with that viewer's token even when another one is chosen meanwhile
  const cube = () => (inst.data.engines || []).find((item) => item.id === "cube");
  const viaCube = () => inst.ui.engine === "cube" && cube();
  const cubeEngines = new Map();  // token -> engine
  async function askCube(spec) {
    const token = profile().cube_token || "";
    if (!cubeEngines.has(token)) {
      const loading = import(CUBE_MODULE).then(({ createCubeEngine }) => createCubeEngine({ url: cube().url, token }));
      cubeEngines.set(token, loading.catch((error) => { cubeEngines.delete(token); throw error; }));  // tried again at the next query
    }
    const engine = await cubeEngines.get(token);
    // The options of the page that are params of Cube go with the query (option-filter values)
    return engine.query(spec, { options: inst.dashboard.state.options });
  }
  // The panel: the sandboxed frame of the live dashboard, and the rules every query of it goes through
  inst.dashboard = embedDashboard(root.querySelector(".bic-host-root"), {
    resources: RESOURCES,
    lang: "en",
    // A dashboard with output tags shows a tab per output (Email, Teams, Slack...), for one output too, the messages
    // first and open (a preview), and the files it renders are saved by this page, checked by embedDashboard (the
    // frame cannot download)
    outputs: "preview",
    downloads: true,
    // The official tools of the cards ("Open the official tool" under a Teams, Slack or Chat preview): the frame
    // opens nothing itself, this page opens these addresses only
    // and the guides that say how to get the address of a webhook ("How to get one", under "Send a test")
    links: ["https://adaptivecards.microsoft.com/designer", "https://app.slack.com/block-kit-builder", "https://addons.gsuite.google.com/uikit/builder", "https://unytics.io/bi-components/guides/"],
    // "Send a test" under a Teams, Slack or Chat preview: the viewer pastes the webhook of their own channel, and this
    // page posts the card there, for the click, to hooks.slack.com, Power Automate or chat.googleapis.com only
    webhooks: true,
    valuesMetric: "orders",
    sanitizeParams: (params) => (params.exclude_discounts === true ? { exclude_discounts: true } : {}),
    state: { dateRange: rangeOf(inst.ui.engine), theme: { mode: inst.ui.theme }, variables: { profile: inst.ui.profile, engine: inst.ui.engine, locale: "en-GB" } },
    // One round trip answers many queries: they are gathered, then sent together.
    resolveQuery(spec) {
      // Checked by embedDashboard (sanitizeSpec) like any other, then asked to Cube from this page
      if (viaCube()) { return askCube(spec); }
      const excludeDiscounts = spec.params?.exclude_discounts === true || inst.dashboard.state.options.exclude_discounts === true;
      // A query on a view of the dashboard carries its SQL, read by this page in the HTML of the dashboard (the frame
      // never gets it); the server checks it again at each run, as for the page of a saved artifact
      const view = spec.mode === "table" && Object.hasOwn(inst.views, spec.table) ? { view: inst.views[spec.table] } : {};
      const payload = { ...spec, ...view, params: excludeDiscounts ? { exclude_discounts: true } : {} };
      const rpcId = `r${++inst.rpcSeq}`;
      const answer = new Promise((resolve, reject) => inst.inFlight.set(rpcId, { resolve, reject }));
      inst.unsettledSpecs.set(rpcId, payload);
      // Fixed window, never restarted by a new query: charts (t = 0) and batched score cards (t = 4 ms)
      // leave in the same batch. The batch holds every query still waiting, not only the new ones,
      // so nothing is lost when a server drops a request to serve a newer one.
      if (!inst.timer) {
        inst.timer = setTimeout(() => {
          inst.timer = null;
          if (inst.unsettledSpecs.size > 0) {
            inst.send({ seq: ++inst.batchSeq, profile: inst.ui.profile, engine: inst.ui.engine, queries: Object.fromEntries(inst.unsettledSpecs) });
          }
        }, COALESCING_WINDOW_MS);
      }
      return answer;
    },
  });
  // What a model is given with the chosen engine: the system prompt, and what bi_components_reference answers, asked
  // of the server the first time the Prompt view shows it
  const references = new Map();  // engine -> text
  const systemPrompt = () => {
    const name = (inst.data.engines || []).find((item) => item.id === inst.ui.engine)?.name;
    return `${inst.data.system_prompt.trim()}\n\n# What bi_components_reference answers${name ? ` (${name})` : ""}\n\n${references.get(inst.ui.engine) ?? "…"}`;
  };
  function loadPrompt() {
    const engine = inst.ui.engine;
    if (references.has(engine) || !loadReference) { return; }
    references.set(engine, "…");
    loadReference(engine).then((text) => { references.set(engine, text); }, () => { references.delete(engine); })
      .finally(() => { if (inst.ui.view === "prompt") { slot("prompt").textContent = systemPrompt(); } });
  }

  const profile = () => inst.data.profiles.find((item) => item.id === inst.ui.profile);
  // The dashboard of the panel: the one chosen in this conversation, or its last one
  function shown() {
    const all = artifactsOf(inst.ui.conversation);
    if (all.size === 0) { return null; }
    const chosen = inst.ui.shown[inst.ui.conversation.id];
    const versions = all.get(chosen?.id) || [...all.values()].at(-1);
    const index = chosen && all.has(chosen.id) ? Math.min(Math.max(chosen.index, 0), versions.length - 1) : versions.length - 1;
    return { versions, index, artifact: versions[index] };
  }

  function renderNav() {
    slot("recents").innerHTML = conversations.map((conversation) =>
      `<button class="pg-recent" data-action="conversation" data-id="${escapeHtml(conversation.id)}" aria-current="${conversation.id === inst.ui.conversation.id}" title="${escapeHtml(conversation.title)}">${escapeHtml(conversation.title)}</button>`).join("");
    slot("account").innerHTML = `<span class="pg-avatar">${escapeHtml(profile().initials)}</span>
      <span class="pg-account-text"><b>${escapeHtml(profile().name)}</b><small>${escapeHtml(profile().description)}</small></span>${icon("chevrons")}`;
  }

  // What answered the last batch, in the note at the bottom of the menu
  const BATCH_ENGINES = { "MetricFlow": "MetricFlow and DuckDB", "dbt Semantic Layer": "the dbt Semantic Layer" };

  function renderMenu() {
    const batch = inst.data.last_batch;
    slot("menu").innerHTML = `<div class="pg-menu-label">Viewing as</div>
      ${inst.data.profiles.map((item) => `<button class="pg-menu-item" role="menuitemradio" data-action="profile" data-id="${escapeHtml(item.id)}" aria-checked="${item.id === inst.ui.profile}">
        <span><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.description)}</small></span>${icon("check", 16, 2.25)}</button>`).join("")}
      <div class="pg-menu-note">The dashboard of the panel runs with the rights of the person looking at it, applied on the server. The visuals of the conversation keep the figures read when it was held.</div>
      <hr>${(inst.data.engines || []).length > 1 ? `<div class="pg-menu-label">Metrics engine</div>
      ${inst.data.engines.map((item) => `<button class="pg-menu-item" role="menuitemradio" data-action="engine" data-id="${escapeHtml(item.id)}" aria-checked="${item.id === inst.ui.engine}"${item.disabled ? ` disabled aria-disabled="true"` : ""}>
        <span><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.disabled || item.description)}</small></span>${icon("check", 16, 2.25)}</button>`).join("")}
      <div class="pg-menu-note">The same names, the same rows: the dashboards do not change.${cube() ? " With Cube, the rules of each viewer are Cube's, carried by their token." : ""}</div>
      <hr>` : ""}
      <div class="pg-menu-row">Dashboard theme
        <bi-segmented>${["light", "dark"].map((mode) => `<button data-action="theme" data-mode="${mode}" aria-pressed="${mode === inst.ui.theme}">${mode === "light" ? "Light" : "Dark"}</button>`).join("")}</bi-segmented>
      </div>
      <hr>
      <div class="pg-menu-note">${viaCube()
        ? "Each query of the dashboard is checked by this page, then sent to Cube with the token of the viewer: the dashboard never sees it."
        : batch
        ? `Last batch: ${batch.total} ${batch.total === 1 ? "query" : "queries"} answered in one round trip, ${batch.engine_ms} ms in ${escapeHtml(BATCH_ENGINES[batch.engine] || "DuckDB")}.`
        : "No query yet."}</div>`;
  }

  // --- the thread ---

  // The frozen visuals on screen: one embedDashboard each. They ask nothing: their figures are in their HTML
  function mountVisual(element, part) {
    const visual = embedDashboard(element, {
      html: part.html,
      title: part.title || "Visual",
      resources: RESOURCES,
      lang: "en",
      theme: inst.ui.theme,
      autoHeight: true,
      resolveQuery: () => Promise.reject(new Error(FROZEN)),
    });
    inst.visuals.push(visual);
  }

  function messageElement(message, number) {
    const element = document.createElement("bi-message");
    element.setAttribute("from", message.role);
    if (message.role === "user") {
      element.textContent = message.text;
      return element;
    }
    if (message.pending) {
      element.setAttribute("pending", "");
      element.setAttribute("aria-label", "The model is answering");
      return element;
    }
    const parts = message.parts || [];
    const html = [];
    const visuals = [];
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      if (part.type === "text") {
        html.push(paragraphs(part.text));
      }
      else if (part.type === "tool") {
        const calls = [part];
        while (parts[index + 1]?.type === "tool") { calls.push(parts[++index]); }
        html.push(toolCalls(calls));
      }
      else if (part.type === "visual") {
        html.push(`<bi-visual>${part.title ? `<figcaption>${escapeHtml(part.title)}</figcaption>` : ""}<div data-visual="${visuals.length}"></div></bi-visual>`);
        visuals.push(part);
      }
      else if (part.type === "artifact") {
        html.push(`<bi-artifact-card><button data-action="show-artifact" data-id="${escapeHtml(part.id)}" data-version="${part.version}">
          <span class="bic-artifact-card-icon">${icon("dashboard", 20, 1.5)}</span>
          <span class="bic-artifact-card-text"><b>${escapeHtml(part.title)}</b><small>Dashboard · Version ${part.version}</small></span>
          <span class="bic-artifact-card-open">Open</span></button></bi-artifact-card>`);
      }
    }
    html.push(`<div class="pg-actions">
      <button class="pg-icon-btn small" data-action="copy-message" data-number="${number}" title="Copy" aria-label="Copy">${icon("copy", 15)}</button>
      <button class="pg-icon-btn small" data-action="new-chat" title="Retry" aria-label="Retry">${icon("retry", 15)}</button>
    </div>`);
    element.innerHTML = html.join("");
    // Mounted once the element is in the page (embedDashboard writes its frame there)
    element.mountVisuals = () => visuals.forEach((part, index) => mountVisual(element.querySelector(`[data-visual="${index}"]`), part));
    return element;
  }

  function renderThread() {
    inst.visuals.forEach((visual) => visual.destroy());
    inst.visuals = [];
    slot("title").textContent = inst.ui.conversation.title;
    slot("recorded").hidden = Boolean(inst.ui.conversation.live || inst.ui.conversation.saved);
    const elements = inst.ui.conversation.messages.map(messageElement);
    slot("thread").replaceChildren(...elements);
    elements.forEach((element) => element.mountVisuals?.());
    markCards();
  }

  // The card of the dashboard on screen
  function markCards() {
    const current = shown()?.artifact;
    for (const button of root.querySelectorAll('[data-action="show-artifact"]')) {
      button.setAttribute("aria-current", String(Boolean(current) && button.dataset.id === current.id && Number(button.dataset.version) === current.version));
    }
  }

  // --- the panel ---

  function renderPanel() {
    const current = shown();
    const artifact = current?.artifact;
    const view = artifact ? inst.ui.view : (inst.ui.view === "prompt" ? "prompt" : "empty");
    slot("panel-title").textContent = artifact ? artifact.title : "No dashboard yet";
    slot("version").innerHTML = artifact
      ? `<span class="pg-long">Version </span>${artifact.version}<span class="pg-long"> of </span><span class="pg-short"> / </span>${current.versions.at(-1).version}`
      : "";
    root.querySelector('[data-action="version"][data-step="-1"]').disabled = !current || current.index <= 0;
    root.querySelector('[data-action="version"][data-step="1"]').disabled = !current || current.index >= current.versions.length - 1;
    slot("code").innerHTML = artifact ? highlight(artifact.html.trim()) : "";
    if (view === "prompt") { loadPrompt(); }
    slot("prompt").textContent = systemPrompt();
    for (const button of root.querySelectorAll('[data-action="view"]')) {
      button.setAttribute("aria-pressed", String(button.dataset.view === view));
    }
    for (const element of root.querySelectorAll("bi-panel-body > [data-view]")) {
      element.hidden = element.dataset.view !== view;  // the frame stays mounted: the dashboard is never reloaded
    }
    slot("open-panel").hidden = root.dataset.panel === "open";
    slot("copy").hidden = view === "preview" || view === "empty";  // there is text to copy in the Code and Prompt views only

    const key = artifact ? `${artifact.id}:${artifact.version}` : null;
    if (inst.loaded !== key) {
      // Another dashboard: the iframe document is replaced. The selection is reset; theme, viewer and engine are kept
      inst.loaded = key;
      inst.inFlight.forEach((waiting) => waiting.reject(new Error("Dashboard replaced")));
      inst.inFlight.clear();
      inst.unsettledSpecs.clear();
      // The views of the dashboard stay in this page: embedDashboard takes them out of what the frame gets
      inst.views = Object.fromEntries(extractViews(artifact?.html || "").views.map(({ name, sql, date_column: column }) => [name, { sql, ...(column ? { date_column: column } : {}) }]));
      inst.periodDefault = hasDefaultPeriod(artifact?.html);
      inst.dashboard.load(artifact?.html || "", { dateRange: openingRange(artifact?.html, inst.ui.engine), variables: { ...inst.dashboard.state.variables, profile: inst.ui.profile, engine: inst.ui.engine } });
    }
    markCards();
  }

  function render() {
    renderNav();
    renderMenu();
    renderThread();
    renderPanel();
  }

  function toast(text) {
    inst.toast?.remove();
    inst.toast = Object.assign(document.createElement("div"), { className: "pg-toast", textContent: text });
    root.append(inst.toast);
    setTimeout(() => inst.toast?.remove(), 1600);
  }

  function copy(text) {
    (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => toast("Copied"), () => toast("Copy is not available here"));
  }

  function setMenu(open) {
    slot("menu").hidden = !open;
    slot("account").setAttribute("aria-expanded", String(open));
  }

  // The panel is open when the conversation has a dashboard (on a wide screen)
  function openConversation(conversation) {
    inst.ui.conversation = conversation;
    // A conversation written for Cube or the exploration is shown with that engine
    inst.ui.engine = engineOf(conversation) || inst.ui.engine;
    inst.ui.view = "preview";
    root.dataset.panel = !narrow() && artifactsOf(conversation).size > 0 ? "open" : "closed";
    render();
    root.querySelector(".pg-scroll").scrollTop = 0;
  }

  // A conversation with the connected model: a new one, or one that goes on from a recorded conversation
  function startLive(from = null) {
    const live = {
      id: `live-${++inst.liveSeq}`, title: from ? from.title : "New chat", live: true,
      messages: from ? [...from.messages] : [],
      history: from ? [...(from.history || [])] : [],
    };
    conversations.unshift(live);
    openConversation(live);
    return live;
  }

  async function sendQuestion(question) {
    const live = inst.ui.conversation.live ? inst.ui.conversation : startLive(inst.ui.conversation);
    const pending = { role: "assistant", pending: true };
    live.messages.push({ role: "user", text: question }, pending);
    inst.asking = true;
    const thread = slot("thread");
    const pendingElements = [messageElement(live.messages.at(-2), live.messages.length - 2), messageElement(pending, live.messages.length - 1)];
    thread.append(...pendingElements);
    root.querySelector(".pg-scroll").scrollTop = root.querySelector(".pg-scroll").scrollHeight;
    let message;
    try {
      const answer = await inst.ask({ question, history: live.history, engine: inst.ui.engine, profile: inst.ui.profile });
      live.history = answer.history;
      if (live.title === "New chat") { live.title = answer.title; }
      message = { role: "assistant", parts: answer.parts.length ? answer.parts : [{ type: "text", text: "The model gave no answer." }] };
    }
    catch (error) {
      message = { role: "assistant", parts: [{ type: "text", text: error.message || "The model could not answer." }] };
    }
    live.messages[live.messages.indexOf(pending)] = message;
    inst.asking = false;
    const saved = message.parts.filter((part) => part.type === "artifact").at(-1);
    if (saved) { inst.ui.shown[live.id] = null; }  // the newest dashboard
    if (inst.ui.conversation === live) {
      const element = messageElement(message, live.messages.length - 1);
      pendingElements[1].replaceWith(element);
      element.mountVisuals?.();
      if (saved && !narrow()) { root.dataset.panel = "open"; inst.ui.view = "preview"; }
      renderNav();
      renderPanel();
      slot("title").textContent = live.title;
      root.querySelector(".pg-scroll").scrollTop = root.querySelector(".pg-scroll").scrollHeight;
    }
    else {
      renderNav();
    }
  }

  const actions = {
    "new-chat": () => {
      if (inst.data.model) { startLive(); root.querySelector(".pg-composer textarea").focus(); }
      else { slot("modal").hidden = false; }
    },
    "how-it-works": () => { slot("how").hidden = false; },
    "close-modal": (target, event) => {
      if (target !== slot("modal") && target !== slot("how") || event.target === target) { slot("modal").hidden = true; slot("how").hidden = true; }  // not a click inside the dialog
    },
    "toggle-nav": () => { root.dataset.nav = root.dataset.nav === "open" ? "closed" : "open"; },
    "toggle-menu": () => setMenu(slot("menu").hidden),
    "open-panel": () => { root.dataset.panel = "open"; renderPanel(); },
    "close-panel": () => { if (root.dataset.wide === "true") { actions["toggle-wide"](); } root.dataset.panel = "closed"; renderPanel(); },
    "toggle-wide"() {
      // The dashboard alone: the conversation and the sidebar step aside, and come back as they were
      const wide = root.dataset.wide !== "true";
      root.dataset.wide = String(wide);
      if (wide) { inst.navBeforeWide = root.dataset.nav; root.dataset.nav = "closed"; }
      else { root.dataset.nav = inst.navBeforeWide || "open"; }
    },
    "copy-code": () => copy(inst.ui.view === "prompt" ? systemPrompt() : shown()?.artifact.html.trim() || ""),
    "copy-message": (target) => {
      const message = inst.ui.conversation.messages[Number(target.dataset.number)];
      copy((message.parts || []).filter((part) => part.type === "text").map((part) => part.text).join("\n\n"));
    },
    conversation(target) {
      window.history.replaceState(null, "", `?c=${encodeURIComponent(target.dataset.id)}`);
      if (narrow()) { root.dataset.nav = "closed"; }
      openConversation(conversations.find((conversation) => conversation.id === target.dataset.id));
    },
    "show-artifact"(target) {
      const versions = artifactsOf(inst.ui.conversation).get(target.dataset.id) || [];
      inst.ui.shown[inst.ui.conversation.id] = { id: target.dataset.id, index: versions.findIndex((part) => part.version === Number(target.dataset.version)) };
      inst.ui.view = "preview";
      root.dataset.panel = "open";
      renderPanel();
    },
    version(target) {
      const current = shown();
      inst.ui.shown[inst.ui.conversation.id] = { id: current.artifact.id, index: current.index + Number(target.dataset.step) };
      renderPanel();
    },
    view(target) { inst.ui.view = target.dataset.view; renderPanel(); },
    theme(target) {
      // Pushed to the running dashboards: no reload, no flicker, no query
      inst.ui.theme = target.dataset.mode;
      for (const dashboard of [inst.dashboard, ...inst.visuals]) {
        dashboard.setState({ theme: { ...dashboard.state.theme, mode: inst.ui.theme } });
      }
      renderMenu();
    },
    engine(target) {
      if (target.disabled) return;  // an engine the server does not have: its reason is shown, nothing to choose
      if (target.dataset.id !== inst.ui.engine) {
        // Another engine: the dashboard asks again (a variable changed), and the server, or Cube from this page, answers;
        // on the period of that engine when its data have their own dates (Cube)
        const range = rangeOf(target.dataset.id);
        const moved = !inst.periodDefault && JSON.stringify(range) !== JSON.stringify(rangeOf(inst.ui.engine));
        inst.ui.engine = target.dataset.id;
        inst.dashboard.setState({ variables: { ...inst.dashboard.state.variables, engine: inst.ui.engine }, ...(moved ? { dateRange: range } : {}) });
      }
      setMenu(false);
      renderMenu();
      renderPanel();  // the reference of that engine
    },
    profile(target) {
      if (target.dataset.id !== inst.ui.profile) {
        // Another viewer: the dashboard asks again, and the server answers with the rights of that viewer (with Cube,
        // this page asks Cube with their token, and Cube applies the rights it carries)
        inst.ui.profile = target.dataset.id;
        inst.dashboard.setState({ variables: { ...inst.dashboard.state.variables, profile: inst.ui.profile }, filters: {} });
      }
      setMenu(false);
      renderNav();
      renderMenu();
    },
  };

  inst.onClick = (event) => {
    const target = event.target.closest("[data-action]");
    if (!event.target.closest(".pg-account")) { setMenu(false); }
    if (narrow() && root.dataset.nav === "open" && !event.target.closest(".pg-nav, [data-action='toggle-nav']")) { root.dataset.nav = "closed"; }
    if (target && !target.disabled) { actions[target.dataset.action](target, event); }
  };
  inst.onKey = (event) => {
    if (event.key === "Escape") { slot("modal").hidden = true; slot("how").hidden = true; setMenu(false); }
  };
  root.addEventListener("click", inst.onClick);
  document.addEventListener("keydown", inst.onKey);

  // The composer looks alive, and says the truth when used
  const form = root.querySelector(".pg-composer");
  const input = form.querySelector("textarea");
  input.addEventListener("input", () => {
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
    form.querySelector(".pg-send").disabled = input.value.trim() === "";
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (!inst.data.model) { slot("modal").hidden = false; return; }
    if (!question || inst.asking) { return; }
    input.value = "";
    input.dispatchEvent(new Event("input"));
    sendQuestion(question);
  });

  inst.renderMenu = renderMenu;
  openConversation(opened);

  // A dashboard opened by its address (save_artifact gives ?artifact=...): shown in the panel, on its own
  const address = new URLSearchParams(window.location.search);
  if (address.get("artifact") && loadArtifact) {
    loadArtifact(address.get("artifact"), address.get("version")).then((saved) => {
      const part = { type: "artifact", id: saved.id, version: saved.version, title: saved.title, html: saved.html };
      const text = { type: "text", text: `A dashboard saved with save_artifact, version ${saved.version} of ${saved.versions}.` };
      const conversation = { id: `artifact-${saved.id}`, title: saved.title, saved: true, messages: [{ role: "assistant", parts: [text, part] }], history: [] };
      conversations.unshift(conversation);
      openConversation(conversation);
    }, () => toast("This dashboard is no longer on the server"));
  }
  return inst;
}

// Answers computed by the server
function settle(inst, answers) {
  for (const [rpcId, outcome] of Object.entries(answers || {})) {
    const waiting = inst.inFlight.get(rpcId);
    if (waiting) {
      inst.inFlight.delete(rpcId);
      inst.unsettledSpecs.delete(rpcId);
      if (outcome.error) { waiting.reject(new Error(outcome.error)); }
      else { waiting.resolve({ rows: outcome.rows, meta: outcome.meta }); }
    }
  }
}

function destroy(inst) {
  inst.dashboard.destroy();
  inst.visuals.forEach((visual) => visual.destroy());
  clearTimeout(inst.timer);
  inst.root.removeEventListener("click", inst.onClick);
  document.removeEventListener("keydown", inst.onKey);
  inst.root.replaceChildren();
}

// ---------------------------------------------------------------- plain HTTP
// GET <api>/config once, then POST <api>/queries for each batch of the panel, POST <api>/ask for each question.
export async function startHttp(root, { api = "api" } = {}) {
  const config = await fetch(`${api}/config`);
  if (!config.ok) { throw new Error(`The playground could not load its configuration (HTTP ${config.status})`); }
  const asked = new Set();  // queries already on their way: a batch repeats every query still waiting
  // A question to the connected model: the server runs the loop of agent.py, the model calling the MCP tools
  const ask = async (body) => {
    const response = await fetch(`${api}/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) { throw new Error(response.status === 404 ? "No model is connected." : "The model could not answer. Try again in a moment."); }
    return response.json();
  };
  const loadReference = async (engine) => {
    const response = await fetch(`${api}/reference${engine ? `?engine=${encodeURIComponent(engine)}` : ""}`);
    if (!response.ok) { throw new Error(`HTTP ${response.status}`); }
    return (await response.json()).reference;
  };
  const loadArtifact = async (id, version) => {
    const response = await fetch(`${api}/artifacts/${encodeURIComponent(id)}${version ? `?version=${encodeURIComponent(version)}` : ""}`);
    if (!response.ok) { throw new Error(`HTTP ${response.status}`); }
    return response.json();
  };
  const inst = create(root, { ...await config.json(), last_batch: null }, async (batch) => {
    const queries = Object.fromEntries(Object.entries(batch.queries).filter(([rpcId]) => !asked.has(rpcId)));
    const ids = Object.keys(queries);
    if (ids.length === 0) { return; }
    ids.forEach((rpcId) => asked.add(rpcId));
    try {
      const response = await fetch(`${api}/queries`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ profile: batch.profile, engine: batch.engine, queries }),
      });
      if (!response.ok) { throw new Error(`The server refused the queries (HTTP ${response.status})`); }
      const body = await response.json();
      settle(inst, body.answers);
      inst.data = { ...inst.data, last_batch: body.last_batch };
      inst.renderMenu();
    }
    catch (error) {
      settle(inst, Object.fromEntries(ids.map((rpcId) => [rpcId, { error: error.message }])));
    }
    finally {
      ids.forEach((rpcId) => asked.delete(rpcId));
    }
  }, ask, loadArtifact, loadReference);
  return () => destroy(inst);
}
