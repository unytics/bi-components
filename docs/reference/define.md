# Components of your own: `BIComponents.define`

A component of your own is one object, a definition: its tag, its attributes, its query, how it draws and what the
outputs do with it. It sits next to the components of the library: it shares the filters and the period of the page, a
click on one of its values filters the page, the validator checks its attributes, the [reference a model
reads](generative-ai.md) lists it, and the [outputs](outputs.md) send it. Several components of the library are written
this way (`<funnel-chart>`, `<heatmap-chart>`, `<score-card>`, `<measures-explorer>`). The example
[Components of your own](../examples/custom-components/README.md) has five: two maps of d3-geo, a map on
OpenStreetMap tiles, a beeswarm of Observable Plot, bars in plain HTML.

!!! warning "May change before 2.0"
    This API is new in 1.26.0 and may change in a minor version before 2.0, as the rest of the library: the section of
    each version in the changelog says what to change. Pin the version of the library a component is written for.

``` js
BIComponents.define({
  tag: 'acme-gauge',
  manifest: {
    kind: 'chart',
    summary: 'A measure against its maximum, as a gauge.',
    example: '<acme-gauge measure="nps" max="100"></acme-gauge>',
    requires: [['measure']],
    attributes: { ...BIComponents.attributes.SHAPE_CHART, max: { type: 'integer', description: 'The end of the gauge.' } },
  },
  query: { multi: false },
  option: (answer, ctx) => ({
    series: [{ type: 'gauge', max: Number(ctx.attr('max')) || 100, data: [{ value: answer.rows[0]?.[ctx.spec.measures[0]] }] }],
  }),
});
```

## Load it

A file of components can load before or after the library: a function pushed to `window.BIComponentsReady` runs once
the library is there (at once if it already is), with `window.BIComponents` (`{ define, attributes, Component }`).

``` html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.26.0/dist/bi-components.js" defer></script>
<script src="acme-components.js" defer></script>
```

``` js
// acme-components.js
(window.BIComponentsReady ||= []).push(({ define, attributes, Component }) => {
  define({ tag: 'acme-gauge', /* ... */ });
});
```

In a sandboxed frame, give the file in `resources` of [`embedDashboard`](embed-dashboard.md) (a classic script, which
runs before `bi-components.js`): the same line works there.

## The tag

`tag` is the name of a custom element, lower case words joined by `-`. Outside the library it starts with a prefix of
your own (`acme-gauge`): the first words of the tags of the library (`bar-`, `score-`, `source-`, `bi-`...) are kept for
the tags it may add, and `define` refuses them with a message that says so. A tag is defined once.

## `manifest`

| Key | What |
|---|---|
| `kind` | `chart`, `value`, `table`, `explore` or `filter`: how the outputs and the validator treat it |
| `summary`, `example` | What it shows, in one sentence, and one tag: what a model reads |
| `requires` | Groups of attributes, one of each group required: `[['measure'], ['by']]` |
| `attributes` | `{ name: { type, description, values... } }`, as those of the library. `BIComponents.attributes` holds the ones they share: `SHAPE_QUERY` (table, measure, by, sort-by, limit, format, title, where, date-column), `SHAPE_CHART` (and height), `QUERY` (and time, compare), and each alone (`measures`, `format`, `compare`...) |

## `query`

How its attributes become a query, the same in the page and in the outputs:

- `multi`: several measures (`true`, or a function of the attributes);
- `sort(attrs)`: the default order, `{ sort_by, sort_ascending }`;
- `check(attrs)`: throws what it cannot draw: the page shows the message, the validator reports it;
- `spec(spec, attrs)`: the query, changed (a dimension more, a limit);
- for the level `html`: `extras(spec, attrs, state)`, other queries by name, sent with it (`answer.extras[name]`,
  `null` for one that failed), and `none: true` for a component with no query of its own.

## How it draws: one of five levels

