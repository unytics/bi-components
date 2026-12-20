A component of your own is now one flat object with two types: `echarts`, whose `render` returns an ECharts option,
and `element`, whose `render` returns HTML. The five levels, `manifest`, `BIComponents.attributes` and
`BIComponents.Component` are gone. Every component of the library is written this way, and the guide
[Add your own components](https://unytics.io/bi-components/guides/own-components/) is now a tutorial: a first
component, then how to give it to every dashboard of a company, with or without a bundle.

### Added

- `type: 'echarts'` takes `maps: { name: GeoJSON }`, registered on ECharts before `render` in the page and in the
  images of the outputs: a choropleth of your own shapes in a few lines (`<my-choropleth-map>` of the example
  Components of your own, now drawn by ECharts).
- `render(data, ctx)` gets the answer read: `data.rows` by the names of the columns, `data.measure`, `data.measures`,
  `data.by`, `data.value` and `data.text` (the measure in the first row), `data.attrs` (typed, with their `default`).
  An `element` of one measure also gets `data.comparison`, `data.trend` and `data.title`, as a key figure.
- `kind`, `example`, `table`, `where`, `title`, `format`, `download` (and `height`, `sort-by`, `limit`) are derived when
  not written; an attribute of the library is written by its name: `measure: { required: true }`.
- The example Components of your own has `<my-gauge>`, a gauge of ECharts in one short file.

### Changed: a definition has a type and its data at the top

| Before | After |
|---|---|
| `manifest: { kind, summary, example, requires, attributes }` | `summary`, `attributes` at the top; `kind` and `example` derived, written to override |
| `requires: [['measure'], ['by', 'time']]` | `attributes: { measure: { required: true }, by: { required: 'or time' } }` |
| `attributes: { ...BIComponents.attributes.SHAPE_QUERY, max: {...} }` | `attributes: { measure: {}, by: {}, max: {...} }`: a name of the library takes its attribute, `null` removes one of its keys (`compare: { only: null }`) |
| `query: { multi: true }` | `attributes: { measures: {} }` |
| `query: { check: [...] }` | `check: [...]` |
| `query: { none: true }` | `query: false` |
| `option: (answer, ctx) => option` | `type: 'echarts', render: (data, ctx) => option` |
| `html: { css, render(answer, ctx), actions }` | `type: 'element', css, render(data, ctx), actions` |
| `figure: { css, html(figure, ctx) }` | `type: 'element', render(data, ctx)` with one `measure`: `data.value`, `data.text`, `data.comparison`, `data.trend` |
| `compose: { css, template(attrs, ctx), scope }`, `requires: ['score-card']` | `type: 'element', query: false, render(data, ctx), scope`, `uses: ['score-card']` |
| `element: class extends BIComponents.Component` | `type: 'element', update(el, data, ctx)`, and `unmount(el)` to free what it built |
| `({ define, attributes, Component }) => ...`, `import { define, attributes, Component } from 'bi-components/core'` | `({ define }) => ...`, `import { define } from 'bi-components/core'` |
| `"components": { "acme-gauge": { "level": "option", ... } }` in the file of `bi-components manifest` and of a bundle | `"type": "echarts"`: write the file again, build the bundle again |

A definition in the earlier shape is refused by `define`, by the validators (`invalid-definition`, for a block
`<script type="application/json" data-bi-definition>`) and by `bi-components`, with the form to write. The messages:

- `manifest is not written any more: kind, summary, example and attributes go at the top of the definition, and requires is required: true on an attribute: { tag, type: 'echarts', summary, attributes: { measure: { required: true } }, render }.`
- `option(answer, ctx) is now type: 'echarts' with render(data, ctx), which returns the option.`
- `html: { render, css, actions } is now type: 'element' with render(data, ctx), css and actions at the top.`
- `figure: { html, css } is now type: 'element' with render(data, ctx): one measure gets data.value, data.text, data.comparison.`
- `compose: { template, css } is now type: 'element', query: false, render(data, ctx) and uses: the tags it writes.`
- `element (a class) is now type: 'element' with update(el, data, ctx), and unmount(el) to free what it built.`
- `requires is now uses: the tags render writes.`, `query.multi is now attributes: { measures: {} } for several measures.`, `query.check is now check, at the top.`, `query: { none: true } is now query: false.`
- Without a type: `type is 'echarts' (render returns an ECharts option) or 'element' (render returns HTML), not undefined.`
- `BIComponents.attributes` and `BIComponents.Component` throw when read: `BIComponents.attributes was removed: a definition names the attributes of the library it takes, attributes: { measure: { required: true }, by: {} }`.
- A manifest of components or of a bundle written by an earlier version: `<acme-gauge> has level, written by an earlier version (type now): write the file again with bi-components manifest --components file.mjs` (Python), `build it again with this version` (JavaScript).

The block of a component a dashboard defines itself holds the same data: `{"tag": "my-gauge", "type": "echarts",
"summary": "...", "attributes": {"measure": {"required": true}}}`, and its script `define({ tag: 'my-gauge', render })`.
