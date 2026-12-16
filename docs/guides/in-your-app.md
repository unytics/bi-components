---
budget: guide
---

# In your app

The tags are standard custom elements: a framework renders `<bar-chart>` as it renders a `<div>`. React and Vue have thin components of their own, with typed props; Svelte and Markdown sites take the tags as they are; Python answers the queries and shows dashboards in Streamlit.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/app.svg"
</figure>

**Choose it when** the dashboard lives inside a product you already build. Every setup works the same way in a framework: `<source-table>` for a [file](on-a-file.md), `<source-api>` for [your server](your-server.md), `embedDashboard` from a component for [a model in your app](model-in-your-app.md).

--8<-- "docs/examples/_cards/react.md"

## 1. React, Vue: the components

``` jsx
import { Dashboard, SourceApi, ScoreCard, BarChart } from 'bi-components/react';

<Dashboard onChange={(state) => setFilters(state.filters)}>
  <SourceApi url="/api/queries" />
  <ScoreCard measure="revenue" compare="year" />
  <BarChart measure={measure} by="country" />
</Dashboard>
```

Each component writes its tag; a prop from the state of your app changes a figure, and the dashboard's selection comes back in `onChange`. In Vue, `bi-components/vue`, with `:measure` and `@change`. Svelte needs no wrapper: import the library in the browser (`onMount`), then write the tags. Every prop and event: [React, Vue, Svelte](../reference/frameworks.md).

## 2. A dashboard someone else wrote

`SandboxedDashboard` (React, Vue) creates the sandboxed frame when it is mounted and removes it when it leaves; in Svelte, an attachment calls `embedDashboard`. Give it the HTML and your `resolveQuery`; change the viewer with `setState`, never by creating the frame again: [A sandboxed dashboard in a component](../reference/frameworks.md#a-sandboxed-dashboard-in-a-component).

## 3. Python: answer, and show in Streamlit

`pip install bi-components` checks each query, applies the rights and answers a batch: one FastAPI endpoint is [your server](your-server.md). In Streamlit, one call shows a sandboxed dashboard whose queries Python answers:

``` python
from bi_components import MeasuresEngine
from bi_components.streamlit import dashboard

engine = MeasuresEngine("measures.yaml", connection)
dashboard(html, engine=engine, rights={"country": ["France"]}, state={"variables": {"profile": profile}}, key="sales")
```

`rights` are those of who is looking (`rights=None`: every row). Whatever else changes the answers, a widget, goes in `state["variables"]`: the dashboard asks again when it changes. Every argument: [Python, FastAPI, Streamlit](../reference/python/index.md).

## Where it runs

| Your app | See |
|---|---|
| React, Vue, SvelteKit, with Vite | [React · 1 · A](../examples/code/react-static.md), [Vue · 1 · A](../examples/code/vue-static.md), [Svelte · 1 · A](../examples/code/svelte-static.md) |
| A single-page application | [In a single-page application](../reference/frameworks.md#in-a-single-page-application) |
| Docusaurus, MkDocs, Markdoc | [Charts in your docs](../reference/frameworks.md#charts-in-your-docs), [Docusaurus · 1 · A](../examples/code/docusaurus.md) |
| Streamlit | [Streamlit · 2 · B](../examples/code/streamlit.md) |
| Several apps on one engine | [Many apps, one engine](platform.md) |
