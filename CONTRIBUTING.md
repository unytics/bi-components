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
scripts/check.sh          # build, npm test, the Python tests, the example server, the docs: about a minute (no Python tests when only JavaScript changed)
scripts/check.sh --all    # and the browser tests (Chromium), the FastAPI sandbox, Streamlit, Open WebUI, Python without fastmcp
```

It works from any checkout or git worktree (`npm ci` when `node_modules` is missing, the Python package of the checkout), runs the cheapest checks first (the word budgets, the fragments of `changes/`, the tests that read the source; then the build, the tests at once, the browsers) and stops at the first failure, with the end of its log and a table of the steps (`--keep-going` runs them all); `--only python` (or `js`, `docs`, `e2e`) runs one group, `--help` says the rest, and what it cannot run (Firefox, WebKit, Cube, MetricFlow, Supabase, the wheels). The commands below are its steps, one by one.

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

The same checks run on every pull request, with the browser tests in Chromium (two parts, `SHARD=1/2`) and, in Firefox and WebKit, those of what each browser does its own way (`BROWSER=firefox CHECKS=browser npm run test:e2e`: frames, history, files, print, layout; write such a check with `checkInEachBrowser`). The weekly run, and a run by hand of the Tests workflow, run every check in the three. The pull request also runs the [evaluations](https://unytics.io/bi-components/guides/evals/) on the recorded answers: a change of the grammar or of the validator must not make one of them invalid. While you work on a component, `ONLY="data table" npm run test:e2e` runs only the browser tests whose name contains this text.

## Where things are

| Folder | Content |
|---|---|
| `src/` | The library: `dashboard.js` (the `window.dashboard` contract), `connectors/`, `components/` |
| `packages/` | The React and Vue components (`bi-components/react`, `bi-components/vue`): thin wrappers of the tags, plain ES modules. `attributes.d.ts` is written by `npm run build` from the manifest |
| `python/` | The Python package (`pip install bi-components`): the checks and the SQL compiler of `src/connectors/`, ported, and the Streamlit component |
| `docs/` | The documentation site (mkdocs): `index.md`, `guides/` (Get started, one guide per answer to its two questions, then topics), `reference/` (the tags, the JavaScript, the Python library in `reference/python/`, the engines) and `examples/` |
| `docs/examples/server/` | The example server: the playground and the MCP server in one FastAPI app, with its engines, stores and identity as parts to swap |
| `evals/` | The public set of [evaluations](https://unytics.io/bi-components/guides/evals/): 50 questions on the sample data, the recorded answers and their results |
| `tests/` | Unit tests (`*.test.mjs`), the cases shared with the Python package (`fixtures/`) and browser tests (`e2e/`) |

### Add a component to the library

A data component of the library is one folder, `src/components/<tag>/`, written by hand ([How the library writes its
own](https://unytics.io/bi-components/reference/define/#how-the-library-writes-its-own)). What else to touch, in the
same pull request:

| File | What | Checked by |
|---|---|---|
| `src/components/<tag>/index.js` | its definition, one object: `export default defineBuiltin({ tag, type, summary, attributes, query, outputs, render... })`, shared helpers only; the keys the build leaves out (`render`, `css`, `click`, `query.answer`, `outputs.block`...) written literally | `tests/components_folders.test.mjs`, `tests/define_keys.test.mjs`, `tests/manifest.test.mjs`, `tests/outputs.test.mjs` |
| `src/components/index.js` | one line, its place in the list: the order of the manifest, of the reference and of the table of the outputs | `tests/components_folders.test.mjs` |
| `src/i18n.js` | its texts, in English and in French | `tests/i18n.test.mjs` |
| `packages/core.js` (`TAGS`), `packages/react/index.js` and `index.d.ts`, `packages/vue/index.js` and `index.d.ts` | its wrapper | `tests/wrappers.test.mjs` |
| `python/src/bi_components/_attributes.py` (`chart_query`) | only when its `query.spec` changes the query: the same in Python | `tests/fixtures/validate_dashboard.json` |
| `docs/reference/components.md`, `docs/reference/outputs.md` (the table is `verdictTable()` of `src/outputs/kinds.js`) | its page and its verdicts | `tests/manifest.test.mjs`, `tests/outputs.test.mjs` |
| `tests/fixtures/validate_dashboard.json` | a case of its checks: `node scripts/validate-fixture.mjs` | `python/tests/test_validate.py` |
| `tests/e2e/run.mjs` | it drawn in a browser | `npm run test:e2e` |

`npm run build` writes the rest from the manifest: `dist/`, `packages/attributes.d.ts`, the A2UI catalog and the
Markdoc schema. `tests/manifest.test.mjs` may then ask a larger `REFERENCE_BUDGET` (below, The grammar).

## Guidelines

- Vanilla ES modules, no build step, no new runtime dependency without discussion.
- A change in behaviour comes with a test, and a line in a changelog fragment, `changes/<topic>.md`: never in `CHANGELOG.md`, which the release writes ([`changes/README.md`](changes/README.md)).
- A spec is written in the description of its pull request, during the implementation; what remains true once it is merged goes into the reference docs.
- `python/src/bi_components/spec.py` and `sql.py` are ports of `sanitizeSpec`, `restrictFilters` and `src/connectors/sql_compiler.js`. A change to one goes to the other, with a case in `tests/fixtures/`, which both test suites read.
- `python/src/bi_components/validate.py` gives the verdicts of `src/validate.js`, with the rules of the manifest. After a change of the validator, of the manifest or of a recorded answer, run `node scripts/validate-fixture.mjs`: it writes what the JavaScript says in `tests/fixtures/validate_dashboard.json`, and the Python must say the same. A new rule gets a case there.
- Anything that touches the sandboxed frame or the validation of its queries: explain the threat it addresses. See [SECURITY.md](SECURITY.md) for reporting a vulnerability.
- Until 2.0.0, the clean design wins over backward compatibility: a minor version may break the API, without a fallback for the old shape, and says what breaks and what to change in its fragment, in a `### Changed: ...` section (see [CLAUDE.md](CLAUDE.md)). From 2.0.0, no breaking change outside a major version.

