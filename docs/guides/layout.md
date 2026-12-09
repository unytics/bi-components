# Layout

Each component carries its own look in its shadow DOM (text, colours, tables, score card figures, filters, the colours of the charts, the tabs of `<tab-group>`), so a page with only `bi-components.js` already looks right. `layout.css` is an optional stylesheet that only arranges the page around the components, in the light DOM: the grid of the page, the score cards in one row, the card around each chart and table, the headings and paragraphs.

A dashboard written as tags in reading order, with no CSS and no class, looks finished with it. A Host or an app with its own design system, which puts charts in its own cards, leaves it out and gets no double frame.

## What it does

- The page is a column of blocks with one gap between them, on a grid of 12 columns.
- Consecutive `<score-card>`s share one row, in equal columns: up to four in a row, two on a tablet, and the value shrinks to fit.
- Consecutive filters share one row too.
- Each chart, table and score card sits in a card: the surface colour, a fine edge, no shadow.
- Headings, paragraphs and `<tab-group>` take the whole width. A paragraph stops at 72 characters.
- Below 600 px wide, everything stacks in one column. The page does not scroll sideways.
- A print has no background, and charts and cards are not cut across two sheets.

Two classes, for what the order of the tags cannot say:

| Class | |
|---|---|
| `bic-row` | On a `<div>`: its children side by side, in equal columns that end together, stacked below 600 px. |
| `bic-dashboard` | On any element of a page of your own: its children get the layout above. A page that links `layout.css`, and a frame of `embedDashboard`, get it on `<body>`. |

``` html
<h1>Sales</h1>
<period-filter presets="all,90d,ytd"></period-filter>
<score-card measure="revenue" compare="year"></score-card>
<score-card measure="orders" compare="year"></score-card>
<score-card measure="avg_order_value" compare="year"></score-card>
<div class="bic-row">
  <bar-chart measure="revenue" by="country" title="Revenue by country"></bar-chart>
  <line-chart measure="revenue" time="month" title="Revenue by month"></line-chart>
</div>
<data-table by="country" measure="revenue, orders" title="Countries"></data-table>
```

Tabs are a component, [`<tab-group>`](../components.md#tabs): they need behaviour (keys, roles for a screen reader, a print that shows every tab).

## Use it

**A page of your own**, one line, before or after the script:

``` html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bi-components@1.10.0/dist/layout.css">
```

It is `dist/layout.css` in the npm package (`bi-components/layout.css`), next to `bi-components.js` on this site, and in the static files of the Python package. Without data-theme on `<html>`, the page follows the light or dark mode of the system.

**A Host**: `embedDashboard` gives `layout.css` to every frame, from the folder of `bi-components.js`. To leave it out:

``` js
embedDashboard(element, { html, resolveQuery, layout: false, resources: ['/brand/dashboard.css'] });
```

**A model**: one line of the system prompt is enough. The playground says: *the tags in reading order, no CSS and no class: the frame lays them out. `<div class="bic-row">` puts its children side by side; `<tab-group>` holds `<section>`s, one tab each, named by their first `<h2>`.* The reference of the components (`componentsReference`) carries the same line, with `<tab-group>`.

## Make it yours

Three levels, from the smallest change:

1. **Set variables.** The colours, the font, the corners and the gap are the `--bic-*` variables of the [theme file](customization.md#the-theme-file). The components, the charts and `layout.css` read the same ones.
2. **Override a rule.** Every rule of `layout.css` is in the cascade layer `bic`, with selectors of no specificity (`:where()`). Any rule of yours wins, whatever its order or its selector:

    ``` css
    body { max-width: 1200px; margin-inline: auto; }
    bar-chart, line-chart { border-radius: 0; box-shadow: 0 1px 2px #0002; }
    ```

3. **Leave it out.** Do not link it, or `layout: false` in a Host. The components keep their look; the page is yours.

Inside a component, rules of the page do not reach: use the variables, or the parts it shows (`::part(title)`, `::part(value)`, `::part(tab)`...): see [Parts](customization.md#parts).

With daisyUI, map its colours in five lines, then keep or drop `layout.css`: see [Colors](customization.md#colors).

## Components or classes

The layout could have been components (`<dashboard-row>`, `<dashboard-card>`) or classes and the order of the tags. The library uses the order of the tags and two classes; only tabs are a component.

| | Layout components | Order of the tags, two classes |
|---|---|---|
| For a model | A tag to learn per layout, checked by the validator | Nothing to learn but `bic-row`; a wrong class does no harm |
| Without the script | Unknown elements, no layout until the script runs | The page is laid out before any script, and in a print copy |
| For a Host with its own design system | Has to restyle or replace each component | Drops one stylesheet; no double frame |
| Overriding | Through `::part()` and variables only | Any CSS rule, as for the rest of the page |
| Behaviour | Possible: keys, state, events | None: CSS only |
| Prompt cost | Larger reference | One line |

Tabs need behaviour, so they are a component: its tab list and how it hides a section are in its shadow DOM, and the `<section>`s it holds stay in the page, where `layout.css` lays them out.
