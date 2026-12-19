A company builds its own bundle: the core of the library, the components of the library it chooses and its own, in
one script, with a manifest that the validator, the reference a model reads, the Host and the outputs read. A model
defines a component of its own in a `<script>` of a dashboard when no tag fits: the validators read that definition
without running it. The page bundle leaves out the texts a model reads: `dist/bi-components.js` is 139.0 kB
compressed (143.8 kB before).

### Added

- `bi-components bundle entry.js -o public/bi/bi-components-acme.js`: a bundle of your own, from an entry that imports
  `bi-components/core`, `bi-components/components/<tag>` for each component of the library it holds, and its own
  components (`define` of `bi-components/core`). It writes the bundle, its manifest
  `bi-components-acme.manifest.json` (`{ contract, library_version, builtins, tags, components }`) and the files it
  loads from its folder. A composition whose components are not in the bundle, or a tag that is not one of the
  library, fails the build with the imports to add. It needs `esbuild` in your project (an optional peer dependency).
  A bundle without a chart of ECharts never loads `echarts.js`. docs/reference/bundle.md, and the example
  docs/examples/custom-bundle.
- The entries `bi-components/core` and `bi-components/components/<tag>` of the npm package.
- `--bundle file.manifest.json` of `bi-components validate`, `reference` and `render`; `validateDashboard(html,
  { bundle })`; `bundleManifest(bundle)` of `bi-components/manifest`, for `componentsReference`; `planOutputs`,
  `renderOutputs` and `checkOutputs` of `bi-components/render` take `bundle`. A tag of the library the bundle does not
  hold is an error, `not-in-bundle`, which names the import to add. In Python, `components=` takes the manifest of a
  bundle (its `builtins`) as it takes the file of `bi-components manifest`.
- `embedDashboard(element, { components, bundle })`: the handle validates with the components of the bundle,
  `dashboard.validate(html)`. `createConversation({ bundle })`: the reference in the prompt and the validator of the
  bundle.
- The components a dashboard defines in its own `<script>` (`define({...})` given to `BIComponentsReady`, or
  `BIComponents.define({...})`) are read by the validators, in JavaScript and in Python, without running the script:
  their tags and attributes are checked as those of the library, what `define` would refuse is an error
  (`invalid-definition`), and a definition whose attributes are computed is a warning (`unread-definition`): its tag is
  known, its attributes are not checked. The outputs made on a server show a table of their data.
- The reference a model reads (`componentsReference`, `bi_components_reference`, `Engine.reference`) ends with how to
  define a component of your own in the dashboard, and what it costs in the outputs. `componentsReference(manifest,
  { define: false })`, `define=False` in Python, leaves it out.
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
| In a page, `BIComponents.definitions()` gave each component of the library with its `manifest.summary`, `manifest.example`, the `description` of each attribute, `mistakes` and `outputs` | The tags, levels, queries and attributes are there; `summary`, `example` and each `description` are `''`, `mistakes` and `outputs` undefined. Read them from `bi-components/manifest` (`MANIFEST`) or `dist/bi-components.manifest.json` |
| `BIComponents.attributes.SHAPE_CHART.title.description` (any shared attribute) in a page | `''`: read them from `attributes` of `dist/bi-components.manifest.json`, or `src/attributes.js` in Node |

A component of your own keeps its texts: only those of the library go.

### Changed: a component defined in a script of the dashboard is checked

| Before | Now |
|---|---|
| `<script>define({ tag: 'bar-gauge', ... })</script>` and `<bar-gauge>`: a warning `unknown-tag` | An error `invalid-definition`, the message of `define`: start the tag with a prefix of your own (`acme-gauge`) |
| `<my-gauge maxi="5">`, defined in a script: a warning `unknown-tag` | The tag is known: a warning `unknown-attribute` for `maxi`, an error for a missing required attribute |
| A tag of the library missing from a bundle of your own: drawn nowhere, no word | An error `not-in-bundle` when the validator is given the manifest of the bundle |

### Changed: modules of `src/` a build of your own may import

| Before | Now |
|---|---|
| `src/describe.js` registered every declaration of the library | It describes the definitions known: import `src/definitions/index.js` (or `src/manifest.js`) before it |
| `isChart(tag)`, `isData(tag)`, `blockOf(tag)`, `shapeOf(tag)` of `src/outputs/kinds.js` | They take a node of the document (`scopeDocument(root, { bundle, defined })` gives each its definition) or a tag |
| `src/i18n.js` held `msg`, `setMessages` and every text | `src/i18n_core.js` holds them with the texts of the Host; `src/i18n.js` adds those of the components to the same `MESSAGES` and exports the same names |
