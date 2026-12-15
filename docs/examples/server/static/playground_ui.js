// The interface of the playground: the chat kit of BI Components (createChat of bi-components-chat.js: the thread,
// the composer, the calls of the model, the frozen visuals, the panel of the live dashboards), with what is the
// playground's own around it: the sidebar and its recents, the account menu (who is looking, the metrics engine, the
// theme), "How it works", the recorded conversations, the Prompt view of the panel, Cube asked from this page.
//
// As in Claude: each visual of an answer (a result of show_dashboard) is a sandboxed frame of its own, its figures
// frozen in it (mountVisual); a live dashboard (a result of save_artifact) is in the panel (mountArtifactPanel), its
// queries sent to the server (api/queries) with the rights of the viewer, by the engine they chose, one request per
// query. Dashboard HTML never goes in this page: only in <iframe sandbox="allow-scripts">, created by embedDashboard.
//
// Served by docs/examples/server (playground.py): GET api/config once, POST api/queries for each query of the panel,
// POST api/ask for a question, GET api/artifacts/{id} for a dashboard opened by its address (?artifact=...),
// GET api/reference for the Prompt view, GET and POST api/artifacts/{id}/schedule for "Schedule", POST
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
const narrow = () => window.matchMedia("(max-width: 920px)").matches;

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
  <div data-slot="signin"></div>
  <div class="pg-account">
    <div class="pg-menu" data-slot="menu" role="menu" hidden></div>
    <button class="pg-account-btn" data-action="toggle-menu" aria-haspopup="menu" aria-expanded="false" data-slot="account"></button>
  </div>
</aside>
<div class="pg-chat"></div>
<div class="pg-modal" data-slot="how" data-action="close-modal" hidden>
  <div class="pg-dialog" role="dialog" aria-modal="true" aria-labelledby="pg-how-title">
    <button class="pg-icon-btn pg-close" data-action="close-modal" aria-label="Close">${icon("close", 18)}</button>
    <h2 id="pg-how-title">How this playground works</h2>
    <img class="pg-how-diagram" src="${escapeHtml(links.docs)}assets/diagrams/playground.svg" alt="You ask a question; the model calls the tools of the MCP server; figures in the thread are frozen, a saved dashboard in the panel asks again with your rights.">
    <p>A model calls three tools of an MCP server. The conversations are recorded; everything after the model is real.</p>
    <p>Figures in the thread are frozen. A saved dashboard holds none: it asks again, with the rights of the profile in the account menu.</p>
    <p>Reading needs no account. Asking the model, Send now and Schedule ask you to sign in: you send to yourself only, within a daily quota.</p>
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
<div class="pg-modal" data-slot="form" hidden></div>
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

// What answered the last query, in the note at the bottom of the menu
const BATCH_ENGINES = { "MetricFlow": "MetricFlow and DuckDB", "dbt Semantic Layer": "the dbt Semantic Layer" };

