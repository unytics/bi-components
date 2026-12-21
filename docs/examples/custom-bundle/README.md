# A bundle of your own

A page that loads its own bundle in place of `dist/bi-components.js`: the core of the library, three of its components
(`<score-card>`, `<leaderboard-table>`, `<data-table>`) and `<my-target-bars>`, a component of
[Components of your own](https://unytics.io/bi-components/examples/code/custom-components/). No chart of ECharts is in it: the page never loads
`echarts.js`, and the bundle is about 122 kB compressed, against 140 kB for every component.

![The static setup: the page holds the components, DuckDB-WASM answers in the browser](https://unytics.io/bi-components/assets/diagrams/static.svg)

## Run it

From the root of the repository:

```bash
npm ci && npm run build && npm run build:examples
python3 -m http.server 8000
```

Then open http://localhost:8000/docs/examples/custom-bundle/. `npm run build:examples` runs `build.mjs`, which builds
`build/bi-components-custom.js` as a company builds its own:

```bash
npx bi-components bundle docs/examples/custom-bundle/entry.js -o docs/examples/custom-bundle/build/bi-components-custom.js
```

## The entry

```js
// entry.js
import { define } from 'bi-components/core';
import 'bi-components/tags/score-card';
import 'bi-components/tags/leaderboard-table';
import 'bi-components/tags/data-table';
import targetBars from '../custom-components/components/target_bars.js';

define(targetBars());
```

`bi-components/core` is the dashboard, the filters, the connectors, the tabs and the outputs, without any data
component. Each `bi-components/tags/<tag>` adds one component of the library. A component of your own is defined
with `define` of the core, as `BIComponents.define` in a page.

## What the bundle writes beside it

`build/` holds the bundle, the files it loads from its folder (`layout.css`, the tabs of the outputs, `echarts.js` when a
chart is drawn) and its manifest, `bi-components-custom.manifest.json`: the components of the library it holds
(`builtins`) and its own. The validator, the reference a model reads and the outputs read it:

```bash
npx bi-components validate page.html --bundle docs/examples/custom-bundle/build/bi-components-custom.manifest.json
npx bi-components reference --bundle docs/examples/custom-bundle/build/bi-components-custom.manifest.json
```

A `<bar-chart>` in a page of this bundle is an error: "`<bar-chart>` is not available in this bundle: write one of its
components (`<score-card>`, `<data-table>`, `<leaderboard-table>`, `<my-target-bars>`), or build the bundle again with
`import 'bi-components/tags/bar-chart'`." In Python, `components=` takes the same file.

The chat kit draws with it too, its visuals and its panel: `python -m bi_components chat --model my_models:ask
--data docs/examples/data/orders.csv --bundle docs/examples/custom-bundle/build/bi-components-custom.js`. An MCP server takes its address and its manifest,
`create_mcp_server(..., bundle_url=..., components=...)`: [In a conversation](../../reference/bundle.md#in-a-conversation).

Everything about bundles: [A bundle of your own](../../reference/bundle.md).
