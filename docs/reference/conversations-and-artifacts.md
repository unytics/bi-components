# Conversations and artifacts

The guide: [Claude and ChatGPT](../guides/claude-chatgpt.md). This page holds the detail.

An assistant that answers with figures needs two things: figures it has read, frozen in the conversation, and dashboards that stay live for whoever opens them. BI Components does both with the same tags. This page explains the model as a whole; [MCP Apps](mcp-apps.md) gives the details of the server, and [A live dashboard in a Claude artifact](../examples/claude-artifact.md) the smallest artifact.

## One HTML for every place

A dashboard is the same HTML wherever it is shown: tags such as `<score-card measure="revenue">` and `<bar-chart measure="revenue" by="region">`, and at most one script line. What changes from one place to another is who loads the files of the library and who answers the queries, never the tags. The validators, in JavaScript and Python, accept the script line, and `embedDashboard` removes it before the dashboard goes into its frame, which has its own.

## In the conversation: frozen figures

1. **The model reads.** It calls `query_data`: named measures and dimensions, or one `SELECT` the server checks. It gets an extract (the columns, at most 20 rows, the totals) and the name of the result, `q_` and 8 hexadecimal digits. The server ran the query with the rights of the person who converses, and keeps the whole result (2,000 rows and 100,000 characters at most).
2. **The model answers** from the extract, in its text.
3. **The model draws** with `show_dashboard`: tags that cite the result, `<bar-chart table="q_9250f54d" by="country" measure="revenue">`. The server checks the HTML and writes the rows of each result it cites in it, as `<script type="application/json" data-bi-state="q_...">` blocks. Only the server writes them: one written by the model is removed.

`show_dashboard` accepts frozen figures only. Every component cites a result, and no filter is allowed; nothing is clickable (no cross-filter, no legend that hides a series), hover and tooltips stay. A visual sends no query and calls no tool. The whole result is at most 120,000 characters, under what Claude shows (about 150,000); a larger one is refused and the model is told to cite fewer or more aggregated results.

**Kept by the client.** Claude or ChatGPT keeps the result of the tool with the conversation, and draws it again with our `ui://` resource, which it reads from the server each time. Reopened, the visual shows the same figures, with no query. Each visual keeps the version of the library that produced it (`structuredContent.version`), loaded from jsDelivr, so a later release does not break an old conversation. The interface comes from the connector: when the person removes the connector, the visuals of the server are no longer shown; when they add it again, they come back.

## Live dashboards: artifacts

A dashboard to explore, filter and share is made only when the person asks for one. It holds no figure: it asks for them each time it is opened, with the rights of whoever opens it.

**A Claude artifact.** The model writes the tags of named measures, filters with a relative default (`<period-filter default="this_month">`), and one script line at an exact version:

```html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.14.0/dist/bi-components.js" defer></script>
```

The page names no source. `bi-components.js` sees `window.claude.use` and installs the connector of Claude (`src/connectors/claude-mcp.js`): it asks `listTools()` and calls `run_queries` on the first connector that has it. The artifact declares the connector and the tool it uses, `{"mcp":{"servers":[{"server":"Sales MCP","tools":["run_queries"]}]}}`; `listTools()` only lists the declared connectors the viewer has, so the one that answers is the declared one. The viewer's own connection is used, with their rights; Claude asks for their consent when it needs to (the page shows "Allow"). A `<source-view>` is allowed for what the measures cannot say: its SQL leaves with each query, and the server checks it again at each run.

**Saved in your application.** When the person asks, the model calls `save_artifact` with the same HTML. The server checks it as a live dashboard (no `table="q_..."`, no date written in the SQL of a view), keeps it with a version, and serves at `/artifacts/{id}` a Host page that shows it with `embedDashboard`, in a sandboxed frame: the scripts the model wrote run there, as in a Claude artifact, with no access to the server's origin, cookies or API. The Host answers the queries of the frame through `/api/queries`, the same function as `run_queries`, with the rights of whoever opens the page; the SQL of a `<source-view>` stays in the Host, which sends it with each query on the view.

**In your own application**, a dashboard written by a model goes in `embedDashboard`: one sandboxed iframe with no network, whose queries the Host answers (`resolveQuery`), with the session of the page. See [A model in your app](../guides/model-in-your-app.md).

## In your page: the playground