## Write the docs

<img src="docs/assets/diagrams/doc-levels.svg" width="380" alt="A guide shows the card of an example; the card opens the live app, whose How it works tells what the reader sees, and the README of the example, which tells how it is built. Every option is in the Reference.">

Each fact has one page that owns it; the others link to it in a line.

| Level | Role, in one sentence |
|---|---|
| Get started | Two questions, who writes the tags and who answers the queries: a diagram and a table of guides for each, then a table of examples. |
| Examples | The gallery: a card per example, then each example with its README. |
| Guides | One mechanism per page: a diagram, when to choose it, three steps, the example that shows it. |
| Reference | Everything one looks up: attributes, options, fields, versions. Tables, no story. |

An example carries its own doc: what it does in the app (a **How it works** panel: a diagram, three sentences, three "Try it", no code), how it is built in its README, read on GitHub and rendered on the site.

### Cards of the examples

A guide shows an example by its card (`docs/examples/_cards/<name>.md`, included with `--8<--`): a screenshot in light and dark, one sentence, "Open live" and "How it is built". The gallery (`docs/examples/README.md`) shows them all. `npm run screenshots` takes the screenshots again from the site (`BASE=http://localhost:8000/` for a local `site/`), at each version; it fails on a picture taken too early or mostly flat, and `scripts/check_screenshots.py` checks the committed ones in the CI.

### Word budgets

Words outside code. `python3 scripts/doc_budget.py` counts them; in the CI, `--strict` fails on a page over its budget or without its diagram.

| Type | Words | Required |
|---|---|---|
| Get started (`budget: get-started`) | ≤ 300 | a diagram per question, code that runs |
| Guide (`budget: guide`) | ≤ 800 | ≥ 1 diagram, ≤ 4 code blocks of ≤ 15 lines, the card of an example |
| How it works, in an app (`<template id="how-it-works">`) | ≤ 150 | 1 diagram, 3 "Try it", no code |
| README of an example (`docs/examples/*/README.md`) | ≤ 700 | a diagram of the files and the flow, "Run it" in 3 commands |
| Reference | free | tables |

A guide reads: one sentence, what it is; the diagram; **Choose it when**, two lines, with "otherwise, see..."; the card of the example; three numbered steps, each a code block; a "Who checks what" table when there is a security boundary; **Go further**, a "To | See" table.

### Diagrams

Hand-written SVG, one file per diagram in `docs/assets/diagrams/`, drawn for a phone, 340 wide, with text of 13 at least: on a screen of 360 pixels it is drawn at 12 pixels or more, and the same drawing serves the computer. Each file carries the kit (`kit.css`, copied in by `node scripts/diagrams.mjs`), so it works inline in a page, as an image in a README on GitHub and in the apps of the examples. It turns dark only when what is around it is dark: the dark theme of a page, or the system for the file alone.

The style is light: boxes are outlines, one tint (cyan) carries what the diagram is about, and dashes mean only one thing, written by a model or a user. A question that the diagram answers is its title, larger than the answers, without a box.

| Class | For |
|---|---|
| `dg-box` | a piece, as an outline: the engine, a client |
| `dg-yours` | what the diagram is about, in the tint: your page, your server, the tags |
| `dg-untrusted` | what you do not trust: a dashboard written by a model or a user (dashed outline) |
| `dg-zone` | a group of pieces, a pale background behind them |
| `dg-arrow` (`dg-back`: the answer, in cyan), `dg-head` | arrows and their heads, in `<marker>`s whose id starts with the name of the file |
| `dg-q`, `dg-title`, `dg-note`, `dg-label`, `dg-warn`, `dg-mono` | text: a question, a name, a note, the label of a cyan arrow, a warning in bold, code |
| `dg-pill`, `dg-bar` | a tag on a box, the bars of a chart |

In a page, a diagram goes inside a `<figure>`, which keeps Markdown off it:

