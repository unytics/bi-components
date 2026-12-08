# Components

Every tag, with its attributes. The tags are the same in the three [setups](guides/index.md); one script makes them work:

``` html
<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

| | Tags |
|---|---|
| [Charts](#charts) | `<bar-chart>` `<line-chart>` `<area-chart>` `<pie-chart>` `<doughnut-chart>` |
| [Key figures](#key-figures) | `<score-card>` `<simple-value>` |
| [Tables](#tables) | `<data-table>` |
| [Filters](#filters) | `<date-range-filter>` `<ui-filter>` `<url-state>` |
| [Data sources](#data-sources) | `<source-table>` `<source-view>` `<source-api>` |
| [Explore a table](#explore-a-table) | `<bar-chart-grid>` `<tables-list-chart>` `<table-description-chart>` |

The examples of this page are live. They form one dashboard, a [static page](guides/static-page.md) on a CSV file of orders: click a bar, a slice or a row and everything else on the page is filtered. Each example has its HTML in the next tab, and the reference of each tag is in the boxes that open on a click.

<source-table
  name="orders"
  url="../examples/data/orders.csv"
  columns="*, date_trunc('month', date) as month"
  date-column="date">
</source-table>

``` html
<source-table
  name="orders"
  url="orders.csv"
  columns="*, date_trunc('month', date) as month"
  date-column="date">
