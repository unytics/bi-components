# A dashboard in Open WebUI

[Open WebUI](https://openwebui.com) is an open-source chat interface, run on your own server, with any model: Ollama, or an OpenAI-compatible endpoint. With this tool server, "show me revenue by country and by channel" answers with a live dashboard in the conversation: charts that filter each other, answered by a file of measures, within the rights of the user.

![A dashboard in Open WebUI](../../assets/open-webui.png)

Explained on the site, with the security model: [A dashboard in Open WebUI](https://unytics.io/bi-components/examples/open-webui/).

| File | |
|---|---|
| `server.py` | The tool server (FastAPI). Two tools for the model, `bi_components_reference` and `show_dashboard`, described by its OpenAPI document; `POST /queries` for the dashboard on screen; the files of the library. |
| `dashboard.html` | The page Open WebUI shows for a dashboard that passed the validator. Written by the server, never by the model: it shows the HTML of the model in a sandboxed frame (`embedDashboard`) and sends its queries to the server. |
| `docker-compose.yml`, `Dockerfile` | Open WebUI 0.14.0 and the tool server. |
| `recorded_conversation.json`, `fake_model.py` | A recorded model, to try without one: an OpenAI-compatible endpoint that replays a conversation (a refused dashboard, then the corrected one). `DELAY=1.5` makes it wait before each answer, as a model would. |
| `test_open_webui.py` | The tool server without Open WebUI and without a model: the recorded tool calls, a refused dashboard, the queries and the rights. |
| `screenshot.mjs` | The screenshot above, taken with Playwright in Open WebUI. |
| `record_video.mjs` | The video of the site (`docs/assets/open-webui.mp4` and `.webm`, and its poster), recorded with Playwright in Open WebUI. |

## Run it

With Docker, from this folder:

```bash
docker compose up                       # Ollama on this machine, at http://localhost:11434
```

Then open <http://localhost:3000>, create the admin account, choose a model that calls tools (with Ollama: `qwen3`, `llama3.1`...), click `+` under the message box, turn on **BI Components** in the tools, and ask: "Show me revenue by country and by channel, with the trend by month."

Another endpoint, or no model at all:

```bash
OPENAI_API_BASE_URL=https://api.example.com/v1 OPENAI_API_KEY=... docker compose up
OPENAI_API_BASE_URL=http://recorded-model:8099/v1 docker compose --profile recorded up   # the recorded model
```

| Variable | |
|---|---|
| `PUBLIC_URL` | The address of the tool server for the browser of the user: `http://localhost:8765` by default. The page in the conversation loads the components and sends its queries there. Over HTTPS when Open WebUI is served over HTTPS. |
| `TOOL_KEY` | The key Open WebUI sends to the tool server (`dev-key` by default). Change it. |
| `SECRET` | Signs the tokens of the queries. Random at each start by default: dashboards shown before a restart stop answering. |
| `TOKEN_TTL` | How long a dashboard keeps answering, in seconds (8 hours). After that, its charts say so: ask again. |

Open WebUI keeps its settings in its volume: `TOOL_SERVER_CONNECTIONS` is read at the first start only. Later, change the connection in Admin Panel, Settings, External Tools, or start from nothing with `docker compose down -v`.

Without Docker:

```bash
pip install -r requirements.txt
uvicorn server:app --port 8765          # the tool server
pip install open-webui==0.14.0 && open-webui serve   # Open WebUI, on http://localhost:8080
```

Then, in Open WebUI: Admin Panel, Settings, External Tools, add a connection of type OpenAPI, URL `http://localhost:8765`, no key (or Bearer and your `TOOL_KEY`), and share it with the users who may use it.

## The video of the site

Recorded on 8 December 2026 without Docker: Open WebUI 0.14.0 installed with pip, the recorded model and the tool server, in Chromium (1280 × 800). Open WebUI without accounts (`WEBUI_AUTH=False`: one local user), so no personal data is on screen. From this folder:

```bash
DELAY=1.5 PORT=8099 python fake_model.py &                     # the recorded model, at the pace of a model
PUBLIC_URL=http://localhost:8765 TOOL_KEY=dev-key uvicorn server:app --port 8765 &
DATA_DIR=/tmp/owui WEBUI_AUTH=False ENABLE_FORWARD_USER_INFO_HEADERS=true OFFLINE_MODE=true ENABLE_OLLAMA_API=false \
  OPENAI_API_BASE_URL=http://localhost:8099/v1 OPENAI_API_KEY=none \
  TOOL_SERVER_CONNECTIONS='[{"type": "openapi", "url": "http://localhost:8765", "path": "openapi.json", "auth_type": "bearer", "key": "dev-key", "config": {"enable": true, "access_grants": [{"principal_type": "user", "principal_id": "*", "permission": "read"}]}, "info": {"id": "bi-components", "name": "BI Components"}}]' \
  open-webui serve --port 8080 &
OPEN_WEBUI=http://localhost:8080 node record_video.mjs out     # then the ffmpeg commands at the top of record_video.mjs
```

Start from an empty `DATA_DIR`: the first page of Open WebUI lists the recent chats.

## Test

From the root of the repository, after `npm ci && npm run build`:

```bash
pip install fastapi httpx duckdb ./python
python -m unittest docs/examples/open-webui/test_open_webui.py
```

## What was checked in Open WebUI

On 8 December 2026, with Open WebUI 0.14.0 (`pip install open-webui==0.14.0`), the recorded model and this server, in Chromium: the model read the reference; the first dashboard was refused and Open WebUI gave the problems to the model as the result of the tool; the corrected one was shown in the conversation; a click on France filtered the other charts (two more requests to `/queries`); Belgium never appeared. A dashboard with a script that posts `input:prompt` and `input:prompt:submit` to `parent`, `parent.parent` and `top` put nothing in the message box and asked for no confirmation. With a real model: not checked.
