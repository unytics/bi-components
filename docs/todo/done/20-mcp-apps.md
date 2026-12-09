---
title: 20 · MCP Apps
search:
  exclude: true
robots: noindex, nofollow
---

# 10 · MCP Apps: a dashboard inside Claude or ChatGPT

Priority 10 of the [roadmap](second-ten.md). Size: L, in five parts. Needs nothing. Better after [item 9](19-measures-file.md), which gives the dictionary and its descriptions to the tool. It replaces the [first brief](10-mcp-app-first-brief.md), written before the validator, the Python package and the export existed, and not built. The first part is still a short written finding, before any code.

## Why

nao serves its charts and stories as MCP Apps, drawn inside Claude and ChatGPT; "a kit to do the same with a BI Components dashboard does not exist" (`docs/compare/assistants.md#nao`). dbt Charts has "a connector for Claude and ChatGPT", Rill and Lightdash an MCP server (`docs/compare/reports-as-code.md#dbt-charts`, `rill.md`, `lightdash.md`). Streamlit, since 1.67, has "a dashboard an agent can read: its figures as data, over HTTP or MCP, with no more access than the viewer" (`docs/compare/streamlit.md`).

A dashboard of BI Components is already HTML made for a sandboxed frame with no network, whose data comes through messages. What exists now, and did not when the first brief was written:

- `embedDashboard` (`src/connectors/host-bridge.js`): the Host page puts the dashboard in `<iframe sandbox="allow-scripts">`, checks every query with `sanitizeSpec`, answers with `resolveQuery`, owns the state (`setState`, `onStateChange`), and accepts downloads only with its `downloads` option. The frame side is `src/connectors/iframe-bridge.js`.
- `validateDashboard(html, { setup: 'sandbox', dictionary, tables })` (`src/validate.js`, exported by `bi-components-host.js`): errors with a line and a fix, to give back to a model.
- `dist/components-reference.txt` (`componentsReference` in `src/manifest.js`, at most 12,000 characters): the text a model reads.
- `compileSQL`, `validateTableSpec`, `restrictFilters` in JavaScript; `validate_spec`, `restrict_filters`, `compile_sql`, `answer_batch` in the Python package.
- What is still missing: the frame has a fixed height (`height: 100%` in `embedDashboard`; it cannot tell its Host how tall it is), and nothing speaks the protocol of MCP Apps.

## What the specification says today

Read on 7 December 2026:

- <https://modelcontextprotocol.io/docs/extensions/apps> (no date on the page). MCP Apps is an extension of MCP. Clients listed: Claude, Claude Desktop, VS Code GitHub Copilot, Microsoft 365 Copilot, Goose, Postman, MCPJam, Archestra.AI.
- The specification `specification/2026-01-26/apps.mdx` of <https://github.com/modelcontextprotocol/ext-apps>, status "Stable (2026-01-26)", SEP-1865, created 2025-11-21. Also a `specification/draft/`.
- OpenAI's page "MCP Apps in ChatGPT" (<https://developers.openai.com/apps-sdk/mcp-apps-in-chatgpt>, no date): ChatGPT implements the standard, keeps `window.openai` as a compatibility layer, and recommends the standard names. Its changelog lists "MCP Apps compatibility" in February 2026 (seen through a search, not read in full).
- Not read: the npm page of `@modelcontextprotocol/ext-apps` (refused to the fetch). Check its version.

What matters here:

| Question of the first brief | Answer in the 2026-01-26 specification |
|---|---|
| How a tool declares its interface | `_meta.ui.resourceUri` on the tool, pointing at a `ui://` resource of type `text/html;profile=mcp-app`. `_meta.ui.visibility`: `["model"]`, `["app"]` or both (the default). |
| Can the frame call a tool, any time? | Yes, `tools/call` over JSON-RPC `postMessage`, proxied by the client, which "MAY" block or ask the user. A tool with `visibility: ["app"]` is hidden from the model, and the client must refuse a call from the frame to a tool without `"app"`. |
| Size limit | None in the specification. |
| Scripts from a CDN? | Default CSP: `default-src 'none'`, inline scripts and styles allowed, `connect-src 'none'`. The resource asks for more with `_meta.ui.csp`: `resourceDomains` (scripts, styles), `connectDomains`, `frameDomains`. ChatGPT blocks nested frames by default. |
| Can the HTML differ per call? | The resource is a template the client "MAY prefetch and cache". The data of a call comes as `ui/notifications/tool-input` (the arguments) and `ui/notifications/tool-result` (`content` for the model, `structuredContent` for the interface only). So the dashboard travels in the tool call, not in the resource. |
| Theme, size | `ui/initialize` returns a `hostContext`: `theme`, `styles.variables`, `locale`, `containerDimensions`, `displayMode`; changes come as `ui/notifications/host-context-changed`. With a flexible height the frame sends `ui/notifications/size-changed`. |
| Telling the model what is on screen | `ui/update-model-context`; `ui/message` sends a message in the conversation. |
| Downloads | Not in 2026-01-26. The draft adds `ui/download-file` (capability `downloadFile`); ChatGPT has `window.openai.getFileDownloadUrl`. |

