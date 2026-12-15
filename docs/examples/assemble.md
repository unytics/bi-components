# Assemble yours

Every example shows the same dashboard: the same sample orders, the same measures (`revenue`, `orders`, `avg_order_value`). The examples differ on three questions, and each answer changes one piece only:

| Question | Answers | The piece that changes |
|---|---|---|
| [Where does it render?](#1-where-does-it-render) | An HTML page, React, Vue, Svelte, Docusaurus, Streamlit, a chat | The wrapper around the tags |
| [Who writes it?](#2-who-writes-it) | You: **static**. A model: **sandbox** | Tags in the page, or HTML given to `embedDashboard` |
| [Who answers?](#3-who-answers) | DuckDB-WASM in the browser, your backend, Cube, Supabase | A source tag, or the `resolveQuery` of the page around the frame |

The three are independent: choose one answer to each, then start from the closest example. The pieces below are included from the examples themselves, which the tests run; a test also checks that the static and the sandbox source of an example show the same `dashboard.html`.

## 1. Where does it render?

**An HTML page.** The tags as they are, and one script. Closest example: the [sales dashboard](https://unytics.io/bi-components/examples/sales-dashboard/).

``` html title="sales-dashboard/index.html"
--8<-- "docs/examples/sales-dashboard/index.html:library"
```

**Svelte.** The same tags in the template, no wrapper. The library is loaded once the page is in the browser, since SvelteKit first renders it on the server. Closest example: [a Svelte app](code/svelte-static.md).

``` svelte title="svelte-static/src/routes/+page.svelte"
--8<-- "docs/examples/svelte-static/src/routes/+page.svelte:load"
```

**React or Vue.** One component per tag, with the same attributes. Closest examples: [a React app](code/react-static.md), [a Vue app](code/vue-static.md).

=== "React"

    ``` jsx title="react-static/src/App.jsx"
    --8<-- "docs/examples/react-static/src/App.jsx:import"

    --8<-- "docs/examples/react-static/src/App.jsx:cards"
    ```

=== "Vue"

    ``` vue title="vue-static/src/App.vue"
    --8<-- "docs/examples/vue-static/src/App.vue:import"

    --8<-- "docs/examples/vue-static/src/App.vue:cards"
    ```

**Docusaurus.** The React components, written in the MDX pages. Closest example: [measures documentation in Docusaurus](code/docusaurus.md).

``` jsx title="docusaurus/docs/revenue.mdx"
--8<-- "docs/examples/docusaurus/docs/revenue.mdx:cards"
```

**Streamlit.** One element of the page, in Python; the queries are answered in Python too. Closest example: [in a Streamlit app](https://unytics.io/bi-components/examples/streamlit/).

``` python title="streamlit/app.py"
--8<-- "docs/examples/streamlit/app.py:dashboard"
```

This is the part of the app that shows the dashboard, taken from [`app.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/streamlit/app.py) as it is (its tests run it): `engine`, `rights`, `profile`, `theme` and `date_range` are set above it in the file.

**A chat.** A tool of the model returns the dashboard, and the chat draws it in a sandboxed frame. Closest examples: [a chat on the Vercel AI SDK](code/ai-sdk.md) (below), [a dashboard in Open WebUI](code/open-webui.md), [an MCP App](../reference/mcp-server.md#run-the-example) for Claude or ChatGPT. To place components among the other components of an agent's interface, or in its text: [the conversations in A2UI, json-render and Markdoc](generative-ui/README.md).

``` tsx title="ai-sdk/components/Dashboard.tsx"
--8<-- "docs/examples/ai-sdk/components/Dashboard.tsx:embed"
```

## 2. Who writes it?

**You: static.** The tags are in the page, as in every piece above. The components query the engine themselves. [Guide](../guides/page-or-app.md)

**A model, or another user: sandbox.** The same HTML, given as text to `embedDashboard`. It runs in a frame with no network, and the page around it, the Host, answers each of its queries. The sandbox source of the sales dashboard shows the very `dashboard.html` of the static page this way. Closest examples: [a model-written dashboard, on named measures](https://unytics.io/bi-components/examples/sandbox-semantic-layer/), [with direct SQL](https://unytics.io/bi-components/examples/sandbox-direct-queries/), and the [playground](https://unytics.io/bi-components/examples/playground/). [Guide](../guides/model-in-your-app.md)

=== "HTML"

    ``` js title="sales-dashboard-sandbox/index.html"
    --8<-- "docs/examples/sales-dashboard-sandbox/index.html:embed"
    ```

=== "React"

    ``` jsx title="react-sandbox/src/App.jsx"
    --8<-- "docs/examples/react-sandbox/src/App.jsx:embed"
    ```

In a chat, Streamlit or an MCP App, the dashboard is always in a sandbox.

## 3. Who answers?

In a static page, a source tag tells the components where to send their queries. In a sandbox, the `resolveQuery` of the Host does. The rest of the page does not change. The four engines side by side, in one table, with the contract they answer: [Engines and modes](../reference/query-contract.md#engines-and-modes).

### DuckDB-WASM, in the browser

A CSV, Parquet or JSON file loaded into DuckDB in the page. No server: SQL expressions on the columns of the file, or the named measures of a [file of measures](../guides/measures-and-sql.md#a-file-of-measures). Closest examples: the [sales dashboard](https://unytics.io/bi-components/examples/sales-dashboard/), [data from any API](conference-proposals.md), [a model-written dashboard, with direct SQL](https://unytics.io/bi-components/examples/sandbox-direct-queries/), and the Vue and Svelte apps.

=== "Static"

    ``` html title="sales-dashboard/index.html"
    --8<-- "docs/examples/sales-dashboard/index.html:source"
    ```

=== "Sandbox"

    ``` js title="sales-dashboard-sandbox/index.html"
    --8<-- "docs/examples/sales-dashboard-sandbox/index.html:resolve"
    ```

### Your backend

One endpoint of yours, one `POST` per render. Behind it, any engine: a file of measures, [MetricFlow, the dbt Semantic Layer](../guides/semantic-layers.md), or views written by the model, as in the playground. The server knows the viewer and applies their rights. Closest examples: [FastAPI, your backend](fastapi-direct.md), the React app in its sandbox, the chats. [Guide](../guides/your-server.md)

=== "Static"

    ``` html title="fastapi-direct.md"
    --8<-- "docs/examples/fastapi-direct.md:source"
    ```

=== "Sandbox"

    One `POST` per query (`httpResolver`): each component draws as soon as its own answer arrives.

    ``` js title="fastapi-sandbox/index.html"
    --8<-- "docs/examples/fastapi-sandbox/index.html:resolve"
    ```

### Cube

Named measures answered by [Cube](https://cube.dev), with a token per viewer: Cube applies their rights. Closest example: [Cube](cube.md). [Guide](../reference/semantic-layers.md#cube)

=== "Static"

    ``` html title="cube.md"
    --8<-- "docs/examples/cube.md:source"
    ```

=== "Sandbox"

    ``` js title="cube-sandbox/index.html"
    --8<-- "docs/examples/cube-sandbox/index.html:engine"

    --8<-- "docs/examples/cube-sandbox/index.html:resolve"
    ```

### Supabase

Named measures answered by Postgres, from the browser, with the token of the signed-in user: row-level security reads it. Closest example: [Supabase from the browser](https://unytics.io/bi-components/examples/supabase/). [Guide](../guides/semantic-layers.md)

=== "Static"

    ``` js title="supabase/index.html"
    --8<-- "docs/examples/supabase/index.html:source"
    ```

=== "Sandbox"

    ``` js title="supabase-sandbox/index.html"
    --8<-- "docs/examples/supabase-sandbox/index.html:engine"

    --8<-- "docs/examples/supabase-sandbox/index.html:resolve"
    ```

The chats run on the FastAPI server. To put one on another engine, change its `resolveQuery` to one of the sandbox pieces above. Your own engine: [write a connector](../reference/write-a-connector.md).
