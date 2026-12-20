Every chart, value and composition of the library is now written with `BIComponents.define`, with nothing a
definition of your own cannot write: `<histogram-chart>`, `<bar-chart-grid>` and `<bi-value>` lost their classes. A
definition of your own gets what they needed, and the reference [Components of your own](https://unytics.io/bi-components/reference/define/)
starts with the essentials, the rest under "Go further".

### Added

- `inline: true` (`element`): a value in a sentence, as `<bi-value>`: no card, no title, no overlay, no download
  button; "…" while it loads, "—" for no value or an error, the message on hover and for screen readers.
- `ctx.query(spec)` in an `echarts` too: its `render` may be `async` and draw other answers.
- `query.answer(spec, attrs, query)`: the answer of a component that takes several queries in a row (the bounds of
  `by`, then the bins of `<histogram-chart bins="20">`), downloaded and described as any answer.
- `click(params, ctx)` (`echarts`): a click on a mark, in place of the filter on its value of `by`; and
  `ctx.filter(dimension, condition)` (both types, and `page.filter` of an action) sets any filter of the page:
  `{ between: [a, b] }` for the bin of a histogram. `ctx.filters` holds the filters of the page.
- An event a tag of its HTML sends (`ctx.send` of an `echarts`) calls the action of that name of an `element`.
- For a composition of other tags (`query: false`), in `ctx`: `dictionary()` (the measures and dimensions it shows,
  with their labels, from its attributes or the engine, and the comparisons of the engine), `comparison(dictionary)`
  and `grain()` (those in force), `period(comparison)` (the period as text) and `forward(...names)` (the attributes
  each part takes, ready for its tag). `<measures-explorer>` is now its layout only.

### Changed: an element that keeps a display another library built writes update alone

`update(el, data, ctx)` replaces `render` in such an element; `el` stays the same while the element is in the page,
so the first call builds what the library keeps and the others change it. `mount` is gone; `unmount(el)` stays, to
free what was built (the next `update` then gets a new `el`).

| Before | After |
|---|---|
| `mount(el, ctx) { el.map = L.map(el); }` and `update(el, data, ctx) { ... }` | `update(el, data, ctx) { el.map ||= L.map(el); ... }` |
| `unmount(el) { el.map.remove(); el.map = null; }` | `unmount(el) { el.map.remove(); }` |
| `render` and `update` both written (`render` ignored) | One of the two: `render` describes the HTML, `update` changes a display another library built |

A definition with `mount` is refused by `define`, the validators and `bi-components`: `mount(el, ctx) is now
update(el, data, ctx) alone: el stays the same from one answer to the next, build on the first call (el.map ||=
L.map(el)); unmount(el) frees what it built.` One with both `render` and `update`: `render describes the HTML, update
changes a display another library built: one of the two.`
