# BI Components with Claude and ChatGPT

General assistants now answer data questions with charts and dashboards. In [Claude](https://claude.ai), a model connected to your warehouse through a connector can write an artifact: a page with charts, on live queries. Since October 2026, Claude also has a product for this, first in beta as Claude Dashboards, then [generally available as Claude Data](https://claude.com/changelog/claude-data-generally-available) on 10 November 2026, with certified queries, refresh schedules and live sharing (the last two parts in beta). In [ChatGPT](https://chatgpt.com), apps built with the [Apps SDK](https://developers.openai.com/apps-sdk) show their own interfaces in the conversation, and ChatGPT implements [MCP Apps](https://developers.openai.com/apps-sdk/mcp-apps-in-chatgpt), the open standard for this.

These are good tools, and for many questions they are the right one. They are also a place where BI Components dashboards can appear: the same tags, on the same engine, in your apps and in the conversation.

<div class="compare" markdown>

| | Use an assistant | Use BI Components |
|---|---|---|
| Who looks | People with an account on the assistant, and on the data | Anyone your app signs in, in your app |
| Where | In the assistant | In your apps, and in the assistant too, with MCP Apps |
| Who writes the queries | The assistant, on your warehouse, or queries a data team certified | Your server, from the names and expressions in the tags |
| The engine | The warehouse the connector reaches | Yours: your definitions, your backends |
| Rights | Those of the account of the connector, or of the person who shared | Those of the person looking, applied by your server |
| Good for | Analysis, exploration, a report for colleagues | Dashboards inside the apps people already use |

</div>

This page was written in December 2026, from the announcements and the documentation of Claude and of OpenAI. Both change often: check them for what changed since.

## When an assistant is the right tool

**The people asking have an account.** An analyst, a manager, a data team: they use Claude or ChatGPT already, and the assistant can reach the data for them.

**The question is new.** Exploration is what a general assistant is best at: it writes any query, joins any tables, tries again, explains what it found. BI Components asks for measures by dimensions, and what a question needs must exist on your server.

**The result is a document.** A report for a meeting, an analysis shared with colleagues, a dashboard that a data team maintains in Claude Data. Claude writes the text around the figures, and shares the result inside your organization.

In these cases, use the assistant. Nothing in BI Components makes a model better at analysis.

## What an assistant does not do

**Show the dashboard inside your app, to your users.** A store manager opens the app they use every day. They do not have a Claude or ChatGPT account, and they should not need one. They should not need an account on the warehouse either. An assistant's dashboards live in the assistant.

**Run on your engine.** Your company has a metrics engine: what "revenue" means, what week 12 of last year is in your retail calendar, which stores are comparable, which queries run on Snowflake and which on DuckDB. An assistant connected to the warehouse writes SQL on the tables; it does not call your engine unless you write a connector for it, and even then it shows the result in its own way.

**Apply your rights, for the person looking.** In a BI Components dashboard every query is answered by your server, with the rights of the person looking, whoever wrote the dashboard. An assistant runs queries with the access of its connector. With live sharing in Claude Data, colleagues see the results of queries the author approved, without access to the connector: useful, but it is the author's access that answers. We could not confirm whether a viewer outside your Claude organization can open a shared dashboard.

## The bridge: MCP Apps

BI Components [supports MCP Apps](../guides/mcp-apps.md). An MCP server gives the model two tools, one to read the components reference and one to show a dashboard, and a small interface that draws it. The model writes the same tags as in your apps:

``` html
<period-filter presets="mtd, ytd, last_year"></period-filter>
<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="store" compare="year"></bar-chart>
```

The server [checks the HTML](../guides/generative-ai.md#check-before-you-show) before it is shown, and answers the queries of the dashboard with your engine and the rights of the user of the MCP session. The dashboard runs in a sandboxed frame inside the frame of the client, with no network: a click on a bar filters the page, and the model is told what is selected. [The example](../guides/mcp-apps.md#run-the-example) is such a server, in Node.

So one dashboard, written once, can be shown in four places:

- in a **Streamlit app**, with the [Streamlit component](../guides/python.md#streamlit) of the Python package;
- in **your other apps**, with [`<source-api>`](../guides/backend.md) or [`embedDashboard`](../guides/sandbox.md);
- in **Claude or ChatGPT**, with [MCP Apps](../guides/mcp-apps.md);
- in **Open WebUI**, the open-source chat interface you run with your own models, with a [tool server](../examples/open-webui.md).

One engine, one grammar, every surface. The founding use case of BI Components was the first two: a conversational interface inside an existing Streamlit app, used by thousands of people in the stores and at the headquarters of a large retail network, who have no account on the warehouse, on a custom engine that runs some queries on Snowflake and some on DuckDB. The third lets the analysts of the same company see the same figures in their assistant.

**Be careful with one thing.** The MCP Apps support is tested against the specification, its SDK and a browser page with the policy the specification asks for. It is [not yet tested in Claude nor in ChatGPT](../guides/mcp-apps.md#what-was-tested): ChatGPT says it blocks nested frames by default, and BI Components uses one. Check the page for what is known.

## How they differ

<div class="compare" markdown>

| | Claude artifacts and Claude Data | ChatGPT apps | BI Components |
|---|---|---|---|
| A dashboard is | A page the model writes, on query results | The interface of an app, written by its developer | HTML tags with no data, written by a model or a person |
| The data | Queried by Claude through a connector | Whatever the app's server returns | Asked for by each tag, answered by your server |
| Shown | In Claude, shared in your organization | In ChatGPT | In your apps, and in MCP Apps clients |
| Your engine and rights | Through a connector you build | Through the app you build | The design |

</div>

## When to use which

**Your analysts want to explore the data.** Use an assistant.

**A data team maintains dashboards for colleagues who all use Claude.** Look at Claude Data.

**Thousands of people need figures inside the apps they already use, without accounts on the warehouse.** Use BI Components, on your engine.

**Both.** Use BI Components on your engine, and show the same dashboards in the assistant with [MCP Apps](../guides/mcp-apps.md). The definitions stay in one place, and every surface asks the same server.

See also [BI Components vs nao](nao.md), an analytics agent that also answers in Slack and in Claude, and [BI Components vs letting the model write a chart](llm-charts.md).
