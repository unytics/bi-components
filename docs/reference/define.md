# Components of your own: `BIComponents.define`

A component of your own is one object, a definition: its tag, its attributes, its query, how it draws and what the
outputs do with it. It sits next to the components of the library: it shares the filters and the period of the page, a
click on one of its values filters the page, the validator checks its attributes, the [reference a model
reads](generative-ai.md) lists it, and the [outputs](outputs.md) send it. Several components of the library are written
this way: every data component, from `<bar-chart>` to `<measures-explorer>`. The example
[Components of your own](../examples/code/custom-components.md) has five: two maps of d3-geo, a map on
OpenStreetMap tiles, a beeswarm of Observable Plot, bars in plain HTML. The guide, with or without a bundle of your own:
[Add your own components](../guides/own-components.md).

!!! warning "What may change before 2.0"
    Until 2.0 a minor version may change this API, as the rest of the library: the section of each version in the
    changelog says what to change. Pin the version of the library a component is written for. Two parts are meant to
    stay as they are, and to change only with a new major version from 2.0: the data of a definition (`tag`,
    `manifest`, the data of `query`: `multi`, `breakdownLimit`, `check`), the levels `option` and `html`, and the
    names of `ctx` marked stable below. The rest is experimental, and more likely to change: the levels `figure`,
    `compose` and `element`, `BIComponents.Component`, the functions of `query` (`sort`, `spec`, `extras`),
    `outputs`, and the other names of `ctx`.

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
  query: {
    multi: false,
    check: [{ if: { max: 'not number>0' }, code: 'invalid-value', message: '<acme-gauge>: max is a number above 0: max="100".' }],
  },
  option: (answer, ctx) => ({
    series: [{ type: 'gauge', max: Number(ctx.attr('max')) || 100, data: [{ value: answer.rows[0]?.[ctx.spec.measures[0]] }] }],
  }),
});
```

## The short shape (prototype)

!!! note "Prototype"
    Branch `claude/proto-two-types`: two types instead of five levels. The levels below still work next to it.

``` js
BIComponents.define({
  tag: 'acme-gauge',
  type: 'echarts',
  summary: 'A measure against its maximum, as a gauge.',
  attributes: {
    measure: { required: true },
    max: { type: 'integer', default: 100, description: 'The end of the gauge.' },
  },
  render: ({ value, attrs }) => ({ series: [{ type: 'gauge', max: attrs.max, data: [{ value }] }] }),
});
```

| Key | What |
|---|---|
| `tag` | A prefix of your own: `acme-gauge` |
| `type` | `echarts` or `element` |
| `summary` | What it shows, in one sentence: what a model reads |
| `attributes` | `{ name: { required, type, default, description, values } }`. A name of the library (`measure`, `measures`, `by`, `breakdown-by`, `time`, `compare`, `format`, `title`, `table`, `limit`, `sort-by`, `height`, `colors`...) takes its type, its checks and its role in the query; the keys written change it. `measures` is `measure` with several values. `required: true`, or `required: 'or time'` (by or time). A component with a query also takes `table`, `where`, `date-column`, `title`, `format` and `download` (and `height` for `echarts`, `sort-by` and `limit` with `by`) |
| `render(data, ctx)` | `echarts`: an ECharts option. `element`: HTML (a text or a Node) |
| `check` | What it cannot draw, as rules ([below](#querycheck)) |
| `query` | `false`: no query of its own (an element made of other tags). Else, rarely: `{ sort, spec, extras, breakdownLimit }` |
| `kind`, `example` | Derived: `echarts` is a chart; an `element` is a key figure with one measure, a table with `by` or several measures, an exploration without a query. The example is the tag with its required attributes |
| `css`, `actions` | `element`: its style, the functions of `data-action` |
| `mount(el, ctx)`, `update(el, data, ctx)`, `unmount(el)` | `element`: a library that builds its own DOM (Leaflet, d3): `mount` once, `update` with each answer, `unmount` when it leaves the page |
| `uses`, `scope`, `escape` | `element` with `query: false`: the tags `render` writes, `scope: 'page'` to share its view values, what Escape writes |
| `maps` | `echarts`: `{ name: GeoJSON }`, registered on the ECharts that draws it (the page, the images of the outputs) |
| `outputs`, `describe` | As below |

What `render` gets:

| | `data` | `ctx` |
|---|---|---|
| `echarts` | `attrs` (typed, defaults), `value` (of the one measure), `rows`, `measure`, `measures`, `by` (the names of their columns), `answer` | `format(value)`, `format(value, column)`, `format(value, { compact })`, `label(column)`, `msg`, `escape`, `colors`, `mix`, `selection`, `selected(value)`; a click on a mark named by a value of `by` filters the page (`selectable` to say otherwise), `legend`, `width`, `printing` |
| `element` | the same, and `extras` | the same, `stateOf(value)` (`{ checked, excluded }`), `view`; with `mount`: `attrs`, `select(value, event)` (a click filters the page) |
| `element` of one measure (a key figure) | `attrs`, `value`, `text` (formatted), `comparison` (with `compare`), `trend` (with `sparkline`), `title`, `rule` | the same |
| `element` with `query: false` | `attrs`, `view` (its own), `page`, `filters`, `dateRange`, `options` | `msg`, `escape`, `lang`, `capabilities()` |

The HTML of an `element` is laid over what is shown: the nodes that stay are kept (a `<score-card>` written again
keeps its chart and its answer). Its marks: `data-value` (a click filters the page), `data-set` (a click writes the
view), `data-action`. In a dashboard, the block of JSON holds the data keys (`tag`, `type`, `summary`, `kind`,
`example`, `attributes`, `check`, `query`, `uses`, `scope`) and the script the rest.

## Load it

A file of components can load before or after the library: a function pushed to `window.BIComponentsReady` runs once
the library is there (at once if it already is), with `window.BIComponents` (`{ define, attributes, Component }`).

``` html
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.30.0/dist/bi-components.js" defer></script>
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