function create(root, data, { api = "api", loadReference }) {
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
    renderMenu();
    const answer = body.answers?.[rpcId];
    if (!answer || answer.error) { throw new Error(answer?.error || "No answer"); }
    return { rows: answer.rows, meta: answer.meta };
  }

  // What a model is given with the chosen engine: the system prompt, and what bi_components_reference answers, asked
  // of the server the first time the Prompt view shows it
  const references = new Map();  // engine -> text
  const systemPrompt = () => {
    const name = (data.engines || []).find((item) => item.id === ui.engine)?.name;
    return `${data.system_prompt.trim()}\n\n# What bi_components_reference answers${name ? ` (${name})` : ""}\n\n${references.get(ui.engine) ?? "…"}`;
  };
  function loadPrompt() {
    const engine = ui.engine;
    if (references.has(engine) || !loadReference) { return; }
    references.set(engine, "…");
    loadReference(engine).then((text) => { references.set(engine, text); }, () => { references.delete(engine); })
      .finally(() => { if (chat.panel.view === "prompt") { chat.panel.render(); } });
  }
  const promptView = {
    id: "prompt",
    label: "Prompt",
    render(element) {
      if (!element.firstChild) {
        element.innerHTML = '<p>What a model is given: the system prompt of this page, and what the tool bi_components_reference answers with the engine chosen. The tools are those of the MCP server.</p><pre data-slot="prompt"></pre>';
      }
      loadPrompt();
      element.querySelector("pre").textContent = systemPrompt();
    },
    copy: systemPrompt,
  };

  const model = data.model;
  const chat = createChat(root.querySelector(".pg-chat"), {
    conversation: opened,
    // A question goes to <api>/ask with the engine and the viewer: the server runs the loop of the package, the model
    // calling the tools of the MCP server
    api,
    body: () => ({ engine: ui.engine, profile: ui.profile }),
    // A question goes with the ID token of the user: the server counts it in their quota
    ask: (request) => account.request("ask", { method: "POST", body: JSON.stringify({ engine: ui.engine, profile: ui.profile, ...request }) })
      .catch((error) => { throw new Error(error.status === 404 ? "No model is connected to this playground" : error.message); }),
    resolveQuery,
    status: `<i></i>${model ? escapeHtml(model) : "No model connected"}`,
    connected: Boolean(model),
    note: model
      ? `The model calls the tools of the MCP server: ${escapeHtml((data.tools || []).join(", "))}. Queries are served by ${escapeHtml(data.server)}.`
      : `Recorded demo, no model connected. The tools, the visuals and the queries are real, served by ${escapeHtml(data.server)}.`,
    texts: { newChat: "Add content" },
    labels: {
      empty: "No dashboard yet",
      emptyText: "No dashboard yet. Ask for one to filter, explore or keep: the model saves it with save_artifact, and it opens here.",
      codeText: "The HTML the model gave save_artifact: the same as a Claude artifact.",
    },
    views: [promptView],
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
    onNewChat: newChat,
    onRetry: newChat,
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
    return new Promise((resolve) => {
      const close = (value) => {
        modal.hidden = true;
        modal.replaceChildren();
        document.removeEventListener("keydown", onKey, true);
        resolve(value);
      };
      const onKey = (event) => { if (event.key === "Escape") { event.stopPropagation(); close(cancelled()); } };
      document.addEventListener("keydown", onKey, true);
      modal.addEventListener("click", (event) => {
        if (event.target === modal || event.target.closest("[data-close]")) { close(cancelled()); }
      });
      setup?.(dialog, close);
      (dialog.querySelector("input:not([type=radio]), select, .pg-primary") || dialog.querySelector("[data-close]")).focus();
    });
  }

  // "Schedule" in the header of the panel: how often the server renders this dashboard and sends each of its outputs,
  // each to a destination of the user (their address, the webhooks of « My destinations »). Kept on their copy of the
  // dashboard; POST api/run-schedules runs those that are due. "Send now" runs the same render and sends at once
  // (POST api/artifacts/{id}/send). Both need an account: the page never sees an address.
  const FREQUENCIES = { "": "Off", daily: "Every day", weekly: "Every week", monthly: "Every month" };
  const OUTPUTS = { email: "Email", teams: "Teams", slack: "Slack", google_chat: "Google Chat", xlsx: "Excel", png: "PNG" };
  // The kind of destination of each output: a card to a webhook of its channel, the files to an email destination
  const DESTINATION_KIND = { email: "email", teams: "teams", slack: "slack", google_chat: "chat", xlsx: "email", png: "email" };
  async function scheduleArtifact() {
    const artifact = chat.panel.artifact;
    if (!artifact) { chat.toast("Open a dashboard first"); return; }
    if (!account.state.user) { account.need("send this dashboard", scheduleArtifact, { action: "schedule" }); return; }
    let current = null;
    let outputs = [];
    let destinations = [];
    try {
      ({ schedule: current, outputs = [], destinations = [] } = await account.request(`artifacts/${encodeURIComponent(artifact.id)}/schedule`));
    }
    catch (error) { chat.toast(error.status === 404 ? "This dashboard is not saved on the server" : error.message); return; }
    if (!outputs.length) { chat.toast("This dashboard has no output to send (no output tag)"); return; }
    const chosen = Object.fromEntries((current?.deliveries || []).map((item) => [item.output, item.destination]));
    const row = (output) => {
      const mine = destinations.filter((item) => item.kind === DESTINATION_KIND[output]);
      const options = [`<option value="">Don't send</option>`,
        ...mine.map((item) => `<option value="${escapeHtml(item.id)}"${item.off ? " disabled" : ""}${chosen[output] === item.id && !item.off ? " selected" : ""}>${escapeHtml(item.name)}${item.off ? " (off)" : ""}</option>`)];
      const off = mine.find((item) => item.off);
      const hint = !mine.length ? `No ${DESTINATION_KIND[output] === "email" ? "email" : OUTPUTS[output]} destination yet: add a webhook in My destinations.`
        : off ? off.off : "";
      return `<div class="pg-delivery" data-output="${output}">
        <label class="pg-field">${OUTPUTS[output]}<select name="destination"${mine.some((item) => !item.off) ? "" : " disabled"}>${options.join("")}</select></label>
        ${hint ? `<p class="pg-hint">${escapeHtml(hint)}</p>` : ""}
        <p class="pg-hint" data-status></p>
      </div>`;
    };
    const last = current?.last_run ? `<p class="pg-hint">Last run ${escapeHtml(current.last_run)}: ${Object.entries(current.last_status || {}).map(([output, status]) => `${escapeHtml(OUTPUTS[output] || output)} ${status.ok ? "✓" : "✕"} ${escapeHtml(status.message || "")}`).join(" · ")}</p>` : "";
    await openDialog(`<h2 id="pg-form-title">Schedule “${escapeHtml(artifact.title || "this dashboard")}”</h2>
      <p>At each run the server renders the dashboard once with the Python package, with the rights of <b>${escapeHtml(profile().name)}</b>, and sends each output to one of your destinations.</p>
      <label class="pg-field">Frequency<select name="frequency">${Object.entries(FREQUENCIES).map(([value, label]) => `<option value="${value}"${(current?.frequency || "") === value ? " selected" : ""}>${label}</option>`).join("")}</select></label>
      ${outputs.map(row).join("")}
      <p class="pg-hint">You send to yourself only: your sign-in address, and the webhooks of My destinations, kept encrypted on the server.</p>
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
        return destination ? [{ output: one.dataset.output, destination }] : [];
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
  chat.panel.actions.querySelector('[data-pg="schedule"]').addEventListener("click", scheduleArtifact);

  // The account: signed in on demand (playground_account.js). Their conversations are kept on the server after each
  // answer, and listed with the recorded ones
  const account = createAccount({ data, api, openDialog, toast: (text) => chat.toast(text), onChange: accountChanged });
  const fresh = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
  function keep(conversation) {
    if (!account.state.user || !conversation.live) { return; }
    if (!conversation.mine) { conversation.id = fresh(); conversation.mine = true; renderNav(); }  // its own address on the server
    account.request(`me/conversations/${encodeURIComponent(conversation.id)}`, {
      method: "PUT", body: JSON.stringify({ title: conversation.title, messages: conversation.messages, history: conversation.history || [], engine: ui.engine }),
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
        conversations.unshift({ id: summary.id, title: summary.title, live: true, mine: true, stub: true, messages: [], history: [] });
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
  function renderSignIn() {
    if (!account.configured) { slot("signin").innerHTML = ""; return; }
    const me = account.state.me;
    slot("signin").innerHTML = account.state.user
      ? `<div class="pg-label" title="${escapeHtml(me?.email || "")}">Signed in${me?.email ? ` as ${escapeHtml(me.email)}` : ""}</div>
        <button class="pg-nav-item" data-action="destinations">${icon("send")}My destinations</button>
        ${me?.admin ? `<button class="pg-nav-item" data-action="admin">${icon("book")}Admin</button>` : ""}
        <button class="pg-nav-item" data-action="sign-out">${icon("user")}Sign out</button>`
      : `<button class="pg-nav-item" data-action="sign-in">${icon("user")}Sign in</button>`;
  }

  function renderNav() {
    slot("recents").innerHTML = conversations.map((conversation) =>
      `<button class="pg-recent" data-action="conversation" data-id="${escapeHtml(conversation.id)}" aria-current="${conversation.id === chat.conversation.id}" title="${escapeHtml(conversation.title)}">${escapeHtml(conversation.title)}</button>`).join("");
    slot("account").innerHTML = `<span class="pg-avatar">${escapeHtml(profile().initials)}</span>
      <span class="pg-account-text"><b>${escapeHtml(profile().name)}</b><small>${escapeHtml(profile().description)}</small></span>${icon("chevrons")}`;
  }

  function renderMenu() {
    const batch = data.last_batch;
    slot("menu").innerHTML = `<div class="pg-menu-label">Viewing as</div>
      ${data.profiles.map((item) => `<button class="pg-menu-item" role="menuitemradio" data-action="profile" data-id="${escapeHtml(item.id)}" aria-checked="${item.id === ui.profile}">
        <span><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.description)}</small></span>${icon("check", 16, 2.25)}</button>`).join("")}
      <div class="pg-menu-note">The dashboard of the panel runs with the rights of the person looking at it, applied on the server. The visuals of the conversation keep the figures read when it was held.</div>
      <hr>${(data.engines || []).length > 1 ? `<div class="pg-menu-label">Metrics engine</div>
      ${data.engines.map((item) => `<button class="pg-menu-item" role="menuitemradio" data-action="engine" data-id="${escapeHtml(item.id)}" aria-checked="${item.id === ui.engine}"${item.disabled ? ` disabled aria-disabled="true"` : ""}>
        <span><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.disabled || item.description)}</small></span>${icon("check", 16, 2.25)}</button>`).join("")}
      <div class="pg-menu-note">The same names, the same rows: the dashboards do not change.${cube() ? " With Cube, the rules of each viewer are Cube's, carried by their token." : ""}</div>
      <hr>` : ""}
      <div class="pg-menu-row">Dashboard theme
        <bi-segmented>${["light", "dark"].map((mode) => `<button data-action="theme" data-mode="${mode}" aria-pressed="${mode === ui.theme}">${mode === "light" ? "Light" : "Dark"}</button>`).join("")}</bi-segmented>
      </div>
      <hr>
      <div class="pg-menu-note">${viaCube()
        ? "Each query of the dashboard is checked by this page, then sent to Cube with the token of the viewer: the dashboard never sees it."
        : batch
        ? `Last query: ${batch.engine_ms} ms in ${escapeHtml(BATCH_ENGINES[batch.engine] || "DuckDB")}. Each query is its own request: every component draws as soon as its answer arrives.`
        : "No query yet."}</div>`;
  }

  function setMenu(open) {
    slot("menu").hidden = !open;
    slot("account").setAttribute("aria-expanded", String(open));
  }

  async function openKept(conversation) {
    try {
      const full = await account.request(`me/conversations/${encodeURIComponent(conversation.id)}`);
      Object.assign(conversation, { title: full.title, messages: full.messages, history: full.history, engine: full.engine, stub: false });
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
  function startLive(from = null) {
    const live = {
      id: `live-${++liveSeq}`, title: from ? from.title : "New chat", live: true,
      messages: from ? [...from.messages] : [],
      history: from ? [...(from.history || [])] : [],
    };
    conversations.unshift(live);
    openConversation(live);
    return live;
  }

  function newChat() {
    if (model) { startLive(); chat.composer.querySelector("textarea").focus(); }
    else { slot("modal").hidden = false; }
  }

  const actions = {
    "new-chat": newChat,
    "sign-in": () => account.need("ask the model and send dashboards"),
    "sign-out": () => account.signOut(),
    destinations: async () => { await account.refresh(); openDestinations(account, openDialog); },
    admin: () => openAdmin(account, openDialog, (text) => chat.toast(text)),
    "how-it-works": () => { slot("how").hidden = false; },
    "close-modal": (target, event) => {
      if (target !== slot("modal") && target !== slot("how") || event.target === target) { slot("modal").hidden = true; slot("how").hidden = true; }  // not a click inside the dialog
    },
    "toggle-nav": () => { root.dataset.nav = root.dataset.nav === "open" ? "closed" : "open"; },
    "toggle-menu": () => setMenu(slot("menu").hidden),
    conversation(target) {
      window.history.replaceState(null, "", `?c=${encodeURIComponent(target.dataset.id)}`);
      if (narrow()) { root.dataset.nav = "closed"; }
      openConversation(conversations.find((conversation) => conversation.id === target.dataset.id));
    },
    theme(target) {
      // Pushed to the running dashboards: no reload, no flicker, no query
      ui.theme = target.dataset.mode;
      chat.setTheme(ui.theme);
      renderMenu();
    },
    engine(target) {
      if (target.disabled) return;  // an engine the server does not have: its reason is shown, nothing to choose
      if (target.dataset.id !== ui.engine) {
        // Another engine: the dashboard asks again (a variable changed), and the server, or Cube from this page, answers;
        // on the period of that engine when its data have their own dates (Cube)
        const range = rangeOf(target.dataset.id);
        const moved = !periodDefault && JSON.stringify(range) !== JSON.stringify(rangeOf(ui.engine));
        ui.engine = target.dataset.id;
        const dashboard = chat.panel.dashboard;
        dashboard.setState({ variables: { ...dashboard.state.variables, engine: ui.engine }, ...(moved ? { dateRange: range } : {}) });
      }
      setMenu(false);
      renderMenu();
      chat.panel.render();  // the reference of that engine
    },
    profile(target) {
      if (target.dataset.id !== ui.profile) {
        // Another viewer: the dashboard asks again, and the server answers with the rights of that viewer (with Cube,
        // this page asks Cube with their token, and Cube applies the rights it carries)
        ui.profile = target.dataset.id;
        const dashboard = chat.panel.dashboard;
        dashboard.setState({ variables: { ...dashboard.state.variables, profile: ui.profile }, filters: {} });
      }
      setMenu(false);
      renderNav();
      renderMenu();
    },
  };

  const onClick = (event) => {
    const target = event.target.closest("[data-action]");
    if (!event.target.closest(".pg-account")) { setMenu(false); }
    if (narrow() && root.dataset.nav === "open" && !event.target.closest(".pg-nav, [data-action='toggle-nav']")) { root.dataset.nav = "closed"; }
    // The actions of the chat (its composer, its panel, its cards) are the kit's
    const own = target && (!chat.root.contains(target) || target.dataset.action === "toggle-nav");
    if (own && !target.disabled && actions[target.dataset.action]) { actions[target.dataset.action](target, event); }
  };
  const onKey = (event) => {
    if (event.key === "Escape") { slot("modal").hidden = true; slot("how").hidden = true; setMenu(false); }
  };
  root.addEventListener("click", onClick);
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
  const loadReference = async (engine) => {
    const response = await fetch(`${api}/reference${engine ? `?engine=${encodeURIComponent(engine)}` : ""}`);
    if (!response.ok) { throw new Error(`HTTP ${response.status}`); }
    return (await response.json()).reference;
  };
  return create(root, { ...await config.json(), last_batch: null }, { api, loadReference });
}
