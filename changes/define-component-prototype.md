A prototype: a component of the library is a definition, one object that says its attributes, its query, what it draws
and what the outputs do with it. `<funnel-chart>`, `<heatmap-chart>`, `<score-card>` and `<measures-explorer>` are
written this way (`src/components/funnel_chart.js`...), and a page can add its own. `<measures-explorer>` is now a
composition of components of the page, tied by view values, with no class of its own.

### Added

- `BIComponents.define({ tag, manifest, query, option | figure | element, outputs })`: a component of your own, with a
  tag of your own prefix (`acme-gauge`). It draws an ECharts option (`option(answer, ctx)`), a key figure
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
  (`view`, next to `options`).
- `<leaderboard-table measure by>`: the values of a dimension ranked by a measure, a bar each, the share and the change;
  a click filters the page. `columns`, a sortable `sort-by="$sort|..."`, `search="$search"`, `tools` (Select all,
  Exclude), `sets`. Sent as bars in Teams, Slack and Google Chat.
- `<period-table measure time>`: a column per period, the total and its change, or a row per value of `by`.
- `<active-filters>`: the filters of the page as pills, which turn into an exclusion and back.
- `<score-card>`: `compact` (€190.5K), `delta` (+€5,951 before +3.2%), `sets`, `selected`, and `sparkline-compare`
  (with named measures, the period compared dashed behind the sparkline).

### Changed: the address and the controls of `<measures-explorer>`

| Before | Now |
|---|---|
| `x.view=dimension&x.dimension=country` | `v.dimension=country` |
| `x.view=measure&x.measure=orders&x.rows=country` | `v.detail=measure&v.measure=orders&v.rows=country` |
| `x.sort=ratio:asc`, `x.search=...` | `v.sort=ratio asc`, `v.search=...` |
| `x.compare=none`, `x.compare=yoy`, `x.grain=month` | `v.compare=none`, `v.compare=yoy`, `v.grain=month` |
| `x.exclude=country` (and its values) | `v.exclude=country`; the filter holds the values kept, as before |
| A switch "Comparing" and a select of the method | One select: "No comparison", then the methods |
| `[data-action="..."]` and `.mx-*` classes in its shadow root | Its parts: `<score-card>`, `<line-chart>`, `<leaderboard-table>`, `<period-table>`, `<active-filters>`, `<option-filter>` |

An address with `x.` keys opens the overview: write `v.` keys. The view values are those of the page: two explorers
of one page share them.

### Changed: `<option-filter>` takes `option` or `variable`

`<option-filter>` without `option` was an error "needs a "option" attribute"; it is now "needs one of these
attributes: option, variable". A page that writes `option` does not change.

### Changed: `view` in the state of a dashboard

`dashboard.state`, `STATE_SYNC` and `FILTER_SET` carry `view` (`{}` when none), next to `options`; the `contract` does
not change. A Host that compares the keys of the state, or rebuilds `FILTER_SET` with its own keys, adds `view`. A Host
of an older version drops it: the view values of a sandboxed frame then do not survive a reload by the Host.

