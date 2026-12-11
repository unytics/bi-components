---
title: Freeze the grammar, then reduce it
search:
  exclude: true
robots: noindex, nofollow
---

# Freeze the grammar, then reduce it: the analysis

Item 5 of the [roadmap](index.md). Every tag and attribute is text in the prompt of a model, and one more way to write a dashboard wrong. This page measures what each one costs and who writes it, then lists what could go, in two groups: (a) obvious, done in 1.8.0, one commit each; (b) debatable, for the maintainer to decide.

## How it was measured

`node scripts/grammar_usage.mjs` (`--json` for the figures). It reads, at 1.7.0:

- **the reference**: `componentsReference()`, the text a model reads, 17,145 characters (about 4,290 tokens). The system prompt of the public evaluations adds its instructions and the data dictionary: 19,009 characters;
- **the docs**: every page of `docs/` and the files of `docs/examples` (80 texts). A tag counts wherever it is written: in an example, in a table, in a Python string;
- **the recorded answers** of the evaluations: `evals/answers/reference-run` and `evals/answers/blind-run`, 50 dashboards each, written by agents that saw only the prompt;
- **the playground**: the 11 dashboards of its recorded conversations (`docs/examples/playground/core/conversations.py`).

It finds tags with a regular expression and runs nothing. The validator (`validateDashboard`) runs on each dashboard: the examples of the docs as a page, the answers with the dictionary and the capabilities of the public set, the playground in a sandbox.

