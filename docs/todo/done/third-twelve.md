---
title: The third list, done
search:
  exclude: true
robots: noindex, nofollow
---

# The third list: from a library to a contract

The third roadmap, kept for its briefs. All twelve items were built on 8 December 2026, in 1.8.0 and 1.9.0. The [current roadmap](../index.md) follows the [strategy of December 2026](../strategy.md).

This list comes from the [strategic analysis](analyse-strategique-2026-12.md) of December 2026. It no longer comes from the comparison pages, as the two first lists did. The [twenty items before it](index.md) are done, and 1.7.0 shipped what the analysis asked of the site: the new positioning, the security wording, named measures on files and the new comparison pages.

The goal changed with the positioning. BI Components does not try to catch up with BI tools. It aims to be **the obvious answer for a team that has its own metrics engine** and wants dashboards in its apps, written by its developers and by an LLM. What makes a team adopt it is now **a stable contract, measured quality and a kit for the other apps**, not new chart types.

No page of the site links here. Each item says why it matters, what to build and what "done" means. An item that grows beyond a week gets its own brief before it starts, as the earlier items did.

## How the order was decided

1. **Visible stability first.** An internal team only adopts a library that is versioned, published and stable. A 1.7.0 not on npm, or a Python package not on PyPI, costs more than any missing feature.
2. **Then the contract, as the product.** The engine is yours, so the contract between the tags and the engine is what the library is. It must be a file that can be checked, not three pages of prose.
3. **Then measure before changing the grammar.** "A model writes these tags well" has no figures behind it yet. An evaluation on real questions decides what to freeze, what to cut and which model to use.
4. **Then the kit for the other apps**: the conversation loop, observability, a theme and the wrappers, so that a second and a third team can ship without the data team in their code.
5. **Last, what widens the audience**: weight, currencies and languages, and bridges to the neighbours (A2UI, CopilotKit, the AI SDK, MCP servers).

## The list