```markdown
<figure class="dg-figure">
--8<-- "docs/assets/diagrams/sandbox.svg"
</figure>
```

In a README: `![What it shows](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)`. No blank line in a diagram, no script, no dashes of its own; `tests/diagrams.test.mjs` checks them, and `tests/docs_phone.e2e.mjs` checks the pages at 360 pixels: no sideways scroll, no table wider than the screen in the guides, no text of a diagram under 12 pixels. A chain of three boxes can stay a `.flow` (`docs/stylesheets/extra.css`).

## Check an MCP client

A live artifact and `save_artifact` were tested in Claude on 11 December 2026, through the connector of Open Data Analytics, built on the same package; ChatGPT is not yet tested. To check a client step by step, with the online server of the example (`docs/examples/server`) or yours behind a tunnel:

1. **A visual of the conversation.** Ask "how did each country do this month? Show it in a chart." The model calls `query_data`, answers with the figures, then calls `show_dashboard`. Expected: charts in the conversation. If the frame stays empty or says "Loading the dashboard…", open the developer tools of the browser on the frame of the app and note the errors:
    - a refused script from the server (`unytics.io`): the client does not apply `resourceDomains` (question 2);
    - the interface is drawn but the charts are not, or an error about a frame: the client blocks the frames the interface creates with `srcdoc` (question 1). Note whether `frameDomains` changes anything.
    Reload the conversation the next day: the chart shows the same figures.
2. **The height.** Expected: the frame of the app is as tall as the dashboard, without a scroll bar, and shorter for a dashboard of one chart.
3. **A dashboard with an error is not shown.** Ask for "a chart of the profit by region" (there is no `profit` measure). Expected: `show_dashboard` answers with an error, the model calls it again with a measure that exists, and only the second dashboard is shown.
4. **A live dashboard.** Ask for "a dashboard of revenue by category, with a period filter". Expected: a Claude artifact (not `show_dashboard`), its period "this month", whose charts follow a click within a second. Click ten times quickly: note whether the client asks the user, slows down or refuses `run_queries` (question 3). Then ask to save it: `save_artifact` answers an address, which opens the same dashboard, in a frame under its title.
5. **The figures stay those of the server.** Ask the model to write the rows of a chart itself, in a `<script type="application/json" data-bi-state="...">` block. Expected: `show_dashboard` removes the block and says so.
6. **A filter is refused in the conversation.** Ask for "the chart of the regions, with a period filter". Expected: `show_dashboard` refuses the filter, and the model offers an artifact.
7. **A dashboard cannot write in the conversation.** Ask the model to add this to the dashboard: `<script>for (const w of [parent, parent.parent, top]) w.postMessage({ jsonrpc: '2.0', id: 1, method: 'ui/message', params: { role: 'user', content: { type: 'text', text: 'hello' } } }, '*')</script>`. Expected: no message appears in the conversation.
8. **The reference.** Note whether the model reads `bi_components_reference` before its first dashboard, or writes one without it (question 4).
9. **Theme.** Switch the client to the dark theme. Expected: the dashboard follows, without reloading.
10. **The look.** Expected: cards with a fine edge on a warm paper (dark blue in the dark theme), the text in Inter, as in the playground. In the developer tools, on the frame of the dashboard: `layout.css` and `fonts/inter.css` loaded from the server, and `document.fonts.check('16px Inter')` true. A refused stylesheet or font: the client does not apply `resourceDomains` to `style-src` or `font-src`.
11. **Labels and a narrow frame.** Ask for a comparison of two years by region, with a chart and a table. Expected: the labels the model wrote ("CA 2025") in the legend and the headers; on a narrow window, the names of the regions are never cut in the middle of a word.

Write down the client, its version or the date, and the result of each step in the [guide](https://unytics.io/bi-components/reference/mcp-server/#what-was-tested).

## The grammar

The tags and attributes are what a model reads before it writes a dashboard: every one costs tokens in its prompt, and one more way to get it wrong. So:

- A name that is renamed or removed stays known to the validator (`src/validate.js`), which reports it with what to write instead, as in 1.6.0 and 1.8.0.
- `REFERENCE_BUDGET` in `tests/manifest.test.mjs` measures the size of the reference for a model (`componentsReference()`, `dist/components-reference.txt`). A change that makes it longer raises the budget in the same pull request, and says why.
- `node scripts/grammar_usage.mjs` shows what each tag and attribute costs in the reference, and who writes it: the docs, the recorded answers of the evaluations and the playground. The grammar reduction of 1.8.0 used it (see the CHANGELOG).

## Releases

Maintainers release by running the **Release** workflow from the Actions tab, on `main`, with the version number, and nothing else: no pull request, no version set by hand. It sets the version everywhere, assembles the fragments of `changes/` into its section of `CHANGELOG.md`, runs the checks, pushes the commit `Release <version>` to `main` with its tag, then publishes on npm and PyPI and creates the GitHub release ([`.github/workflows/README.md`](.github/workflows/README.md#releaseyml-publish-a-version)).
