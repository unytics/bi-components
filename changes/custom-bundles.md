A company builds its own bundle: the core of the library, the components of the library it chooses and its own, in
one script, with a manifest that the validator, the reference a model reads, the Host and the outputs read. A model
defines a component of its own in a dashboard when no tag fits: its data in a block of JSON, which the validators
read, and what draws it in a script, which they never run. The page bundle leaves out the texts a model reads:
`dist/bi-components.js` is 140.5 kB compressed (143.8 kB before).

### Added

- `bi-components bundle entry.js -o public/bi/bi-components-acme.js`: a bundle of your own, from an entry that imports
  `bi-components/core`, `bi-components/tags/<tag>` for each component of the library it holds, and its own
  components (`define` of `bi-components/core`). It writes the bundle, its manifest
  `bi-components-acme.manifest.json` (`{ contract, library_version, builtins, tags, components }`) and the files it
  loads from its folder. A composition whose components are not in the bundle, or a tag that is not one of the
  library, fails the build with the imports to add. It needs `esbuild` in your project (an optional peer dependency).
  A bundle without a chart of ECharts never loads `echarts.js`. docs/reference/bundle.md, and the example
  docs/examples/custom-bundle.
- The entries `bi-components/core` and `bi-components/tags/<tag>` of the npm package.
- `--bundle file.manifest.json` of `bi-components validate`, `reference` and `render`; `validateDashboard(html,
  { bundle })`; `bundleManifest(bundle)` of `bi-components/manifest`, for `componentsReference`; `planOutputs`,
  `renderOutputs` and `checkOutputs` of `bi-components/render` take `bundle`. A tag of the library the bundle does not
  hold is an error, `not-in-bundle`, which names the import to add. In Python, `components=` takes the manifest of a
  bundle (its `builtins`) as it takes the file of `bi-components manifest`.
- `embedDashboard(element, { components, bundle })`: the handle validates with the components of the bundle,
  `dashboard.validate(html)`. `createConversation({ bundle })`: the reference in the prompt and the validator of the
  bundle.
- A component a dashboard defines itself: `<script type="application/json" data-bi-definition>` holds its `tag`, its
  `manifest` (its `attributes` an object, or a list of groups of `BIComponents.attributes` such as `"SHAPE_CHART"` and
  objects) and the data of its `query` (`multi`, `breakdownLimit`, `check`); a script gives `define({ tag, option })`,
  what draws it. The page joins the two by tag. The validators, in JavaScript and in Python, read the block only, as
  JSON: its tag and attributes are checked as those of the library, `<my-gauge maxi="5">` is an `unknown-attribute`,
  what `define` would refuse (a tag or a prefix of the library, a rule of `check` written wrong) an error
  `invalid-definition`. A script that defines a component with its `manifest` in the code is refused, with the block to
  write instead. The outputs made on a server show a table of its data.
- `componentsReference(manifest, { define: true })`, `engine.reference(define=True)` in Python and
  `bi-components reference --define`: the reference a model reads ends with how a dashboard defines a component of its
  own, and what it costs in the outputs, for a Host that shows such dashboards. Not by default.
- In a page, `BIComponents.definitions()` and `BIComponents.onDefine(listener)` give the components the page defined
  itself (`define`, a bundle of your own), as written; `BIComponents.builtins()` the tags of the library it holds.
- `bi-components.manifest.json` has `attributes` (the attributes the components share), `builtins` (the components of
  the library) and `define` (that part of the reference): the Python package reads them.

### Fixed

- At load, a card no longer asks its query before `<period-filter>` gives the period of the page: the filters are
  defined before the data components. Two cards with the same query (`<score-card measure="revenue">` with and
  without `target`) no longer send a stale query without a period in the first request.

### Changed: the page bundle has no texts for a model

`dist/bi-components.js` and a bundle of your own leave out the texts of the declarations of the library: the reference
a model reads, the validator, the Host and the outputs keep them, a page draws without them.

| Before | Now |
|---|---|
| `BIComponents.attributes.SHAPE_CHART.title.description` (any shared attribute) in a page | `''`: read them from `attributes` of `dist/bi-components.manifest.json`, or `src/attributes.js` in Node |

A component of your own keeps its texts: only those of the library go.
