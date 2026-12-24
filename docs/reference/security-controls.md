# Security controls

The guide: [Security model](../guides/security.md). This page holds the detail.

This page is about the [sandbox](../guides/model-in-your-app.md): a dashboard written by someone else (a language model, a user), shown inside your application. It says what the library guarantees, how, and what remains your engine's job.

In short:

- **The browser isolates the code.** What a model writes runs in a sandboxed frame with no network: it cannot read your application, its cookies or its tokens, and cannot send data out. This is what the library guarantees, and what this page details.
- **No generated query runs on your server, unless you opt in to views.** The frame sends names, values and, if your engine accepts them, single SQL expressions. Your engine writes the query. An engine may also take [views](#views-written-by-the-model): one read-only SELECT a model writes, checked and kept by your server. Its SQL never goes through the frame.
- **Your engine decides what is answered.** It checks every query and applies the rights of the viewer. The library checks queries in the browser too, to give the author or the model a quick error: a first line, not the boundary.

When you write the dashboard yourself, there is no frame:

- on a [file](../guides/on-a-file.md), whoever opens the page can read every file it loads: serve each viewer a file with only what they may see (see [Data for each viewer](#a-static-page));
- with [your server](../guides/your-server.md), your endpoint is the only guard, as for any API: see [What your server must check](query-contract.md#what-your-server-must-check).

## The case to design for

A malicious author writes a dashboard (HTML **and JavaScript**, both allowed), and another person opens it. The dashboard then runs with the rights of the person looking at it.

**What the author's code can do, by design**

- Query anything the viewer is allowed to see (your engine and row-level security apply to the viewer, not to the author), and display whatever it wants inside its frame, including wrong numbers or a fake form.
- Send messages to the Host: queries, filter changes, error reports.
- Write the clipboard when the viewer clicks in it, or change what their Ctrl+C copies, as any web page: a copy button of its own works, and a hostile dashboard may replace the text. It sends nothing out; look at a text before pasting it in a terminal.

**What it cannot do**

| Attack | Stopped by |
|---|---|
| Read the Host page, its cookies, storage or tokens | `sandbox="allow-scripts"` without `allow-same-origin`: the dashboard has its own empty origin. `embedDashboard` creates the iframe itself, with this attribute and no other. |
| Send data out with `fetch`, images, CSS, fonts, forms, beacons | The content security policy of the dashboard (`default-src 'none'`, `connect-src 'none'`, `form-action 'none'`). The frame downloads `bi-components.js`, the libraries next to it (`echarts.js`, `ssf.js`) and the [files the Host gives it](#what-the-frame-can-reach): the policy names each file, and no other address can be requested. There is no option to open it: an engine in the browser (DuckDB-WASM, [Cube](semantic-layers.md#in-a-sandboxed-frame)) is called by the Host, in `resolveQuery`, after its checks. |
| Navigate itself to `https://evil.example/?data=...` | `embedDashboard` puts the dashboard in a second sandboxed frame, inside a small document written by the library whose policy is `frame-src 'none'`. The Host needs no configuration for this. |
| Navigate the Host page, open popups or dialogs, start downloads | The sandbox (no `allow-top-navigation`, `allow-popups`, `allow-modals`, `allow-downloads`). |
| Drop files on the viewer's disk, or a file that is not what it claims | A frame never saves a file. A Host that passed `downloads` saves it, after [its checks](#downloads). Without the option, the request is ignored. |
| Send the viewer to a page of its choice, or the data in the address of another site | A frame never opens a page. A Host that passed `links` opens an `http` or `https` address under one of its prefixes, after [its checks](#links). Without the option, the request is ignored. |
| Print itself, or run code in what the Host prints | No `allow-modals` in its sandbox. A Host with the `print` option prints a copy it [cleans and locks](#print), from a frame of its own. |
| Run SQL or ask for anything outside the dictionary | Your engine, which refuses the mode, tables, columns, expressions or names it does not allow. Before it, the Host rebuilds every query and refuses statements, sub-queries and unsafe functions: a first line. |
| See more than the viewer | Your engine, which applies the rights of the session to every query. `restrictFilters` applies them on the Host too, as a first line. |
| Flood the engine in the viewer's name | `maxPendingQueries` (200 at a time by default). |
| Push the page of the Host around by growing without end | The height of the frame is the Host's. With `autoHeight` (off by default), it follows the dashboard [within a bound](#the-height-of-the-frame). |

Checked in Chromium, Firefox and WebKit by the end-to-end tests of each pull request (navigation by a script, a link or a refresh, downloads, forms, pings, prefetch, nested frames, WebRTC, network requests: a server that receives them counts none).

## What your application must do

The browser no longer lets data out directly, so the remaining ways out go **through the Host** or **through the viewer**:

1. **Anything the Host stores or shows to other people is a way out.** The dashboard chooses the filter values, the options and the text of its error reports. If the Host saves that state in a shared place (a saved view, a shareable URL) or shows a dashboard's errors to its author, the author can encode the viewer's data in it and read it later.
    - Keep what comes from the iframe private to the viewer. Do not persist it in anything the author can read.
    - Never give `onRuntimeError` messages to the author or to a shared log without review. `embedDashboard` clips them (500 characters, 2000 for the stack) and bounds filter values (256 characters), which limits the volume but does not close the channel.
    - The same holds for the events of `onEvent` (see [Observability](evals.md#observability)): they hold no data row, but the names of a refused query and the message of a runtime error are written by the dashboard. Keep the log private to your team.
2. **`variables` are readable by the dashboard.** Never put tokens, e-mail addresses or anything secret in them.
3. **Other message listeners of your page.** The dashboard can call `postMessage` on any window above it. `embedDashboard` only accepts messages from its own iframe; your other `message` listeners must check `event.source` or `event.origin` (which is `"null"` for the dashboard) too.
4. **The viewer can be fooled.** The dashboard can ask the viewer to copy a text, scan a QR code or type a password. Show clearly, outside the frame, who wrote the dashboard, and never let a dashboard's content look like your own interface.
5. **Low-volume technical channels.** WebRTC and DNS hints are not covered by `connect-src`. The first script of the dashboard removes the WebRTC constructors and any nested frame (which would get them back), but this is JavaScript defense in depth, not a browser guarantee. A determined author may still leak a few bytes per second.
6. **Availability.** A dashboard can freeze the tab with an endless loop. Nothing here prevents it; reloading without the dashboard does.
7. **Your server checks again.** The Host runs in the viewer's browser: its rules stop a dashboard, not a viewer who opens the developer tools. Your endpoint validates every query and applies the rights of the session, as any API does.

In short: with these protections a malicious dashboard cannot take over the viewer's session or the Host, and has no direct way to send data out. Treat what it shows as untrusted, and treat what it sends you as untrusted text you keep private.

## A static page

The file is downloaded by the viewer's browser, as the page is: it can be protected the same way, and hold only what this viewer may see.

- **Behind your login.** An address on the same site as the page is requested with its cookies: `url="/data/orders.parquet"` is answered by your application, which knows who is asking.
- **One file per viewer.** That address can return a file written for this viewer, with their rows only: a Parquet file exported by your server for each customer, or the answer of an endpoint that runs one query for the signed-in user. The components then filter, group and compute in the browser, on what they were given.
- **On another site**, such as a bucket: give a signed address that expires, written into the page by your server for this viewer. Cookies are not sent to another site.
- **With a token**, load the data from a script: fetch it with your headers, then give the records to the table.

``` html
<source-table name="orders" date-column="date"></source-table>

<script type="module">
  const response = await fetch('/api/my-orders', { headers: { authorization: `Bearer ${token}` } });
  const table = document.querySelector('source-table[name="orders"]');
  table.data = await response.json();   // only this viewer's rows
  await table.load(true);
</script>
```

The browser keeps a file it has downloaded. When the same address serves different viewers, answer it with `Cache-Control: private, no-store`, or put the viewer in the address (`/data/orders.parquet?customer=42`), so that a second account in the same browser never gets the file of the first.

What a viewer may not see must not be in their file: a filter of the page hides rows, it does not protect them. When the rows of a viewer are too many to download, the queries belong on your server: see [Your server](../guides/your-server.md).

## What your engine must check

Your engine is the security boundary. The Host and the frame run in the viewer's browser: their checks stop a dashboard, not a viewer who opens the developer tools and calls your API directly. So your engine, as any API:

- rebuilds each query from the names it knows, and refuses the others;
- refuses SQL expressions, or checks each one on the server: its table, its columns, its functions. In Python, check them on their syntax tree: `compile_sql(spec, tables=..., check="ast")` (`pip install "bi-components[sqlglot]"`). It allows only the columns of the table, literals, operators and a list of functions, however an expression is written; see [The check on the syntax tree](python/engines.md#the-check-on-the-syntax-tree);
- applies the rights of the session to every query, failing closed;
- bounds rows, names and values.

The list, field by field: [What your server must check](query-contract.md#what-your-server-must-check).

## Views written by the model

Off unless your engine declares `views` in its capabilities. A view is a `<source-view>` a model writes for a question the measures cannot answer: one SELECT with joins, window functions or CTEs, read by components with `table="its name"`. It is the one case where SQL written by a model runs in your database, so the rules are strict:

- **The SQL never goes through the frame.** Your server checks and signs the views of the answer of the model (`ViewRegistry.register`), and `embedDashboard` leaves every `<source-view>` out of the document of the frame. The frame only sends `table="name"`, with the token the server signed for the views of that dashboard. A frame cannot send SQL, nor `where`.
- **One read-only statement.** `bi_components.views` reads the view on its syntax tree (sqlglot): one SELECT, no `INSERT`, `DELETE`, `COPY`, `ATTACH`, `SET`, `PRAGMA`, no `SELECT ... INTO`, no `FOR UPDATE`, no recursive CTE. The SQL that runs is written again from the tree, without comments.
- **An allow-list of tables.** Each table the view reads is resolved scope by scope (a CTE cannot hide a table, nor take the name of one), and must be in the list you give. No table functions (`read_csv`, `read_parquet`, `glob`...), no qualified calls, no function outside the safe list: warehouse functions that reach files, the network, secrets, settings or a model (`current_setting`, `getenv`, `ai_*`, `ml_*`) are refused. This is the way out to watch: a function of the warehouse that sends data elsewhere would not be stopped by the frame.
- **The rights of the viewer.** Every table the view reads is replaced by its rows the viewer may see (the columns of `row_level_filters` it has), before any join or window function. An empty scope is refused, as your engine refuses it.
- **Bounded.** At most 8 views per dashboard, 20,000 characters each, a row limit on every answer.
- **A signed token, checked again.** The token holds the checked views and an HMAC of your secret: any instance of your server reads it, and a forged one is refused. The views are checked again when a token is read, so even a leaked secret gives no more than a model may write.
- **Not certified.** Every answer of a view carries `meta.certified: false`, and its component shows an "Exploratory" badge.

What remains yours: run the views with a **read-only role** that sees only the tables of the allow-list, with a timeout and a cost limit in the warehouse. The checks above stop a model; the role stops everything else. See [Views written by the model](../guides/measures-and-sql.md#views-written-by-the-model) for the setup.

## What the browser checks (a first line)

!!! note "Not a security boundary"
    These checks give an early error, written for the author or the model, and keep malformed messages away from your code. They are not a reason to check less on your server: anyone can send your API a query without going through them.

Before `resolveQuery` sees a query:

- a message is accepted only if `event.source` is the iframe `embedDashboard` created (the origin of a sandboxed iframe is `"null"`, so it proves nothing);
- every query is rebuilt from a strict schema: names as lists of strings, primitives or one of two conditions in `filters` (see below), a bounded `limit`, `sort_by` among the returned columns; unknown fields are dropped;
- a named query has a plain name (letters, digits, `_`), and comes with the filters and period of the viewer as the Host holds them, not as the dashboard describes them;
- with SQL expressions (`mode: 'table'`), the table is a plain name and each expression is one expression: no statement or sub-query (`select`, `union`, `attach`, `pragma`...), no comment, no `;`, no quote outside string literals, no call to a function outside a list of safe ones (aggregates, dates, text, math), no `current_user` and the like. Any other word is a column name;
- `bins` (a histogram) names one dimension of the query and a width that is a number above 0, or the query is refused: a frame cannot ask for a width of 0. A tiny width still makes many groups, so the bounded `limit` matters;
- `params` are dropped unless your `sanitizeParams` accepts them.

A filter may be a condition: `{ "between": [from, to] }` or `{ "contains": "text" }`. Two threats come with it, and each has its answer:

- **A frame that sends a large, nested or unknown object.** `sanitizeFilters` accepts an object with exactly one key, `between` (two numbers or two `YYYY-MM-DD` days, one end may be `null`, not both) or `contains` (a text of 1 to 256 characters), and rebuilds it. Anything else is refused before `resolveQuery`, as `{ "$ne": null }` always was. The compilers refuse it too.
- **A condition that reaches rows outside the rights.** With row-level security, `restrictFilters(filters, { amount: [...] })` evaluates a condition on a dimension the viewer is limited on against the allowed values, in the library, and puts the list of those that pass in its place: `{ "contains": "a" }` on `country` for a viewer allowed France and Italy becomes `["France", "Italy"]`, never Spain. None pass: "Access denied". Your server then sees a plain list on that dimension. A server that adds the rights as a separate condition (`country in (...) and ...`) is safe as well: a condition only narrows. A server that ignores a condition it does not know is not: refuse it.

`required` on a `<value-filter>` or a `<period-filter>` only makes the components wait for a value. A frame can still send a query without it: limit what a viewer may see in `resolveQuery` or on your server, as above.

Which names, tables and columns exist, and who may read them, is for `resolveQuery` and your server: see [Named measures, SQL expressions, named queries](../guides/measures-and-sql.md#in-a-sandbox). Every query of the frame goes through `resolveQuery`: from the frame, there is no second path to your engine. Your API itself stays reachable from outside the frame, which is why it checks every query.

## Downloads

A sandboxed frame cannot save a file: its sandbox has no `allow-downloads`, on purpose. The [`download`](components.md#download) button of a component therefore asks the Host, with a `DOWNLOAD_REQ` message, and the Host saves the file from its own page.

This is **off by default**: without the `downloads` option of `embedDashboard`, the message is ignored like any unknown one, the frame is told nothing, and the components show no button.

``` js
embedDashboard(container, { html, resolveQuery, downloads: true });
```

The dashboard only holds data the viewer may see, since the Host answered each of its queries: a download leaks nothing new to the viewer. The threats are a dashboard that drops files on the viewer's disk without being asked, files that are not what they claim, and very large messages. So with `downloads`, the Host:

- accepts three types, `text/csv`, `image/png` and Excel, and makes the content match. An image must be a `data:image/png;base64,` address whose decoded bytes are those of a PNG. A CSV is saved as text, with the type `text/csv`, whatever it contains. For Excel the frame never sends a file: it sends the table as JSON (columns, then rows of numbers, texts, booleans and empty cells, within the limits of a sheet), the Host reads it again into a new table and writes the `.xlsx` itself. Every text is a text cell, never a formula;
- with [outputs](outputs.md), two more: a card as JSON (`application/json`), parsed and written again by the Host, an object of 1 MB at most; and an email, sent as the JSON of its parts, never as a MIME message. The Host cleans its HTML as a [snapshot](#print) (with only its own `cid:` images), checks each image is a PNG and each attachment a PNG or an Excel table, and writes the `.eml` itself;
- rebuilds the name (letters, digits, `-` and `_`, 80 characters at most) and takes the extension from the type. The frame never chooses an extension: `invoice.pdf.exe` sent as a CSV is saved as `invoice-pdf.csv`;
- refuses a content above 20 MB;
- accepts at most one download per second and five per minute for a dashboard. A refused request counts too. The rest is dropped, and reported to `onRuntimeError`;
- listens to its own frame only, as for every message.

**A frame cannot prove that the viewer clicked.** A script of the dashboard can send the same message as the button. The rate limit is the answer to that, and the reason `downloads` is off unless you ask: a hostile dashboard can save at most five small files a minute, each a `.csv`, an `.xlsx`, a `.json` or an `.eml` written by the Host, or a real `.png`, in the downloads folder of the viewer, who sees them arrive in the browser.

What remains yours:

- **The content of a CSV is written by the dashboard.** A script of the dashboard can send a file of its own, not the one the components write. The Host reads each cell again and puts a leading apostrophe before a cell a spreadsheet would run as a formula (`=`, `+`, `-`, `@`, unless it is a number), as the components do. The rest of the file is what the dashboard wrote: rows it made up, for instance. To refuse or rewrite them, give a function.
- **A function sees every checked file before it is saved**: `downloads: (file) => { ... }` gets `{ name, type, content }`, to log it, to ask the viewer, or to send it to your own export service. Returning `false` stops there. What it receives was written by the dashboard: keep it private to the viewer, as the rest of what a frame sends.

In the frame, a [dashboard script](outputs.md#dashboard-script) is one more script of the dashboard: the frame is what holds it, not the list of what it is refused, which keeps the page and the outputs the same.

## Outputs

The outputs (`<output-email>`, `<output-teams>`, `<output-slack>`, `<output-google-chat>`, `<output-xlsx>`, `<output-png>`: [reference](outputs.md)) turn the answers of an engine into messages and files. BI Components renders them and never sends them.

| Risk | What the render does |
|---|---|
| A value of the data written as markup (`<script>`, `**bold**`, `<!channel>`, `[link](...)`) | Escaped for each channel: HTML entities in the email and Google Chat, the Markdown characters of Teams, `&`, `<` and `>` in Slack (no mention, no link from data) |
| A link to anywhere | `link` and the links of a `<data-table>` are kept only when `isSafeLink` accepts them (`https`, the hosts you give with `--link-host` or `link_hosts`); else the text alone |
| A figure the engine did not answer, in a subject or a card | Placeholders only (`{period}`, `{as_of}`, `{title}`); digits next to a measure in `subject`, `title` or `text` are refused (`output-literal-figure`) |
| A formula in a cell (`=HYPERLINK(...)`) | The Excel file holds values; a text that starts with `=`, `+`, `-` or `@` stays text |
| A file from a sandboxed dashboard | The frame sends the parts (the HTML and images of the email, the tables of the Excel file, the bytes of a PNG, a card as JSON); the Host cleans the HTML (`sanitizeSnapshot`, `cid:` of its own parts only), checks each image and card, and builds the `.eml` and the `.xlsx` itself. It never takes a ZIP or a MIME message from the frame |
| Who sees what | An output shows what its queries returned: run a delivery with an identity scoped to its recipients (`Artifact(html=html).render(engine, rights=...)` applies `restrict_filters`, as for a viewer) |
| The code of the [dashboard script](outputs.md#dashboard-script), on your server | It runs in QuickJS, a JavaScript engine in WebAssembly, in a thread of its own: no file, no network, no process, no environment variable, no code made from a text. 1 second and a bounded memory, then it is stopped. It gets the page and the answers of the queries it asks, which your engine answers as those of a component, with the same rights and limits; 20 at most. The page it leaves is checked (no script, no frame, no `on...` attribute, 20 components added at most) before it is rendered, and each channel escapes it as any page |
| A figure in the address of a link the [dashboard script](outputs.md#dashboard-script-links) writes | Refused, unless the host is in `link_hosts` (`linkHosts`): without that list none is accepted, nor `mailto:`. The links of the page as saved are unchanged. A text is a text: some mail and chat apps make a link of an address written in one |
| Secrets | The SMTP password, the Slack token, the URLs of a Teams workflow and of a Google Chat webhook are your server's: never in the document, the page, the files or a prompt. Your server renders and sends ([Sending](#sending)) |

### Copy the code of a card

A browser may refuse the Clipboard API to a sandboxed frame (Chromium does). **Copy**, in the Code view of a card, therefore asks the Host with a `COPY_REQ` message holding the text, and the Host writes it from its own page. On by default: what is copied is a card the viewer sees and asked for, and a dashboard could as well show any text to copy by hand. `clipboard: false` turns it off; the message is then ignored like any unknown one. A dashboard can write the clipboard [without the Host](#the-case-to-design-for), for a click; the Host gives it no more than that:

- copies only while its page has the activation of a click: the click of the viewer in the frame activates every frame above it, up to your page (`navigator.userActivation.isActive`); a script that sends the message on its own copies nothing;
- copies only a string of 1 MB at most that is a JSON object or list, never a line of text;
- answers `COPY_RES` with whether it copied, so the frame shows the JSON to copy by hand otherwise; what it refuses is reported to `onRuntimeError`;
- listens to its own frame only, as for every message.

### Sending

The library renders the outputs and never sends them: no option of `embedDashboard` sends, no message of the frame asks the Host to send, and the tabs show no button to send. A frame has no network, and holds no address, token or recipient. Sending is your server's job: it renders the outputs again with the [Python package](outputs.md) (`Artifact.render`, with the rights of whoever the output is for) and posts them with its own secrets, on a schedule or when a viewer asks. The [destinations](python/artifacts.md#destinations) of the chat kit do it: one render on the server, with the rights of whoever sends (of its author, as they are at that moment, for a [schedule](python/artifacts.md#schedules)), then each output to its destination. The address of a webhook must be on `hooks.slack.com`, `*.environment.api.powerplatform.com`, `*.logic.azure.com` or `chat.googleapis.com` (the checks of `bi_components.channels`); it is sealed by the key of the host, read on the server for a send only, and never in an answer, a message or a log: not even its owner sees it again.

## Links

A sandboxed frame cannot open a page: its sandbox has no `allow-popups` and no `allow-top-navigation`, on purpose. A link of a [`<data-table link="...">`](components.md#data-table) therefore asks the Host, with an `OPEN_REQ` message holding the address, and the Host opens it in a new tab from its own page.

This is **off by default**: without the `links` option of `embedDashboard`, the message is ignored like any unknown one, the frame is told nothing, and the tables write their values as text.

``` js
embedDashboard(container, { html, resolveQuery, links: ['https://shop.example.com/stores/'] });
```

The threats are a dashboard, written by a model or by someone else, or a value in the data, that sends the viewer to a page of its choice (a page that imitates your login form, a download), or that puts the data the viewer sees in the address of another site, which then receives it. So with `links`, the Host:

- reads the address as a URL, relative to its own page, and refuses anything but `http:` and `https:`: `javascript:`, `data:`, `blob:`, `file:` and the others never open. An address with a user or a password, a control character or more than 2,048 characters is refused too;
- opens it only if it starts with one of your prefixes, compared as parsed addresses, not as text: the scheme, the host and the port must be those of the prefix, and the path must be the one of the prefix or below it. `https://good.example` does not let through `https://good.example.evil.com`, `https://good.example@evil.com` or `http://good.example`; `https://shop.example.com/stores/` does not let through `https://shop.example.com/stores/../admin`, which is `/admin` once read;
- opens it with `noopener,noreferrer`: the new tab cannot reach your page, and is not told where it came from;
- accepts at most one link per second for a dashboard. A refused request counts too. The rest is dropped, and reported to `onRuntimeError`;
- listens to its own frame only, as for every message.

The prefixes bound where a viewer can be sent, not what the address carries: below an allowed prefix, a dashboard can still put what it shows in the path or the query (`https://shop.example.com/stores/?q=<data>`). List prefixes of sites you trust with the data of your viewers, as narrow as you can. A function (`links: (url) => ...`) sees every checked address and opens it only if it returns `true`: to log it, to ask the viewer, or to apply your own rules.

**A frame cannot prove that the viewer clicked.** A script of the dashboard can send the same message as the link. Browsers block a new tab that no click started. The activation of a click in the frame is shared with the pages around it, so the link a viewer clicks opens; a script that sends the message on its own may see its tab blocked by the browser, and the rate limit bounds the rest.

## Markdown text

A [`<bi-markdown>`](components.md#text) holds text written by someone else, often a model, and its `<bi-value>` hold data. Neither is ever read as HTML:

- the reader of the library parses the Markdown itself, in linear time, and builds the blocks with `createElement` and text nodes: no `innerHTML`, no Markdown library, no sanitizer to trust. Raw HTML in the text is not read: `<img src=x onerror=...>` written as text stays text (a `<` before a letter must be written `&lt;`, or the browser reads a tag, and the validator says so);
- an element other than `<bi-value>` inside it is not drawn: its text is shown as text, and the text of a `<script>`, `<style>` or `<template>` not at all (`markdown-tag`). The block is not a sandbox: a classic `<script>` there runs under the page's own rules, as anywhere in the page;
- a link keeps `https:`, `http:` or `mailto:` only: `[x](javascript:...)` is shown as text. It opens in a new tab with `noopener noreferrer`; in a sandboxed frame, it asks the Host, as [above](#links);
- an image is shown as its text: nothing is loaded;
- each value goes in a text node, formatted;
- 20,000 characters at most are read: the rest is not shown.

In the outputs, each channel escapes the text and the values for its format, as for the rest of the data: a value cannot mention `@channel`, form a link or a format.

## Print

A dashboard cannot print: its sandbox has no `allow-modals`, so a print dialog opened by its scripts would show nothing, and `Ctrl` + `P` on the Host prints the frame cut at its height. With the `print` option, `dashboard.print()` of the Host prints a copy instead ([how to use it](embed-dashboard.md#print)). It is **off by default**: without it the Host never asks for a copy, ignores any copy it is sent, and `print()` is refused.

The copy is written by the frame, so by the author of the dashboard. The threats are:

- **a copy that runs code**, in a frame that can open a print dialog: scripts, event attributes (`onerror`, `onload`), `javascript:` addresses, SVG `<foreignObject>`, `<use href>` or animations, a `<meta http-equiv="refresh">`;
- **a copy that sends data out** when it loads: an image, a stylesheet, a font or a background in CSS (`url()`, `@import`, `image-set()`), a link prefetched, a form, a nested frame. The copy is printed, so the viewer may also be shown links they should not follow;
- **a copy that is not what the dashboard showed**, or that looks like the Host's own interface;
- **a very large copy**, or prints started without the viewer.

What the Host does:

1. **It asks; the frame cannot start a print.** The Host sends `PRINT_REQ` when your code calls `print()`, and takes only the `PRINT_RES` that answers it: a request of its own frame, pending, with the same identifier, a text of 20 MB at most, within 10 seconds. One print at a time.
2. **It rebuilds the copy from an allowlist.** The copy is read by a tokenizer of the library and written again: the Host never gives the browser the text it received. Only these are kept:
    - HTML elements of text, layout, lists and tables, `<img>` and `<style>`;
    - SVG elements of drawing: `svg`, `g`, `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `text`, `tspan`, `clipPath`, gradients, `mask`, `marker`, `symbol`, `defs`, `title`, `desc`;
    - attributes `class`, `id`, `style`, `title`, `lang`, `dir`, `role`, `hidden`, `aria-*`, those of tables and lists, and the drawing attributes of SVG. A `url()` in an SVG attribute must point inside the document (`url(#id)`);
    - for `<img>`, a `src` that is a `data:` image (PNG, JPEG, GIF, WebP) and nothing else.

    Anything else is left out: an unknown element keeps its text and loses its tag (`<a>`, a custom element), a dangerous one goes with its content (`<script>`, `<iframe>`, `<object>`, `<foreignObject>`, `<use>`, `<animate>`, `<meta>`, `<link>`, `<base>`, form controls). Every other attribute is dropped: event attributes, `href`, `xlink:href`, `srcset`, `action`, `formaction`, `ping`. Every text is escaped again when written, so the browser sees exactly the elements written. In CSS (`<style>` and `style`), `url()` to anything but `data:` or `#`, `@import`, `image-set()`, `cross-fade()` and `element()` are made invalid, and a `style` attribute with a `\` escape is dropped.
3. **It locks the document it prints.** The copy is placed in a document written by the Host, whose policy comes first: `default-src 'none'`, one script allowed by its hash (the one that prints and says when it is done), images and fonts from `data:` only, styles inline or from the stylesheets of `resources`, no form, no frame, no `<base>`. A mistake of the allowlist would still meet this wall.
4. **It prints from its own frame.** The document goes in an `<iframe sandbox="allow-scripts allow-modals">`, out of sight, created by the Host. Only the Host's script runs in it, and only a message from the Host's page starts the print. The frame is removed once printed. The frames of dashboards never get `allow-modals`.

What remains yours:

- **The copy shows what the dashboard chose.** As on screen, the author decides what is drawn, including wrong numbers or a text that imitates your product. Print what you would show.
- **Call `print()` from a click of the viewer.** The Host prints only when your code asks, so a dashboard cannot open dialogs on its own; keep it that way.

The tests send hostile copies (scripts, event attributes, `<meta>`, links, `javascript:` addresses, CSS `url()`, SVG `<foreignObject>` and `<use href>`, and random tag soups) through the allowlist, and check in Chromium that the printed frame makes no request.

## The height of the frame

By default the iframe takes the height of its container, and the dashboard scrolls inside it. With the `autoHeight` option of `embedDashboard`, the iframe takes the height of the dashboard instead: the frame reports it with a `SIZE` message, and the Host sets the height of the iframe.

``` js
embedDashboard(container, { html, resolveQuery, autoHeight: true });
```

This is **off by default**: without the option, `SIZE` is ignored like any unknown message. The threat is a dashboard that grows without end, or changes its height in a loop, to push the page of the Host around: hide your own interface below it, or move a button under the viewer's pointer. So with `autoHeight`, the Host:

- sets a height of at most 5,000 px, or the number of pixels you give (`autoHeight: 800`);
- takes a finite number only, from its own frame only, as for every message;
- changes the height of the iframe and nothing else: the width, the position and the rest of the page stay yours.

A dashboard can still change its height as often as it likes, within the bound. Keep what matters on your page above the frame, or give a bound.

## MCP Apps

In an [MCP App](../guides/claude-chatgpt.md) the Host is the interface the client shows, `showMcpDashboard`. It can call `ui/message` (write in the conversation as the user), `ui/open-link`, `ui/update-model-context` (tell the model something) and the tools the client lets it call. So the dashboard, written by a model, never runs in it: it runs one level below, in the frame of `embedDashboard`, with the guarantees of this page. Its scripts have none of the calls of the interface, only the messages of the frame, and every query passes `sanitizeSpec` in the interface, then the checks of your server. A dashboard written by the author of the server may run without the nested frame; a dashboard written by a model, never.

- **What the model is told after a click.** The interface tells the model what is on screen with `ui/update-model-context`. The text is written by [`describeView`](embed-dashboard.md#describeview) from the state the interface holds and the answers it received, never from text the frame sends: a script of the dashboard cannot write in the context of the model. The values come from your database, so text stored in your data reaches the model, as in any tool result.
- **The client must check the sender.** A script of the dashboard can post a message to every window above it, the client included (`window.top.postMessage`). The specification of MCP Apps asks the client to accept messages from the frame of the interface only; the browser tests check that a client that does so ignores them ([What was tested](mcp-server.md#what-was-tested)).

### The tools of the server

- **Read-only.** `query_data`, `show_dashboard` and `run_queries` are marked read-only; `save_artifact` writes, and its description tells the model to call it only when the person asks.
- **Size caps.** A result of `query_data`: 2,000 rows and 100,000 characters. A result of `show_dashboard`: 120,000 characters. An answer of `run_queries`: 2,000 rows and 256 KB, 1 MB per call. The HTML of a dashboard or an artifact: 200,000 characters.
- **The server is the guard.** `run_queries` and `/api/queries` are for the artifacts, not the model, but anyone with the developer tools can call them: the server checks every query, and the SQL of a view at each run (`ViewRegistry`: one `SELECT`, the allowed tables only, no table function), and applies the rights of the user of the session itself. The example has one profile, which sees every country; a real server takes the rights from the authentication of the session (OAuth, with a client such as Claude).
- **Only the server writes the figures of the conversation.** The entries of state are written by `show_dashboard`, from results it computed; an entry written by the model is removed. A visual of the conversation never queries and calls no tool: its figures are those of the result, kept by the client with the conversation.

### A saved artifact

A saved artifact runs its scripts in a sandboxed frame only. Its page holds no markup of the model, and runs the scripts of the server; the frame of `embedDashboard` has an opaque origin and its own policy (no network: `connect-src 'none'`), so a script of the artifact reaches neither the page, nor the cookies of the server, nor `/api/queries`: its queries go through the Host. The policy of the page is `script-src 'self' 'unsafe-inline'` and `connect-src 'self'`, and `'unsafe-inline'` is for the frame: a frame given inline (`srcdoc`) inherits the policy of its parent, and the scripts of the dashboard are inline. The page itself has no inline script: the HTML of the artifact is in it as JSON, in a data block.

## How the frame is written

`embedDashboard` writes two documents in the iframe it creates, one inside the other. The outer one only holds a second sandboxed frame and forwards the messages; it is what stops a dashboard from navigating away with data. The inner one is the dashboard:

``` html
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://.../bi-components.js https://.../echarts.js https://.../ssf.js ...">
<meta name="bi-components" content="embedded">
<link rel="stylesheet" href="https://unytics.io/bi-components/dist/layout.css" crossorigin="anonymous">   <!-- unless layout: false -->
<link rel="stylesheet" href="https://example.com/brand/bi-components-theme.css" crossorigin="anonymous">  <!-- your resources -->
<style>/* your css */</style>
<script>/* removes what a policy does not cover: WebRTC, nested frames */</script>
<script src="https://unytics.io/bi-components/dist/echarts.js" defer></script>         <!-- only when the dashboard mentions echarts -->
<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>   <!-- BI Components -->
<body>... the dashboard ...</body>
```

- **The policy comes first**, before any byte of the dashboard. It lists the address of `bi-components.js`, of the two libraries in its folder (`echarts.js`, `ssf.js`: `bi-components.js` loads them when a component needs them), of `layout.css`, and those of `resources`, and nothing else: not their domain, not another version, not another file.
- **The marker says where the components run.** `embedDashboard` writes it, you never do. `bi-components.js` reads it: in a frame it asks the Host for data, and never starts DuckDB-WASM. A script of the dashboard could remove it, since it runs first: the frame would then fail to download DuckDB-WASM, which its policy does not allow, and only break itself.
- **The components are classic scripts.** They have nothing to import, so nothing has to be resolved in the frame, and they need no particular header from the server that serves them.
- **A resource must be served with `Access-Control-Allow-Origin`**, as jsDelivr and GitHub Pages do: a sandboxed frame has no origin of its own, so every request it makes for a resource is a cross-origin one.

The frame gets the components of a dashboard: charts, score cards, tables, filters. It does not get `<source-table>`, `<source-api>` nor DuckDB: in a frame the data stays with the Host.

## What the frame can reach

A dashboard can already run any script of its own, so giving it a library gives it no new power. What matters is the network: which requests the frame can make, and who receives them.

The frame can request `bi-components.js`, `echarts.js` and `ssf.js` from the folder of `bi-components.js`, and the files of [`resources`](theme.md#in-a-sandboxed-frame), nothing else. Two things remain:

- **The servers of these files see the viewer's address**, as for any page that uses a CDN. `bi-components.js` and its libraries are usually answered by the browser cache.
- **A dashboard can add a query string to an allowed address** (`.../bi-components.js?anything`): a policy does not compare query strings. Those bytes reach the logs of that server, which the author of the dashboard cannot read.

Serve the files from your own domain (the `components` option for `bi-components.js`, with its folder) to keep third parties out: nobody outside your application then knows a dashboard was opened. Only list files served as they are: an address whose answer depends on its query string must not be given to the frame.

To give every dashboard a small stylesheet without another request, put its text in `css`.

### Images from a place you name: `images`

By default the frame shows images from `data:` and `blob:` only. A map on tiles (OpenStreetMap, a tile server of your own) needs more: `images: ['https://tile.openstreetmap.org/']` adds that place to `img-src`, and nothing else (`connect-src` stays `'none'`).

This opens an outbound channel, and it is your decision: the frame chooses the address of every image it asks, so a dashboard can write data in a path (`https://tile.openstreetmap.org/12/2/<data>.png`) that reaches the logs of that server, at the rate of the requests. It is the same leak as the query string of an allowed file, but wider: a folder allows every address under it. So:

- **Off by default**, and never opened by a dashboard: only the Host gives `images`.
- **As narrow as possible**: an origin or a folder of `https`, ending with `/`. No `*`, no `http:`, no query string; `embedDashboard` refuses anything else when it starts.
- **A server you trust with what its logs may receive.** Your own tile server (or a proxy of yours in front of a provider) keeps those logs with you; a public one sends them to a third party, with the address of the viewer.

The tiles of `tile.openstreetmap.org` are for light use: their [usage policy](https://operations.osmfoundation.org/policies/tiles/) asks for the attribution (© OpenStreetMap contributors) on the map and forbids heavy use. For real traffic, use a tile provider or a server of your own, and name that one in `images`.

## Report a vulnerability

Found a way out of the sandbox? See [SECURITY.md](https://github.com/unytics/bi-components/blob/main/SECURITY.md).
