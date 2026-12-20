---
budget: guide
---

# Add your own components

A company adds its own tags next to those of the library: a gauge, a map, a table in its house style. Each is a definition of [`BIComponents.define`](../reference/define.md), written once in one module. It shares the filters and the period of the page, the validator checks it, the reference a model reads lists it, and the outputs send it. Neither the library nor the Python package is rebuilt.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/own-components.svg"
</figure>

**Choose it when** no tag of the library draws what you need, for every dashboard of your company. A chart for one page only: [Custom charts and scripts](custom-charts.md). A component a model writes inside one dashboard: [In the dashboard itself](../reference/define.md#in-the-dashboard-itself).

--8<-- "docs/examples/_cards/custom-components.md"

## 1. Write the module

``` js title="acme-components.mjs"
export default ({ define }) => {
  define({
    tag: 'acme-gauge',
    type: 'echarts',
    summary: 'A measure against its maximum, as a gauge.',
    attributes: {
      measure: { required: true },
      max: { type: 'integer', default: 100, description: 'The end of the gauge.' },
    },
    render: ({ value, attrs }) => ({ series: [{ type: 'gauge', max: attrs.max, data: [{ value }] }] }),
  });
};
```

- `type`: `echarts` when `render` returns an ECharts option (the library draws it, in the page and in the images of
  the outputs), `element` when it returns HTML, or when a library builds its own DOM (`mount`, `update`).
- `attributes`: `measure` is the attribute of the library, its meaning, its checks and its role in the query;
  `required: true` makes it required. `max` is your own: a type, a default, a description for the model.
- `render` gets the values ready: `value` (the value of the measure), `rows`, `attrs` (typed, with their defaults).

The tag starts with a prefix of your own. The default export takes what the library gives, so the same file runs in
the page, in a bundle and in Node. The two types, what `render` gets, `mount` and `update`:
[Components of your own](../reference/define.md#the-short-shape-prototype).

## 2. Load it, with or without a bundle

**Without a bundle**, the page loads the library as it is, then your module:

``` html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.30.0/dist/bi-components.js" defer></script>
<script type="module">
  import defineAcme from '/js/acme-components.mjs';
  (window.BIComponentsReady ||= []).push(defineAcme);
</script>
<acme-gauge measure="revenue" max="100000"></acme-gauge>
```

A sandboxed frame of [`embedDashboard`](../reference/embed-dashboard.md) loads classic scripts only: put the two lines of the module script in `acme-frame.js`, build it with `npx esbuild acme-frame.js --bundle --format=iife --outfile=acme-frame.min.js`, and give it in `resources`.

**With a bundle of your own**, one script holds the core, the components of the library you choose and yours:

``` js title="entry.js"
import { define, attributes, Component } from 'bi-components/core';
import 'bi-components/tags/score-card';
import 'bi-components/tags/bar-chart';
import defineAcme from './acme-components.mjs';

defineAcme({ define, attributes, Component });
```

`npm install bi-components`, `npm install --save-dev esbuild`, then `npx bi-components bundle entry.js -o public/bi/bi-components-acme.js` writes the bundle, the files it loads and its manifest, `bi-components-acme.manifest.json`. A page loads the bundle in place of `bi-components.js`; a Host gives `embedDashboard` its address (`components`) and its manifest (`bundle`). A tag of the library left out is an error, `not-in-bundle`, that names the import to add. See [A bundle of your own](../reference/bundle.md).

## 3. Tell the tools

``` bash
npx bi-components validate page.html --components acme-components.mjs
npx bi-components render page.html --components acme-components.mjs --answers answers.json
npx bi-components manifest --components acme-components.mjs > acme-components.json
```

| Tool | Gets your components from |
|---|---|
| Validator, reference, render on the command line | `--components acme-components.mjs`; with a bundle, `--bundle` its manifest too |
| Render in Python (`Artifact.render`, `plan`) | `components=["acme-components.mjs"]`: the renderer of the wheel (`bic-render`) loads it, with no Node |
| Validator and reference in Python (`Artifact.validate`, `engine.reference`, `create_mcp_server`) | `components="acme-components.json"`, or the manifest of the bundle |
| The Host and the conversation loop | `bundle` of `embedDashboard` and `createConversation`: the manifest of the bundle, or that JSON |

The JSON is data: write it again whenever a definition changes, as the bundle. The images of the outputs need the module: a manifest alone draws your components as tables, and `render` refuses an image it cannot draw.

## Go further

| To | See |
|---|---|
| Every level, `ctx`, `query.check`, `outputs` | [Components of your own](../reference/define.md) |
| The entry, the files and the manifest of a bundle | [A bundle of your own](../reference/bundle.md) |
| Five components: maps, a beeswarm, bars against targets | [Components of your own · 1 · A](../examples/code/custom-components.md) |
| A bundle of three components of the library and one of your own | [A bundle of your own · 1 · A](../examples/code/custom-bundle.md) |
| A component a model defines in a dashboard | [In the dashboard itself](../reference/define.md#in-the-dashboard-itself) |
| Every option of the commands | [Command line](../reference/cli.md) |
