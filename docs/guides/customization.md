# Theme, layout, formats, language

Components take their look from the page around them. A few CSS variables, kept in one theme file, cover most needs, in every setup. An optional stylesheet, `layout.css`, lays out the page around them. This guide goes through each, in a page of your own and from a Host; every variable, part, format and text is in the reference: [Theme, layout and language](../reference/theme.md).

## The theme file

One file sets the look of every component and every chart: colors, the palette of the series, the font, the corners and the spacing. Copy [`theme.css`](https://github.com/unytics/bi-components/blob/main/src/theme.css) (in the npm package: `bi-components/theme.css`), change its values, and load it in each page:

``` html
<link rel="stylesheet" href="/brand/bi-components-theme.css">
```

And in each sandboxed frame, with the `resources` of the Host:

``` js
embedDashboard(container, { html, resolveQuery, resources: ['/brand/bi-components-theme.css'] });
```

The same file gives the same look to a page of your own and to a dashboard written by a model. A team that ships several apps keeps it in one place, next to its design system: see [Many apps, one engine](platform.md#one-theme-file).

``` css title="bi-components-theme.css"
:root {
  --bic-primary: light-dark(#4f46e5, #a5b4fc);
  --bic-palette: #4f46e5, #94a3b8, #10b981, #f59e0b, #ef4444, #8b5cf6;
  --bic-font: Inter, system-ui, sans-serif;
  --bic-radius: .5rem;
}
```

Start with `--bic-primary`, the palette and the font: they carry the brand. `light-dark()` gives one value for a light page and one for a dark one. The surfaces, the text and the colours of a rise or a fall have their own variables, as do the corners and the gap: [Colors](../reference/theme.md#colors), [Font and spacing](../reference/theme.md#font-and-spacing). With daisyUI or another CSS framework, map its colours to these variables once: they do not read the framework's own.

When a variable is not enough, a component shows some of its inner elements as [parts](../reference/theme.md#parts): `bar-chart::part(title)`, `score-card::part(value)`.

## Light and dark

`data-theme="dark"` on `<html>` starts the page in dark mode, `data-theme="light"` keeps it light, and without either a page with `layout.css` follows the system. A toggle in your app calls `window.dashboard.sync({ theme: { mode: 'dark' } })`: nothing is reloaded, and no query is sent again. A print is always light.

## Layout

Each component carries its own look in its shadow DOM, so a page with only `bi-components.js` already looks right. `layout.css` only arranges the page around the components: the grid of the page, the score cards in one row, the card around each chart and table, the headings and paragraphs. A dashboard written as tags in reading order, with no CSS and no class, looks finished with it. A Host or an app with its own design system, which puts charts in its own cards, leaves it out and gets no double frame.

Two tags say what the order of the tags cannot: `<bi-row>` puts its children side by side, and `<bi-dashboard>` gives the layout to its children in a page of your own. Tabs are a component, [`<tab-group>`](../reference/components.md#tabs), because they need behaviour.

``` html
<h1>Sales</h1>
<period-filter presets="all,90d,ytd"></period-filter>
<score-card measure="revenue" compare="year"></score-card>
<score-card measure="orders" compare="year"></score-card>
<score-card measure="avg_order_value" compare="year"></score-card>
<bi-row>
  <bar-chart measure="revenue" by="country" title="Revenue by country"></bar-chart>
  <line-chart measure="revenue" time="month" title="Revenue by month"></line-chart>
</bi-row>
<data-table by="country" measure="revenue, orders" title="Countries"></data-table>
```

Every rule, and the two tags: [Layout](../reference/theme.md#layout).

### Use it

- **A plain HTML page** that loads `bi-components.js` with a classic `<script>`, served or opened from disk, or a Claude artifact: nothing to do, the script adds `layout.css` and the font Inter from its own folder.
- **A page of your own** that loads the components as a module or in a bundle: one `<link>` to `layout.css`, before or after the script.
- **A Host** gives it to every frame; `layout: false` leaves it out.
- **A model**: one line of the system prompt is enough: *the tags in reading order, no CSS and no class: the frame lays them out. `<bi-row>` puts its children side by side; `<tab-group>` holds `<section>`s, one tab each, named by their first `<h2>`.* The reference of the components (`componentsReference`) carries the same line.

Where the file is in each case: [Layout](../reference/theme.md#layout).

### Make it yours

Three levels, from the smallest change, in a page of your own or from a Host:

1. **Set variables.** The colours, the font, the corners and the gap are the `--bic-*` variables of the [theme file](#the-theme-file): a `<link>` in a page, `resources` or `css` in a Host. The components, the charts and `layout.css` read the same ones.
2. **Override a rule.** Every rule of `layout.css` is in the cascade layer `bic`, with selectors of no specificity, so any rule of yours wins: `body { max-width: 1200px; margin-inline: auto; }`. From a Host: `css: ':where(body) { max-width: 1200px; margin: auto; }'`.
3. **Leave it out.** Do not link it, or `layout: false` in a Host, with your own stylesheet in `resources`; describe its classes in the prompt, or style `<bi-row>` yourself. The components keep their look; the page is yours.

### Why tags with no script, not layout components

The layout could have been components with a script (`<dashboard-row>`, `<dashboard-card>`). The order of the tags and two plain tags are better here: a model has nothing to learn but `<bi-row>`, which reads like the other tags, and the validator knows it; the page is laid out before any script runs, and in a print copy; a Host with its own design system drops one stylesheet instead of restyling each component; and any CSS rule overrides it, as for the rest of the page. Tabs need behaviour (keys, roles, a print that shows every tab), so they are a component: its tab list is in its shadow DOM, and the `<section>`s it holds stay in the page, where `layout.css` lays them out.

## Formats and language

With named measures, the format of each measure comes from your engine, on its column in `columns`, and dashboards do not set it. Otherwise `format="usd"` on a score card, or `format="revenue:gbp, orders:int"` on a table, picks one of four names (`eur`, `pct`, `int`, `dec`) or any currency: [Number formats](../reference/theme.md#number-formats).

The language is the one of the page, `<html lang="fr">`, or of any parent element: the texts of the components, numbers and dates follow it. English and French are shipped. To change some texts, or add a language, give the keys of the dictionary you want to change, from the page or from the Host: [The dictionary](../reference/theme.md#the-dictionary). The errors your server writes are shown as they are: write them in the language of the viewer.

Charts are read by screen readers from their answer, and tables are used from the keyboard: give each chart a `title`, which is the first thing read. What each component says: [Accessibility](../reference/theme.md#accessibility).

## In a sandboxed frame

The Host sets all of this from outside, for dashboards it did not write. A frame starts with the components and `layout.css`, from the folder of `bi-components.js`; the model writes no CSS and no class.

``` js
embedDashboard(element, {
  html, resolveQuery,
  resources: ['/brand/bi-components-theme.css'],   // stylesheets and scripts every dashboard gets
  css: ':root { --bic-primary: #4f46e5; }',        // your own rules, after the stylesheets
  theme: 'dark',
  lang: 'en',
});
```

The rule behind every option: **the Host decides, the dashboard never does.** The list of files is in your code, and the policy of the frame is fixed before the first line of the dashboard is read. A dashboard cannot import a library by its address: one you want every dashboard to have goes in `resources`, served with `Access-Control-Allow-Origin`. Each setting of a page, and its option in a Host: [In a page, and from a Host](../reference/theme.md#in-a-sandboxed-frame).

### A CSS framework for generated dashboards

A framework the model already knows is an option too: it writes class names only. A Host can give its frames [daisyUI](https://daisyui.com/) and the [Tailwind browser runtime](https://tailwindcss.com/docs/installation/play-cdn), with `layout: false`:

``` js
embedDashboard(element, {
  html, resolveQuery, layout: false,
  resources: [
    'https://cdn.jsdelivr.net/npm/daisyui@5.8.3/daisyui.css',
    'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.5/dist/index.global.js',
  ],
  css: ':root { --bic-bg: var(--color-base-100); --bic-fg: var(--color-base-content); --bic-border: var(--color-base-300); --bic-primary: var(--color-primary); }',
});
```

- Both are a single file with no dependency, and work in the sandbox as they are.
- Map the daisyUI colours to the `--bic-*` variables once, as above: see [Colors](../reference/theme.md#colors).
- The prompt then names the framework and a few patterns (a card, a grid), and tells the model to never write CSS: see [the system prompt](../reference/generative-ai.md#the-system-prompt). It costs more characters than the one line on `layout.css`, and the Tailwind runtime is a script that compiles classes in each frame.

## Former sections of this page { #moved }

The tables of this guide are now in the reference, and their former addresses lead there: [Colors](../reference/theme.md#colors){ #colors .moved }, [Chart palette](../reference/theme.md#chart-palette){ #chart-palette .moved }, [Font and spacing](../reference/theme.md#font-and-spacing){ #font-and-spacing .moved }, [Parts](../reference/theme.md#parts){ #parts .moved }, [Number formats](../reference/theme.md#number-formats){ #number-formats .moved }, [Language](../reference/theme.md#language){ #language .moved }, [The dictionary](../reference/theme.md#the-dictionary){ #the-dictionary .moved }, [Accessibility](../reference/theme.md#accessibility){ #accessibility .moved }.
