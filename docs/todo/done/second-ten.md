---
title: The second ten, done
search:
  exclude: true
robots: noindex, nofollow
---

# The second ten developments

The second roadmap, kept for its briefs. All ten were built in December 2026, in 1.6.0 (#34 to #47). The [current roadmap](../index.md) follows the strategic analysis.

This list comes from the seven comparison pages: [dbt Charts](../../compare/reports-as-code.md#dbt-charts), [Evidence](../../compare/reports-as-code.md#evidence), [Lightdash](../../compare/bi-tools.md#lightdash), [Mosaic](../../compare/reports-as-code.md#mosaic), [nao](../../compare/assistants.md#nao), [Rill](../../compare/bi-tools.md#rill) and [Streamlit](../../reference/python.md#streamlit-alone-or-with-bi-components). Each ends with what the other product has and BI Components does not. The ten items below are the gaps that come back most often, ordered by priority. The [first ten](first-ten.md) are done, except the filters and MCP Apps, which are back here with new briefs.

No page of the site links here. Each item has its own page, written as a brief: give the page to a coding agent, it holds the context, the design, the files to change, the tests and what "done" means.

## How the order was decided

1. **Names before features.** Every item below adds attributes. The [first item](11-signatures.md) fixes the names while breaking them is still cheap: 1.5 is not released, and the API may change until 2.0.
2. **Then what a viewer misses in a report**: "last month", a slider, a search in a long list (2); the chart types every other product has (3) and their usual settings (4).
3. **Then tables**, which every business dashboard has: pivots and subtotals (5), cells that say something at a glance (6), and the same chart for each value (7).
4. **Then what makes a dashboard travel and scale**: on paper (8), from one file of measures (9), inside Claude or ChatGPT (10).

## The list

| # | Development | Asked by the comparison with | Size | Needs |
|---|---|---|---|---|
| 1 | [Signatures before 2.0](11-signatures.md): one name per idea, fewer attributes | (the reference itself) | M | |
| 2 | [Filters and periods](12-filters.md): calendar periods, ranges, search, dependent lists, a measure chosen by the viewer | dbt Charts, Evidence, Lightdash, Mosaic, nao, Rill, Streamlit | L | 1 |
| 3 | [More chart types](13-chart-types.md): scatter, histogram, heatmap, funnel, waterfall | all seven | M | 1 |
| 4 | [Chart settings and annotations](14-chart-settings.md): labels, axes, colors, periods and points on a chart | dbt Charts, Evidence, Lightdash, Mosaic, nao | M | 1 |
| 5 | [Pivot table and subtotals](15-pivot-table.md) | dbt Charts, Evidence, Lightdash, Rill | L | 1 |
| 6 | [Table cells and columns](16-table-cells.md): rules, sparklines, links, frozen columns | dbt Charts, Evidence, Lightdash, nao, Rill, Streamlit | L | 1 |
| 7 | [Small multiples](17-small-multiples.md): one chart per value | dbt Charts, Evidence, Mosaic | M | 1 |
| 8 | [A whole dashboard on paper](18-dashboard-export.md): print, PDF, Excel | dbt Charts, Evidence, Lightdash, nao, Rill | L | |
| 9 | [A file of measures](19-measures-file.md): a dictionary the engine, the validator and the model read | Evidence, Lightdash, nao, Rill | L | |
| 10 | [MCP Apps](20-mcp-apps.md): a dashboard inside Claude or ChatGPT | nao, Streamlit, dbt Charts | L | |

Sizes: S is about a day for an agent with a review, M two to three days, L a week.

**One limit for all.** The reference for a model (`componentsReference()`) is at about 11,430 of its 12,000 characters. Every item adds names to it. Item 1 must free room, and [item 3](13-chart-types.md) starts by printing a shared list of attributes once. Each brief keeps its new names to a minimum.

## Before the list: small fixes

Found while writing the comparison pages and the briefs. Each is an hour or two.

- **`time-by` with `table` assumes a column named `date`** (`src/components/bar_chart_grid.js`): it should use the date column of the table. Item 1 replaces `time-by` by `time`; fix it there, or before if item 1 waits.
- **The Python guide says `pip install bi-components`**, and `CONTRIBUTING.md` too, while the package is not on PyPI yet (`CHANGELOG.md`). Say how to install it from the repository until it is published.
- **Release 1.5.** `package.json` says 1.4.0 and the changelog "Not released yet", while the docs describe 1.5. Release it, or release 2.0 with item 1.

## Why each one

### 1 · Signatures before 2.0

The attributes grew one feature at a time, and now say the same thing in several ways: `measure` and `measures`, four ways to put time on an axis, `formats` with two meanings, lists of measure names repeated in `lines`, `right-axis` and `formats`. A model makes the mistakes a reference allows. This item is a review with recommendations and decisions to take, then one rename for all, with a migration command. [Brief](11-signatures.md)

### 2 · Filters and periods

Every comparison lists filters BI Components does not have. "Last month" and "this quarter" are how people read a report; a list of 500 values needs a search; the cities offered should follow the country; a slider or a "contains" needs filters that are not equalities, which changes the query format in every engine. [Brief](12-filters.md)

### 3 · More chart types

Scatter, histogram, heatmap and funnel are in every other product. BI Components draws bars, lines, areas and pies, and leaves the rest to a custom script, which needs the sandbox. [Brief](13-chart-types.md)

### 4 · Chart settings and annotations

Values on the bars, axis bounds, a color per series, a promotion shown as a band on a time series: small settings, asked by five comparisons, and today only reachable by a script. [Brief](14-chart-settings.md)

### 5 · Pivot table and subtotals

Months in columns, regions in rows, totals on both sides: the table finance asks for first. The total of a rate must come from the engine, as the total row already does. [Brief](15-pivot-table.md)

### 6 · Table cells and columns

A color when a value crosses a threshold, a small trend in a cell, a link to the detail page, the first column frozen while scrolling. The three fixed cell formats are a start; rules make a table read at a glance. [Brief](16-table-cells.md)

### 7 · Small multiples

The same chart for each region, side by side, with the same axes. `<bar-chart-grid>` already repeats charts per dimension; repeating per value is close. [Brief](17-small-multiples.md)

### 8 · A whole dashboard on paper

Downloads cover one component. A monthly report is printed, sent as a PDF, or opened in Excel. Printing must keep charts readable and page breaks sensible; in the sandbox, the Host decides, as for downloads. [Brief](18-dashboard-export.md)

### 9 · A file of measures

Evidence, Lightdash, Rill and nao read measures from a file: SQL, label, format, description for a model. BI Components leaves the dictionary to each server, so every team writes one. A small format, an engine in the Python package that answers from it, and the same file giving the validator its dictionary and the model its context. [Brief](19-measures-file.md)

### 10 · MCP Apps

A dashboard of BI Components is an HTML fragment made for a sandboxed frame with no network: the format of MCP Apps. nao serves its charts there already. The specification still moves, so the first step is a written finding. [Brief](20-mcp-apps.md)

## Not in the ten

Seen in the comparisons, left for later:

- **Selections on a chart**: an interval brushed on a time axis, a lasso, highlighting instead of filtering (Mosaic, Streamlit).
- **Maps** of points and regions (all seven). Large: tiles, shapes, and their hosts in the sandbox.
- **Drill-down**: from a bar to the rows behind it, or to another dashboard (dbt Charts, Lightdash).
- **A cache of answers, and one query for identical components** (Mosaic, dbt Charts, Streamlit).
- **Automatic refresh** every N seconds (Evidence, Lightdash, Streamlit).
- **Text that follows the data**: figures inside a paragraph, written again when the data changes (nao, Rill, dbt Charts). `<simple-value>` covers one figure.
- **A period, a comparison or a grain per component**, different from the page (Evidence, Lightdash, Rill).
- **Skills for coding agents**, and a dashboard an agent can read as data (Streamlit, dbt Charts).
- **Translations** of the texts of a dashboard (Evidence, Lightdash, Rill).
- **Accessibility**: a text alternative for each chart (Streamlit).

## Not planned

What the comparison pages list as choices, not gaps: a hosted service, accounts and sharing, a notebook, connectors to warehouses, an agent, a visual editor, scheduled e-mails and alerts.
