# Contributing

Contributions are welcome: bug reports, examples, connectors, documentation.

## Run the project

There is no build step. Serve the repository and open an example:

```bash
python3 -m http.server 8000
```

Then <http://localhost:8000/docs/examples/sales-dashboard/>.

## Run the tests

```bash
npm test
```

```bash
npm install && npm install --no-save playwright && npx playwright install chromium && npm run test:e2e
```

```bash
npm ci && npm run build && pip install -r docs/examples/server/requirements.txt -r docs/examples/streamlit/requirements.txt httpx jsonschema pytest && python3 -m unittest discover python/tests && python3 -m pytest docs/examples/server docs/examples/streamlit
```

```bash
npm run build && pip install mkdocs-material mkdocs-redirects && mkdocs build --strict && python3 scripts/versioned_library.py site
```

The pages of the site load `src/bi-components.js`: `mkdocs serve` keeps it, so an edit of `src/` shows at once. `mkdocs build` publishes the built files of `dist/` in `assets/bi-components/<hash>/` and points the pages there instead, so that a browser never keeps an old library after a deploy ([`scripts/versioned_library.py`](scripts/versioned_library.py)). A page of the site loads the library with that one script, not with modules of `src/components/`.

The React, Vue and SvelteKit apps of the examples are built with Vite, two per framework (`docs/examples/react-static`, `react-sandbox`, and so on), and the Docusaurus site with Docusaurus, each with its own `package.json`. The site runs one app per framework, at `examples/react-sandbox/`, `examples/vue-static/` and `examples/svelte-static/`, and the Docusaurus site at `examples/docusaurus/` (`--apps`: the check requires them); the browser tests open all of them. The Docusaurus site has no lock file: `npm run build:apps` installs it with `npm install`, and `npm run build:apps -- react vue svelte` (both apps of each framework) leaves it out (then `--apps=react-sandbox,vue-static,svelte-static`). The browser tests of the React, Vue and SvelteKit apps need the example server (the playground's API); the Docusaurus site needs none (`node tests/docusaurus.e2e.mjs`):

```bash
npm run build && npm run build:apps && mkdocs build --strict && python3 scripts/versioned_library.py site --apps
uvicorn server:app --app-dir docs/examples/server --port 8001 &
API_URL=http://127.0.0.1:8001 node tests/apps.e2e.mjs
API_URL=http://127.0.0.1:8001 node tests/svelte.e2e.mjs
```

```bash
npm run build && npx bi-components eval evals/public --answers evals/answers/reference-run --baseline evals/results/reference-run.json
```

The same checks run on every pull request, with the browser tests in Chromium, Firefox and WebKit (`BROWSER=firefox npm run test:e2e`), each in two halves (`SHARD=1/2`), and the [evaluations](https://unytics.io/bi-components/guides/evals/) on the recorded answers: a change of the grammar or of the validator must not make one of them invalid. While you work on a component, `ONLY="data table" npm run test:e2e` runs only the browser tests whose name contains this text.

## Where things are

| Folder | Content |
|---|---|
| `src/` | The library: `dashboard.js` (the `window.dashboard` contract), `connectors/`, `components/` |
| `packages/` | The React and Vue components (`bi-components/react`, `bi-components/vue`): thin wrappers of the tags, plain ES modules. `attributes.d.ts` is written by `npm run build` from the manifest |
| `python/` | The Python package (`pip install bi-components`): the checks and the SQL compiler of `src/connectors/`, ported, and the Streamlit component |
| `docs/` | The documentation site (mkdocs): `index.md`, `components.md`, `guides/` (one page per setup, then topics and reference) and `examples/` |
| `docs/examples/server/` | The example server: the playground and the MCP server in one FastAPI app, with its engines, stores and identity as parts to swap |
| `evals/` | The public set of [evaluations](https://unytics.io/bi-components/guides/evals/): 50 questions on the sample data, the recorded answers and their results |
| `tests/` | Unit tests (`*.test.mjs`), the cases shared with the Python package (`fixtures/`) and browser tests (`e2e/`) |

## Guidelines

- Vanilla ES modules, no build step, no new runtime dependency without discussion.
- A change in behaviour comes with a test, and a line in `CHANGELOG.md`.
- `python/src/bi_components/spec.py` and `sql.py` are ports of `sanitizeSpec`, `restrictFilters` and `src/connectors/sql_compiler.js`. A change to one goes to the other, with a case in `tests/fixtures/`, which both test suites read.
- `python/src/bi_components/validate.py` gives the verdicts of `src/validate.js`, with the rules of the manifest. After a change of the validator, of the manifest or of a recorded answer, run `node scripts/validate-fixture.mjs`: it writes what the JavaScript says in `tests/fixtures/validate_dashboard.json`, and the Python must say the same. A new rule gets a case there.
- Anything that touches the sandboxed frame or the validation of its queries: explain the threat it addresses. See [SECURITY.md](SECURITY.md) for reporting a vulnerability.
- Existing dashboards should keep working. Until 2.0.0 a minor version may break the API, with what to change in `CHANGELOG.md`; from 2.0.0, no breaking change outside a major version.

## Write the docs

<img src="docs/assets/diagrams/doc-levels.svg" width="380" alt="A guide shows the card of an example; the card opens the live app, whose How it works tells what the reader sees, and the README of the example, which tells how it is built. Every option is in the Reference.">

Each fact has one page that owns it; the others link to it in a line.

| Level | Role, in one sentence |
|---|---|
| Get started | Two questions, a diagram, three setups, an example for each. |
| Examples | The gallery: a card per example, then each example with its README. |
| Guides | One mechanism per page: a diagram, when to choose it, three steps, the example that shows it. |
| Reference | Everything one looks up: attributes, options, fields, versions. Tables, no story. |

An example carries its own doc: what it does in the app (a **How it works** panel: a diagram, three sentences, three "Try it", no code), how it is built in its README, read on GitHub and rendered on the site.

### Cards of the examples

A guide shows an example by its card (`docs/examples/_cards/<name>.md`, included with `--8<--`): a screenshot in light and dark, one sentence, "Open live" and "How it is built". The gallery (`docs/examples/README.md`) shows them all. `npm run screenshots` takes the screenshots again from the site (`BASE=http://localhost:8000/` for a local `site/`), at each version.

### Word budgets

Words outside code. `python3 scripts/doc_budget.py` counts them, in the CI (a warning for now).

| Type | Words | Required |
|---|---|---|
| Get started (`budget: get-started`) | ≤ 300 | the diagram of the setups, code that runs |
| Guide (`budget: guide`) | ≤ 800 | ≥ 1 diagram, ≤ 4 code blocks of ≤ 15 lines, the card of an example |
| How it works, in an app (`<template id="how-it-works">`) | ≤ 150 | 1 diagram, 3 "Try it", no code |
| README of an example (`docs/examples/*/README.md`) | ≤ 700 | a diagram of the files and the flow, "Run it" in 3 commands |
| Reference | free | tables |

A guide reads: one sentence, what it is; the diagram; **Choose it when**, two lines, with "otherwise, see..."; the card of the example; three numbered steps, each a code block; a "Who checks what" table when there is a security boundary; **Go further**, a "To | See" table.

### Diagrams

Hand-written SVG, one file per diagram in `docs/assets/diagrams/`, drawn for a phone (380 wide): the same drawing serves the computer. Each file carries the kit (`kit.css`, copied in by `node scripts/diagrams.mjs`), so it works inline in a page, as an image in a README on GitHub and in the apps of the examples, in light and dark.

| Class | For |
|---|---|
| `dg-box` | a piece that is neither yours nor untrusted: the engine, a client |
| `dg-yours` | what you write and run: your page, your server |
| `dg-untrusted` | what you do not trust: a dashboard written by a model or a user (dashed) |
| `dg-zone` | a group of pieces, around them (dotted) |
| `dg-arrow` (`dg-back`: the answer, in cyan), `dg-head` | arrows and their heads, in `<marker>`s whose id starts with the name of the file |
| `dg-title`, `dg-note`, `dg-label`, `dg-warn` | text: a name, a note, the label of a cyan arrow, of an untrusted part |
| `dg-pill`, `dg-bar` | a tag on a box, the bars of a chart |

In a page, a diagram goes inside a `<figure>`, which keeps Markdown off it:

```markdown
<figure class="dg-figure">
--8<-- "docs/assets/diagrams/sandbox.svg"
</figure>
```

In a README: `![What it shows](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)`. No blank line in a diagram, no script; `tests/diagrams.test.mjs` checks them. A chain of three boxes can stay a `.flow` (`docs/stylesheets/extra.css`).

## The grammar

The tags and attributes are what a model reads before it writes a dashboard: every one costs tokens in its prompt, and one more way to get it wrong. So:

- A name that is renamed or removed stays known to the validator (`src/validate.js`), which reports it with what to write instead, as in 1.6.0 and 1.8.0.
- `REFERENCE_BUDGET` in `tests/manifest.test.mjs` measures the size of the reference for a model (`componentsReference()`, `dist/components-reference.txt`). A change that makes it longer raises the budget in the same pull request, and says why.
- `node scripts/grammar_usage.mjs` shows what each tag and attribute costs in the reference, and who writes it: the docs, the recorded answers of the evaluations and the playground. [The analysis of 1.8.0](docs/todo/grammar-reduction.md) used it.

## Releases

Maintainers release by adding a section to `CHANGELOG.md`, then running the **Release** workflow from the Actions tab with the version number; it creates the tag and the GitHub release.
