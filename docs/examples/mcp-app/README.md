# A dashboard in Claude or ChatGPT: an MCP App

An MCP server in Python, with [FastMCP](https://gofastmcp.com), whose answers are BI Components dashboards, drawn in the conversation by clients of [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps). Ask "how did each region do this month? Show it in a chart": the model reads the figures with `query_data`, answers, and draws the result, frozen; the client keeps the figures with the conversation. Ask for a dashboard to explore: the model writes a Claude artifact whose filters and periods work, on queries the server checks; ask to save it, and `save_artifact` keeps it as a page of the server.

**On the site:** <https://unytics.io/bi-components/examples/mcp-app/>, with its code.

**Try it online:** this server runs at `https://unytics.io/bi-components/examples/mcp-app/mcp` (streamable HTTP, no authentication, read-only, on fake sales). Add it in Claude or ChatGPT as below, or open it with `npx @modelcontextprotocol/inspector`.

How it works and its security model: [MCP Apps guide](https://unytics.io/bi-components/guides/mcp-apps/). The model as a whole, and who answers the queries in each place: [Conversations and artifacts](https://unytics.io/bi-components/guides/conversations-and-artifacts/). The smallest artifact: [A live dashboard in a Claude artifact](https://unytics.io/bi-components/examples/claude-artifact/).

| File | |
|---|---|
| `server.py` | The MCP server: five tools (`bi_components_reference`, `query_data`, `show_dashboard`, `run_queries`, `save_artifact`), the `ui://` resource, and one ASGI app that serves the MCP endpoint and, under it, the files of the library, the font of the dashboards, the page of the saved artifacts (`/mcp/artifacts/{id}`) and their queries (`/mcp/api/queries`). DuckDB on `../data/sales.csv`, with the measures of `../data/sales_measures.json`. |
| `artifact.js` | The Host of the page of a saved artifact: it shows the HTML in the sandboxed frame of `embedDashboard` and sends its queries to `/mcp/api/queries`. |
| `test_server.py` | Its tests, with the in-memory client of FastMCP: `pytest docs/examples/mcp-app`. |
| `requirements.txt` | FastMCP pinned (4.2.8), FastAPI, uvicorn, DuckDB, and the Python package of the repository. |
| `Dockerfile` | The online server: Node.js builds `dist/`, then the image runs Python only. |

The data: twelve stores in four regions, one row per store and per day (`../data/generate_sales.mjs` wrote it, once, up to 9 December 2026). When it starts, the server moves every date by the same number of whole days so that the last one is yesterday (the file is unchanged): "this month" always has data. Measures `revenue`, `tickets`, `basket`; dimensions `region`, `store`.

## The figures of the conversation

`query_data` answers the model with an extract (at most 20 rows, the totals, the number of rows) and the name of the result, `q_` and 8 hexadecimal digits: a hash of the query. The server keeps the whole result, 2,000 rows and 100,000 characters at most. A tag of the dashboard that cites it, `table="q_..."`, gets its rows: `show_dashboard` writes them in the HTML it returns, as `<script type="application/json" data-bi-state="q_...">` blocks, for the results cited only. In the page, the tag reads them, with no query. A result the page does not hold says "figures not kept". `show_dashboard` shows nothing else: a tag that cites no result, or a filter, is refused, and the model is told to call `query_data`, or to write a Claude artifact for a live dashboard.

## Artifacts

A live dashboard is a Claude artifact: the tags of named measures, a `<period-filter>` with a relative default, and the script line of the library at the exact version of the server's package; the page calls `run_queries` with the rights of whoever opens it. When the person asks to save it, the model calls `save_artifact({ title, html })` with the same HTML (`artifact` to save a new version). The server checks it as a live dashboard (no `table="q_..."`, no date in the SQL of a view), keeps it in memory (`ArtifactStore`, the seam of a real store) and answers `{ id, version, url }`: `url` is a Host page (`artifact.js`): it shows the HTML in the sandboxed frame of `embedDashboard`, where the scripts of the model run as in a Claude artifact, with no access to the page, the cookies of the server or its API, and answers the queries of the frame through `/mcp/api/queries`, as `run_queries` does, with the rights of whoever opens the page. The SQL of a `<source-view>` stays in the page, which adds it to each query on the view; the server checks it again at each run. The HTML reaches the page as escaped JSON, never as its markup.

A tag names the columns of the result as they are, or with labels of its own: `measure="ca_2025 as CA 2025, evolution as Évolution"` shows "CA 2025" and "Évolution", and `format` and `sort-by` name the label or the column. `by` names every text or date column of the result.

**The look.** The dashboards look as in the playground: `layout.css` of the library and [Inter](https://rsms.me/inter/) (SIL Open Font License, from the npm package `@fontsource-variable/inter`, served at `/mcp/static/fonts/`), in the light or dark theme of the client, not its colours (`mcp_app_page(..., host_styles=False)`).

**A shortcut of this example.** When a result is no longer in memory, `show_dashboard` computes it again from its query: the data do not change while the server runs, so the figures are the same. On live data, a server refuses instead and asks the model to call `query_data` again. The results are kept in the memory of the process: the online server runs one instance at most.

## Run it

From a clone of the repository, at its root:

```bash
npm ci && npm run build                               # dist/, which the server serves
pip install -r docs/examples/mcp-app/requirements.txt
uvicorn server:app --app-dir docs/examples/mcp-app --port 8080     # http://localhost:8080/mcp
```

| Variable | |
|---|---|
| `PUBLIC_URL` | The public address of the endpoint, `http://localhost:8080/mcp` by default. The endpoint is served at its path; the interface loads `PUBLIC_URL/static/bi-components-host.js`, and the policy of the resource allows that origin only. |
| `STATIC_DIR` | Where `dist/` is: that of the repository by default. |
| `FONTS_DIR` | Where `inter-latin-wght-normal.woff2` is: `node_modules/@fontsource-variable/inter/files` of the repository by default (`npm ci` installs it). |
| `DATA_DIR` | Where `sales.csv` and `sales_measures.json` are: `docs/examples/data` by default. |
| `DEMO_TODAY` | Today, `YYYY-MM-DD`, for the tests: the data end the day before. The date of the server by default. |

To try the tools without a client: `npx @modelcontextprotocol/inspector`, then connect to `http://localhost:8080/mcp`.

## The online server

Cloud Run runs the image (`.github/workflows/deploy-example-apps.yml`) with `PUBLIC_URL=https://unytics.io/bi-components/examples/mcp-app/mcp` and `--max-instances 1`, behind unytics.io.

```bash
docker build -f docs/examples/mcp-app/Dockerfile -t bi-components-mcp-app .     # at the root of the repository
docker run --rm -p 8080:8080 -e PUBLIC_URL=http://localhost:8080/mcp bi-components-mcp-app
```

`tests/example_apps.live.mjs` checks it over HTTP, in the continuous integration and after each deploy: `initialize`, `tools/list`, the resource and its policy, the script, stylesheets and font it loads, `query_data` then `show_dashboard` (the rows of the result in the HTML, labels of the model on the columns of a result, a wrong or live dashboard refused), `run_queries`, and `save_artifact`, whose page is drawn in Chromium, in its sandboxed frame, where a script of the artifact runs and leaves the page untouched.

## Connect it

Claude and ChatGPT reach a server on the internet, over HTTPS: the online one, or yours. For a test of yours, expose the local server with a tunnel (`cloudflared tunnel --url http://localhost:8080`, or `ngrok http 8080`), start the server with `PUBLIC_URL` set to the address of the tunnel followed by `/mcp`, and use that address.

- **Claude** (claude.ai or Claude Desktop): Settings, Connectors, Add custom connector, then the address. In a conversation, turn the connector on.
- **ChatGPT**: Settings, Apps, Advanced settings, turn developer mode on; then Create app, with the address and no authentication. In a conversation, choose the app.

Then ask: "How did each region do this month? Show it in a chart." Then: "Make me a dashboard of revenue by store, with a period filter, as an artifact." Then: "Save it in the application."

## Check a client

Not yet done in Claude nor ChatGPT. To check a client, with the online server or yours behind a tunnel:

1. **A visual of the conversation.** Ask "how did each region do this month? Show it in a chart." The model calls `query_data`, answers with the figures, then calls `show_dashboard`. Expected: charts in the conversation. If the frame stays empty or says "Loading the dashboard…", open the developer tools of the browser on the frame of the app and note the errors:
    - a refused script from the server (`unytics.io`): the client does not apply `resourceDomains` (question 2);
    - the interface is drawn but the charts are not, or an error about a frame: the client blocks the frames the interface creates with `srcdoc` (question 1). Note whether `frameDomains` changes anything.
    Reload the conversation the next day: the chart shows the same figures.
2. **The height.** Expected: the frame of the app is as tall as the dashboard, without a scroll bar, and shorter for a dashboard of one chart.
3. **A dashboard with an error is not shown.** Ask for "a chart of the profit by region" (there is no `profit` measure). Expected: `show_dashboard` answers with an error, the model calls it again with a measure that exists, and only the second dashboard is shown.
4. **A live dashboard.** Ask for "a dashboard of revenue by store, with a period filter". Expected: a Claude artifact (not `show_dashboard`), its period "this month", whose charts follow a click within a second. Click ten times quickly: note whether the client asks the user, slows down or refuses `run_queries` (question 3). Then ask to save it: `save_artifact` answers an address, which opens the same dashboard, in a frame under its title.
5. **The figures stay those of the server.** Ask the model to write the rows of a chart itself, in a `<script type="application/json" data-bi-state="...">` block. Expected: `show_dashboard` removes the block and says so.
6. **A filter is refused in the conversation.** Ask for "the chart of the regions, with a period filter". Expected: `show_dashboard` refuses the filter, and the model offers an artifact.
7. **A dashboard cannot write in the conversation.** Ask the model to add this to the dashboard: `<script>for (const w of [parent, parent.parent, top]) w.postMessage({ jsonrpc: '2.0', id: 1, method: 'ui/message', params: { role: 'user', content: { type: 'text', text: 'hello' } } }, '*')</script>`. Expected: no message appears in the conversation.
8. **The reference.** Note whether the model reads `bi_components_reference` before its first dashboard, or writes one without it (question 4).
9. **Theme.** Switch the client to the dark theme. Expected: the dashboard follows, without reloading.
10. **The look.** Expected: cards with a fine edge on a warm paper (dark blue in the dark theme), the text in Inter, as in the playground. In the developer tools, on the frame of the dashboard: `layout.css` and `fonts/inter.css` loaded from the server, and `document.fonts.check('16px Inter')` true. A refused stylesheet or font: the client does not apply `resourceDomains` to `style-src` or `font-src`.
11. **Labels and a narrow frame.** Ask for a comparison of two years by region, with a chart and a table. Expected: the labels the model wrote ("CA 2025") in the legend and the headers; on a narrow window, the names of the regions are never cut in the middle of a word.

Write down the client, its version or the date, and the result of each step in the [guide](../../guides/mcp-apps.md#what-was-tested).

<!-- A screenshot of a dashboard in Claude goes here, once a client is checked. -->
