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
  --bic-primary: light-dark(#4f46e5, #a5b4fc);
  --bic-palette: #4f46e5, #94a3b8, #10b981, #f59e0b, #ef4444, #8b5cf6;
  --bic-font: Inter, system-ui, sans-serif;
  --bic-radius: .5rem;
}
```

A variable you leave out keeps its default. The file can come before or after `bi-components.js`. The defaults are in the cascade layer `bic`, so any rule of yours wins, whatever its order or specificity.

The look of each component (text, colours, tables, score cards, filters, the colours of the charts) is in the component itself, and reads these variables. The page around the components (the grid, the card around each chart) is in an optional file, `layout.css`: see [Layout](layout.md).

## Colors

Components read these CSS variables. Define them on `:root` (or on any parent element) to match your product:

``` css
:root {
  --bic-bg: light-dark(#ffffff, #11162a);       /* surface: cards, tables, tooltips, lists */
  --bic-fg: light-dark(#0b1020, #e9ecf5);       /* text */
  --bic-muted: light-dark(#535b6e, #a2aac0);    /* labels, axes, notes */
  --bic-border: light-dark(#d8dce6, #2a3250);   /* fine rules: borders and grid lines */
  --bic-ground: light-dark(#ffffff, #0a0d18);   /* the page around the cards (layout.css) */
  --bic-primary: light-dark(#1240e0, #7b97ff);  /* selection, links, active filter and tab */
  --bic-accent: light-dark(#e63e0c, #ff7a4d);   /* what matters: reference lines and targets */
  --bic-success: light-dark(#0b7a3e, #4fd08a);  /* a rise of a score card, good rules */
  --bic-error: light-dark(#c62a1f, #ff7b6e);    /* a fall, bad rules, error messages */
  --bic-warning: light-dark(#9a5b00, #f2b347);  /* the warn rules of a table or a score card */
}
```

These are the defaults. `light-dark(light, dark)` gives the first value on a light page and the second on a dark one. A plain colour is the same in both modes.

The variables do not fall back to the ones of a CSS framework. With [daisyUI](https://daisyui.com/), map its theme once:

``` css
:root { --bic-bg: var(--color-base-100); --bic-fg: var(--color-base-content); --bic-border: var(--color-base-300);
        --bic-ground: var(--color-base-200); --bic-primary: var(--color-primary); --bic-success: var(--color-success);
        --bic-error: var(--color-error); --bic-warning: var(--color-warning); }
```

## Chart palette

The colors of the series are a list, in CSS:

``` css
:root {
  --bic-palette: #0891b2, #94a3b8, #10b981, #f59e0b, #ef4444;
}
```

Any CSS color works, `var(--brand-blue)` and `light-dark()` too. A word that is not a color is left out. Charts read it when they are drawn, so the palette follows the mode. The default palette leads with one strong colour and a quiet second one, for a comparison.

Or in JavaScript, in one line:

``` js
window.dashboard.sync({ theme: { palette: ['#0891b2', '#94a3b8', '#10b981', '#f59e0b', '#ef4444'] } });
```

Charts already on screen are redrawn. Run this in a `<script type="module">`, which runs after `bi-components.js`. A palette given in JavaScript (or in the `state` of a Host) wins over `--bic-palette`.

## Font and spacing

| Variable | Default | |
|---|---|---|
| `--bic-font` | The font of the page | The font of the components and of the text of the charts. Without it, charts take the font of the page too. |
| `--bic-radius` | `.25rem` | The corners of cards, buttons, inputs, lists, loading placeholders and error boxes. |
| `--bic-gap` | `1rem` | The space between the cards of `layout.css`, and between the small charts of `repeat-by` and `<bar-chart-grid>`. |

The size of the text is the one of the page: components are sized in `em`. Set `font-size` on a parent element to make them larger. Numbers use tabular figures, so they line up in columns.

## Parts

Each component shows some of its inner elements as parts, for the rules the variables do not cover:

``` css
bar-chart::part(title) { text-transform: uppercase; letter-spacing: .04em; }
score-card::part(value) { font-weight: 700; }
tab-group::part(tab) { font-size: .875rem; }
```

| Component | Parts |
|---|---|
| Charts and tables | `title`, `body`, `content`, `overlay`, `download-button`, `badges`, `badge` (the "Exploratory" badge of an answer from a [view](sandbox.md#views-written-by-the-model)) |
| `<score-card>` | `card`, `label`, `value`, `sparkline` |
| `<tab-group>` | `tablist`, `tab` |

## Light and dark

`data-theme="dark"` on `<html>` starts the page in dark mode, and `data-theme="light"` keeps it light. Without it, a page with `layout.css` follows the system. A page that sets its own `color-scheme` gets the colours of that scheme. To switch while the page is open:

``` js
window.dashboard.sync({ theme: { mode: 'dark' } });   // or 'light'
```

Nothing is reloaded and no query is sent again. A print is always light.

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
| The page around the components | `<link rel="stylesheet" href=".../layout.css">` | Included by default; `layout: false` leaves it out |
| A CSS framework | Your page loads what it wants | The `resources` option |

See [Give dashboards a look](sandbox.md#6-give-dashboards-a-look).
