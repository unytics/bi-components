# Generative AI

Language models are good at writing HTML. BI Components turn that into dashboards: the model writes a short page with a few of the 27 tags, and your application displays it in the [sandbox](sandbox.md), on real data, with the rights of the person looking at it.

[Open the playground](https://unytics.io/bi-components/examples/playground/){ .md-button .md-button--primary }

The playground is a chat with recorded conversations. For each answer you can see the dashboard, the HTML behind it and the system prompt. It is not connected to a model, but everything after the model is real: the sandbox, the validation, the queries.

## How it fits together

<div class="flow">
  <div class="flow__box"><strong>Your chat</strong>A person asks a question</div>
  <div class="flow__arrow">conversation and system prompt</div>
  <div class="flow__box"><strong>A model</strong>Answers with HTML made of BI Components</div>
  <div class="flow__arrow">HTML</div>
  <div class="flow__box flow__box--untrusted"><strong>Sandboxed frame</strong>Displays it. Asks for "revenue by country", never SQL</div>
  <div class="flow__arrow">queries</div>
  <div class="flow__box flow__box--yours"><strong>Your application</strong>Checks every query, applies the viewer's rights, answers</div>
</div>

1. Your chat sends the conversation to a model, with a **system prompt** that describes the components and your data dictionary.
2. The model answers with HTML. Your application gives it to `embedDashboard`, which shows it in a **sandboxed frame**.
3. The components ask for data. Your engine refuses the names it does not know, applies the viewer's rights and answers. The page checks the shape of each query first, to give the model a quick error.
4. A refused query shows its reason in the component. Send that text back to the model: the next version is fixed.

Steps 2 and 3 are what this project provides, and they are the [sandbox setup](sandbox.md), unchanged: it does not depend on who wrote the HTML. Steps 1 and 4 are a few lines around the model of your choice.

## Why this format suits a model

Letting a model write what your users will run is first a security question. That is where most of the work went:

- **What it writes is contained.** Generated HTML and JavaScript run in a sandboxed frame that can reach no server. They cannot read your page, its cookies or its tokens, and cannot send data anywhere.
- **Your engine decides.** The frame can only *ask* your application for data, with names and values. Your engine checks each request on the server and refuses anything you did not allow; the check in the browser is a first line, not the boundary.
- **The viewer's rights apply, whoever wrote the page.** Row-level security is added by your application for the person looking at the dashboard. A dashboard shared by someone else never shows more than its viewer may see.
- **Mistakes are visible, not dangerous.** A refused request shows its reason in the component, which is also what you feed back to the model.

The format itself helps too:

- **Small and declarative.** `<bar-chart measure="revenue" by="country">` is the whole chart. There is no code to get wrong, no library version, no build.
- **Custom code is possible, and contained.** When no component fits, the model can write a script with [ECharts](https://echarts.apache.org/) and the same data access as the components. It runs in the same sandbox.
- **Iteration is cheap.** "Compare with last year" changes one attribute. The whole page is small enough to be rewritten at each turn.

## The system prompt

This is the prompt used by the playground. The placeholder at the end is filled with your own measures, dimensions and params: with a [file of measures](measures-and-sql.md#the-text-for-a-model), `model.prompt_text()` writes it, with what each measure means and its synonyms.

``` text
--8<-- "docs/examples/playground/core/system_prompt.md"
```

Its "Components" section is written by hand for the playground. For your own prompt, the library publishes the same information, generated from the code and checked by its tests, so it never lags behind a release:

| File | |
|---|---|
| [`components-reference.txt`](https://unytics.io/bi-components/dist/components-reference.txt) | Every tag with an example and its attributes, in about 3,000 tokens: paste it in your system prompt. |
| [`bi-components.manifest.json`](https://unytics.io/bi-components/dist/bi-components.manifest.json) | The same as data (types, allowed values, required attributes), for a tool. Also `import { MANIFEST } from 'bi-components/manifest'`. |
| [`llms.txt`](https://unytics.io/bi-components/llms.txt), [`llms-full.txt`](https://unytics.io/bi-components/llms-full.txt) | This documentation as plain text, for an agent that codes with BI Components: the list of pages, and all of them in one file. |

Both files of the first two rows are in the npm package, so jsDelivr serves the ones of a fixed version: `https://cdn.jsdelivr.net/npm/bi-components@<version>/dist/components-reference.txt`.

The file has the whole grammar. When you know what your engine accepts, give the model only that: a model is never told about what its engine refuses.

``` js
import { MANIFEST, componentsReference } from 'bi-components/manifest';

// capabilities: what your engine answers to { "mode": "capabilities" } (fetchCapabilities)
const reference = componentsReference(MANIFEST, { capabilities, setup: 'sandbox' });
```

For an engine of named measures, it leaves out `table`, `where`, `date-column`, `bins`, the sources, `<tables-list>` and `<table-columns>`: about 2,400 characters. With `setup: 'sandbox'`, for a dashboard in a sandboxed frame, it leaves out what the frame refuses or ignores: the sources, `where` and `<url-state>` (the app keeps the selection in its address). In Python: `components_reference(capabilities=..., setup="sandbox")`. The conversation loop, the MCP server and the evaluations do it for you.

Things that work well in practice:

- **Give labels and units** with each measure (`avg_order_value: Average order value (eur)`), so the model picks the right one from a business question.
- **Forbid CSS, and let the frame lay the page out.** A Host gives every dashboard [`layout.css`](layout.md): the model writes the tags in reading order, with `<div class="bic-row">` for charts side by side and `<tab-group>` for tabs, and one line of the prompt says so. A [CSS framework](sandbox.md#a-css-framework-for-generated-dashboards) the model knows (daisyUI, Tailwind) is an option, for a product that uses it already; it needs more lines in the prompt.
- **Feed errors back.** When a component shows "Unknown metrics: profit_margin", send that text to the model: it corrects the page in one turn. The playground has a recorded example of this.
- **Keep charts to one or two measures.** A bar, line or area chart takes several (`measure="revenue, margin_rate"`), and a second axis for a rate; more than two makes generated charts hard to read.

## Connect a model

The library does the loop: [The conversation loop](conversation.md) (`createConversation` in JavaScript, `Conversation` in Python, `conversation` in Streamlit). You give it a function that calls your model. What it does:

1. **Ask.** Send the conversation and the system prompt, with your dictionary filled in, to the model.
2. **Extract.** Take the HTML block of its answer.
3. **Show.** Give it to the dashboard you embedded: `dashboard.load(html)`.
4. **Correct.** When a component reports an error (`onRuntimeError` for a script, the text of a refused query from your `resolveQuery`), send it back as the next message.

Between 2 and 3, [check the HTML](#check-before-you-show): most mistakes are caught before the dashboard is displayed. The example below is that loop written by hand.

Nothing else changes when the author is a model: the sandbox, the validation and your engine are those of the [sandbox setup](sandbox.md).

In an assistant such as Claude or ChatGPT, the loop is the conversation itself: an MCP server gives the model a tool that checks and shows the dashboard. See [MCP Apps](mcp-apps.md). In [Open WebUI](../examples/open-webui.md), the open-source chat interface, a tool server does the same: its tool checks the dashboard with the Python validator and answers with the page Open WebUI shows. Store the HTML of a dashboard, a few kilobytes, to show it again later or to another person; it will run with *their* rights.

## Check before you show

Some mistakes of a model show nothing at all: a tag that does not exist (`<scatter-plot>`, for `<scatter-chart>`), a self-closed tag (`<bar-chart ... />`, which swallows the rest of the page), an attribute that does not exist (`group-by`). `validateDashboard` reads the HTML and finds them before anyone sees the dashboard. Each problem says where, what and how to fix it, so the loop is: generate, validate, give the problems back to the model, show only what passes.

Two of them are warnings, not errors, since a page may use its own elements and attributes: a custom element that is not a component (`<scatter-plot>`, or `<my-widget>`), and an attribute that looks like one of the component but is not (`group-by`). Any other attribute is accepted. A model has no elements or attributes of its own: give these two warnings back too, as below.

``` js
import { embedDashboard, validateDashboard } from 'https://unytics.io/bi-components/dist/bi-components-host.js';

const dictionary = { metrics: ['revenue', 'orders'], dimensions: ['country', 'channel'], attributes: [] };
const dashboard = embedDashboard(container, { html: '', resolveQuery });

async function answer(messages) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const html = extractHtml(await askModel(messages));  // your model, your extraction
    const { errors, warnings } = validateDashboard(html, { setup: 'sandbox', dictionary });
    // The model has no elements or attributes of its own: for it, these are mistakes
    const problems = [...errors, ...warnings.filter((warning) => ['unknown-tag', 'unknown-attribute'].includes(warning.code))];
    if (!problems.length) {
      return dashboard.load(html);
    }
    const report = problems.map((error) => `line ${error.line}: ${error.message}`).join('\n');
    messages = [...messages, { role: 'assistant', content: html }, { role: 'user', content: `Fix these errors:\n${report}` }];
  }
}
```

With `dictionary`, a measure or a dimension the server does not know is an error too, with the names it knows; with its `synonyms`, `measure="turnover"` gets `Did you mean "revenue"?`. A [file of measures](measures-and-sql.md#the-validator) gives this dictionary. With `setup: 'sandbox'`, so is what a sandboxed frame refuses: a `where` attribute, a `<source-table>`. The validator reads text and runs nothing: your application still checks every query. The codes and the options are in the [JavaScript API](api.md#validatedashboardhtml-options).

On a server, or in a test, the same check is a command. It exits with 1 when the dashboard has an error:

``` bash
npx bi-components validate dashboard.html --setup sandbox --dictionary dictionary.json
npx bi-components validate dashboard.html --setup sandbox --measures measures.json   # a file of measures, in JSON
```

``` text
dashboard.html:12  error  missing-attribute  <bar-chart> needs one of these attributes: measure, measures. "metric" is not "measure". As in <bar-chart measure="revenue" by="region" breakdown-by="channel" stacked sort-by="revenue desc" limit="10"></bar-chart>
```

Which model, which prompt? [Evaluations](evals.md) measure it on a set of questions: how many dashboards pass the validator, how many send the queries a right answer sends, and what the prompt costs.

## JSON instead of HTML

A tool takes JSON, and so do A2UI and structured outputs. The same dashboard has a JSON form, one to one with the HTML:

``` json
{ "dashboard": [
  { "tag": "div", "class": "grid grid-cols-2 gap-4", "children": [
    { "tag": "score-card", "measure": "revenue", "compare": "year" },
    { "tag": "bar-chart", "measure": "revenue", "by": "country", "horizontal": true }
  ] }
] }
```

Give the model `dashboardJsonSchema({ descriptions: false })` as the input of a tool, and the [reference](#the-system-prompt) in its prompt. Check what it wrote with `validateDashboardJson`: each error has the path of its node (`dashboard[0].children[1]`), which the model finds more easily than a line. Show it with `embedDashboard(container, { json, resolveQuery })`. See the [JavaScript API](api.md#the-json-form).

The [**Vercel AI SDK** example](../examples/ai-sdk.md) draws a dashboard as the result of a tool, in a React app: the tool `showDashboard` takes the JSON form; the page draws the input of each call that passed the validator.

On **CopilotKit**, the same tool is a frontend tool that takes the HTML. Its handler answers the model with the errors, its render draws a dashboard that passed. `validateDashboard` comes from `bi-components/validate`, `capabilities` is what your engine answered to `{ mode: 'capabilities' }`, and `Dashboard` calls `embedDashboard`, as in the AI SDK example:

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

In a chat interface you run rather than build, [**Open WebUI**](../examples/open-webui.md), the tool is on a server of yours, in Python: it checks the HTML with `validate_dashboard`, and its answer is the page shown in the conversation.

An agent built on A2UI or json-render places components from a catalog instead: BI Components ships one for each, `bi-components/a2ui` and `bi-components/json-render`, with your measures in their instructions and the validator on what the agent wrote. See [A2UI, json-render and Markdoc catalogs](generative-ui-catalogs.md). The same page shows `bi-components/markdoc`, the tags as Markdoc tags, for an agent or a site that writes Markdoc.

## A semantic layer, or SQL expressions

Both work, with the same components and the same sandbox. You choose what the model is allowed to ask for:

| | The model writes | Your application checks | Choose it when |
|---|---|---|---|
| **Named measures** | Names of your dictionary: `measure="revenue" by="country"` | That each name exists; it then computes the measure its own way | You have governed definitions (a semantic layer, dbt metrics, SQL views) and want one definition of each figure |
| **SQL expressions** | Expressions on tables you expose: `table="orders" measure="sum(revenue)" by="country"` | Your engine refuses statements, sub-queries and unsafe functions, and accepts only the tables and columns you expose (the Host checks first, as a convenience) | You want the model to explore tables freely, without defining measures first |

In both cases the model never sends a full SQL statement: it sends a description of a chart, and your application builds the query. One application can accept both, and also queries it holds by their names. The playground uses named measures; the [direct SQL example](../examples/sandbox-direct-queries/index.html) shows the other way, with the SQL that was run. In code: [Named measures, SQL expressions, named queries](sandbox.md#4-named-measures-sql-expressions-named-queries).

## What a generated dashboard can and cannot do

A dashboard written by a model, or by another user, is untrusted code. It runs with the rights of the **viewer**, not of its author.

| It can | It cannot |
|---|---|
| Ask for what your engine allows (measures of the dictionary, or expressions on exposed tables), within the viewer's rights | Send a SQL statement or a sub-query, or get a measure, table or column your engine refuses |
| Display anything inside its frame, including custom charts | Read your page, cookies, storage or tokens |
| Set filters and options | See more rows than the viewer is allowed to |
| | Send data to another server |

The details, including what remains your application's responsibility, are in the [security model](security.md).

## Want this on your data?

The playground runs on sample data. Setting it up in a company means plugging your measures (a semantic layer, [dbt metrics](semantic-layers.md#metricflow), or plain SQL views) behind the Host, and connecting the model of your choice. [Contact me on LinkedIn](https://www.linkedin.com/in/paul-marcombes) or [open an issue](https://github.com/unytics/bi-components/issues).
