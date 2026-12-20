# Components of your own

The API to write a component (`BIComponents.define`, its two types, `data`, `ctx`, `outputs`) may change before 2.0:
pin the version of the library a component is written for.

Six components written outside the library, in this folder, with its public API only (`BIComponents.define`). They sit
next to the components of the library, share the filters of the page, and a click on a country filters the page as a
click on a bar does (Ctrl / Cmd + click keeps only it).

| Tag | What it draws | Drawn with | `type` | In the outputs |
|---|---|---|---|---|
| `<my-gauge>` | A measure against its maximum | ECharts (series gauge) | `echarts` | The same option as an image in an email and a PNG; a table in Slack and Teams |
| `<my-choropleth-map>` | The countries of Europe coloured by a measure | ECharts (series map, the shapes given in `maps`) | `echarts` | The same option as an image in an email and a PNG; a table in Slack and Teams |
| `<my-bubble-map>` | A circle per country (or per place, with `lat` and `lon`), sized by a measure, coloured by a second | SVG, projected by d3-geo | `element` | A table of its values; no PNG |
| `<my-tile-map>` | The countries coloured by a measure, over the tiles of OpenStreetMap, to pan and zoom | Leaflet (`mount`, `update`, `unmount`) | `element` | A table of its values; no PNG |
| `<my-beeswarm>` | One dot per day and country: the spread of a measure, the median marked | Observable Plot | `element` | Bars of the median of each country |
| `<my-target-bars>` | Each country against its target, as a progress bar | HTML and CSS | `element` | Bars of the share of each target |

![The static setup: the page holds the components, DuckDB-WASM answers in the browser](https://unytics.io/bi-components/assets/diagrams/static.svg)

## Run it

From the root of the repository:

```bash
npm ci && npm run build && npm run build:examples
npx http-server -p 8000 --cors    # a server that sends Access-Control-Allow-Origin, for embed.html
```

- `index.html`: the components in a page of their own (http://localhost:8000/docs/examples/custom-components/).
- `embed.html`: the same in a sandboxed frame of `embedDashboard` (`embed-dashboard.html` is the dashboard it shows).

The maps work without tiles: the shapes are in `vendor/europe.js`. Only `<my-tile-map>` asks tiles, of
`tile.openstreetmap.org` (`tiles="none"`: none).

## How a component is written

Each file of `components/` returns one definition, so that the same file runs in the page, in a bundle and in Node (the
tests, `bi-components validate`):

```js
// components/gauge.js
export default () => ({
  tag: 'my-gauge',
  type: 'echarts',                                   // render returns an ECharts option
  summary: 'A measure against its maximum, as a gauge.',
  attributes: {
    measure: { required: true },                     // the attribute of the library
    max: { type: 'integer', default: 100, description: 'The end of the gauge.' },
  },
  render: ({ value, attrs }, { format }) => ({
    series: [{ type: 'gauge', max: attrs.max, data: [{ value }], detail: { formatter: (number) => format(number) } }],
  }),
});
```

```js
// components/target_bars.js (shortened)
export default () => ({
  tag: 'my-target-bars',
  type: 'element',                                   // render returns HTML
  summary: 'Each value of by against its target...',
  attributes: {
    measure: { required: true },
    by: { required: true },
    targets: { required: true, description: 'The target of each value, * for the others: targets="France:120000, *:60000".' },
  },
  // what it cannot draw, as data: the page and the validators say it
  check: [{ if: { targets: 'not matches ...' }, code: 'invalid-value', message: '<my-target-bars>: targets is ...' }],
  css: '...',
  // data-value on a row: a click filters the page on it
  render: ({ rows, measure, by }, { format, escape }) => rows.map((row) => `<div data-value="${escape(JSON.stringify(row[by]))}">...</div>`).join(''),
  outputs: {                                         // as data, so that the Python package reads them too
    verdicts: { slack: { simplified: 'is drawn as bars of the share of each target in Slack' }, xlsx: 'pass' /* ... */ },
    shape: 'horizontal-bars', block: (answer, ctx) => ({ categories: [...], series: [...] }),
  },
});
```

`components/index.js` defines them all: its default export, `({ define }) => ...`, is what the page pushes to
`window.BIComponentsReady`, which runs it once the library is there (at once if it already is):

```html
<script src="../../../dist/bi-components.js" defer></script>
<script type="module">
  import defineAll from './components/index.js';
  (window.BIComponentsReady ||= []).push(defineAll);
</script>
```

Both types, `data`, `ctx` and `outputs`: [Components of your own](../../reference/define.md). The tutorial:
[Add your own components](../../guides/own-components.md).

## The AI agent and the validator

```bash
npx bi-components reference --components docs/examples/custom-components/components/index.js   # what a model reads
npx bi-components validate page.html --components docs/examples/custom-components/components/index.js
```

```text
page.html:1  error  invalid-value  <my-tile-map>: tiles is an https address with {z}, {x} and {y}, or "none": tiles="https://tile.openstreetmap.org/{z}/{x}/{y}.png".
page.html:2  warning  unknown-attribute  <my-choropleth-map> has no "nams" attribute: it is ignored. Did you mean "names"?
```

## In a sandboxed frame

`embed.html` shows the dashboard in `embedDashboard`. A frame has no network: the Host gives it what it may load.

![The sandbox setup: the dashboard in a frame without network, the Host answers its queries](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

- `resources: ['build/frame-components.js']`: the components, bundled as one classic script by `build.mjs` (a frame
  loads classic scripts only, each named by its policy). A resource runs before `bi-components.js`: `frame.js`
  pushes its components to `window.BIComponentsReady`, which the library defines when it loads.
- `images: ['https://tile.openstreetmap.org/']`: the tiles. Each place given is a channel out of the frame (an image
  address can carry data to the logs of its server): name only a server you trust, see
  [the security controls](../../reference/security-controls.md).

The tiles of `tile.openstreetmap.org` are for light use: their
[usage policy](https://operations.osmfoundation.org/policies/tiles/) asks for the attribution on the map (Leaflet
shows it) and forbids heavy use. For real traffic, use a tile provider or a server of your own.

## Third parties (`vendor/`)

| File | What | Licence | Size (gzip) |
|---|---|---|---|
| `d3-geo.js` | d3-geo 3.1.2 and d3-array, the projection of the maps | ISC | 15 KB |
| `europe.js` | The countries of Europe, Natural Earth 1:50m via world-atlas 2.0.2 (`make-europe.mjs`) | Public domain / ISC | 59 KB |
| `plot.js` | Observable Plot 0.6.19 (`plot`, `dot`, `dodgeY`, `tickX`...) and the modules of D3 it needs | ISC (d3-ease: BSD-3-Clause) | 96 KB |
| `leaflet.js`, `leaflet-css.js` | Leaflet 1.9.4 | BSD-2-Clause | 46 KB |

The texts of the licences: `vendor/LICENSES.txt`. The bundles were made with esbuild from the npm packages:
`export * from 'd3-geo'` (minified, ESM); `export { plot, dot, dodgeY, ruleX, ruleY, text, tickX } from
'@observablehq/plot'`; Leaflet's `dist/leaflet-src.esm.js` minified, its `leaflet.css` as a string.
