# BI Components in a Streamlit app

A conversation in the way of the playground and of Claude, and a live dashboard among native Streamlit widgets. A select box chooses the viewer, whose rights apply to every figure; a toggle switches the theme of the dashboards.

**Live:** <https://unytics.io/bi-components/examples/streamlit/>

From the root of the repository:

```bash
npm ci && npm run build
```

```bash
pip install -r docs/examples/streamlit/requirements.txt
```

```bash
cd docs/examples/streamlit && streamlit run app.py
```

Started from its folder, Streamlit reads `.streamlit/config.toml`: the colours of the playground for the native widgets. `streamlit run docs/examples/streamlit/app.py` from the root works too, with the default theme.

Or its image, as online (`Dockerfile`, deployed by `.github/workflows/deploy-streamlit-and-cube.yml`): `docker build -f docs/examples/streamlit/Dockerfile -t bi-components-streamlit .` then `docker run --rm -p 8080:8080 -e BASE_URL_PATH= bi-components-streamlit`.

## The conversation: the tools of an MCP server

The first tab, "Ask a question", is the playground in Streamlit. The model calls the tools of the MCP server of the [example server](../server) (`tools.py`), through the loop of the playground (`agent.py`), both imported, never copied:

- `bi_components_reference`: the tags, the measures of `measures.yaml`, the rules;
- `query_data`: the figures, read with the rights of the viewer chosen above. A name it does not know is refused, and the model corrects itself;
- `show_dashboard`: the figures drawn, frozen. Each visual is a `visual` of the package: a sandboxed frame of its own, its figures written in it, which asks nothing;
- `save_artifact`: a live dashboard, when the person asks for one. It is a card in the conversation, which opens it in a panel beside it: a `dashboard`, whose queries Python answers, with the rights of whoever looks at it, and whose filters work.

```python
from agent import Agent                          # docs/examples/server/agent.py
from bi_components.streamlit import dashboard, visual

answer = agent.ask(question, history, profile=profile)
for part in answer["parts"]:
    if part["type"] == "visual":
        visual(part["html"], title=part["title"], key=...)                # frozen
    elif part["type"] == "artifact":
        dashboard(part["html"], resolve_query=resolve_query, key=...)     # live
```

The calls of the model are folded under each answer, as in Claude: what it asked, what the tool answered or refused. The conversation is kept in the session, one per viewer.

The model is `toy_model.py`: no key, no network. It calls the tools as a real model does: the reference once, `query_data` with the words of the question, where, as a real model, it writes "turnover" or "aov" for a measure: it reads the refusal and asks again with the right name. Then `show_dashboard`, citing its result, and a text with the figures. Ask "Make it a dashboard I can explore" for a live dashboard. To use your own model, write a function with the signature of the playground's, and name it in `BIC_MODEL`:

```python
# my_models.py, on PYTHONPATH
def ask(*, system, messages, tools):
    # messages: {"role": "user", "content": text}
    #           {"role": "assistant", "content": text, "tool_calls": [{"id", "name", "arguments": {...}}]}
    #           {"role": "tool", "tool_call_id": id, "name": name, "content": text, "is_error": bool}
    # tools:    [{"name", "description", "input_schema"}], as tools/list of the MCP server gives them
    reply = my_client.complete(system=system, messages=..., tools=...)   # your provider, your SDK
    return {"text": reply.text, "tool_calls": [{"id": ..., "name": ..., "arguments": {...}}]}
```

```bash
BIC_MODEL=my_models:ask streamlit run app.py
```

The same function runs the [playground](https://unytics.io/bi-components/examples/playground/) (`BIC_MODEL` of the example server).

## The dashboard: one call

The second tab is a fixed dashboard among native widgets: one call.

```python
from bi_components.streamlit import dashboard

dashboard(html, resolve_query=resolve_query, height=720, theme="light", state={"variables": {"profile": profile}}, key="sales")
```

`dashboard` and `visual` come from the Python package of BI Components. In an application of your own: `pip install "bi-components[streamlit]"`. Here the requirements install it from this repository (`./python`), which is why `npm run build` comes first: the package carries the built `bi-components.js`, `bi-components-host.js`, `layout.css`, Inter and `conversation.css`, and Streamlit serves them. The browser of the visitor downloads nothing from a CDN.

`resolve_query` gets each query of a live dashboard and returns its rows. The engine it calls, and the data (the sample orders, whose dates end yesterday), are those of the example server (`engines/duckdb.py`, `demo_data.py`), whose README explains what is checked on the server.

What the answers depend on besides the queries (the viewer) is given in `state["variables"]`: when one changes, the dashboard asks again. See the [Python guide](https://unytics.io/bi-components/guides/python/).

## Events and evaluation cases

Every event is one line of JSON on the console, and in a file when `BIC_EVENTS_FILE` is set: each question and its answer (`answer`, with the dictionary), each call of `query_data` of the turn (`query`, or `tool_refused`: the names asked, never a row), and from the dashboards, the dashboard loaded, each query answered or refused, the first figure, runtime errors (`dashboard(..., on_event=log_event)`). The fixed dashboard is logged with the question it answers.

```bash
BIC_EVENTS_FILE=events.jsonl streamlit run app.py
```

`events_to_cases.py` turns that file into evaluation cases, one JSON file per question, with the question anonymised (names listed in `--names`, codes, amounts, dates, e-mail addresses):

```bash
python docs/examples/streamlit/events_to_cases.py events.jsonl cases/ --names names.txt
```

The cases are in the format of `npx bi-components eval`: put them in the `cases/` folder of a set, next to its `suite.json`. See the guide [Evaluations and observability](https://unytics.io/bi-components/guides/evals/).

## Tests

```bash
python -m pytest docs/examples/streamlit
```

`test_app.py` runs the app with the testing API of Streamlit (AppTest): the toy model, the visuals, the panel, the rights of each viewer, `BIC_MODEL`, the events and the cases they make.
