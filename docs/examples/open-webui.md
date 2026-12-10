# A dashboard in Open WebUI

<span class="setup__tag">3 · Sandbox</span>

[Source on GitHub](https://github.com/unytics/bi-components/tree/main/docs/examples/open-webui) · [Guide](../guides/generative-ai.md)

[Open WebUI](https://openwebui.com) is an open-source chat interface that you run on your own server, with any model: Ollama, or an OpenAI-compatible endpoint. Give it one tool server, and "show me revenue by country and by channel" answers with a live dashboard in the conversation. The charts filter each other, and a file of measures answers them within the rights of the user.

<video controls muted playsinline preload="metadata" poster="../../assets/open-webui-poster.jpg" width="1280" height="800" aria-label="A question in Open WebUI 0.14.0, answered with a dashboard: the model reads the reference, its first dashboard is refused, the corrected one is shown, and a click on France filters the other charts">
  <source src="../../assets/open-webui.webm" type="video/webm">
  <source src="../../assets/open-webui.mp4" type="video/mp4">
  <a href="../../assets/open-webui.mp4">The video (MP4, 34 s)</a>
</video>

*Open WebUI 0.14.0, with a recorded model ([`fake_model.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/open-webui/fake_model.py)): no model is called. The tool server, the frames and the queries are real. The model reads the reference; its first dashboard names a measure that does not exist, so it is refused, and the model gets the problems as the result of the tool; the corrected one is shown in the conversation; a click on France filters the other charts. The user sees four countries: Belgium, which is in the data, is filtered out by the server. Recorded with [`record_video.mjs`](https://github.com/unytics/bi-components/blob/main/docs/examples/open-webui/record_video.mjs).*

It needs a model and an account, so it is not deployed on this site: [run it locally](#run-it-locally).

## How it works

```
Open WebUI                                    tool server (server.py)
 ├─ the model calls bi_components_reference ─▶ the tags, the measures, the scope of the user
 ├─ the model calls show_dashboard(html) ────▶ validate_dashboard
 │    refused: the problems go back to the model, which calls it again
 │    accepted: a page of HTML, Content-Disposition: inline
 └─ frame of Open WebUI (sandbox, opaque origin)
     └─ dashboard.html, written by the server   holds the token of the queries
         └─ <iframe sandbox="allow-scripts">   the HTML of the model, no network
              a click on a bar ─▶ embedDashboard checks the query ─▶ POST /queries
                                                                    the engine of the file of measures:
                                                                    names only, rights of the user
```

The model writes tags and names measures. It never writes SQL, and it never writes the page that runs in Open WebUI. Its HTML only runs in the innermost frame, which has no network access.

One frame per dashboard, under the message that shows it, as the [playground](../guides/conversations-and-artifacts.md#in-your-page-the-playground) and Claude do. The difference: here the dashboard is live, its queries asked of the tool server each time it is shown, with the token of the user; in the playground, a visual of the thread holds frozen figures (`query_data`, then `show_dashboard` with `table="q_..."`), and a live dashboard is an artifact, opened apart. The tool server of this example has no `query_data` yet.

## Why a tool server

Open WebUI 0.14.0 (7 December 2026) has four ways to show something richer than text in a conversation. They were read in its source, at that version:

| | What Open WebUI does with it | For a dashboard |
|---|---|---|
| **A tool server of OpenAPI** (this example) | A result with `Content-Disposition: inline` and `Content-Type: text/html` is shown in a frame (`process_tool_result`, `backend/open_webui/utils/middleware.py`). Any other result goes to the model as it is. | The server checks the dashboard, shows it, and answers its queries. Written in any language; Open WebUI only needs its address. |
| A Python tool, pasted in Workspace, Tools | The same frame for an `HTMLResponse` it returns, with an optional text for the model. | It runs inside Open WebUI, with no address of its own: nothing could answer the queries of the dashboard after it is shown, unless a second server does. |
| An MCP server with an MCP App | Open WebUI renders [MCP Apps](../guides/mcp-apps.md) (`MCPApp.svelte`). | Each `tools/call` of the app opens a confirmation dialog. Each render of a dashboard sends one, so the user would confirm every click. The [MCP App example](https://github.com/unytics/bi-components/tree/main/docs/examples/server) is for clients that do not ask. |
| An HTML block of the model, as an artifact | Rendered from the text of the answer. | HTML written by the model, not checked by a server, and with no engine to answer it. |

The frame of a tool result is `<iframe sandbox="allow-scripts allow-popups allow-downloads" srcdoc="...">` (`FullHeightIframe.svelte`): scripts run, with an opaque origin, so the page cannot read the session of Open WebUI. Two settings change it. **iframe Sandbox Allow Same Origin**, a setting of each user (Settings, Interface), adds `allow-same-origin`; leave it off. `IFRAME_CSP`, a variable of the server, adds a Content Security Policy to every such frame; empty by default. If you set one, allow the tool server in `script-src` and `connect-src`, and do not block frames: the dashboard is a frame of the page (not tested with a policy).

## The tool that shows a dashboard

The model sends the HTML of a dashboard. The server checks it with `validate_dashboard` of the [Python package](../guides/python.md), on the file of measures, as a sandboxed frame will run it. A refused dashboard is answered in JSON, which Open WebUI gives to the model; the model corrects it and calls the tool again. An accepted one is answered with the page, and a token that holds the rights of the user who asked:

``` python
--8<-- "docs/examples/open-webui/server.py:show_dashboard"
```

What the model gets back for a dashboard with a measure that does not exist:

``` json
{"shown": false,
 "message": "The dashboard was not shown. Fix these problems and call show_dashboard again with the whole dashboard.",
 "problems": [{"line": 9, "code": "unknown-measure",
   "message": "\"profit\" is not a measure the server knows. The measures are: revenue, orders, units, avg_order_value, web_revenue, web_share."}]}
```

The other tool, `bi_components_reference`, gives the model the tags it may write (`components_reference(capabilities=..., setup="sandbox")`), the measures of the file, and the values the user can see.

## The page in the conversation

`dashboard.html` is written by the server, with the HTML of the model as data in a `<script type="application/json">` element. It calls `embedDashboard`, which puts the dashboard in its own sandboxed frame, checks each query the frame sends, and passes it to `resolveQuery`. The queries of one render are sent together:

``` js
--8<-- "docs/examples/open-webui/dashboard.html:embed"
```

It tells Open WebUI its height with the message Open WebUI listens for, `{ type: 'iframe:height', height }`, and follows the light or dark preference of the browser.

## The queries

`POST /queries` takes the token and the queries of one render. The [engine of the file of measures](../guides/measures-and-sql.md#a-server-in-a-few-lines) checks each query again, looks each name up in the file, and applies the rights in the token with `restrict_filters`. One refused query does not refuse the others:

``` python
--8<-- "docs/examples/open-webui/server.py:queries"
```

## Security

- **The HTML of the model never runs with the privileges of Open WebUI.** It runs two frames down, in `<iframe sandbox="allow-scripts">` with no network, as in every [sandbox](../guides/sandbox.md). The page around it is the server's.
- **Measures by name only.** A query names measures and dimensions of the file. SQL, an unknown name or a table is refused by the engine, whatever the frame sends.
- **The rights come from the server.** Open WebUI sends the email of the user (`ENABLE_FORWARD_USER_INFO_HEADERS=true`); `rights_for` gives the rights; the token signs them, with an expiry. The frame of the dashboard never sees the token.
- **The tools need a key** (`TOOL_KEY`), the key of the connection in Open WebUI: nobody else can get a token.
- **A dashboard cannot write in the conversation.** Open WebUI accepts prompt messages (`input:prompt`, `input:prompt:submit`) from the frames it created, and asks the user to confirm them. The frame of the dashboard is not one of them: its messages are dropped. With **iframe Sandbox Allow Same Origin** on, Open WebUI trusts prompt messages from any frame; leave it off.
- **What is left to you:** a real `rights_for`, a `SECRET` that survives restarts, HTTPS for the tool server when Open WebUI is served over HTTPS.

## Run it locally

``` bash
cd docs/examples/open-webui
docker compose up                       # Open WebUI 0.14.0 on http://localhost:3000, Ollama on this machine
OPENAI_API_BASE_URL=http://recorded-model:8099/v1 docker compose --profile recorded up   # no model: the recording
```

Choose a model that calls tools, turn on **BI Components** under `+` in the message box, and ask for a dashboard. Other endpoints, the settings and the steps without Docker: [README](https://github.com/unytics/bi-components/tree/main/docs/examples/open-webui#run-it).

The tool server is tested without Open WebUI and without a model: `python -m unittest docs/examples/open-webui/test_open_webui.py` sends the recorded tool calls (a refused dashboard, then the corrected one), and the queries of the page, within the rights of the user.

## What was checked in Open WebUI

On 8 December 2026, Open WebUI 0.14.0 (`pip install open-webui==0.14.0`), the recorded model and this server, in Chromium:

- the model read the reference; the first dashboard was refused, and its problems reached the model as the result of the tool;
- the corrected dashboard was shown in the conversation, at its height, without a scroll bar;
- a click on France filtered the other charts;
- Belgium never appeared;
- a dashboard whose script posts `input:prompt` and `input:prompt:submit` to `parent`, `parent.parent` and `top` put nothing in the message box and asked for nothing.

Not checked: a real model, the Docker images (no Docker daemon where this was written), a dark theme.
