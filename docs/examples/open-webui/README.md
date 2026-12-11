# Open WebUI · sandbox

[Open WebUI](https://openwebui.com) is an open-source chat interface, run on your own server, with any model: Ollama, or an OpenAI-compatible endpoint. With this tool server, "show me revenue by country and by channel" answers with a live dashboard in the conversation: charts that filter each other, answered by a file of measures, within the rights of the user.

It needs a model and an account, so it is not deployed: [watch the video](https://unytics.io/bi-components/assets/open-webui.mp4) (34 s, a recorded model). [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/open-webui) · [All examples](https://unytics.io/bi-components/examples/)

![A dashboard in Open WebUI](https://unytics.io/bi-components/assets/open-webui.png)

## What it is for

Dashboards in the chat your company already runs. The model writes tags and names measures: never SQL, never the page that runs in Open WebUI. The guide: [Generative AI](https://unytics.io/bi-components/guides/generative-ai/).

## How it works

![The sandbox setup: the dashboard runs in a frame without network, the Host checks each query and your server answers](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

1. The model calls `bi_components_reference` (the tags, the measures, the scope of the user), then `show_dashboard(html)`. The server validates it: refused, the problems go back to the model, which calls again.
2. Accepted, the server answers a page of HTML with `Content-Disposition: inline`, which Open WebUI shows in a frame with an opaque origin. That page, `dashboard.html`, is written by the server and holds the token of the queries.
3. The HTML of the model runs one frame further down, in `<iframe sandbox="allow-scripts">` with no network. `embedDashboard` checks each query and sends it to `POST /queries`: names only, the rights of the user.

**Why a tool server.** Of the four ways Open WebUI 0.14.0 shows rich results, only an OpenAPI tool server has an address that can answer the queries after the dashboard is shown. A Python tool has none; an MCP App asks the user to confirm each `tools/call`, so every click; an HTML artifact is unchecked and has no engine.

**Security.** The frame of the dashboard never sees the token. Open WebUI forwards the email of the user (`ENABLE_FORWARD_USER_INFO_HEADERS=true`); `rights_for` gives the rights, which the token signs with an expiry. The tools need `TOOL_KEY`. A dashboard cannot write in the conversation: Open WebUI drops prompt messages from frames it did not create. Leave the user setting **iframe Sandbox Allow Same Origin** off. Left to you: a real `rights_for`, a `SECRET` that survives restarts, HTTPS.

## Run it locally

With Docker, from this folder (Ollama on this machine, or the recorded model):

```bash
docker compose up                                                                           # http://localhost:3000
OPENAI_API_BASE_URL=https://api.example.com/v1 OPENAI_API_KEY=... docker compose up         # another endpoint
OPENAI_API_BASE_URL=http://recorded-model:8099/v1 docker compose --profile recorded up      # no model
```

Create the admin account, choose a model that calls tools, turn on **BI Components** under `+` in the message box, and ask for a dashboard. `TOOL_SERVER_CONNECTIONS` is read at the first start only: later, change the connection in Admin Panel, Settings, External Tools, or `docker compose down -v`.

Without Docker: `uvicorn server:app --port 8765`, then `pip install open-webui==0.14.0 && open-webui serve`, and add an OpenAPI connection to `http://localhost:8765` in External Tools.

| Variable | |
|---|---|
| `PUBLIC_URL` | The tool server, for the browser of the user (`http://localhost:8765`). HTTPS when Open WebUI is. |
| `TOOL_KEY` | The key Open WebUI sends (`dev-key`). Change it. |
| `SECRET` | Signs the tokens of the queries. Random at each start by default. |
| `TOKEN_TTL` | How long a dashboard keeps answering, in seconds (8 hours). |

## Key files

| File | Role |
|---|---|
| `server.py` | The tool server (FastAPI): the two tools in its OpenAPI document, `POST /queries`, the files of the library |
| `dashboard.html` | The page shown for an accepted dashboard: `embedDashboard`, the queries to the server |
| `docker-compose.yml`, `Dockerfile` | Open WebUI 0.14.0 and the tool server |
| `fake_model.py`, `recorded_conversation.json` | A recorded model: an OpenAI-compatible endpoint that replays a refused dashboard, then the corrected one |
| `test_open_webui.py` | The tool server without Open WebUI or a model: `python -m unittest docs/examples/open-webui/test_open_webui.py` |
| `screenshot.mjs`, `record_video.mjs` | The screenshot and the video, with Playwright in Open WebUI |

Checked on 8 December 2026 with Open WebUI 0.14.0 and the recorded model, in Chromium: the refusal reached the model, the corrected dashboard was shown, a click on France filtered the other charts, Belgium never appeared, and a script posting `input:prompt` to the parents put nothing in the message box. Not checked: a real model, the Docker images.

<details><summary>Record the video</summary>

Without Docker and without accounts (`WEBUI_AUTH=False`), from this folder, with an empty `DATA_DIR`:

```bash
DELAY=1.5 PORT=8099 python fake_model.py &                     # the recorded model, at the pace of a model
PUBLIC_URL=http://localhost:8765 TOOL_KEY=dev-key uvicorn server:app --port 8765 &
DATA_DIR=/tmp/owui WEBUI_AUTH=False ENABLE_FORWARD_USER_INFO_HEADERS=true OFFLINE_MODE=true ENABLE_OLLAMA_API=false \
  OPENAI_API_BASE_URL=http://localhost:8099/v1 OPENAI_API_KEY=none \
  TOOL_SERVER_CONNECTIONS='[{"type": "openapi", "url": "http://localhost:8765", "path": "openapi.json", "auth_type": "bearer", "key": "dev-key", "config": {"enable": true, "access_grants": [{"principal_type": "user", "principal_id": "*", "permission": "read"}]}, "info": {"id": "bi-components", "name": "BI Components"}}]' \
  open-webui serve --port 8080 &
OPEN_WEBUI=http://localhost:8080 node record_video.mjs out     # then the ffmpeg commands at the top of record_video.mjs
```

</details>
