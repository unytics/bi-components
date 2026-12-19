# Install and versions

There is nothing to build. You load one file, and it loads the others it needs from its own folder:

| File | You load it | For |
|---|---|---|
| `bi-components.js` | `<script src="..." defer>` | The components, in a page of your own: [your page or app](../guides/page-or-app.md). |
| `bi-components-host.js` | `import { embedDashboard } from '...'` | `embedDashboard`, in the page that shows sandboxed dashboards: [a model in your app](../guides/model-in-your-app.md). Each frame then loads `bi-components.js` by itself. |
| `echarts.js` | Never: `bi-components.js` does | [Apache ECharts](https://echarts.apache.org/), whole, loaded when the first chart renders. A page with only score cards, tables and filters never downloads it. |
| `ssf.js` | Never: `bi-components.js` does | SSF, which writes the spreadsheet formats (`format='#,##0.0,"k"'`), loaded when a score card needs it. |
| `layout.css` | Never in a page with a classic `<script>`: `bi-components.js` adds it, with Inter, from its folder (`data-layout="false"` leaves both out). A module or a bundle: `<link rel="stylesheet" href="...">`, if you want it. A Host adds it to each frame | The page around the components: a grid, the score cards in one row, a card for each chart and table. Optional: see [Layout](theme.md#layout). |
| `chat.css` | `<link rel="stylesheet" href="...">` in the page or the frame that shows a conversation with a model | The look of the thread: the message of the person in a bubble, the answer of the assistant in a reading font, a loader while it thinks, its charts and tables as cards, the cards of the dashboards it made; the panel that shows a dashboard beside it (header, Preview and Code, versions, Copy); and the chat kit. The [playground](https://unytics.io/bi-components/examples/playground/) uses it. Light and dark, from the `--bic-*` variables. `conversation.css`, its former name, is the same file. |
| `bi-components-chat.js` | `import { createChat } from '...'`, optional | The [chat kit](../guides/chat-kit.md): a thread, a composer and the panel, on `bi-components-host.js`, to copy and adapt. |

Their weight, in version 1.25.0:

| File | Size | Compressed (gzip) |
|---|---|---|
| `bi-components.js` | 402 kB | 132 kB |
| `echarts.js` | 1,122 kB | 369 kB |
| `ssf.js` | 24 kB | 8 kB |
| `bi-components-host.js` | 236 kB | 84 kB |
| `bi-components-duckdb.js` | 80 kB | 28 kB |
| `layout.css` | 19 kB | 4 kB |
| `chat.css` | 31 kB | 8 kB |
| `bi-components-chat.js` | 34 kB | 12 kB |

A page of score cards and tables downloads 132 kB compressed (140 kB with a spreadsheet format), and a page with charts 501 kB. The build fails when `bi-components.js` grows by more than 5% (`scripts/sizes.json` in the repository).

**Keep the files together.** `bi-components.js` loads `echarts.js` and `ssf.js` from the folder it comes from. Copy the whole `dist/` folder, not one file: a chart next to a `bi-components.js` copied alone shows *bi-components.js loads echarts.js from the same folder: copy it next to it*.

### Where `echarts.js` and `ssf.js` come from

The first of these that applies:

1. **In a sandboxed frame**: the folder of `bi-components.js`, always. The Host allowed those files, and nothing else.
2. **The folder the page gives**, relative to the page:

    ``` html
    <meta name="bi-components-libraries" content="/assets/bi-components/">
    ```

    or, from a script, right after the components are imported:

    ``` js
    import 'bi-components/components';
    BIComponents.librariesFolder('/assets/bi-components/');
    ```

3. **The folder of `bi-components.js`**, when a `<script src=".../bi-components.js">` runs it (any file name that starts with `bi-components`).
4. **Else jsDelivr**: the same files, from the packages `echarts` and `ssf`. This happens when the components are inside the bundle of an application, imported by a framework, or used as the modules of `src/`. The console says it once: *bi-components.js loads echarts.js from jsDelivr (cdn.jsdelivr.net): it does not know the folder of its libraries...*

A page with a strict policy or no Internet access gives the folder (2) and serves the files itself. To keep jsDelivr on purpose, without the message: `content="jsdelivr"`. `BIComponents.librariesFolder()` with no argument returns the folder in use (`null` for jsDelivr).

## From a CDN

**The latest version**, served by this site:

``` html
<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

The script adds `layout.css` and the font Inter from its own folder: no `<link>` to write. `data-layout="false"` on the `<script>` leaves them out ([Layout](theme.md#layout)).

``` js
import { embedDashboard } from 'https://unytics.io/bi-components/dist/bi-components-host.js';
```

**A fixed version**, from npm through jsDelivr, for a page that must keep working as it is:

``` html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.25.0/dist/bi-components.js" defer></script>
```

``` js
import { embedDashboard } from 'https://cdn.jsdelivr.net/npm/bi-components@1.25.0/dist/bi-components-host.js';
```

## With npm

``` bash
npm install bi-components
```

In a page of your own, import the components once; the tags then work in any framework, as standard custom elements (see [React, Vue, Svelte](../guides/in-your-app.md)):

``` js
import 'bi-components/components';
```

The package also holds:

| Import | |
|---|---|
| `bi-components/react`, `bi-components/vue` | Components for React and Vue, with types: see [React, Vue, Svelte](frameworks.md#react-and-vue-components). React and Vue are not installed with the package: your app has its own. |
| `bi-components/theme.css` | The [theme file](theme.md#the-theme-file), to copy and change. |
| `bi-components/layout.css` | The [layout](theme.md#layout) of the page around the components, for a page of your own. |
| `bi-components/chat.css` (`bi-components/conversation.css`) | The look of a conversation with a model: `<bi-conversation>`, `<bi-message from="user">`, `<bi-message from="assistant">` (`pending` while the agent thinks), `<bi-artifact-card>`, and the panel of a dashboard: `<bi-artifact-panel>`, `<bi-panel-header>`, `<bi-panel-title>`, `<bi-versions>`, `<bi-panel-actions>`, `<bi-panel-body>`, `<bi-code-view>`, `<bi-segmented>`. The comment at the top of the file lists them. `bi-components/chat`: the [chat kit](../guides/chat-kit.md). |
| `bi-components/manifest`, `bi-components/validate` | The tags as data, and the validator. |
| `bi-components/core`, `bi-components/components/<tag>` | The core of the library and each of its components, for a [bundle of your own](bundle.md): `npx bi-components bundle entry.js -o public/bi-components-acme.js`. |
| `bi-components/schema/*.json` | The [contract](query-contract.md#the-contract). |

See [the files of a Host](embed-dashboard.md#the-files-of-a-host).

### A Host with npm

``` js
import { embedDashboard } from 'bi-components';

embedDashboard(element, {
  html, resolveQuery,
  components: new URL('bi-components/components', import.meta.url),   // where your application serves bi-components.js
});
```

A sandboxed frame loads `bi-components.js` by its address, as a classic script: it cannot use the modules of your bundle. Tell `embedDashboard` where your application serves that file with `components`. The frame may also load `echarts.js` and `ssf.js` from the same folder, and nothing else: copy the folder `node_modules/bi-components/dist/` to your public folder, and give the address of the `bi-components.js` in it. A bundler that copies one asset (`new URL('bi-components/components', import.meta.url)` in Vite or webpack 5) copies `bi-components.js` alone: its charts then cannot load ECharts.

In a page of your own, `import 'bi-components/components'` puts the components in your bundle. They do not know a folder of their own there: they load ECharts and SSF from jsDelivr, and say so in the console. To serve them yourself, copy `echarts.js` and `ssf.js` from `node_modules/bi-components/dist/` to your public folder, and give that folder: `<meta name="bi-components-libraries" content="/assets/bi-components/">` in the page, or `BIComponents.librariesFolder('/assets/bi-components/')` right after the import (see [above](#where-echartsjs-and-ssfjs-come-from)).

## Versions

Versions and their changes are listed in the [changelog](https://github.com/unytics/bi-components/blob/main/CHANGELOG.md). Until 2.0.0 the API is still settling, and a minor version may change it: its changelog says what to change. From 2.0.0, only a new major version will break a page.

Two numbers, which move apart:

| | What it is | Who chooses |
|---|---|---|
| The version of BI Components | `1.25.0`: the tags, the components, the validator | Each app, pinned |
| The contract | `2`: what a query, an answer, a file of measures and the answers file of the outputs look like ([schemas](query-contract.md#the-contract)) | Each query and each answer says it: `"contract": 2` |

**Pin the version in each app**, exactly: `--save-exact` with npm, or the version in the address of a CDN (`https://cdn.jsdelivr.net/npm/bi-components@1.25.0/dist/bi-components.js`). An app then changes only when its team decides. An address without a version, such as `https://unytics.io/bi-components/dist/bi-components.js`, changes with each release, and a browser may keep an old copy for hours: use it to try things out, not in production. The same goes for what a bundled app loads by its address, such as `echarts.js`: a folder named after the version.

**The engine follows the contract, not the library.** Apps on two versions of BI Components talk to the same engine, as long as both use contract `2`. Until 2.0.0, an engine answers one contract: it refuses a query of another, or without one, and the page refuses an answer of another, each with a message that names both contracts. A new contract is said in the changelog. How to upgrade: [below](#upgrading); a team with many apps: [Many apps, one engine](../guides/platform.md#versions-and-checks).

## Upgrading

Once per version of BI Components, for the team that runs the engine:

1. Read the changelog: its "Breaking" section lists what changes, and how the validator names it.
2. Run the validator, at the new version, on the dashboards that apps saved (those written by a model, or by users). The removed and renamed attributes are reported with their new form:

    ``` bash
    for file in saved-dashboards/*.html; do
      npx bi-components@1.25.0 validate "$file" --setup sandbox --capabilities capabilities.json || echo "$file"
    done
    ```

3. Run the [conformance suite](query-contract.md#test-your-engine) against the engine: `npx bi-components@1.25.0 test-engine https://measures.example.com/api/queries`.
4. Publish the new version in the README of the engine, with what apps must change.

For each app, when its team is ready: bump the pinned version, run the validator in CI, look at the pages. Nothing forces two apps to move together.

## What the browser downloads

| | From | When |
|---|---|---|
| `bi-components.js` | Where you load it from | Always. Once for every frame of a Host. |
| `echarts.js` | The folder of `bi-components.js`, or [the one the page gives](#where-echartsjs-and-ssfjs-come-from) | When the first chart renders, or when a script asks for it ([custom charts](../guides/custom-charts.md)). Once. |
| `ssf.js` | The same folder | When a score card has a spreadsheet format. Once. |
| `layout.css`, `inter.woff2` | The same folder | In a page of its own that loads `bi-components.js` with a classic `<script>` (served, or opened from disk), unless it links a `layout.css` itself or the script says `data-layout="false"` ([Layout](theme.md#layout)). A frame of a Host gets `layout.css` from the Host. |
| DuckDB-WASM | jsDelivr | In a static page only, when the first `<source-table>` loads: only `<source-table>` installs it (a `<source-view>` uses the connector of the page). |
| The Parquet and JSON readers of DuckDB | `extensions.duckdb.org` | The first time a static page reads such a file. CSV files and records pushed by a script need none. |
| The `resources` of a Host | The addresses you list | In each sandboxed frame. |

A page with `<source-api>`, a page of Claude, a page with no source tag, and a sandboxed frame, download neither DuckDB-WASM nor its readers.

### Serving everything yourself

Copy the `dist/` folder (from the npm package, or each file from the addresses above: `bi-components.js`, `bi-components-host.js`, `echarts.js`, `ssf.js`) and serve it from your own domain, as it is. A sandbox then reaches no third party, provided its `resources` are yours too.

In a static page, DuckDB-WASM still comes from jsDelivr: its engine is downloaded from there by the library itself.

## Without the built file

`src/bi-components.js` is the same file before the build: a plain ES module, used as it is, which loads the components from the modules next to it. It is for trying things out: a browser keeps each module for a while, and after an update it can run old modules next to new ones. In production, load the built file at an address with a version.

``` html
<script type="module" src="https://unytics.io/bi-components/src/bi-components.js"></script>
```

To pin a version this way: `https://cdn.jsdelivr.net/gh/unytics/bi-components@v1.25.0/src/bi-components.js`.

These modules import ECharts from jsDelivr, at once, and load SSF from there when a format needs it. To serve ECharts from your own domain, redirect its address with an [import map](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/script/type/importmap) placed before the script:

``` html
<script type="importmap">
{ "imports": { "https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.esm.min.js": "/vendor/echarts.esm.min.js" } }
</script>
```

A Host always imports the built `bi-components-host.js`, and its frames always load the built `bi-components.js`: a frame cannot load modules.

## Run the repository locally

```bash
npm ci && npm run build
```

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000/docs/examples/sales-dashboard/>. The other examples, the tests and the documentation site are described in the [README](https://github.com/unytics/bi-components#run-it-locally).
