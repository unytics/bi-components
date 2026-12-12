# Reports as code

[Evidence](https://evidence.dev), [dbt Charts](https://dbtcharts.com) and [Mosaic](https://idl.uw.edu/mosaic/) let developers write reports and visualizations as text, versioned in Git. Each tag or chart writes its own query, as in BI Components, and Evidence and dbt Charts were designed so that a model can write the page too.

They differ from BI Components on one point, and it decides most cases: **what a page holds, and who runs it**. Their pages hold SQL, run with one identity (the project's connection, or a data server that runs any statement), so the author must be trusted with that identity, and readers see the same rows. A BI Components dashboard holds names of measures, or one SQL expression per attribute, never a statement; your server answers each query as the person looking. That suits a customer reading and a model writing; theirs suits a data team writing for colleagues.

## Evidence { #evidence }

Markdown pages with [Markdoc](https://markdoc.dev) tags and SQL blocks, in a project, served as a reporting site for your team: navigation, sign-in, PDF export, an AI agent. Evidence Core is open source (MIT, ECharts, like BI Components); Evidence Studio is the hosted platform on top.

Written in December 2026, from the source of Evidence Core (CLI 0.12.2), [its documentation](https://docs.evidence.dev) and its website.

<div class="compare" markdown>

| | Choose Evidence | Choose BI Components |
|---|---|---|
| You are building | A reporting site for your company | Dashboards inside your own product or site |
| Who writes dashboards | Your data team, with an agent | Your developers, your users, or a model answering a user |
| Who reads them | Colleagues who sign in to Evidence | The users of your application, already signed in to it |
| A query | A SQL statement written in the browser, run by the server with the identity of `connection.yaml` | A description, checked and answered by your server |
| Rights per viewer | Open source: one shared password, the same data for everyone. Studio: SSO, access per page, row-level security | Those of your application |
| In your product | An iframe on a page hosted by Studio (Enterprise plan); the self-hosted server refuses frames | Tags in your page, or a [sandboxed frame](../guides/model-in-your-app.md) |
| Price | Core free. Studio from $2,500 a month | Free |

</div>

**Where Evidence wins.** A place where your company reads its numbers: reports in Git, reviewed in pull requests, on a site with a menu, a search and a PDF button. Long reports: a value in a sentence, a section repeated for each region, a paragraph shown only when a query has rows, partials and components of your own. About 20 chart types (sankey, chord, treemap, radar, candlestick, calendar heatmap, maps), sparklines and conditional colors in tables, a benchmark in a key figure, fiscal years. `evidence validate` also checks the SQL. Scheduled e-mails and Slack messages in Studio. Its [analytics agent](https://evidence.dev/product/analytics-agent) also answers in Slack, Claude Desktop and ChatGPT, and its MCP server opens your reports to other clients.

**Where BI Components wins.** It lives in your page. A static page on a file needs no server; Evidence no longer builds a static site and needs a warehouse and a running server. The viewer is your user. The whole dashboard can be untrusted: Evidence sandboxes three tags of a page (`html`, `custom_echart`, `custom_map`) to protect the page from a script, BI Components sandboxes the whole dashboard to protect the application from its author. Every chart filters the page on a click; in Evidence each chart names the filters it follows. One request per render, however many components.

The API given to custom code is nearly the same on both sides: `evidence.query`, `.filters`, `.subscribe`, `.theme`; `dashboard.query`, `.filters`, `.subscribe`, `.theme`.

## dbt Charts { #dbt-charts }

A language for dashboards from dbt Labs, open source since 2026. A "board" is a YAML file: SQL queries with Jinja (`{{ ref() }}`), variables for the filters, charts that map columns to axes, and a layout. The `dct` command validates it, serves it, and renders it as HTML, PDF, PNG or SVG. dbtCharts.com hosts the boards of a Git repository for a team. Not to be confused with the chart tab of dbt Insights.

Written in December 2026, from the source of dbt Charts 0.13.0 (25 November 2026) and [its documentation](https://docs.dbtcharts.com). It is in beta, and its syntax will change before 1.0.

<div class="compare" markdown>

| | Choose dbt Charts | Choose BI Components |
|---|---|---|
| You are building | Dashboards for your company, next to your dbt project | Dashboards inside your own product or site |
| Who reads them | Colleagues, on dbtCharts.com, or as PDF and images | The users of your application, already signed in to it |
| A dashboard holds | SQL | Names of measures and dimensions, or one SQL expression per attribute |
| Who runs the queries | `dct` or dbtCharts.com, with the credential of the project: every reader sees the same rows | Your backend, as the viewer, or the browser (DuckDB-WASM) |
| Who may see what | Who may open which board (dbtCharts.com); nothing in `dct serve` | Which rows each viewer may read: [your server decides](../guides/security.md) |
| Price | Apache 2.0. dbtCharts.com free up to three collaborators | Free (MIT) |

</div>

**Where dbt Charts wins.** Dashboards that do not break: a board reads models with `ref()`, `dct impact <column>` lists the boards a change touches, `dct validate` runs in CI with no warehouse and gives a code, a line, a fix. Reports as files: a Rust engine draws every board as SVG on the server, so the same board is a PDF, a PNG or a chart in a README. Maps and composed shapes (lollipop, bullet, slope, bump, streamgraph), drill-down from one board to another, importers from Looker, Omni, Sigma and Hex, an editor extension, a cache with a time to live.

**Where BI Components wins.** Each reader sees their own rows; we found no row-level security per reader in the documentation of dbt Charts. The dashboard holds no statement, so a customer or a model can write it. Filters, comparisons and totals are written once, in the engine: in a board, every query repeats `{{ filter('channel', channel) }}`, and a comparison with last year is SQL in each board. A click on any chart filters the page with nothing to wire. If your metrics are in a dbt project, your endpoint can answer BI Components from them: see [Your server](../guides/your-server.md).

## Mosaic { #mosaic }

A framework for exploring very large data, from the University of Washington and Carnegie Mellon. It shares the architecture of BI Components: a chart does not hold data, it asks for it; a coordinator collects the questions, DuckDB answers, a selection on one chart filters the others. You write JavaScript or Python with a grammar of graphics (some 40 marks, scales, interactors), or a YAML specification.

Written in December 2026, from the source of Mosaic 0.35.1 and [its documentation](https://idl.uw.edu/mosaic/). Mosaic is an active research project, with breaking changes between minor versions.

<div class="compare" markdown>

| | Choose Mosaic | Choose BI Components |
|---|---|---|
| You are building | A tool to explore data: millions of rows, brushing, density, maps | A dashboard in a product: key figures, comparisons, breakdowns |
| Who writes it | Developers and data scientists, in JavaScript or Python | Anyone who writes HTML, or a model |
| Who reads it | People trusted with the whole database | The users of your application, each with their rights |
| What the page sends | SQL statements, which the data server runs | Descriptions, which your server checks |
| Database | DuckDB only; others through `ATTACH` | Any: your server answers |
| License | BSD | MIT |

</div>

**Where Mosaic wins.** Speed at scale: pre-aggregated tables built when the pointer enters a chart, lines reduced to what the pixels show, Arrow instead of JSON, a cache in the page; interactive updates on a billion rows with a DuckDB server, ten million in the browser. A BI Components selection is a new `group by` on the whole table. Selections: intervals brushed on an axis, pan and zoom, several selections with their own resolution (union, intersection, cross-filter), params inside SQL expressions. Statistical graphics: density, contours, hexbins, regression, rasters, projections. A Jupyter and marimo widget.

**Where BI Components wins.** HTML tags, with no JavaScript and no bundler. The components of a business dashboard: score cards with a comparison and a target, totals, currency formats, period presets. Named measures, and a validator that checks them against your dictionary. Rights per viewer and a sandbox: Mosaic has no security model and claims none, and its specifications can name any file, statement or extension to load. Any backend.

## When to use which

- **A reporting site for your team, with long reports in Git.** Use Evidence.
- **Boards next to your dbt models, checked in CI, rendered as PDF or images.** Use dbt Charts.
- **Exploring millions of rows with fluid brushing, or scientific graphics, or a notebook.** Use Mosaic.
- **Charts inside your product, for customers who must each see their own rows.** Use BI Components: each query reaches your API with the session of your user.
- **A model writes the dashboard at run time.** Use BI Components: the dashboard holds no SQL, runs in a [sandbox](../guides/security.md), and can only ask for what your server allows.
- **A CSV or Parquet file and no server.** BI Components or Mosaic, both on DuckDB-WASM: Mosaic to brush a large file, BI Components for key figures and filters in a few lines of HTML.
- **The same report every Monday by email, in Teams or in Slack.** Evidence Studio schedules it. BI Components adds [output tags](../guides/outputs.md) to the dashboard and renders the email, the cards and the Excel file on your server; your scheduler sends them.
- **Both.** The internal reports of the data team in one of these tools, what customers see in the product with BI Components, on the same models.
