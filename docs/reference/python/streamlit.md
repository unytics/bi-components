# Streamlit

`bi_components.streamlit`: a sandboxed dashboard, or the frozen visual of a conversation, in a Streamlit app. Guide: [In your app](../../guides/in-your-app.md). The other pages of the [Python library](index.md): its layers, its objects and the [rights](index.md#rights) every path takes.

## Streamlit in five lines { #streamlit }

``` python
# bi_components.streamlit
dashboard(html, *, engine=None, rights, resolve_query=None, height=600, theme=None, state=None,
          key=None, on_event=None)
```

``` bash
pip install "bi-components[streamlit]"
```

``` python
import duckdb
from bi_components import MeasuresEngine
from bi_components.streamlit import dashboard

engine = MeasuresEngine("measures.yaml", duckdb.connect("sales.duckdb"))
rights = {"country": ["France"]}                                   # who is looking
dashboard(html, engine=engine, rights=rights, height=600, key="sales")
```

`html` is a dashboard written by someone else: a user, a model. It runs in a sandboxed frame with no network, created by `embedDashboard`; all it can do is ask queries, which `engine` answers with `rights`. The JavaScript of the components is in the package and served by Streamlit: the browser downloads nothing from a CDN.

<div class="py-api" markdown>

| Argument | |
|---|---|
| `html` | The dashboard. A `<style>` block in it styles the frame. |
| `engine`, `rights` | The engine that answers, and the rights of the viewer, handed to it as they are (required with an engine; with the engines of the package, `rights=None` reads every row). The answers are kept per `engine.rights_key(rights)`, called first: an engine whose rights are not a dict defines it ([Rights](engines.md#rights)). |
| `resolve_query` | Advanced, instead of `engine`: your function, one query in, `{"columns": [...], "rows": [...], "meta": {...}}` out (`columns_for(spec)` writes the columns). It checks the query (`sanitize_spec`) and applies the rights itself (`restrict_filters`). |
| `height` | In pixels (600). |
| `theme` | `"light"` or `"dark"`. |
| `state` | What the dashboard starts with: `{"filters": {...}, "date_range": [start, end], "options": {...}, "variables": {...}}`. When you change one of them later, it is pushed to the running dashboard, without a reload, and its components ask again. |
| `key` | As for any Streamlit element. Give one when a page shows several dashboards. |
| `on_event` | A function called with each event: queries answered or refused, the first figure, runtime errors. No data rows. See [Observability](../evals.md#observability). |

</div>

!!! warning "Say what the answers depend on"
    Whatever changes the answers besides the query and `rights` (a widget of the page; who is looking, with `resolve_query`) goes in `state["variables"]`. The dashboard then asks again when it changes, and an answer computed before is never shown.

A switch inside the dashboard (`<option-filter option="with_tax" type="toggle">`) is an option of the page, not a part of a query. The query gets the options next to it, under `"options"`; `sanitize_spec` drops that key, so read it first, and check it as any input.

### The visuals of a conversation { #visual }

``` python
# bi_components.streamlit
visual(html, *, title=None, height=None, theme=None, key=None)
```

``` python
from bi_components.streamlit import visual

visual(shown_html, title="Revenue by country", key="answer-3")
```

In a conversation, a model reads figures with a tool (`query_data` of an [MCP server](../../guides/claude-chatgpt.md)) and draws them with another (`show_dashboard`), which returns HTML with the figures written in it (`table="q_..."` and their `data-bi-state` blocks). `visual` shows it in a sandboxed frame of its own, as Claude and the playground do: one frame per visual, its height that of its content, under a title, with the look of the playground (`conversation.css`, `layout.css` and Inter). The frame asks nothing: Python answers no query for it, and the script never reruns for it.

<div class="py-api" markdown>

| Argument | |
|---|---|
| `html` | What `show_dashboard` returned (`structuredContent.html`). |
| `title` | Shown above the frame. |
| `height` | In pixels; by default, the height of its content. |
| `theme`, `key` | As for `dashboard`. |

</div>

A live dashboard the model saved (`save_artifact`) is a `dashboard`. The [Streamlit example](https://github.com/unytics/bi-components/tree/main/docs/examples/streamlit) is a whole conversation, with the tools of the example server: see [A conversation](conversation.md#agent).

How it works: a Streamlit component has a single value, overwritten by each call, so queries cannot be sent one by one. The component gathers them during a fixed 10 ms window and sends every query still waiting as one value. Python answers those it has not answered yet, and one rerun delivers them. Nothing is lost when Streamlit abandons a run to start a newer one.

When to use Streamlit alone, and when with BI Components: [Compare: Streamlit](../../compare/bi-tools.md#streamlit){ #streamlit-alone-or-with-bi-components .moved }.
