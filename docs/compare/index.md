# When to use something else

BI Components is not a BI tool, a data agent or an assistant. It is the layer that shows dashboards in **your** apps, on **your** metrics engine: HTML tags that your apps, your developers and your LLM write, and that your engine answers with your definitions and the rights of the person looking.

Many products on these pages are better choices when what you need is a whole product. Some work with BI Components rather than against it.

## Choose by what you need

| You need | Look at | Where BI Components fits |
|---|---|---|
| A BI tool for analysts: explore, save, schedule, govern | [Lightdash](lightdash.md), [Rill](rill.md) | Not a replacement. Dashboards inside your own apps can call the same metrics. |
| An analytics agent for your company, ready to use | [nao](nao.md) | Not an agent. It is what an agent you build into your product answers with. |
| People with accounts asking new questions in an assistant | [Claude and ChatGPT](assistants.md) | The same tags in an assistant through [MCP Apps](../guides/mcp-apps.md), on your engine. |
| Customer-facing analytics as a product: an editor, hosted queries, a token per viewer | [Luzmo](luzmo.md), [Embeddable](embeddable.md), [Metabase embedded](metabase.md), [Cube Cloud](cube.md) | Your pages and your engine instead of theirs. Cube can be the engine: BI Components [sits on it](../guides/semantic-layers.md#cube). |
| A data app in Python | [Streamlit](streamlit.md) | Used inside Streamlit, for dashboards written by a model or a user. |
| A report as code, versioned in Git | [Evidence](evidence.md), [dbt Charts](dbt-charts.md) | Close. BI Components adds the sandbox, your engine, and dashboards written at run time. |
| Interactive charts on millions of rows, in the browser | [Mosaic](mosaic.md) | The same architecture; Mosaic for research-grade visualisation, BI Components for business dashboards. |
| Generative UI in your React app or your agent protocol, or pages in Markdoc | [A2UI, json-render, Markdoc, CopilotKit, AI SDK](generative-ui.md) | Partners: BI Components is a catalog of data components for them, and a set of Markdoc tags. |
| One chart, in the answer of a model | [A chart written by the model](llm-charts.md) | Fine for one figure. Tags for a dashboard that filters itself, on live data. |
| Exactly the dashboards your team designs, no more | [Building it yourself](build-it-yourself.md) | Weeks for the first version; the months go into what the library already does. |

## When BI Components is the right choice

All of these together:

- The dashboards must appear **inside apps you already have**: Streamlit, an internal portal, a business app, your documentation.
- Their readers have **no account** on a BI tool, a warehouse or an assistant, and should not need one.
- The figures come from **your own engine**: your definitions, your comparable periods, your backends, your rights. Nothing to migrate, no metric to define twice.
- Some dashboards are **written by an LLM**, and must run without access to your app or the network.

If only one of them holds, one of the products above may serve you better.
