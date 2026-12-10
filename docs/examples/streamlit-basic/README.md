# BI Components in a Streamlit app: the basic example

A sandboxed dashboard among native Streamlit widgets: a select box chooses the viewer, a toggle switches the theme, tabs show the dashboard, its HTML, and a conversation where each answer is a dashboard. Every query of the dashboard is answered by a DuckDB engine in the Streamlit server, with the rights of the viewer.

**Live:** <https://unytics.io/bi-components/examples/streamlit-basic/>

From the root of the repository:

```bash
npm ci && npm run build
```

```bash
pip install -r docs/examples/streamlit-basic/requirements.txt
```

```bash
streamlit run docs/examples/streamlit-basic/app.py
```

Or its image, as online (`Dockerfile`, deployed by `.github/workflows/deploy-streamlit-and-cube.yml`): `docker build -f docs/examples/streamlit-basic/Dockerfile -t bi-components-streamlit-basic .` then `docker run --rm -p 8080:8080 -e BASE_URL_PATH= bi-components-streamlit-basic`.

`app.py` is the whole example: native widgets, then one call.

```python
from bi_components.streamlit import dashboard

dashboard(html, resolve_query=resolve_query, height=720, theme="light", state={"variables": {"profile": profile}}, key="sales")
```

`dashboard` comes from the Python package of BI Components. In an application of your own: `pip install "bi-components[streamlit]"`. Here the requirements install it from this repository (`./python`), which is why `npm run build` comes first: the package carries the built `bi-components.js` and `bi-components-host.js`, and Streamlit serves them. The browser of the visitor downloads nothing from a CDN.

`resolve_query` gets each query of the dashboard and returns its rows. The engine it calls, and the data, come from the [example server](../server) (`engines/duckdb.py`, `demo_data.py`), whose README explains what is checked on the server. That server, which runs the [playground](https://unytics.io/bi-components/examples/playground/), is a different kind of application: a chat product on FastAPI.

What the answers depend on besides the queries (the viewer) is given in `state["variables"]`: when one changes, the dashboard asks again. See the [Python guide](https://unytics.io/bi-components/guides/python/).

## A conversation

The third tab, "Ask a question", is the conversation loop of the package in a few lines:

```python
from bi_components import Conversation
from bi_components.streamlit import conversation

conversation(Conversation(model, measures=MODEL), resolve_query=resolve_query, key="chat")
```

`Conversation` sends the question to `model` with a system prompt (the tags and the names of `measures.yaml`), checks the dashboard it writes, and sends the problems back, at most twice. `conversation` draws the questions, the replies and a `dashboard` for each answer that passed, and a box for the next question. When a dashboard shows an error (a query the engine refused), a button sends it back to the model.

The model is `toy_model.py`: no key, no network. It writes a dashboard from the words of the question, and, as a real model does, writes "turnover" where the dictionary says "revenue": the validator catches it and the second answer is right. Try "Turnover by country compared with last year". To use your own model, write a function and name it in `BIC_MODEL`:

```python
# my_models.py
def ask(*, system, messages):          # messages: [{"role": "user" | "assistant", "content": text}]
    return my_client.complete(system=system, messages=messages)   # your provider, your SDK: returns the text
```

```bash
BIC_MODEL=my_models:ask streamlit run docs/examples/streamlit-basic/app.py
```

The validator is in the Python package (`validate_dashboard`): nothing else to install. It also checks each query of the dashboard as the engine of the file of measures would.

## Events and evaluation cases

`dashboard(..., on_event=log_event)` gives every event to `log_event`: the dashboard loaded, each query answered or refused (names and counts, never rows), the first figure, runtime errors. The app also logs the question the dashboard answers, with the dictionary, and the conversation logs each question, validation, correction and answer. Each event is one line of JSON on the console, and in a file when `BIC_EVENTS_FILE` is set:

```bash
BIC_EVENTS_FILE=events.jsonl streamlit run docs/examples/streamlit-basic/app.py
```

`events_to_cases.py` turns that file into evaluation cases, one JSON file per question, with the question anonymised (names listed in `--names`, codes, amounts, dates, e-mail addresses):

```bash
python docs/examples/streamlit-basic/events_to_cases.py events.jsonl cases/ --names names.txt
```

The cases are in the format of `npx bi-components eval`: put them in the `cases/` folder of a set, next to its `suite.json`. See the guide [Evaluations and observability](https://unytics.io/bi-components/guides/evals/).
