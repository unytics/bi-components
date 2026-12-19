# Custom charts and scripts

When no component fits, write the chart yourself. A script gets the same two things as the built-in components, in every setup:

- **`window.dashboard`**: runs queries, holds the filters, the period and the theme;
- **ECharts**: [Apache ECharts](https://echarts.apache.org/), with a theme named `app` that follows the colors of the page. `await BIComponents.echarts()` gives it.

To make it a tag that a model writes, the validator checks and the outputs send: [Components of your own](../reference/define.md).

## A chart of your own

``` html
<div id="my-chart" style="height: 300px"></div>

<script type="module">
  const echarts = await BIComponents.echarts();
  const chart = echarts.init(document.getElementById('my-chart'), 'app');

  async function render() {
    const { rows } = await window.dashboard.query({ table: 'orders', measures: ['sum(revenue)'], dimensions: ['country'] });
    chart.setOption({
      xAxis: { type: 'category', data: rows.map((row) => row.country) },
      yAxis: {},
      series: [{ type: 'bar', data: rows.map((row) => row['sum(revenue)']) }],
    });
  }

  chart.on('click', (event) => window.dashboard.filters.toggle('country', event.name));   // filters the rest of the page
  window.dashboard.subscribe(render);                                                       // filters, period or theme changed
  render();
</script>
```

Write it as a `<script type="module">`: it runs after `bi-components.js`, loaded with `defer`, so `window.dashboard` and `BIComponents` are there. The same script works in a static page, with your backend, and in a sandboxed frame.

## Where ECharts comes from

`bi-components.js` loads ECharts (`echarts.js`, next to it) when the first chart renders, so that a page without charts never downloads it. Until then, `window.echarts` is not there. A script gets it in one of these ways:

- **`await BIComponents.echarts()`**, anywhere. It loads ECharts if no chart did yet, once, and gives it with the theme `app`. A script added later (a framework, a page reached without reload) does the same.
- **In a page of your own, load it yourself**, before `bi-components.js`. `window.echarts` is then there when your scripts run, and the components use it:

    ``` html
    <script src="https://cdn.jsdelivr.net/npm/bi-components@1.25.0/dist/echarts.js" defer></script>
    <script src="https://cdn.jsdelivr.net/npm/bi-components@1.25.0/dist/bi-components.js" defer></script>
    ```

- **In a sandboxed frame, nothing to do.** The Host sees `echarts` in the dashboard and puts `echarts.js` before `bi-components.js`: `window.echarts` is there when the scripts of the dashboard run. This is what a model writes.

A script of a page of your own that uses `window.echarts` as soon as it runs, with neither of these, fails: `window.echarts` is undefined then. Give it one of the two ways above.

With the modules of `src/` (no build), ECharts comes with the modules: `window.echarts` is there when your scripts run.

## Ask for data

`dashboard.query` takes the same description a component sends, and returns `{ contract, columns, rows, meta }`:

``` js
// SQL expressions on a table: a static page, or a server that accepts them
await dashboard.query({ table: 'orders', measures: ['sum(revenue)', 'count(*)'], dimensions: ['country'], limit: 10 });

// Named measures: names your server knows (your backend, a sandbox)
await dashboard.query({ measures: ['revenue', 'orders'], dimensions: ['country'], date_granularity: 'month' });

// A query by its name: a <source-view> of a static page, or a query your server defines
await dashboard.query('top_days');
```

Leave `filters` and `date_range` out and the current selection of the page is used. As a table or a chart with `measures`, a script may ask for several measures at once. The fields are those of [a query](../reference/query-contract.md#from-a-tag-to-a-query). The `columns` of the answer describe each column; read them with `dashboard.labelOf(answer, column)` and `dashboard.formatOf(answer, column)`, which give the label (else the name) and the format your server gives, never by reading the structure of the answer. A time series has its periods in the column `date`.

In a static page only, `dashboard.sql('select ...')` runs any SQL on the local database and returns the rows.

## Read and set the selection

``` js
dashboard.filters.get('country');                        // 'France', ['France', 'Spain'] or undefined
dashboard.filters.set('country', ['France', 'Spain']);   // null removes the filter
dashboard.filters.toggle('country', 'France');           // what a click does; { multi: true } for Ctrl / Cmd + click
dashboard.filters.clear();

dashboard.filters.getDateRange();                        // ['2026-09-01', '2026-11-29'] or null
dashboard.filters.setDateRange(['2026-01-01', '2026-06-30']);

dashboard.filters.getOptions();                          // { date_granularity: 'month', ... }
dashboard.filters.setOption('date_granularity', 'week');
```

Every component follows: a filter set by a script behaves like a click on a chart.

## React to changes

``` js
const unsubscribe = dashboard.subscribe((change) => {
  // change.type: 'filters', 'dateRange', 'options', 'variables', 'theme' or 'sourcesReady'
  render();
});
```

After a change of theme, create the chart again to pick up the new colors: `echarts.init(element, 'app')`. `dashboard.theme` is `{ mode: 'light' | 'dark', palette: [...] }`.

## On paper

A page prints your chart as its canvas, at the size it has on screen: the components redraw theirs for the sheet, yours is printed as it is. Two ways to make it sharper:

- draw it as SVG: `echarts.init(element, 'app', { renderer: 'svg' })`;
- or redraw it at the width of the sheet on `beforeprint`, and back on `afterprint`, with `chart.resize()`.

In the copy a sandboxed dashboard [prints](../reference/embed-dashboard.md#print), a canvas becomes an image of what it shows, and an SVG chart is kept as a drawing.

## In a sandboxed frame

The same script, with two differences:

- **Nothing can be imported.** The frame cannot download a module by its address. ECharts is there for any dashboard that mentions `echarts`, before its scripts run; a library you want every dashboard to have goes in the [`resources`](../reference/theme.md#in-a-sandboxed-frame) of the Host, as a classic script.
- **A failure is reported to the Host**, through `onRuntimeError`, which is how a generated script gets corrected.

See [Generative AI](../reference/generative-ai.md#the-system-prompt) to teach a model these few lines. Every member of `window.dashboard` is listed in the [`window.dashboard` reference](../reference/window-dashboard.md#windowdashboard).
