# Reference

Every tag, API, command and setting. Open a piece of the map, or find it below by what you are doing. The guides tell a task step by step, from [Get started](../guides/index.md).
{ .ref-intro }

<div class="ref-map" markdown>
<div class="ref-map__zone ref-map__model" markdown>
<p class="ref-map__where">Who writes the page: <span class="ref-map__who">you, or a model</span></p>
[**Claude and MCP**<span>a model writes the tags</span>](mcp-server.md){ .ref-map__node .ref-map__node--main }
[**Evaluations**<span>scores what it writes</span>](evals.md){ .ref-map__node }
</div>
<p class="ref-map__arrow ref-map__writes">writes the page, then the page runs without it</p>
<div class="ref-map__zone ref-map__browser" markdown>
<p class="ref-map__where">In the browser</p>
[**Tags**<span>the page</span>](components.md){ .ref-map__node .ref-map__node--main }
[**JavaScript**<span>the script and its APIs</span>](install.md){ .ref-map__node }
</div>
<p class="ref-map__arrow ref-map__ask">asks for figures, by name</p>
[**Query contract**<span>names and values in, rows out</span>](query-contract.md){ .ref-map__node .ref-map__node--main .ref-map__contract }
<p class="ref-map__arrow ref-map__answer">answered on your side</p>
<div class="ref-map__zone ref-map__server" markdown>
<p class="ref-map__where">On your server</p>
[**Engines**<span>a file, Cube, dbt, Supabase</span>](semantic-layers.md){ .ref-map__node }
[**Python library**<span>answers, renders, serves</span>](python/index.md){ .ref-map__node }
[**Command line**<span>validate, test, render</span>](cli.md){ .ref-map__node }
</div>
<div class="ref-map__zone ref-map__guard" markdown>
<p class="ref-map__where">Your engine checks</p>
[**Security controls**<span>who checks what</span>](security-controls.md){ .ref-map__node }
</div>
</div>

## Write a dashboard: tags and JavaScript

<div class="ref-groups" markdown>
<div class="ref-row" markdown>
**Tags**: the HTML tags of a dashboard and their attributes.

[Components](components.md){ .ref-main } [Outputs](outputs.md) [Theme, layout and language](theme.md)
</div>
<div class="ref-row" markdown>
**JavaScript**: the script to load, from a CDN or npm, and what a page, a Host and a model call in the browser.

[From a CDN](install.md#from-a-cdn){ .ref-main } [With npm](install.md#with-npm) [Versions](install.md#versions) [Upgrading](install.md#upgrading) [Host library](embed-dashboard.md){ .ref-main } [window.dashboard and frames](window-dashboard.md) [Validator](validate.md) [Components of your own](define.md) [A bundle of your own](bundle.md) [Prompt and chat kit](generative-ai.md) [React, Vue, Svelte](frameworks.md) [Generative UI catalogs](generative-ui-catalogs.md)
</div>
</div>

## Answer it: a contract and your engine

<div class="ref-groups" markdown>
<div class="ref-row" markdown>
**Engines**: what a tag asks, what an engine answers, and the engines.

[Query contract](query-contract.md){ .ref-main } [File of measures](measures-file.md) [Cube, MetricFlow, dbt](semantic-layers.md) [Supabase](supabase.md)
</div>
<div class="ref-row" markdown>
**Python library**: the package that answers queries, renders outputs and serves a model.

[Overview](python/index.md){ .ref-main } [Engines and queries](python/engines.md) [Artifacts and stores](python/artifacts.md) [Outputs and channels](python/outputs.md) [MCP server, agent and chat](python/conversation.md) [Skills](python/skills.md) [Streamlit](python/streamlit.md) [Errors](python/errors.md)
</div>
</div>

## Let a model write it

<div class="ref-groups" markdown>
<div class="ref-row" markdown>
**Claude and MCP**: the MCP server and the live dashboards of Claude.

[MCP server](mcp-server.md){ .ref-main } [Claude artifacts](claude-artifacts.md)
</div>
<div class="ref-row" markdown>
**Evaluations and observability**: how to score what a model writes, and trace it.

[Evaluations](evals.md#evaluations){ .ref-main } [Observability](evals.md#observability)
</div>
</div>

## Run it and keep it safe

<div class="ref-groups" markdown>
<div class="ref-row" markdown>
**Command line**: every command of the npm and Python packages.

[npm: validate, test-engine, eval, render](cli.md){ .ref-main } [Python: measures, render, chat](cli.md#python-measures)
</div>
<div class="ref-row" markdown>
**Security controls**: each check behind the security model, and who makes it.

[What your engine must check](security-controls.md#what-your-engine-must-check){ .ref-main } [The frame](security-controls.md#how-the-frame-is-written) [Report a vulnerability](security-controls.md#report-a-vulnerability)
</div>
</div>
