# Theme, formats, language

Components take their look from the page around them. A few CSS variables, kept in one theme file, cover most needs, in every setup.

## The theme file

One file sets the look of every component and every chart: colors, the palette of the series, the font, the corners and the spacing. Copy [`theme.css`](https://github.com/unytics/bi-components/blob/main/src/theme.css) (in the npm package: `bi-components/theme.css`), change its values, and load it in each page:

``` html
<link rel="stylesheet" href="/brand/bi-components-theme.css">
```

And in each sandboxed frame, with the `resources` of the Host:

``` js
embedDashboard(container, { html, resolveQuery, resources: ['/brand/bi-components-theme.css'] });
```

The same file gives the same look to a page of your own and to a dashboard written by a model. A team that ships several apps keeps it in one place, next to its design system: see [Many apps, one engine](platform.md#one-theme).

``` css title="bi-components-theme.css"
:root {
  --bic-primary: #4f46e5;
  --bic-palette: #4f46e5, #f59e0b, #10b981, #ef4444, #8b5cf6, #06b6d4;
  --bic-font: Inter, system-ui, sans-serif;
  --bic-radius: .25em;
}
:root[data-theme="dark"] {
  --bic-bg: #111827;
  --bic-fg: #f3f4f6;
}
```

A variable you leave out keeps its default. The file can come before or after `bi-components.js`.

## Colors

Components read seven CSS variables. Define them on `:root` (or on any parent element) to match your product:

``` css
:root {
  --bic-bg: #ffffff;       /* background of cards, tables and tooltips */
  --bic-fg: #1f2937;       /* text and axes */
  --bic-border: #e5e7eb;   /* borders and grid lines */
  --bic-primary: #00bdd6;  /* selection, links, active filter */
  --bic-success: #15803d;  /* positive change of a score card */
  --bic-error: #b91c1c;    /* negative change, error messages */
  --bic-warning: #b45309;  /* the warn rules of a table or a score card */
}
```

If your page uses [DaisyUI](https://daisyui.com/), there is nothing to do: the variables default to the DaisyUI ones (`--color-base-100`, `--color-base-content`, `--color-base-300`, `--color-primary`, `--color-success`, `--color-error`, `--color-warning`).

## Chart palette

The colors of the series are a list, in CSS:

``` css
:root {
  --bic-palette: #0891b2, #f59e0b, #10b981, #ef4444, #8b5cf6;
}
```

Any CSS color works, `var(--brand-blue)` too. A word that is not a color is left out. Charts read it when they are drawn, so a palette under `:root[data-theme="dark"]` follows the mode.

Or in JavaScript, in one line:

``` js
window.dashboard.sync({ theme: { palette: ['#0891b2', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6'] } });
```

Charts already on screen are redrawn. Run this in a `<script type="module">`, which runs after `bi-components.js`. A palette given in JavaScript (or in the `state` of a Host) wins over `--bic-palette`.

## Font and spacing

| Variable | Default | |
|---|---|---|
| `--bic-font` | The font of the page | The font of the components and of the text of the charts. ECharts draws on a canvas, which does not inherit fonts: without `--bic-font`, charts keep the font of ECharts. |
| `--bic-radius` | `.4em` | The corners of buttons, inputs, lists, loading placeholders and error boxes. |
| `--bic-gap` | `.6rem` | The space between the small charts of `repeat-by` (and `.4rem` in `<bar-chart-grid>`). |

The size of the text is the one of the page: components are sized in `em`. Set `font-size` on a parent element to make them larger.

## Light and dark

`data-theme="dark"` on `<html>` starts the page in dark mode. To switch while the page is open:

``` js
window.dashboard.sync({ theme: { mode: 'dark' } });   // or 'light'
```

Nothing is reloaded and no query is sent again.

## Number formats

`format` (charts, score cards) and `formats` (tables, charts with several measures) accept four names and the currencies:

| Format | Example (English) | Example (French) |
|---|---|---|
| `eur` | €1,234 | 1 234 € |
| `usd`, `gbp`, `jpy`... | $1,234 | 1 234 $US |
| `currency:USD` | $1,234 | 1 234 $US |
| `pct` | 12.3% (the value is a ratio: `0.123`) | 12,3 % |
| `int` | 1,234 | 1 234 |
| `dec` | 1,234.50 | 1 234,50 |

``` html
<score-card measure="sum(revenue)" format="usd"></score-card>
<data-table by="country" measure="sum(revenue) as revenue, count(*) as orders" format="revenue:gbp, orders:int"></data-table>
<bar-chart measure="sum(revenue) as revenue" by="country" format="revenue:currency:CHF"></bar-chart>
```

- **A currency** is any code of ISO 4217, in lower or upper case: `usd`, `GBP`, `chf`. `currency:USD` says the same thing, longer. Amounts from 1,000 on have no cents; below, the digits of the currency (none for `jpy`). Charts write their axes short: $1.2M.
- **The symbol and its place** follow the language of the page, not the currency: `usd` is `$1,234` in English and `1 234 $US` in French.
- **A wrong code** (`currency:XYZ`) is reported by the [validator](api.md#validatedashboardhtml-options), and the number is written without a currency.
- **The Excel file** of a download keeps the currency: `#,##0.00 "$"`.

A score card also takes a spreadsheet pattern: `format="#,##0.0"`.

With named measures, your server gives the format and the label of each measure in [`meta`](query-engine.md#the-answer), so dashboards do not have to set them. A [file of measures](measures-and-sql.md) takes the same formats: `format: usd`.

## Language

The texts of the components are in English and in French. The language is the one of the page:

``` html
<html lang="fr">
```

Or of a part of it: `lang` on any parent element, as HTML has it. A page in English can hold a dashboard in French:

``` html
<div lang="fr">
  <period-filter></period-filter>
  <data-table by="country" measure="sum(revenue) as revenue" format="revenue:eur" search page-size="10"></data-table>
</div>
```

Everything a viewer reads follows: the presets of `<period-filter>`, "Total", "Previous period", "No data", the errors shown in a component, the download button and its menu, the search box and the pages of a table, the placeholders of the filters, and the labels read by screen readers. Numbers and dates follow the same language: `1 234,50 €` in French.

A language without its own texts (`lang="de"`) gets the English ones, with German numbers. `fr-CA` gets the French ones. To format numbers in another locale than the language:

``` js
window.dashboard.sync({ variables: { locale: 'en-GB' } });
```

See the [live example](../components.md#language).

## The dictionary

Every text comes from one dictionary, keyed by language. A key is the place of the text: `table.search`, `period.ytd`, `state.empty`. The whole list is in [`src/i18n.js`](https://github.com/unytics/bi-components/blob/main/src/i18n.js), or in the page:

``` js
console.log(BIComponents.messages.en);
```

**Change some texts, or add a language**, in a page of your own:

``` js
BIComponents.setMessages('fr', { 'table.search': 'Chercher', 'period.ytd': 'Depuis janvier' });
BIComponents.setMessages('de', { 'state.empty': 'Keine Daten', 'table.search': 'Suchen' });
```

Run it in a `<script type="module">`, which runs after `bi-components.js`. The components already drawn write their texts again. A key you do not give keeps its text: from `fr-CA`, then `fr`, then English.

**From a Host**, which cannot run a script in a sandboxed frame, give the texts with the variables:

``` js
embedDashboard(container, {
  lang: 'de',
  state: { variables: { messages: { de: { 'state.empty': 'Keine Daten' } } } },
  resolveQuery,
});
```

`dashboard.setState({ variables: { messages } })` changes them later. A text is written as text, never as HTML. `{name}` in a text is replaced by a value: `'period.days': 'Last {n} days'`.

The errors written by your server or your database are shown as they are: write them in the language of the viewer. The errors of an author (a wrong attribute) stay in English: the [validator](api.md#validatedashboardhtml-options) reports them before any viewer sees them.

## Accessibility

- **Charts** are images for a screen reader, with a text made from their answer: the type of chart, its title, the measures and the dimension, the number of points, the lowest and highest values, the total of bars and slices, the first and last values of a time series. For instance: "Bar chart: Revenue by country, revenue by country. 5 points. revenue: lowest €160,229 (Belgium), highest €297,618 (France), total €1,121,103." It is in the language of the chart, and written again with each answer.
- **Tables** are used from the keyboard: each header that sorts is a button (`Tab`, then `Enter` or `Space`), and `aria-sort` says the order. The search box, the page buttons and the subtotal arrows have labels.
- **Score cards** are a group named by their title. The badge of a comparison is read with what it compares: "+4.2% compared with the previous period", or with `compare-label`.
- **Filters** have a label: `label`, else the dimension. A searchable filter is a combo box with a list, used with the arrows and `Enter`.
- **While loading**, the placeholder says "Loading" to a screen reader; an error is announced (`role="alert"`).

Give each chart a `title`: it is the first thing read.

## In a sandboxed frame

The Host sets all of this from outside, for dashboards it did not write:

| | In a page of your own | In a sandbox, from the Host |
|---|---|---|
| The theme file | `<link rel="stylesheet">` | The `resources` option: `resources: ['/brand/bi-components-theme.css']` |
| Colors | CSS variables on `:root` | The `css` option: `css: ':root { --bic-primary: #4f46e5; }'` |
| Palette | `--bic-palette`, or `window.dashboard.sync({ theme: { palette } })` | `--bic-palette` in a stylesheet, or `state: { theme: { mode, palette } }` |
| Light and dark | `window.dashboard.sync({ theme: { mode } })` | The `theme` option, then `dashboard.setState({ theme: { mode } })` |
| Language | `<html lang="fr">`, or `lang` on a parent element | The `lang` option |
| Texts of the components | `BIComponents.setMessages(lang, texts)` | `state: { variables: { messages: { [lang]: texts } } }` |
| Locale of numbers | `window.dashboard.sync({ variables: { locale } })` | `state: { variables: { locale } }` |
| A CSS framework | Your page loads what it wants | The `resources` option |

See [Give dashboards a look](sandbox.md#6-give-dashboards-a-look).