**Validator errors: none**, in any of the four. The docs are tested, and both runs of the evaluations are 100 % valid. So the corpora say what is written and what is not; they cannot say what is written wrong. What models get wrong is in the `mistakes` of `src/manifest.js` (`metric`, `group-by`, `x` instead of `measure` and `by`), which the validator already turns into suggestions, and will come from the events of real use ([observability](../reference/evals.md#observability)).

## Tags

Characters: the example, the summary, the list of shared attributes and the own attributes of the tag in the reference. The other columns: how many times the tag is written.

| Tag | Chars | Docs | Reference run | Blind run | Playground |
|---|---:|---:|---:|---:|---:|
| `<bar-chart>` | 578 | 113 | 23 | 25 | 11 |
| `<line-chart>` | 166 | 46 | 12 | 13 | 8 |
| `<area-chart>` | 248 | 7 | 1 | 1 | 0 |
| `<pie-chart>` | 300 | 7 | 1 | 2 | 0 |
| `<doughnut-chart>` | 143 | 6 | 0 | 0 | 0 |
| `<scatter-chart>` | 529 | 8 | 0 | 0 | 0 |
| `<histogram-chart>` | 654 | 8 | 1 | 1 | 0 |
| `<heatmap-chart>` | 547 | 7 | 0 | 0 | 0 |
| `<funnel-chart>` | 368 | 9 | 0 | 0 | 0 |
| `<waterfall-chart>` | 357 | 9 | 0 | 0 | 0 |
| `<score-card>` | 1,245 | 91 | 19 | 20 | 23 |
| `<inline-value>` | 234 | 9 | 0 | 0 | 0 |
| `<data-table>` | 1,688 | 43 | 3 | 3 | 6 |
| `<period-filter>` | 581 | 32 | 16 | 16 | 8 |
| `<value-filter>` | 1,360 | 52 | 12 | 12 | 4 |
| `<option-filter>` | 775 | 27 | 1 | 0 | 1 |
| `<url-state>` | 399 | 9 | 0 | 0 | 0 |
| `<source-table>` | 736 | 66 | 0 | 0 | 0 |
| `<source-view>` | 300 | 15 | 0 | 0 | 0 |
| `<source-api>` | 342 | 67 | 0 | 0 | 0 |
| `<bar-chart-grid>` | 566 | 8 | 0 | 0 | 0 |
| `<tables-list>` | 126 | 5 | 0 | 0 | 0 |
| `<table-columns>` | 170 | 5 | 0 | 0 | 0 |

Models write mostly six tags: bar, line, score card, data table, period filter and value filter; area, pie, histogram and option filter once or twice. The sources and the explore tags are for pages written by hand, which a sandboxed dashboard refuses.

## Attributes

Characters: the lines of the attribute in the reference, and its name in the lists of shared attributes. Tags: how many tags have it. The other columns: how many tags write it, all tags together. Sorted by size.

| Attribute | Tags | Chars | Docs | Reference run | Blind run | Playground |
|---|---:|---:|---:|---:|---:|---:|
| `format` | 18 | 783 | 120 | 5 | 65 | 0 |
| `compare` | 8 | 543 | 56 | 15 | 20 | 17 |
| `time` | 7 | 507 | 34 | 17 | 20 | 8 |
| `by` | 14 | 477 | 177 | 24 | 25 | 17 |
| `sparkline` | 2 | 466 | 10 | 0 | 14 | 0 |
| `measure` | 14 | 435 | 298 | 60 | 65 | 48 |
| `date-column` | 16 | 374 | 19 | 0 | 0 | 0 |
| `measure-option` | 13 | 312 | 3 | 0 | 0 | 0 |
| `choices` | 2 | 303 | 13 | 0 | 0 | 0 |
| `table` | 16 | 283 | 182 | 0 | 0 | 0 |
| `default` | 3 | 275 | 17 | 29 | 28 | 0 |
| `download` | 13 | 244 | 8 | 0 | 2 | 0 |
| `type` | 2 | 238 | 44 | 13 | 12 | 5 |
| `link` | 1 | 237 | 4 | 0 | 0 | 0 |
| `labels` | 5 | 233 | 6 | 9 | 10 | 0 |
| `colors` | 5 | 231 | 4 | 0 | 0 | 0 |
| `breakdown-limit` | 4 | 229 | 2 | 0 | 0 | 0 |
| `reference` | 3 | 226 | 6 | 0 | 0 | 0 |
| `presets` | 1 | 223 | 21 | 16 | 16 | 8 |
| `breakdown-by` | 4 | 195 | 35 | 4 | 7 | 4 |
| `stacked` | 3 | 191 | 18 | 3 | 5 | 1 |
| `repeat-by` | 3 | 183 | 5 | 0 | 0 | 0 |
| `axis` | 3 | 174 | 4 | 0 | 0 | 0 |
| `option` | 1 | 173 | 24 | 1 | 0 | 1 |
| `where` | 14 | 172 | 3 | 0 | 0 | 0 |
| `annotations` | 3 | 172 | 2 | 0 | 0 | 0 |
| `sort-by` | 13 | 170 | 38 | 20 | 20 | 17 |
| `measures-file` | 1 | 166 | 10 | 0 | 0 | 0 |
| `required` | 2 | 159 | 1 | 0 | 0 | 0 |
| `by-option` | 13 | 141 | 0 | 0 | 0 | 0 |
| `totals` | 1 | 141 | 15 | 2 | 2 | 0 |
| `mode` | 1 | 138 | 0 | 0 | 0 | 0 |
| `horizontal` | 2 | 136 | 14 | 6 | 12 | 2 |
| `depends-on` | 1 | 135 | 2 | 0 | 0 | 0 |
| `target` | 1 | 134 | 3 | 0 | 0 | 0 |
| `subtotals` | 1 | 131 | 2 | 0 | 1 | 0 |
| `good` | 1 | 126 | 3 | 0 | 0 | 0 |
| `hide-axis-names` | 9 | 125 | 2 | 0 | 0 | 0 |
| `tooltip` | 5 | 124 | 2 | 0 | 3 | 0 |
| `url` | 2 | 116 | 40 | 0 | 0 | 0 |
| `title` | 15 | 115 | 51 | 60 | 65 | 4 |
| `label` | 2 | 114 | 34 | 13 | 12 | 5 |
| `max-height` | 3 | 113 | 4 | 0 | 0 | 0 |
| `max` | 2 | 110 | 8 | 0 | 0 | 0 |
| `credentials` | 1 | 108 | 0 | 0 | 0 | 0 |
| `bins` | 1 | 107 | 2 | 0 | 0 | 0 |
| `min` | 1 | 106 | 0 | 0 | 0 | 0 |
| `color` | 1 | 97 | 3 | 0 | 0 | 0 |
| `search` | 1 | 96 | 5 | 0 | 0 | 0 |
| `name` | 2 | 96 | 33 | 0 | 0 | 0 |
| `page-size` | 1 | 94 | 5 | 0 | 0 | 0 |
| `limit` | 13 | 92 | 13 | 4 | 4 | 0 |
| `height` | 10 | 91 | 96 | 0 | 0 | 19 |
| `prefix` | 1 | 90 | 0 | 0 | 0 | 0 |
| `searchable` | 1 | 88 | 5 | 0 | 0 | 0 |
| `breakdown-by-option` | 3 | 83 | 0 | 0 | 0 | 0 |
| `total` | 1 | 83 | 7 | 0 | 0 | 0 |
| `columns` | 1 | 78 | 8 | 0 | 0 | 0 |
| `compare-label` | 1 | 77 | 3 | 10 | 14 | 0 |
| `attributes` | 1 | 77 | 3 | 0 | 0 | 0 |
| `bin-width` | 1 | 76 | 5 | 1 | 1 | 0 |
| `size` | 1 | 49 | 4 | 0 | 0 | 0 |
| `value` | 1 | 48 | 2 | 0 | 0 | 0 |
| `multiple` | 1 | 46 | 4 | 1 | 1 | 0 |
| `body` | 1 | 46 | 5 | 0 | 0 | 0 |
| `dimension` | 1 | 41 | 36 | 12 | 12 | 4 |
| `step` | 1 | 32 | 2 | 0 | 0 | 0 |

The models of the two runs write 23 attributes. Five big ones are never written by them: `date-column`, `table`, `where` (they are told the engine is connected), `measure-option` and `choices`.

## The small languages inside values

How many tags write each form.

| Form | Docs | Reference run | Blind run | Playground |
|---|---:|---:|---:|---:|
| `format`: rules (`margin_rate:pct:bad<0.1:good>=0.3`) | 2 | 0 | 0 | 0 |
| `format`: `line` or `right` on a chart | 5 | 1 | 1 | 0 |
| `format`: `bar`, `heatmap`, `delta`, `sparkline` in a table | 6 | 1 | 2 | 0 |
| `format`: a width in a table (`store:14em`) | 2 | 0 | 0 | 0 |
| `format`: a spreadsheet pattern (`#,##0`) | 5 | 0 | 0 | 0 |
| `format`: `currency:USD` | 1 | 0 | 0 | 0 |
| `axis`: a right group (`0..150000, right 0..1`) | 2 | 0 | 0 | 0 |
| `axis`: `log` | 2 | 0 | 0 | 0 |
| `reference`: a band (`80000..100000:Target zone`) | 2 | 0 | 0 | 0 |
| `annotations`: a band | 2 | 0 | 0 | 0 |
| `colors`: per series (`Web:#2563eb`) | 2 | 0 | 0 | 0 |
| `target` with a name (`1200000:Budget`) | 3 | 0 | 0 | 0 |
| `presets` with a label (`last_month:Mois dernier`) | 0 | 5 | 5 | 0 |
| `choices` with labels | 12 | 0 | 0 | 0 |
| `stacked="percent"` | 5 | 1 | 1 | 0 |
| `time="auto"`, `compare="auto"`, `sparkline="auto"` | 0 | 0 | 0 | 0 |

Only three forms are written by models: drawing words in `format`, labels of presets (to translate them) and `stacked="percent"`.

## Rarely written, per tag

Attributes that no recorded answer writes, and the docs at most twice (in brackets, when they do).

- `<bar-chart>`: where (1), date-column, measure-option, by-option, hide-axis-names, breakdown-limit, reference (2), repeat-by (2), breakdown-by-option, axis (2), colors (2), annotations
- `<line-chart>`: sort-by (2), limit, where (2), date-column, by-option, download, hide-axis-names (2), breakdown-limit (2), stacked, breakdown-by-option, labels (2), axis (2), colors, annotations (2), tooltip
- `<area-chart>`: sort-by, limit, where, date-column, compare, measure-option, by-option, download, hide-axis-names, breakdown-limit, reference, repeat-by, breakdown-by-option, labels, axis, colors, annotations, tooltip
- `<pie-chart>`: sort-by, limit, where, date-column, time, compare, measure-option, by-option, download, hide-axis-names, colors, tooltip
- `<doughnut-chart>`: sort-by, limit, title, where, date-column, time, compare, measure-option, by-option, download, hide-axis-names, labels (2), colors (2), tooltip
- `<scatter-chart>`, `<histogram-chart>`, `<heatmap-chart>`, `<funnel-chart>`, `<waterfall-chart>`: everything but their example
- `<score-card>`: by (1), sort-by (1), limit, where, date-column, measure-option, by-option, download
- `<inline-value>`: by, sort-by, limit, where, date-column, measure-option, by-option, download
- `<data-table>`: where, date-column, compare (1), measure-option, by-option, breakdown-limit, sparkline (2)
- `<period-filter>`: required
- `<value-filter>`: depends-on (2), value (2), min, max, step (2), format (2), required (1)
- `<url-state>`: prefix, mode
- `<source-api>`: credentials
- `<bar-chart-grid>`, `<tables-list>`, `<table-columns>`: everything but their example

## (a) Obvious: done in 1.8.0

One commit each, so that any one can be reverted alone. Characters: in the reference, measured after the commit.

| # | What goes | What replaces it | Chars saved | Who is affected |
|---|---|---|---:|---|
| a1 | `time="auto"`, `compare="auto"`, `sparkline="auto"` | The attribute alone, which says the same: follow the option of the page | 102 | Nobody in the four corpora. A dashboard that writes `"auto"`: the validator says to write the attribute alone, and no component reads it any more |
| a2 | `hide-axis-names` on `<pie-chart>` and `<doughnut-chart>` | Nothing: a pie has no axis, it did nothing | 17 | Nobody. A warning (not an error: the dashboard looked the same) says to remove it |
| a3 | Lists of shared attributes written in full when the tag has almost all of them | "all except max-height" | 266 | Nobody: the same grammar, said shorter |
| a4 | Descriptions that said a thing twice: the `table` line repeated the intro, `time` listed its values after printing them, the `compare` and `sparkline` of key figures repeated those of charts, three examples of `reference` where two show it all; `currency:USD` in the text | One sentence each. `usd` says what `currency:USD` says (any ISO 4217 code) | 493 | Nobody: the same grammar. `currency:USD` is still read: files of measures and engines use it |
| | **Total** | | **878** | |

The reference goes from 17,145 to 16,267 characters, then 16,468 with the clarifications below.

## (b) Debatable: for the maintainer

Characters: measured on a copy of the manifest of 1.8.0 (16,468), one candidate at a time. The maintainer chose b1, b2, b4 (with `measure-option`) and b6: done in this branch, one commit each, below the table. b11 is kept. The others are not decided.

| # | What goes | What replaces it | Chars saved | Who is affected |
|---|---|---|---:|---|
| b1 (done) | In the reference given to a model, what its engine refuses: with an engine that takes only named measures, `table`, `where`, `date-column`, `bins`, the sources, `<tables-list>` and `<table-columns>`. Not a removal from the grammar: `componentsReference(manifest, { capabilities })`, as item 2 planned ("a model is never told about a mode the engine refuses") | The same grammar, minus what this engine refuses | 2,315 | Nobody who writes a page. The prompt of each app built on a semantic engine (the public evaluations, the MCP app example) gets shorter. It changes what `npx bi-components eval` measures, hence not in group (a) |
| b2 (done) | `<url-state>` in the reference of a sandboxed dashboard (it is for a page of your own) | Nothing, in a sandbox | 400 | The same as b1. With b1: 13,753, under the target of 14,000 |
| b3 | `<bar-chart-grid>`, `<tables-list>`, `<table-columns>` in the reference (explore tags) | Kept in the grammar and the docs, out of the text of a model | 657 | Models writing pages on raw tables, which no recorded answer did |
| b4 (done) | `by-option`, `breakdown-by-option` (written nowhere), and `measure-option` too | One chart per dimension; on a page of your own, a script sets `measure`, `by` or `breakdown-by` | 253 | Pages that let the viewer switch the dimension of a chart; a browser test does it (`tests/e2e/pages/filters.html`) |
| b5 | `breakdown-limit` on charts (2 docs) | The engine's own limit; `limit` | 229 | Charts with many series |
| b6 (done) | `hide-axis-names` (2 docs) | Nothing | 204 | A look some pages chose |
| b7 | `annotations` (2 docs) | `reference` for a value; nothing for a date | 172 | Timelines with events |
| b8 | `sparkline="week"` on `<data-table>`: the grain of the sparkline columns (2 docs) | The `date_granularity` option of the page, set by an `<option-filter>` or month | 165 | Tables whose sparklines are not monthly, without an option filter |
| b9 | The rules of `format` (`bad<0.1:good>=0.3`, 2 docs) | A separate attribute, or nothing. Clearer, but a new attribute; and the word `good` already means something else on `<score-card>` | 146 | Tables and key figures that color a value by thresholds |
| b10 | `<doughnut-chart>`, a pie with a hole | `<pie-chart hole>`: a new attribute | 102 | 6 places in the docs |
| b11 (kept) | The right group of `axis` (`0..150000, right 0..1`, 2 docs) | The right axis scales itself. No clearer form exists today | 65 | Charts with a percentage on a second axis that must start at 0 |
| b12 | The width in a table's `format` (`store:14em`, 2 docs) | The table sizes its columns | 22 | Tables with a long text column |
| b13 | `prefix` and `mode` of `<url-state>` (written nowhere) | One dashboard per page, query string | 228 | Several dashboards in one page; servers that refuse unknown parameters |

### Done in this branch

Characters measured after each commit. The full reference is the one of `dist/components-reference.txt`; the reference of the evaluations is the one their model reads (an engine of named measures, in a sandbox).

| # | What changed | Full reference | Reference of the evaluations |
|---|---|---:|---:|
| | Before (group (a), after the merge of 1.8.0) | 16,462 | 16,462 |
| b1 | `componentsReference(manifest, { capabilities })` leaves out what the engine refuses: with named measures only, `table`, `where`, `date-column`, `bins`, the sources, `<tables-list>`, `<table-columns>` (and the examples of `<histogram-chart>` and `<bar-chart-grid>` without `table`). Used by `createConversation`, the Python `Conversation` (`components_reference`, a port), the MCP server, `npx bi-components eval`, the AI SDK and CopilotKit examples. The A2UI and json-render catalogs already offered none of it | 16,462 | 14,063 (−2,399) |
| b2 | `{ setup: 'sandbox' }` leaves out what a sandboxed frame refuses or ignores: the sources, `where`, `<url-state>`. The validators (JavaScript and Python) warn about a `<url-state>` in a sandbox (`ignored-in-sandbox`) | 16,462 | 13,663 (−400) |
| b4 | `measure-option`, `by-option`, `breakdown-by-option` removed; the validators report them (an error, with the replacement) | 15,980 (−482) | 13,133 (−530) |
| b6 | `hide-axis-names` removed; the validators warn (the chart only shows its axis names) | 15,803 (−177) | 12,966 (−167) |

`REFERENCE_BUDGET` is now 15,900. The prompt of the public evaluations goes from 4,758 tokens to about 3,765: the recorded answers, replayed, are as valid and correct as before.

**b11 kept**: if `axis` fixes the left axis, it must be able to fix the right one too.

**Kept on purpose**: the aliases of presets `this_month`, `this_quarter`, `this_year` (for `mtd`, `qtd`, `ytd`) cost nothing in the reference and catch a natural word. `min`, `max`, `step` of a range filter, `credentials` of `<source-api>`, `link`, `search`, `page-size`: rare, but no other form does what they do.

**To reach 14,000**: group (a) brings the reference to 16,468. b1 alone brings it to 14,153, b1 and b2 to 13,753. None of the removals of the grammar (b4 to b13) gets there alone: together they save about 1,600.

## Points a blind run found unclear

The agent of `evals/answers/blind-run` saw only the prompt and listed six doubts. They are clarifications, not removals, in their own commit (+201 characters in the reference):

| Doubt | Where the answer is now |
|---|---|
| The `returning_only` param or the `customer_type` dimension? | The param says, in the sample dictionary: the same as a filter on customer_type = Returning, use one or the other. The cases accept both |
| Which measure does a `<histogram-chart>` need? | Its `measure`: without table, required, a measure that counts, such as orders |
| Does `compare` go on a bar chart with `by`? | `compare`: a second series on a chart, with by too, and a column in a table |
| The values of `country` are not listed | The sample dictionary lists them; the prompt of the public set says values stay as the dictionary writes them (Italy, not Italie) |
| Are presets already translated? | `presets`: without a label, a preset is written in the language of the page |
| `subtotals` with `totals`? | `subtotals`: with totals, the total row too |

## The freeze

`CONTRIBUTING.md`, "The grammar is frozen": no new tag, attribute or value without an evaluation case that needs it, and `REFERENCE_BUDGET` (`tests/manifest.test.mjs`) at the size of 1.8.0 with a small margin: 15,900.

**Lifted on 8 December 2026 by the maintainer.** A new tag, attribute or value no longer needs an evaluation case. `REFERENCE_BUDGET` stays, as a measure of the size of the reference: a change that makes it longer raises it.
