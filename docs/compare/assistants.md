# Assistants and data agents

General assistants and analytics agents now answer data questions with charts and dashboards. They ask the question this page answers: should people use an agent that is ready, or see dashboards in your app?

- **An assistant or an agent is the whole product**: the model, the context it reads, the chat, the sharing. People need an account on it.
- **BI Components is one layer**: what a model's answer is made of, and where it runs. HTML tags, a sandbox, queries your server checks. It has no agent, no chat and no model; you bring those, or none.

## Claude and ChatGPT { #claude-and-chatgpt }

In [Claude](https://claude.ai), a model connected to your warehouse writes artifacts: pages with charts, on live queries. Since October 2026 Claude also has a product for this, [generally available as Claude Data](https://claude.com/changelog/claude-data-generally-available) on 10 November 2026, with certified queries, refresh schedules and live sharing (the last two in beta). In [ChatGPT](https://chatgpt.com), apps built with the [Apps SDK](https://developers.openai.com/apps-sdk) show their own interfaces in the conversation, and ChatGPT implements [MCP Apps](https://developers.openai.com/apps-sdk/mcp-apps-in-chatgpt), the open standard for this.

Written in December 2026, from the announcements and documentation of Anthropic and OpenAI.

<div class="compare" markdown>

| | Use an assistant | Use BI Components |
|---|---|---|
| Who looks | People with an account on the assistant, and on the data | Anyone your app signs in, in your app |
| Where | In the assistant | In your apps, and in the assistant too, with MCP Apps |
| Who writes the queries | The assistant, on your warehouse, or queries a data team certified | Your server, from the names and expressions in the tags |
| The engine | The warehouse the connector reaches | Yours: your definitions, your backends |
| Rights | Those of the connector's account, or of the person who shared | Those of the person looking, applied by your server |
| Good for | Analysis, exploration, a report for colleagues | Dashboards inside the apps people already use |

</div>

**Where the assistant wins.** The people asking have an account. The question is new: a general assistant writes any query, joins any tables, tries again and explains what it found, where BI Components asks for measures by dimensions that must exist on your server. The result is a document: a report for a meeting, a dashboard a data team maintains in Claude Data. Nothing in BI Components makes a model better at analysis.

**Where it loses.** A store manager opens the app they use every day; they have no Claude or ChatGPT account, and no account on the warehouse. An assistant connected to the warehouse writes SQL on the tables; it does not call your metrics engine (what week 12 of last year is in your retail calendar, which stores are comparable) unless you write a connector, and even then shows the result its own way. It runs queries with the access of its connector: with live sharing in Claude Data, colleagues see results of queries the author approved, so it is the author's access that answers. We could not confirm whether a viewer outside your Claude organization can open a shared dashboard.

**The bridge.** BI Components [supports MCP Apps](../guides/claude-chatgpt.md): an MCP server gives the model the components reference and a tool that shows a dashboard, checked before it is shown and answered by your engine with the rights of the MCP session's user. So one dashboard can be shown in a [Streamlit app](../reference/python.md#streamlit), in [your other apps](../guides/model-in-your-app.md), in [Open WebUI](../examples/code/open-webui.md), and in Claude or ChatGPT. It is [not yet tested in Claude nor in ChatGPT](../reference/mcp-server.md#what-was-tested).

## nao { #nao }

[nao](https://getnao.io) is an open-source analytics agent. People ask about the data of their company in a chat, in Slack or in Claude, and an agent answers with figures, charts and "stories", its dashboards. It calls itself an agentic BI builder. A data team sets it up: the agent, the context it reads (your tables, your dbt project, your rules), the bots, the sharing, and tests that tell you whether the agent is right.

Written in December 2026, from the source of nao 0.4.11 and [its documentation](https://docs.getnao.io). nao releases several times a week.

<div class="compare" markdown>

| | Choose nao | Choose BI Components |
|---|---|---|
| You want | An analytics agent, ready to use | Dashboards in the answers of your own agent, or in your own pages |
| Who reads the dashboards | The people of your company, in nao | The users of your product, in your product |
| The agent | nao's, on the model of your choice | Yours |
| What tells the agent about the data | A context layer nao builds from your warehouse and dbt | Your system prompt |
| A dashboard is | Markdown with tags that name stored query results | HTML tags that each ask a question |
| Who runs the queries | nao's server, on your warehouse, as the owner of the story | Your backend, as the viewer |
| Price | Open source; Cloud $50 per user and month, free up to 3 | Free |

</div>

A nao tag draws a result that exists: the agent ran SQL first, saw 40 rows, and names the result (`query_f0ac20cd`). A BI Components tag asks a question, answered when the dashboard is displayed. The rest follows from that. nao's model saw the figures, so its stories have a narrative, and a result can be frozen, exported to PDF or drawn as an image for Slack. A BI Components dashboard holds no data and no stored query: it can be shown to anyone, later, with other filters, and a click on a bar filters the page.

For its most ambitious format, custom stories (a React or HTML app written by the agent, in beta), nao built the same sandbox as BI Components: `<iframe sandbox="allow-scripts">` with `srcdoc`, `default-src 'none'`, `connect-src 'none'`, data through messages to the page, which calls the server as the viewer. Two teams that let a model write what a browser runs came to the same design. The difference is what crosses the border: a nao app can send SQL, which nao's server makes safe; a BI Components dashboard can only send a description of a query, [checked by the page](../reference/security-controls.md#what-the-browser-checks-a-first-line) and by your server.

**Where nao wins.** Everything around the agent: the context layer as files in Git, `nao test` to score the agent on your key questions, Slack, Teams and Claude, sharing, scheduled e-mails, slides and PDFs. And in what it shows: maps and radar charts, conditional formats, snapshots and versions of a dashboard, text that follows the data, row-level security written once as rules per group (Enterprise license).

**Where BI Components wins.** It goes in your product, for your users, with your sign-in, and works with your agent or with none. The model writes no SQL statement, ever. Every display asks again, as the reader: no owner, no copy per reader. Filters and clicks apply to the whole page with nothing for the model to wire.

## When to use which

- **Your analysts want to explore the data.** Use an assistant.
- **A data team maintains dashboards for colleagues who all use Claude.** Look at Claude Data.
- **The people of your company should be able to ask the data, in a chat or in Slack, and your data team wants to test the answers.** Use nao. Building that with BI Components means writing the agent, the chat, the context, the bots and the sharing.
- **Your product has a chat, and your customers ask it for figures.** Use BI Components: `embedDashboard` shows your model's answer in your page, and its queries go to your API with your customer's session. nao has no way to place its stories in another product.
- **Thousands of people need figures inside the apps they already use, without accounts on the warehouse.** Use BI Components, on your engine.
- **Both.** Use BI Components on your engine, and show the same dashboards in the assistant with [MCP Apps](../guides/claude-chatgpt.md). The definitions stay in one place.