The [playground](https://unytics.io/bi-components/examples/playground/) is this model in a page of your own, the Host. Its model calls the same tools as a model in Claude, `bi_components_reference`, `query_data`, `show_dashboard` and `save_artifact`, from the same MCP server (`agent.py` of the [example server](https://github.com/unytics/bi-components/tree/main/docs/examples/server) calls it through the in-memory client of FastMCP): there is no second set of tools to keep in step.

- **The thread** holds the messages. Each visual of `show_dashboard` is a sandboxed frame of its own (`embedDashboard`), under the text of its answer, with its frozen figures: it sends no query, and its `resolveQuery` refuses any.
- **The panel** shows the artifacts `save_artifact` keeps: a card in the thread opens a version. Its frame asks the Host, which sends the queries to `/api/queries`, with the rights of the viewer, as the page `/artifacts/{id}`.
- **One look.** The playground, the page `/artifacts/{id}` and your own Host link `conversation.css` (the thread, the visual cards, the panel), and `embedDashboard` gives every frame `layout.css` and Inter: a visual looks the same in Claude, in the playground, on the page of an artifact and on a static page.

**In Streamlit**, the [Streamlit example](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit) is the same model in a Python app: it imports the tools and the loop of the example server, shows each visual with `visual` (a frame of its own, frozen) and each saved dashboard with `dashboard` (live, in a panel beside the thread), with the look of the playground. See [Python, FastAPI, Streamlit](python.md#visual).

Another chat can follow the same model: one frame per visual, its figures written in it, and the live dashboards apart. The [Open WebUI example](../examples/code/open-webui.md) already shows one frame per dashboard, but a live one, whose queries its page asks the server with a signed token.

## Who loads what, who runs the queries

| Context | Who loads which files | Who runs the queries |
|---|---|---|
| A conversation in an MCP client (Claude, ChatGPT) | The client shows `ui://bi-components/dashboard.html`; it loads `bi-components-host.js` from our server, and its frame loads `bi-components.js`, `layout.css` and `echarts.js` at the version of the result, from jsDelivr, or from the server for its own version | Nobody: the figures are in the result. `query_data` ran them before, on the server, with the rights of the person who converses |
| A Claude artifact | Its script line loads `bi-components.js` from jsDelivr, at the exact version; the library adds `layout.css` and Inter from the same folder, and loads `echarts.js` when a chart needs it | `run_queries` of the first declared connector that has it, through `window.claude.use("mcp")`, with the viewer's connection and rights |
| A saved artifact, `/artifacts/{id}` | A Host page of the server imports its `bi-components-host.js`; `embedDashboard` gives its frame the server's `bi-components.js`, `layout.css` and Inter, in place of the script line | The Host, through `/api/queries` on the server, the same function as `run_queries`, with the rights of the viewer; the frame has no network |
| The playground, a visual of the thread | The page imports `bi-components-host.js` and links `conversation.css`; `embedDashboard` gives each frame `bi-components.js`, `layout.css` and Inter | Nobody: `query_data` ran them, its figures are in the frame |
| The playground, the panel | The same | The Host, through `/api/queries`, with the rights of the viewer the page names and the engine it chose |
| The Streamlit example, a visual or a saved dashboard | Streamlit serves the component of the package and its files; the component gives each frame `bi-components.js`, `layout.css` and Inter, and links `conversation.css` | A visual: nobody, as in the playground. A saved dashboard: Python (`resolve_query`), with the rights of the viewer the page names |
| Your application | The Host page imports `bi-components-host.js`; `embedDashboard` gives its frame `bi-components.js`, `layout.css` and Inter | The Host (`resolveQuery`), with the session of the page; the frame has no network |
| A plain page, `<source-table>` | The script line; DuckDB-WASM from jsDelivr when the first query needs it. `<source-table>` is the only tag that installs it | DuckDB-WASM, in the browser, on the files of the page |
| A plain page, `<source-view>` | Nothing more: it is no connector | The connector of the page: a view of DuckDB-WASM with `<source-table>`; sent with each query with `<source-api>` and in a Claude artifact, for the server to check and run; not supported by Cube and Supabase |
| A plain page, `<source-api>` | The script line | Your backend, one `POST` per batch of queries |
| A plain page, `<source-cube>` | The script line | Cube, called from the browser with a token for the viewer |
| A plain page, `<source-supabase>` | The script line | Postgres, through `bi.bi_query`, with the session of the signed-in user and the row-level security of your tables |
| A plain page, no source tag | The script line | Nobody: each component says "No data source" (DuckDB-WASM is never installed by default) |

**Opened from disk** (`file://`): the library still adds `layout.css` and Inter from the folder of its script (Firefox may refuse the font: the page then uses the system font). Browsers do not let such a page fetch a file next to it, so a `<source-table>` on a local file needs the folder served (`python3 -m http.server`). Outside Claude there is no `window.claude`: with no source tag, the page says "No data source".

The source tags are described in [Components](../components.md#data-sources).

## Security

- **Read-only.** `query_data`, `show_dashboard` and `run_queries` are marked read-only; `save_artifact` writes, and its description tells the model to call it only when the person asks.
- **The rights of the viewer.** `run_queries` and `/api/queries` apply the rights of whoever opens the dashboard, not of its author. Anyone with the developer tools can call them: the server checks every query (`validate_spec`).
- **The SQL of a view is checked at each run** (`check_view`: one `SELECT`, the allowed tables only, no table function), not only when the artifact is saved. There is no signature: a viewer can run a `SELECT` on the allowed tables within their own rights, which they already can with `query_data`.
- **Size caps.** A result of `query_data`: 2,000 rows and 100,000 characters. A result of `show_dashboard`: 120,000 characters. An answer of `run_queries`: 2,000 rows and 256 KB, 1 MB per call. The HTML of a dashboard or an artifact: 200,000 characters.
- **Only the server writes the figures of the conversation**; an entry of state written by the model is removed, and a visual never queries.
- **A saved artifact runs its scripts in a sandboxed frame only**: its page is a Host that holds the HTML as escaped JSON, never as markup, and shows it with `embedDashboard`; the frame has an opaque origin and no network.

More in [MCP Apps, Security](mcp-apps.md#security) and the [security model](../guides/security.md).

## Known limits

- **A Claude artifact needs a version of the library on npm.** Its script line names the version of the server's package on jsDelivr: a server built from an unpublished version gives artifacts that load nothing.
- **The first connector that has `run_queries` answers.** There is no tag to name another; the declaration of the artifact decides which connectors are listed.
- **The name of the connector must match.** The declaration names the connector as it is named in Claude. A colleague who opens a shared artifact needs a connector of that name; otherwise the page says that none of their connectors answers `run_queries`.
- **No connector, no visual.** Removing the connector hides the frozen visuals as well as the live ones.
- **No authentication in the example.** Every session sees every country, and a saved artifact has no author; OAuth for third-party clients is planned.
