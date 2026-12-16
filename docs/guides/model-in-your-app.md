---
budget: guide
---

# A model in your app

<span class="setup__tag setup__tag--accent">Who writes the tags? 2 · A model or your users</span>

A model or one of your users writes the dashboard, so its code may be hostile. It runs in a sealed frame of your page: no network, no access to your page, its cookies or its data. All it can do is ask your page for figures, and it gets what its viewer may see.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/sandbox.svg"
</figure>

**Choose it when** you do not write the dashboards: generative BI, your own chat, dashboards your users build. You write them all: [Your page or app](page-or-app.md) is simpler. In Claude or ChatGPT, the client's sandbox does this for you: [Claude and ChatGPT](claude-chatgpt.md).

--8<-- "docs/examples/_cards/playground.md"

## 1. Embed the dashboard

``` html
<div id="dashboard" style="height: 600px"></div>
<script type="module">
  import { embedDashboard, httpResolver } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

  embedDashboard(document.getElementById('dashboard'), {
    html: dashboardHtml,   // untrusted: it only ever lives in the frame
    resolveQuery: httpResolver('/api/queries'),   // one POST per query
  });
</script>
```

`dashboardHtml` is made of the same tags as your own pages. `embedDashboard` writes it in an `<iframe sandbox="allow-scripts">` with a strict policy: whatever its scripts try, they cannot call a server, read your page or navigate away. Your page is the **Host**. Never insert that HTML in your own page.

## 2. Answer the queries

`resolveQuery` receives a description of a chart, never SQL. Return `{ contract, columns, rows, meta }`, most often from [your server](your-server.md#2-answer-the-queries), which says which names exist, or from a [file](on-a-file.md#3-in-a-sealed-frame). Throw an `Error` to refuse: its message shows in the chart, and goes back to the model. With a server like FastAPI, [`httpResolver`](../reference/embed-dashboard.md#httpresolver) sends one request per query, not a batch: each chart draws as soon as its own answer arrives, and a fast score card never waits for a slow table.

``` json
{ "contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "filters": { "channel": "Web" } }
```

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

The frame stops hostile code. The checks come on top: they bound what a query may get.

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
| Cube from the Host, many dashboards in one Host | [Engines in the Host](../reference/embed-dashboard.md#engines-in-the-host) |
| Make a model write the dashboard | [Generative AI](generative-ai.md) |
| What the frame guarantees | [Security model](security.md) |
