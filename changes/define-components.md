A prototype: a component of the library is a definition, one object that says its attributes, its query, what it draws
and what the outputs do with it. `<funnel-chart>`, `<heatmap-chart>`, `<score-card>` and `<measures-explorer>` are
written this way (`src/components/funnel-chart/`...), and a page can add its own. `<measures-explorer>` is now a
composition of components of the page, tied by view values, with no class of its own.

### Added

- `BIComponents.define({ tag, manifest, query, option | figure | element, outputs })`: a component of your own, with a
  tag of your own prefix (`acme-gauge`). What it cannot draw is data, `query.check`, a list of rules
  (`{ if: { measure: 'count>1', by: 'written' }, code: 'several-measures', message: '...' }`) that the page, the
  validator and the validator of the Python package read the same; the components of the library write theirs so. It draws an ECharts option (`option(answer, ctx)`), a key figure
  (`figure: { css, html(figure, ctx) }`) or an element of its own (`element`, a class that extends
  `BIComponents.Component`). Its attributes are checked as those of the library, it is in the manifest and the
  reference, and the outputs write it: a table of its answer in a message, an image of its option in an email and a
  PNG, unless its `outputs` say otherwise. `BIComponents.attributes`: the attributes the components share.
- Two more levels for `BIComponents.define`: `html: { css, render(answer, ctx), actions }`, a component that writes its
  HTML from its answer and the answers of `query.extras(spec, attrs, state)`, its marks wired by the library
  (`data-value` filters the page, `data-set="name" data-to="value"` writes a view value, `data-action` calls one of
  `actions`); and `compose: { css, template(attrs, ctx) }`, a component made of other tags, its HTML laid again over
  the one shown (only what changed is touched) when the view, the options or the filters change.
- View values: an attribute written `$name` or `$name|fallback` reads the value `name` of the view of the page. They
  are written by `<option-filter variable="name">`, `sets="name"` on a `<score-card>` (its measure) or a
  `<leaderboard-table>` (its dimension), and `dashboard.filters.setView(name, value)`; read by `getView()`. With
  `<url-state>`, in the address as `v.<name>=<value>`. They cross a sandbox in `FILTER_SET` and `STATE_SYNC`
  (`view`, next to `options`). A composed
  component (level `compose`) has view values of its own, `<scope>.<name>`, its scope being its `id`, else its tag
  (`measures-explorer`, then `measures-explorer-2`...): two explorers of one page are independent, and the address
  says `v.sales.measure=orders` for `<measures-explorer id="sales">`. `compose.scope: 'page'` keeps the names of a
  template in the view of the page.
- `<leaderboard-table measure by>`: the values of a dimension ranked by a measure, a bar each, the share and the change;
  a click filters the page. `columns`, a sortable `sort-by="$sort|..."`, `search="$search"`, `tools` (Select all,
  Exclude), `sets`. Sent as bars in Teams, Slack and Google Chat.
- `<period-table measure time>`: a column per period, the total and its change, or a row per value of `by`.
- `<active-filters>`: the filters of the page as pills, which turn into an exclusion and back.
- `outputs.svg(answer, ctx, { width, height })` of a definition: the text of an `<svg>`, its image in an email and a
  PNG, for a component that does not draw with ECharts (a map, a chart of another library). Pure: it runs in Node.
- `BIComponents.Component`, the class of the level `element`, asks the query of its definition (`query`, as the outputs
  do), and gives `this.context(answer, spec)` (the `ctx` of the other levels), `this.select(value, event)` (a click
  filters the page, Ctrl / Cmd + click keeps only that value) and `this.stateOf(value)` (`{ checked, excluded }`).
- `images` of `embedDashboard`: the places (an origin or a folder of `https`) a sandboxed frame may show images from,
  such as the tiles of a map: `images: ['https://tile.openstreetmap.org/']`. None by default; each one is a channel out
  of the frame (docs/reference/security-controls.md).
- `bi-components validate --components file.mjs` and `bi-components reference --components file.mjs`: the components
  of a module (its default export, `({ define, attributes, Component }) => ...`) are checked, and printed in the
  reference a model reads, with those of the library.
- An example of components written outside the library (`docs/examples/custom-components/`): a choropleth map and a
  bubble map (d3-geo), a map on OpenStreetMap tiles (Leaflet), a beeswarm (Observable Plot) and bars against targets
  (HTML and CSS), in a page and in a sandboxed frame.
- `<score-card>`: `compact` (€190.5K), `delta` (+€5,951 before +3.2%), `sets`, `selected`, and `sparkline-compare`
  (with named measures, the period compared dashed behind the sparkline).

