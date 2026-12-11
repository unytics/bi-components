---
budget: guide
---

# Security model

A dashboard someone else wrote, a model or a user, runs inside your application with the rights of the person looking at it. Three layers keep it in its place: the browser isolates its code, your page checks its messages, your server decides what is answered. Only the last one is a boundary against the viewer too.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/boundaries.svg"
</figure>

In the two other setups you write the dashboard yourself, and there is no frame: in a [static page](static-page.md) the viewer can read every file the page loads, so give each viewer a file with only their rows ([A static page](../reference/security-controls.md#a-static-page)); with [your backend](backend.md), your endpoint is the guard, as for any API.

## 1. The browser isolates the code

`embedDashboard` creates the iframe itself, with `sandbox="allow-scripts"` and nothing else, inside a second frame that cannot navigate. The dashboard has its own empty origin and a content security policy with no network:

- it cannot read your page, its cookies, its storage or its tokens;
- it cannot send data out: no `fetch`, image, font, form or beacon to an address of its choice;
- it cannot navigate your page, open a popup, print or save a file on its own.

What it can do, by design: query anything the viewer may see, and draw whatever it wants inside its frame, wrong numbers or a fake form included. The full list of attacks and what stops each one: [The case to design for](../reference/security-controls.md#the-case-to-design-for). The end-to-end tests check it in Chromium, Firefox and WebKit on every pull request.

## 2. Your page checks the messages

The frame sends names and values, never a query. Your page, the Host, accepts messages from its own frame only, rebuilds every query from a strict schema, refuses statements and unsafe functions in SQL expressions, and applies the viewer's filters as it holds them. This gives the author or the model a quick, readable error. It is a first line: a viewer who opens the developer tools can call your API without it.

Downloads, links and print are off until you pass an option, and each goes through checks of the Host: [Downloads](../reference/security-controls.md#downloads), [Links](../reference/security-controls.md#links), [Print](../reference/security-controls.md#print).

## 3. Your server decides

No generated query runs on your server: your engine writes it from the names it knows. Like any API, it:

- rebuilds each query, and refuses the names, tables, columns and expressions it does not allow;
- applies the rights of the session to every query, failing closed;
- bounds rows, names and values.

The list, field by field: [What your server must check](../reference/query-contract.md#what-your-server-must-check). The one exception is opt-in: an engine that declares `views` runs a SELECT a model wrote, checked on its syntax tree against an allow-list of tables and signed by your server; its SQL never goes through the frame. Run it with a read-only role: [Views written by the model](../reference/security-controls.md#views-written-by-the-model).

## What your application must do

The browser closes the direct ways out. What remains goes through your page or through the viewer:

- **Keep what comes from the frame private to the viewer.** Filter values, error messages and events are written by the dashboard: saved in a shared view or shown to its author, they can carry the viewer's data.
- **Put nothing secret in `variables`.** The dashboard reads them.
- **Check `event.source` in your other `message` listeners.** The dashboard can post to any window above it.
- **Say who wrote the dashboard**, outside the frame, so that its content never passes for your interface.

The seven points in full: [What your application must do](../reference/security-controls.md#what-your-application-must-do).

## Report a vulnerability

Found a way out of the sandbox? Tell us privately: [SECURITY.md](https://github.com/unytics/bi-components/blob/main/SECURITY.md). Every control, message by message: [Security controls](../reference/security-controls.md).