Two more places, for two different authors:

- **In the dashboard itself**, as a model writes one in an artifact when no tag of the library fits: its data in a
  block of JSON, what draws it in a script. It runs in a page and in the sandboxed frame of `embedDashboard` (its
  policy allows inline scripts). [Below](#in-the-dashboard-itself).
- **In a bundle of your own**, for the components a company adds to the library for all its dashboards:
  `bi-components bundle` builds one script with the core of the library, the components of the library you choose and
  yours, and its manifest. [A bundle of your own](bundle.md).

## In the dashboard itself

``` html
<script type="application/json" data-bi-definition>
{ "tag": "my-gauge",
  "manifest": { "kind": "chart", "summary": "A measure as a gauge.", "example": "<my-gauge measure=\"nps\"></my-gauge>",
                "requires": [["measure"]],
                "attributes": ["SHAPE_CHART", { "max": { "type": "integer", "description": "The end of the gauge." } }] },
  "query": { "multi": false } }
</script>
<script>
(window.BIComponentsReady ||= []).push(({ define }) => define({
  tag: 'my-gauge',
  option: (answer, ctx) => ({ series: [{ type: 'gauge', data: [{ value: answer.rows[0]?.[ctx.spec.measures[0]] }] }] }),
}));
</script>
<my-gauge measure="nps" max="100"></my-gauge>
```

The block, `<script type="application/json" data-bi-definition>`, holds the data of the definition: `tag`, `manifest`
and the data of `query` (`multi`, `breakdownLimit`, `check`). `manifest.attributes` is an object, or a list of the
names of the groups of `BIComponents.attributes` (`SHAPE_QUERY`, `SHAPE_CHART`, `QUERY`...) and of objects, merged in
order. The script gives the same `tag` and the rest: what draws it, the functions of `query`, `describe`, `outputs`.
The page joins the two by their tag; `define()` refuses a `manifest`, or a key of `query`, written in both.

The validators, in JavaScript and in Python, read the block only, as JSON, and never run the script: the tag is then
checked as any other (its attributes, `requires`, `query.check`), and what `define` would refuse (a tag or a prefix
of the library, a manifest without `summary`, a rule of `check` written wrong) is an `invalid-definition` error. A
script that defines a component with its `manifest` written in the code is refused (`invalid-definition`), with the
form to write instead: the validators would not read it. The outputs made on a server (email, Teams, Slack, Google
Chat, PNG) do not run the script either, and show a table of its data.

The [reference a model reads](generative-ai.md) does not teach this by default: a Host that shows such dashboards adds
it with `componentsReference(manifest, { define: true })`, `engine.reference(define=True)` in Python, or
`bi-components reference --define`.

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
- `check`: what it cannot draw, as data, a list of rules (below): the page shows the message of the first broken,
  the validators (JavaScript and Python) report it, with its `code`;
- `spec(spec, attrs)`: the query, changed (a dimension more, a limit);
- for the level `html`: `extras(spec, attrs, state)`, other queries by name, sent with it (`answer.extras[name]`,
  `null` for one that failed), and `none: true` for a component with no query of its own.

`multi` (a boolean), `breakdownLimit` and `check` are data, written in the block of a dashboard; `sort`, `spec`,
`extras` and a `multi` of the attributes are functions, written in the script.

### `query.check`

``` js
check: [
  { if: { measure: 'count>1', by: 'written' }, code: 'several-measures', message: '<acme-funnel> with by takes one measure.' },
  { if: [{ bins: 'not integer' }, { bins: 'number<2' }], code: 'invalid-value', message: '<acme-hist>: bins is a whole number, 2 or more.' },
  { if: { scheme: 'not matches ^(blues|reds)$', 'scheme-file': 'absent' }, code: 'invalid-value', message: '<acme-map>: scheme "{scheme}" is not blues or reds.' },
]
```

A rule is broken when its `if` holds: an object holds when each of its attributes passes its tests (one test, or a
list of them, all passing), a list of objects when one of them does. The first rule broken is reported: its `code`
(`invalid-value`, `several-measures`, `missing-attribute`...) and its `message`, in which `{name}` of an attribute the
rule tests is its first value as written. The tests of an attribute:

| Test | Passes when |
|---|---|
| `written`, `absent` | the attribute is there (any value, even `""`), or not |
| `count>1`, `count=0`, `count!=2` | the number of its values, separated by commas (absent: 0), compares so |
| `number>0`, `number<=500` | it is a number, and compares so |
| `integer` | it is a whole number |
| `matches <pattern>` | its value matches the regular expression (no flags: JavaScript and Python read it the same) |
| `not <test>` | the test does not pass |

The operators are `=`, `!=`, `<`, `<=`, `>` and `>=`. A rule written wrong is refused by `define`, with what to write.

## How it draws: one of five levels

| Level | You write | The library does |
|---|---|---|
| `option(answer, ctx)` (stable) | An ECharts option, pure (no DOM) | Loads ECharts, its theme, resizing, states, downloads (CSV, XLSX, PNG), print, the text for screen readers, and the image of the outputs from the same option |
| `figure: { css, html(figure, ctx) }` (experimental) | The HTML of a key figure | Asks the value, its comparison and its trend, formats them: `figure` is `{ measure, title, value, raw, format, rule, change, trend }` |
| `html: { css, render(answer, ctx), actions }` (stable) | HTML from the answer, pure | Asks the query and its extras, shows the states, wires the marks of the HTML (below) |
| `compose: { css, template(attrs, ctx), scope }` and `requires` (experimental) | The HTML of other tags, and the list of those tags (`requires: ['score-card', 'line-chart']`) | Lays it over what is shown when the attributes, the view, the filters or the period change: the tags that stay keep their chart and their answer. No query of its own. A tag of `requires` the page has not defined stops it, with a message that names it |
| `element` (experimental) | A class that extends `BIComponents.Component` | Asks the query and shows the states; the class writes `generate_html(answer, spec)` in `this.contentElement` and keeps what it built (a map of Leaflet) |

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

The names marked stable are the ones to rely on; the others may change before 2.0.

| Name | What |
|---|---|
| `spec`, `by` (stable) | The query asked, the first dimension of `by` |
| `attr(name)` (stable) | An attribute as written, `null` when absent |
| `label(column)`, `formatOf(column)` (stable) | The name of a column for people, its format (`format` of the tag, else the answer's) |
| `format(value, format, { compact })` (stable) | A value as text, in the locale of the component |
| `msg(key, params)`, `escape(text)` (stable) | A text of the [dictionary](theme.md#the-dictionary), text for HTML |
| `selection`, `selectable(values, { index })` (stable) | The values of `by` selected; for `option`, a click on a mark filters on it |
| `selectionOf(dimension)`, `legend(values, dimension)` | Level `option`: the values of another dimension selected; a click on an item of the legend filters on it instead of hiding its series |
| `colors`, `color(written, fallback)`, `fade(color, alpha)`, `mix(t, from, to)`, `printing` | The colours of the theme, a colour of an attribute (`var(--name)` read from the page, the fallback in an image), and whether it is drawn for paper or an image |
| `width`, `locale`, `send(type, detail)` | Level `option`: the width of the chart in pixels (600 in an image), the locale of its values, an event from the element |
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

- `verdicts`: the verdict per channel, as data, so that the validator of the Python package reads it too. A key per
  channel (`email`, `teams`, `slack`, `google_chat`, `xlsx`, `png`, and `'*'` for the others), each `'pass'`,
  `{ refused: 'reason' }` or `{ simplified: reason }`, `reason` being a text, a list, or a condition on the attributes:
  `{ if: 'stacked', reason }` (`'!stacked'`: not written; a list: all of them), and `{ drops: ['reference'] }` ("drops
  reference in Teams" when it is written). `{channel}` in a reason is the name of the channel. Without it, the level
  decides: a chart is an image in the email and the PNG and a table in a message, a key figure is one everywhere but in
  a PNG, anything else is drawn by the live page only;
- `problems: [{ needs: 'bin-width', if: 'table', reason }]`: what no static output can draw, an error when the
  condition holds and the attribute needed is absent;
- `shape` and `block(answer, ctx)`: what the channels draw themselves (`'horizontal-bars'`: `{ categories, series }`);
- `svg(answer, ctx, { width, height })`: the text of an `<svg>`, its image in the email and the PNG, for a component
  that does not draw with ECharts. Pure: it runs in Node.

## The validator and the reference

``` bash
npx bi-components validate page.html --components acme-components.mjs
npx bi-components reference --components acme-components.mjs
npx bi-components render page.html --components acme-components.mjs --answers answers.json   # bic-render too
npx bi-components manifest --components acme-components.mjs > acme-components.json
```

The module's default export is `({ define, attributes, Component }) => ...`, the function the page pushes to
`BIComponentsReady`. `--components` can be given several times.

The Python package does not run JavaScript to check a page: it reads what `manifest` writes, a file kept next to the
module (write it again when a definition changes):

``` json
{
  "contract": 2,
  "library_version": "1.30.0",
  "tags": { "acme-gauge": { "kind": "chart", "summary": "...", "example": "...", "requires": [["measure"]], "attributes": {} } },
  "components": {
    "acme-gauge": {
      "level": "option",
      "verdicts": { "email": "pass", "teams": { "simplified": "is written as a table of its data in {channel}" } },
      "shape": null, "block": null, "parts": false, "problems": []
    }
  }
}
```

`tags` holds the entries of the reference, `components` what the outputs do with each (`verdicts` has every channel).
A file of another `contract` is refused, with what to update. The manifest of a [bundle of your own](bundle.md) is
the same file with `builtins`: the components of the library the bundle holds. Give it as `components=`, a path, its
text or the dict:

``` python
Artifact(html).validate(components="acme-components.json")
engine.reference(components="acme-components.json")
create_mcp_server(engine, components="acme-components.json")  # its reference and the validator of save_artifact
Artifact(html).render(engine, rights=None, components=["acme-components.mjs"])  # the renderer loads the module
```

## How the library writes its own

Each data component of the library is one folder, `src/components/<tag>/`, written by hand: `declaration.js` (tag,
level, manifest, query, describe, outputs as data), `index.js` (`drawBuiltin(declaration, { tag, <level> })`: what
draws it, which only the page loads) and, for some, `outputs.js` (`drawOutputs(declaration, { tag, block })`: the
block of the outputs, which only the outputs load). So the validator, the Host and the outputs carry no drawing code. A
folder imports shared helpers only, never another component; `src/components/declarations.js` and
`src/components/index.js` list them, and `bi-components/tags/<tag>` is its `index.js`, for a
[bundle of your own](bundle.md). A file of your own stays one object.