</source-table>
```

With `table`, `measure` and `by` are SQL expressions: `<bar-chart table="orders" measure="sum(revenue)" by="country">`. Without `table`, they are names your server knows: `<bar-chart measure="revenue" by="country">`. See [Three ways to ask for data](guides/index.md#three-ways-to-ask-for-data). The examples below use SQL expressions, since this page has no server; the [dashboard on a FastAPI backend](examples/fastapi-direct.md) uses named measures.

The attributes every component shares (`measure`, `by`, `sort-by`, `limit`, `format`...) are at the [end of the page](#attributes-of-every-component).

## Charts

??? info "Attributes of bar, line and area charts"
    Charts take `height` (`400px` by default) and `hide-axis-names`. Without `sort-by`, a chart follows its dimension (time, then A to Z); horizontal bars and pies show the biggest values first.

    | Attribute | |
    |---|---|
    | `measures` | Several measures, one series each: `measures="revenue, gross_margin"`. See [several measures](#several-measures). |
    | `breakdown-by` | One measure, one series per value of a second dimension. |
    | `stacked` | The series are added up. `stacked="percent"`: each bar or point adds up to 100 %. |
    | `formats` | With `measures`, a format per measure: `formats="revenue:eur, margin_rate:pct"`. `format` applies to the others. |
    | `right-axis` | The measures that get their own value axis, on the right: `right-axis="margin_rate"`. |
    | `lines` | `<bar-chart>` only: the measures drawn as lines over the bars. |
    | `horizontal` | `<bar-chart>` only: horizontal bars, a ranking with the biggest values first. |
    | `reference-line` | A dashed line across the chart at this value: `reference-line="100000"`. Several: `reference-line="80000, 100000"`. |
    | `reference-label` | The text on the line: `reference-label="Target"`. Several, in the same order. Without it, the value. |

### Bar chart

Compares a measure across the values of a dimension. `horizontal` makes a ranking, `limit` keeps the first rows.

=== "Result"
    <div class="grid" markdown>

    <bar-chart table="orders" measure="sum(revenue)" by="country" sort-by="sum(revenue) desc" format="eur" height="260px"></bar-chart>

    <bar-chart table="orders" measure="count(*)" by="category" limit="3" format="int" height="260px" horizontal></bar-chart>

    </div>

=== "HTML"
    ``` html
    <bar-chart table="orders" measure="sum(revenue)" by="country" sort-by="sum(revenue) desc" format="eur" height="260px"></bar-chart>

    <bar-chart table="orders" measure="count(*)" by="category" limit="3" format="int" height="260px" horizontal></bar-chart>
    ```

`breakdown-by` makes one series per value. `stacked` adds them up; `stacked="percent"` shows their shares, each bar adding up to 100 %:

=== "Result"
    <div class="grid" markdown>

    <bar-chart table="orders" measure="sum(revenue)" by="country" breakdown-by="channel" format="eur" height="280px" stacked></bar-chart>

    <bar-chart table="orders" measure="sum(revenue)" by="country" breakdown-by="channel" format="eur" height="280px" stacked="percent"></bar-chart>

    </div>

=== "HTML"
    ``` html
    <bar-chart table="orders" measure="sum(revenue)" by="country" breakdown-by="channel" format="eur" height="280px" stacked></bar-chart>

    <bar-chart table="orders" measure="sum(revenue)" by="country" breakdown-by="channel" format="eur" height="280px" stacked="percent"></bar-chart>
    ```

`reference-line` draws a target, with its `reference-label`. The axis goes as far as the line when the bars do not reach it:

=== "Result"
    <bar-chart
      table="orders"
      measure="sum(revenue)"
      by="country"
      reference-line="300000"
      reference-label="Target"
      format="eur"
      height="260px">
    </bar-chart>

=== "HTML"
    ``` html
    <bar-chart
      table="orders"
      measure="sum(revenue)"
      by="country"
      reference-line="300000"
      reference-label="Target"
      format="eur"
      height="260px">
    </bar-chart>
    ```

### Several measures

`measures` draws one series per measure, named by its alias. On a `<bar-chart>`, `lines` draws some of them as lines and `right-axis` gives them their own axis: an amount and a rate, each with its format in `formats`.

=== "Result"
    <bar-chart
      table="orders"
      measures="sum(revenue) as Revenue, sum(case when channel = 'Web' then revenue else 0 end) / sum(revenue) as Web_share"
      by="month"
      lines="Web_share"
      right-axis="Web_share"
      formats="Revenue:eur, Web_share:pct"
      height="300px">
    </bar-chart>

=== "HTML"
    ``` html
    <bar-chart
      table="orders"
      measures="sum(revenue) as Revenue, sum(case when channel = 'Web' then revenue else 0 end) / sum(revenue) as Web_share"
      by="month"
      lines="Web_share"
      right-axis="Web_share"
      formats="Revenue:eur, Web_share:pct"
      height="300px">
    </bar-chart>
    ```

??? note "Rules of several measures"
    - A measure is named in `lines`, `right-axis` and `formats` by its alias (`Web_share`), or by its whole text when it has none (`avg(revenue)`).
    - Each axis takes the format of its first measure, and the tooltip shows each value in the format of its measure.
    - `measures` and `breakdown-by` do not go together: the chart says so. Keep several measures, or one measure and `breakdown-by`.
    - With several measures, `compare` draws no comparison period: the legend would be unreadable.
    - Horizontal bars are sorted on the first measure. Clicking a bar or a point filters on the value of `by`, whichever series it belongs to.
    - A pie shows one measure: `measures` with several names is refused on `<pie-chart>` and `<doughnut-chart>`.

### Line chart

A trend: a dimension holding dates gets a time axis. With `breakdown-by`, one line per value; with `measures`, one line per measure.

=== "Result"
    <div class="grid" markdown>

    <line-chart table="orders" measure="sum(revenue)" by="month" breakdown-by="category" format="eur" height="280px"></line-chart>

    <line-chart table="orders" measures="sum(revenue) as Revenue, sum(case when channel = 'Web' then revenue end) as Web" by="month" format="eur" height="280px"></line-chart>

    </div>

=== "HTML"
    ``` html
    <line-chart table="orders" measure="sum(revenue)" by="month" breakdown-by="category" format="eur" height="280px"></line-chart>

    <line-chart table="orders" measures="sum(revenue) as Revenue, sum(case when channel = 'Web' then revenue end) as Web" by="month" format="eur" height="280px"></line-chart>
    ```

A `title`, a `where` for this chart only, a `reference-line`, no axis names (`hide-axis-names`), and `breakdown-limit` to keep the biggest series:

=== "Result"
    <div class="grid" markdown>

    <line-chart title="Web revenue" table="orders" measure="sum(revenue)" by="month" where="channel = 'Web'" reference-line="20000" reference-label="Target" format="eur" height="260px" hide-axis-names></line-chart>

    <line-chart title="The 2 biggest countries" table="orders" measure="sum(revenue)" by="month" breakdown-by="country" breakdown-limit="2" format="eur" height="260px"></line-chart>

    </div>

=== "HTML"
    ``` html
    <line-chart title="Web revenue" table="orders" measure="sum(revenue)" by="month" where="channel = 'Web'" reference-line="20000" reference-label="Target" format="eur" height="260px" hide-axis-names></line-chart>

    <line-chart title="The 2 biggest countries" table="orders" measure="sum(revenue)" by="month" breakdown-by="country" breakdown-limit="2" format="eur" height="260px"></line-chart>
    ```

With named measures, a time series needs no `by`, and `compare` draws the other period as a dashed line (with one measure):

``` html
<line-chart measure="revenue" granularity="month" compare="yoy"></line-chart>

