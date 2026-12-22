# Validator and JSON form

`validateDashboard` checks the HTML of a dashboard before anyone sees it, and the JSON form writes the same dashboard as data, for a tool. Both run in a browser or in Node, and run nothing of the dashboard. The command line: [`bi-components validate`](cli.md#validate). In Python: [`Artifact.validate`](python/artifacts.md#check-a-dashboard-before-you-show-it).

| Import | Exports |
|---|---|
| `bi-components/validate` (`src/validate.js`) | `validateDashboard`, `SETUPS` (`['page', 'backend', 'sandbox']`) |
| `bi-components` (`dist/bi-components-host.js`) | `validateDashboard`, `dashboardToHtml`, `dashboardFromHtml`, `validateDashboardJson`, `dashboardJsonSchema`, `DashboardJsonError` |
| `bi-components/dashboard-json` | The JSON functions, in Node |

The other exports of these files may change without notice.

## `validateDashboard(html, options)` { #validatedashboardhtml-options }

Checks the HTML of a dashboard before it is shown: what a browser would ignore without any error, such as a tag that does not exist (`<scatter-plot>` for `<scatter-chart>`), a self-closed tag (`<bar-chart ... />`, which swallows the rest of the page) or an attribute that does not exist (`group-by`). It reads text and runs nothing, in a browser or in Node. The code of `<script>` blocks is not checked. Your application still checks every query.

``` js
import { validateDashboard } from 'bi-components/validate';  // also exported by bi-components-host.js

const { ok, errors, warnings } = validateDashboard(html, {
  setup: 'sandbox',
  dictionary: { measures: ['revenue'], dimensions: ['region'], attributes: ['city'] },
  tables: { sales: ['date', 'region', 'revenue'] },
});
// A model has no elements or attributes of its own: for it, these warnings are mistakes too
const problems = [...errors, ...warnings.filter((warning) => ['unknown-tag', 'unknown-attribute'].includes(warning.code))];
const report = problems.map((problem) => `line ${problem.line}: ${problem.message}`).join('\n');   // for the model
```

| Option | |
|---|---|
| `setup` | `'page'`, `'backend'` or `'sandbox'`. With `'sandbox'`, what a sandboxed frame refuses is reported. |
| `dictionary` | `{ measures, dimensions, attributes }`, each a list of names. The names used by the components without `table` are checked against it. `synonyms`, `{ turnover: "revenue" }`, is optional: a word of it gets its name suggested (`Did you mean "revenue"?`) before the closest spelling. `measuresDictionary(model)` of `src/measures.js` builds the whole dictionary from a [file of measures](measures-file.md). |
| `tables` | `{ table: [columns] }`. The expressions of the components with `table` are checked against it, as [`validateTableSpec`](embed-dashboard.md#validatetablespecquery-tables) does. So is a date column that comes from a `<source-table>` or from `dateColumns`. |
| `dateColumns` | `{ table: column }`, as `compileSQL` takes it: the date column of the tables the page does not declare (a Host, a backend). |
| `capabilities` | What the engine answered to `{ mode: 'capabilities' }`, from [`fetchCapabilities`](query-contract.md#reading-it): the modes, comparisons and params it accepts are checked, and its dictionary and tables are used when `dictionary` and `tables` are not given. `null` (an engine that does not answer): nothing more is checked. |
| `frozenOnly` | `true` for a visual of the conversation (the result of `show_dashboard`): every component that shows data reads a result of `query_data` (`table="q_..."`), and the page has no filter (`not-frozen`, `frozen-filter`). In Python: `frozen_only=True`. |
| `figures` | `true` for a page a model wrote: a number typed in the text of a `<bi-markdown>` is a warning (`markdown-figure`), since a `<bi-value>` would ask the engine. In Python: `figures=True`. A page written by hand is not warned. |
| `bundle` | The manifest of a [bundle of your own](bundle.md), or the file of [`bi-components manifest`](cli.md#manifest): its components are checked as those of the library, and a component of the library the bundle does not hold is an error (`not-in-bundle`). In Python: `components=`. |

Every option is optional: the checks that need one are skipped without it. A `dictionary`, `tables`, `dateColumns` or `capabilities` of another shape throws, and so does an unknown `setup`: a check is never skipped without a word. `ok` is `false` when there is an error. Each error and warning is an object a model can act on:

``` json
{
  "code": "missing-attribute",
  "line": 12,
  "tag": "bar-chart",
  "attribute": "measure",
  "message": "<bar-chart> needs a \"measure\" attribute. \"measure\" is not \"measure\". As in <bar-chart measure=\"revenue, margin_rate\" by=\"region\" format=\"revenue:eur, margin_rate:pct:line:right\" sort-by=\"revenue desc\" limit=\"10\"></bar-chart>"
}
```

| Error | Case |
|---|---|
| `self-closed-tag` | `<bar-chart ... />`: HTML does not close a custom element this way. |
| `unclosed-tag` | A component, or another custom element, without its closing tag. |
| `invalid-value` | A value that is not one of the choices of the attribute, not a whole number, or not JSON. |
| `missing-attribute` | A tag without an attribute it needs: `measure` on a chart, `dimension` on a `<value-filter>`, `option` on an `<option-filter>`. When an unknown attribute looks like it (`metric`), the message says so. |
| `several-measures` | Several measures on a component that shows one, or not two on a `<scatter-chart>`, or one on a `<funnel-chart>` or a `<waterfall-chart>` without `by`. |
| `conflicting-attributes` | `repeat-by` with `breakdown-by`, or with several measures. |
| `wrong-mode` | An attribute for SQL expressions (`where`, `date-column`...) without `table`, or an attribute for named measures (`compare` on a chart) with `table`. |
| `renamed` | A tag, an attribute or a value of an earlier version, which no component reads any more: `measures`, `<ui-filter>`, `value`, `order_by`, `<table-chart>`, `<inline-value>`, `time="auto"`, `class="bic-row"`... The message gives what to write. |
| `unknown-measure`, `unknown-dimension` | With `dictionary`, or the dictionary of `capabilities`: a name that is not in it. |
| `mode-not-accepted` | With `capabilities`: a tag with `table` for an engine that does not accept SQL expressions, or a measure (or a `<value-filter>` without `choices`) for one that does not accept named measures. |
| `frozen-filter` | A `<period-filter>`, `<value-filter>` or `<option-filter>` in a dashboard with a component that reads a result of `query_data` (`table="q_..."`), or in any dashboard with `frozenOnly`: frozen figures are never filtered. |
| `not-frozen` | With `frozenOnly` (a visual of the conversation, `show_dashboard`): a component that shows data and reads no result of `query_data`. A live dashboard is an artifact. |
| `frozen-script` | With `frozenOnly`: a [`<script type="dashboard">`](outputs.md#dashboard-script). The figures of a visual never change, and it asks no query. |
| `comparison-not-accepted` | With `capabilities`: a `compare`, or a choice of `<option-filter option="period_comparison_method">`, that is not one of its comparisons. |
| `unknown-param` | With `capabilities`: a `param-*` attribute it does not read. |
| `invalid-table-query` | With `table`: an expression a Host refuses (a statement, a sub-query, an unsafe function), or with `tables`, an unknown table or column. Without `tables`, skipped with `setup: 'page'`, where the SQL is yours. |
| `not-allowed-in-sandbox` | With `setup: 'sandbox'`: a `where` attribute, `<source-table>`, `<source-api>`, and `<source-view>` unless the engine takes [views](../guides/measures-and-sql.md#views-written-by-the-model) (`views` in its capabilities). |
| `view-name`, `view-too-long`, `view-limit`, `view-date-column` | With an engine that takes views: a `<source-view>` without a plain name, or with the name of a table, a name given twice, more than 20,000 characters, more views than its `max_views`, or a `date-column` that is not a column of the view. |
| `view-syntax`, `view-not-select`, `view-table`, `view-table-function`, `view-function` | The same, read by the server (Python `Artifact(html=html).validate(engine)`, an engine with views): SQL that does not parse, not one SELECT (a `DELETE`, two statements), a table outside its list, a table function (`read_csv`), a function a view may not call. The browser checks the shape only: the server reads the SQL. |
| `dashboard-script` | Two `<script type="dashboard">`, one with a `src`, or one that uses what it [does not have](outputs.md#dashboard-script): an event, `toLocaleString`, `localeCompare`, the size of an element. |
| `static-data` | A [`<static-data>`](components.md#static-data) whose content is not a list of rows, is empty with no dashboard script to fill it, has more than 1,000 rows, a wrong name or one given twice; a component that asks its rows a column they do not have, several rows for one value of `by`, or what they cannot give (`time`, `compare`, `totals`...). |
| `missing-date-column` | With `table`: `time` on a chart or a `<bar-chart-grid>`, `sparkline` or `compare` on a `<score-card>`, or a `sparkline` column in the `format` of a `<data-table>`, on a table with no date column. The date column is the `date-column` of the component, else of the `<source-table>` or `<source-view>` of that name, else of `dateColumns`. A table the page does not declare is checked only with `dateColumns`. |
| `markdown-placement`, `markdown-tag`, `markdown-link`, `markdown-size`, `markdown-values` | A [`<bi-markdown>`](components.md#text) inside a paragraph, a heading or a component; an element other than `<bi-value>` in its text (its text is shown as text, a `<script>` is not shown); a link to an address other than `https:`, `http:` or `mailto:` (shown as text); more than 20,000 characters; more than 100 `<bi-value>`. |

| Warning | Case |
|---|---|
| `external-resource` | With `setup: 'sandbox'`: a `<script src>`, `<link href>`, `<img src>` or `<iframe src>` with an address, which the frame cannot load. |
| `ignored-in-sandbox` | With `setup: 'sandbox'`: a `<url-state>`, which does nothing in a frame. The app keeps the selection in its address with `readUrlState` and `writeUrlState`. |
| `period-ignored` | A `<period-filter>` in the page, and a component with `table` whose table has no date column (same rule as `missing-date-column`): the period does not filter it. |
| `unknown-attribute` | An attribute the tag does not have, close to one it has (`group-by` for `by`, `granularty`): it is read by nobody. Any other attribute is accepted without a word (`onclick`, `x-data`, `hx-get`): the page may use it. |
| `row-children` | A `<bi-row>` with fewer than two elements: a row of one is a column. |
| `unknown-tag` | A custom element that is not a component. A page may define its own, so it is accepted and its attributes are not checked. The message names the closest component, in case it was a mistake. |
| `no-component` | The document has no component at all. |
| `script-not-in-outputs` | A page with an output whose ordinary `<script>` changes the page (`textContent`, `innerHTML`, `append`, `remove`... on an element of `document`): the outputs will not show it. Write it in a [`<script type="dashboard">`](outputs.md#dashboard-script). |
| `markdown-table`, `markdown-image`, `markdown-entity`, `markdown-empty`, `markdown-values` | In a `<bi-markdown>`: a Markdown table or an image (shown as text, nothing loaded), a named entity the outputs do not read (`&copy;`: write the character), no text, more than 20 `<bi-value>`; `value-placement`: a `<bi-value>` alone in a block, outside a sentence. With `figures`, `markdown-figure`: a number typed by hand. |

The rules come from the [manifest](generative-ai.md#the-system-prompt) of the library, so they follow each release. Which model, which prompt? [Evaluations](evals.md) measure how many dashboards of a model pass the validator.

## The JSON form { #the-json-form }

The same tags as JSON, one to one with the HTML, for what speaks JSON: the input or the result of a tool, a catalog of A2UI, a structured output. Exported by `bi-components-host.js`, and by `src/dashboard_json.js`, which runs in Node.

``` js
import { dashboardToHtml, dashboardFromHtml, validateDashboardJson, dashboardJsonSchema } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

dashboardToHtml([{ tag: 'bar-chart', measure: 'revenue', by: 'country', horizontal: true }]);
// -> '<bar-chart measure="revenue" by="country" horizontal></bar-chart>'
```

A dashboard is a list of nodes, or `{ "dashboard": [nodes] }`. A node is a text, or an object: `tag`, its attributes, and the nodes it holds in `children`. An attribute is a text, a number, or `true` for an attribute written without a value; `false` and `null` leave it out. The key is `tag` and not `type`, since `<value-filter>` has an attribute named `type`.

| Function | |
|---|---|
| `dashboardToHtml(json)` | The HTML, one element per line. Throws a `DashboardJsonError` whose `errors` are `{ path, message }`: `dashboard[1].children[0].measure: an attribute is a text, a number or true, not a list`. It checks the shape only: what the tags mean is the job of the validator. |
| `dashboardFromHtml(html)` | The JSON of the HTML: integers as numbers, an attribute without a value as `true`, comments and blank text left out. `dashboardToHtml(dashboardFromHtml(html))` gives the same dashboard. |
| `validateDashboardJson(json, options)` | [`validateDashboard`](#validatedashboardhtml-options) on its HTML, with the same options: `{ ok, errors, warnings, html }`, and each problem has the `path` of its node. A problem of shape is an error of code `json`. |
| `dashboardJsonSchema(options)` | The JSON Schema (2020-12) of `{ "dashboard": [nodes] }`, written from the manifest: one definition per tag, with its attributes, the values of each enum and the attributes it requires, and the elements of the layout (`div`, `h2`, `p`...) with `class`. `{ descriptions: false }` leaves out the descriptions of the attributes: about 20 kB instead of 70, for the input of a tool whose model reads the [reference](generative-ai.md#the-system-prompt) in its prompt. |

### In a tool { #json-instead-of-html }

A tool takes JSON, and so do A2UI and structured outputs. The same dashboard as JSON:

``` json
{ "dashboard": [
  { "tag": "div", "class": "grid grid-cols-2 gap-4", "children": [
    { "tag": "score-card", "measure": "revenue", "compare": "year" },
    { "tag": "bar-chart", "measure": "revenue", "by": "country", "horizontal": true }
  ] }
] }
```

Give the model `dashboardJsonSchema({ descriptions: false })` as the input of a tool, and the [reference](generative-ai.md#the-system-prompt) in its prompt. Check what it wrote with `validateDashboardJson`: each error has the path of its node (`dashboard[0].children[1]`), which the model finds more easily than a line. Show it with `embedDashboard(container, { json, resolveQuery })`. The [**Vercel AI SDK** example](../examples/code/ai-sdk.md) draws a dashboard as the result of a tool, in a React app: the tool `showDashboard` takes the JSON form.

On **CopilotKit**, the same tool is a frontend tool that takes the HTML. Its handler answers the model with the errors, its render draws a dashboard that passed. `Dashboard` calls `embedDashboard`, as in the AI SDK example:

``` tsx
const check = (html) =>
  validateDashboard(html, { setup: 'sandbox', capabilities });

useFrontendTool({
  name: 'show_dashboard',
  description: 'Shows a dashboard. html: BI Components tags. Fix its errors.',
  parameters: z.object({ html: z.string() }),
  handler: async ({ html }) => {
    const { ok, errors } = check(html);
    if (ok) return 'Shown.';
    return errors.map((e) => `line ${e.line}: ${e.message}`).join('\n');
  },
  render: ({ args, status }) =>
    status === 'complete' && check(args.html).ok ? <Dashboard html={args.html} /> : null,
});
```

An agent built on A2UI or json-render places components from a catalog instead: see [Generative UI catalogs](generative-ui-catalogs.md).
