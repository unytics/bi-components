Each data component of the library is now one object in one file, `src/components/<tag>/index.js`: the same object
`BIComponents.define` takes. The build gives each bundle the keys it runs: the Host and the validators the data, the
outputs the data and `outputs.block`, the page the data and what draws. The weights of `bi-components.js`,
`bi-components-host.js` and `bi-components-outputs.js` stay the same (a few hundred bytes less).

### Changed: `bi-components/tags/<tag>` needs `bi-components/core`

The module of a component is its definition only: the classes it is drawn with (ECharts, HTML) are in the core. A
bundle of your own already starts with `import 'bi-components/core'` (`bi-components bundle` requires it); a page that
loads the modules of `src/` itself loads `src/core.js` first.

| Before | After |
|---|---|
| `import 'bi-components/tags/bar-chart';` alone draws `<bar-chart>` | `import 'bi-components/core';` then `import 'bi-components/tags/bar-chart';` |
| `<script type="module" src=".../src/components/index.js">` | `import '.../src/core.js'; import '.../src/components/index.js';` |

### Changed: the entries that read the components are built files

`bi-components/manifest`, `/validate`, `/render`, `/conversation`, `/dashboard-json`, `/a2ui`, `/a2ui/lit`,
`/json-render`, `/json-render/react` and `/markdoc` now point to `dist/lib/` (built by `npm run build`, in the package
on npm), where the components have no drawing code: an application that bundles one gets what it got before, with any
bundler. Their exports are the same. Every other module stays the one of `src/`, so that an application that also
imports `bi-components/core` still shares one registry.

| Before | After |
|---|---|
| `"./manifest": "./src/manifest.js"` (and the others above, from `src/` or `packages/`) | `"./manifest": "./dist/lib/manifest.js"`: from a clone of the repository, run `npm run build` first |

### Changed: `bi-components bundle` needs acorn

The command reads the definitions of the components of the library with acorn, to leave out of the page what only the
outputs draw. Like esbuild, acorn is a dependency of the project that builds the bundle: the library does not install
it. The other commands of the CLI need neither.

| Before | After |
|---|---|
| `npm install --save-dev esbuild` | `npm install --save-dev esbuild acorn` |