## Goal

A company gives its assistant one MCP server. "Show me revenue by region this quarter" answers with a live, cross-filtering dashboard in the conversation, on data the server checked for this user. The model can read what the viewer selected.

Three tools: `bi_components_reference()` (for the model: the components reference and the tables or measures), `show_dashboard({ html, title })` (for the model), `run_queries({ queries })` (for the interface only).

## Design

### 1. The finding

Read the current specification again and write in the pull request, with links and dates: what changed since 2026-01-26 (the draft), the version of `@modelcontextprotocol/ext-apps`, and these answers, tested in Claude and ChatGPT with a fixed dashboard:

1. Does a frame with `sandbox="allow-scripts"` and a `srcdoc` work inside the frame of the client? `embedDashboard` already makes two levels (`buildSrcdoc`); the interface adds a third. Which `frameDomains` does it need, if any?
2. Is `cdn.jsdelivr.net` in `resourceDomains` accepted, and does the inner frame load `bi-components.js` from it?
3. How many `tools/call` per second does a client allow from the interface before it asks the user?
4. Does a long tool description work, or must the reference come from a tool?

Stop and ask if question 1 is "no" in both clients: the design below depends on it.

### 2. The interface is a Host

The first brief planned a new connector in the frame (`src/connectors/mcp-app.js`). Do not: make the interface of the MCP App a Host, and keep the frame as it is.

- The resource `ui://bi-components/dashboard.html` is a small page written by the library: it loads `bi-components-host.js` (pinned version, jsDelivr, in `_meta.ui.csp.resourceDomains`) and calls `showMcpDashboard(document.body)`.
- `showMcpDashboard` is a new function in `src/mcp_app.js`, exported by `bi-components-host.js`. It speaks the protocol directly (about 150 lines: `ui/initialize`, `ui/notifications/initialized`, the tool-result and host-context notifications, `tools/call`, `size-changed`, `update-model-context`), with no SDK, so no new dependency. It calls `embedDashboard(container, { html, resolveQuery, theme, lang, autoHeight: true })` with the `html` of `structuredContent` of the result of `show_dashboard`, never the raw arguments (the server validated the first, not the second).
- `resolveQuery` gathers the queries of a render (a window of 10 ms, 100 at most, as `src/connectors/http-api.js` does) into one `tools/call` of `run_queries`, and gives each its answer or its error.
- The theme: `hostContext.theme` gives `setState({ theme: { mode } })`; `styles.variables` are mapped to the `--bic-*` variables through the `css` option; `locale` gives `lang`.
- Why: the dashboard is written by a model, so it is untrusted. If it ran in the interface itself, a script of the dashboard could call `ui/message` (write in the conversation as the user), `ui/open-link`, `ui/update-model-context` (whisper to the model), and any tool visible to the app. In the nested frame it only has the messages of `iframe-bridge.js`, and every query passes `sanitizeSpec` in the interface, then the server. A dashboard written by the server's own author may run without the nested frame; never one written by a model.

### 3. The frame reports its height

A new message `SIZE { height }` from `iframe-bridge.js` (a `ResizeObserver` on `document.documentElement`, at most once per animation frame), and a new Host option `autoHeight` in `BRIDGE_OPTIONS`: `true` (at most 5,000 px) or a number of pixels. `HostBridge` sets the height of the iframe; the outer frame of `buildSrcdoc` follows. The threat: a dashboard that grows without end to push the Host page around; hence the bound, and the option being off by default. Useful outside MCP too: the Streamlit `dashboard(height=...)` can use it.

### 4. The example server: `docs/examples/mcp-app/`

- Node, the official TypeScript SDK `@modelcontextprotocol/sdk` (a dependency of the example, not of the library), DuckDB with `@duckdb/node-api`, the data of `docs/examples/data/`.
- Table mode first, since everything exists in JavaScript: `show_dashboard` runs `validateDashboard(html, { setup: 'sandbox', tables })`. On errors it answers `isError: true` with the errors as text, so the model writes again, and shows nothing. On success `content` says "Dashboard shown: 4 components" and `structuredContent` holds `{ html }`.
- `run_queries`, `visibility: ["app"]`: `sanitizeSpec`, `validateTableSpec`, `restrictFilters` with the rights of the user of the MCP session (a fixed profile in the example, as the playground has), `compileSQL`, values as parameters. The server is the guard: the client's frame is in the user's browser.
- `bi_components_reference` returns `dist/components-reference.txt`, the tables and their columns, and the rules of the sandbox. After [item 9](19-measures-file.md), a Python server on `answer_batch` and the measures engine, with named measures, is short: add it then.
- Styles: give the dashboard the Tailwind and daisyUI of the playground (`docs/examples/playground/core/bundler.py`, `dashboard.css`) as `resources`, in `resourceDomains` too, so that a dashboard written for one works in the other.
- A `README.md`: run it, connect it to Claude and to ChatGPT, a screenshot. Add the folder to `exclude_docs` in `mkdocs.yml` if needed.