| # | Development | Why now | Size | Needs |
|---|---|---|---|---|
| 1 | ~~[Release 1.7.0, and the Python package on PyPI](#1-release-170-and-the-python-package-on-pypi)~~ **Done** | Stability you can see | S | |
| 2 | ~~[The contract as a file: JSON Schema, capabilities](#2-the-contract-as-a-file-json-schema-capabilities)~~ **Done** | The contract is the product | M | |
| 3 | ~~[A conformance suite for engines](#3-a-conformance-suite-for-engines)~~ **Done** | "Is my engine right?" in one command | M | 2 |
| 4 | ~~[Evaluations on real questions](#4-evaluations-on-real-questions)~~ **Done** | Measure the promise made to LLMs | L | |
| 5 | ~~[Freeze the grammar, then reduce it](#5-freeze-the-grammar-then-reduce-it)~~ **Done** | Every attribute costs tokens and mistakes | M | 4 |
| 6 | ~~[A stronger server-side check of SQL expressions](#6-a-stronger-server-side-check-of-sql-expressions)~~ **Done** | The engine is the boundary: give it a better tool | M | |
| 7 | ~~[The conversation loop, packaged](#7-the-conversation-loop-packaged)~~ **Done** | Each app should not rewrite prompt, validate, render, correct | L | 4 |
| 8 | ~~[Observability](#8-observability)~~ **Done** | The raw material of evaluations and of the case for investing | M | |
| 9 | ~~[A kit for the teams that build business apps](#9-a-kit-for-the-teams-that-build-business-apps)~~ **Done** | Two or three apps of other teams, without help | M | 1, 7 |
| 10 | ~~[A lighter bundle](#10-a-lighter-bundle)~~ **Done** | 450 kB on store networks | L | |
| 11 | ~~[Currencies, languages, accessibility](#11-currencies-languages-accessibility)~~ **Done** | French-speaking stores, other currencies, screen readers | M | 5 |
| 12 | ~~[Bridges: A2UI, CopilotKit, AI SDK, an MCP server](#12-bridges-a2ui-copilotkit-ai-sdk-an-mcp-server)~~ **Done** | Be the data component they do not have | L | 2 |

Sizes: S is about a day for an agent with a review, M two to three days, L a week.

## Why each one

### 1 · Release 1.7.0, and the Python package on PyPI

**Done on 8 December 2026.** 1.7.0 is on [npm](https://www.npmjs.com/package/bi-components) and [PyPI](https://pypi.org/project/bi-components/), with the GitHub release `v1.7.0`. `release.yml` publishes all three with one run (#54, #55, #56): npm with Trusted Publishing, PyPI built and published with uv and Trusted Publishing, and each step skips what is already published.

- **1.7.0**: bump `package.json` and the version pins (README, install guide, MCP Apps guide, comments of `src/`), date the changelog, and dispatch `release.yml`. Check that `npm view bi-components version` gives 1.7.0.
- **PyPI**: the guides say `pip install bi-components`, but the package is not published. Add a workflow that builds and publishes `python/` with a trusted publisher, and the same version number as npm. Until then, the Python guide must say how to install from the repository.
- **Done when** `npm install bi-components@1.7.0` and `pip install bi-components==1.7.0` both work, and the docs pin 1.7.0.

### 2 · The contract as a file: JSON Schema, capabilities

**Done on 8 December 2026** (#60). `schema/query-spec.schema.json` and `schema/answer.schema.json`, and `{"mode": "capabilities"}` answered by the engines of a file of measures, in Python and in the browser.

The contract between the tags and the engine is spread over [Your metrics engine](../../guides/your-server.md), [Your backend](../../guides/your-server.md) and [Sandbox](../../guides/model-in-your-app.md). Make it a file.

- `schema/query-spec.schema.json` and `schema/answer.schema.json`, versioned (`"contract": "1"`), published with the package and on the site. They cover the three modes, filters and their conditions, comparisons, bins, params and options, and `rows` with `meta` (formats, labels, time column, comparisons, bins, errors).
- **Capabilities**: an engine may answer one optional query, `{"mode": "capabilities"}`, with what it accepts: the modes (semantic, table, named), the comparisons it knows (including its own, such as a comparable period of the retail calendar), its SQL dialect, its dictionary. The validator and the prompt read it, so a model is never told about a mode the engine refuses.
- List what an engine may customise: comparable periods, calendars through `params`, `variables`, options.
- **Done when** the schemas are tested against the fixtures shared by JavaScript and Python, the guide links them, and `validateDashboard` can take the capabilities.

### 3 · A conformance suite for engines

**Done on 8 December 2026** (#63). `npx bi-components test-engine <url>` reads the capabilities and prints what passes, fails or is skipped, and why. CI runs it on the Python and the browser engines.

`npx bi-components test-engine http://localhost:8000/api/queries` sends a fixed set of queries and checks the answers against the schema and against expected shapes: a key figure, rows by dimension, a time series, a comparison with `<m>_prev` and `<m>_variation`, sort and limit, values of a dimension, totals, an unknown name refused with a readable error, a batch with one failing query.

- The suite reads the capabilities (item 2) and skips what the engine does not claim.
- It runs against the Python engine and the engine in the browser in CI, so the three stay in line.
- **Done when** a team can run it on its own engine and get a list of what passes and what fails, with the reason.

### 4 · Evaluations on real questions

**Done on 8 December 2026** (#68). `npx bi-components eval`, a public set of 50 generated questions (35 English, 15 French; the private set was dropped: too few logged questions), two recorded runs replayed in CI. A blind run by an agent given only the prompt: 50/50 valid, 49/50 correct. No real model has been run yet.

The promise "a model writes these tags correctly" is not measured. The first user of the library has what nobody else has: real questions from people in stores and at headquarters.

- A format for a case: the question, the dictionary given to the model, and what a right answer must contain (measures, dimensions, a comparison, a period). Expected answers are checked on the queries the dashboard sends, not on its HTML text.
- A runner: `npx bi-components eval cases/ --model ...` writes a dashboard per case, validates it, renders it headless, collects its queries and scores **validity** (no validator error), **correctness** (the expected queries are there) and **cost** (tokens).
- A public set of 50 cases on the sample data of the site, and a private set of 100 to 300 anonymised questions from production, which stays with its owner.
- **Done when** the public set runs in CI on each change of the reference or the grammar, and gives one table per model.

### 5 · Freeze the grammar, then reduce it

Done in 1.9.0 (#72). The grammar was frozen, then the freeze was lifted by the maintainer on 8 December 2026. The full reference goes from 17,145 to 15,803 characters; the reference a model reads with a semantic engine in a sandbox goes to 12,966, under the 14,000 target, with the same scores on the recorded runs. What was removed, kept and why: `docs/todo/grammar-reduction.md`.

The reference for a model grew from 12,000 to about 20,000 characters, and small languages hide in attributes (`format="m:pct:bad<0.1:good>=0.3"`, `axis="0..1, right 0..1"`).

- Freeze: no new attribute without a case of the evaluation that needs it.
- Reduce: list the attributes almost never written by a model or by the examples, and those that cause most validator errors. Remove or merge them, with the validator naming the new form, as in 1.6.0.
- **Done when** the reference is back under a budget decided with item 4 (target 14,000 characters), with no loss of score.

### 6 · A stronger server-side check of SQL expressions

**Done on 8 December 2026** (#58). `compile_sql(check="ast")` with sqlglot, and `dialect=` for other databases.

The engine is the boundary. `compile_sql` checks words against a list of columns and safe functions. A check on the syntax tree is stronger.

- In the Python package, an optional `sqlglot` check: parse each expression, allow only column references of the exposed table, literals, operators and an allow-list of functions; refuse anything else, whatever its spelling.
- The same check writes the SQL in the dialect of the engine (`write="snowflake"`), which answers the question of dialects for engines that run on several backends.
- **Done when** the shared fixtures of refused expressions all fail with it, the [Measures and SQL](../../guides/measures-and-sql.md) guide shows it, and the [security model](../../guides/security.md) recommends it.

### 7 · The conversation loop, packaged

**Done on 8 December 2026** (#64, #71). `createConversation` in JavaScript, `Conversation` in Python and `bi_components.streamlit.conversation`. The Python validator is native (#71): no Node.js.

Today the loop (prompt, generate, validate, give the errors back, render, correct) is written once in the playground and again in each app.

- A small JavaScript module and a Python helper: `conversation.ask(question, history)` returns a dashboard that passes the validator, after at most N corrections, with the errors seen on the way. The model call is a function the app gives: no provider is built in.
- A Streamlit component `bi_components.streamlit.conversation`, which draws the history and the dashboards, built on `dashboard`.
- **Done when** the playground and the Streamlit example use it, and an app adds a conversation in about twenty lines.

### 8 · Observability

**Done on 8 December 2026** (#59). `onEvent` / `bic:event` / `on_event`, and the guide Observability.

The evaluations need examples, and the case for investing needs figures.

- Events from the Host and from `answer_batch`: a dashboard generated, a validator error, a query refused by the engine and why, a correction, the time to the first figure. One callback (`onEvent` in JavaScript, `on_event` in Python), with no data rows in the events.
- A page in the docs: what to log, how to anonymise a question before it becomes an evaluation case, and which figures show the value (active users, questions per week, share of dashboards with no error).
- **Done when** the Streamlit example logs the events and a short script turns them into evaluation cases.

### 9 · A kit for the teams that build business apps

**Done on 8 December 2026** (#66). `theme.css`, `bi-components/react` and `bi-components/vue`, and the guide Many apps, one engine.

What a second team needs to ship without the data team in its code:

- **A theme as a file**: the CSS variables, a palette and fonts, loaded once, applied in the page and in sandboxed frames.
- **Wrappers as packages**: the React and Vue examples of [React, Vue, Svelte](../../guides/in-your-app.md), published (`bi-components/react`, `bi-components/vue`), with types.
- **A guide for the platform team**: one endpoint of the metrics engine for all apps, how a measure becomes visible to the model, a version pinned per app, and how to upgrade.
- **Done when** a new app shows a dashboard on the shared engine in less than a day, following the guide alone.

### 10 · A lighter bundle

**Done on 8 December 2026** (#62, #70). `bi-components.js` is 68 kB compressed (454 kB before); `echarts.js` and `ssf.js` load on demand; the synchronous load was removed (#70).

`bi-components.js` weighs about 450 kB compressed, most of it the full ECharts.

- Build ECharts with only the charts and components used, and load the rarer charts (heatmap, funnel, waterfall, small multiples) on demand.
- Keep DuckDB-WASM out of the bundle, as now, and load it only for a `<source-table>`.
- Publish the weight of each file in the install guide, and fail the build when it grows by more than 5%.
- **Done when** a page with score cards, bars and lines loads under 250 kB compressed, with no change to the tags.

### 11 · Currencies, languages, accessibility

**Done on 8 December 2026** (#61). Currencies (ISO 4217), English and French, and accessibility.

- **Currencies**: `eur` is the only named currency. Add `currency:USD` (any ISO code), formatted by the locale of the page.
- **Languages**: the texts of the interface (period presets, "Total", "Previous period", empty states, errors shown to viewers) come from one dictionary, with English and French shipped, and a way for an app to give its own.
- **Accessibility**: a text alternative for each chart, generated from its answer (title, measure, extremes), and tables reachable from the keyboard.
- **Done when** a dashboard of the playground reads in French with no English left, and a screen reader announces each chart.

### 12 · Bridges: A2UI, CopilotKit, AI SDK, an MCP server

**Done on 8 December 2026** (#67, #69, #74). The JSON form of the tags, `npx bi-components mcp`, AI SDK and CopilotKit examples (#67); catalogs for A2UI 1.0 and json-render (#69) and live conversations on the site (#74).

BI Components should be the data component that generative UI frameworks do not have. See [A2UI, CopilotKit, AI SDK](../../compare/generative-ui.md).

- **A JSON form of the tags**, one to one with the HTML (`{"type": "bar-chart", "measure": "revenue", "by": "country"}`), and a renderer. It is what an A2UI catalog entry or a tool result needs.
- **Examples**: a React app with the Vercel AI SDK, and one with CopilotKit, each drawing a dashboard as the result of a tool.
- **A packaged MCP server**: `npx bi-components mcp --engine http://...` exposes a dashboard tool and its UI resource on any engine that follows the contract (item 2). Test it in Claude and ChatGPT, and update [MCP Apps](../../guides/claude-chatgpt.md) with what works.
- **Done when** each example runs from its README, and the MCP server shows a dashboard in at least one assistant.

## Outside the code

- **A security review** of the sandbox and of the server checks by someone outside the project, with the report linked from [SECURITY.md](https://github.com/unytics/bi-components/blob/main/SECURITY.md).
- **A case study**, with the agreement of the first user: the architecture, the number of users, what an engine on several backends brings.
- **Two articles**: "Why your LLM should not write SQL for your store managers" and "One metrics engine, every surface: Streamlit, your apps, Claude".
- **A review of the documentation by a native English speaker**, and pages half as long.

## Not planned

What the analysis says not to do, unless the first user or the teams of item 9 ask for it:

- feature parity with BI tools: maps, drill-down, automatic refresh, scheduled e-mails;
- making the file of measures a semantic layer that competes with the engines it sits in front of;
- new powers for the sandbox without a real need;
- chasing stars rather than adoption by teams that have the same problem.