### Fixed

- The labels of a time axis by `week` crowded ("Jul 6 8"): the ticks of ECharts fell between the weekly points. A
  chart whose periods have a grain (day, week, month, quarter, year) labels a few of its own points, "Jul 6",
  "Jul 2026", "Q3 2026", "2026", as many as its width holds.
- A change that rounds to zero read "0%", or a red "-0%": a key figure (`<score-card>`, a `figure` of your own) says
  "no change"; a cell of `<leaderboard-table>` and `<period-table>` and a `<bi-value>` keep their "0%", without the
  colour of a rise or a fall.
- In `<measures-explorer>`, the grain chosen by the period (days up to two months, then weeks...) stopped following
  the period once drawn: it follows it until the viewer picks one.
- The outputs wrote nothing for a definition of kind `table` or `explore` (`<leaderboard-table>`, `<period-table>`, a
  table of your own): it is now its block (bars in Slack and Teams), or a table of its answer.
- An email with a definition of level `html` or `element` and no image (no `outputs.svg`, no `outputs.block`) failed
  with "No image for <tag>": it is a table of its answer.
- The tabs of the outputs (`bi-components-outputs.js`, a bundle of its own) did not know the components a page defined
  with `BIComponents.define`: they draw them now.
- `layout.css` put the components of the library only in a card: every data component is in one now
  (`[data-component]`, set by the library), those of `BIComponents.define` and `<leaderboard-table>` included.

### Changed: the address and the controls of `<measures-explorer>`

| Before | Now |
|---|---|
| `x.view=dimension&x.dimension=country` | `v.measures-explorer.dimension=country` |
| `x.view=measure&x.measure=orders&x.rows=country` | `v.measures-explorer.detail=measure&v.measures-explorer.measure=orders&v.measures-explorer.rows=country` |
| `x.sort=ratio:asc`, `x.search=...` | `v.measures-explorer.sort=ratio asc`, `v.measures-explorer.search=...` |
| `x.compare=none`, `x.compare=yoy`, `x.grain=month` | `v.measures-explorer.compare=none`, `...compare=yoy`, `...grain=month` |
| `x.exclude=country` (and its values) | `v.exclude=country`, the page's; the filter holds the values kept, as before |
| A switch "Comparing" and a select of the method | One select: "No comparison", then the methods |
| `[data-action="..."]` and `.mx-*` classes in its shadow root | Its parts: `<score-card>`, `<line-chart>`, `<leaderboard-table>`, `<period-table>`, `<active-filters>`, `<option-filter>` |

`measures-explorer` is the scope of an explorer without an `id` (the second one without an id is `measures-explorer-2`);
with `id="sales"`, write `v.sales.measure=orders`. An address with `x.` keys opens the overview, and the console says
which keys to write instead (`x.measure=orders: write v.measures-explorer.measure=orders`).

With `table`, the chart of the explorer draws no line for the period compared, as before (a chart compares with an
engine of named measures only); the key figures, the leaderboards and the table by period do.

### Changed: `<option-filter>` takes `option` or `variable`

`<option-filter>` without `option` was an error "needs a "option" attribute"; it is now "needs one of these
attributes: option, variable". A page that writes `option` does not change.

With `variable`, `default` is what the control shows until the viewer picks a value; it is never written in the view
(an option keeps writing its default). An attribute that reads the value says the same default as its fallback:

| Before | Now |
|---|---|
| `<option-filter variable="grain" default="week">` and `time="$grain"` | `<option-filter variable="grain" default="week">` and `time="$grain\|week"` |

### Changed: `view` in the state of a dashboard

`dashboard.state`, `STATE_SYNC` and `FILTER_SET` carry `view` (`{}` when none), next to `options`; the `contract` does
not change. A Host that compares the keys of the state, or rebuilds `FILTER_SET` with its own keys, adds `view`. A Host
of an older version drops it: the view values of a sandboxed frame then do not survive a reload by the Host. A name of
the view is a word, or a scope and a word (`sales.measure`): a Host that checks the names of `view` as those of
`options` (`\w{1,100}`) drops the values of a composed component.

From this version, a key of another version is never dropped without a word: the frame does not read a `STATE_SYNC`
with a key it does not know, and reports it to the Host as a runtime error; the Host refuses such a `FILTER_SET` the
same way, and `setState({ layout })` or a `state` option with another key throws. The message names the keys
(`STATE_SYNC has "layout", which this version of BI Components does not read: ... Load the same version in both.`).

