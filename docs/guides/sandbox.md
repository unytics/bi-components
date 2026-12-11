---
budget: guide
---

# Sandbox

<span class="setup__tag setup__tag--accent">Setup 3 of 3</span>

A model or one of your users writes the dashboard. It runs in a sealed frame: it can only ask your page for data, and gets what its viewer may see.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/sandbox.svg"
</figure>

**Choose it when** you do not write the dashboards: generative BI, dashboards your users build. You write them all: a [static page](static-page.md) or [your backend](backend.md) is simpler.

--8<-- "docs/examples/_cards/playground.md"

## 1. Embed the dashboard

``` html
<div id="dashboard" style="height: 600px"></div>
<script type="module">
  import { embedDashboard } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

  embedDashboard(document.getElementById('dashboard'), {
    html: dashboardHtml,   // untrusted: it only ever lives in the frame
    resolveQuery: (query) => fetch('/api/query', { method: 'POST', body: JSON.stringify(query) }).then((r) => r.json()),
  });
</script>
```

`dashboardHtml` is made of the same tags as in the other setups, for instance what a model answered. `embedDashboard` writes it in an `<iframe sandbox="allow-scripts">`, with no network. Your page is the **Host**. Never insert that HTML in your own page. In Claude or ChatGPT, the client is the Host and you write no page: see [Claude and ChatGPT](claude-chatgpt.md).

## 2. Answer the queries

`resolveQuery` receives a description of a chart, never SQL. Return `{ rows, meta }`. Throw an `Error` to refuse: its message shows in the chart, and goes back to the model.

``` json
{ "mode": "semantic", "metrics": ["revenue"], "dimensions": ["country"], "filters": { "channel": "Web" } }
```

The Host has already checked the message: from its own frame, plain names and values, a bounded `limit`. Which names exist is for your server to say, as in [your backend](backend.md#2-answer-the-queries).

## 3. Apply the viewer's rights

A dashboard runs with the rights of who looks at it, not of who wrote it:

``` js
import { restrictFilters } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

resolveQuery: (query) => callYourEngine({
  ...query,
  filters: restrictFilters(query.filters, { country: user.countries }),   // a click on France stays France
}),
```

Then check again on your server: the Host runs in the viewer's browser.

## Who checks what

| Check | The Host, in the browser | Your server |
|---|---|---|
| The message comes from its own frame | yes | |
| Plain names and values, a bounded limit | yes | yes |
| The names exist | | yes |
| The viewer's rights | a first pass | always |

## Go further

| To | See |
|---|---|
| Let the model write SQL expressions or views | [Measures and SQL: in a sandbox](measures-and-sql.md#in-a-sandbox) |
| Theme and layout of the frame | [Customization](customization.md#in-a-sandboxed-frame) |
| Selection in the address, links, print, events | [`embedDashboard` options](../reference/embed-dashboard.md) |
| Answer in the browser with DuckDB-WASM or Cube | [Engines in the Host](../reference/embed-dashboard.md#engines-in-the-host) |
| Show many dashboards in one Host, as [Open Data Analytics](https://opendata.unytics.io) does | [One Host, many dashboards](../reference/embed-dashboard.md#engines-in-the-host) |
| Make a model write the dashboard | [Generative AI](generative-ai.md) |
| What the sandbox guarantees | [Security model](security.md) |
