---
budget: guide
---

# Add your own components

A company adds its own tags next to those of the library: a gauge, a map, a table in its house style. Each is one object given to [`BIComponents.define`](../reference/define.md). It shares the filters and the period of the page, the validator checks it, the reference a model reads lists it, and the outputs send it. Neither the library nor the Python package is rebuilt.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/own-components.svg"
</figure>

**Choose it when** no tag of the library draws what you need, for every dashboard of your company. A chart for one page only: [Custom charts and scripts](custom-charts.md). A component a model writes inside one dashboard: [In the dashboard itself](../reference/define.md#in-the-dashboard-itself).

--8<-- "docs/examples/_cards/custom-components.md"

## Part 1: your first component

### A chart of ECharts

``` js title="acme-components.mjs"
export default ({ define }) => {
  define({
    tag: 'acme-gauge',                                  // 1. its name, with a prefix of your own
    type: 'echarts',                                    // 2. render returns an ECharts option
    summary: 'A measure against its maximum, as a gauge.',   // 3. what a model reads
    attributes: {                                       // 4. what an author writes on the tag
      measure: { required: true },
      max: { type: 'integer', default: 100, description: 'The end of the gauge.' },
    },
    render: ({ value, attrs }) => ({                    // 5. the answer in, the option out
      series: [{ type: 'gauge', max: attrs.max, data: [{ value }] }],
    }),
  });
};
```

A dashboard then writes `<acme-gauge measure="revenue" max="100000"></acme-gauge>`. Read it line by line:

1. `tag`: the name of the element. Start it with a prefix of your own (`acme-`): the first words of the tags of the library are kept for the library.
2. `type`: `echarts` when it is a chart ECharts draws (a gauge, a sankey, a radar, a map of your GeoJSON), `element` when it is HTML.
3. `summary`: one sentence. A model reads it to choose the tag, and the reference lists it.
4. `attributes`: `measure` is a name of the library, so it comes with its type, its description and the mistakes the validator catches (`metric="..."`); `required: true` makes it required. `max` is yours: it says its type and what it is. The library adds what every component takes: `title`, `where`, `table`, `format`, `height`...
5. `render(data, ctx)`: the library asks the query of the attributes, then gives `data`, the answer read: `value` is the measure of the first row, `attrs.max` the attribute as a number (`100` when not written). It returns the option.

What you did not write, the library does for every `echarts`: the query, the states (loading, empty, error), the theme, resizing, the downloads, printing, the text for screen readers, the image in an email and the table in Slack.

### HTML of your own

``` js title="acme-components.mjs (in the same function)"
define({
  tag: 'acme-bars', type: 'element',                    // render returns HTML
  summary: 'A measure by a dimension, as bars in HTML. A click on a bar filters the page.',
  attributes: { measure: { required: true }, by: { required: true } },
  css: '.row { display: grid; grid-template-columns: 8rem 1fr 5rem; gap: .5rem; } .bar { background: var(--bic-primary); }',
  render: ({ rows, measure, by }, { format, escape }) => {
    const max = Math.max(...rows.map((row) => row[measure]));
    return rows.map((row) => `
      <div class="row" data-value="${escape(JSON.stringify(row[by]))}">
        <span>${escape(row[by])}</span>
        <span class="bar" style="width: ${(100 * row[measure] / max).toFixed(1)}%"></span>
        <span>${escape(format(row[measure]))}</span>
      </div>`).join('');
  },
});
```

`rows` are the rows of the answer, by the names of their columns: `measure` and `by` hold those names (`revenue`, `country`). `ctx.format` writes a value in the format of the measure, `ctx.escape` makes a text safe in HTML. `data-value` on a row is enough for a click to filter the page on that value, as a click on a bar of `<bar-chart>` does.

An `element` of one measure and no `by` is a key figure: `data` also has `text` (the value formatted), `title`, `comparison` (with `compare="previous"`) and `trend` (with `sparkline`). Everything `data` and `ctx` hold, `query`, `check`, `outputs`, `update` for a library such as Leaflet: [the reference](../reference/define.md#go-further).

### Try it

``` html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.31.1/dist/bi-components.js" defer></script>
<script type="module">
  import defineAcme from './acme-components.mjs';
  (window.BIComponentsReady ||= []).push(defineAcme);
</script>
<acme-gauge measure="revenue" max="100000"></acme-gauge>
<acme-bars measure="revenue" by="country"></acme-bars>
```

A function pushed to `window.BIComponentsReady` runs once the library is there (at once if it already is): the module can load before or after it. A definition written wrong is refused with a message that says what to write.

## Part 2: distribute it in the company

The same file serves every dashboard, the validator and the outputs: its default export takes `{ define }`, so it runs in the page, in a bundle and in Node.

### Without a bundle

Every page loads the library as it is, then your file, as in [Try it](#try-it). Host the file next to your dashboards (`/js/acme-components.mjs`), or publish it as a package of your company.

A sandboxed frame of [`embedDashboard`](../reference/embed-dashboard.md) loads classic scripts only: put the two lines of the module script in `acme-frame.js`, build it with `npx esbuild acme-frame.js --bundle --format=iife --outfile=acme-frame.min.js`, and give it in `resources`.

### With a bundle

One script holds the core of the library, the components of the library you choose and yours: a page loads it in place of `bi-components.js`, and a component left out is never downloaded.

``` js title="entry.js"
import { define } from 'bi-components/core';
import 'bi-components/tags/score-card';
import 'bi-components/tags/bar-chart';
import defineAcme from './acme-components.mjs';

defineAcme({ define });
```

`npm install bi-components`, `npm install --save-dev esbuild acorn`, then `npx bi-components bundle entry.js -o public/bi/bi-components-acme.js` writes the bundle, the files it loads and its manifest, `bi-components-acme.manifest.json`. A Host gives `embedDashboard` its address (`components`) and its manifest (`bundle`). A tag of the library left out is an error, `not-in-bundle`, that names the import to add. See [A bundle of your own](../reference/bundle.md).

### Tell the tools

| Tool | Gets your components from |
|---|---|
| Validator, reference, render on the command line | `npx bi-components validate page.html --components acme-components.mjs` (`reference`, `render` the same); with a bundle, `--bundle` its manifest too |
| Render in Python (`Artifact.render`, `plan`) | `components=["acme-components.mjs"]`: the renderer of the wheel (`bic-render`) loads it, with no Node |
| Validator and reference in Python (`Artifact.validate`, `engine.reference`, `create_mcp_server`) | `components="acme-components.json"`, written by `npx bi-components manifest --components acme-components.mjs > acme-components.json`, or the manifest of the bundle |
| Chat kit, MCP App, Claude artifacts | `create_chat_app(..., bundle=...)`, `create_mcp_server(..., bundle_url=..., components=...)`: see [In a conversation](../reference/bundle.md#in-a-conversation) |
| The Host and the conversation loop | `bundle` of `embedDashboard` and `createConversation`: the manifest of the bundle, or that JSON |

The JSON is data: write it again whenever a definition changes, as the bundle. The images of the outputs need the module: a manifest alone draws your components as tables, and `render` refuses an image it cannot draw.

## Go further

| To | See |
|---|---|
| Both types, `data` and `ctx`, `check`, `outputs` | [Components of your own](../reference/define.md) |
| The entry, the files and the manifest of a bundle | [A bundle of your own](../reference/bundle.md) |
| Six components: a gauge, maps, a beeswarm, bars against targets | [Components of your own · 1 · A](../examples/code/custom-components.md) |
| A bundle of three components of the library and one of your own | [A bundle of your own · 1 · A](../examples/code/custom-bundle.md) |
| A component a model defines in a dashboard | [In the dashboard itself](../reference/define.md#in-the-dashboard-itself) |
| Every option of the commands | [Command line](../reference/cli.md) |