<line-chart measures="revenue, gross_margin" granularity="month"></line-chart>
```

### Area chart

A `<line-chart>` whose series are filled, with the same attributes. `stacked` adds the series up; `stacked="percent"` shows their shares, each point adding up to 100 %. The tooltip gives the share and the value.

=== "Result"
    <div class="grid" markdown>

    <area-chart table="orders" measure="sum(revenue)" by="month" breakdown-by="channel" format="eur" height="280px" stacked></area-chart>

    <area-chart table="orders" measure="sum(revenue)" by="month" breakdown-by="channel" format="eur" height="280px" stacked="percent"></area-chart>

    </div>

=== "HTML"
    ``` html
    <area-chart table="orders" measure="sum(revenue)" by="month" breakdown-by="channel" format="eur" height="280px" stacked></area-chart>

    <area-chart table="orders" measure="sum(revenue)" by="month" breakdown-by="channel" format="eur" height="280px" stacked="percent"></area-chart>
    ```

The shares are computed in the browser, for each value of `by`, on the rows the chart received.

### Pie and doughnut chart

The share of each value of a dimension. A doughnut is a pie with a hole.

=== "Result"
    <div class="grid" markdown>

    <pie-chart table="orders" measure="count(*)" by="channel" height="260px"></pie-chart>

    <doughnut-chart table="orders" measure="sum(revenue)" by="customer_type" format="eur" height="260px"></doughnut-chart>

    </div>

=== "HTML"
    ``` html
    <pie-chart table="orders" measure="count(*)" by="channel" height="260px"></pie-chart>

    <doughnut-chart table="orders" measure="sum(revenue)" by="customer_type" format="eur" height="260px"></doughnut-chart>
    ```

## Key figures

### Score card

One figure with its title. Without `title`, the name of the measure is used, or the label your server gives.

=== "Result"
    <div class="grid cards kpis" markdown>

    -   <score-card title="Revenue" table="orders" measure="sum(revenue)" format="eur"></score-card>

    -   <score-card title="Orders" table="orders" measure="count(*)" format="int"></score-card>

    -   <score-card title="Average order" table="orders" measure="avg(revenue)" format="eur"></score-card>

    </div>

=== "HTML"
    ``` html
    <score-card title="Revenue" table="orders" measure="sum(revenue)" format="eur"></score-card>
    <score-card title="Orders" table="orders" measure="count(*)" format="int"></score-card>
    <score-card title="Average order" table="orders" measure="avg(revenue)" format="eur"></score-card>
    ```

`compare` adds a colored badge with the variation against the period before, `sparkline-by` a small line with the measure over time, `target` the progress to a number. Change the period: the badges follow. Choose `all` and they disappear: there is nothing to compare with.

=== "Result"
    <date-range-filter presets="all,30d,90d,365d,ytd" max="2026-11-30" default="90d"></date-range-filter>

    <div class="grid cards kpis" markdown>

    -   <score-card title="Revenue" table="orders" measure="sum(revenue)" format="eur" compare="prev_period" compare-label="vs previous period" sparkline-by="month"></score-card>

    -   <score-card title="Average order" table="orders" measure="avg(revenue)" format="eur" compare="prev_period" good="none" sparkline-by="month"></score-card>

    -   <score-card title="Orders" table="orders" measure="count(*)" format="int" target="5000" target-label="the goal"></score-card>

    </div>

=== "HTML"
    ``` html
    <date-range-filter presets="all,30d,90d,365d,ytd" max="2026-11-30" default="90d"></date-range-filter>

    <score-card title="Revenue" table="orders" measure="sum(revenue)" format="eur"
                compare="prev_period" compare-label="vs previous period" sparkline-by="month"></score-card>
    <score-card title="Average order" table="orders" measure="avg(revenue)" format="eur"
                compare="prev_period" good="none" sparkline-by="month"></score-card>
    <score-card title="Orders" table="orders" measure="count(*)" format="int" target="5000" target-label="the goal"></score-card>
    ```

With named measures the tags are shorter, and your server computes the comparison:

``` html
<score-card measure="revenue" compare="yoy" compare-label="vs last year" sparkline-granularity="month"></score-card>
<score-card measure="revenue" target="1200000" target-label="Budget"></score-card>
<score-card measure="churn_rate" compare="mom" good="down"></score-card>
```

??? info "Attributes of a score card"
    | Attribute | |
    |---|---|
    | `compare` | `yoy` (one year earlier), `mom` (one month earlier) or `prev_period` (the same number of days, just before). Alone, it follows the option `period_comparison_method` of the page. |
    | `compare-label` | A short text after the badge: `compare-label="vs last year"`. |
    | `good` | Which variation is green: `up` (default), `down` for a cost or a churn rate, `none` for a neutral badge. |
    | `sparkline-granularity` | With named measures: the measure per `day`, `week`, `month`, `quarter` or `year`, for the selected period. Alone, it follows the option `date_granularity` of the page (`month`). |
    | `sparkline-by` | With `table`: the SQL expression of the time axis, such as `sparkline-by="date_trunc('month', date)"`. |
    | `target` | A number to reach: a thin progress bar and "82% of target" under the value. The bar is green from 100 %. A plain number: `1200000`, not `1,200,000`. |
    | `target-label` | The name of the target: `target-label="Budget"` gives "82% of Budget". |

    `format` also takes a spreadsheet pattern here: `format="#,##0.0"`.

    With `table`, the card asks the same figure for the other period and computes the variation itself. It needs a selected period and a date column: `date-column` on the card or on its `<source-table>`. Without a period there is nothing to compare with, and the card shows no badge. A comparison or a sparkline that fails leaves the value in place.

### Simple value

The figure alone, to place in a sentence or a title. Like a score card, it takes a spreadsheet pattern in `format`.

=== "Result"
    The shop took <strong><simple-value table="orders" measure="count(*)" format="int"></simple-value></strong> orders from <strong><simple-value table="orders" measure="count(distinct country)"></simple-value></strong> countries, for <strong><simple-value table="orders" measure="sum(quantity)" format="#,##0"></simple-value></strong> items.

=== "HTML"
    ``` html
    The shop took <simple-value table="orders" measure="count(*)" format="int"></simple-value> orders
    from <simple-value table="orders" measure="count(distinct country)"></simple-value> countries,
    for <simple-value table="orders" measure="sum(quantity)" format="#,##0"></simple-value> items.
    ```

## Tables

### Data table

Dimensions, then measures, in the declared order. Click a column header to sort, click a row to filter the other components (`Ctrl` / `Cmd` + click to select several rows).

=== "Result"
    <data-table
      table="orders"
      by="country"
      measures="sum(revenue) as Revenue, count(*) as Orders, round(avg(revenue), 2) as Average"
      formats="Revenue:eur, Orders:int, Average:eur"
      sort-by="Revenue desc">
    </data-table>

=== "HTML"
    ``` html
    <data-table
      table="orders"
      by="country"
      measures="sum(revenue) as Revenue, count(*) as Orders, round(avg(revenue), 2) as Average"
      formats="Revenue:eur, Orders:int, Average:eur"
      sort-by="Revenue desc">
    </data-table>
    ```

`formats` also draws the cells: a `bar`, a `heatmap` or a `delta`. Below, with a total row (`totals`), a `search` box and pages of eight rows (`page-size`). "Web vs Store" compares the revenue of the web shop with the revenue of the stores: −25 % means the web sells a quarter less.

=== "Result"
    <data-table
      table="orders"
      by="country, category"
      measures="sum(revenue) as Revenue, sum(revenue) / sum(quantity) as Price, sum(case when channel = 'Web' then revenue end) / sum(case when channel = 'Store' then revenue end) - 1 as Web_vs_Store"
      formats="Revenue:eur:bar, Price:eur:heatmap, Web_vs_Store:pct:delta"
      totals search page-size="8"
      sort-by="Revenue desc" max-height="420px">
    </data-table>

=== "HTML"
    ``` html
    <data-table
      table="orders"
      by="country, category"
      measures="sum(revenue) as Revenue, sum(revenue) / sum(quantity) as Price, sum(case when channel = 'Web' then revenue end) / sum(case when channel = 'Store' then revenue end) - 1 as Web_vs_Store"
      formats="Revenue:eur:bar, Price:eur:heatmap, Web_vs_Store:pct:delta"
      totals search page-size="8"
      sort-by="Revenue desc" max-height="420px">
    </data-table>
    ```

??? info "Attributes of a data table"
    | Attribute | |
    |---|---|
    | `by` | One or several dimensions: `by="country, channel"`. A click on a row filters on the first. |
    | `measures` | Several measures. Commas inside parentheses do not split: `round(avg(revenue), 2)` is one measure. |
    | `attributes` | Columns that describe a dimension, shown after the dimensions: `attributes="city, manager"`. |
    | `formats` | A format per column: `formats="Revenue:eur, Orders:int"`. After the format, or instead of it, how to draw the cells of the column: `bar`, `heatmap` or `delta`, as in `formats="Revenue:eur:bar"`. See below. |
    | `max-height` | The height from which the table scrolls, under a fixed header: `max-height="400px"`. |
    | `totals` | A total row at the bottom, which stays visible when the table scrolls. The engine computes it with a second query, so the total of a rate is the rate of the whole (the price of the whole is not the sum of the prices), and rows cut by `limit` are counted. It follows the filters of the page as the rows do. There is no total row when a measure of a `table="..."` table is not an aggregate, and when the total query fails. |
    | `search` | A search box above the table. It filters the rows already loaded, on the text of every cell as displayed, ignoring case and accents; several words must all be found. The text is local to the table: it does not filter the page. When `limit` cut the result, a line under the table says how many rows the search covers. |
    | `page-size` | Shows the rows by pages of this size, with previous and next buttons and "1–20 of 143": `page-size="20"`. The pages are made in the browser from the rows loaded: `limit` still bounds what is asked. Sorting on a header goes back to the first page, and the total row stays on every page. |
    | `compare` | With named measures: a column named "Δ" next to each measure, its variation versus the comparison period, signed and colored as a `delta` column. The total row has it too. |

??? info "Cell formats"
    After the number format of a column in `formats`:

    | Cell format | |
    |---|---|
    | `bar` | A bar behind the number: `formats="Revenue:eur:bar"`. The length of a bar is its value over the largest absolute value of the column. With negative values, the bars start from a line in the center and the negative ones go left. |
    | `heatmap` | The cell is shaded, from nothing for the smallest value of the column to the primary color for the largest: `formats="Price:eur:heatmap"`. |
    | `delta` | A variation: `formats="Web_vs_Store:pct:delta"`. The value is written with its sign, in green when positive and in red when negative, as the badge of a score card. |

    One cell format per column. The number format may be left out (`Price:heatmap`), and the order of the two words does not matter. Bars and shades are measured on the rows loaded, never on the total row, and use the colors of the [theme](guides/customization.md).

## Filters

Filters apply to the whole page: every component asks again with the new selection.

### Period

Quick presets and two dates. It applies to the tables that declare a `date-column`, or is sent to your server.

=== "Result"
    <date-range-filter presets="all,30d,90d,365d,ytd" max="2026-11-30"></date-range-filter>

=== "HTML"
    ``` html
    <date-range-filter presets="all,30d,90d,365d,ytd" max="2026-11-30"></date-range-filter>
    ```

??? info "Attributes of the period"
    | Attribute | |
    |---|---|
    | `presets` | Among `all`, `7d`, `30d`, `90d`, `365d` (any number of days), `mtd` and `ytd`. |
    | `max` | The last day of the presets, when it is not today: the last day of your data. |
    | `default` | The period at start: a preset (`default="90d"`) or two dates (`default="2026-06-01, 2026-11-29"`). |

### Dimension filter

A filter on one dimension: buttons (`type="segmented"`), a list (`type="select"`, with `multiple` for several values) or a checkbox (`type="toggle"`).

=== "Result"
    <ui-filter dimension="channel" type="segmented" options="Web:Online, Store:In store, Marketplace" label="Channel"></ui-filter>

    <ui-filter dimension="category" type="select" table="orders" label="Category"></ui-filter>

    <ui-filter dimension="country" type="select" table="orders" label="Countries" multiple></ui-filter>

    <ui-filter dimension="customer_type" value="Returning" type="toggle" label="Returning customers only"></ui-filter>

=== "HTML"
    ``` html
    <ui-filter dimension="channel" type="segmented" options="Web:Online, Store:In store, Marketplace" label="Channel"></ui-filter>
    <ui-filter dimension="category" type="select" table="orders" label="Category"></ui-filter>
    <ui-filter dimension="country" type="select" table="orders" label="Countries" multiple></ui-filter>
    <ui-filter dimension="customer_type" value="Returning" type="toggle" label="Returning customers only"></ui-filter>
    ```

??? info "Attributes of a dimension filter"
    | Attribute | |
    |---|---|
    | `dimension` | The dimension to filter on. |
    | `type` | `select` (default), `segmented` (buttons) or `toggle` (a checkbox). |
    | `options` | The choices: `options="Web, Store"`, or with labels `options="web:Online, store:In store"`. Without it, the values are read from the data: from `table`, or asked to your server. |
    | `table` | Where to read the values, with SQL expressions. |
    | `label` | The text before the control. `label=""` for none. |
    | `multiple` | A select that takes several values. |
    | `value` | For a toggle on a dimension: the value it filters on. |
    | `default` | The selection at start: `default="Web"`, `default="Web, Store"`. |

### Option of the page

With `option` instead of `dimension`, the control sets an option of the page rather than a filter. Two options are known to the components, and you can add your own:

``` html
<!-- Drives every component written with `granularity` and no value -->
<ui-filter option="date_granularity" type="segmented" options="week:Week, month:Month" default="month"></ui-filter>

