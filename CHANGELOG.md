# Changelog

The API is still settling: until 2.0.0, a minor version (1.x.0) may change it, and its section says what to change. Pin a version for a page that must not change. From 2.0.0, versions will follow [semantic versioning](https://semver.org/): only a new major version breaks an existing dashboard or integration.

## Unreleased

### Added

- A live demo of `<source-supabase>` on a real Supabase project: [examples/supabase](https://unytics.io/bi-components/examples/supabase/). Two read-only accounts, Store North and Store South, and one dashboard; Postgres row-level security reads the store from `app_metadata` in the JWT. The page signs in with `fetch` and calls Supabase directly. `docs/examples/supabase/demo.sql` makes the data (800 days up to today, no duplicate on a rerun). The workflow `supabase-demo.yml` installs it, creates the accounts with the Auth admin API, runs the audit and a live check every week (row-level security, `anon` refused, unknown measures, SQL and injections refused, sign-ups off, the conformance suite). See [The live demo](https://unytics.io/bi-components/guides/supabase/#the-live-demo).

### Changed

- `<source-supabase>` sends `Authorization: Bearer` only with the user's JWT. Without one, the `apikey` alone gives `anon`: the publishable key (`sb_publishable_...`) is not a JWT. It refuses a secret key (`sb_secret_...` or a legacy `service_role` JWT) in `anon-key`. The guide documents the new keys.
- `sql/supabase/install.sql` enables row-level security on `bi.tables`, `bi.dimensions`, `bi.measures` and `bi.params`, with a policy that lets `authenticated` read them: Supabase's Security Advisor flags a table of an exposed schema without it.

### Fixed

- A component whose render throws no longer makes the page loop. Seen in a Docusaurus site whose Babel compiled `dist/bi-components.js` again: the score cards failed with "Cannot read properties of undefined (reading 'values')", and the page froze, drawing them again and again. The attributes a component writes on itself (`data-state`) were taken for changes made by the page. The component now shows its error once and renders again only when its attributes, the filters or its language change; a JavaScript error (a `TypeError`...) is logged once in the console; a component whose renders still fail 10 times in 2 s stops until a quiet moment. The other components keep working.
- The components work when a bundler compiles `dist/` again with Babel in loose mode (Docusaurus, Create React App, an old Webpack): every component failed there with "Cannot read properties of undefined (reading 'values')", because `[...map]` became `[].concat(map)`. A browser test renders a page with the files compiled that way.

### Documentation

- Fixed: the sizes in *Install and versions*, the browsers in *Security model* (Chromium, Firefox and WebKit), `<scatter-chart>` in *Generative AI*, and other outdated lines: versions in *Many apps, one engine*, the count of tags, the Cube Docker file, the engines of the playground, an unpinned address in *Supabase*. The documentation build fails on a link to a missing anchor.
- Removed: the example CopilotKit chat and its online version. Its code is in the history of the repository, [at commit a3ae74e](https://github.com/unytics/bi-components/tree/a3ae74e01396863857332eb1ab08666f6255873b/docs/examples/copilotkit). Its addresses redirect to the chat on the AI SDK. The [Generative AI](https://unytics.io/bi-components/guides/generative-ai/#json-instead-of-html) guide shows the same tool on CopilotKit in ten lines.
- Removed: the online versions of the Streamlit playground and of Cube through your backend, two services that showed an example a second time. Their code stays in the repository and in the CI, to run on your machine. The page of Cube through your backend is now a section of the [Cube example](https://unytics.io/bi-components/examples/cube/#through-your-backend), "Cube: from the browser, or through your backend". Their addresses redirect to the playground and to the Cube example.
- Merged: the examples GitHub stars and Conference proposals, now one example, [Data from any API](https://unytics.io/bi-components/examples/conference-proposals/): JSON APIs read by the page, without an engine, so without certified measures or rights per viewer, for public or demo data. The page of GitHub stars redirects to its section.
- Changed: the [Docusaurus example](https://unytics.io/bi-components/examples/docusaurus-site/) has no lock file: `npm install` takes the latest versions its `package.json` allows (`~` on Docusaurus: patches only), as a new site does. The tests build it only when it or the library changes, and every week; the site publishes it on every deploy.
- Changed: the React, Vue and Svelte apps are split in two, one folder each for the two ways an app shows a dashboard: static (`docs/examples/react-static`...) and sandbox (`docs/examples/react-sandbox`...). Each folder is a complete app to copy. The site runs one of them: the [React sandbox app](https://unytics.io/bi-components/examples/react-sandbox/), where the menu of viewers shows the server applying their rights, and the static [Vue](https://unytics.io/bi-components/examples/vue-static/) and [Svelte](https://unytics.io/bi-components/examples/svelte-static/) apps. Each page links both sources, and the tests open all six. The former addresses (`examples/react/`, `examples/vue/`, `examples/svelte/`, `examples/svelte/sandbox/`) redirect to the app the site runs.
- Changed: the [sales dashboard](https://unytics.io/bi-components/examples/sales-dashboard/) and the [dashboard on a FastAPI backend](https://unytics.io/bi-components/examples/fastapi-direct/) link two sources each, static and sandbox. The new sandbox sources (`docs/examples/sales-dashboard-sandbox`, `docs/examples/fastapi-sandbox`) show a dashboard in a frame with no network: the same `dashboard.html` as the static page, its queries run by DuckDB-WASM in the Host; the one of the React, Vue and Svelte sandbox apps, its queries sent by the Host to the FastAPI server. The site runs the static versions, at the same addresses; the tests open all four.

## 1.10.0 (2026-12-09)

Dashboards answered by more engines, and a look of our own. Cube from the browser and in Python, the dbt Semantic Layer, Supabase, and a layer that every connector shares; views written by a model, checked and run by your server, opt-in; `<metrics-explorer>`, `<tab-group>` and `layout.css`; the tags as Markdoc tags. No attribute published in 1.9.0 is removed, but read **Breaking** before you update: the default look changes, and a sandboxed frame gets `layout.css`. Answers of the MetricFlow engine change for some comparisons: see **Changed**.

### Breaking

- A new default look: palette with one accent (`--bic-accent`), fine rules, tabular figures, 44 px targets, a visible focus, radius `.25rem`, gap `1rem`, left-aligned score cards, defaults with `light-dark()` in `@layer bic`. A theme file of yours still wins. See [Theme, formats, language](https://unytics.io/bi-components/guides/customization/).
- The `--bic-*` variables no longer fall back to the variables of daisyUI (`--color-base-100`, `--color-primary`...). A page with daisyUI maps them in five lines (`src/theme.css`).
- `embedDashboard` loads `layout.css` into every frame, from the folder of `bi-components.js`, before `resources`; the policy of the frame lists it. A Host that lays out dashboards itself passes `layout: false`. See [Layout](https://unytics.io/bi-components/guides/layout/).
- `bi-components mcp`: `DASHBOARD_RESOURCES` and `DASHBOARD_CSS` are empty (they were daisyUI, Tailwind and a flex column); its prompt names `bic-row` and `<tab-group>`.

### Added

- `<source-cube url token token-url>`: a static page asks Cube's REST API itself. A token from `token-url` (`{"token": ...}`, `{"access_token": ...}` or text) is refreshed before it expires and on 401 or 403; `headers` and `params` properties. `bi-components/cube` exports the pure mapping (`toCubeQueries`, `fromCubeResults`, `cubeModel`) and the network around it (`createCubeEngine`, `createCubeConnector`). React and Vue: `SourceCube`. In a sandbox, the Host asks Cube for the frame with `createCubeEngine`: the frame keeps `connect-src 'none'` and never sees a token. See [Cube](https://unytics.io/bi-components/guides/cube/).
- Python: `bi_components.cube.cube_engine(url, api_secret=...)`, Cube answering the components with the same arguments and answers as the measures and MetricFlow engines (comparisons, histograms, params, named queries, row-level security, a signed security context per request), no dependency; `cube_token(api_secret, security_context)`, a short token for a page that calls Cube itself.
- Python: `bi_components.dbt_semantic_layer.dbt_semantic_layer_engine`, the dbt Semantic Layer answering the components through dbt Labs' `dbt-sl-sdk` (`pip install "bi-components[dbt]"`): an allowlist of metrics, saved queries as named queries, the rights of the viewer and every `where` written on the server, capabilities with `granularities`. No browser connector, on purpose. Not yet checked on a real dbt Cloud account. See [The dbt Semantic Layer](https://unytics.io/bi-components/guides/dbt-semantic-layer/).
- `<source-supabase>`: a Supabase project answers the dashboard from the browser, with the session of the signed-in user; row-level security decides the rows. `bi-components/supabase` exports the engine and the connector; React and Vue: `SourceSupabase` (`client` prop). `sql/supabase/install.sql` installs `bi.bi_query(spec jsonb)`, `bi.bi_capabilities()` and the `bi.tables`, `bi.dimensions`, `bi.measures` and `bi.params` definitions; `bi-components check-supabase --db-url ...` audits row-level security, views, functions and grants. See [Supabase](https://unytics.io/bi-components/guides/supabase/).
- The layer of the engines: `bi-components/engine-layer` (`planQueries`, `composeAnswer`, `answerQuery`) and `bi_components.engine_layer` (`plan_queries`, `compose_answer`, `answer_query`). A connector for another semantic layer translates simple queries; the layer adds comparisons, weeks a year before, histograms, the order, the limit and `meta`. Cube, MetricFlow and the dbt Semantic Layer use it. See [Write a connector for your engine](https://unytics.io/bi-components/guides/engines/).
- Comparison methods declared by the engine: `compare="..."` and `period_comparison_method` accept any method the engine lists in `capabilities.comparisons`. `bi-components/comparisons` and `bi_components.comparisons` give the period before for each method, in JavaScript and Python, on one shared fixture. A new method, `yoy_364`: 364 days before, the same weekday (Cube declares it). See [the contract](https://unytics.io/bi-components/guides/contract/).
- Views written by a model, opt-in: with an engine that declares `views` in its capabilities (`{dialect, tables, max_views}`), a sandboxed dashboard may hold a `<source-view>`, one SELECT on the tables you allow. The server checks it on its syntax tree, signs it, applies the rights of the viewer to each table it reads, and runs it; the frame only sends `table="name"`, and `embedDashboard` leaves the `<source-view>` out of the frame. Python: `bi_components.views` (`ViewRegistry`, `views_engine`, `check_view`, `extract_views`, `ViewError`; DuckDB, needs sqlglot), `Conversation(..., views=registry)` and `answer["views"]`; JavaScript: `extractViews`. The answer schema has `meta.certified` and `meta.view`, and a component whose answer has `meta.certified: false` shows an "Exploratory" badge (parts `badges`, `badge`). New validator codes: `view-name`, `view-too-long`, `view-limit`, `view-date-column`, `view-syntax`, `view-not-select`, `view-table`, `view-table-function`, `view-function`. See [Views written by the model](https://unytics.io/bi-components/guides/sandbox/#views-written-by-the-model).
- `<metrics-explorer>`: every measure by every dimension in one tag, inspired by the Explore dashboards of [Rill](https://www.rilldata.com) (no code of Rill). An overview with a key figure per measure, the selected measure over time, and a leaderboard per dimension; the table of a dimension; a measure over time. Click to include, Ctrl / Cmd + click to keep one value, exclude from a pill; comparison, method and grain in a toolbar; the view in the address with a `<url-state>`. Works with named measures and with `table`, on every connector. React and Vue: `MetricsExplorer`.
- `<tab-group>`: tabs over `<section>`s, named by their first heading; keys, print (every tab shows), `::part(tablist)`, `::part(tab)`. In the manifest, the validators, the reference and the React and Vue wrappers (`TabGroup`).
- `layout.css` (`dist/layout.css`, `bi-components/layout.css`, in the Python package): the page around the components, in `@layer bic` with `:where()`, light, dark and print, with the classes `bic-row` and `bic-dashboard`. `embedDashboard` option `layout` (default `true`). New variables `--bic-muted`, `--bic-ground`, `--bic-accent`, and `::part()` on charts, tables and score cards. See [Layout](https://unytics.io/bi-components/guides/layout/).
- `bi-components/markdoc`: the tags as [Markdoc](https://markdoc.dev) tags, with the same names and attributes (`{% bar-chart measure="revenue" by="country" horizontal=true /%}`). `markdocConfig()` gives the config, written from the manifest; `validateMarkdoc(source, { measures, setup })` runs Markdoc's checks, then the validator, each problem with its line. `bi-components/markdoc/schema.json` (also `dist/bi-components.markdoc.json`). `@markdoc/markdoc` is an optional peer dependency. See [Generative UI catalogs](https://unytics.io/bi-components/guides/generative-ui-catalogs/).
- Guides: [Cube](https://unytics.io/bi-components/guides/cube/), [The dbt Semantic Layer](https://unytics.io/bi-components/guides/dbt-semantic-layer/), [Supabase](https://unytics.io/bi-components/guides/supabase/), [Write a connector for your engine](https://unytics.io/bi-components/guides/engines/), [Layout](https://unytics.io/bi-components/guides/layout/); a Docusaurus section in [Charts in your docs](https://unytics.io/bi-components/guides/docs-pages/#in-docusaurus). Evaluation cases `en-36` and `en-37` (tabs, two charts side by side) and `evals/explore` (views).

### Changed

- **Answers of the MetricFlow engine** change in three cases. Check the comparisons of your dashboards on these days:
    - A comparison by day where several days compared with move onto one day (`mom`: 30 and 31 March onto 30 April, 28 to 31 January onto 28 February; `yoy`: 28 and 29 February onto 28 February) gave the value of one of them, depending on the order of the rows. They are now added up from the `parts` of each measure, as the measures engine does; a measure without `parts` (a distinct count) is asked again for those days together. `<measure>_prev` and `<measure>_variation` change on those days. A query with more than 31 such days and a measure without `parts` is refused.
    - The period compared with now follows the shared definitions of `bi_components.comparisons`: a period that starts or ends on a day the month before does not have covers every day that moves into it (31 March-30 April with `mom` is compared with 28 February-31 March; November `mom` with all of October; February 2025 `yoy` with all of February 2024, the 29th included).
    - The first and last days of a comparison without a period are asked with the filters and the rights of the viewer. Before, they were asked over the whole data.
- MetricFlow: a filter with an empty list of values is refused instead of becoming `IN ()`.
- The validators check `compare` only against the comparisons of the engine's capabilities (`comparison-not-accepted`); `compare` is an open list in the schema and the manifest.
- `componentsReference` lists `<source-view>` for an engine with views. The reference for a model is 18,338 characters with every tag (15,803 in 1.9.0): `<metrics-explorer>`, `<tab-group>`, `<source-cube>`, `<source-supabase>` and the layout. The grammar is no longer frozen; `REFERENCE_BUDGET` is a measure.
- `bi-components.js` is 106 kB compressed (74 kB in 1.9.0), mostly `<metrics-explorer>` (about 17 kB), the layout and the new sources.
- Charts take the font of the page without `--bic-font`; reference lines use `--bic-accent`; the chart theme follows a change of the system colour scheme.
- Controls (filters, the search and pager of tables, tabs, the download button) are sized in `em` from the text around them, at `.875em`, and are more compact; on iPhone, filters and buttons have one height.
- `createHttpConnector` is built on `createBatchConnector`, which `<source-cube>` shares.

### Fixed

- An application that bundles the components with webpack (Docusaurus, Next.js) could not read a file: the bundler took the `import()` of DuckDB-WASM, from jsDelivr, for one of its own modules ("Cannot find module"). `dist/bi-components.js` now tells bundlers to leave it to the browser (`webpackIgnore`, `@vite-ignore`).
- In a sandboxed dashboard, `date-column` on a table-mode component is kept: `sanitizeSpec` (Python: `validate_spec`) dropped it, so the period, time series, comparisons and sparklines used the date column of the table, or none. It must be a column name; the validators report an expression in a sandbox (`not-allowed-in-sandbox`).
- `<score-card>` on a phone: three cards side by side no longer run into each other. A card is never wider than its cell, and its figure gets smaller with the card, then wraps as a last resort.
- Safari on iOS no longer enlarges the text of the controls inside the components: the rule that turns text autosizing off is set inside each shadow root.
- The clear button of a text filter could be covered by its input.

### Examples and site

- New examples, published with the site: apps in [React](https://unytics.io/bi-components/examples/react-app/), [Vue](https://unytics.io/bi-components/examples/vue-app/) and [SvelteKit](https://unytics.io/bi-components/examples/svelte-app/), each static (DuckDB-WASM) and sandboxed (the FastAPI server of the playground, with a menu of viewers); a [Docusaurus site](https://unytics.io/bi-components/examples/docusaurus-site/) of metrics documentation; [dashboards in Open WebUI](https://unytics.io/bi-components/examples/open-webui/), with a video of a session; [Cube](https://unytics.io/bi-components/examples/cube/) from the browser and through a backend; [Supabase](https://github.com/unytics/bi-components/tree/main/docs/examples/supabase); the [metrics explorer](https://unytics.io/bi-components/examples/metrics-explorer/); a conversation in Markdoc next to the ones in A2UI and json-render.
- The chats on the Vercel AI SDK and CopilotKit, the MCP server (a remote, read-only MCP server over streamable HTTP) and the FastAPI app in front of Cube run online, each with a "Try it online" button; the chats have a recorded mode, so no key is deployed. Their frames load `layout.css`, `echarts.js` and `ssf.js` again.
- The playground has three more engines: Cube (asked by the page for the sandboxed frame), the dbt Semantic Layer (when the server has its secrets) and "Exploration (views)". It and every example use `layout.css` instead of daisyUI and Tailwind.
- The generative UI conversations of the site are the only A2UI, json-render and Markdoc examples: `docs/examples/a2ui`, `docs/examples/json-render` and `docs/examples/markdoc` are removed. The examples index says where to start.
- Comparison pages with Luzmo, Embeddable, embedded Metabase and Cube, in an "Embedded analytics" group; the generative UI comparison covers Markdoc and Evidence.
- The site loads the library from an address that changes with each deploy, and reloads a page when an instant navigation crosses a deploy; Cloudflare no longer caches what the Cloud Run examples answer; the sections of the menu open on phones.

## 1.9.0

A smaller grammar for models. The grammar is frozen: no new tag, attribute or value without an evaluation case that needs it. A model is told only what its engine and its setup accept: with a semantic engine in a sandbox, the reference it reads goes from 16,462 to 12,966 characters, and the prompt of the public evaluations from about 4,760 to 3,770 tokens, with the same scores. Read **Breaking** before you update: a few attributes are removed, and the validators say what to write instead.

### Breaking

- `measure-option`, `by-option` and `breakdown-by-option` are removed. Show one chart per measure or per dimension; on a page of your own, a script sets `measure`, `by` or `breakdown-by` (`element.setAttribute('by', value)`) and the component queries again. Such a choice is not kept in the address nor told to the Host. `<option-filter>` stays, for the options of the page. The validators report each, with what to write.
- `hide-axis-names` is removed: charts name their axes. The validators give a warning.
- `time="auto"`, `compare="auto"` and `sparkline="auto"` are removed: write the attribute alone, which says the same (follow the option of the page). The validators report each.
- The generated types of the React and Vue components (`packages/attributes.d.ts`) and the A2UI catalog follow: no `measureOption`, `byOption`, `breakdownByOption`, `hideAxisNames`, and no `'auto'`.

### Added

- `componentsReference(manifest, { capabilities, setup })` (Python: `components_reference(capabilities=..., setup=...)`): the reference for a model leaves out what its engine refuses (with named measures only: `table`, `where`, `date-column`, `bins`, the sources, `<tables-list>`, `<table-columns>`) and what a sandboxed frame refuses or ignores (the sources, `where`, `<url-state>`). `createConversation`, the Python `Conversation`, `bi-components mcp` and `bi-components eval` use it.
- The validators warn about a `<url-state>` in a sandboxed dashboard (`ignored-in-sandbox`): the app keeps the selection in the address with `readUrlState` and `writeUrlState`.
- `scripts/grammar_usage.mjs` measures what each tag and attribute costs in the reference and who writes it; `docs/todo/grammar-reduction.md` gives the figures and what was removed, kept and why.

### Changed

- The reference for a model is shorter for the same grammar: a list of shared attributes says what a tag lacks when that is shorter ("all except max-height"), and descriptions say each thing once.
- The reference says what a blind run found unclear: `compare` on a chart with `by`, the measure of a `<histogram-chart>`, `subtotals` with `totals`, presets in the language of the page. The sample dictionary lists the countries and says `returning_only` is the same as a filter on `customer_type`.

### Fixed

- The Python validator reports the removed `"auto"` values and `hide-axis-names`, as the JavaScript one does.

## 1.8.0

From a library to a contract: the contract between the tags and your engine is now a file, with a suite that tests an engine against it; a conversation loop and evaluations measure what a model writes; a kit, React and Vue components and catalogs for A2UI and json-render bring the components to other apps; `bi-components.js` weighs 68 kB instead of 454 kB. A real metrics engine, MetricFlow, answers the examples. Read **Breaking** before you update: a site that serves `bi-components.js` alone must now serve the whole `dist/` folder.

### Breaking

- **Copy the whole `dist/` folder.** ECharts and SSF are no longer inside `bi-components.js`: it loads `echarts.js` and `ssf.js` from its own folder when a component needs them. A site or a Host that serves `bi-components.js` alone must put these two files next to it. In an app bundle, say where they are with `<meta name="bi-components-libraries" content="/assets/bi-components/">` or `BIComponents.librariesFolder(url)`; otherwise they come from jsDelivr, with one warning in the console.
- **No `window.echarts` before a chart loaded it.** A script of your own page that uses `window.echarts` as soon as it runs finds it undefined: write `const echarts = await BIComponents.echarts()`, or load `echarts.js` before `bi-components.js`. Sandboxed dashboards are not affected: the Host puts `echarts.js` first when a dashboard mentions `echarts`.
- **Texts of the components.** They come from one dictionary, in English and French, and some English texts changed: presets in sentence case ("All time", "Month to date"), "Previous period" for the comparison series, "Download as CSV", "No answer after N s". A sortable `th` now holds a `<button class="bic-sort">`. `t()` is no longer exported by `base_chart.js`.
- **Python `validate_dashboard`** is written in Python (no Node.js) and checks the queries a dashboard would send by default: a dashboard that passed before can fail. `checks="browser"` gives the verdicts of the browser only.
- **`events_to_cases.py`** (Streamlit example) writes cases in the format of `npx bi-components eval`.

### Added

The contract and your engine

- The contract as files: `schema/query-spec.schema.json` and `schema/answer.schema.json` (JSON Schema, contract "1", with the batch of `<source-api>`), in the npm package, the Python package and at `https://unytics.io/bi-components/schema/`. Guide: [The contract](https://unytics.io/bi-components/guides/contract/).
- Capabilities: an engine may answer `{"mode": "capabilities"}` with its contract, modes, comparisons, SQL dialect, dictionary and params. The engines of a file of measures answer it, in Python and in the browser. Python: `bi_components.capabilities()`, `answer_batch(capabilities=)`, `Model.capabilities()`; JavaScript: `measuresCapabilities`, `fetchCapabilities`. `validateDashboard(html, { capabilities })` and `bi-components validate --capabilities file.json` report `mode-not-accepted`, `comparison-not-accepted` and `unknown-param`.
- `npx bi-components test-engine <url>`: the conformance suite of an engine. It reads its capabilities and runs a key figure, rows by dimension, a time series, a comparison, sort and limit, dimension values, totals, a filter, an unknown name and a failing query in a batch, and prints what passes, fails or is skipped, and why. The same cases are a module (`src/conformance.js`) for Node or a page. CI runs them on the Python and the browser engines. Guide: [Test your engine](https://unytics.io/bi-components/guides/conformance/).
- MetricFlow: `bi_components.metricflow` answers BI Components with MetricFlow, dbt's semantic layer, with the same answers as the engine of a file of measures (key figures, groups, time grains, filters, row-level security, params, the three comparisons, histograms, named queries, capabilities from the semantic manifest). Install `bi-components[metricflow]`. A dbt-duckdb project on the sample orders (`docs/examples/metricflow/`) has the names of the examples; the playground has a "Metrics engine" choice. Guide: [MetricFlow (dbt)](https://unytics.io/bi-components/guides/metricflow/).
- Python: `compile_sql(spec, tables=..., check="ast")` checks each SQL expression on its syntax tree with sqlglot (only columns of the table, literals, operators, safe casts and functions), and the compiled statement must read only the table of the query. `compile_sql(..., dialect="snowflake")` writes the SQL for another database. Extra `bi-components[sqlglot]`.

Models

- The conversation loop: `createConversation({ model, measures | capabilities | dictionary })` (`bi-components/conversation`, and in `bi-components-host.js`) sends a question to your model (`model({ system, messages }) -> text`, any provider), validates the answer and sends the problems back, at most twice. Python: `bi_components.Conversation`; Streamlit: `bi_components.streamlit.conversation(...)`. The Streamlit example has an "Ask a question" tab with a toy model; the playground uses your model with `BIC_MODEL=module:function`. Guide: [The conversation loop](https://unytics.io/bi-components/guides/conversation/).
- Python `validate_dashboard` checks more than the browser: each query with `validate_spec`, the queries run by the engine of a file of measures (`measures=`), and the SQL of table mode with sqlglot. The JavaScript and Python validators give the same verdicts on a shared set of 358 cases (`tests/fixtures/validate_dashboard.json`).
- Evaluations: `npx bi-components eval <cases> --model <name>` writes a dashboard per question (recorded answers with `--answers`, any model with `--command` or `--hook`), validates it, renders it headless, collects its queries and scores validity, correctness and cost; `--baseline` fails when an answer that was valid no longer is. A public set of 50 questions on the sample data (35 English, 15 French) with two recorded runs, replayed in CI. Guide: [Evaluations](https://unytics.io/bi-components/guides/evals/).
- Observability: `embedDashboard({ onEvent, dashboardId })` gives the events of a dashboard (`load`, `first_figure`, `ready`, `query`, `query_refused`, `runtime_error`, `download`, `print`) with names, durations and row counts, never rows or filter values; `dashboard.emit(type, fields)` adds your own. Pages with `<source-api>` dispatch them as `bic:event`. Python: `answer_batch(..., on_event=)`, `streamlit.dashboard(..., on_event=)`. Guide: [Observability](https://unytics.io/bi-components/guides/observability/).

Other apps and frameworks

- The JSON form of the tags: `dashboardToHtml`, `dashboardFromHtml`, `validateDashboardJson` (each problem with the path of its node), `dashboardJsonSchema()`; `embedDashboard(container, { json })`.
- Catalogs for generative UI: `bi-components/a2ui` (an A2UI 1.0 catalog generated from the manifest, with your dictionary in its instructions; `validateA2ui` reports problems with the ids of the components; `bi-components/a2ui/lit` draws them, and the filters of the viewer go back as an A2UI action) and `bi-components/json-render` (Zod schemas, prompt rules, `validateSpec`, and a React registry). Guide: [A2UI and json-render catalogs](https://unytics.io/bi-components/guides/generative-ui-catalogs/). Live conversations on the site (Examples › Generative UI), drawn by the real renderers.
- `npx bi-components mcp`: an MCP server that writes and checks dashboards, answered by your engine (`--engine <url>`) or by a CSV in DuckDB (`--csv`, `--measures`), over stdio or HTTP.
- Examples with the Vercel AI SDK and CopilotKit.
- React and Vue: `bi-components/react` and `bi-components/vue`, one component per tag typed from the manifest, plus `Dashboard` and `SandboxedDashboard`. React and Vue are optional peer dependencies.
- The theme file `bi-components/theme.css`: every `--bic-*` variable with its default, light and dark, and the new `--bic-palette`, `--bic-font`, `--bic-radius`, `--bic-gap`, followed by the charts. Guide: [Many apps, one engine](https://unytics.io/bi-components/guides/platform/).
- Currencies: `format` takes any ISO 4217 code (`usd`, `currency:USD`), formatted with the locale, compact on axes, kept in Excel downloads, also in files of measures.
- Languages: English and French. A component follows the `lang` of the element, a parent or the page. Override texts with `BIComponents.setMessages(lang, texts)`, or `variables.messages` from a Host.
- Accessibility: a text alternative for each chart, sortable headers as buttons with `aria-sort`, labelled search and pager, score cards as named groups.
- The build prints the weight of each file and fails when `bi-components.js` grows by more than 5%.

### Changed

- `bi-components.js` goes from 454 kB to 68 kB compressed; the full ECharts is kept in `echarts.js`, for custom charts. A page without charts never downloads it.
- Numbers without a format follow the locale (`1 234 567` in French).
- The Python package carries the libraries, the JSON Schemas, the manifest and the reference of the components. It needs no Node.js: the playground image no longer installs it.
- The site menu: groups closed unless they hold the page, the table of contents on the right, guides and comparisons in groups. The comparison page covers A2UI, json-render, CopilotKit and the AI SDK.

### Fixed

- Props of text and CSS lengths in the A2UI and json-render catalogs (`binWidth`, `height`…) accept a number, as the validator did.
- `<source-api>`: `headers` or `body` set before the element was defined are no longer ignored.
- An element with `id="echarts"` or `id="SSF"` is no longer taken for the library.

## 1.7.0

Dashboards on your metrics engine: the same tags with named measures on a file and on your API, and a site that says what the library is for. Nothing to change in a dashboard written for 1.6.

### Added

- Named measures on a file, in the browser: `<source-table measures-file="measures.json">` answers `measure="revenue" by="country" compare="year"` from a CSV or Parquet file, with the same file of measures as the Python engine (JSON). Derived measures, filtered measures, params (switched by an `<option-filter>`), comparisons, time series, attributes, histograms and the values of a filter work as with a backend. A dashboard written on a file moves to a server without a change. SQL expressions (`table="orders"`) still work next to them, on the same filters.
- `src/connectors/measures_engine.js`: the engine of files of measures in JavaScript (`loadMeasures`, `queryMeasures`, `compileMeasuresQuery`), a port of `bi_components.measures`, tested on the same cases.
- Documentation: [Measures and SQL](https://unytics.io/bi-components/guides/measures-and-sql/) (the two languages, on files and on your API), [Charts in your docs](https://unytics.io/bi-components/guides/docs-pages/) (MkDocs, Docusaurus, Hugo), and comparison pages: [when to use something else](https://unytics.io/bi-components/compare/), building it yourself, a chart written by the model, Claude and ChatGPT, A2UI, CopilotKit and the AI SDK.

### Changed

- The site and the README describe BI Components as what it is: dashboards inside your own apps, answered by your own metrics engine, written by your apps, your developers and your LLM. It is not a BI tool and does not compete with one. "Answer the queries" is now [Your metrics engine](https://unytics.io/bi-components/guides/query-engine/).
- The [security model](https://unytics.io/bi-components/guides/security/) says where the boundary is: generated code is isolated in the browser, no generated query runs on your server, and your engine checks every query. The checks made in the browser (`sanitizeSpec`, `validateTableSpec`) are a first line that gives the model a quick error, not the boundary. A new section lists what your engine must check.
- Horizontal bar charts name their axes, as vertical ones do: the measure below its axis, the dimension above its labels (not in a panel of `repeat-by`). `hide-axis-names` hides both.

### Fixed

- Bar and line charts drew no label on a category axis (the countries, the categories) since 1.6.0, and their axis name was half hidden.

## 1.6.0

One name for one idea, and what a business dashboard asks for: renamed attributes and tags (see the table below to update a dashboard), calendar periods and richer filters, scatter, histogram, heatmap, funnel and waterfall charts, chart settings and annotations, pivot tables and subtotals, rules and sparklines in table cells, small multiples, print and Excel, a file of measures, and dashboards in Claude and ChatGPT with MCP Apps. Dashboards written for 1.5 must be updated: the validator names each old attribute and its new name.

### Changed

- Attributes and tags renamed: one word for one idea. The old names are removed, with no alias, and so are the names of version 1 that 1.5 still read. The validator reports each one as `renamed`, with the new name: `"measures" was renamed in 1.6.0: write measure="a, b".` A component that receives an old attribute ignores it, as it ignores any unknown attribute. What to change:

  | Before | From 1.6.0 |
  |---|---|
  | `measures="a, b"` | `measure="a, b"` (several measures on bar, line and area charts and on tables) |
  | `formats="a:eur"`, `lines="b"`, `right-axis="b"` | `format="a:eur, b:pct:line:right"`. On a table: `format="a:eur:bar, b:pct:delta"`. A part without a name applies to every measure: `format="eur"`. |
  | `reference-line="100000" reference-label="Target"` | `reference="100000:Target"` (several: `reference="100:Low, 200:High"`) |
  | `target="1200000" target-label="Budget"` | `target="1200000:Budget"` |
  | `granularity="month"` | `time="month"` |
  | `sparkline-granularity="month"`, `sparkline-by="date_trunc('month', date)"` | `sparkline="month"` |
  | `time-by="month"`, `time_by="month"` (`<bar-chart-grid>`) | `time="month"` (several: `time="month, week"`) |
  | `compare="yoy"`, `compare="mom"`, `compare="prev_period"` | `compare="year"`, `compare="month"`, `compare="previous"` |
  | `options="a:Label, b"` (filters) | `choices="a:Label, b"` |
  | `<ui-filter dimension="...">` | `<value-filter dimension="...">` |
  | `<ui-filter option="...">` | `<option-filter option="...">` |
  | `<date-range-filter>` | `<period-filter>` |
  | `<simple-value>` | `<inline-value>` |
  | `<tables-list-chart>` | `<tables-list>` |
  | `<table-description-chart>` | `<table-columns>` |
  | `value="..."` (version 1) | `measure="..."` |
  | `order_by`, `order-by`, `sort_by` (version 1) | `sort-by="revenue desc"` |
  | `sort-asc`, `sort_asc` (version 1) | `sort-by="revenue asc"` |
  | `breakdown_by`, `breakdown_limit`, `date_column` (version 1) | `breakdown-by`, `breakdown-limit`, `date-column` |
  | `style_value` on `<score-card>` (version 1) | nothing: remove it |
  | `<table-chart>` (version 1) | `<data-table>` |
  | `<date-range-picker>` (version 1) | `<period-filter>` |
  | `<generic-chart type="...">` (version 1) | `<bar-chart>`, `<line-chart>`, `<pie-chart>` or `<doughnut-chart>` |
  | `<unytics-app>` (version 1) | a `<source-table>` per table |
  | `src/connectors/duckdb.js` (version 1) | `src/connectors/duckdb-wasm.js`, or `dist/bi-components.js` |
  | `src/components/date_range_picker.js` (version 1) | `src/components/filters.js` |

  The query does not change: `compare="year"` still sends `period_comparison_method: "yoy"`, and the option `period_comparison_method` of the page takes `year`, `month` and `previous` as well as `yoy`, `mom` and `prev_period`. A name in `format` must be a measure of the component: a measure written as an expression gets an alias (`measure="sum(revenue) as revenue" format="revenue:eur"`). A name of version 1 gets its own message: `"order_by" is a name of version 1, removed in 1.6.0: write sort-by="revenue desc".` The manifest has no `aliases` and no `deprecated` tag any more, and the `deprecated` warning of the validator is gone.

- `download` alone offers Excel too: `csv` and `xlsx` on a table or a key figure, and `png` as well on a chart. Write `download="csv"` to keep one format. `saveFile` of `src/export.js` now returns a promise.
- The reference for a model (`dist/components-reference.txt`) prints a list of shared attributes once: a tag with the same list as a tag before it says `Shared attributes: as <bar-chart>.` It is about 400 characters shorter.
- A filter is a value, a list of values, or a condition: `{ "between": [10, 100] }` (both ends included; one end may be `null`, as in `[10, null]` for "at least 10"; two numbers or two `YYYY-MM-DD` days) or `{ "contains": "dup" }` (the text contains it, ignoring case; 1 to 256 characters). A page that never sets a condition sends the same queries as before, and a query of 1.5 gives the same SQL. What reads filters follows:
  - `sanitizeFilters` and `sanitize_filters` accept these two shapes and nothing else; a Host of 1.5 refuses a frame of 1.6 that sends one.
  - `restrictFilters` and `restrict_filters` evaluate a condition on a dimension the viewer is limited on against the allowed values, and put the list of those that pass in its place: a condition never reaches rows outside the rights. None pass: "Access denied".
  - `compileSQL` and `compile_sql` write `amount between 10 and 100`, `amount >= 10`, `amount <= 100` and `contains(lower(cast(name as varchar)), lower('dup'))`, and refuse any other object.
  - The address of `<url-state>` carries a condition as one parameter: `f.amount=json:{"between":[10,100]}`.
  - The dashboard drops an empty condition (`{ "contains": "" }`, `{ "between": [null, null] }`); a click on a chart replaces a condition on its dimension; charts, tables and lists highlight values only.
  - The engine of the Python package (`load_measures(...).duckdb(...)`), the example servers and the backend guide handle both conditions.

  **What a server must do:** handle `between` and `contains` in `filters`, or refuse a query that has an object there. A server that ignores it would return rows the viewer did not ask for. See [Answer the queries](https://unytics.io/bi-components/guides/query-engine/#what-your-server-must-check).
- A click on a legend that lists the values of a dimension (a chart with `breakdown-by`, or a pie) filters the page on that value, as `Ctrl` + click on a bar: a first click adds the value to the selection, a second removes it. Before, it hid the series. A legend of measures or of the comparison period still hides the series. And a chart with `breakdown-by` no longer applies the filter on its own `breakdown-by` to its query, as it already did for `by`: when another component filters `channel`, a chart with `breakdown-by="channel"` keeps showing every channel, the selected ones in color and the others faded (in the series and in the legend), instead of showing the selected channels only.

### Added

- MCP Apps: a dashboard in the conversation of Claude, ChatGPT and the other clients of the MCP Apps extension. `bi-components-host.js` exports `mcpAppResource({ script })`, which writes the `ui://` resource of the interface for an MCP server, and `showMcpDashboard(element)`, the interface itself: it speaks the protocol (`ui/initialize`, the result of the tool, `tools/call`, `size-changed`, `update-model-context`) with no SDK, and shows the `structuredContent.html` the server checked, never the arguments the model wrote, with `embedDashboard`, one sandboxed frame below. The queries of a render go to the tool `run_queries` in one call. The theme, language and colors of the client reach the dashboard. A new example, `docs/examples/mcp-app/`, is an MCP server in Node (official SDK, DuckDB) with the tools `bi_components_reference`, `show_dashboard` and `run_queries`, and a [guide](https://unytics.io/bi-components/guides/mcp-apps/). Not yet checked in Claude nor ChatGPT: the guide says what to check.
- `describeView(state, answers)`, exported by `bi-components-host.js`: what the viewer sees as a short text for a model (the selection, then the first ten rows of each answer, 4,000 characters at most), built from what the Host holds and never from text of the frame. The interface of an MCP App sends it to the model one second after each change of selection.
- `autoHeight` for `embedDashboard`, off by default: the iframe takes the height of the dashboard, at most 5,000 px (`true`) or the number of pixels given. The frame reports its height with a new `SIZE { height }` message, which a Host without the option ignores.
- New chart types, each with its own tag, drawn by ECharts and filtering the page on a click as the other charts do (`src/components/chart_types.js`, with the pure `src/components/chart_shapes.js`). `<scatter-chart by="store" measure="revenue, margin_rate" size="orders" color="region">`: one point per value of `by`, two measures on X and Y, a third as the area of the points, and a color per value of a column that describes `by`; 2000 points at most by default, and a line under the chart when the answer reaches `limit`. `<histogram-chart table="orders" by="amount" bins="20">` or `<histogram-chart by="basket_amount" measure="orders" bin-width="50">`: one bar per bin, its rows counted (`count(*)` with `table`) or a measure; with `bins`, the chart first reads the bounds of `by` and picks a round width. A click on a bar filters the page on its bin, `{ "between": [start, end] }` on `by`, and highlights it; a second click clears the filter. `<heatmap-chart by="weekday, hour" measure="orders">`, or `by="store" time="month"`: a measure per pair of values, in shades from the background to the primary color, with the values in the cells when there are fewer than 200. `<funnel-chart measure="visits, carts, orders">`, or `by="step" measure="users"`: each step with its value and its share of the first step, and in the tooltip its share of the step before. `<waterfall-chart measure="revenue_2025, price_effect, volume_effect" total="Revenue 2026">`, or `by="month" measure="net_new_customers"`: a bridge, the first measure the start and the others changes (or one change per value of `by`), up in green, down in red, and with `total` a last bar with the sum.
- A field of the query for histograms, in both modes: `bins: { "amount": 50 }`. The engine groups that dimension by `floor(amount / 50) * 50`, the start of each bin, sorted by it, and answers `meta.bins: { "amount": 50 }`. `compileSQL` and `compile_sql` write the expression; `sanitizeSpec` and `validate_spec` keep the field with one dimension of the query and a number above 0, and refuse anything else; the DuckDB-WASM connector and the engine of a file of measures (`.duckdb(connection)`) compute bins and say so. A server of 1.5, or a Host that drops the field, answers without `meta.bins`: the chart then says the server does not compute bins, and never draws one bar per value. The playground has a numeric dimension, `order_amount`.
- `time` and `sparkline` with `table="..."`: `<line-chart table="orders" measure="sum(revenue)" time="month">` draws one point per month of the date column (`date-column`, or the one of the `<source-table>`), and so does the sparkline of a score card. The query in table mode carries `date_granularity`; `compileSQL` and `compile_sql` group by `date_trunc('month', <date column>)`, in a column named after the date column, sorted by it; `sanitizeSpec` and `validate_spec` keep `date_granularity` when it is one of `day`, `week`, `month`, `quarter` or `year`.
- A file of measures: the measures, dimensions, attributes and params of a table, written once in YAML or JSON, each with its SQL, label, format, description and synonyms; a measure can be a formula on others (`{revenue} / nullif({orders}, 0)`, computed on the whole group) or have its own `filter`. In Python, `load_measures("measures.yaml")` checks the file and lists every problem at once (unknown keys, names used twice, references to no measure, cycles); `.duckdb(connection)` is an engine that answers every semantic query of the components on DuckDB, with `validate_spec`, `restrict_filters` and every value as a query parameter; `.dictionary` is for the validator and `.prompt_text()` for a model. `combine_engines` serves several files. `python -m bi_components measures measures.yaml --json` checks a file and writes it as JSON. YAML needs the new extra `pip install "bi-components[yaml]"`. In JavaScript, `src/measures.js` (`measuresDictionary`, `measuresText`) writes the same dictionary and text from the JSON; `npx bi-components validate --measures measures.json` takes the dictionary from it; and `validateDashboard` accepts `dictionary.synonyms` (`{ turnover: "revenue" }`), so `measure="turnover"` gets `Did you mean "revenue"?`. The playground and the Python examples run on a file of measures (`docs/examples/playground/core/measures.yaml`), with the same answers; its system prompt has one placeholder, `{{dictionary}}`. See [A file of measures](https://unytics.io/bi-components/guides/measures/).
- `labels` on bar, line and area charts: the values on the marks, in the format of their measure (above a bar, right of a horizontal bar, inside a stacked one; one in two above 60 labels). `labels="total"` writes the total of each stack (`stacked` needed), `labels="last"` the name and the last value at the end of each line, instead of a legend (lines and areas only). On a pie, `labels` writes the value and the share of each slice. Any other value is an error in the chart and in the validator.
- `axis` on bar, line and area charts: the bounds and the scale of the value axis. `axis="0..120000"`, `axis="..1"` (a maximum only), `axis="log"`, `axis="log 1..1000000"`, and a second group for the right axis: `axis="0..150000, right 0..1"`. A bound written wins over the room made for a `reference` line. A logarithmic axis refuses `stacked="percent"`, and a value at or below zero is an error in the chart that names the measure.
- `colors` on bar, line, area, pie and doughnut charts: a color per series, by the name of a measure (or its alias), a value of `breakdown-by` or a slice of a pie (`colors="Web:#2563eb, Store:#f59e0b"`), or the palette of the chart in order (`colors="#2563eb, #f59e0b"`). A color is `#rgb`, `#rrggbb`, a CSS color name or `var(--name)`, read from the page so that it follows the theme; anything else is an error in the chart and in the validator. The color goes to ECharts, which draws on a canvas. A `color` attribute now gets the warning `Did you mean "colors"?`.
- Bands and events on bar, line and area charts. `reference` takes a range, which draws a band on the value axis: `reference="80000..100000:Target zone"`. The new `annotations` writes texts on the label axis: `annotations="2026-03-01..2026-03-15:Spring sale, 2026-06-12:Launch"` draws a band over the period and a dashed line at the date, each with its text; on a category axis a place is a label (`annotations="Paris:Flagship"`). A place the axis does not show is skipped. Both are drawn as reference lines are, in the color of the text, the bands at 10 % opacity. A range that is not two numbers from low to high, or an annotation that is not `place:text`, is an error in the chart and in the validator.
- `tooltip` on bar, line, area, pie and doughnut charts: measures shown in the tooltip under the series, each in its format, and not drawn: `tooltip="orders, avg_basket"`. They are added to `metrics` of the query of the chart, after the measures drawn, so the CSV of `download` has them too; a server sees more metrics in the same query. `format` may name them. Refused with `breakdown-by`, whose query carries one measure.
- Print: a dashboard prints as it is, with `Ctrl` + `P` or a headless browser (`page.pdf()`). Charts are redrawn as vector drawings at the width of the sheet, tables print every row they loaded with their header on each sheet, filters print as a line of text, download buttons are hidden, and a dark page prints in light colours. The classes `page-break`, `print-only` and `no-print` place the rest. See [Print](https://unytics.io/bi-components/components/#print).
- Print a sandboxed dashboard: the Host option `print` (off by default) and `dashboard.print()`. The Host asks the frame for a copy of itself (`PRINT_REQ` / `PRINT_RES`), cleans it with an allowlist of elements and attributes, and prints it from a frame of its own whose policy lets no other script run and nothing load but the Host's stylesheets (`buildPrintDocument`). See [Print a dashboard](https://unytics.io/bi-components/guides/sandbox/#print-a-dashboard) and the [security model](https://unytics.io/bi-components/guides/security/#print).
- Excel download: `download="xlsx"` saves the rows of a component as an `.xlsx` sheet, with numbers as numbers in the format of their column, `YYYY-MM-DD` values as dates, a bold header that stays in view, and no formula. The file is written in the browser, with no library. In a sandbox, the frame sends the table as JSON and the Host checks it and writes the file itself.
- Small multiples: `repeat-by` on `<bar-chart>`, `<line-chart>` and `<area-chart>` draws one small chart per value of a dimension, in a grid that wraps with the page, with the same labels and the same value axis in every panel: `<line-chart measure="revenue" time="month" repeat-by="region">`. One query for all panels, the query of `breakdown-by` (12 values at most); the tooltip of a label shows on every panel, and the PNG download holds them all. One measure, and not with `breakdown-by`: the chart and the validator (`conflicting-attributes`) say so.
- Pivot tables: `<data-table by="country" breakdown-by="channel" measure="sum(revenue) as Revenue, sum(revenue) / sum(quantity) as Price" totals>` puts the values of `channel` in columns (a group of columns per value, a column per measure), in ascending order, 12 at most (`breakdown-limit`); with `totals`, a "Total" column and a total row under each column. `subtotals`, with two dimensions or more in `by`, adds a subtotal row before each group, with an arrow that closes and opens it; a click on the row filters on its value. Every number is computed by the engine with its own query (the new pure module `src/components/pivot.js`: `pivotSpecs` and `pivotGrid`), never added up in the browser; all leave in one request with `<source-api>`. A server gets ordinary queries, with the breakdown as a last dimension and others with fewer dimensions: no new field. `compileSQL` and `compile_sql` answer a breakdown on every dimension, attribute and measure of the query (the SQL of a chart, one dimension and one measure, does not change). `buildQuerySpec` takes `defaultBreakdownLimit`. The validator warns about `subtotals` with one dimension. The CSV of a pivot table is the grid as shown, a column per value and measure ("Web · Revenue").
- Calendar periods on `<period-filter>`: `presets` takes `today`, `yesterday`, `wtd`, `last_week`, `this_month`, `last_month`, `qtd`, `this_quarter`, `last_quarter`, `this_year`, `last_year` and `<N>m` (the last N months), next to `all`, `<N>d`, `mtd` and `ytd`. Days are in UTC, from `max` or today; weeks start on Monday; on 31 March, `last_month` is 1 to 28 (or 29) February. A label can follow a colon: `presets="last_month:Previous month, ytd"`. A word that is not a preset is left out, with a warning in the console. The default list does not change. The computation is a pure function, `presetRange(preset, today)` in `src/periods.js`.
- A measure or a dimension chosen by the viewer: `measure-option="metric"` on a chart, a key figure or a table takes its measure from the option `metric` of the page, set by an `<option-filter>`; `by-option` and `breakdown-by-option` do the same for `by` and `breakdown-by`. While the option has no value, the attribute itself is used, or the component waits without a query. A click on a chart filters the dimension it shows.
- `searchable` on `<value-filter>`: a search field with the matching values under it (roles `combobox` and `listbox`), filtered on the labels without case or accents, used with the arrows, Enter and Escape; with `multiple`, the chosen values are chips. The list draws the first 200 matches.
- `depends-on` on `<value-filter>`: `depends-on="country"` reads the values with the filters on `country` as they are, and again when they change; a selected value no longer offered is removed. `depends-on="*"` follows every other filter and the period. The query of the values carries these filters instead of `filters: null`.
- `type="range"` on `<value-filter>`: two sliders, from and to, over a number; the bounds come from `min` and `max`, or are read from `table` (`min(...)` and `max(...)`); `step` and `format` set the step and the values shown. It sends `{ "between": [from, to] }`; an end moved back to its bound is left open.
- `type="text"` on `<value-filter>`: a search field that sends `{ "contains": "text" }` once you stop typing.
- `required` on `<value-filter>` and `<period-filter>`: the components wait for a value, show "Choose Country to see the data" and send no query; a chart broken down by that dimension does not wait. It is not an access rule: a query can still be sent without it. The validator warns of an attribute its type ignores (`ignored-attribute`, such as `min` on a list) and of a range with neither `table` nor `min` and `max`.
- `<data-table>` cells and columns. Rules in `format` color a cell when its value crosses a threshold: `format="margin_rate:pct:bad<0.1:warn<0.2:good>=0.3"` (`good`, `bad`, `warn`; `<`, `<=`, `>`, `>=`, `=`; the first that matches wins, on the raw value, total row included, over the colors of `delta`). `<score-card>` and `<inline-value>` take the same rules after their format (`format="pct:bad<0.1"`). A new theme variable, `--bic-warning`, light and dark. The cell format `sparkline` adds a column after a measure with its line over time for each row (`format="Revenue:eur:sparkline"`), at the grain of the new `sparkline` attribute or of the `date_granularity` option of the page: one more query for every row, sent once the rows are there. A width is a word of `format` too (`store:14em`). `link="https://shop.example.com/stores/{store}"` makes the first column named a link, with the values of the row encoded; only `http:`, `https:` and relative addresses. The dimensions stay in view when a table wider than its box scrolls sideways. The validator reports a wrong rule, width or link.
- `embedDashboard({ links })`: off by default. A list of address prefixes, or a function, that the links of a sandboxed dashboard may open. The frame asks with a new message, `OPEN_REQ { url }`, and gets `dashboard.open` only when the Host says it takes links (`capabilities.links` of `STATE_SYNC`); the Host checks the address (http or https, under a prefix, compared as parsed addresses), opens at most one per second, in a tab with `noopener,noreferrer`. The threat it addresses is in `docs/guides/security.md` (Links). The connectors of a page (`<source-table>`, `<source-api>`) have `dashboard.open` too.
- The validator reports `missing-date-column` for `time`, `sparkline` or `compare` with `table` on a table with no date column (`compileSQL` threw only at run time), and warns `period-ignored` when a `<period-filter>` cannot filter such a table. A new option, `dateColumns` (`{ table: column }`; `--date-columns orders=date` on the command), gives the date column of the tables the page does not declare.

### Fixed

- On a time axis, labels that would overlap are hidden: on a narrow chart, the name of a month no longer covers the days next to it.
- `<bar-chart-grid table="..." time="month">` works on a table whose date column is not named `date`: its line charts use the date column of the grid or of its `<source-table>`, for every grain. Before, `time-by` assumed a column named `date`, and only for `month`.
- Two `<value-filter>` with a `default` in one page logged `TypeError: Cannot read properties of undefined`: the default of the second reached the first while its values were loading. A filter now draws the selection once its control is built.

## 1.5.0

Dashboards for models and for readers: a reference and a validator for a model writing a dashboard, several measures in a chart, totals and cell formats in tables, key figures compared in table mode, the state of a dashboard in the address of the page, downloads, and a Python package. Nothing to change in dashboards, pages or Hosts written for 1.4.

### Added

- A description of every tag and attribute, as data: `src/manifest.js` (`import { MANIFEST } from 'bi-components/manifest'`), with types, allowed values, required attributes and which attributes work with `table="..."` or with named measures. `npm run build` writes it as `dist/bi-components.manifest.json`, and as `dist/components-reference.txt`, a text of about 3,000 tokens to paste in the system prompt of a model. A test fails when a component reads an attribute the manifest or `docs/components.md` does not mention.
- `llms.txt` and `llms-full.txt` at the root of the site: the documentation as plain text, for coding agents.
- A validator for the HTML of a dashboard: `validateDashboard(html, { setup, dictionary, tables })` (`import { validateDashboard } from 'bi-components/validate'`, also exported by `bi-components-host.js`) returns `{ ok, errors, warnings }`, and `npx bi-components validate dashboard.html` does the same as a command. It finds what a browser ignores without any error (a self-closed or unclosed tag, a wrong value, a missing `measure`; and as warnings, since a page may use its own, an attribute close to one of the component such as `group-by`, and a custom element that is not a component), the measures and dimensions that are not in your dictionary, and what a sandboxed frame refuses. Each error has its line and how to fix it, to give back to a model. Every rule comes from `src/manifest.js`, where attributes may now list `mistakes`: names a model often writes instead (`group-by`, `metric`).
- `<score-card>`: `compare` now works with `table="..."` (the card asks the same figure for the period of comparison, computed by the new `src/periods.js`, and needs a selected period and a date column), `compare-label` adds a text after the badge, `good="down"` makes a decrease green (`good="none"`: a neutral badge), `sparkline-granularity="month"` (named measures) or `sparkline-by="date_trunc('month', date)"` (with `table`) draws a small line under the value, and `target="1200000" target-label="Budget"` a progress bar with "82% of Budget". A card sends up to three queries, together: one request with `<source-api>`. A card without these attributes renders as before, with one query.
- `<data-table>` reads at a glance: `totals` adds a total row computed by the engine with a second query (the total of a rate is the rate of the whole, and rows cut by `limit` are counted); `search` adds a search box over the rows loaded; `page-size="20"` shows them by pages; `formats` takes a cell format after the number format of a column: `formats="revenue:eur:bar, price:eur:heatmap, growth:pct:delta"` draws a bar behind the number, a shade of the cell, or a signed and colored value. With `compare`, a table of named measures shows the variation of each measure in a column named "Δ". A server sees one new query, the one of the total row: the query of the table with no dimension, no attribute, no order and no limit.
- `<url-state></url-state>`: the filters, the period and the options live in the address of the page (`?f.region=North&f.channel=Web&f.channel=Store&from=2026-01-01&to=2026-03-31&o.exclude_discounts=json:true`), so a view can be shared as a link and survives a reload. The address wins over the `default` of a filter, each change rewrites it in place (no reload, no history entry), `prefix` separates several dashboards of one page and `mode="hash"` uses the fragment. For a sandboxed dashboard, `bi-components-host.js` exports `readUrlState` and `writeUrlState`: `embedDashboard(el, { html, resolveQuery, state: readUrlState(), onStateChange: writeUrlState })`. Reading the address is bounded (100 filters, 1000 values per filter, 256 characters per value, dates as `YYYY-MM-DD`; what does not fit is ignored) and only sets what a click sets.
- Several measures in a chart: `<line-chart>`, `<bar-chart>` and the new `<area-chart>` (a line chart whose series are filled) take `measures="revenue, margin_rate"`, one series per measure, with `lines` (on bars: the measures drawn as lines), `right-axis` (the measures on a second value axis) and `formats="revenue:eur, margin_rate:pct"`. `stacked="percent"` makes each bar or point add up to 100 %, and `reference-line="100000" reference-label="Target"` draws a target. `measures` with `breakdown-by`, several measures on a pie, or a name in `lines`, `right-axis` or `formats` that is not a measure of the chart show an error in the component; with several measures `compare` draws no comparison period. Charts with one measure are drawn as before. The series are built by a new module without ECharts, `src/components/series.js`.
- `download` on charts, key figures and tables: a small button at the top right of the component saves what it shows, as a CSV file (raw values, a byte order mark for Excel, a leading apostrophe on the cells a spreadsheet would run as a formula) and, for charts, as a PNG image on the background of the theme. `download="csv"` offers one format only. Components call the new `dashboard.download({ name, type, content })`, which a connector has only when it can save a file (`src/export.js`: `toCsv`, `fileName`, `saveFile`). A sandboxed frame cannot save a file: it asks its Host with a new `DOWNLOAD_REQ` message, ignored unless the Host passed the new `downloads` option of `embedDashboard` (`true`, or a function called with each file), which is off by default. The Host then accepts CSV and PNG only, checks that an image is one, rebuilds the name and its extension, refuses more than 20 MB, puts the apostrophe back on the cells of a CSV a spreadsheet would run (a script of the dashboard can write its own file: the new `sanitizeCsv`), and saves at most one file per second and five per minute for a dashboard.
- A Python package, in `python/` (`import bi_components`; not on PyPI yet): `validate_spec`, `restrict_filters` and `compile_sql`, ports of `sanitizeSpec`, `restrictFilters` and `compileSQL` that run the same test cases (`tests/fixtures/`), `answer_batch` for the protocol of `<source-api>`, and `bi_components.streamlit.dashboard`, a sandboxed dashboard in a Streamlit app with no CDN. The playground and the Streamlit example use it: install them after `npm run build`, and the row-level security of the playground now refuses with the messages of the library. See the [Python guide](https://unytics.io/bi-components/guides/python/).

### Fixed

- Security: the checks of table-mode expressions refuse five things DuckDB reads differently from them. Before, these expressions could read another table. In `checkExpression` (so `sanitizeSpec`): the words `pivot`, `unpivot`, `table`, `show`, `describe` and `summarize`, which start a sub-query with no `select`, as `(pivot other_table using max(secret))`. In `checkExpression` and in strict mode (`validateExpression`, `validateTableSpec`, `compileSQL` with `tables`): `from` right after a parenthesis, since `(from other_table)` is a whole sub-query; and U+200B and U+2060 outside a string, which DuckDB reads as spaces, so `read_csv\u200b('...')` did not look like a call. In strict mode only: `$` and backticks, since `$$'$$ || (select ...) || $$'$$` is two dollar-quoted strings around a sub-query; and a word in another alphabet, which was never compared with the list of columns (`max(薪水)`). Such a word is now accepted when it is in the list (`région` too, which was always refused). `extract(year from date)`, `substring(x from 2)` and `substring('abc' from 2)` still pass. The Python package (`validate_spec`, `compile_sql`) makes the same checks.

## 1.4.0

Dashboards answered by your own backend with `<source-api>`, and components that follow their attributes, so they work in React, Vue and Svelte as in a plain page. Nothing to change in dashboards, pages or Hosts written for 1.3.

### Added

- `<source-api url="/api/queries">` (`src/connectors/http-api.js`, in `bi-components.js`): a page of your own whose queries are answered by your backend, without a frame or DuckDB-WASM. The queries of a render leave together, as one `POST { ...body, queries: { id: QuerySpec } }`, answered with `{ answers: { id: { rows, meta } | { error } } }`. The cookies of the site go with it; a profile or a token goes in its `body` attribute (JSON) or its `body` / `headers` properties (an object, or a function called for each request). Changing one makes every component ask again.
- `default` on `<date-range-filter>` (a preset or two dates) and `<ui-filter>` (an option or the selected values of a dimension): the value at start, applied when the dashboard has none, so a page needs no script to set its initial period or options.
- Pages changed without reloading (mkdocs-material's instant navigation, single-page applications): each `<source-api>` added to the page installs a new `window.dashboard`, each `<source-table>` or `<source-view>` puts DuckDB-WASM back, and the components move to the new dashboard whenever one is installed, wherever the element is in the page.
- Example: [a dashboard with a FastAPI backend](https://unytics.io/bi-components/examples/fastapi-direct/), a Markdown page of this site, on the FastAPI server of the playground, used as it is.
- The FastAPI server of the playground allows the origins listed in `CORS_ORIGINS` (none by default), for a page served elsewhere during development.
- Components follow their attributes after the first render: a script or a framework (React, Vue, Svelte) that changes `measure`, `by`, `title`, `height`... gets the component updated, with no `key` to give. A component asks again only when its query changed, once for attributes changed together; otherwise it draws its last answer again. A `<ui-filter>` reads its values again, a `<source-table>` or `<source-view>` whose attributes change loads again and refreshes its components.
- A documentation page for [React, Vue and Svelte](https://unytics.io/bi-components/guides/frameworks/): the tags in a component, data from the state of the application, `<source-api>` with a token, a sandboxed dashboard in a component, TypeScript.

### Changed

- The documentation site is organized around the three setups, named the same way everywhere: a static page (`<source-table>`), your backend (`<source-api>`) and the sandbox (`embedDashboard`). Its menu is Home, Examples, Components, Guides. [Get started](https://unytics.io/bi-components/guides/) compares the setups, each has its guide, and new pages cover what a server receives and returns ([Answer the queries](https://unytics.io/bi-components/guides/query-engine/)), [custom charts and scripts](https://unytics.io/bi-components/guides/custom-charts/), [Python](https://unytics.io/bi-components/guides/python/), [install and versions](https://unytics.io/bi-components/guides/install/) and the [security model](https://unytics.io/bi-components/guides/security/). [Components](https://unytics.io/bi-components/components/) lists the attributes of every tag. The previous addresses (`get_started/`, `integrations/`, `architecture/`...) redirect to the new pages.

### Fixed

- In React 19, a component with a `by` attribute (`<bar-chart by="country">`) threw `Cannot set property by ... which has only a getter`: React 19 gives a prop as a property when the element has one of that name. `by` can now be set, and writes the attribute. A test checks that no other property of a component is named like one of its attributes without accepting a value.
- In React 19, `<source-api body='{"profile": "emea"}'>` sent no body: React 19 gives the JSON text to the `body` property, which took it as an object. The property now also takes JSON text, as the attribute does.

## 1.3.0

Two files, each with one job. A static page needs one script tag and no code. A Host imports `embedDashboard` from a small file, and its frames load the components by their address, so a page with many dashboards downloads them once. Dashboards are not affected; pages of your own and Hosts written for 1.2 have a few lines to change (see Removed).

### Added

- `dist/bi-components-host.js` (15 KB, ES module): `embedDashboard`, `restrictFilters` and `validateTableSpec`, for your page. It is what `import ... from 'bi-components'` gives on npm.
- The `components` option of `embedDashboard`: the address of `bi-components.js`, which each frame loads. By default, the file next to `bi-components-host.js`.

### Changed

- `dist/bi-components.js` is a classic script that starts itself: `<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>`, with no code to write. In a page of your own it defines the components and puts `window.dashboard` and `window.echarts` in the page. In a frame of `embedDashboard`, which marks its document with `<meta name="bi-components" content="embedded">`, it asks the Host for data. On npm: `import 'bi-components/components'`.
- A frame loads `bi-components.js` by its address, instead of a copy written in its `srcdoc`. The policy of the frame names that one file; `data:` addresses are no longer allowed. The browser downloads the file once for every frame and every dashboard.
- DuckDB-WASM is downloaded when the first table or query of a page needs it, no longer when the page starts: a page with no `<source-table>` downloads none of it.
- `src/bi-components.js` (previously `src/frame.js`) is the same file as a module, without any build: `<script type="module" src=".../src/bi-components.js">`. `src/bi-components-host.js` (previously `src/host.js`) is the source of `dist/bi-components-host.js`: a Host imports the built file.
- Releases are published on npm with Trusted Publishing: no token is stored, and each version carries provenance (the commit and workflow that built it).
- README: the two ways to use the components (a script tag in a page of your own, `embedDashboard` in your application), with where to get them (site, jsDelivr, npm). Its images and links work on the npm page.
- The Python examples import `bi-components-host.js`. `BI_COMPONENTS_URL` gives the address of another `bi-components.js` (for your own build: `http://localhost:8000/dist/bi-components.js`); the value `inline` is gone, and the playground's image no longer carries a build.

### Removed

- `defineComponents()`. `import { defineComponents } from '.../bi-components.js'; defineComponents();` becomes `<script src=".../bi-components.js" defer></script>`; a custom script that awaited it reads `window.dashboard` in a `<script type="module">` placed after.
- `embedDashboard` and `restrictFilters` are no longer in `bi-components.js`: import them from `bi-components-host.js`.
- The `dictionary` option of `embedDashboard`. The Host still checks the shape of every query (lists of plain names, plain filter values, bounded limits); which names exist is for your engine to say, as it has to anyway. Refuse an unknown name in `resolveQuery` or in your server: the message of the error it throws is shown in the component that asked, and can be given back to the model. Passing `dictionary` is now an error, so no Host believes it still applies.
- The `allowTableMode` and `tables` options. Table-mode queries (SQL expressions on a table) reach `resolveQuery`, after the obvious checks the Host still makes: a plain table name, one expression each, no statement, sub-query, comment or `;`, no call to a function outside a list of safe ones. Which table and columns exist, and who may read them, is for `resolveQuery`: refuse `spec.mode === 'table'` there if your engine does not take it (the Python examples' servers do), or call `validateTableSpec(spec, { sales: ['date', 'revenue'] })`, now exported by `bi-components-host.js`, which refuses any other table or column as `tables` did. Passing either option is an error, with that explanation.
- The `namedQueries` option. A named query reaches `resolveQuery` as `{ mode: 'named', name, filters, date_range, params }`, with the filters and period of the viewer as the Host holds them: build the query there, and throw for a name you do not know. `dashboard.query('region_profile')` still works in a dashboard: it is short for `{ mode: 'named', name: 'region_profile' }`. A Host that tested `typeof spec === 'string'` tests `spec.mode === 'named'` instead.

## 1.2.0

One built file for every page: a Host calls one function to embed a dashboard, a page of your own one function to get the components. Hosts written for 1.1.0 have a few lines to change (see Changed and Removed); dashboards and pages of your own are not affected.

### Added

- `embedDashboard(container, options)`: creates the sandboxed iframe in `container`, writes the dashboard in it with the components, and answers its queries. It takes the options `HostBridge` took except `enforce`, plus `html`, `resources`, `css`, `theme`, `lang` and `title`, and refuses an option it does not know. It returns a handle: `setState`, `load(html)` for another dashboard (selection reset, late answers of the previous one dropped), `configure(rules)`, `state`, `destroy`.
- `dist/bi-components.js`: the one file to import, with `embedDashboard`, `defineComponents`, `restrictFilters` and, as text, what a sandboxed frame runs: the components of a dashboard, with ECharts and ssf. Built from `src/` by `npm run build`, published on this site (`https://unytics.io/bi-components/dist/bi-components.js`) and on npm (`bi-components`).
- `defineComponents()`: the same file in a page of your own. `import { defineComponents } from '.../bi-components.js'; defineComponents();` defines every component and installs the DuckDB-WASM connector, which is downloaded from jsDelivr when it is called. It returns a promise of `window.dashboard`; ECharts is on `window.echarts`. Importing the file defines nothing: a Host page keeps its own tags. The modules of `src/` still work as they are, without any build.
- `resources`: stylesheets (`.css`) and classic scripts (`.js`) every dashboard gets, such as a CSS framework or your design system. The frame downloads them, and its policy names each file: not its domain, not another version.
- A reference page: [Libraries and CSS of the frame](https://unytics.io/bi-components/guides/sandbox/).
- The playground gives its dashboards daisyUI and Tailwind. Its recorded dashboards contain no CSS, and a new conversation shows tabs, a band of figures and a ranking written with their classes.

### Changed

- `new HostBridge({ iframe, ... })` + `iframe.srcdoc = buildSrcdoc({ body, ... })` become `embedDashboard(container, { html, ... })`. Give it the element the iframe goes in, not an iframe. `bridge.setState` becomes `dashboard.setState`.
- Import from `dist/bi-components.js`, no longer from `src/connectors/host-bridge.js`.
- Your rules (row-level security with `restrictFilters`, cache keys) go in `resolveQuery`, which gets every validated query: `enforce: (spec) => rules(spec)` becomes `resolveQuery: (spec) => engine(rules(spec))`.

### Removed

- `HostBridge`, `buildSrcdoc`, `buildCsp`, `buildDashboardDocument` and the sanitizers are no longer exported: `embedDashboard` and `restrictFilters` are the public API.
- `enforce`. It did nothing `resolveQuery` cannot do, and it was skipped for named queries given as a list of ids, which reach `resolveQuery` as they are: a Host relying on it could leave those queries without its rules. Passing it is now an error, so no Host keeps it by mistake.
- `bundleModules`, and the `modules` and `importMap` options. The frame no longer receives a list of modules.
- `libraries: 'jsdelivr'` and `libraries: { origin }`, which allowed the frame to request any file of a domain. Anyone can publish on jsDelivr, so a hostile dashboard could use it to send data out. A dashboard that imported another library from jsDelivr gets ECharts on `window.echarts`; anything else goes in `resources`.

## 1.1.0

Library upgrades. Dashboards keep the same look and the same figures: every example was compared before and after, component by component and pixel by pixel.

### Changed

- **DuckDB-WASM 1.32.0** (DuckDB 1.4.3, was 0.9.2) in the standalone connector: two years of SQL features and fixes.
- **Apache ECharts 6.1.0** (was 5.6.0). The `app` theme pins the few sizes that changed (line symbols, pie label lines, legend spacing), so charts look the same. Custom charts that use another theme get the new ECharts defaults, for instance a legend at the bottom.
- The standalone connector no longer loads the Flechette library: results are decoded by the Arrow reader shipped with DuckDB-WASM.

- The playground has one interface and two interchangeable servers, FastAPI (the live one) and Streamlit. The first Streamlit example is now `streamlit-basic`.

### To know

- With the new DuckDB, the **Parquet** and **JSON** readers are extensions that the browser downloads from `extensions.duckdb.org` the first time a page reads such a file. CSV files and records pushed by a script need nothing. A page that must work without access to that domain should use CSV.
- List columns are now real arrays in query results (they were array-like objects).
- Interval columns are not converted to a usable value: cast them in SQL (for instance `epoch(interval)`).

## 1.0.0

First stable version. Compared with the `0.x` scripts published until now:

### Added

- `window.dashboard`: one small interface between components and data, installed by a connector. Custom scripts use it like the built-in components.
- Sandboxed frame for dashboards written by someone else (a model, another user): `iframe-bridge.js` in the frame, `HostBridge`, `bundleModules` and `buildSrcdoc` in your page. The frame has no network access; every query is validated by the Host, which applies row-level security with `restrictFilters`.
- Semantic mode: components without a `table` attribute ask for named measures and dimensions (`measure="revenue" by="country"`, `compare="yoy"`, `granularity="month"`).
- Direct queries from the sandbox, with SQL expressions checked against the columns you expose and a list of safe functions.
- New components and attributes: `<data-table>`, `<ui-filter>`, `<date-range-filter>`, `<pie-chart>`, `breakdown-by`, `stacked`, `horizontal`, `formats`, named formats (`eur`, `pct`, `int`, `dec`).
- Light and dark themes, CSS variables (`--bic-*`), an ECharts theme named `app` for custom charts.
- Playground: a chat with recorded conversations and the dashboards they produced, on Streamlit and DuckDB. A smaller Streamlit example with native widgets.

### Changed

- Labels and number formats are in English by default. Set `<html lang="fr">` (labels) or `variables.locale` (numbers) for another language.
- The project is named BI Components (formerly Static BI). Old addresses redirect.

### Compatibility

- Pages written for `0.x` keep working: `duckdb.js`, the historical tags and attributes are still supported.
- Pin the version you use: see [Get started](https://unytics.io/bi-components/guides/install/#versions).
