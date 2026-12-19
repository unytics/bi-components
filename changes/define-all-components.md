Every data component of the library is now a definition, as a component of your own is (`BIComponents.define`):
`<bar-chart>`, `<data-table>`, `<histogram-chart>`, `<bi-value>` and the others, one folder each
(`src/components/<tag>/`), listed once (`src/components/index.js`). What the library kept as lists of tags (the
cards of `layout.css` and `chat.css`, the names of the charts read by screen readers, what the outputs and the
validator of the Python package do with each tag) comes from the definitions. The validator, the outputs and the Host
load the declarations only (`declaration.js` of each folder), not what draws: `bi-components-outputs.js` and
`bi-components-host.js` are smaller.

### Added

- `bi-components manifest --components file.mjs`: the components a module defines, as JSON
  (`{ contract, library_version, tags, components }`). The Python package reads it with `components=`, without Node:
  `Artifact.validate`, `Engine.reference`, `create_mcp_server` (its reference and `save_artifact`), `create_chat_server`
  and `HtmlPrompt.for_engine`. A file of another `contract`, or of none, is refused with what to write again.
- `bi-components render --components file.mjs` and the renderer of the Python package (`bic-render`) load the modules
  of components of your own: `Artifact.plan(components=[...])` and `Artifact.render(..., components=[...])`.
- `requires: ['score-card', 'line-chart']` of a definition of level `compose`: the tags its template uses. A page that
  has not defined one shows a message that names it, instead of tags that stay empty.
- The `ctx` of the level `option`: `selectionOf(dimension)`, `legend(values, dimension)` (a click on the legend
  filters), `color(written, fallback)`, `width`, `locale` and `send(type, detail)`.
- `outputs.problems` of a definition: what no static output can draw, `[{ needs: 'bin-width', if: 'table', reason }]`.
- `bi-components.manifest.json` has `components`: per tag its level, its verdict in each channel, its shape, its
  block, whether the outputs draw its parts, its problems.

### Changed: `outputs.verdicts` of a definition is data

The Python package reads the verdicts without running JavaScript, so they are written as data. A function is refused
by `define`, with a message that shows the data to write.

| Before | After |
|---|---|
| `verdicts: (attrs, { pass, simplified }) => ({ email: pass, teams: attrs.stacked ? simplified('is drawn without its stack in Teams') : pass })` | `verdicts: { email: 'pass', teams: { simplified: [{ if: 'stacked', reason: 'is drawn without its stack in Teams' }] } }` |
| `refused('is not a chart')` | `{ refused: 'is not a chart' }` |

`'*'` is the entry of every channel not written. A condition is an attribute written and not `"false"`; `'!stacked'`
is one not written; a list, all of them. `{ drops: ['reference'] }` says "drops reference in Slack" when `reference`
is written. `{channel}` in a reason is the name of the channel. docs/reference/define.md says the whole form.

### Changed: the modules of the components, one folder per tag

The modules a page loads without `bi-components.js` (a connector of your own, a test) changed: each tag has its own,
and `src/components/index.js` loads them all.

| Before | After |
|---|---|
| `src/components/echarts.js` (the charts), `src/components/chart_types.js` | `src/components/bar-chart/index.js`, `line-chart/index.js`... or `src/components/index.js` |
| `src/components/score_cards.js` (`<score-card>`, `<bi-value>`) | `src/components/score-card/index.js`, `src/components/bi-value/index.js` |
| `src/components/datatable.js` (`<data-table>`, `<tables-list>`, `<table-columns>`) | `src/components/data-table/index.js`, `tables-list/index.js`, `table-columns/index.js` |
| `src/components/measures_explorer_definition.js` | `src/components/measures-explorer/index.js` |

`echarts.js`, `score_cards.js` and `datatable.js` still exist, as the shared code of those modules: loaded alone, they
define no tag.

### Changed: the names of the charts read by screen readers are in their definitions

`BIComponents.messages.en` no longer has `describe.bar-chart`, `describe.line-chart`... : the name of each chart is
`describe.name` of its definition, in English and French. `setMessages('de', { 'describe.bar-chart': 'Balkendiagramm' })`
still gives it in another language, and wins over the definition.

### Changed: the card of a component comes when it is defined

`layout.css` and `chat.css` draw the card of a component from `[data-component]`, which every data component sets once
its script has defined it, instead of a list of tags: a component of your own gets the same card, and a tag whose
script has not run yet has none. A page that styled the cards through the list (`bar-chart, line-chart, ...`) writes
`[data-component]`.
