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
tiles), is an `element`. An `element` that keeps what a library built from one answer to the next (a map of Leaflet)
writes `mount(el, ctx)` once and `update(el, data, ctx)` for each answer, and `unmount(el)`, in place of `render`.

The marks of the HTML of an `element`:

- `data-value="<JSON of a value>"` (and `data-dimension`, else the first of `by`): a click filters the page,
  Ctrl / Cmd + click keeps only that value; Enter or Space on a focused element too;
- `data-set="name" data-to="value"`: a click writes a [view value](components.md#view-values), without `data-to` it
  removes it; on a `<select>` or an `<input>`, its value;
- `data-action="name"`: a click calls `actions[name]({ data, event }, page)` of the definition, `page` being
  `{ dashboard, filters, view, query, selection }`.

## The keys

| Key | |
|---|---|
| `tag` | The name of the element, lower case words joined by `-`, starting with a prefix of your own (`acme-gauge`): the first words of the tags of the library (`bar-`, `score-`, `source-`, `bi-`...) are kept for the library |
| `type` | `'echarts'` or `'element'` |
| `summary` | What it shows, in one sentence: what a model reads |
| `attributes` | Its attributes (below) |
| `render(data, ctx)` | What it draws (above) |
| `example` | One tag, for a model. Without it, the tag and its required attributes with usual values |
| `kind` | How the outputs and the validator treat it: `chart`, `value`, `table`, `explore` or `filter`. Derived: an `echarts` is a `chart`; an `element` with one `measure` a `value`, with `by` or `measures` a `table`, without a query an `explore` |
| `check` | What it cannot draw, as rules (below): the page shows the message of the first broken, the validators report it |
| `query` | `false`: no query of its own (it draws from its attributes, the view, or other tags). Else what changes the query of its attributes: `sort(attrs)` (`{ sort_by, sort_ascending }`), `spec(spec, attrs)` (the query changed: a dimension more, a limit), `extras(spec, attrs, state)` (other queries by name, read in `data.extras`, `null` for one that failed), `breakdownLimit` |
| `css` | `element`: the CSS of its shadow root |
| `actions` | `element`: the functions of `data-action` |
| `mount(el, ctx)`, `update(el, data, ctx)`, `unmount(el)` | `element`: for a library that builds its own DOM. `mount` gets `ctx.attrs` |
| `uses`, `scope`, `escape(attrs, view)` | `element`: the tags its HTML writes (the page says which one it has not loaded), `'page'` to share its view values with the page (below), what Escape writes in its view |
| `maps` | `echarts`: `{ name: GeoJSON }`, registered on ECharts before `render`, in the page and in the images |
| `outputs` | What the outputs do with it (below) |
| `describe` | `echarts`: `{ name: { en, fr }, total, measures(spec, attrs) }`, the name of the chart for screen readers |

A definition written in an earlier shape (`manifest`, `option`, `html`, `figure`, `compose`, `requires`, a class) is
refused, with the form to write instead.

## `attributes`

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

## `data` and `ctx`

`render(data, ctx)` is given the answer, read:

| `data` | |
|---|---|
| `rows` | The rows of the answer, by the names of its columns: `row[measure]`, `row[by]` |
| `measure`, `measures`, `by` | The name of the (first) measure, of every measure, of the first dimension of `by` (or `null`): the columns of `rows` |
| `value`, `text` | The value of the measure in the first row, and as text in its format |
| `attrs` | Its attributes, typed: a number, `true` / `false`, a list (`measures`, `dimensions`), else a text; the `default` when not written |
| `answer`, `extras` | The answer as the engine gave it, the answers of `query.extras` by name |
| `title`, `comparison`, `trend`, `rule` | `element` of one measure (`kind` `value`): the library asks the period compared (`compare`) and the trend (`sparkline`) too. `comparison` is `{ value, text, tone, label, spoken }`, `tone` being `good` or `bad` |

| `ctx` | |
|---|---|
| `format(value)` | A value as text, in the format of the measure; `format(value, 'orders')` in that of a column, `format(value, 'pct')` in a format, `format(value, { compact: true })` |
| `label(column)`, `formatOf(column)` | The name of a column for people, its format |
| `escape(text)`, `msg(key, params)` | Text for HTML, a text of the [dictionary](theme.md#the-dictionary) |
| `attr(name)`, `spec` | An attribute as written (`null` when absent), the query asked |
| `selection`, `selected(value)` | The values of `by` selected in the page |
| `colors`, `color(written, fallback)`, `fade(color, alpha)`, `mix(t, from, to)`, `printing`, `width`, `locale` | The colours of the theme, a colour of an attribute (`var(--name)` read from the page), whether it is drawn for paper or an image, the width in pixels |
| `selectable(values, { index })`, `selectionOf(dimension)`, `legend(values, dimension)`, `send(type, detail)` | `echarts`: what a click on a mark filters, the values of another dimension selected, a legend that filters, an event from the element |
| `stateOf(value, dimension)`, `select(value, event)` | `element`: `{ checked, excluded }` of a value, a click that filters on it |
| `view`, `page`, `filters`, `dateRange`, `options`, `attrs`, `query(spec)`, `capabilities()`, `lang` | `element`: its view values and those of the page, the state of the page, its attributes, an answer of another query (kept while the spec does not change), the capabilities of the engine |

### View values of a composition

The view values the HTML of an element with `query: false` reads and writes (`$measure|revenue`, `data-set`, `sets`,
`<option-filter variable>`) are its own: kept in the view of the page as `<scope>.<name>`, the scope being the `id` of
the element, else its tag (`measures-explorer`, then `measures-explorer-2`...). Two explorers of one page do not share
their measure, and the address says `v.sales.measure=orders` for `<measures-explorer id="sales">`. `ctx.view` holds them
without the scope, `ctx.page` the whole view. `scope: 'page'` keeps them in the view of the page.

## `check`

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
that attribute as written.

| Test | Passes when |
|---|---|
| `written`, `absent` | the attribute is there (any value, even `""`), or not |
| `count>1`, `count=0`, `count!=2` | the number of its values, separated by commas (absent: 0), compares so |
| `number>0`, `number<=500` | it is a number, and compares so |
| `integer` | it is a whole number |
| `matches <pattern>` | its value matches the regular expression (no flags: JavaScript and Python read it the same) |
| `not <test>` | the test does not pass |

## `outputs`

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
script gives the same `tag` and the code: `render`, `css`, `mount`..., the functions of `query`, `outputs`. The page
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

Each data component of the library is one folder, `src/components/<tag>/`: `declaration.js` (the data of its
definition, as above, and `outputs`), `index.js` (`drawBuiltin(declaration, { tag, render })`: what draws it, which
only the page loads) and, for some, `outputs.js` (the block of the outputs, which only the outputs load). So the
validator, the Host and the outputs carry no drawing code. A file of your own stays one object.