<!-- Drives every component written with `compare` and no value -->
<ui-filter
  option="period_comparison_method"
  type="segmented"
  options="prev_period:vs previous period, yoy:vs last year"
  default="yoy">
</ui-filter>

<!-- A switch of your own, read by your server -->
<ui-filter option="exclude_discounts" type="toggle" label="Exclude discounted orders"></ui-filter>
```

How your server reads an option of your own: [Your own parameters](guides/query-engine.md#your-own-parameters).

### Selection in the address

With `<url-state>`, the filters, the period and the options live in the address of the page. A viewer filters, copies the address and sends it: the link opens the same view. A reload keeps the view too. It changes the address, so it is not live on this page.

``` html
<url-state></url-state>
```

```
/dashboard?f.region=North&f.channel=Web&f.channel=Store&from=2026-01-01&to=2026-03-31&o.date_granularity=month
```

??? info "Attributes and rules of the address"
    | Attribute | |
    |---|---|
    | `prefix` | For several dashboards in one page: `prefix="sales"` gives `?sales.f.region=North`. |
    | `mode` | `mode="hash"` uses the fragment (`#f.region=North`) instead of the query string, for a site whose server refuses parameters it does not know. |

    - A filter is `f.<dimension>=<value>`, repeated for several values. The period is `from` and `to`. An option is `o.<name>=<value>`.
    - A value is a text. A number or a boolean is written `json:2026`, `json:true`.
    - The element shows nothing, and its place in the page does not matter: the dashboard reads the address when it starts, before the filters and the first queries. The address wins over the `default` of a filter. A filter that has a `default` and is not in the address starts from its default: a link cannot say "no filter" for it.
    - Each change rewrites the address in place: no reload, no new entry in the history of the browser. The other parameters of the address are kept.
    - The address holds two dates, not a preset. "Last 30 days" opened a month later shows the dates of the day the link was made, and the period control shows "Custom".
    - The sort order of a table and other choices made inside one component are not in the address.

    The address is written by anyone. It only sets what a click sets, within limits (100 filters, 1000 values per filter, 256 characters per value; what does not fit is ignored), and every query still goes through the checks of your server.

    In a [sandbox](guides/sandbox.md#the-selection-in-the-address) the frame cannot read the address: the tag does nothing there, and the Host uses `readUrlState` and `writeUrlState`.

## Data sources

Invisible elements that say where the data comes from. A page has either `<source-table>` and `<source-view>` elements, or one `<source-api>`. A dashboard in a [sandbox](guides/sandbox.md) has none: its Host answers.

### Source table

Loads a file, or records given by a script, into the database of the browser: the [static page setup](guides/static-page.md). The `orders` table of this page is one, [at the top](#components).

``` html
<source-table name="orders" url="orders.parquet" columns="*, revenue - cost as margin" date-column="date"></source-table>
```

??? info "Attributes of a source table"
    | Attribute | |
    |---|---|
    | `name` | The name components use in `table="..."`. |
    | `url` | A Parquet, CSV or JSON file, or an API that returns JSON. |
    | `columns` | The columns to keep or compute, as in a SQL `select`. `*` by default. |
    | `date-column` | The column the period of the page applies to. |
    | `format` | `parquet`, `csv`, `tsv` or `json`, when the address does not end with it. |

    Without `url`: set `element.data = records`, then call `element.load(true)`. It emits `data-loaded` when its data is ready.

### Source view

A SQL query over the tables of the page, used as a table. It takes `name` and `date-column` as above. A script reads it with `window.dashboard.query('top_days')`.

``` html
<source-view name="top_days">
  select date, sum(revenue) as revenue from orders group by 1 order by 2 desc limit 5
</source-view>
```

### Source API

Sends the queries of the page to your server, one `POST` per render: the [backend setup](guides/backend.md). The components then use named measures.

``` html
<source-api url="/api/queries" body='{"workspace": "emea"}'></source-api>
```

??? info "Attributes of a source API"
    | Attribute | |
    |---|---|
    | `url` | Where the queries go, relative to the page. |
    | `body` | A JSON object added to every request. |
    | `credentials` | `same-origin` (default) or `include`, for an API on another site. |

    Its `headers` and `body` properties take an object or a function: see [Who is looking](guides/backend.md#who-is-looking).

## Explore a table

Three components to look at a dataset before building its dashboard.

### Bar chart grid

One small chart per dimension, all filtering each other. Without `by`, every text column of the table gets its chart. `time-by` adds line charts above the bars, one per value: a date column with SQL expressions (`time-by="month"` below), a granularity with named measures.

=== "Result"
    <bar-chart-grid
      table="orders"
      measure="count(*)"
      by="country, channel, category, customer_type"
      time-by="month"
      limit="6"
      horizontal>
    </bar-chart-grid>

=== "HTML"
    ``` html
    <bar-chart-grid
      table="orders"
      measure="count(*)"
      by="country, channel, category, customer_type"
      time-by="month"
      limit="6"
      horizontal>
    </bar-chart-grid>
    ```

With SQL expressions, each chart shows shares of the total, and the tool at its top right breaks the other charts down by its dimension.

### Tables and columns

In a static page, `<tables-list-chart>` lists the tables of the page and `<table-description-chart>` the columns of one:

=== "Result"
    <tables-list-chart></tables-list-chart>

    <table-description-chart table="orders"></table-description-chart>

=== "HTML"
    ``` html
    <tables-list-chart></tables-list-chart>

    <table-description-chart table="orders"></table-description-chart>
    ```

## Attributes of every component

Shared by charts, key figures and tables. An alias gives the displayed name of an expression: `measure="sum(revenue) as Revenue"`.

??? info "Shared attributes"
    | Attribute | | SQL expressions | Named measures |
    |---|---|:-:|:-:|
    | `table` | The table to query: a `<source-table>` or `<source-view>` of the page, or a table your Host exposes. Its presence selects SQL expressions. | ✓ | |
    | `measure` | What to compute: one measure. | ✓ | ✓ |
    | `measures` | Instead of `measure`: several, separated by commas. The columns of a `<data-table>`, the [series](#several-measures) of a bar, line or area chart. | ✓ | ✓ |
    | `by` | The dimension to split by. Clicking one of its values filters the other components. | ✓ | ✓ |
    | `breakdown-by` | A second dimension: one series per value. | ✓ | ✓ |
    | `sort-by` | A measure or a dimension, with an optional direction: `sort-by="sum(revenue) desc"`. Also written `order_by`. | ✓ | ✓ |
    | `limit` | The number of rows. | ✓ | ✓ |
    | `format` | `eur`, `pct`, `int` or `dec`: see [number formats](guides/customization.md#number-formats). With named measures, your server can give it. | ✓ | ✓ |
    | `title` | A title above the component. | ✓ | ✓ |
    | `download` | A download button on the component: see [Download](#download). | ✓ | ✓ |
    | `where` | A SQL condition for this component only. Static page only. | ✓ | |
    | `date-column` | The column the period applies to, when it is not the one of the table. | ✓ | |
    | `breakdown-limit` | With `breakdown-by`: how many series to keep, the biggest first (6). | ✓ | |
    | `granularity` | A time series: `day`, `week`, `month`, `quarter` or `year`, with no `by`. | | ✓ |
    | `compare` | A comparison with another period: `yoy`, `mom` or `prev_period`. With `table`: on a [score card](#score-card) only. | | ✓ |
    | `attributes` | Columns that describe a dimension, for a table: `attributes="city, manager"`. | ✓ | ✓ |
    | `param-*` | Anything else your server understands: `param-scope="like_for_like"`. | ✓ | ✓ |

    An attribute changed after the first render, by a script or a framework, is followed: the component asks again if its query changed, and draws again otherwise.

    `granularity` and `compare` written without a value follow the page: a `<ui-filter option="date_granularity">` or `<ui-filter option="period_comparison_method">` then drives every component at once.

### Download

`download` adds a small button at the top right of a chart, a key figure or a table, shown when the pointer is over it. `download` alone offers every format the component has; `download="csv"` that one only, `download="csv, xlsx"` those two.

=== "Result"
    <div class="grid" markdown>

    <bar-chart title="Revenue by country" table="orders" measure="sum(revenue) as Revenue" by="country" format="eur" height="260px" download></bar-chart>

    <data-table title="Orders by channel" table="orders" by="channel" measures="count(*) as Orders" formats="Orders:int" download="csv"></data-table>

    </div>

=== "HTML"
    ``` html
    <bar-chart title="Revenue by country" table="orders" measure="sum(revenue) as Revenue" by="country" format="eur" height="260px" download></bar-chart>

    <data-table title="Orders by channel" table="orders" by="channel" measures="count(*) as Orders" formats="Orders:int" download="csv"></data-table>
    ```

??? info "What the button saves"
    The button shows when the pointer is over the component, or when it has the focus. It saves what the component shows:

    - `csv`, for all: the rows of the last answer, so at most `limit` rows, with no new query. The columns are in the order the component shows them, under the same names. Values are raw (`1234.5`, not `€1,235`), so a spreadsheet reads numbers as numbers. A text that a spreadsheet would run as a formula (`=1+1`) gets a leading apostrophe;
    - `xlsx`, for all: the same rows as an Excel sheet, which LibreOffice and Google Sheets open too. Numbers are numbers with the format of their column (`eur`, `pct`, `int`, `dec`, or the spreadsheet pattern of a key figure), `YYYY-MM-DD` values are dates, the header row is bold and stays in view. A cell is never a formula: `=1+1` is a text;
    - `png`, for charts: the image of the chart, on the background of the theme.

    With one format the button downloads at once; with several it opens a menu. The file is named after the `title` of the component, or its measure.

    There is no button while the component is loading, empty or in error. In a [sandbox](guides/sandbox.md) there is one only when the Host accepts downloads: the `downloads` option of [`embedDashboard`](guides/api.md#options).

## Print

A dashboard prints as it is, with nothing to write: `Ctrl` + `P`, or "Save as PDF" in the print dialog for a PDF.

- **Charts** are drawn again as vector drawings at the width of the sheet: sharp at any size.
- **Tables** print every row they loaded, out of their scroll box, without the search box and the page buttons. Their header repeats on each sheet. `limit` still bounds what was asked.
- **Filters** print as a line of text: "Region: North, South", "Period: Jan 1, 2026 – Mar 31, 2026".
- **Download buttons** do not print. A component is kept whole on a sheet when it fits.
- **Colours** are those of the light theme, even when the page is dark: a browser drops the backgrounds, and light text would not show.

Three classes place the rest of the page:

| Class | On paper |
|---|---|
| `page-break` | The element starts a new sheet. |
| `print-only` | Shown on paper only: a date, a source, a note. |
| `no-print` | Not printed: your own buttons, a menu. |

``` html
<data-table by="store" measures="revenue, margin_rate" download="csv, xlsx"></data-table>
<div class="print-only">Figures as of the date printed below.</div>
<section class="page-break">...</section>
```

A layout of its own for paper (landscape, margins) goes in your CSS, with `@page` and `@media print`. A [custom chart](guides/custom-charts.md) prints as its canvas. A sandboxed dashboard prints from a button of its Host: see [Print a dashboard](guides/sandbox.md#print-a-dashboard).

## What every component does

- **It waits.** A grey placeholder is shown until the first answer, and the content is dimmed while a new one loads.
- **It says when there is nothing**: "No data" for an empty answer.
- **It shows its error**: an unknown table or measure, a refused query. The text comes from the database or from your server, and it is what to give back to a model that wrote the dashboard.
- **It filters the page**: a click on a value of its `by` dimension selects it, `Ctrl` / `Cmd` + click adds to the selection, a second click or a click on the background removes it. The clicked component keeps showing every value, with the selection highlighted.
- **It follows the theme** of the page: see [Theme, formats, language](guides/customization.md).

When no component fits, write the chart yourself: [Custom charts and scripts](guides/custom-charts.md).

<script type="module" src="../src/bi-components.js"></script>