| Level | You write | The library does |
|---|---|---|
| `option(answer, ctx)` | An ECharts option, pure (no DOM) | Loads ECharts, its theme, resizing, states, downloads (CSV, XLSX, PNG), print, the text for screen readers, and the image of the outputs from the same option |
| `figure: { css, html(figure, ctx) }` | The HTML of a key figure | Asks the value, its comparison and its trend, formats them: `figure` is `{ measure, title, value, raw, format, rule, change, trend }` |
| `html: { css, render(answer, ctx), actions }` | HTML from the answer, pure | Asks the query and its extras, shows the states, wires the marks of the HTML (below) |
| `compose: { css, template(attrs, ctx), scope }` | The HTML of other tags | Lays it over what is shown when the attributes, the view, the filters or the period change: the tags that stay keep their chart and their answer. No query of its own |
| `element` | A class that extends `BIComponents.Component` | Asks the query and shows the states; the class writes `generate_html(answer, spec)` in `this.contentElement` and keeps what it built (a map of Leaflet) |

The marks of the level `html` (and of a template of `compose`):

- `data-value="<JSON of a value>"` (and `data-dimension`, else the first of `by`): a click filters the page, Ctrl /
  Cmd + click keeps only that value; Enter or Space on a focused row too;
- `data-set="name" data-to="value"`: a click writes a [view value](components.md#view-values), without `data-to` it
  removes it; on a `<select>` or an `<input>`, its value;
- `data-action="name"`: a click calls `actions[name]({ data, event }, page)`, `page` being
  `{ dashboard, filters, view, query, selection }`.

In the class of the level `element`: `this.context(answer, spec)` (the `ctx` below), `this.select(value, event)` (a
click filters the page) and `this.stateOf(value)` (`{ checked, excluded }`).

## `ctx`

| Name | What |
|---|---|
| `spec`, `by` | The query asked, the first dimension of `by` |
| `attr(name)` | An attribute as written, `null` when absent |
| `label(column)`, `formatOf(column)` | The name of a column for people, its format (`format` of the tag, else the answer's) |
| `format(value, format, { compact })` | A value as text, in the locale of the component |
| `msg(key, params)`, `escape(text)` | A text of the [dictionary](theme.md#the-dictionary), text for HTML |
| `selection`, `selectable(values, { index })` | The values of `by` selected; for `option`, a click on a mark filters on it |
| `colors`, `fade(color, alpha)`, `mix(t, from, to)`, `printing` | The colours of the theme, and whether it is drawn for paper or an image |
| `extras`, `view`, `filters`, `dateRange`, `rowState(dimension, value)`, `numberFormat`, `variationText`, `variableOf(attribute)` | Level `html`: the extra answers, the state of the page, and the helpers of the leaderboards |
| `view`, `page`, `scope`, `options`, `filters`, `dateRange`, `capabilities()` | Level `compose`: its own view values, those of the page, and the capabilities of the engine |

## View values of a composition

The view values a template reads and writes (`$measure|revenue`, `data-set`, `sets`, `<option-filter variable>`) are
its own: kept in the view of the page as `<scope>.<name>`, the scope being the `id` of the element, else its tag
(`measures-explorer`, then `measures-explorer-2`... in the order of the page). Two explorers of one page do not share
their measure, and the address says `v.sales.measure=orders` for `<measures-explorer id="sales">`. `ctx.view` holds
them without the scope, `ctx.page` the whole view. `compose.scope: 'page'` keeps the names of the template in the view
of the page, to share them with other components. The attributes of the element itself are read with the view of the
page, as those of any component: `<measures-explorer measure="$measures|revenue, orders">`.

## `outputs`

What the [outputs](outputs.md) (email, Teams, Slack, Google Chat, XLSX, PNG) do with it. Without it, a chart (level
`option`) is an image of its option in an email and a PNG, and every component a table of its answer in a message.

- `verdicts(attrs, { pass, simplified, refused })`: the verdict per channel, `{ email, teams, slack, google_chat, xlsx, png }`;
- `shape` and `block(answer, ctx)`: what the channels draw themselves (`'horizontal-bars'`: `{ categories, series }`);
- `svg(answer, ctx, { width, height })`: the text of an `<svg>`, its image in the email and the PNG, for a component
  that does not draw with ECharts. Pure: it runs in Node.

## The validator and the reference

``` bash
npx bi-components validate page.html --components acme-components.mjs
npx bi-components reference --components acme-components.mjs
```

The module's default export is `({ define, attributes, Component }) => ...`, the function the page pushes to
`BIComponentsReady`. The validator of the Python package knows the components of the library only: a page with tags of
your own is checked with the command line for now.
