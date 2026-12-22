# Command line

Every command of the npm package and of the Python package, with its options. Node 18 or later runs the first ones with no install: `npx` takes them from the npm package. Each command prints its usage with `--help`.

| Command | What it does |
|---|---|
| [`bi-components validate`](#validate) | Checks the HTML of a dashboard. |
| [`bi-components test-engine`](#test-engine) | Runs the conformance cases against an engine. |
| [`bi-components eval`](#eval) | Scores the dashboards a model writes for a set of questions. |
| [`bi-components check-supabase`](#check-supabase) | Audits a Supabase project that answers the components. |
| [`bi-components render`](#render) | Renders the outputs of a dashboard: email, Teams, Slack, Google Chat, Excel, PNG. |
| [`bi-components manifest`](#manifest) | Writes what the Python package reads of components of your own. |
| [`bi-components bundle`](#bundle) | Builds a bundle of your own: the core, the components of the library you choose, yours. |
| [`python -m bi_components measures`](#python-measures) | Checks a file of measures, and writes it as JSON or as text for a model. |
| [`python -m bi_components render`](#python-render) | `bi-components render`, from the Python package. |
| [`python -m bi_components chat`](#python-chat) | Serves the chat kit on your data. |

The exit codes are the same everywhere: 0 when all is well, 1 when the command found a problem (a dashboard with an error, a case or a check that fails, an output that cannot be rendered), 2 for a wrong usage.

## `bi-components validate` { #validate }

``` text
bi-components validate <file.html | -> [options]
```

Checks a dashboard as [`validateDashboard`](validate.md#validatedashboardhtml-options) does: for a server in another language, a test or a continuous integration. `-` reads the standard input.

| Option | |
|---|---|
| `--setup page\|backend\|sandbox` | Where the dashboard runs: the `setup` option. With `sandbox`, what a sandboxed frame refuses is reported. |
| `--dictionary file.json` | `{ "measures": [...], "dimensions": [...], "attributes": [...] }`: the names the engine knows. |
| `--measures file.json` | A [file of measures](measures-file.md) in JSON, whose names and synonyms are the dictionary, instead of `--dictionary`. For a YAML file, write its JSON with [`python -m bi_components measures`](#python-measures). |
| `--tables file.json` | `{ "table": ["column", ...] }`: the tables and columns of the SQL expressions. |
| `--date-columns orders=date,returns=day` | The date column of the tables the page does not declare (`dateColumns`), or a JSON file `{ "table": "column" }` for a date column written with a comma. |
| `--capabilities file.json` | The [capabilities](query-contract.md#capabilities) of the engine (its answer to `{ "contract": 2, "mode": "capabilities" }`, refused if it is of another contract, or what it holds): its modes, comparisons and params are checked, and its dictionary and tables are used when `--dictionary`, `--measures` and `--tables` are not given. |
| `--components file.mjs` | A module whose default export, `({ define }) => ...`, defines [components of your own](define.md): their tags and attributes are checked as those of the library. `bi-components reference --components file.mjs` prints the reference a model reads, with them. |
| `--bundle file.manifest.json` | The manifest of a [bundle of your own](bundle.md): its components are known, and a component of the library it does not hold is an error (`not-in-bundle`). `bi-components reference --bundle` prints the reference of its components. |
| `--json` | Print `{ ok, errors, warnings }` as JSON, instead of one line per problem. |

``` bash
python -m bi_components measures measures.yaml --json > measures.json
npx bi-components validate dashboard.html --setup sandbox --measures measures.json
```

``` text
dashboard.html:2  error  missing-attribute  <bar-chart> needs a "measure" attribute. "metric" is not "measure". As in <bar-chart measure="revenue, margin_rate" by="region" format="revenue:eur, margin_rate:pct:line:right" sort-by="revenue desc" limit="10"></bar-chart>
dashboard.html:2  warning  unknown-attribute  <bar-chart> has no "metric" attribute: it is ignored. Did you mean "measure"?
1 error, 1 warning
```

Exit code: 1 when the dashboard has an error. Warnings do not change it.

## `bi-components test-engine` { #test-engine }

``` text
bi-components test-engine <url> [options]
```

Sends the queries the components send to the `<source-api>` endpoint of an engine, one `POST` per case, and checks the answers: [Test your engine](query-contract.md#test-your-engine) says what each case checks and when it is skipped.

| Option | |
|---|---|
| `--header "Name: value"` | A header of every request, such as `"Authorization: Bearer ..."`. Repeat it for several. |
| `--body '{"profile": "manager"}'` | Fields sent next to `queries`, as the `body` attribute of `<source-api>` does: JSON, or `@file.json`. |
| `--capabilities file.json` | For an engine that does not answer `{ "mode": "capabilities" }`: what it accepts, written by hand. |
| `--measure name`, `--dimension name` | The names of the cases, instead of the first measure and the first dimension of the capabilities. |
| `--comparison name` | The comparison of the case `comparison`, instead of `prev_period`, `yoy` or `mom`, in this order. |
| `--timeout seconds` | How long to wait for each request (30). |
| `--json` | Print `{ ok, url, capabilities, names, results: [{ id, title, status, reason, notes }] }`. `notes`: what passes but deserves a look, printed under the case otherwise (a `variation` column that differs from the one computed from `previous`, for instance). |

``` bash
python -m bi_components chat --data orders=orders.csv &     # an engine, on http://127.0.0.1:8000/api/queries
npx bi-components test-engine http://127.0.0.1:8000/api/queries
```

``` text
pass  capabilities            modes semantic; 3 measures, 4 dimensions
pass  key-figure              rows = 3836
...
http://127.0.0.1:8000/api/queries: 11 passed, 0 failed, 0 skipped
```

Exit code: 1 when a case fails. A skipped case is not a failure.

## `bi-components eval` { #eval }

``` text
bi-components eval <cases dir> --model <name> (--answers <dir> | --command "<shell command>" | --hook <file.mjs>) [options]
```

Scores the dashboards a model writes for the questions of a set: validity, correctness of the queries they send, cost. How the runner works, how to plug your model and how to write a set: [Evaluations](evals.md#evaluations).

| Option | |
|---|---|
| `--answers <dir>` | Recorded answers: `<dir>/<case id>.html`, the HTML of each dashboard, or the whole answer of the model (its `` ```html `` block is taken). |
| `--command "<command>"` | A shell command run once per case: the prompt on its standard input, the answer on its standard output. See [Plug your model](evals.md#plug-your-model). |
| `--hook <file.mjs>` | A module whose default export is `async ({ system, question, testCase, model }) => answer`. |
| `--model <name>` | The name of the model, in the tables (by default the name of the answers folder, or `model`). |
| `--save-answers <dir>` | Write each answer to `<dir>/<case id>.html`: a run `--answers` replays. |
| `--out <dir>` | Write `<model>.json` (every case: its errors, the expected queries missed, the queries sent) and `<model>.md` (the table) there, instead of printing the table. |
| `--baseline <file.json>` | An earlier `<model>.json` of the same answers: exit with 1 when a case that was valid is not anymore. |
| `--only <text>` | The cases whose id contains this text. |
| `--engine <url>` | Your engine answers the queries of the dashboards, instead of DuckDB on the data of the set: one `POST { "queries": { id: query } }` per query, as `<source-api>` sends. |
| `--no-render` | Validity and cost only: no browser, no correctness. |
| `--print-prompt` | Print the system prompt of the set, and stop. |
| `--timeout <ms>` | How long a dashboard may take to render (20,000). |
| `--json` | Print the results as JSON. |

Rendering needs Playwright and DuckDB-WASM, which `bi-components` does not install: `npm install --no-save playwright @duckdb/duckdb-wasm`, then `npx playwright install chromium`. The sets are in the repository, not in the npm package.

``` bash
npx bi-components eval evals/public --answers evals/answers/blind-run --no-render
```

Exit code: 0, or 1 when `--baseline` finds a case that is not valid anymore.

## `bi-components check-supabase` { #check-supabase }

``` text
bi-components check-supabase --db-url <postgres url> [--json]
```

Audits a Supabase (or Postgres) database that answers the components with `sql/supabase/install.sql`. It only reads the catalog: [what it checks](supabase.md#the-audit).

| Option | |
|---|---|
| `--db-url <url>` | The connection string of the database (Project Settings > Database > Connection string), or the environment variable `DATABASE_URL`. Connect as `postgres`, or a role that reads the catalog. |
| `--json` | Print `{ ok, checks }` as JSON. |

It needs the Postgres driver, which `bi-components` does not install. Without it, run `sql/supabase/audit.sql` in the SQL editor of the project.

``` bash
npm install pg
npx bi-components check-supabase --db-url "postgresql://postgres:...@db.abcdefgh.supabase.co:5432/postgres"
```

Exit code: 1 when a check fails.

## `bi-components render` { #render }

``` text
bi-components render plan <file.html | -> [--today YYYY-MM-DD] [--timezone zone] [--output id|kind ...] [--answers answers.json]
bi-components render <file.html | -> --answers answers.json [options]
bi-components render --stdin
```

Renders the [outputs](outputs.md) a document declares, in three steps. It sends nothing: your server delivers.

1. `plan` prints the queries of the outputs, with the filters frozen at their defaults, as JSON: `{ as_of, timezone, state, selection, complete, queries: [{ key, spec, components }], outputs: [{ id, kind, queries }] }`. Each `spec` says its `contract`, as every query. A query the outputs share is in it once.
2. Your engine answers `plan.queries`, with your credentials, into the [answers file](outputs.md#the-answers-file), with `"contract": 2`. A file of another contract, or without one, is refused with exit code 2. When `complete` is false (a [dashboard script](outputs.md#dashboard-script)), run `plan` again with `--answers` and the file so far, and add the answers of the queries it gives, until it is true.
3. Without `plan`, the outputs are written: `email.eml`, `email.html`, `teams.json`, `teams.message.json`, `slack.json`, `google_chat.json`, `<file-name>.xlsx`, `<file-name>.png`, and `report.json`, the verdicts of each output, its size and its messages.

| Option | |
|---|---|
| `--today YYYY-MM-DD` | The day the periods are computed from: today in `--timezone` for `plan`, `as_of` of the answers for a render. |
| `--timezone zone` | The IANA time zone of today and of "Data at" (`UTC`). |
| `--output id\|kind` | Only this output (repeat it); all by default. |
| `--answers file.json` | The answers of the plan. With `plan`: those known so far, for the queries still missing. |
| `--link https://...` | The address of "Open the dashboard" (wins over the `link` attribute). |
| `--link-host host` | Links only to this host (repeat it). |
| `--allow-errors` | Render an output whose queries failed, with "Not available" in their place. |
| `--out dir` | Where the files go (`.`). |
| `--json` | Print `{ ok, report, files }` (files base64-encoded) instead of writing files. |
| `--stdin` | Read one request `{ "command": "plan" \| "render", "html", "answers", "options" }` on the standard input, and write one JSON result. |
| `--components file.mjs` | A module that defines [components of your own](define.md), loaded before the plan or the render (repeat it). |
| `--bundle file.json` | The manifest of a [bundle of your own](bundle.md): a component of the library it does not hold is asked nothing and drawn nowhere. Its own components are written as their manifest says; an image of one (email, PNG) needs the module that draws it, with `--components`. |

``` bash
npx bi-components render plan page.html --today 2026-12-14 --timezone Europe/Paris > plan.json
# your engine answers plan.queries into answers.json
npx bi-components render page.html --answers answers.json --link https://example.com/dashboards/sales --out outputs/
```

Exit code: 1 when an asked output has an error: nothing incomplete is sent by default. Charts as images need `echarts` and `@resvg/resvg-wasm`, optional dependencies of the npm package.

## `python -m bi_components measures` { #python-measures }

``` text
python -m bi_components measures <file.yaml | file.json> [--json]
```

Checks a [file of measures](measures-file.md), and prints the [text a model reads](measures-file.md#the-text-for-a-model), or with `--json` the file as JSON: what `bi-components validate --measures` and `src/measures.js` read, since JavaScript reads no YAML. A YAML file needs `pip install "bi-components[yaml]"`.

``` bash
python -m bi_components measures measures.yaml
```

``` text
Measures:
- revenue: Revenue, eur. Revenue of the orders, before discounts. Also: sales, turnover.
- orders: Orders, int. Number of orders. Also: order_count.
...
```

Exit code: 1 when the file is refused, with every problem.

## `bi-components manifest` { #manifest }

``` text
bi-components manifest --components file.mjs [--components other.mjs]
```

Prints, as JSON, the components a module defines (those of the library left out): `{ contract, library_version, tags, components }`, `tags` their entries of the manifest, `components` what the outputs do with each. Save it next to the module: the validator, the reference and the outputs of the Python package read it (`components=`, [Components of your own](define.md#the-validator-and-the-reference)), with no Node. Write it again when a definition changes, or for another `contract`.

## `bi-components bundle` { #bundle }

``` text
bi-components bundle <entry.js> -o <folder>/bi-components-<name>.js
```

Builds a page bundle of your own from an entry that imports `bi-components/core`, the components of the library it
holds (`bi-components/tags/<tag>`) and its own, and writes its manifest beside it,
`bi-components-<name>.manifest.json`, with the files it loads from its folder. Needs `esbuild` in your project. See
[A bundle of your own](bundle.md). Exit code: 1 when the bundle cannot be built (a composition without the components
it draws with, a tag that is not one of the library), with what to import.

## `python -m bi_components render` { #python-render }

``` text
python -m bi_components render plan <file.html> [options]
python -m bi_components render <file.html> --answers answers.json [options]
```

[`bi-components render`](#render), with the same arguments, the same files and the same exit codes, run by the renderer of the Python package: a wheel of your platform carries it, so no Node is needed; the pure wheel runs it with the system's `node`; `BIC_RENDER_BIN` names one of your own. In Python, [`Artifact.render`](python/outputs.md#outputs) does the same without the command line.

``` bash
python -m bi_components render page.html --answers answers.json --out outputs/
```

## `python -m bi_components chat` { #python-chat }

``` text
python -m bi_components chat [--model module:function] [--measures file.yaml] [--data file.csv] [options]
```

Serves the [chat kit](../guides/chat-kit.md) on your data, with Starlette: the page, the library and [the routes](python/conversation.md#routes) (`GET /api/settings`, `POST /api/ask`, `POST /api/queries`, the conversations, artifacts and skills). A starting point, to copy and adapt ([`create_chat_app`](python/conversation.md#chat)). It serves one person, on their own machine: every row (`caller=lambda request: Caller(rights=None, artifacts=store)`), and the default tools with `save_artifact`. It needs `pip install "bi-components[chat]"`.

| Option | |
|---|---|
| `--model module:function` | The model: `ask(*, system, messages, tools)`, as for [`Agent`](python/conversation.md#agent). Without it, the page says no model is connected. |
| `--measures file.yaml` | A file of measures (YAML or JSON), on DuckDB. Without it, the measures are guessed from the columns. |
| `--data [table=]file.csv` | A CSV, Parquet or JSON file, as a table. Repeat it for several. |
| `--engine module:attribute` | An engine of yours, or a function that returns one, instead of the file of measures (`measures`, the default). |
| `--instructions text` | What the model is told of the data, after the instructions of the tools (`instructions=` of `create_chat_app`). |
| `--title text` | The title of the page (`BI Components chat`). |
| `--bundle bi/bi-components-acme.js` | A [bundle of your own](bundle.md#in-a-conversation), its manifest beside it: the visuals and the panel load it, the model writes its components (`bundle=` of `create_chat_app`). |
| `--artifacts folder` | Where the dashboards the model saves are kept: a temporary folder by default. |
| `--host`, `--port` | Where it listens (`127.0.0.1`, `8000`). |

``` bash
pip install "bi-components[chat]"
python -m bi_components chat --model my_models:ask --measures measures.yaml --data orders=orders.csv
```
