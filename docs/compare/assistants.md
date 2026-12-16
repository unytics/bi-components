# AI in the conversation

Claude, ChatGPT and data agents now answer data questions with live charts and dashboards. This page compares them on four questions: where the figures come from, whose rights answer, who can open the dashboard, and whether the same dashboard works anywhere else.

BI Components takes one position here: **dashboards as code. Any client writes them, any engine answers them.** A dashboard is a few HTML tags; an assistant, a developer or your app writes them, and the engine you have answers.

<a id="mcp-first"></a><a id="one-backend-every-client"></a>

## Any client, any engine { #any-client-any-engine }

- **Any client writes the dashboard.** Claude or ChatGPT write the tags in a conversation, your developers write them in your code, your app can generate them. Like SQL: any tool writes it, any database answers it.
- **Any engine answers.** [Supabase](../reference/supabase.md), [Cube](../reference/semantic-layers.md#cube), the [dbt Semantic Layer or MetricFlow](../reference/semantic-layers.md) behind a Python host, or a file read by [DuckDB in the browser](../guides/on-a-file.md). With your definitions and the rights of the person looking; every query is checked before it reaches the engine.
- **MCP is how assistants reach the engine, nothing more.** In Claude or ChatGPT, your [MCP server](../reference/mcp-server.md) is a connector. Your apps need no MCP client: their pages use an HTTP API, or an engine in the browser. In the [example server](../reference/mcp-server.md#run-the-example), one FastAPI app holds both: `/api/queries` is the same function as the `run_queries` tool, on the same engine.
- **A dashboard built in a conversation is kept.** Ask for a live dashboard: Claude writes an [artifact](../reference/claude-artifacts.md) of tags that asks your server for its figures. Ask to save it: [`save_artifact`](../reference/claude-artifacts.md#save-it-in-your-application) keeps the same HTML in your platform. The same dashboard opens in your app, for whoever your app signs in, with or without an assistant account, and stays a live artifact in Claude.

**Tested.** In Claude (claude.ai), on 11 December 2026, with the connector of [Open Data Analytics](https://opendata.unytics.io), built on this library: Claude queried it, wrote a live BI Components artifact, then proposed it with `save_artifact`. The [pull request](https://github.com/unytics/open-data-analytics/pull/23) was reviewed and merged, and the dashboard is now [a public page of the gallery](https://opendata.unytics.io/artifacts/paris-prix-m2-petits-grands-2025/). The connector is standard MCP; it is not yet tested in ChatGPT. Details: [What was tested](../reference/mcp-server.md#what-was-tested).

## Every option, side by side { #every-option }

Written on 11 December 2026, from the documentation of each product, linked below. These products change every month.

<div class="compare" markdown>

| | Where the figures come from | Whose rights answer | Who can open the dashboard | The same dashboard elsewhere |
|---|---|---|---|---|
| [Claude Data](#claude-and-chatgpt) | A query stored with each chart, run again on the connector | The viewer's own connector; with live sharing (beta), the sharer's | People of your Claude organization | No: it lives in Claude |
| [An artifact on a raw connector](#an-artifact-on-a-raw-connector) | Chart code the model writes, calling the connector's `query` tool | The viewer's own connection | People of your Claude organization | No |
| [MotherDuck Dives](#motherduck-dives) | The MotherDuck MCP server | Access granted per Dive | People given access, in MCP Apps clients | In MotherDuck's clients |
| [ChatGPT apps](#claude-and-chatgpt) | The server of the app | What that server decides | ChatGPT users of the app | No: the app's interface is for ChatGPT |
| [Hex, Evidence, Lightdash, Rill](#bi-tools-in-the-conversation) | Their own platform, through MCP | Their platform's | People with an account on it | In their platform |
| [nao](#nao) | Results the agent stored | The owner of the story; the viewer with Enterprise passthrough | People of your company, in nao | In nao, Slack, PDF |
| **BI Components** | Your engine, asked again at each display | The person's, as your server identifies them | In Claude, your organization; saved, anyone your app signs in | Yes: Claude and your app, ChatGPT not yet tested |

</div>

## Claude and ChatGPT { #claude-and-chatgpt }

**Claude Data** became [generally available on 10 November 2026](https://claude.com/changelog/claude-data-generally-available), on all paid plans, with a data connector: dashboards whose charts each carry their query, a refresh cadence, certified queries with a badge, and live sharing, the last two in beta. With live sharing, colleagues see the results of the queries the author approved, without access to the connectors behind them: the author's connection answers. Without it, each person connects their own apps. Anthropic's [admin guide](https://support.claude.com/en/articles/16994751-artifacts-admin-guide-for-team-and-enterprise-plans) says the parts of an artifact that use connectors do not work for people who open it from outside your organization.

**ChatGPT** [implements MCP Apps](https://developers.openai.com/apps-sdk/mcp-apps-in-chatgpt), the open standard for an interface returned by an MCP server. It blocks nested frames by default (`frameDomains` allows origins), and needs `_meta.ui.domain` to publish an app.

**Where they win.** Your people already have accounts. The question is new: a general assistant writes any query, joins any tables and explains what it found, where BI Components asks for measures by dimensions your server knows. A data team maintains certified dashboards in Claude Data. Nothing in BI Components makes a model better at analysis.

**Where BI Components wins.** The dashboard leaves the assistant: saved on your server, it opens in your app for people with no Claude or ChatGPT account, and asks your engine again, as them. The figures come from your measures engine (your retail calendar, your comparable stores), not from SQL the assistant writes on tables. And the assistants and your app ask the same engine, so the definitions and the rights live in one place.

## An artifact on a raw connector { #an-artifact-on-a-raw-connector }

The most direct substitute needs no library: the model writes an artifact with its own chart code, which calls the `query` tool of a connector. [MotherDuck documents it](https://motherduck.com/docs/key-tasks/ai-and-motherduck/claude-artifacts/): each viewer approves the tools and uses their own MotherDuck connection; such artifacts can only be shared within the Claude organization, and Pro and Max plans have no organization sharing.

The differences are those of [an artifact on a connector](build-it-yourself.md#an-artifact-on-a-connector), on the page about building it yourself: free code with SQL in it, filters and comparisons to wire again in each artifact, and a page that runs in Claude only. A BI Components artifact holds names of measures, checked by your server, and the same HTML is a page of your app.

## MotherDuck Dives { #motherduck-dives }

[Dives](https://motherduck.com/docs/sql-reference/mcp/) are interactive visualizations that the MotherDuck MCP server creates, updates and shares (`grant_access`, `revoke_access`), rendered inline by a Dive Viewer MCP App in the clients that support it, on live data. The same idea as a saved BI Components dashboard, inside one vendor: the data must be in MotherDuck, and the Dive is opened through MotherDuck. With BI Components the engine is yours and the page lives in your app.

## BI tools in the conversation { #bi-tools-in-the-conversation }

- **Hex**: its [MCP server](https://learn.hex.tech/docs/administration/mcp-server) works with Claude, ChatGPT and other clients; the charts of a Hex thread appear in Claude as a carousel in an interactive widget, which expires after 24 hours.
- **Evidence**: its [analytics agent](https://evidence.dev/product/analytics-agent) answers in Evidence Studio, Slack, Claude Desktop or ChatGPT, and its MCP server gives a client access to its reports and dashboards.
- **Lightdash** and **Rill**: see [BI tools](bi-tools.md). Both answer in Claude and ChatGPT through MCP, and draw charts in MCP Apps clients.

Choose them when your company has adopted the platform: the conversation is one more door into it. BI Components is for a dashboard that belongs to your own app, on the engine you have.

## nao { #nao }

[nao](https://getnao.io) is an open-source analytics agent for your company. People ask about the data in a chat, in Slack, in Teams or in Claude, and an agent answers with figures, charts and "stories", its dashboards. It calls itself an agentic BI builder. A data team sets it up: the agent, the context it reads (your tables, your dbt project, your rules), the bots, the sharing, and tests that tell you whether the agent is right.

nao is one application, not a library. Its packages (a Fastify backend, a React frontend) are private, not on npm. On PyPI, `nao-core` is a command line (`init`, `sync`, `chat`, `test`, `deploy`) that runs the same backend. To use any part, you deploy a nao instance: its database, its users, its projects. Its MCP server is part of that backend, for users of a nao project. Its embed links (a story, a chart, a map) are signed links to the instance, valid 7 days. There is no component to put in your own app.

Written in December 2026, from the source of nao (commit `884cafe`), `nao-core` 0.4.12 and [its documentation](https://docs.getnao.io). nao releases several times a week.

<div class="compare" markdown>

| | Choose nao | Choose BI Components |
|---|---|---|
| You want | An analytics agent for your company, ready to use | Bricks for your own product or agent |
| Who reads the dashboards | The people of your company, in nao | Anyone your app signs in, and your people in Claude |
| The agent | nao's, on the model of your choice | Claude, ChatGPT, or yours, with `Agent` of the Python package |
| A dashboard is | Markdown with tags that name stored query results, or a React app the agent writes | HTML tags that each ask a question |
| Engines | Many warehouses; dbt MetricFlow as semantic layer | Any engine, Cube and the dbt Semantic Layer included |
| Who runs the queries | nao's server, as the owner of the story; as the viewer with Enterprise passthrough | Your server, as the viewer |
| Outputs | PNG, PDF, HTML, CSV, Excel, e-mails, Slack | E-mail, Teams, Slack, Google Chat, Excel, PNG |
| Price | Apache 2.0, with Enterprise files (SSO, row-level security, passthrough, white label) under a commercial licence; Cloud $50 per user and month, free up to 3 | Free |

</div>

A nao tag draws a result that exists: the agent ran SQL first and names the result (`query_f0ac20cd`). A live BI Components tag asks a question, answered when the dashboard is displayed: it holds no data, so it can be shown to anyone, later, with other filters. Both projects sandbox what the model writes the same way (`<iframe sandbox="allow-scripts">`, `connect-src 'none'`, data through messages); a nao app can send SQL, a BI Components dashboard only a description of a query, [checked by the page](../reference/security-controls.md#what-the-browser-checks-a-first-line) and by your server.

**Where nao wins.** It is a product, ready for your company. Everything around the agent: the context layer as files in Git, that any agent can read; `nao test` to score the agent on your key questions; bots in Slack and Teams; scheduled stories and automations to e-mail and Slack; PDFs and slides; maps.

**Where BI Components wins.** It is bricks, for your product. Its dashboards live in your app, for your users, with your sign-in. Every display asks your engine again, as the reader, with no Enterprise licence. The model writes no SQL statement unless your server allows it. The [Python package](../reference/python/index.md) brings the MCP server, the [agent loop](../reference/python/conversation.md#agent), the [stores](../reference/python/artifacts.md#store) and the [outputs](../reference/python/outputs.md#outputs), Teams and Google Chat cards included.

## When to use which

- **Your analysts explore new questions, and all have accounts.** Use Claude or ChatGPT.
- **A data team maintains dashboards for colleagues who all use Claude.** Look at Claude Data.
- **Your data is in MotherDuck, or your company works in Hex, Evidence, Lightdash or Rill.** Use their MCP server: the conversation is one more door into the platform.
- **The people of your company should ask the data in a chat or in Slack, with answers your data team tests.** Use nao.
- **Dashboards made in a conversation must also live in your app**, for people without an assistant account, on your engine, with your rights. Use BI Components: one MCP server for Claude, ChatGPT and your app. [Open Data Analytics](https://opendata.unytics.io) shows the path on public data.
