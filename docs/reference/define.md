# Components of your own: `BIComponents.define`

A component of your own is one object, a definition: its tag, its attributes, its query, how it draws and what the
outputs do with it. It sits next to the components of the library: it shares the filters and the period of the page, a
click on one of its values filters the page, the validator checks its attributes, the [reference a model
reads](generative-ai.md) lists it, and the [outputs](outputs.md) send it. Several components of the library are written
this way: every data component, from `<bar-chart>` to `<measures-explorer>`. The example
[Components of your own](../examples/code/custom-components.md) has five: two maps of d3-geo, a map on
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
<script src="https://cdn.jsdelivr.net/npm/bi-components@1.25.0/dist/bi-components.js" defer></script>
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

- **In the dashboard itself**, a `<script>` of its HTML, as a model writes one in an artifact when no tag of the
  library fits. It runs in a page and in the sandboxed frame of `embedDashboard` (its policy allows inline scripts).
  [Below](#in-a-script-of-the-dashboard): what the validator reads of it.
- **In a bundle of your own**, for the components a company adds to the library for all its dashboards:
  `bi-components bundle` builds one script with the core of the library, the components of the library you choose and
  yours, and its manifest. [A bundle of your own](bundle.md).

## In a script of the dashboard

``` html
<script>
(window.BIComponentsReady ||= []).push(({ define, attributes }) => define({
  tag: 'my-gauge',
  manifest: { kind: 'chart', summary: 'A measure as a gauge.', example: '<my-gauge measure="nps"></my-gauge>',
    requires: [['measure']], attributes: { ...attributes.SHAPE_CHART, max: { type: 'integer', description: 'The end.' } } },
  option: (answer, ctx) => ({ series: [{ type: 'gauge', data: [{ value: answer.rows[0]?.[ctx.spec.measures[0]] }] }] }),
}));
</script>
<my-gauge measure="nps" max="100"></my-gauge>
```

Nothing forbids it: a dashboard is code. The validators, in JavaScript and in Python, never run the script: they read
the definition as text (`src/inline_definitions.js`, `_inline.py`).

- What is written as a value is read: strings, numbers, booleans, arrays and objects of them, and the attributes of
  the library (`attributes.SHAPE_CHART`, `...BIComponents.attributes.QUERY`). The tag is then checked as any other:
  its attributes, `requires`, and what `define` would refuse (a tag of the library, a prefix of the library, a
  manifest without `summary`, two levels), as `invalid-definition`.
- `manifest.attributes` computed (a variable, a function, a spread of your own): the tag is known, its attributes are
  not checked (`unread-definition`, a warning).
- `define(definition)` with a variable declared earlier as an object (`const gauge = { ... }`) is read; anything else
  (`define(make())`) is a warning, and its tag an unknown tag.

The reference a model reads ends with this way to write one, and its cost: the outputs made on a server (email,
Teams, Slack, Google Chat, PNG) do not run the script, and show a table of its data. `componentsReference(manifest,
{ define: false })` (`define=False` in Python) leaves that part out.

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
| `compose: { css, template(attrs, ctx), scope }` and `requires` | The HTML of other tags, and the list of those tags (`requires: ['score-card', 'line-chart']`) | Lays it over what is shown when the attributes, the view, the filters or the period change: the tags that stay keep their chart and their answer. No query of its own. A tag of `requires` the page has not defined stops it, with a message that names it |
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
npx bi-components render page.html --components acme-components.mjs    # and bic-render, the same option
npx bi-components manifest --components acme-components.mjs > acme-components.json
```

The module's default export is `({ define, attributes, Component }) => ...`, the function the page pushes to
`BIComponentsReady`. `--components` can be given several times.

The Python package does not run JavaScript to check a page: it reads what `manifest` writes, a file kept next to the
module (write it again when a definition changes):

``` json
{
  "contract": 2,
  "library_version": "1.25.0",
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

Each component of the library is one module, `src/components/<name>.js`, that registers it and imports only shared
helpers, never another component; `src/builtins.js` lists them, and `node scripts/builtins.mjs` writes from it the lists
that import them (`src/components/index.js`, `src/definitions/index.js`, `src/outputs/blocks/index.js`) and one entry
per tag for a [bundle of your own](bundle.md) (`src/tags/<tag>.js`). Its definition is split in files that the
bundles load apart, so that the validator, the Host and the outputs carry no drawing code: the declaration
(`src/definitions/<name>.js`: tag, level, manifest, query, describe, outputs as data), the drawing
(`drawBuiltin(declaration, { tag, <level> })` in the module of the component, which only the page loads), and the block
of the outputs (`drawOutputs(declaration, { tag, block })` in `src/outputs/blocks/<name>.js`). A file of your own stays
one object.
