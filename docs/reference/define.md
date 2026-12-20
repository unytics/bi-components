# Components of your own: `BIComponents.define`

A component of your own is one object, a definition: its tag, its type, a sentence that says what it shows, its
attributes and a function that draws it. It sits next to the components of the library: it shares the filters and the
period of the page, a click on one of its values filters the page, the validator checks its attributes, the
[reference a model reads](generative-ai.md) lists it, and the [outputs](outputs.md) send it. The tutorial, from a first
component to a bundle for a whole company: [Add your own components](../guides/own-components.md).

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

!!! warning "May change before 2.0"
    Until 2.0 a minor version may change this API, as the rest of the library: the section of each version in the
    changelog says what to change. Pin the version of the library a component is written for.

## Two types

| `type` | `render(data, ctx)` returns | The library does, without a line of yours |
|---|---|---|
| `echarts` | An [ECharts option](https://echarts.apache.org/en/option.html): a gauge, a sankey, a radar, a map of your GeoJSON (`maps`)... Pure: no DOM | Asks the query, loads ECharts and its theme, resizes, shows the states (loading, empty, error), filters the page on a click on a mark named by a value of `by`, downloads (CSV, XLSX, PNG), prints, describes the chart to screen readers, and draws the same option as an image in an email or a PNG and as a table in Slack and Teams |
| `element` | HTML: a text, or a Node (SVG of d3, a plot of Observable Plot...) | Asks the query, shows the states, downloads (CSV, XLSX), prints, lays the new HTML over the old one (what stays keeps its focus and its state) and wires the marks below: a click on `data-value` filters the page |

What ECharts does not draw, or what is not a chart (a table in a house style, bars in HTML, a key figure, a map of
tiles), is an `element`. One rule: **`render` describes the HTML; `update` changes a display another library built**
(a map of Leaflet, [below](#update-and-unmount)).

## The essentials

| Key | |
|---|---|
| `tag` | The name of the element, lower case words joined by `-`, starting with a prefix of your own (`acme-gauge`): the first words of the tags of the library (`bar-`, `score-`, `source-`, `bi-`...) are kept for the library |
| `type` | `'echarts'` or `'element'` |
| `summary` | What it shows, in one sentence: what a model reads |
| `attributes` | Its attributes ([below](#attributes)) |
| `render(data, ctx)` | What it draws (above) |
| `css` | `element`: the CSS of its shadow root |

### `attributes`

``` js
attributes: {
  measure: { required: true },                  // an attribute of the library: its type, its description, its mistakes
  by: { required: 'or time' },                  // by or time, one of them
  compare: { only: null },                      // the library's, one key removed
  max: { type: 'integer', default: 100, description: 'The end of the gauge.' },
  scheme: { type: 'text', values: ['blues', 'reds'], default: 'blues', description: 'The colours.' },
}
```

A name of the library takes its attribute as the library's components have it, with the keys written over it (`null`
removes one): `table`, `measure`, `measures` (several measures, `measure="revenue, orders"`), `by`, `breakdown-by`,
`breakdown-limit`, `sort-by`, `limit`, `format`, `title`, `where`, `date-column`, `time`, `compare`, `height`,
`download`, `colors`, `labels`, `stacked`, `reference`, `axis`, `tooltip`, `annotations`, `repeat-by`,
`compare-label`, `variation`, `good`, `sparkline`, `sparkline-compare`, `delta`, `compact`. Written with a `type`, it
is replaced. Any other name has a `type` (`text`, `integer`, `number`, `boolean`, `measure`, `dimension`...) and a
`description`; `values` lists its values; `default` is what `render` reads when it is not written.

A component that asks a query takes `table`, `where`, `date-column`, `title`, `format` and `download` without writing
them, `height` for `echarts`, `sort-by` and `limit` with `by`. `false` leaves one out: `download: false`.

`required: true` makes it required; `required: 'or time'`, one of the two.

### `data` and `ctx`

`render(data, ctx)` is given the answer of the query its attributes make, read:

| `data` | |
|---|---|
| `rows` | The rows of the answer, by the names of its columns: `row[measure]`, `row[by]` |
| `measure`, `measures`, `by` | The name of the (first) measure, of every measure, of the first dimension of `by` (or `null`): the columns of `rows` |
| `value`, `text` | The value of the measure in the first row, and as text in its format |
| `attrs` | Its attributes, typed: a number, `true` / `false`, a list (`measures`, `dimensions`), else a text; the `default` when not written |
| `title`, `comparison`, `trend`, `rule` | `element` of one measure (`kind` `value`): the library asks the period compared (`compare`) and the trend (`sparkline`) too. `comparison` is `{ value, text, tone, label, spoken }`, `tone` being `good` or `bad` |

| `ctx` | |
|---|---|
| `format(value)` | A value as text, in the format of the measure; `format(value, 'orders')` in that of a column, `format(value, 'pct')` in a format, `format(value, { compact: true })` |
| `label(column)` | The name of a column for people |
| `escape(text)` | Text for HTML: what an `element` writes, a tooltip of ECharts |
| `msg(key, params)` | A text of the [dictionary](theme.md#the-dictionary), in the language of the component |
| `colors` | `{ palette, text, background, primary, accent, success, error }` of the theme |

The rest of `ctx` is [further down](#the-rest-of-ctx).

### The marks of the HTML

The HTML of an `element` says what a click does:

- `data-value="<JSON of a value>"` (and `data-dimension`, else the first of `by`): a click filters the page,
  Ctrl / Cmd + click keeps only that value; Enter or Space on a focused element too;
- `data-set="name" data-to="value"`: a click writes a [view value](components.md#view-values), without `data-to` it
  removes it; on a `<select>` or an `<input>`, its value.

## Go further

### `update` and `unmount`

``` js
async update(el, { rows, measure, by }, ctx) {
  if (!el.map) {                                       // the first answer: the map, kept in el
    const L = await import('./leaflet.js');
    el.map = L.map(el);
  }
  // ...the layers of this answer
},
unmount(el) {                                          // optional: it frees what update built
  el.map.remove();
},
```

`update(el, data, ctx)` replaces `render` in an `element` that keeps a display another library built from one answer to
the next. `el` stays the same while the element is in the page: the first call builds, the others change what was
built. `unmount(el)`, optional, is called when the element leaves the page, to free something; the next `update` gets
a new `el`. Calls never overlap: each waits for the one before. An earlier `mount(el, ctx)` is refused: write `update`
and build on its first call.

### Other answers: `ctx.query`

`ctx.query(spec)` asks another query and resolves with its answer, in both types; `render` is then `async`. The answer
is kept while the spec does not change: a new drawing that asks the same spec gets it without a query. An
`echarts` whose `render` waits for other answers prints the option drawn on the screen, and is drawn by the outputs
only through `outputs` (they ask each query once, from the attributes).

`query.answer(spec, attrs, query)` asks the answer of the component itself when it takes several queries in a row:
`<histogram-chart bins="20">` reads the bounds of `by`, then asks the bins of a width read from them. It returns the
answer `data` reads, downloaded and described as any other; `query(spec)` asks one.

### `actions`, `click` and `ctx.filter`

- `data-action="name"` on an element of the HTML: a click calls `actions[name]({ data, event }, page)`, `data` being
  the `data-*` of the element and `page` `{ dashboard, filters, view, query, selection, filter }`. An event `name`
  that a tag of its HTML sends (`ctx.send` of an `echarts`) calls it too, `data` being its detail.
- `click(params, ctx)`, `echarts`: a click on a mark, in place of the filter on its value of `by`; `params` are those
  of ECharts.
- `ctx.filter(dimension, condition)`, both types, and `page.filter`: sets a filter of the page, in its usual shapes:
  a value, a list of values, `{ between: [a, b] }`, `{ gte: a }`...; `null` removes it. `ctx.filters` holds the
  filters of the page. A bar of `<histogram-chart>` filters its range:

``` js
click({ value: [start, end] }, ctx) {
  ctx.filter(ctx.by, { between: [start, end] });
},
```

### `inline`

`inline: true`, `element`: a value in a sentence, as `<bi-value>`. What `render` returns sits in the text: no card, no
title, no overlay, no download button. While it loads it shows "…"; for no value or an error a "—", the message on
hover and for screen readers. Its query, its filters and `data-value` work as for any element.

### A composition of other tags

`query: false`: no query of its own, it writes other tags from its attributes and the view (`<measures-explorer>`).
`uses` lists the tags it writes: the page says which one it has not loaded. `ctx` gives it what such a layout needs:

| `ctx` | |
|---|---|
| `await dictionary()` | The measures and dimensions it shows, with their labels: those of its `measure` and `by`, else those the engine declares; and the comparisons the engine takes. `{ table, measures, dimensions, comparisons: [{ name, label }], label(name) }` |
| `comparison(dictionary)` | The comparison in force: the view value `compare` (an `<option-filter variable="compare">`), else its `compare` (without a value, the option of the page); `null` for none |
| `grain()` | The grain of time in force: the view value `grain`, else its `time`, else one that suits the period |
| `period(comparison)` | The period of the page as text, and the one compared with: `{ text, previous }` |
| `forward(...names)` | The attributes each part takes, ready for its tag: `table`, `where`, `date-column`, `param-*` as written, and the names given: `` `<line-chart ${ctx.forward('format')} measure="revenue">` `` |

#### View values of a composition

The view values the HTML of an element with `query: false` reads and writes (`$measure|revenue`, `data-set`, `sets`,
`<option-filter variable>`) are its own: kept in the view of the page as `<scope>.<name>`, the scope being the `id` of
the element, else its tag (`measures-explorer`, then `measures-explorer-2`...). Two explorers of one page do not share
their measure, and the address says `v.sales.measure=orders` for `<measures-explorer id="sales">`. `ctx.view` holds them
without the scope, `ctx.page` the whole view. `scope: 'page'` keeps them in the view of the page; `escape(attrs, view)`
returns the view values Escape writes.

### The other keys

| Key | |
|---|---|
| `example` | One tag, for a model. Without it, the tag and its required attributes with usual values |
| `kind` | How the outputs and the validator treat it: `chart`, `value`, `table`, `explore` or `filter`. Derived: an `echarts` is a `chart`; an `element` with one `measure` a `value`, with `by` or `measures` a `table`, without a query an `explore` |
| `query` | `false`, or what changes the query of its attributes: `sort(attrs)` (`{ sort_by, sort_ascending }`), `spec(spec, attrs)` (the query changed: a dimension more, a limit), `extras(spec, attrs, state)` (other queries by name, read in `data.extras`, `null` for one that failed), `answer(spec, attrs, query)` (above), `breakdownLimit` |
| `check` | What it cannot draw, as rules ([below](#check)) |
| `maps` | `echarts`: `{ name: GeoJSON }`, registered on ECharts before `render`, in the page and in the images |
| `describe` | `echarts`: `{ name: { en, fr }, total, measures(spec, attrs) }`, the name of the chart for screen readers |
| `outputs` | What the outputs do with it ([below](#outputs)) |

A definition written in an earlier shape (`manifest`, `option`, `html`, `figure`, `compose`, `requires`, `mount`, a
class) is refused, with the form to write instead.

### The rest of `ctx`

| `ctx` | |
|---|---|
| `formatOf(column)`, `attr(name)`, `spec` | The format of a column, an attribute as written (`null` when absent), the query asked |
| `selection`, `selected(value)` | The values of `by` selected in the page |
| `color(written, fallback)`, `fade(color, alpha)`, `mix(t, from, to)`, `printing`, `width`, `locale` | A colour of an attribute (`var(--name)` read from the page), colours computed from those of the theme, whether it is drawn for paper or an image, the width in pixels |
| `query(spec)`, `filter(dimension, condition)`, `filters` | Another answer, a filter it sets, the filters of the page ([above](#actions-click-and-ctxfilter)) |
| `selectable(values, { index })`, `selectionOf(dimension)`, `legend(values, dimension)`, `send(type, detail)` | `echarts`: what a click on a mark filters, the values of another dimension selected, a legend that filters, an event from the element |
| `stateOf(value, dimension)`, `select(value, event)` | `element`: `{ checked, excluded }` of a value, a click that filters on it |
| `view`, `page`, `dateRange`, `options`, `attrs`, `capabilities()`, `lang` | `element`: its view values and those of the page, the state of the page, its attributes, the capabilities of the engine |
| `answer`, `extras` (in `data`) | The answer as the engine gave it, the answers of `query.extras` by name |

### `check`

``` js
check: [
  { if: { measure: 'count>1', by: 'written' }, code: 'several-measures', message: '<acme-funnel> with by takes one measure.' },
  { if: [{ bins: 'not integer' }, { bins: 'number<2' }], code: 'invalid-value', message: '<acme-hist>: bins is a whole number, 2 or more.' },
  { if: { scheme: 'not matches ^(blues|reds)$' }, code: 'invalid-value', message: '<acme-map>: scheme "{scheme}" is not blues or reds.' },
]
```

A rule is broken when its `if` holds: an object holds when each of its attributes passes its tests (one test, or a list
of them, all passing), a list of objects when one of them does. The first rule broken is reported: its `code`
(`invalid-value`, `several-measures`, `missing-attribute`...) and its `message`, in which `{name}` is the first value of
that attribute as written. The page shows it in the component, the validators report it.

| Test | Passes when |
|---|---|
| `written`, `absent` | the attribute is there (any value, even `""`), or not |
| `count>1`, `count=0`, `count!=2` | the number of its values, separated by commas (absent: 0), compares so |
| `number>0`, `number<=500` | it is a number, and compares so |
| `integer` | it is a whole number |
| `matches <pattern>` | its value matches the regular expression (no flags: JavaScript and Python read it the same) |
| `not <test>` | the test does not pass |

### `outputs`

What the [outputs](outputs.md) (email, Teams, Slack, Google Chat, XLSX, PNG) do with it. Without it, an `echarts` is
an image of its option in an email and a PNG and a table of its data in a message; an `element` of one measure is a key
figure everywhere but in a PNG; any other `element` is drawn by the live page only.

- `verdicts`: the verdict per channel, as data, so that the validator of the Python package reads it too. A key per
  channel (`email`, `teams`, `slack`, `google_chat`, `xlsx`, `png`, and `'*'` for the others), each `'pass'`,
  `{ refused: 'reason' }` or `{ simplified: reason }`, `reason` being a text, a list, or a condition on the attributes:
  `{ if: 'stacked', reason }` (`'!stacked'`: not written; a list: all of them), and `{ drops: ['reference'] }`.
  `{channel}` in a reason is the name of the channel;
- `svg(answer, ctx, { width, height })`: the text of an `<svg>`, its image in the email and the PNG, for an `element`.
  Pure: it runs in Node;
- `shape` and `block(answer, ctx)`: what the channels draw themselves (`'horizontal-bars'`: `{ categories, series }`);
- `problems: [{ needs: 'bin-width', if: 'table', reason }]`: what no static output can draw, an error when the
  condition holds and the attribute needed is absent.

## Where it is defined

- **In a file of your own**, loaded by the page after the library or before it: a function pushed to
  `window.BIComponentsReady` runs once the library is there, with `window.BIComponents` (`{ define }`). See
  [the tutorial](../guides/own-components.md#part-1-your-first-component).
- **In a bundle of your own**, for the components a company adds for all its dashboards: one script with the core of
  the library, the components of the library you choose and yours, and its manifest. [A bundle of your own](bundle.md).
- **In the dashboard itself**, as a model writes one when no tag of the library fits. [Below](#in-the-dashboard-itself).

## In the dashboard itself

``` html
<script type="application/json" data-bi-definition>
{ "tag": "my-gauge", "type": "echarts", "summary": "A measure against its maximum, as a gauge.",
  "attributes": { "measure": { "required": true }, "max": { "type": "integer", "default": 100, "description": "The end of the gauge." } } }
</script>
<script>
(window.BIComponentsReady ||= []).push(({ define }) => define({
  tag: 'my-gauge',
  render: ({ value, attrs }) => ({ series: [{ type: 'gauge', max: attrs.max, data: [{ value }] }] }),
}));
</script>
<my-gauge measure="nps" max="100"></my-gauge>
```

The block, `<script type="application/json" data-bi-definition>`, holds the data of the definition: `tag`, `type`,
`kind`, `summary`, `example`, `attributes`, `check`, `query` (`false`, or `breakdownLimit`), `uses`, `scope`. The
script gives the same `tag` and the code: `render`, `css`, `update`..., the functions of `query`, `outputs`. The page
joins the two by their tag; `define()` refuses a key written in both.

The validators, in JavaScript and in Python, read the block only, as JSON, and never run the script: the tag is then
checked as any other, and what `define` would refuse (a tag of the library, a definition without `summary`, a rule of
`check` written wrong, an earlier shape) is an `invalid-definition` error. A script that writes the data of a component in
its code (its `summary`) is refused (`invalid-definition`), with the block to write: the validators would not read it. The outputs made on
a server do not run the script either, and show a table of its data.

The [reference a model reads](generative-ai.md) does not teach this by default: a Host that shows such dashboards adds
it with `componentsReference(manifest, { define: true })`, `engine.reference(define=True)` in Python, or
`bi-components reference --define`.

## The validator and the reference

``` bash
npx bi-components validate page.html --components acme-components.mjs
npx bi-components reference --components acme-components.mjs
npx bi-components render page.html --components acme-components.mjs --answers answers.json   # bic-render too
npx bi-components manifest --components acme-components.mjs > acme-components.json
```

The module's default export is `({ define }) => ...`, the function the page pushes to `BIComponentsReady`.
`--components` can be given several times.

The Python package does not run JavaScript to check a page: it reads what `manifest` writes, a file kept next to the
module (write it again when a definition changes):

``` json
{
  "contract": 2,
  "library_version": "1.30.0",
  "tags": { "acme-gauge": { "kind": "chart", "summary": "...", "example": "...", "requires": [["measure"]], "attributes": {} } },
  "components": {
    "acme-gauge": {
      "type": "echarts",
      "verdicts": { "email": "pass", "teams": { "simplified": "is written as a table of its data in {channel}" } },
      "shape": null, "block": null, "parts": false, "problems": []
    }
  }
}
```

`tags` holds the entries of the reference, `components` what the outputs do with each. A file of another `contract` is
refused, with what to update. The manifest of a [bundle of your own](bundle.md) is the same file with `builtins`: the
components of the library the bundle holds. Give it as `components=`, a path, its text or the dict:

``` python
Artifact(html).validate(components="acme-components.json")
engine.reference(components="acme-components.json")
create_mcp_server(engine, components="acme-components.json")  # its reference and the validator of save_artifact
Artifact(html).render(engine, rights=None, components=["acme-components.mjs"])  # the renderer loads the module
```

## How the library writes its own

Each data component of the library is one object, the one `define` takes, in one file:
`src/components/<tag>/index.js`, `export default defineBuiltin({ tag, type, summary, attributes, query, outputs,
render, ... })`. Two keys are the library's only: `element` (a class: the tables) and `pageCheck(spec, attrs)` (what
its drawing cannot draw, checked by the page before the query). The build gives each bundle the keys it runs
(`bin/define_keys.mjs`): the Host and the validators the data, the outputs the data and `outputs.block`, the page the
data and what draws. So the validator, the Host and the outputs carry no drawing code, and neither do the entries of
the package an application bundles (`bi-components/manifest`, `/validate`, `/render`...: `dist/lib/`). A key the build
leaves out is written on the object itself, on its `query` or its `outputs`, never through a spread or a computed
name there: the build fails on those, with the line.

Every chart, value, table and composition of the library is written so. The tables (`<data-table>`, `<table-columns>`,
`<tables-list>`) give a class of the library as `element`. The filters
(`<period-filter>`, `<value-filter>`, `<option-filter>`), `<tab-group>` and `<bi-markdown>` are not data components: they
ask no answer to draw, and stay classes of the library.
