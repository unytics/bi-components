A prototype: a component of the library is a definition, one object that says its attributes, its query, what it draws
and what the outputs do with it. `<funnel-chart>`, `<heatmap-chart>`, `<score-card>` and `<measures-explorer>` are
written this way (`src/components/funnel_chart.js`...), with the same behaviour, and a page can add its own.

### Added

- `BIComponents.define({ tag, manifest, query, option | figure | element, outputs })`: a component of your own, with a
  tag of your own prefix (`acme-gauge`). It draws an ECharts option (`option(answer, ctx)`), a key figure
  (`figure: { css, html(figure, ctx) }`) or an element of its own (`element`, a class that extends
  `BIComponents.Component`). Its attributes are checked as those of the library, it is in the manifest and the
  reference, and the outputs write it: a table of its answer in a message, an image of its option in an email and a
  PNG, unless its `outputs` say otherwise. `BIComponents.attributes`: the attributes the components share.
