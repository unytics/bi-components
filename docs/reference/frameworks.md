# React, Vue, Svelte

The guide: [In your app](../guides/in-your-app.md). This page holds the detail.

The tags are standard [custom elements](https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_custom_elements): a framework renders `<bar-chart>` as it renders a `<div>`. Every setup works this way:

- `<source-table>` for a [file](../guides/on-a-file.md);
- `<source-api>` for [your server](../guides/your-server.md);
- `embedDashboard` for a [sandbox](../guides/model-in-your-app.md), called from a component.

React and Vue also have components of their own, `bi-components/react` and `bi-components/vue`: typed props and callbacks, nothing else. They are thin: each one writes its tag.

The code on this page was run with Vite, in React 18 and 19, Vue 3 and Svelte 5 (SvelteKit 3).

**Complete apps**, in [React](../examples/code/react-static.md), in [Vue](../examples/code/vue-static.md) and in [SvelteKit](../examples/code/svelte-static.md), two for each, with Vite: the components on a static source, and a sandboxed dashboard answered by a FastAPI server with the rights of the viewer. [Open the React sandbox app](https://unytics.io/bi-components/examples/react-sandbox/) · [Open the Vue static app](https://unytics.io/bi-components/examples/vue-static/) · [Open the SvelteKit static app](https://unytics.io/bi-components/examples/svelte-static/)

In a documentation site built with React, the same components go in the pages: [Docusaurus](#docusaurus), with a [site of measures documentation](../examples/code/docusaurus.md) as an example.

## React and Vue components

``` bash
npm install bi-components
```

=== "React"

    ``` jsx
    import { Dashboard, SourceApi, ValueFilter, ScoreCard, BarChart } from 'bi-components/react';

    export function Sales({ getToken }) {
      return (
        <Dashboard onChange={(state) => console.log(state.filters)}>
          <SourceApi url="/api/queries" headers={() => ({ authorization: `Bearer ${getToken()}` })} />
          <ValueFilter dimension="channel" type="segmented" />
          <ScoreCard title="Revenue" measure="revenue" compare="year" />
          <BarChart measure="revenue" by="country" breakdownBy="channel" height="300px" />
        </Dashboard>
      );
    }
    ```

=== "Vue"

    ``` vue
    <script setup>
    import { Dashboard, SourceApi, ValueFilter, ScoreCard, BarChart } from 'bi-components/vue';

    const props = defineProps(['getToken']);
    const headers = () => ({ authorization: `Bearer ${props.getToken()}` });
    </script>

    <template>
      <Dashboard @change="(state) => console.log(state.filters)">
        <SourceApi url="/api/queries" :headers="headers" />
        <ValueFilter dimension="channel" type="segmented" />
        <ScoreCard title="Revenue" measure="revenue" compare="year" />
        <BarChart measure="revenue" by="country" breakdown-by="channel" height="300px" />
      </Dashboard>
    </template>
    ```

There is one component per tag, named after it: `<bar-chart>` is `BarChart`, `<source-api>` is `SourceApi`.

- **Props are the attributes.** In camelCase (`breakdownBy`) or as in HTML (`breakdown-by`). `true` writes an attribute with no value (`horizontal`, `compare`), `false` or `undefined` none, a number its text, an object its JSON (`body={{ workspace }}`).
- **Types.** Each prop has the type and the description of its attribute, from the [manifest](../reference/generative-ai.md#the-system-prompt): an editor completes `measure`, `breakdownBy`, `compare="year"`, and TypeScript refuses an attribute that does not exist. No `.d.ts` to write.
- **The components are imported for you**, once, by the first wrapper on screen, in the browser only: server rendering (Next.js, Nuxt) writes the tags, and the browser draws them. A page that already loads `bi-components.js` with a `<script>` tag keeps it.
- **ECharts** is loaded when the first chart renders, from jsDelivr unless you serve it: see [Install](#install) below.
- **Vue needs no setting**: no `isCustomElement` in `vite.config.js`.

| Component | Props besides the attributes |
|---|---|
| `SourceApi` | `headers`: an object, or a function called for each request. A new function at each render never asks again. |
| `SourceTable` | `data`: records from the state of your app, instead of `url`. A new list loads the table again. |
| `Dashboard` | The callbacks of the dashboard of the page: `onChange(state, change)` (a filter, the period, an option changed: `state` is `{ filters, dateRange, options, variables, theme }`), `onEvent(event)` ([observability](../reference/evals.md#observability)), `onReady(dashboard)` (`window.dashboard`). In Vue, `@change`, `@event`, `@ready`. It adds no element to the page. |
| `SandboxedDashboard` | A dashboard written by someone else: the options of `embedDashboard` as props. See [below](#a-sandboxed-dashboard-in-a-component). |
| Every component | `className` (React) or `class`, `style`, `ref` (the element), and the events of the DOM (`onClick`). |

**What they are not.** The wrappers do not hold any state of their own and do not change what a tag does: the [components page](../components.md) is the reference of every prop. One dashboard per page still applies (see [What to know](#what-to-know)).

## Without the wrappers

The tags work as they are, in any framework. Svelte, Angular or Solid use them this way.

### Install

``` bash
npm install bi-components
```

Import the components once, in the entry point of the application:

``` js
import 'bi-components/components';
```

The file holds the components: about 128 kB compressed. They load ECharts when the first chart renders, from jsDelivr: the console says so once. To serve it yourself, copy `echarts.js` and `ssf.js` from `node_modules/bi-components/dist/` to your public folder, and give that folder right after the import:

``` js
import 'bi-components/components';
window.BIComponents.librariesFolder('/assets/bi-components/');
```

or in the page, which also works for the import below: `<meta name="bi-components-libraries" content="/assets/bi-components/">`. See [Where echarts.js and ssf.js come from](../guides/install.md#where-echartsjs-and-ssfjs-come-from).

To keep the components out of the first download too, import them when they are needed, as a separate file:

``` js
import('bi-components/components');
```

The components only run in a browser. With server rendering (Next.js, Nuxt, SvelteKit), import them from code that runs in the browser only: an effect, `onMounted`, `onMount`.

### React

``` jsx
import 'bi-components/components';

export function Sales({ measure }) {
  return (
    <>
      <source-table name="orders" url="/orders.csv" date-column="date"></source-table>

      <value-filter table="orders" dimension="channel" type="segmented"></value-filter>
      <score-card title="Revenue" table="orders" measure={measure} format="eur"></score-card>
      <bar-chart table="orders" measure="sum(revenue)" by="country" height="300px"></bar-chart>
    </>
  );
}
```

Write the attributes as in HTML: `measure`, `by`, `breakdown-by`, `date-column`. When a value changes, the component follows: it asks again if its query changed, and draws again otherwise.

**Data from your state.** Give the records to the element, through a ref:

``` jsx
function Teams({ teams }) {
  const table = useRef(null);
  useEffect(() => {
    const element = table.current;
    customElements.whenDefined('source-table').then(() => {
      element.data = teams;      // an array of records
      element.load(true);        // replaces the data, refreshes the components
    });
  }, [teams]);
  return (
    <>
      <source-table ref={table} name="teams"></source-table>
      <bar-chart table="teams" measure="sum(points)" by="team"></bar-chart>
    </>
  );
}
```

`whenDefined` waits for the components when they are imported later, as a separate file. With a plain import at the start, it resolves at once.

**Your backend.** `body` takes an object (React 19), or JSON text (React 18 and 19). Each change asks again. A token goes in `headers`, through a ref:

``` jsx
function Dashboard({ workspace, getToken }) {
  const api = useRef(null);
  useEffect(() => {
    api.current.headers = () => ({ authorization: `Bearer ${getToken()}` });   // called for each request
  }, [getToken]);
  return (
    <>
      <source-api ref={api} url="/api/queries" body={JSON.stringify({ workspace })}></source-api>
      <score-card measure="revenue" compare="year"></score-card>
      <bar-chart measure="revenue" by="country"></bar-chart>
    </>
  );
}
```

**TypeScript.** Declare the tags once, in a `.d.ts` file of the project:

``` ts title="bi-components.d.ts"
import type { DetailedHTMLProps, HTMLAttributes } from 'react';

type Tag = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & { [attribute: string]: unknown };

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'source-table': Tag; 'source-view': Tag; 'source-api': Tag;
      'score-card': Tag; 'bi-value': Tag;
      'bar-chart': Tag; 'line-chart': Tag; 'area-chart': Tag; 'pie-chart': Tag; 'doughnut-chart': Tag; 'data-table': Tag;
      'value-filter': Tag; 'option-filter': Tag; 'period-filter': Tag;
    }
  }
}
```

### Vue

Tell Vue that tags with a dash are custom elements, in `vite.config.js`:

``` js
import vue from '@vitejs/plugin-vue';

export default {
  plugins: [vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.includes('-') } } })],
};
```

``` vue
<script setup>
import { ref, watchEffect } from 'vue';

const measure = ref('sum(revenue)');
const props = defineProps(['teams']);
const teams = ref(null);
watchEffect(() => {
  if (teams.value) {
    teams.value.data = props.teams;
    teams.value.load(true);
  }
});
</script>

<template>
  <source-table name="orders" url="/orders.csv" date-column="date"></source-table>
  <score-card table="orders" :measure="measure"></score-card>
  <bar-chart table="orders" measure="sum(revenue)" by="country"></bar-chart>

  <source-table ref="teams" name="teams"></source-table>
  <bar-chart table="teams" measure="sum(points)" by="team"></bar-chart>
</template>
```

### Svelte

Svelte needs no setting and no wrapper. Two complete apps, tags on DuckDB-WASM and a sandboxed dashboard answered by a server: [A SvelteKit app](../examples/code/svelte-static.md).

``` svelte
<script>
  let { teams } = $props();
  let measure = $state('sum(revenue)');
  let table;
  $effect(() => {
    table.data = teams;
    table.load(true);
  });
</script>

<source-table name="orders" url="/orders.csv" date-column="date"></source-table>
<score-card table="orders" {measure}></score-card>
<bar-chart table="orders" measure="sum(revenue)" by="country"></bar-chart>

<source-table bind:this={table} name="teams"></source-table>
<bar-chart table="teams" measure="sum(points)" by="team"></bar-chart>
```

- **Attributes** take values from the state of the component: `{measure}`, `title="{label} by country"`. The component asks again when its query changes.
- **Events** of a tag are DOM events, written as for any element: `<source-table ondata-loaded={loaded}>`. The dashboard of the page says it is ready on the document: `<svelte:document ondashboard-ready={follow} />`, then `window.dashboard.subscribe(...)` gives each change of the selection.
- **SvelteKit.** Server rendering and prerendering write the tags into the HTML; the browser draws them once the components are loaded. Import the components in `onMount`, which never runs on the server, or behind `browser` from `$app/environment`:

``` svelte
<script>
  import { onMount } from 'svelte';
  onMount(() => {
    import('bi-components/components');
  });
</script>
```

An embedded dashboard is created in the browser too: in an [attachment](https://svelte.dev/docs/svelte/@attach) or an action, with `import('bi-components')` inside it (see [below](#a-sandboxed-dashboard-in-a-component)). With `adapter-static` and an app published under a path, set `paths.base`, and name the folder of `echarts.js` and `ssf.js` in `src/app.html` with `%sveltekit.assets%`. The [SvelteKit apps](../examples/code/svelte-static.md) of the examples do all of this.

No `bi-components/svelte` is needed: Svelte writes attributes and listens to events of custom elements as they are. Typed props would be its only gain.

## A sandboxed dashboard in a component

With the wrappers, `SandboxedDashboard` creates the frame when it is mounted and destroys it when it is removed:

=== "React"

    ``` jsx
    import { useRef } from 'react';
    import { SandboxedDashboard } from 'bi-components/react';

    export function GeneratedDashboard({ html, resolveQuery, dark }) {
      const dashboard = useRef(null);   // the dashboard of embedDashboard: setState, load, print...
      return (
        <SandboxedDashboard
          ref={dashboard}
          html={html}
          resolveQuery={resolveQuery}
          components="/bi-components/bi-components.js"
          resources={['/brand/bi-components-theme.css']}
          theme={dark ? 'dark' : 'light'}
          onStateChange={(state) => console.log(state.filters)}
          style={{ height: 600 }}
        />
      );
    }
    ```

=== "Vue"

    ``` vue
    <script setup>
    import { SandboxedDashboard } from 'bi-components/vue';

    defineProps(['html', 'resolveQuery', 'dark']);
    const components = '/bi-components/bi-components.js';   // node_modules/bi-components/dist/, copied to your public folder
    </script>

    <template>
      <SandboxedDashboard
        :html="html" :resolve-query="resolveQuery" :components="components"
        :resources="['/brand/bi-components-theme.css']" :theme="dark ? 'dark' : 'light'"
        @state-change="(state) => console.log(state.filters)" />
    </template>
    ```

- A new `html` is loaded in the same frame; a new `theme` changes the mode without reloading.
- Functions (`resolveQuery`, the callbacks) are read at each call: a new function never reloads the frame.
- The other options are read once. Give the component another `key` to start again with new ones.
- The `<div>` is 600px high, unless `autoHeight`; `style` changes it.
- The module of the Host is imported when the first sandbox is shown.
- `components` is the address of `bi-components.js` in a copy of the folder `dist/` of the package: the frame loads ECharts next to it. See [A Host with npm](../guides/install.md#a-host-with-npm).

Without the wrappers (Svelte, or any framework), create the frame when the component is mounted, and destroy it when it is removed. Copy the folder `node_modules/bi-components/dist/` to your public folder (here as `/bi-components/`), and give `components` the address of the `bi-components.js` in it: see [A Host with npm](../guides/install.md#a-host-with-npm). The [example on the Vercel AI SDK](../examples/code/ai-sdk.md) does this in Next.js.

``` svelte
<script>
  import { embedDashboard } from 'bi-components';
  let { html, resolveQuery } = $props();

  function sandbox(node) {
    const dashboard = embedDashboard(node, {
      html, resolveQuery,
      components: '/bi-components/bi-components.js',
    });
    return { destroy: () => dashboard.destroy() };
  }
</script>

<div use:sandbox style="height: 600px"></div>
```

The [React app](../examples/code/react-sandbox.md), the [Vue app](../examples/code/vue-sandbox.md) and the [SvelteKit app](../examples/code/svelte-sandbox.md) of the examples do this with a FastAPI server, and change the viewer with `setState`.

To show another dashboard in the same frame, call `dashboard.load(otherHtml)` instead of creating a new one; `dashboard.setState(...)` changes the theme or the filters without reloading. See [Drive the dashboard](../reference/embed-dashboard.md#the-handle).

## What to know

- **Changed attributes are followed.** A component asks again when its query changes (`measure`, `by`, `table`...), and only draws again for the rest (`title`, `height`, `format`). Several attributes changed in one render make one query. A `<value-filter>` reads its values again, a `<source-table>` given another `url` loads it and refreshes its components.
- **One dashboard per page.** All the components of a page share `window.dashboard`: a click on a bar filters every component, in every framework component. A page has either `<source-table>` elements or one `<source-api>`.
- **Changing pages without reloading.** Each `<source-api>` added to the page starts a new dashboard, with an empty selection. Give filters a value at start with `default`: see [In a single-page application](#in-a-single-page-application).
- **Your own code can use the same dashboard**: `window.dashboard.query(...)`, `window.dashboard.filters`, `window.dashboard.subscribe(...)`. See [Custom charts and scripts](../guides/custom-charts.md).

## In a single-page application

Each `<source-api>` added to a page installs a new dashboard, with an empty selection, and the components follow it. A site that replaces its content without reloading (a single-page application, the instant navigation of mkdocs-material) thus starts each page fresh, with nothing to call.

Give filters a value at start with `default`, so that the first render already asks for the right period:

``` html
<period-filter presets="30d,90d,365d" default="90d"></period-filter>
<option-filter option="period_comparison_method" type="segmented" choices="prev_period:vs previous period, yoy:vs last year" default="yoy"></option-filter>
```

A page has either a `<source-api>` or `<source-table>` elements, not both.

## Charts in your docs

The tags work in any page that accepts HTML, and that includes the Markdown of a documentation site. No plugin, no build step: the figures in the page are live, and filter each other. This site is written with MkDocs, and its [home page](../index.md) and [components page](../components.md) hold dashboards on a CSV file.

It suits the documentation of a data product (its volumes, its freshness, read from the published file), a report published as a page (a Parquet file written each night by a job, the page written once), or the docs of a team that show what they describe. Use [named measures](../guides/measures-and-sql.md) when the page is for many readers: each figure is defined once, in a file next to the data. The components (about 470 kB compressed with ECharts) and DuckDB-WASM (a few MB, downloaded by the first table) are kept by the browser: fine for a report, heavy for a page that shows one figure.

### MkDocs

Write the tags in the Markdown file, and load the script once, in the page or in the theme:

``` markdown
# Orders of the week

The figures below are read from `orders.parquet`, published every night.

<source-table name="orders" url="../data/orders.parquet" date-column="date" measures-file="../data/measures.json"></source-table>

<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>

<script src="https://cdn.jsdelivr.net/npm/bi-components@1.18.0/dist/bi-components.js" defer></script>
```

- With `md_in_html` (Material for MkDocs), tags can sit inside grids and tabs, as on the home page of this site.
- To load the script on every page, add it to `extra_javascript` in `mkdocs.yml`.
- The addresses of the files are relative to the page as it is served. MkDocs serves `guide.md` at `guide/`: one more `../` than in the Markdown folder.
- With the instant navigation of Material for MkDocs, the components follow the change of page: a `<source-table>` of the new page loads its data.

Hugo and Jekyll take the same tags in the Markdown or the template of the page, and the script once in the layout, with a version.

### Docusaurus

A page of [Docusaurus](https://docusaurus.io) is MDX: use the React components of `bi-components/react`, inside a component of your site that declares the data of the page in `<BrowserOnly>`:

``` mdx title="docs/revenue.mdx"
<Measures>
  <ValueFilter dimension="channel" type="segmented" />
  <ScoreCard measure="revenue" compare="year" sparkline="week" />
  <LineChart measure="revenue" time="week" compare="year" />
</Measures>
```

`docusaurus build` renders each page in Node, where the components cannot run: never `import 'bi-components/components'` at the top of a file, and keep the figures out of the prerendered HTML. The [example](../examples/code/docusaurus.md), a site of measures documentation ([live](https://unytics.io/bi-components/examples/docusaurus/)), shows the whole site: `<Measures>`, the light and dark switch, the filters of each page, the definitions read from the file of measures, and where ECharts is served from. Without React, the tags also work as they are in MDX, with the script in `scripts` of `docusaurus.config.js`.

### Markdoc

[Markdoc](https://markdoc.dev) does not let HTML through: a `<bar-chart>` in a Markdoc page is shown as text. Write the tags as Markdoc tags instead, with the config of `bi-components/markdoc`:

``` markdown
{% score-card measure="revenue" compare=true /%}
{% bar-chart measure="revenue" by="country" horizontal=true /%}
```

Each one renders as its element, `<bar-chart measure="revenue" by="country" horizontal>`. Load the script once in the layout of the site. See [Markdoc](../reference/generative-ui-catalogs.md#markdoc).
