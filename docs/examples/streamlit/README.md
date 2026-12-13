# Streamlit · 2 · B

A conversation in the way of the playground and of Claude, and a live dashboard among native Streamlit widgets. A select box chooses the viewer, whose rights apply to every figure; a toggle switches the theme of the dashboards.

[Open live](https://unytics.io/bi-components/examples/streamlit/). [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

Dashboards in a Python app, with Python answering every query: `dashboard` and `visual` of the Python package (`pip install "bi-components[streamlit]"`). The guide: [In your app](https://unytics.io/bi-components/guides/in-your-app/).

## How it works

![The sandbox setup: the dashboard runs in a frame without network, the Host checks each query and your server answers](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

1. **Ask a question**: the model calls the tools of the MCP server of the example server (`tools.py`) through the loop of the playground (`agent.py`), both imported, never copied. A `visual` is a frozen figure in a sandboxed frame; a saved dashboard opens beside the conversation, live.
2. **Dashboard**: one call, `dashboard(html, resolve_query=resolve_query, state={"variables": {"profile": profile}}, key="sales")`. Each query of the frame reaches `resolve_query` in Python, which asks the engine of the example server with the rights of the viewer.
3. When a variable changes (the viewer), the dashboard asks again. The frames load the library from its address: in an app of your own, jsDelivr at the version of the package; here, the build of the main branch published with the documentation (`LIBRARY_URL`, set from `BI_COMPONENTS_URL` as in the playground).

```python
answer = agent.ask(question, history, profile=profile)
for part in answer["parts"]:
    if part["type"] == "visual":
        visual(part["html"], title=part["title"], key=...)                # frozen
    elif part["type"] == "artifact":
        dashboard(part["html"], resolve_query=resolve_query, key=...)     # live
```

## Run it locally

From the root of the repository (`npm run build` first: the package carries the manifest of the components):

```bash
npm ci && npm run build
pip install -r docs/examples/streamlit/requirements.txt
cd docs/examples/streamlit && streamlit run app.py
```

From its folder, Streamlit reads `.streamlit/config.toml`: the colours of the playground. To try a change made to `src/`, serve the repository (`python3 -m http.server 8000`) and start the app with `BI_COMPONENTS_URL=http://localhost:8000/dist/bi-components.js`. Or the image, as online: `docker build -f docs/examples/streamlit/Dockerfile -t bi-components-streamlit .`.

## Key files

| File | Role |
|---|---|
| `app.py` | The two tabs, the viewer, the theme, `resolve_query` |
| `toy_model.py` | The model: no key, no network. It writes "turnover" for a measure, reads the refusal, and asks again |
| `events_to_cases.py` | Turns the events into evaluation cases for `npx bi-components eval`, anonymised |
| `test_app.py` | The app under Streamlit's AppTest: `python -m pytest docs/examples/streamlit` |
| `Dockerfile` | The live app, deployed by `deploy-streamlit-and-cube.yml` |

## Swap a piece

- **Your model**: write `ask(*, system, messages, tools)` returning `{"text", "tool_calls"}`, and name it: `BIC_MODEL=my_models:ask streamlit run app.py`. The same function runs the [playground](https://unytics.io/bi-components/examples/playground/).
- **Events**: `BIC_EVENTS_FILE=events.jsonl` writes each question, each call of `query_data` (the names, never a row) and the events of the dashboards. See [Evaluations](https://unytics.io/bi-components/guides/evals/).
- **Your engine**: change what `resolve_query` calls.