### 5. A dashboard the model can read

Streamlit lets an agent read an application. Here, the interface tells the model what the viewer sees, with `ui/update-model-context`, after each change of selection (debounced, 1 s):

- A pure function `describeView(state, answers)` in `src/host_view.js`, exported by `bi-components-host.js`: the filters and the period, then for each component its title or measure and the first rows of its last answer (ten at most), as short text, 4,000 characters at most.
- It is built in the Host from what the Host holds: its own state and the answers it gave. Nothing comes from the frame, so a dashboard script cannot write in the model's context. The values themselves come from the database: say in `docs/guides/security.md` that text in the data reaches the model, as in any tool result.
- Any Host can use `describeView` for its own agent ("what did I just click?"), with or without MCP.

## Files

| File | Change |
|---|---|
| `src/mcp_app.js` | New: `showMcpDashboard`, the protocol, the batching of `run_queries` |
| `src/host_view.js` | New, pure: `describeView` |
| `src/connectors/iframe-bridge.js`, `host-bridge.js` | `SIZE`, `autoHeight` |
| `src/bi-components-host.js` | Exports |
| `tests/mcp_app.test.mjs` | Against a fake client: initialize, batching, an error for one query only, timeout, theme, refusal of the raw arguments |
| `tests/host_view.test.mjs`, `tests/host_bridge.test.mjs` | The text and its bound; `SIZE` bounded and ignored without `autoHeight` |
| `tests/e2e/pages/mcp_app.html`, `tests/e2e/run.mjs` | The resource in a page that plays the client: a click on a bar filters the other charts |
| `docs/examples/mcp-app/` | New: server, README |
| `docs/guides/mcp-apps.md` | New page under "Go further": the three tools, the security model, the clients tested with dates |
| `docs/guides/api.md`, `generative-ai.md`, `security.md` | `autoHeight`, `SIZE`, `describeView`; a link |
| `CHANGELOG.md` | One entry under "Added" |

## Out of scope

- A hosted MCP server.
- Downloads and print inside a client: wait for `ui/download-file` to be stable, then pass it as the `downloads` function of `embedDashboard`.
- `ui/message` from the dashboard: buttons that ask the model a question.
- A Python server before [item 9](19-measures-file.md).

## Done when

- In Claude and in ChatGPT, asking for a dashboard shows it in the conversation, at the height of its content, and a click on a bar filters the other charts.
- A dashboard with an unknown column is not shown: the model receives the errors and writes a second one.
- A query outside the rights of the user is refused by `run_queries`, whatever the dashboard does.
- A script in the dashboard that posts `ui/message` to its parent reaches nothing.
- After a click, the model can say what is selected.
- The guide says which clients were tested, with dates.

## Rules of the repository

Read `CONTRIBUTING.md` first. What matters most for this task:

- Vanilla ES modules in `src/`, no build step needed to run them, no new runtime dependency. `npm run build` (esbuild, `scripts/build.mjs`) only bundles `src/` into `dist/`.
- A component never builds SQL and never imports a connector. It turns its attributes into a query (`buildQuerySpec` in `src/query_spec.js`), asks `window.dashboard.query(spec)`, and draws `{ rows, meta }`. Keep it that way.
- The same dashboard must work in the three setups: a static page (DuckDB-WASM, `src/connectors/duckdb-wasm.js`), your backend (`<source-api>`, `src/connectors/http-api.js`) and the sandbox (`embedDashboard`, `src/connectors/host-bridge.js` and `iframe-bridge.js`).
- A field added to the query must be accepted by `sanitizeSpec` in `src/connectors/host-bridge.js`, which builds a clean copy and drops what it does not know. Anything that touches the sandboxed frame or the validation of its queries must say which threat it addresses.
- Use the attribute names of [item 1](11-signatures.md) if it is merged; otherwise the current ones.
- Code that can be tested without a browser goes in a pure module (no DOM, no CDN import), as `src/query_spec.js` and `src/format.js` do. `src/components/echarts.js` imports ECharts from a CDN and cannot be imported in Node.
- A change in behaviour comes with a test and a line in `CHANGELOG.md`, under the section of the next version, at the top of `CHANGELOG.md`.
- Documentation is in English, in short plain sentences. Every tag and attribute is listed in `docs/components.md`.

Checks to run before you finish:

```bash
npm test
```

```bash
npm install && npm install --no-save playwright && npx playwright install chromium && npm run test:e2e
```

```bash
pip install mkdocs-material mkdocs-redirects && mkdocs build --strict
```

[Back to the list](second-ten.md)
