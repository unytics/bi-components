---
budget: guide
---

# Security model

Who writes the tags decides what isolates their code; who answers decides what guards the data.

| Who writes | What isolates the code |
|---|---|
| 1 · You | Nothing to isolate: it is your code |
| 2 · A model or your users, in your app | A sealed frame of your page: [below](#1-the-browser-isolates-the-code) |
| 3 · A model, in Claude or ChatGPT | The client's sandbox: [below](#in-claude-and-chatgpt) |

| Who answers | What guards the data |
|---|---|
| A · A file | What is in it: give each viewer only their rows ([A static page](../reference/security-controls.md#a-static-page)) |
| B · Your server | Your endpoint, as any API: [below](#3-your-server-decides) |
| C · A hosted engine | Its rules: row-level security, a token your backend signs |

In your app, three layers keep a dashboard a model wrote in its place: the browser isolates its code, your page checks its messages, your server decides, with the viewer's rights. Only the last is a boundary against the viewer too.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/boundaries.svg"
</figure>

## 1. The browser isolates the code

`embedDashboard` writes the iframe, `sandbox="allow-scripts"` only, inside a second frame that cannot navigate: an empty origin, a policy with no network.

- it cannot read your page, its cookies, its storage or its tokens;
- it cannot send data out: no `fetch`, image, font, form or beacon to an address of its choice;
- it cannot navigate your page, open a popup, print or save a file on its own.

It can still query anything the viewer may see, and draw anything in its frame, a fake form included: [The case to design for](../reference/security-controls.md#the-case-to-design-for). The browser tests check it in Chromium, Firefox and WebKit.

## 2. Your page checks the messages

The frame sends names and values, never a query. Your page, the Host, accepts messages from its own frame only, rebuilds every query from a strict schema, refuses unsafe SQL expressions, and applies the viewer's filters. The model gets a quick error. It is a first line: a viewer with the developer tools can call your API without it.

Downloads, links and print are off until you pass an option: [Downloads](../reference/security-controls.md#downloads), [Links](../reference/security-controls.md#links), [Print](../reference/security-controls.md#print).

## 3. Your server decides

No generated query runs on your server: your engine writes it from the names it knows. Like any API, it:

- rebuilds each query, and refuses the names, tables, columns and expressions it does not allow;
- applies the rights of the session to every query, failing closed;
- bounds rows, names and values.

Field by field: [What your server must check](../reference/query-contract.md#what-your-server-must-check). One exception, opt-in: an engine that declares `views` runs a SELECT a model wrote, checked against an allow-list of tables; run it with a read-only role ([Views written by the model](../reference/security-controls.md#views-written-by-the-model)).

## In Claude and ChatGPT

The client's sandbox runs what the model writes; a visual of the thread holds its rows and sends no query. Your MCP server is the guard, as in 3: its tools only read, except `save_artifact`, called when the person asks; the model reads at most 20 rows of a result; every query of an artifact is checked. The example server has no authentication: every session sees every country. Rights per user need OAuth on your server ([Not yet](../reference/mcp-server.md#not-yet)).

## Outputs: what a delivery sends

An email, a card or a file shows what its queries returned, to everyone who receives it. Run a delivery with an identity scoped to its recipients (`Artifact(html=html).render(engine, rights=...)` applies them as for a viewer), keep its secrets (SMTP, the Slack token, the Teams and Google Chat URLs) on your server, and send aggregates: a detail table goes to whoever may read each row. The render escapes every text of the data for its channel, keeps only `https` links, and writes values, never formulas, in Excel. [Security controls](../reference/security-controls.md#outputs) has the detail.

## What your application must do

- **Keep what comes from the frame private to the viewer.** Filter values, errors and events can carry the viewer's data.
- **Put nothing secret in `variables`.** The dashboard reads them.
- **Check `event.source` in your other `message` listeners.** The dashboard can post to any window above it.
- **Say who wrote the dashboard**, outside the frame.

All seven: [What your application must do](../reference/security-controls.md#what-your-application-must-do).

## Report a vulnerability

Found a way out of the sandbox? Tell us privately: [SECURITY.md](https://github.com/unytics/bi-components/blob/main/SECURITY.md). Every control, message by message: [Security controls](../reference/security-controls.md).
