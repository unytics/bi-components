---
title: Markdown text and inline values (specification)
search:
  exclude: true
robots: noindex, nofollow
---

# `<bi-markdown>` and `<bi-value>`: text written in Markdown, figures from the engine

*Specification, 12 December 2026, written on `main` (c6f5dde). Decisions already taken by the maintainer are stated as such and not reopened; the choices this page makes on the points left to it are marked **Decision**, with their reason. The maintainer answered the questions of [§16](#16-open-questions) on 12 December 2026: no signal of a text written for another selection in v1, no Markdown tables, and `<inline-value>` removed now, with no alias. This page follows those answers. **Done** in one PR (Unreleased, 1.15.0).*

**Why.** A model that reads the figures (bet 1 of the [roadmap](index.md)) writes commentary: what moved, where, why it matters. Today it writes that commentary in HTML (`<h2>`, `<p>`, `<ul>`, `<strong>`), which costs tokens and mistakes, and it is tempted to type the figures it read into the text, where they go stale as soon as a filter changes or the data is refreshed. Markdown is what models write best; `<bi-value>` keeps every figure an answer of the engine. Both go to every output (email, Teams, Slack, Google Chat) through the pipeline of [outputs](outputs.md).

## 0. In one page

- **`<bi-markdown>`** is a block of Markdown text. It goes wherever a block goes: at the root, in a `<section>` or a `<div>`, in a panel of `<tab-group>`, in a `<bi-row>`. A page may have several. Markdown outside the tag is not supported: the HTML parser has already read it as text.
- **A small subset, read by our own reader** (`src/markdown.js`, no dependency, pure, ported line for line to Python for the validator): headings, paragraphs, bold, italic, links (`http`, `https`, `mailto`), bulleted and numbered lists (two levels), block quotes. No table, no image, no raw HTML, no code block. The reader builds DOM nodes with `createElement` and `textContent` only: safe by construction.
- **`<bi-value>`** is a new inline component: one measure, its format, optionally its change against a comparison period. It is the **only** element allowed inside `<bi-markdown>`; it also works in a `<p>`, a `<li>`, a heading or a cell, as `<inline-value>` did. It follows the page's filters like any component. It replaces `<inline-value>`, which is removed in the same release, with no alias (the maintainer's answer to [§16](#16-open-questions)).
- **Rendering**: a shadow root with **manual slot assignment**. The light DOM (the Markdown text and the `<bi-value>` elements) is never changed, so frameworks, the outputs preview and the validator all read the same source; the rendered headings, paragraphs and lists live in the shadow root, and each `<bi-value>` is slotted where it stands in the text.
- **Authors write `&lt;`** for a `<` followed by a letter, and `&amp;` for a `&` that would read as an entity. Everything else (`*`, `_`, `#`, `>`, `-`, `[`, `]`) passes through HTML unchanged. **No `<script type="text/markdown">` form** ([§3.7](#37-the-script-form-evaluated-and-refused)).
- **Outputs**: `<bi-markdown>` and `<bi-value>` go through `include` and `for` like any element. Each channel gets the text in its own dialect (email HTML, Teams `TextBlock` Markdown, Slack `mrkdwn`, Chat formatting), every value already formatted and escaped by the existing escapers. One query per distinct `<bi-value>`, in the plan with the others (plan → answers → render). The Python API does not change.
- **Every surface changes together**: manifest, JSON form, `attributes.d.ts`, the Markdoc package (`{% bi-value /%}` only), the validators (JavaScript and Python), the model's reference and evaluations, the playground, the component reference, a guide section, an example, the CHANGELOG.

## 1. Goals and non-goals

**Goals**

1. A person or a model writes commentary in Markdown, inside a dashboard, in a few lines.
2. Every figure in that commentary is an answer of the engine at render time, formatted as a key figure is, and follows the filters.
3. The same text reads well in the browser, in print, and in every message output.
4. Nothing in the text can run, load or link anywhere unsafe, whoever wrote it.
5. The grammar a model reads grows by two short entries, measured against `REFERENCE_BUDGET`.

**Non-goals (this PR)**

- Full CommonMark or GitHub Flavored Markdown. The subset is closed on purpose; unknown syntax is shown as text.
- Components other than `<bi-value>` inside Markdown (charts, score cards, filters), inline sparklines, images, raw HTML, tables, code ([§15](#15-out-of-scope)).
- Text that changes with the data ("grew" or "fell" chosen by the value). The words are the author's; only the figures are live.
- Translating the text. A page in two languages has two blocks, each with `for` or its own `lang`.

## 2. The tags

### 2.1 A complete example

``` html
<h1>Weekly sales</h1>
<period-filter presets="last_week, mtd, ytd" default="last_week"></period-filter>

<bi-row id="kpis">
  <score-card measure="revenue" compare="previous"></score-card>
  <score-card measure="orders" compare="previous"></score-card>
</bi-row>

<bi-markdown id="comment">
  ## What happened

  Revenue reached **<bi-value measure="revenue" format="eur"></bi-value>**,
  <bi-value measure="revenue" compare="year" show="change" compare-label="vs last year"></bi-value>.
  The web channel made <bi-value measure="web_share" format="pct"></bi-value> of it.

  - Average basket: <bi-value measure="avg_order_value" format="eur" compare="previous"></bi-value>
  - Returns stay low, at <bi-value measure="return_rate" format="pct" compare="previous" good="down"></bi-value>

  > Stock-outs on two products held orders back on Thursday and Friday.

  Details in the [stock report](https://reports.example.com/stock).
</bi-markdown>

<bar-chart id="countries" measure="revenue" by="country" horizontal limit="10"></bar-chart>

<output-email include="#kpis, #comment, #countries" subject="Weekly sales · {period}"></output-email>
<output-slack include="#kpis, #comment"></output-slack>
```

In the browser, with English formats: "Revenue reached **€851,204**, +4.2% vs last year." In the email, the same sentence in HTML; in Slack, `Revenue reached *€851,204*, +4.2% vs last year.`

### 2.2 `<bi-markdown>`

| | |
|---|---|
| Kind | `layout` (manifest), `content: 'markdown'` (new value of `content`) |
| Attributes | None of its own. The global ones work as on any element: `id`, `class`, `lang` (the locale of the values inside), `for` (outputs), `hidden`, `style` |
| Content | Markdown text, and `<bi-value>` elements. Comments are ignored |
| Where | Where a block goes: the root (`<body>`, `<bi-dashboard>`), `<section>`, `<div>`, `<article>`, `<header>`, `<footer>`, `<aside>`, `<main>`, `<details>`, a `<section>` of `<tab-group>`, `<bi-row>` (one column, like any child) |
| Not where | Inside phrasing content (`<p>`, `<h1>`–`<h6>`, `<span>`, `<a>`, `<strong>`, `<em>`, `<li>`, `<td>`, `<th>`), inside another `<bi-markdown>`, inside a component: validator error `markdown-placement`; the browser still renders it |
| Layout | A block of text: one whole row of the grid (`layout.css`), no card frame, like an `<h2>` or a `<p>` of the page. In a `<bi-row>`, a column |
| Several | Allowed, anywhere blocks are allowed. Each is read alone: a list or a quote does not continue from one block into the next |

### 2.3 `<bi-value>`

Modelled on `<score-card>`, without what a sentence cannot hold (title, sparkline, target).

| Attribute | Type | Meaning |
|---|---|---|
| `measure` | measure, **required** | One measure, or with `table` an SQL aggregate, as on every component |
| `table`, `where`, `date-column` | as on every component | SQL mode, as `<score-card>`; `where` refused in a sandbox |
| `param-*` | pattern | Travels as `params`, as everywhere |
| `format` | format | One format (`eur`, `pct`, `int`, `dec`, a currency) or a spreadsheet pattern (`#,##0.0`), then rules that color the value (`pct:bad<0.1:good>=0.3`). The same parser and description as `<score-card>` (`valueFormat`) |
| `compare` | enum, open | `year`, `month`, `previous`, or a comparison the engine declares (`yoy_364`); alone, it follows `period_comparison_method`. With `table`, it needs a selected period and a date column, and sends a second query on the previous period, as `<score-card>` does |
| `show` | enum: `value`, `change`, `both`, `previous` | What the sentence shows. Default: `value` without `compare`, `both` with it |
| `compare-label` | text | A few words after the change: `compare-label="vs last year"` |
| `good` | enum: `up`, `down`, `none` | Which direction of change is good news, as `<score-card>`: it colors the change |

Not taken: `by`, `sort-by`, `limit` (the value of the selection, not of a row; a "best store" sentence needs the store's name, which is [out of scope](#15-out-of-scope)), `title`, `sparkline`, `target`, `download`, `time`.

**Decision: what `show` writes.** The change is a **sign and a percentage, without an arrow**, in the locale of the page (`formatDelta`: one decimal at most, sign except for zero).

| `show` | Text | Example (en) | Example (fr) |
|---|---|---|---|
| `value` | the value | €851,204 | 851 204 € |
| `change` | the change, then `compare-label` | +4.2% vs last year | +4,2 % vs l'an dernier |
| `both` | the value, then the change in brackets | €851,204 (+4.2% vs last year) | 851 204 € (+4,2 % vs l'an dernier) |
| `previous` | the value of the comparison period, in the same format | €817,047 | 817 047 € |

Why no arrow: in a sentence, "▲ +4.2%" says the direction twice and reads badly aloud; the sign is text, so the change is never told by colour alone (the rule of [outputs §9.2](outputs.md#92-accessibility)). Key figures keep their arrows. When no change can be computed (no comparison column, a previous value of 0 or missing, no period with `table`), `change` and `previous` write "—" and `both` writes the value alone.

**Maintainer's answer: `<inline-value>` is removed.** `<bi-value>` without `compare` does what `<inline-value>` did. Two tags for one thing cost the reference and the model, so `<inline-value>` goes in the same release, with no alias: the validator reports it as an error (`renamed`: "write `<bi-value>`"), and the CHANGELOG has a migration table. Its `by`, `sort-by` and `limit`, which no recorded answer writes ([grammar reduction](grammar-reduction.md)), go with it. `<bi-value>` keeps `table=` and SQL expressions in `measure`, as `<inline-value>` had.

**Where `<bi-value>` goes.** Inside `<bi-markdown>`, and in any phrasing context of the page: `<p>`, `<li>`, `<h1>`–`<h6>`, `<td>`, `<th>`, `<span>`, `<strong>`, `<em>`, `<a>`, `<figcaption>`, `<summary>`, `<blockquote>`, `<dd>`, `<dt>`. Written directly in a block container (`<body>`, `<section>`, `<bi-row>`), it works but the validator warns (`value-placement`: "a value alone: a `<score-card>` gives it a label").

## 3. The Markdown subset

### 3.1 Where the text comes from

The browser parses the page before any script runs. Inside `<bi-markdown>` it builds text nodes, with entities decoded and `\r\n` turned into `\n`, and an element for every tag it recognises. The reader works on that: the **source** of a block is the concatenation of its child nodes, where

- a text node gives its text,
- a `<bi-value>` gives one placeholder character, U+FFFC (any U+FFFC already in the text is removed first),
- a comment gives nothing,
- any other element gives its text content (`<script>`, `<style>` and `<template>` give nothing), and is an error of the validator (`markdown-tag`).

The renderer of outputs reads the same thing from its own tree (`src/outputs/tree.js`, and the browser preview's `treeFromDom`), so the browser, the preview and the server read the same source.

### 3.2 What authors write for `<` and `&`

| To get | Write | Why |
|---|---|---|
| `<` followed by a letter, `/`, `!` or `?` | `&lt;` | Otherwise the browser reads a tag (`<b`, `</`, `<!`) |
| `<` followed by a space or a digit | `<` | The browser keeps it as text: "< 5%", "<5%" |
| `&` followed by a word and `;` | `&amp;` | Otherwise the browser reads an entity: `&copy;` is © |
| `&` anywhere else | `&` | "R&D", "P&L", "A & B" stay as written |
| `>`, `*`, `_`, `#`, `[`, `]`, `(`, `)`, `-`, `+` | as they are | Markdown characters; HTML leaves them alone |
| A Markdown character as itself | `\*`, `\_`, `\#`, `\[`, `\>`, `\-`, `1\.` | Markdown escapes: a backslash before any ASCII punctuation |
| A backslash | `\\` | |
| A non-breaking space | `&nbsp;` or the character | |

Named entities: only `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&nbsp;`, and numeric ones (`&#8364;`, `&#x20AC;`). The browser knows two thousand names, the renderer of outputs (`decodeEntities`) these six. Any other name gets a warning (`markdown-entity`: "write the character, or `&#...;`"), so that the browser and the outputs never read different text. The validator reports a `<` that opened an unknown element as `markdown-tag`, with this table's advice.

The [JSON form](#122-the-json-form) writes the text as a JSON string: `dashboardToHtml` escapes `<` and `&` itself, so there an author writes plain Markdown.

### 3.3 Indentation

The content sits in indented HTML. Before reading blocks:

1. `\r\n` and `\r` become `\n`; each tab is expanded to the next multiple of 4 columns (the tab stop of CommonMark).
2. Text on the same line as `<bi-markdown>` is the first line; its leading spaces are removed, and it is left out of step 3.
3. **The common indentation is removed**: the smallest number of leading spaces among the other non-blank lines, taken off every line.
4. Leading and trailing blank lines are dropped.

Placeholders of `<bi-value>` count as ordinary characters, so a line that starts with a value is indented like any other. After this, indentation means something only inside lists ([§3.4](#34-blocks)). A line indented by 4 spaces or more outside a list is **not** a code block: it is read as if it had no indentation (there is no code in this subset). The same text written flush left or indented reads the same.

### 3.4 Blocks

| Block | Syntax | Rendered as |
|---|---|---|
| Heading | 1 to 6 `#`, a space, the text; trailing `#` dropped | `<h1>`–`<h6>`. `#5 store` (no space) is a paragraph |
| Paragraph | Consecutive lines that start no other block; a blank line ends it | `<p>`. A line break inside is a space. A hard break: a `\` at the end of the line, or two spaces |
| Bulleted list | Lines starting with `-`, `*` or `+` and a space | `<ul><li>` |
| Numbered list | `1.` or `1)` and a space; the first number is the start | `<ol start>`, numbers counted from the start (the following numbers are not read) |
| Sub-list | A list marker indented 2 spaces or more past the marker of an item | A second level, `<ul>` or `<ol>` inside the `<li>`. A third level is read as the second |
| List item text | The text after the marker, and the following lines indented at least as far as that text | One paragraph per item; blank lines between items do not change the rendering |
| Block quote | Lines starting with `>`, then an optional space | `<blockquote>`, holding paragraphs and lists (not headings, not another quote). Every line needs its `>`: a line without one ends the quote |

A list ends at a line that is neither an item, nor a continuation, nor blank. Anything else (`---`, `***`, a fenced code line, a setext underline `===`) is paragraph text, as written.

### 3.5 Inline

| Inline | Syntax | Rendered as |
|---|---|---|
| Bold | `**text**` or `__text__` | `<strong>` |
| Italic | `*text*` or `_text_` | `<em>` |
| Both | `***text***` | `<strong><em>` |
| Link | `[text](address)` | `<a>`, [§4.4](#44-links) |
| Escape | `\` before ASCII punctuation | the character |
| Value | `<bi-value>` | the component, slotted |

Rules, short of CommonMark's: a delimiter opens when followed by a non-space and closes when preceded by one; `_` opens and closes only at a word boundary, so `revenue_2025_total` and `snake_case` stay whole; `*` may be inside a word; an unmatched delimiter is text. Bold and italic nest one inside the other, and contain links and values. A link's text may hold bold, italic and values, not another link. The address: no space, no `<…>` form, no title; a `)` in an address is written `%29`. Bare addresses are not turned into links. A value (U+FFFC) counts as a letter for the delimiters: `**<bi-value …>**` is bold.

### 3.6 What is not in the subset

| Syntax | What happens | Validator |
|---|---|---|
| Tables (lines of cells between pipes) | Paragraph text, as written | warning `markdown-table`: "a `<data-table>` shows rows from the engine" |
| Images `![alt](url)` | The alt text, no image, no request | warning `markdown-image` |
| Code spans and fences | Text, backticks included | none |
| Raw HTML | Never read as HTML: see §3.1 (`markdown-tag`) | error |
| Reference links, footnotes, task lists, strikethrough, autolinks, setext headings, thematic breaks, HTML blocks | Text, as written | none |

**Decision: no tables in v1.** A table in commentary is a table of figures typed by hand or a grid of `<bi-value>`s, which is what `<data-table>` does with one query and every output already maps. And no message channel can show a Markdown table: Teams `TextBlock` Markdown has none, Slack `mrkdwn` has none, Chat formatting has none. Only email could. A later version can add simple tables if real commentary needs them ([§16](#16-open-questions)).

### 3.7 The script form: evaluated and refused

Proposed: `<bi-markdown><script type="text/markdown">…</script></bi-markdown>`, so that `<` and `&` need no entity. A script with an unknown type is a data block: the browser does not run it, a Content Security Policy does not apply to it, and reading its `textContent` is safe. But:

- **It saves little.** `<` needs `&lt;` only before a letter, `&` needs `&amp;` only before an entity name ([§3.2](#32-what-authors-write-for-and)): rare in commentary.
- **It loses `<bi-value>`.** Inside a script, `<bi-value …>` is text. The library would need a second reader, an HTML tag parser for that one element, in the browser, in the renderer of outputs and in both validators, and the elements it creates would be built from text: exactly what "DOM from text only" avoids.
- **It hides content from tools.** The validator, `tree.js` and the JSON form treat `<script>` as opaque; HTML sanitizers of host applications and CMSs drop `<script>` and its content, silently: the commentary would vanish. Galleries that check scripts (the Open Data Analytics rules allow only the library's script line) would refuse the page.
- **It teaches models to write `<script>`** in dashboards, where every other rule says they should not.
- **`</script>`** cannot appear inside it; another escape to teach.

**Decision: not supported.** A `<script>` inside `<bi-markdown>` is an error (`markdown-tag`, with "write the Markdown directly in `<bi-markdown>`, with `&lt;` before a letter"), and its text is not shown. Note that the browser runs a classic `<script>` wherever it is, `<bi-markdown>` included: the block is not a sandbox, and a script there runs under the page's own rules (a sandboxed frame for model-written dashboards).

## 4. Rendering in the browser

### 4.1 The component

`src/components/markdown.js` defines `<bi-markdown>` (`BiMarkdown extends HTMLElement`, not a `ChartElement`: it queries nothing) and `<bi-value>` (`BiValue`, from the class of `<inline-value>`, [§4.5](#45-bi-value)).

**Decision: a shadow root with manual slot assignment, the light DOM untouched.**

- `attachShadow({ mode: 'open', slotAssignment: 'manual' })`. The reader (`src/markdown.js`, pure, no DOM) turns the source into a tree of blocks; a builder turns that tree into elements with `document.createElement` and `textContent`, **never `innerHTML`**. Each U+FFFC becomes a `<slot>`, and `slot.assign(element)` puts the matching `<bi-value>` there. Text nodes of the source are assigned to no slot, so they are not drawn.
- Why not replace the children with the rendered HTML: React, Vue and Svelte own the children they render (the wrappers of `packages/react` and `packages/vue`); the outputs preview reads the live DOM (`treeFromDom`) and must see the same source as the server; and a block re-renders when its text changes. With the source left in place, all three hold.
- Manual slot assignment: Chrome 86, Firefox 92, Safari 16.4. Where `slotAssignment` is missing, the component falls back to named slots, setting `slot="v1"`, `slot="v2"`… on its `<bi-value>` children (the only change it ever makes to the light DOM).
- Timing: the element is read when the parser has closed it, and again on change: a `MutationObserver` (`childList`, `characterData`, `subtree`) re-renders, debounced to one frame, as `<tab-group>` follows its sections. A `<bi-value>` is not re-created by a re-render: it stays the same element, assigned to its new slot, so it does not query again.
- `print_html()` returns the rendered HTML (escaped text, each value as its current text), for the copy of [§10](#10-print-snapshot-frozen-pages).

### 4.2 Theming

The text inherits the page's typography through the shadow boundary: `font`, `color`, `line-height` and `lang` are inherited. The shadow stylesheet is small and uses the theme variables only:

- headings and paragraphs keep the browser's sizes, as the page's own `<h2>` and `<p>` do; the first child has no top margin, the last no bottom margin;
- links in `var(--bic-primary)`, underlined; block quotes with a left border in `var(--bic-border)` and text in `var(--bic-muted)`;
- every element carries a `part` named after its tag (`h1`…`h6`, `p`, `ul`, `ol`, `li`, `blockquote`, `a`, `strong`, `em`): `bi-markdown::part(h2) { … }` restyles it. Page rules on `h2` do not cross a shadow root: the docs say so, with the `::part` form.

`<bi-value>` is in the light DOM: page rules reach it directly. Its own parts: `value`, `change`.

### 4.3 States of `<bi-markdown>`

It has no data: it is never loading. Empty (only whitespace): `hidden`, so that it takes no row of the grid (and the validator warns, `markdown-empty`). Too long ([§11](#11-limits)): it shows the first 20,000 characters, then a line "Text cut: 23,412 characters of 20,000" in the colour of errors, and reports to the page's messages.

### 4.4 Links

- **In a page of your own**: `http:`, `https:` and `mailto:` become `<a href>`, with `rel="noopener noreferrer"` and `target="_blank"` for `http(s)` (as the links of `<data-table>`). The address is checked by a new `isSafeMarkdownLink` next to `isSafeLink`: parsed as a URL, one of the three schemes, no credentials, no control character, 2,048 characters at most.
- **In a sandboxed frame**: as the links of `<data-table>`: a click sends `OPEN_REQ` to the Host, which opens `http(s)` addresses within its `links` prefixes and nothing else. Without the `links` option the link text is shown as text. `mailto:` is always text in a frame (the Host opens only `http(s)`).
- **Anything else** (`javascript:`, `data:`, relative addresses, `//host`): the link text as text, no element; validator error `markdown-link`.

### 4.5 `<bi-value>`

The class of `<inline-value>`, with `compare` and `show`:

- **Queries**: one, built as `<score-card>` builds its value (`build_spec`), with `period_comparison_method` when `compare` asks for one in semantic mode. With `table` and `compare`, a second query on the previous period (`previousRange`), as `ScoreCard.extra_specs` does. No sparkline query.
- **Filters**: it follows the page as every component does: the period, value filters, option filters (`period_comparison_method` when `compare` is written alone), and clicks on charts and tables. Its `where` and `param-*` apply to it alone.
- **Batching**: its queries leave with the others of the same moment: one POST with `<source-api>`, one watch through MCP, one request through a Host. **New**: the dashboard shares one request among identical specs that are in flight at the same time (a map keyed by `queryKey`, the canonical key of outputs), because commentary repeats a figure that a key figure already shows.
- **States, inline**: `display: inline-block`, `font-variant-numeric: tabular-nums`, `min-width: 2ch`, no overlay and no skeleton block.

| State | Shows | For assistive technologies |
|---|---|---|
| loading, first time | "…" in `var(--bic-muted)` | `aria-busy="true"`, hidden text "Loading" (`state.loading`) |
| loading, again | the last text, at 45 % opacity | `aria-busy="true"` |
| ready | the text of `show` | the text; the change followed by hidden words (below) |
| empty (no row, null) | "—" | "No value" |
| waiting (a required filter) | "—" in `var(--bic-muted)` | the message of the filter |
| error | "—" with a dotted underline, the message as `title` | hidden text: "Value unavailable: " and the message; reported to the page's messages, as other components |

- **Colours**: the value by the rules of `format` (`.bic-good`, `.bic-bad`, `.bic-warn`, as today); the change by `good`, in `var(--bic-success)` or `var(--bic-error)`, `neutral` for `good="none"` or a zero change.
- **Spoken change**: the sign and the percentage are read; then hidden words: `compare-label` if written (and shown), else "compared with the previous period" (`scorecard.change`).

## 5. Outputs

### 5.1 Selection and plan

`<bi-markdown>` and `<bi-value>` are elements: `include` selects them (`#comment`, `bi-markdown`, `#kpis bi-value`), `for` keeps them to some outputs, as [outputs §3](outputs.md#3-selection) says. A `<bi-value>` is in an output when its block is.

`componentQueries` (`src/outputs/plan.js`) gets `'bi-value': () => ({ multi: false })` and the `previous` role for `compare` with `table`, as `<score-card>`. The plan lists **one query per distinct key**: two `<bi-value>`s, or a `<bi-value>` and a `<score-card>`, with the same spec share one answer. Nothing changes in `answers.json`, the CLI, `plan`, `render` or `render_with_engine`.

### 5.2 Content

`buildContent` (`src/outputs/content.js`) reads a `<bi-markdown>` with the same reader as the browser and gives the blocks outputs already know, plus two small extensions:

| Markdown | Block of `content.js` |
|---|---|
| Heading | `heading { level, text }` (a value in it as its text) |
| Paragraph | `paragraph { parts }` |
| List | `list { ordered, start, items: [{ parts, items }] }`: **new** `start` and second level |
| Quote | **new** `quote { blocks }` |
| Bold, italic, link | parts `{ text, strong, em, href }`, `href` through `safeUrl` and `--link-host` as today |
| Hard break | part `{ text: '\n' }`, as `<br>` |
| `<bi-value>` | parts: the value `{ text, tone }`, and for `both` and `change` the change `{ text, tone }` (good, bad or neutral); strong only when the author wrote it bold |

A `<bi-value>` in a `<p>` of the page goes through `partsOf`, with the same parts.

### 5.3 Per channel

**✓** rendered as said · **≈** simplified (warning) · **✗** refused (error), as in [outputs §5](outputs.md#5-per-output-mapping).

| | Email | Teams (Adaptive Card 1.5) | Slack (Block Kit) | Chat (Cards v2) | XLSX | PNG |
|---|---|---|---|---|---|---|
| `<bi-markdown>` | ✓ HTML | ✓ `TextBlock`s | ✓ `section`s in `mrkdwn` | ✓ `textParagraph`s | ≈ dropped, as page text is (its values are in "Key figures") | ✗ not a chart |
| Heading | `<h2>`… as page headings | `TextBlock` `weight: Bolder` (as page headings) | `*text*` section | a new section header (as page headings) | | |
| Paragraph | `<p>` | `TextBlock` Markdown | `mrkdwn` | formatted text | | |
| Bold, italic | `<strong>`, `<em>` | `**…**`, `_…_` | `*…*`, `_…_` | `<b>`, `<i>` | | |
| Link (`https`) | `<a>` | `[text](url)` | a link in angle brackets, address then text | `<a href>` | | |
| Link (`http`) | as `https` when the render allows http hosts, else text | same | same | same | | |
| Link (`mailto:`) | `<a href="mailto:…">` | text, then the address in brackets | a `mailto:` link in angle brackets | text, then the address in brackets | | |
| List | `<ul>`/`<ol start>`, nested | `- ` / `n. ` lines; ≈ second level as `  ◦ ` lines | `• ` / `n. ` lines, second level `    ◦ ` | `• ` / `n. ` lines, second level `&nbsp;&nbsp;◦ ` | | |
| Quote | `<blockquote>` with a left border | ≈ a `Container` `style: emphasis` with its `TextBlock`s | `>` lines | ≈ italic text | | |
| `<bi-value>` | text; value rules and change coloured, inline styles | text (no colour inside Markdown) | text | text; change in `<font color>` | ✓ a row of "Key figures" (label, value, change) | ✗ |
| `<bi-value>` that failed | "—", and the output's error or warning as for any component | same | same | same | empty cell | |

- Every text part goes through the channel's escaper (`escapeHtml`, `escapeTeams`, `escapeSlack`, `escapeChat` of `src/outputs/escape.js`) **before** the channel's markup is added around it: the Markdown of the author becomes markup of the channel only through the block tree, never by passing text through. An author's `*` that was not emphasis is escaped like a `*` of the data.
- The second level of lists in Teams: `TextBlock` Markdown nesting is **(unverified)** on mobile clients; the `◦` text form works everywhere, so it is the form used.
- Long paragraphs: a Slack `section` text holds 3,000 characters and a Teams card 28 KB: a paragraph over the channel's text limit is split at the last space before it, into several sections or `TextBlock`s; the card's total size is checked as today.
- `describeView` (what the model is told the screen shows) lists each `<bi-value>` with its measure, value and change, like a key figure; not the Markdown text, which the model or the author wrote.

## 6. Validation

New codes, in the validator's format `{ code, line, tag, attribute, message }`, JavaScript and Python through `tests/fixtures/validate_dashboard.json`. Line numbers inside a block are those of the page.

| Code | Level | Example message |
|---|---|---|
| `markdown-tag` | error | `<b>` inside `<bi-markdown>`: only `<bi-value>` is read there; its text is shown. Write `**bold**`. (Per tag: `<a>` → `[text](https://…)`, `<br>` → a `\` at the end of the line, `<p>` → a blank line, `<ul>`/`<li>` → `- `, `<h2>` → `## `, `<script>` → removed, its text is not shown; a `<` before a letter → `&lt;`) |
| `markdown-placement` | error | `<bi-markdown>` inside `<p>`: a block of text goes where a block goes (the page, a `<section>`, a tab, a `<bi-row>`). Also: inside another `<bi-markdown>`, inside a component |
| `markdown-link` | error | `[report](javascript:…)`: a link goes to `https:`, `http:` or `mailto:` only. Shown as text |
| `markdown-size` | error | 23,412 characters in this `<bi-markdown>`, 20,000 at most: split it, or say less |
| `markdown-values` | warning / error | 24 `<bi-value>` in one block: each is a query; a `<data-table>` may say it better (warning above 20, error above 100) |
| `markdown-table` | warning | A Markdown table is shown as text here: a `<data-table>` shows rows from the engine |
| `markdown-image` | warning | Images are not shown: only their text |
| `markdown-entity` | warning | `&copy;`: write the character, or `&#169;` (outputs read six named entities) |
| `markdown-empty` | warning | An empty `<bi-markdown>` |
| `markdown-figure` | warning | "851,204" in the text of `<bi-markdown>`: a figure typed by hand goes stale; `<bi-value measure="…">` asks the engine. Raised for a number of four digits or more, or with a currency sign or `%`, outside a year (1900–2100), a date and an ordinal. Only with a new option, `validateDashboard(html, { figures: true })`, which the conversation, the MCP server and the evaluations pass: a page written by hand is not warned |
| `value-placement` | warning | `<bi-value>` alone in `<section>`: a `<score-card>` gives a figure its label |
| `renamed` | error | `<inline-value>`: write `<bi-value>`, the same value, and it takes `compare` (no alias) |

`<bi-value>`'s attributes are checked by the existing rules (`unknown-attribute`, `invalid-value`, `missing-attribute`, `unknown-measure`, `comparison-not-accepted`, `not-allowed-in-sandbox` for `where`), as for any tag of the manifest. `show="change"` or `show="previous"` without `compare`: `missing-attribute` ("show=change needs compare").

Outputs verdicts (`src/outputs/kinds.js`, `DATA_TAGS` gets `bi-value`): `bi-markdown` passes everywhere but PNG (refused: "is not a chart"); its quotes and second-level lists are "simplified" in Teams and Chat, once per block, with what was done.

## 7. Safety

- **Text only, by construction.** The reader returns a tree of block and inline nodes holding strings; the browser builder creates only `h1`–`h6`, `p`, `ul`, `ol`, `li`, `blockquote`, `strong`, `em`, `a`, `br` and `slot`, sets text with `textContent` and one attribute, `href`, after `isSafeMarkdownLink`, plus `start`, `part`, `rel` and `target` it writes itself. No `innerHTML`, no `insertAdjacentHTML`, no attribute copied from the source. Whatever the text, nothing it holds becomes an element, an attribute, a style or a URL scheme the list does not name.
- **Values from the data are text**, in the browser (`textContent` of `<bi-value>`) and in every output (the escapers of outputs, [outputs §9.1](outputs.md#91-values-from-the-data-are-text-escaped-per-channel)).
- **No request.** No image, no font, no stylesheet, no prefetch: a link is followed only on a click (and in a frame, only through the Host's `links`).
- **Reader limits**: a single pass per line and per inline run, no backtracking regular expression on author text (tested on 1 MB of `*`, `_`, `[`, `>` and nested list markers: linear time); the source is cut at 20,000 characters before reading.
- **Snapshot and print**: what is printed is the rendered HTML through `sanitizeSnapshot`, which already allows every element used here (`<a>` loses its tag and keeps its text, as everywhere in a copy).
- **Not a sandbox**: `<bi-markdown>` adds no capability and removes none: a `<script>` placed inside runs as anywhere in the page. The isolation of model-written dashboards stays the frame of `embedDashboard` ([Security model](../guides/security.md)).
- **What the text says is the author's**, as on screen: commentary can be wrong, or say "grew" while a filter shows a fall. The guide says so; [§16](#16-open-questions) asks whether to mark text written for another selection.

## 8. Accessibility

- Real headings, paragraphs, lists and quotes in the accessibility tree (a shadow root is exposed like the page). Heading levels are the author's: the guide recommends `##` under the page's `<h1>`; the reference tells models to start at `##`.
- Links have their visible text as name; a link in a frame without `links` is plain text, not a dead link.
- Values: inline text, read in the flow of the sentence; changes with sign and spoken label; never colour only; loading and error states spoken ([§4.5](#45-bi-value)).
- Contrast: the colours of the theme, already checked for key figures in light and dark (`tests/theme.test.mjs`).
- Outputs: the text is real text in every channel; Slack's `text` fallback and email's plain-text part include the commentary.

## 9. Languages and number formats

The same as `<score-card>`: the locale is the `lang` of the `<bi-value>`, or of its nearest ancestor (a `<bi-markdown lang="fr">` included), or of the page; formats through `formatValue`, spreadsheet patterns through SSF then `localizeDigits`, changes through `formatDelta`. In outputs, the output's `lang`. The Markdown text is never translated. The hidden words ("Loading", "compared with the previous period", "Value unavailable", "No value", "Text cut") are new or existing keys of `src/i18n.js`, in English and French.

## 10. Print, snapshot, frozen pages

- **Printing a page** (`Ctrl` + `P`): the shadow content prints as shown; `<bi-value>` prints its current text.
- **A sandboxed frame's copy** (`snapshotHtml`): `<bi-markdown>` gives its `print_html()`, `<bi-value>` its text in a `<span>`; the Host cleans it as any copy.
- **Frozen pages and outputs**: the values are those of the answers at render time, with the frozen selection; the text is as written.

## 11. Limits

| What | Limit | Behaviour |
|---|---|---|
| Characters of a block (after the common indentation is removed) | 20,000 | error `markdown-size`; the browser shows the first 20,000 and a line saying it cut |
| `<bi-value>` in a block | 20 | warning above, error above 100 (`markdown-values`) |
| List depth | 2 | deeper items read as the second level |
| Address of a link | 2,048 characters | text |
| Heading levels | 1 to 6 | 7 `#` and more: paragraph text |
| Channel texts | Slack `section` 3,000 characters, Teams card 28 KB, email 100 KB | paragraphs split, totals checked as today ([outputs §6](outputs.md#6-limits-per-output)) |

## 12. Surfaces to change, together

### 12.1 Grammar

- **`src/manifest.js`**: `bi-markdown` (`kind: 'layout'`, `content: 'markdown'`, no attributes, summary "Text in Markdown: headings, paragraphs, bold, italic, links, lists, quotes. Only `<bi-value>` inside."); `bi-value` (`kind: 'value'`, `requires: [['measure']]`, attributes of [§2.3](#23-bi-value)); `inline-value` leaves the manifest; the validator lists it among the removed tags (`renamed`, pointing to `<bi-value>`). The header comment documents `content: 'markdown'`.
- **`src/validate.js`** and **`python/src/bi_components/validate.py`**: the codes of §6; the reader for the validator: `src/markdown.js` and its port `python/src/bi_components/_markdown.py`, line for line, kept equal by a shared fixture (`tests/fixtures/markdown.json`: source → tree of blocks).
- **`tests/manifest.test.mjs`**: the reference grows by the two entries and loses `<inline-value>`; `REFERENCE_BUDGET` is measured and raised by what they cost, no more.

### 12.2 The JSON form

`src/dashboard_json.js` and `dashboardJsonSchema()`: `bi-markdown` takes `children` made of strings and `bi-value` nodes only (the schema says so; any other child is an error with its path). Strings are the Markdown as written, newlines included; `dashboardToHtml` escapes `<` and `&` and writes them unindented. `bi-value` is an ordinary node.

``` json
{ "tag": "bi-markdown", "children": ["## What happened\n\nRevenue reached ", { "tag": "bi-value", "measure": "revenue", "format": "eur" }, "."] }
```

### 12.3 Framework types

`packages/attributes.d.ts` (generated): `BiMarkdownAttributes` (global attributes only) and `BiValueAttributes`; `packages/react` and `packages/vue` export `BiMarkdown` and `BiValue`. In JSX, the Markdown is written as string children, with `<BiValue>` elements between them; the component reads text nodes and elements alike. JSX trims and joins lines of literal text, so the docs show the Markdown as one template string per run of text (`{'## What happened\n\nRevenue reached '}`), never through `dangerouslySetInnerHTML`.

### 12.4 Markdoc

**Decision: `{% bi-value /%}` only.** A Markdoc page is already Markdown: its paragraphs, lists and links are the commentary, so `{% bi-markdown %}` would wrap Markdown in Markdown, and Markdoc would parse its content before our reader saw it. `markdocConfig()` gets `bi-value` as an **inline** tag (`inline: true`, `selfClosing: true`): `Revenue reached {% bi-value measure="revenue" format="eur" /%}.` `bi-markdown` is left out of `bi-components.markdoc.json`; `validateMarkdoc` reports `{% bi-markdown %}` as unknown with "write the Markdown directly in the page". A test renders a paragraph with an inline value and checks the element sits inside the `<p>`.

### 12.5 Frozen catalogs

A2UI and json-render (`packages/a2ui`, `packages/json-render`) are frozen: both tags are left out, as the output tags were, and `tests/catalogs.test.mjs` says so. Commentary in those protocols is their own text component.

### 12.6 The model

- **Reference** (`componentsReference`, and `components_reference` in Python): `<bi-value>` under "Key figures", in place of `<inline-value>`; `<bi-markdown>` under "Layout", with one example and one line of rules: "Commentary in `<bi-markdown>`: `##` headings, paragraphs, `**bold**`, `*italic*`, `[links](https://…)`, `- ` and `1. ` lists, `> ` quotes. Every figure is a `<bi-value>`, never typed. Write `&lt;` before a letter. No HTML, tables or images inside." Measured against `REFERENCE_BUDGET`.
- **Instructions** of the conversation (`createConversation`, the Python `Conversation`, the MCP server's `bi_components_reference`): when the model has read figures and writes what they mean, it writes a `<bi-markdown>` after the components it comments on, with `<bi-value>` for every figure.
- **Evaluations**: four cases in `evals/public/cases.json`, with a new `expect.markdown`: `{ "values": [{ "measure": "revenue", "compare": "year" }], "typedFigures": 0 }`. The scorer checks a valid `<bi-markdown>`, the `<bi-value>`s expected (measure, and `compare` when asked), and counts figures of the answers typed in the text (`markdown-figure`). Cases: "a weekly summary with a short commentary on revenue and orders"; "explain in two bullet points what drove this month's revenue, by channel"; "a Slack message with key figures and one paragraph of comment" (with `outputs`); "commentaire en français sur le panier moyen et son évolution sur un an". The reference run is updated.

### 12.7 Playground and examples

- **Playground** (`docs/examples/playground`): one recorded conversation where the model reads figures then writes a `<bi-markdown>` with `<bi-value>`s; the validator's new messages come back to the model in `show_dashboard` and `save_artifact`, as others do.
- **Example**: `docs/examples/outputs/complete/` gets the commentary block of §2.1 (shown in every output tab); the sales dashboard example gets a short "What happened" block. Screenshots updated.
- **Example server** (`docs/examples/server`): the two `<inline-value>`s of `conversations.py` become `<bi-value>`; the component count of `tools.py` counts `bi-value`.

### 12.8 Docs

- **`docs/components.md`**: a section "Text" with `<bi-markdown>` (the subset in two tables, the `<`/`&` table, indentation, styling with `::part`) and `<bi-value>` under "Key figures", replacing "Inline value" (no alias: `<inline-value>` is removed). Each with Result and HTML tabs. To check: Python-Markdown must pass the content of a `<bi-markdown>` through untouched in the Result tab (a raw HTML block); if it does not, the Result shows an example page in a frame instead.
- **Guide**: a section "Commentary: text and figures" in `docs/guides/generative-ai.md` (how a model writes commentary; why figures are `<bi-value>`; the text holds for the default selection) and one paragraph in `docs/guides/outputs.md` (commentary in every output, with the channel table of §5.3 in short).
- **`docs/reference/outputs.md`**: the rows of §5.3 in its mapping table, the new codes.
- **`docs/reference/security-controls.md`**: a paragraph "Markdown text" (§7).
- **`CHANGELOG.md`**, Unreleased: "Added: `<bi-markdown>` and `<bi-value>`", "Breaking: `<inline-value>` is removed, write `<bi-value>`", with a migration table. `docs/todo/index.md`: this page, then "done".
- `mkdocs build --strict` passes.

## 13. Tests

- **Reader** (`tests/markdown.test.mjs`, and the Python port on the same fixture): every row of the tables of §3.4 to §3.6; indentation (spaces, tabs, mixed, first line on the tag's line, a value at the start of a line, the same text flush left and indented gives the same tree); emphasis edge cases (`snake_case`, `2*3*4`, unmatched, nested, around a value); links (each scheme, `)` in an address, nested brackets); lists (start numbers, two levels, third level, blank lines between items, continuation lines); quotes (paragraphs and lists inside, a line without `>`); linear time on hostile inputs.
- **Builder** (run in the browser tests, on a fuzzed corpus): only the listed elements and attributes are created, whatever the source (random Markdown, HTML-looking text, entities, U+FFFC).
- **Component** (browser, Playwright, Chromium, Firefox, WebKit): rendering of §2.1; slots keep the same `<bi-value>` elements across a re-render (no second query); a framework-style text change re-renders; the fallback without `slotAssignment`; links in a page and in a sandboxed frame with and without `links`; `::part` styling; print copy.
- **`<bi-value>`**: each `show`, with and without `compare`, semantic and `table` modes (the previous-period query), `good`, rules, every state of the table of §4.5, French and English formats, identical specs sent once.
- **Outputs**: golden files per channel for the block of §2.1 (`tests/fixtures/outputs/`); the verdicts of §5.3 as a table-driven test; the injection fixture of outputs, written inside a `<bi-markdown>` (`<!channel>`, `<@U123>`, `*bold*`, `[a](javascript:x)`, `<https://x|y>`, `&lt;script&gt;`) is inert in every payload; plan deduplication of a `<bi-value>` and a `<score-card>` with the same spec.
- **Validator**: each code of §6 in `tests/fixtures/validate_dashboard.json`, run in JavaScript and Python.
- **JSON form, Markdoc, catalogs**: round trip of §12.2; an inline `{% bi-value /%}`; `{% bi-markdown %}` refused; the frozen catalogs without the two tags.
- **Evaluations**: the four cases in the `eval` job.

## 14. Risks

| Risk | Mitigation |
|---|---|
| Authors expect full Markdown (tables, code, images) | The validator says what is not read, with the tag that does it; the docs list the subset in one table |
| A `<` before a letter swallows text silently in the browser | `markdown-tag` names the element the browser made and says to write `&lt;`; the model's reference says it once |
| Commentary contradicts the figures after a filter change | Figures are live; the words are the author's. Guide: write words that hold for the default selection. [§16](#16-open-questions), question 1 |
| Models type figures in the text anyway | `markdown-figure` in the model's validation, the evaluation counts them |
| Two readers (JavaScript, Python) drift | One fixture of source → tree, run in both, as `tree.js` and `_tree.py` |
| Manual slot assignment missing in an old browser | Named-slot fallback, tested |
| Page CSS on `h2` does not reach inside the shadow root | Inherited typography covers most pages; `::part` documented |
| Grammar growth | Two tags, one removed; measured against the budget |

## 15. Out of scope

- Any element other than `<bi-value>` inside `<bi-markdown>`: charts, score cards, filters, `<br>`, `<span>`, raw HTML. Maybe later, one tag at a time, on the same allowlist.
- Images, tables, code spans and blocks, footnotes, task lists, strikethrough, autolinks, HTML blocks.
- Inline sparklines, inline bars, icons.
- `<bi-value by="store" show="label">` (the name of the best row): useful for "the best store was Lyon", but a value of the data shown as a word; later, with its own rules.
- Text chosen by the data (conditional words, plurals), templates, translation of the text.
- `<script type="text/markdown">` ([§3.7](#37-the-script-form-evaluated-and-refused)).
- Markdown in attributes (`title`, `compare-label`).

## 16. Open questions

Each with a recommendation and, since 12 December 2026, the maintainer's answer; the rest of this page follows the answers.

1. **Text written for another selection.** When the viewer changes a filter, the figures follow but the words do not. Show a discreet line under a `<bi-markdown>` ("Written for: last week · all channels") when the selection differs from the default? Recommendation: **not in v1**; the guide asks authors to write words that hold, and the question is reopened with real use. **Answer: not in v1.**
2. **Simple tables in a later version.** Recommendation: **no**, unless commentary in real use needs them; then email renders them and the chat channels get a `<data-table>`-like fallback. **Answer: no Markdown tables.**
3. **`<inline-value>`**: removed, or kept as an alias forever? Recommendation: **removed**, with the validator's message pointing to `<bi-value>`. **Answer: removed now, in this release, with no alias**: the validator's `renamed` error points to `<bi-value>`, the CHANGELOG has the migration.

## 17. Step plan (one PR)

| Step | Content | Size |
|---|---|---|
| 1 · Spec | This page, linked from the roadmap | S (done) |
| 2 · Reader | `src/markdown.js`, the Python port, the shared fixture, hostile inputs | M |
| 3 · Components | `<bi-markdown>` (shadow root, slots, fallback, links, parts, print), `<bi-value>` (show, compare, states), request sharing in the dashboard | M |
| 4 · Grammar | Manifest, validators and codes, JSON form, `attributes.d.ts`, React and Vue, Markdoc, catalogs | S to M |
| 5 · Outputs | `content.js` (blocks, `quote`, nested lists, value parts), the four translators, XLSX key figures, verdicts, golden files | M |
| 6 · Model | Reference, instructions, four evaluation cases, reference run, playground conversation | S |
| 7 · Docs and examples | Components page, guide sections, outputs and security references, examples, CHANGELOG | S |

**Version**: two tags added and one removed (`<inline-value>`, the maintainer's answer to [§16](#16-open-questions)), in the next minor release (1.15.0), with the outputs: before 2.0.0, a minor version may break, and the CHANGELOG says what to change.
