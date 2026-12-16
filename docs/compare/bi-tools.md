# BI tools, and Streamlit

[Lightdash](https://www.lightdash.com) and [Rill](https://www.rilldata.com) are BI tools built on a semantic layer. They share an idea with BI Components: a figure is defined once and asked for by name (`revenue`, not a SQL statement), and a dashboard is a text file a person or a model can write. They are not the same kind of thing:

- **A BI tool is a platform.** A server, users and roles, connected to your warehouse. Dashboards live in it; your product can show them in an iframe or an SDK, usually as a paid add-on.
- **BI Components is a library.** HTML tags in your own pages. Your application keeps its sign-in, its API and its rules, and the dashboard can be written by someone you do not trust: a model, or one of your customers.

The conclusion is the same for both. **If your company needs a BI tool, use one**: building an Explore page, saved charts, spaces and scheduled e-mails with BI Components means writing the application. **If you need dashboards inside your product, on the engine you have**, use BI Components, and keep the BI tool for your analysts. The two work together: a BI Components endpoint can answer through the BI tool's API.

Both now answer in Claude and ChatGPT through MCP, for people with an account on them. BI Components does it another way: [any client writes the dashboard, your engine answers it](assistants.md#any-client-any-engine), and a dashboard made in a conversation is kept in your platform, the same one in your app.

## Lightdash { #lightdash }

An open-source BI tool built on dbt. Your data team defines metrics in the YAML of its dbt project; people explore them, save charts, build dashboards, receive them by e-mail or Slack, and ask an AI agent. It calls itself "Agentic BI".

Written in December 2026, from the source of Lightdash 3.550.1 (7 December 2026), [its documentation](https://docs.lightdash.com) and its website. Lightdash releases several times a day.

<div class="compare" markdown>

| | Choose Lightdash | Choose BI Components |
|---|---|---|
| You want | A BI tool for your company, on your dbt project | Dashboards inside your own product or site |
| Where measures are defined | In dbt YAML, read by Lightdash | In your server: any semantic layer, SQL views, or code |
| Who builds dashboards | Analysts in the web app, developers in YAML, an AI agent | Your developers, your users, or a model answering a user |
| Who reads them | People with a Lightdash account, or viewers of an embed | The users of your application, already signed in to it |
| Who runs the queries | Lightdash, on your warehouse | Your backend, or the browser (DuckDB-WASM) |
| In your product | An iframe or the React SDK, with a JWT your backend signs; paid per load | Tags in your page, or a [sandboxed frame](../guides/model-in-your-app.md) your page creates |
| License and price | MIT, plus an Enterprise directory under a source-available license (embedding, the agent, data apps, MCP). Cloud Pro from $3,000 a month; embedding $0.05 per load after 1,000 | MIT. Free |

</div>

**Where Lightdash wins.** People who do not write SQL explore: an Explore page, a metrics catalog, drill-down. Saved charts, spaces, five project roles, row and column rules from user attributes. Scheduled deliveries to e-mail, Slack, Teams, Google Chat and Google Sheets, and alerts on a threshold. Treemaps, gauges, sankeys, maps, Vega-Lite; conditional formats, frozen columns, calculations on the result; a filter on any field with any operator, and parameters. An agent that answers from your measures, in Slack and through MCP: its [MCP server](https://docs.lightdash.com/references/integrations/lightdash-mcp) works in Claude and ChatGPT, and draws charts in clients of MCP Apps such as Claude (on Lightdash Cloud; with an Enterprise license when self-hosted).

**Where BI Components wins.** It lives in your page: no iframe, no SDK, styled by your CSS. The viewer is your user: no accounts to create, no JWT to sign, no rules written a second time as Lightdash user attributes. No server of its own, and a page on a [file](../guides/on-a-file.md) with no server at all. A dashboard is a few lines a model writes in one answer, shown at once in a sandbox: nothing to save, build or upload. Every chart and table filters the page on a click, with no menu.

Lightdash's data apps (Enterprise), React apps written by a coding agent, run in the same kind of frame as a BI Components sandbox: no origin, `default-src 'none'`, a page that answers each message as the viewer. A Lightdash app is built, versioned and shown in Lightdash; a BI Components dashboard is a text your application receives from a model and shows at once.

## Rill { #rill }

A BI tool built on a semantic layer: measures and dimensions in YAML files ("metrics views"), and dashboards on top, an "explore" Rill lays out and "canvas" dashboards you arrange. It calls this BI as code. Its query engine is DuckDB or ClickHouse, or one you already run.

Written in December 2026, from the source of Rill (main of 7 December 2026, after 0.92.2), [its documentation](https://docs.rilldata.com) and its website. Rill releases about once a month.

<div class="compare" markdown>

| | Choose Rill | Choose BI Components |
|---|---|---|
| You are building | Fast dashboards for your company, on large event data | Dashboards inside your own product or site |
| Who writes dashboards | Your data team, in YAML or in Rill's editor, with a coding agent | Your developers, your users, or a model answering a user |
| Who reads them | People who sign in to Rill Cloud, or your users through an iframe | The users of your application, already signed in to it |
| Who answers the queries | Rill's runtime, on its OLAP engine | Your backend, or the browser (DuckDB-WASM) |
| Rights | `row_filter`, `include`, `exclude` on each metrics view; for an embed, attributes your backend passes with a service token | Your server, with the session of your application |
| License and price | Apache 2.0. Starter $20, Growth $30 per seat a month, plus compute; embedding from Growth ($500 a month for 100 active viewers) | MIT. Free |

</div>

**Where Rill wins.** Speed: hundreds of millions of rows, sub-second answers, queries routed to pre-aggregated rollups. BI Components sends queries; something else must be fast. One place for measures: the same `revenue` answers in dashboards, custom APIs, the chat and, through its [MCP server](https://docs.rilldata.com/guide/ai/mcp), in Claude and ChatGPT, with the same policies, and draws charts in clients of MCP Apps; BI Components only uses the dictionary your server has. Leaderboards, filters on a measure, a time syntax ("as of" the latest data, grains of minutes, time zones), a period per widget, 32 more chart types and raw Vega-Lite, maps. Scheduled reports, alerts, bookmarks, public links with a password.

**Where BI Components wins.** It lives in your page, with no Rill Cloud to deploy. The viewer is your user: no service token, no attributes copied, rights in one place instead of two. Any engine answers: a query is a small description, not SQL. The whole dashboard can be untrusted, and written by your own agent in your own chat. A [custom chart](../guides/custom-charts.md) is a few lines of JavaScript. Embedding is free.

## Streamlit { #streamlit }

BI Components is most often used inside [Streamlit](https://streamlit.io), not instead of it: the first application in production is a Streamlit app, where Streamlit draws the app and the chat, and BI Components shows the dashboards the model writes. They build pages from opposite ends. In Streamlit a Python script runs on the server at each interaction and sends what to draw; with BI Components the dashboard is HTML, each tag asks for its data, and a server in any language only answers queries.

- **Streamlit alone** when your team writes Python and nobody wants a frontend; when the application computes (a forecast that reruns with a slider, a model scored on an uploaded file, an approval written back); when you need a chart Altair, Plotly or deck.gl draws; or for an app in Snowflake for colleagues. Forms, file upload, pages, sign-in and a theme come with it.
- **BI Components** for the dashboards a model or a user writes: in Streamlit they would be Python run on your server with the rights of the application, here they are HTML in a sandbox that can only ask for what the viewer may see. Also when the dashboards go in a product that is not a Streamlit app (Streamlit enters another site as an iframe on the whole application), when many people read the same dashboard (a Streamlit server keeps a session per open tab; a page of tags and a stateless endpoint scale like any API), or when a click must filter the page at once, with no run of the script.

Written in December 2026, from Streamlit 1.67.

## When to use which

- **Your company needs a BI tool, and your data team works in dbt.** Use Lightdash.
- **You need fast dashboards on a lot of event data, and one semantic layer for dashboards, APIs and AI.** Use Rill.
- **You want charts inside your product, for your customers.** Use BI Components, unless your dashboards already live in the BI tool. Both embed with an iframe, a token your backend asks for, your users' rules written a second time, and a price per load or per viewer.
- **Your users ask in Claude or ChatGPT, and the dashboards must also live in your app.** Use BI Components: one MCP server for both. If they only ask in the assistant and all have an account on the BI tool, its MCP server is enough.
- **Your users ask questions in a chat, and a model answers with a dashboard.** Use BI Components if the chat is yours: the answer is HTML shown in a sandbox, where it can only ask for what [your server allows this user to see](../guides/security.md). Use the BI tool's agent if it can be theirs.
- **You have a CSV or Parquet file and no server.** Use BI Components: a page on a [file](../guides/on-a-file.md), or, since 1.14.0, many dashboards in sandboxed frames answered by DuckDB-WASM in the Host page (`createDuckDBEngine`). [Open Data Analytics](https://opendata.unytics.io) runs its public gallery that way: DuckDB-WASM in the page of the gallery reads the public files. Lightdash needs a server and Postgres; Rill Developer reads the file on your machine, but sharing takes Rill Cloud.
- **You need maps, drill-down, alerts and a PDF every Monday, next week.** Use the BI tool.
- **The dashboard of your product, also sent by email, in Teams, Slack or Google Chat.** BI Components [renders each output](../guides/outputs.md) from the same page, with the rights of the recipient, and your scheduler sends it. The BI tool schedules and sends it for you, with alerts on a threshold.
