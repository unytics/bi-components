# A bundle of your own: `bi-components bundle`

`dist/bi-components.js` holds every component of the library. A company that writes components for all its
dashboards, or that uses a few of the library only, builds its own: one classic script with the core of the library
(the dashboard, the filters, the connectors, the tabs, the outputs, `BIComponents.define`), the components of the
library it chooses, and its own. Its manifest, written beside it, tells the validator, the reference a model reads, the
Host and the outputs which components it holds. The guide, with or without a bundle:
[Add your own components](../guides/own-components.md).

![A bundle of your own: the core, the components you choose, yours](../assets/diagrams/page.svg)

!!! warning "May change before 2.0"
    The entries `bi-components/core` and `bi-components/tags/<tag>` may change in a minor version
    before 2.0: pin the version of the library a bundle is built with.

## Build it

``` js
// entry.js
import { define } from 'bi-components/core';
import 'bi-components/tags/score-card';
import 'bi-components/tags/data-table';
import 'bi-components/tags/line-chart';
import defineAcme from './acme-components.mjs';

defineAcme({ define });   // the module --components of the command line takes
```

``` bash
npm install bi-components
npm install --save-dev esbuild acorn
npx bi-components bundle entry.js -o public/bi/bi-components-acme.js
```

`public/bi/` then holds:

| File | |
|---|---|
| `bi-components-acme.js` | The bundle, in place of `bi-components.js`. Its name starts with `bi-components`: it finds the files beside it by that name. |
| `bi-components-acme.manifest.json` | Its manifest: `{ contract, library_version, builtins, tags, components }`, `builtins` the components of the library it holds, `tags` and `components` yours, as [`bi-components manifest`](cli.md#manifest) writes them. |
| `echarts.js`, `ssf.js`, `bi-components-outputs.js`, `layout.css`, `inter.woff2` | What it loads from its folder. `echarts.js` only when a chart is drawn: a bundle without one never loads it. |

Each component of the library is one entry, `bi-components/tags/<tag>`, for the twenty data components
(`bar-chart`, `score-card`, `data-table`, `measures-explorer`...): its definition only. The filters, the tabs, the
layout tags, `<bi-markdown>`, the outputs and the classes the components are drawn with (ECharts, HTML) are in the
core: a bundle imports `bi-components/core` first, else no tag is drawn. A component that draws with other tags (`uses`)
(`<measures-explorer>`, `<bar-chart-grid>`) needs them in the bundle: else `bi-components bundle` fails, and says which
imports to add. esbuild and acorn (which reads the definitions of the components) are dependencies of your project:
the library does not install them.

The entry is also read in Node, to write the manifest: a module of components must not use the page when it is
imported (import a library that needs the page inside `render` or `mount`).

## Use it

In a page, load it as `bi-components.js`:

``` html
<script src="/bi/bi-components-acme.js" defer></script>
```

The validator and `embedDashboard` know this line as the one that loads the library, by the name of the file
(`bi-components-<name>.js`, but not `bi-components-host.js`, `-chat.js`, `-outputs.js` or `-duckdb.js`): it is
accepted in a sandbox, and a frame, which loads the bundle itself, leaves it out.

In a Host, give its address and its manifest to [`embedDashboard`](embed-dashboard.md), and the manifest to the
[conversation loop](generative-ai.md):

``` js
const bundle = await (await fetch('/bi/bi-components-acme.manifest.json')).json();
const dashboard = embedDashboard(element, { components: '/bi/bi-components-acme.js', bundle, resolveQuery });
const conversation = createConversation({ model, measures, bundle });   // the reference and the validator of the bundle
dashboard.validate(html);                                              // validateDashboard, with its components
```

The validator, the reference and the outputs read the manifest everywhere:

| Where | How |
|---|---|
| Command line | `bi-components validate page.html --bundle bi-components-acme.manifest.json`, the same for `reference` and `render`. The manifest holds data, not what draws: to draw an image of one of your components (email, PNG), `render` takes its module too, `--components acme-components.mjs`, as `components=[...]` of `Artifact.render` in Python. |
| JavaScript | `validateDashboard(html, { bundle })`, `componentsReference(bundleManifest(bundle))`, `await planOutputs(html, { bundle })` of `bi-components/render`. |
| Python | `components=` takes the manifest of a bundle as that of `bi-components manifest`: `Artifact(html).validate(components="bi-components-acme.manifest.json")`, `engine.reference(components=...)`. The apps of a conversation draw with the bundle too: [below](#in-a-conversation). |

A tag of the library the bundle does not hold is an error, `not-in-bundle`: "`<bar-chart>` is not available in this
bundle: write one of its components (...), or build the bundle again with `import
'bi-components/tags/bar-chart'`." The reference a model reads lists the components of the bundle only, and the
outputs ask nothing for the others. The manifest carries `contract`: one of another contract, or of none, is refused,
with what to build again.

## In a conversation

Three places draw what a model writes. Each loads the bundle, so that a component the server accepts is drawn:

| Where | How |
|---|---|
| The [chat kit](../guides/chat-kit.md) | `create_chat_app(engine, model, caller=..., bundle="public/bi/bi-components-acme.js")`, or `python -m bi_components chat --bundle public/bi/bi-components-acme.js`. The app serves the bundle and the files it loads under `bundle/`, nothing else of the folder; the visuals of the thread and the panel load it (`visual` and `dashboard` of `createChat`: `{ components, bundle }`); the server reads the manifest beside it. Not with `components=`: one source. |
| The [interface of an MCP App](mcp-server.md) (Claude, ChatGPT...) | `create_mcp_server(engine, caller=..., bundle_url="https://cdn.jsdelivr.net/npm/@acme/bi-components@1.0.0/bi-components-acme.js", components="public/bi/bi-components-acme.manifest.json")`, both or neither. The client loads the interface, not your server: an https address, served with CORS (jsDelivr is), whose origin the server adds to the policy of the resource. Every frame loads the bundle, and `show_dashboard` checks a visual with its components. |
| [Claude artifacts](claude-artifacts.md) | The same `bundle_url`: the reference tells the model to write it as the script line of a live dashboard. |

claude.ai lets an artifact load scripts from a few public CDNs only (jsDelivr, cdnjs, unpkg): an address of your own
is refused there. Publish the folder of the bundle as a public npm package (a `package.json` beside its files, then
`npm publish --access public`), and give its jsDelivr address at an exact version,
`https://cdn.jsdelivr.net/npm/@acme/bi-components@1.0.0/bi-components-acme.js`. The code of your components becomes
public; your data never does: an artifact asks `run_queries` for its figures, with the rights of whoever opens it.
Without a public package, the interface of an MCP App still draws with any https address, but a Claude artifact
cannot hold your components.

## Components of the bundle, components of a dashboard

Both are definitions of [`BIComponents.define`](define.md). A component of the bundle is written once by a developer of
the company, for every dashboard; one in a `<script>` of a dashboard is written by its author, a model included, for that
dashboard. A bundle does not forbid the second: the validator reads it as text and checks it, and the outputs made on a
server show a table of its data.
