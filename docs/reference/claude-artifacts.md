# Claude artifacts

The guide: [Claude and ChatGPT](../guides/claude-chatgpt.md). This page holds the detail of a live dashboard in a Claude artifact; [MCP server](mcp-server.md), the detail of the server it asks.

A Claude artifact (a page of claude.ai) can call the MCP connectors of the person who looks at it, through a capability of the page: `await window.claude.use("mcp")`. The components of such a page ask the connector for their figures each time the page is opened, with the connection and the rights of whoever opens it: the page holds no figure, and a colleague who opens a shared dashboard sees their own, with its filters and periods. A dashboard to explore is made only when the person asks for one; for "how did each country do this month?", the model draws [frozen figures](mcp-server.md#frozen-figures-in-the-conversation) instead.

## The page

The tags of a live dashboard, on the named measures of the server (`revenue`, `orders`, `avg_order_value`...; dimensions `country`, `channel`, `category`), and one line that loads the library at the exact version of the server's package (the version of the package, from jsDelivr), so that an artifact never changes under its author when the library does:

```html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.31.1/dist/bi-components.js" defer></script>

<h1>Sales</h1>
<period-filter default="this_month"></period-filter>
<value-filter dimension="country"></value-filter>
<bi-row>
  <score-card measure="revenue"></score-card>
  <score-card measure="orders"></score-card>
  <score-card measure="avg_order_value"></score-card>
</bi-row>
<bar-chart measure="revenue" by="category"></bar-chart>
<line-chart measure="revenue" time="day"></line-chart>
```

The period follows the calendar: `this_month` is always the current month, and the data of the example end yesterday. Two dates (`default="2026-11-01, 2026-11-30"`) give a fixed period.

## No source tag

No source tag: where `window.claude.use` exists and the page names no source (`<source-api>`, `<source-table>`, `<source-cube>`, `<source-supabase>`), `bi-components.js` installs the connector of Claude itself. It asks `mcp.listTools()` and sends the queries to the first connector whose tools include `run_queries` (the servers of the artifact itself, `kind: "artifact"`, are left out); there is no tag nor attribute to name another. When none has it, the components and a status bar at the top of the page say so ("None of your connectors answers run_queries..."), with "Retry". DuckDB-WASM is never installed in such a page. A `<source-view>` is no source: its view goes with each table-mode query on its name, as `view: { sql, date_column }` (the shape `run_queries` of the example server takes, checked again at each run by `ViewRegistry.engine`). `claude.use("mcp")` can take up to a minute to answer `null` in a viewer that never answers: past 90 s (30 s for `listTools()`), the page says where to open the dashboard rather than wait.

The same HTML works unchanged in a frame of `embedDashboard`, a Claude artifact, a page saved by `save_artifact` and a plain page: the validators, in JavaScript and Python, accept the script line and a `<link rel="stylesheet" href=".../layout.css">`, and `embedDashboard` removes both before the dashboard goes into its frame, which has its own; any other script with an address is reported as before. A [bundle of your own](bundle.md#in-a-conversation) (`bi-components-acme.js`) is that line too: `create_mcp_server(..., bundle_url=...)` makes the reference write its address, which claude.ai loads only from a public CDN (a public npm package, on jsDelivr). In a page of its own (an artifact, a plain HTML page), `bi-components.js` adds `layout.css` and the font Inter from its own folder, unless the page links a `layout.css` itself: the dashboard looks as in the frame. The browser test `the same HTML` (`tests/e2e/run.mjs`) shows one fragment in `embedDashboard`, a page with a fake `window.claude` and a plain page.

## The capability

The artifact declares the capability it uses, the connector by its name in Claude and the one tool the page calls:

```json
{ "mcp": { "servers": [{ "server": "Sales MCP", "tools": ["run_queries"] }] } }
```

`Sales MCP` stands for the name you gave the connector in Claude. Claude may ask the viewer to allow it (the page then shows "Allow"). `listTools()` only lists the connectors of this declaration that the viewer has: the first one with `run_queries` is the one declared. Its answer, as the runtime of claude.ai documents it: `{ servers: [{ server, kind, authStatus, tools: [{ name, description }] }] }`.

The tool is the `run_queries` of the example server, with the protocol of `<source-api>`: `{"queries": {id: QuerySpec}}` in, `structuredContent: {"answers": {id: {contract, columns, rows, meta} | {contract, error}}}` out. An artifact is not an MCP App: it does not see a tool whose `visibility` is `["app"]`, which is why the example server shows `run_queries` to the model too, with a description that sends the model to `query_data`. `bi_components_reference` tells the model how to write such a page (`create_mcp_server` writes it when `tools` names `save_artifact`): named measures first, no `table="q_..."`, a `<source-view>` with no date in its SQL, and a `<period-filter>` whose default is the relative period of the question (`default="this_month"` for "this month"; `this_year`, `30d`, `90d`, `365d`), two dates (`default="2026-11-01, 2026-11-30"`) only when the question names a fixed period.

## How the figures arrive

The queries of a render are one watch (`mcp.watchTool`), whose identity is its input: the queries of the batch, under ids that depend on the queries only. Claude keeps the answers (5 minutes fresh, then a day unused: fixed): a dashboard opened again shows the figures Claude kept at once, then asks again, and the components are drawn again when new figures arrive. A component that asks for a query a watch holds is answered from it, with no call: going back to a filter costs nothing. The watches no component shows any more are closed, and a page holds at most 48 (Claude allows 64 per view). `refresh()` of the dashboard forgets what Claude kept (`mcp.invalidate`).

**Errors.** Each code of the capability has its own text, in English and in French. A transient error (`server_unavailable`, `rate_limited`, `upstream_error`...) keeps the figures shown, and the status bar at the top of the page offers "Retry"; a refusal (`needs_reauth`, `server_not_connected`, `blocked_by_policy`, `approval_required`...) takes them away. A watch never asks the person for their approval: on `approval_required`, the status bar shows "Allow", which makes one call (`mcp.callTool`), the one that opens the request. Where `window.claude.use("mcp")` gives `null` (a copy of the page that cannot use connectors), each component says: "Open this dashboard in claude.ai, with the connector of its figures, to see them."

**When the figures were computed.** Each answer has `meta.computed_at` (the server) and `meta.stored_at` (when Claude kept it); the `status` of `window.dashboard`, also sent to the document as a `bic:claude-mcp` event, gives the latest of each (`computedAt`, `storedAt`).

## Save it in your application

When the person asks to save the artifact, the model calls `save_artifact({ title, html })` with the same HTML as the Claude artifact, or `save_artifact({ title, html, artifact })` to save a new version of an artifact saved before. Its description says to call it only then; there is no tool that shows an artifact in the conversation, and no "Explorer" button.

- **Checked as a live dashboard**: `Artifact.validate` (named measures, a `<source-view>` checked as at each run, filters allowed), and the rules of a live dashboard (`bi_components._mcp_app`): no `table="q_..."` (an artifact has no state), no date written in the SQL of a view. Entries of state written in the HTML are removed. With errors, nothing is saved and the model reads them.
- **Kept** in the store of the caller (`Caller.artifacts`, which `caller(request)` gives; none: the model is told the dashboard stays in the conversation) with its title, its version (1, then one more each time the same `artifact` is saved), `created_at`, its author (`Caller.user`: in the example, the identity of the token of the session, `get_access_token()`, none since it has no authentication) and its owner (the author of its first version). What the store refuses is told to the model: `Forbidden` on a new version, it is told to save a copy of its own. The example keeps them in a folder with `FileSystemArtifactStore` of the Python package ([Keep artifacts and conversations](python/artifacts.md#store)), in the memory of its instance on Cloud Run (lost at a restart, hence one instance at most): a real server keeps them in its database, with a subclass of `ArtifactStore` given to `create_app`.
- **Answered** with `structuredContent: { id, version, url }`, `url` being `PUBLIC_URL/artifacts/{id}`.
- **Served** at that address (`?version=n` for an earlier one) by a Host page, as every page that shows HTML written by a model: its title, its version, the time of its figures, and `artifact.js` of the example, which loads `bi-components-host.js` of the server and shows the HTML with `embedDashboard`, in a sandboxed frame (`sandbox="allow-scripts"`, no network). The scripts of the model run there, as in a Claude artifact, with no access to the origin of the server, its cookies or its API. `embedDashboard` leaves out the script line (jsDelivr) and the `layout.css` line, since the frame has both from the server, and keeps the `<source-view>` on the side of the Host: the page adds the SQL of a view to each query on its name (`view: { sql, date_column }`), and sends the queries of the frame to `PUBLIC_URL/api/queries`, answered by the same function, engine and rights as `run_queries` (the view checked again at each run), with the session of whoever opens the page. The HTML reaches the page as data, JSON in a `<script type="application/json">` in which `<`, `>` and `&` are escaped, never as its markup.

An artifact can carry [output tags](../guides/outputs.md) too (`<output-email>`, `<output-teams>`...): Claude shows the dashboard only, as the outputs need a render on your server. `save_artifact` saves them with the page, and answers what each channel simplifies ("Outputs: line 12: `<bar-chart id="countries">` is drawn as text bars in Google Chat"), so that the model can say so; an output a channel refuses is an error, as any other. Your scheduler then renders the saved page with `artifact.render(engine)` and sends the files.

## Known limits

- **A version of the library on npm.** The script line names the version of the server's package on jsDelivr: a server built from an unpublished version gives artifacts that load nothing.
- **The first connector that has `run_queries` answers.** There is no tag to name another; the declaration of the artifact decides which connectors are listed.
- **The name of the connector must match.** A colleague who opens a shared artifact needs a connector of that name; otherwise the page says that none of their connectors answers `run_queries`.
- **No connector, no visual.** When the person removes the connector from Claude, no visual of the server renders any more, frozen (the interface of `show_dashboard` is served by the connector) or live.
- **No authentication in the example.** Every session sees every country, and a saved artifact has no author: see [Not yet](mcp-server.md#not-yet).

## Former sections of this page { #moved }

[Ask Claude for one](../guides/claude-chatgpt.md#3-live-dashboards-a-claude-artifact){ #ask-claude-for-one .moved }: the steps are in the guide.
