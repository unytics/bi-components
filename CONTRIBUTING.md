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

## The grammar

The tags and attributes are what a model reads before it writes a dashboard: every one costs tokens in its prompt, and one more way to get it wrong. So:

- A name that is renamed or removed stays known to the validator (`src/validate.js`), which reports it with what to write instead, as in 1.6.0 and 1.8.0.
- `REFERENCE_BUDGET` in `tests/manifest.test.mjs` measures the size of the reference for a model (`componentsReference()`, `dist/components-reference.txt`). A change that makes it longer raises the budget in the same pull request, and says why.
- `node scripts/grammar_usage.mjs` shows what each tag and attribute costs in the reference, and who writes it: the docs, the recorded answers of the evaluations and the playground. [The analysis of 1.8.0](docs/todo/grammar-reduction.md) used it.

## Releases

Maintainers release by adding a section to `CHANGELOG.md`, then running the **Release** workflow from the Actions tab with the version number; it creates the tag and the GitHub release.
