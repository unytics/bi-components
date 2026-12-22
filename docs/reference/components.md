# Components

Every tag, with its attributes. The tags are the same in the three [setups](../guides/index.md); one script makes them work:

``` html
<script src="https://unytics.io/bi-components/dist/bi-components.js" defer></script>
```

| | Tags |
|---|---|
| [Charts](#charts) | `<bar-chart>` `<line-chart>` `<area-chart>` `<pie-chart>` `<doughnut-chart>` `<scatter-chart>` `<histogram-chart>` `<heatmap-chart>` `<funnel-chart>` `<waterfall-chart>` |
| [Key figures](#key-figures) | `<score-card>` `<bi-value>` |
| [Tables](#tables) | `<data-table>` `<leaderboard-table>` `<period-table>` |
| [Filters](#filters) | `<period-filter>` `<value-filter>` `<option-filter>` `<active-filters>` `<url-state>` |
| [Text](#text) | `<bi-markdown>` |
| [Layout](#layout) | `<bi-row>` `<tab-group>` |
| [Rows of the page](#static-data) | `<static-data>` |
| [Data sources](#data-sources) | `<source-table>` `<source-view>` `<source-api>` `<source-cube>` `<source-supabase>` |
| [Explore a table](#explore-a-table) | `<measures-explorer>` `<bar-chart-grid>` `<tables-list>` `<table-columns>` |
| [Outputs](#outputs) | `<output-email>` `<output-teams>` `<output-slack>` `<output-google-chat>` `<output-xlsx>` `<output-png>` |
| Yours | Tags of your own prefix, next to these: [Add your own components](../guides/own-components.md) |

The examples of this page are live. They form one dashboard, a page on a [CSV file](../guides/on-a-file.md) of orders: click a bar, a slice or a row and everything else on the page is filtered. Each example has its HTML in the next tab, and the reference of each tag is in the boxes that open on a click.

<source-table
  name="orders"
  url="../../examples/data/orders.csv"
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

With `table`, `measure` and `by` are SQL expressions: `<bar-chart table="orders" measure="sum(revenue)" by="country">`. Without `table`, they are names of measures and dimensions: `<bar-chart measure="revenue" by="country">`, answered by your engine, or in a static page by a [file of measures](../guides/measures-and-sql.md) next to the data. The two work on a file as on an API: see [Measures and SQL](../guides/measures-and-sql.md). The examples below use SQL expressions; the [dashboard on a FastAPI backend](../examples/fastapi-direct.md) and the [home page](../index.md) use named measures.

The attributes every component shares (`measure`, `by`, `sort-by`, `limit`, `format`...) are at the [end of the page](#attributes-of-every-component).

## Charts

??? info "Attributes of bar, line and area charts"
    Charts take `height` (`400px` by default). Without `sort-by`, a chart follows its dimension (time, then A to Z); horizontal bars and pies show the biggest values first.

    | Attribute | |
    |---|---|
    | `measure` | Several measures, one series each: `measure="revenue, gross_margin"`. See [several measures](#several-measures). |
    | `time` | A time series: the measure per `day`, `week`, `month`, `quarter` or `year`, without `by`. With `table`, on the date column of the chart or of its `<source-table>`. Alone, it follows the option `date_granularity` of the page. |
    | `breakdown-by` | One measure, one series per value of a second dimension. |
    | `repeat-by` | One measure, one small chart per value of a second dimension, with the same axes. See [small multiples](#small-multiples). |
    | `stacked` | The series are added up. `stacked="percent"`: each bar or point adds up to 100 %. |
    | `format` | One format for every measure, `format="eur"`, or one per measure, with how it is drawn: `format="revenue:eur, margin_rate:pct:line:right"`. `line`: drawn as a line over the bars (`<bar-chart>`). `right`: on a second value axis, on the right. |
    | `horizontal` | `<bar-chart>` only: horizontal bars, a ranking with the biggest values first. |
    | `reference` | A dashed line across the chart, at a value with an optional label: `reference="100000:Target"`. Several: `reference="80000:Minimum, 100000:Target"`. Without a label, the value is written. A range draws a band: `reference="80000..100000:Target zone"`. |
    | `annotations` | Texts on the label axis: `annotations="2026-10-05..2026-10-18:Autumn sale, 2026-11-09:Launch"`. See [settings of a chart](#settings-of-a-chart). |
    | `axis` | Bounds and scale of the value axis: `axis="0..120000"`, `axis="log"`, and for the right axis `axis="0..150000, right 0..1"`. |
    | `colors` | A color per series: `colors="Web:#2563eb, Store:#f59e0b"`, or the palette of the chart: `colors="#2563eb, #f59e0b"`. Also on pies. |
    | `tooltip` | Measures shown in the tooltip, not drawn: `tooltip="orders, avg_basket"`. Also on pies. |
    | `labels` | The values on the marks: `labels`, `labels="last"` (lines), `labels="total"` (stacks). See [settings of a chart](#settings-of-a-chart). |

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

`reference` draws a target, with its label after a colon. The axis goes as far as the line when the bars do not reach it:

=== "Result"
    <bar-chart
      table="orders"
      measure="sum(revenue)"
      by="country"
      reference="300000:Target"
      format="eur"
      height="260px">
    </bar-chart>

=== "HTML"
    ``` html
    <bar-chart
      table="orders"
      measure="sum(revenue)"
      by="country"
      reference="300000:Target"
      format="eur"
      height="260px">
    </bar-chart>
    ```

### Several measures

`measure` with several measures draws one series per measure, named by its alias. `format` gives each its format and how it is drawn: on a `<bar-chart>`, `line` draws it as a line over the bars, and `right` gives it its own axis. Here an amount and a rate:

=== "Result"
    <bar-chart
      table="orders"
      measure="sum(revenue) as Revenue, sum(case when channel = 'Web' then revenue else 0 end) / sum(revenue) as Web_share"
      by="month"
      format="Revenue:eur, Web_share:pct:line:right"
      height="300px">
    </bar-chart>

=== "HTML"
    ``` html
    <bar-chart
      table="orders"
      measure="sum(revenue) as Revenue, sum(case when channel = 'Web' then revenue else 0 end) / sum(revenue) as Web_share"
      by="month"
      format="Revenue:eur, Web_share:pct:line:right"
      height="300px">
    </bar-chart>
    ```

??? note "Rules of several measures"
    - A measure is named in `format` by its alias (`Web_share`). Name an SQL expression with `as` before giving it a format: `format` reads `:` as a separator, and an expression may hold one (`x::int`).
    - Each axis takes the format of its first measure, and the tooltip shows each value in the format of its measure.
    - Several measures and `breakdown-by` do not go together: the chart says so. Keep several measures, or one measure and `breakdown-by`.
    - With several measures, `compare` draws no comparison period: the legend would be unreadable.
    - Horizontal bars are sorted on the first measure. Clicking a bar or a point filters on the value of `by`, whichever series it belongs to.
    - A pie shows one measure: `measure` with several names is refused on `<pie-chart>` and `<doughnut-chart>`.

### Settings of a chart

Each setting is one attribute, on `<bar-chart>`, `<line-chart>` and `<area-chart>`. A value the chart cannot read is an error shown in the chart, before any query.

`labels` writes the values on the marks, in the format of their measure. `labels="total"` writes the total of each stack above it; `labels="last"` writes the name and the last value at the end of each line, instead of a legend:

=== "Result"
    <div class="grid" markdown>

    <bar-chart table="orders" measure="sum(revenue)" by="country" breakdown-by="channel" format="eur" height="280px" stacked labels="total"></bar-chart>

    <line-chart table="orders" measure="sum(revenue)" time="quarter" breakdown-by="channel" format="eur" height="280px" labels="last"></line-chart>

    </div>

=== "HTML"
    ``` html
    <bar-chart table="orders" measure="sum(revenue)" by="country" breakdown-by="channel" format="eur" height="280px" stacked labels="total"></bar-chart>

    <line-chart table="orders" measure="sum(revenue)" time="quarter" breakdown-by="channel" format="eur" height="280px" labels="last"></line-chart>
    ```

`axis` sets the bounds of the value axis, `axis="0..120000"` or `axis="..1"` (a maximum only), and `axis="log"` a logarithmic scale. A second group starting with `right` is for the right axis:

=== "Result"
    <div class="grid" markdown>

    <line-chart table="orders" measure="sum(revenue) as Revenue, avg(quantity) as Quantity" time="month" format="Revenue:eur, Quantity:dec:right" axis="0.., right 0..5" height="280px"></line-chart>

    <bar-chart table="orders" measure="sum(revenue)" by="category" format="eur" axis="log" height="280px" horizontal></bar-chart>

    </div>

=== "HTML"
    ``` html
    <line-chart table="orders" measure="sum(revenue) as Revenue, avg(quantity) as Quantity" time="month" format="Revenue:eur, Quantity:dec:right" axis="0.., right 0..5" height="280px"></line-chart>

    <bar-chart table="orders" measure="sum(revenue)" by="category" format="eur" axis="log" height="280px" horizontal></bar-chart>
    ```

`colors` gives a series its color, by the name of a measure, a value of `breakdown-by` or a slice of a pie. Without names, it is the palette of the chart, in order:

=== "Result"
    <div class="grid" markdown>

    <bar-chart table="orders" measure="sum(revenue)" by="country" breakdown-by="channel" format="eur" height="280px" stacked colors="Web:#2563eb, Store:#f59e0b, Marketplace:var(--bic-success)"></bar-chart>

    <doughnut-chart table="orders" measure="sum(revenue)" by="category" format="eur" height="280px" colors="#0f766e, #14b8a6, #5eead4, #ccfbf1" labels></doughnut-chart>

    </div>

=== "HTML"
    ``` html
    <bar-chart table="orders" measure="sum(revenue)" by="country" breakdown-by="channel" format="eur" height="280px" stacked colors="Web:#2563eb, Store:#f59e0b, Marketplace:var(--bic-success)"></bar-chart>

    <doughnut-chart table="orders" measure="sum(revenue)" by="category" format="eur" height="280px" colors="#0f766e, #14b8a6, #5eead4, #ccfbf1" labels></doughnut-chart>
    ```

`reference` with a range draws a band on the value axis. `annotations` writes texts on the label axis: a dashed line at a date or a label, a band over a period:

=== "Result"
    <line-chart
      table="orders"
      measure="sum(revenue)"
      time="week"
      format="eur"
      reference="12000..16000:Target zone"
      annotations="2026-10-05..2026-10-18:Autumn sale, 2026-11-09:Launch"
      height="300px">
    </line-chart>

=== "HTML"
    ``` html
    <line-chart
      table="orders"
      measure="sum(revenue)"
      time="week"
      format="eur"
      reference="12000..16000:Target zone"
      annotations="2026-10-05..2026-10-18:Autumn sale, 2026-11-09:Launch"
      height="300px">
    </line-chart>
    ```

`tooltip` adds measures to the tooltip without drawing them. They come in the same query, and in the CSV of `download`:

=== "Result"
    <bar-chart
      table="orders"
      measure="sum(revenue) as Revenue"
      by="country"
      tooltip="count(*) as Orders, avg(revenue) as Basket"
      format="Revenue:eur, Orders:int, Basket:eur"
      height="280px">
    </bar-chart>

=== "HTML"
    ``` html
    <bar-chart
      table="orders"
      measure="sum(revenue) as Revenue"
      by="country"
      tooltip="count(*) as Orders, avg(revenue) as Basket"
      format="Revenue:eur, Orders:int, Basket:eur"
      height="280px">
    </bar-chart>
    ```

??? note "Rules of the settings"
    - `labels` alone: above a bar, right of a horizontal bar, inside a stacked one. Above 60 labels on the axis, one value in two is written. On a pie, the value and the share of each slice.
    - `labels="last"` is for lines and areas; `labels="total"` needs `stacked`.
    - A bound written in `axis` wins over the room a chart makes for a `reference` line. The label axis has no bounds: its period is set by the filters.
    - `axis="log"` cannot draw a value at or below zero: the chart names the measure. It is refused with `stacked="percent"`.
    - In `annotations`, a place is a date on a time axis (any day between the first and the last point), a label on a category axis (`annotations="Paris:Flagship"`). A place the axis does not show, because the filters removed it, is skipped. A text with a comma goes between quotes: `annotations="2026-06-12:'Launch, v2'"`.
    - `tooltip` is refused with `breakdown-by`: the query of a breakdown carries one measure. `format` may name a measure of `tooltip`. On a pie, the tooltip of a slice lists them too.
    - A color in `colors` is `#rgb`, `#rrggbb`, a CSS color name or `var(--name)`, which follows the theme. Anything else is an error. A name with a comma goes between quotes: `colors="'Paris, FR':#2563eb"`. Series not named keep the palette; the comparison period stays dashed and the values not selected stay faded.

### Line chart

A trend. `time="month"` gives the measure per month: with `table`, on the date column of the table (`date-column` of the chart or of its `<source-table>`). A dimension holding dates (`2026-03-15`, or a day and its time) gets a time axis too; a row without a date is left out of it. With `breakdown-by`, one line per value; with several measures, one line per measure.

=== "Result"
    <div class="grid" markdown>

    <line-chart table="orders" measure="sum(revenue)" time="month" breakdown-by="category" format="eur" height="280px"></line-chart>

    <line-chart table="orders" measure="sum(revenue) as Revenue, sum(case when channel = 'Web' then revenue end) as Web" by="month" format="eur" height="280px"></line-chart>

    </div>

=== "HTML"
    ``` html
    <line-chart table="orders" measure="sum(revenue)" time="month" breakdown-by="category" format="eur" height="280px"></line-chart>

    <line-chart table="orders" measure="sum(revenue) as Revenue, sum(case when channel = 'Web' then revenue end) as Web" by="month" format="eur" height="280px"></line-chart>
    ```

A `title`, a `where` for this chart only, a `reference`, and `breakdown-limit` to keep the biggest series:

=== "Result"
    <div class="grid" markdown>

    <line-chart title="Web revenue" table="orders" measure="sum(revenue)" by="month" where="channel = 'Web'" reference="20000:Target" format="eur" height="260px"></line-chart>

    <line-chart title="The 2 biggest countries" table="orders" measure="sum(revenue)" by="month" breakdown-by="country" breakdown-limit="2" format="eur" height="260px"></line-chart>

    </div>

=== "HTML"
    ``` html
    <line-chart title="Web revenue" table="orders" measure="sum(revenue)" by="month" where="channel = 'Web'" reference="20000:Target" format="eur" height="260px"></line-chart>

    <line-chart title="The 2 biggest countries" table="orders" measure="sum(revenue)" by="month" breakdown-by="country" breakdown-limit="2" format="eur" height="260px"></line-chart>
    ```

With named measures, `time` sends the grain to your server, and `compare` draws the other period as a dashed line (with one measure):

``` html
<line-chart measure="revenue" time="month" compare="year"></line-chart>

<line-chart measure="revenue, gross_margin" time="month"></line-chart>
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

### Small multiples

`repeat-by` draws one small chart per value of a dimension, in a grid that wraps with the width of the page. Every panel has the same labels and the same value axis, so the panels compare at a glance. It works on bar, line and area charts.

=== "Result"
    <line-chart table="orders" measure="sum(revenue) as Revenue" time="month" repeat-by="country" format="eur" height="180px"></line-chart>

    <bar-chart table="orders" measure="sum(revenue) as Revenue" by="channel" repeat-by="country" format="eur" height="180px" horizontal></bar-chart>

=== "HTML"
    ``` html
    <line-chart table="orders" measure="sum(revenue) as Revenue" time="month" repeat-by="country" format="eur" height="180px"></line-chart>

    <bar-chart table="orders" measure="sum(revenue) as Revenue" by="channel" repeat-by="country" format="eur" height="180px" horizontal></bar-chart>
    ```

- One query for all the panels: the query of `breakdown-by`. With `table`, the engine keeps the 12 values with the largest measure (`breakdown-limit` changes it). Without, the chart keeps 12 and writes "12 of 30" under the grid.
- The panels are in ascending order of their value. `height` is the height of one panel (`200px`).
- The tooltip of one label shows on every panel. A click on a bar or a point filters on `by`, as on any chart. A filter on the repeated dimension applies: one region selected, one panel.
- One measure, and no `breakdown-by`: the chart says so otherwise. The PNG download holds every panel.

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

### Scatter chart

One point per value of `by`, placed by two measures: `measure="x, y"`. `size` is a third measure, the area of each point. `color` is a column that describes `by` (the region of a store, the category of a product): one color per value, with a legend. A click on a point filters on its value of `by`.

Below, one point per country and category: how many orders (X), what an order brings on average (Y), and the revenue (the size of the point). The categories make bands of price; within each band, a country with more orders stands further right.

=== "Result"
    <scatter-chart
      table="orders"
      by="country || ' · ' || category as segment"
      measure="count(*) as orders, avg(revenue) as average_order"
      size="sum(revenue) as revenue"
      color="category"
      format="average_order:eur, revenue:eur"
      height="340px">
    </scatter-chart>

=== "HTML"
    ``` html
    <scatter-chart
      table="orders"
      by="country || ' · ' || category as segment"
      measure="count(*) as orders, avg(revenue) as average_order"
      size="sum(revenue) as revenue"
      color="category"
      format="average_order:eur, revenue:eur"
      height="340px">
    </scatter-chart>
    ```

The chart asks for 2000 points at most, the biggest on X first: `limit` and `sort-by` change both. When the answer reaches the limit, a line under the chart says so. With named measures, `color` is an attribute of the dimension of `by`:

``` html
<scatter-chart by="store" measure="revenue, margin_rate" size="orders" color="region"></scatter-chart>
```

### Histogram

How the values of a number spread: `by` is cut into bins of the same width, and each bar counts the rows of its bin (`count(*)` by default with `table`), or shows `measure`. The engine computes the bins: the browser never has the rows.

=== "Result"
    <div class="grid" markdown>

    <histogram-chart table="orders" by="revenue" bins="20" height="260px"></histogram-chart>

    <histogram-chart table="orders" by="revenue" measure="sum(quantity) as units" bin-width="250" height="260px"></histogram-chart>

    </div>

=== "HTML"
    ``` html
    <histogram-chart table="orders" by="revenue" bins="20" height="260px"></histogram-chart>

    <histogram-chart table="orders" by="revenue" measure="sum(quantity) as units" bin-width="250" height="260px"></histogram-chart>
    ```

`bin-width` gives the width. `bins` (with `table` only, 20 by default) asks for about this many bins: the chart first reads the smallest and the biggest value of `by`, with the filters of the page, then picks a round width (1, 2 or 5 times a power of ten). With named measures, `bin-width` and `measure` are required:

``` html
<histogram-chart by="basket_amount" measure="orders" bin-width="50"></histogram-chart>
```

The query carries `bins: { "basket_amount": 50 }`, and a server that computes them says so with `bin_width` on the column of `by` (see [the query engine guide](query-contract.md#a-histogram)). Without `bin_width` in the answer, the chart says the server does not compute bins, rather than draw one bar per value. A click on a bar filters the page on its bin, `{ "between": [start, end] }` on `by`, both ends included; the bar is highlighted, and a second click clears the filter.

### Heatmap

A measure for each pair of values of two dimensions, as shades from the background to the primary color: `by="weekday, hour"` puts the first on X and the second on Y. With one dimension and `time`, time is on X and the values of `by` on Y. The cells show their value when there are fewer than 200. A click filters on the first dimension.

=== "Result"
    <div class="grid" markdown>

    <heatmap-chart table="orders" by="country, category" measure="sum(revenue)" format="eur" height="260px"></heatmap-chart>

    <heatmap-chart table="orders" by="category" time="month" measure="count(*)" height="260px"></heatmap-chart>

    </div>

=== "HTML"
    ``` html
    <heatmap-chart table="orders" by="country, category" measure="sum(revenue)" format="eur" height="260px"></heatmap-chart>

    <heatmap-chart table="orders" by="category" time="month" measure="count(*)" height="260px"></heatmap-chart>
    ```

The labels of each axis go A to Z, or in the order of `sort-by`. Day names sort as text (Friday, Monday...): use a number that sorts, such as `dayofweek(date)`:

``` html
<heatmap-chart table="orders" by="dayofweek(date) as weekday, channel" measure="count(*)"></heatmap-chart>
```

### Funnel

The steps of a process, each with its value and its share of the first step; the tooltip adds the share of the step before. Two forms: several measures and no `by`, each measure a step in the order written; or one measure by a dimension, one step per value, the biggest first or in the order of `sort-by`. With `by`, a click on a step filters on it.

=== "Result"
    <div class="grid" markdown>

    <funnel-chart
      table="orders"
      measure="count(*) as orders, sum(case when quantity > 1 then 1 else 0 end) as several_items, sum(case when quantity > 2 then 1 else 0 end) as three_or_more"
      height="260px">
    </funnel-chart>

    <funnel-chart table="orders" by="channel" measure="count(*)" height="260px"></funnel-chart>

    </div>

=== "HTML"
    ``` html
    <funnel-chart
      table="orders"
      measure="count(*) as orders, sum(case when quantity > 1 then 1 else 0 end) as several_items, sum(case when quantity > 2 then 1 else 0 end) as three_or_more"
      height="260px">
    </funnel-chart>

    <funnel-chart table="orders" by="channel" measure="count(*)" height="260px"></funnel-chart>
    ```

With named measures: `<funnel-chart measure="visits, carts, orders">`, or `<funnel-chart by="step" measure="users" sort-by="step_order">` where `step_order` is a column that gives the order of the steps.

### Waterfall

A bridge: how a figure goes from one value to another. Two forms: several measures and no `by`, the first measure the start and the others changes, in the order written; or one measure by a dimension, one change per value, in the order of `by` or of `sort-by`. A change up is green, a change down red, the start and the total in the primary color. `total` adds a last bar with the sum: `total` alone names it "Total", `total="Margin"` names it. With `by`, a click on a bar filters on its value; the total filters nothing.

=== "Result"
    <div class="grid" markdown>

    <waterfall-chart
      table="orders"
      measure="sum(revenue) as revenue, -sum(revenue) * 0.55 as cost_of_goods, -sum(revenue) * 0.15 as marketing, -sum(quantity) * 4 as shipping"
      total="Margin"
      format="eur"
      height="260px">
    </waterfall-chart>

    <waterfall-chart table="orders" by="channel" measure="sum(revenue)" total format="eur" height="260px"></waterfall-chart>

    </div>

=== "HTML"
    ``` html
    <waterfall-chart
      table="orders"
      measure="sum(revenue) as revenue, -sum(revenue) * 0.55 as cost_of_goods, -sum(revenue) * 0.15 as marketing, -sum(quantity) * 4 as shipping"
      total="Margin"
      format="eur"
      height="260px">
    </waterfall-chart>

    <waterfall-chart table="orders" by="channel" measure="sum(revenue)" total format="eur" height="260px"></waterfall-chart>
    ```

With named measures: `<waterfall-chart measure="revenue_2025, price_effect, volume_effect, mix_effect" total="Revenue 2026">`, or `<waterfall-chart by="month" measure="net_new_customers" total>`.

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

`compare` adds a colored badge with the variation against the period before, `sparkline` a small line with the measure over time, `target` the progress to a number. Change the period: the badges follow. Choose `all` and they disappear: there is nothing to compare with.

=== "Result"
    <period-filter presets="all,30d,90d,365d,ytd" max="2026-11-30" default="90d"></period-filter>

    <div class="grid cards kpis" markdown>

    -   <score-card title="Revenue" table="orders" measure="sum(revenue)" format="eur" compare="previous" compare-label="vs previous period" sparkline="month"></score-card>

    -   <score-card title="Average order" table="orders" measure="avg(revenue)" format="eur" compare="previous" good="none" sparkline="month"></score-card>

    -   <score-card title="Orders" table="orders" measure="count(*)" format="int" target="5000:the goal"></score-card>

    </div>

=== "HTML"
    ``` html
    <period-filter presets="all,30d,90d,365d,ytd" max="2026-11-30" default="90d"></period-filter>

    <score-card title="Revenue" table="orders" measure="sum(revenue)" format="eur"
                compare="previous" compare-label="vs previous period" sparkline="month"></score-card>
    <score-card title="Average order" table="orders" measure="avg(revenue)" format="eur"
                compare="previous" good="none" sparkline="month"></score-card>
    <score-card title="Orders" table="orders" measure="count(*)" format="int" target="5000:the goal"></score-card>
    ```

With named measures the tags are shorter, and your server computes the comparison:

``` html
<score-card measure="revenue" compare="year" compare-label="vs last year" sparkline="month"></score-card>
<score-card measure="revenue" target="1200000:Budget"></score-card>
<score-card measure="churn_rate" compare="month" good="down"></score-card>
```

??? info "Attributes of a score card"
    | Attribute | |
    |---|---|
    | `compare` | `year` (one year earlier), `month` (one month earlier) or `previous` (the same number of days, just before). Alone, it follows the option `period_comparison_method` of the page. |
    | `compare-label` | A short text after the badge: `compare-label="vs last year"`. |
    | `variation` | How the badge reads: `ratio` ("+6.7%") or `absolute`, the difference in the unit of the measure ("+2.0 pts" for a `pct` measure, "+3" for a count). It wins over the `variation` of the column the server gives (ratio by default). With `table`, it is the only way to say it: `<score-card table="students" measure="avg(placed) as Placement rate" format="pct" compare="year" variation="absolute">`. Another value is an error of the validator: `variation is ratio or absolute, not "points"`. |
    | `good` | Which variation is green: `up` (default), `down` for a cost or a churn rate, `none` for a neutral badge. |
    | `sparkline` | The measure per `day`, `week`, `month`, `quarter` or `year`, for the selected period. Alone, it follows the option `date_granularity` of the page (`month`). With `table`, on the date column of the card or of its `<source-table>`. |
    | `target` | A number to reach: a thin progress bar and "82% of target" under the value. The bar is green from 100 %. A plain number: `1200000`, not `1,200,000`. Its name after a colon: `target="1200000:Budget"` gives "82% of Budget". |
    | `compact` | A big value shortened: €190.5K, the whole value in the tooltip. |
    | `delta` | The change in the unit of the measure before the badge: "+€5,951 +3.2%". |
    | `sets` | The card becomes a choice: a click writes its measure in the [view value](#view-values) of this name, `sets="measure"`, and the card whose measure it holds is marked. |
    | `selected` | Marks the card as the one chosen, without a view value. |
    | `sparkline-compare` | With `sparkline`, `compare` and named measures: the period compared too, dashed behind the line. |

    `format` also takes a spreadsheet pattern here: `format="#,##0.0"`. The measure may be named first, as in a chart: `format="revenue:eur"`. The [validator](validate.md) refuses another measure, and a format it cannot read (`euros`).

    Rules color the value, as in a [data table](#data-table): `good`, `bad` or `warn`, an operator and a number, after the format. `format="pct:bad<0.1:warn<0.2:good>=0.3"`: the first rule that matches gives its color. Only the words at the end that are rules are taken off, so a pattern with a colon (`h:mm`) stays whole. `<bi-value>` takes them too.

    With `table`, the card asks the same figure for the other period and computes the variation itself. It needs a selected period and a date column: `date-column` on the card or on its `<source-table>`. Without a period there is nothing to compare with, and the card shows no badge. A comparison or a sparkline that fails leaves the value in place.

### Value in a sentence

`<bi-value>` is the figure alone, to place in a sentence, a title, a list item or a [text](#text). It takes the attributes of a score card that make sense in a sentence: `format` (with spreadsheet patterns and rules), `compare`, `compare-label`, `good`, `variation`, and `show` for what it writes.

=== "Result"
    The shop took <strong><bi-value table="orders" measure="count(*)" format="int"></bi-value></strong> orders from <strong><bi-value table="orders" measure="count(distinct country)"></bi-value></strong> countries, for <strong><bi-value table="orders" measure="sum(quantity)" format="#,##0"></bi-value></strong> items.

    Revenue over the period: <bi-value table="orders" measure="sum(revenue)" format="eur" compare="previous" compare-label="vs previous period"></bi-value>; the average order moved by <bi-value table="orders" measure="avg(revenue)" format="eur" compare="previous" show="change"></bi-value>.

=== "HTML"
    ``` html
    The shop took <bi-value table="orders" measure="count(*)" format="int"></bi-value> orders
    from <bi-value table="orders" measure="count(distinct country)"></bi-value> countries,
    for <bi-value table="orders" measure="sum(quantity)" format="#,##0"></bi-value> items.

    Revenue over the period: <bi-value table="orders" measure="sum(revenue)" format="eur"
      compare="previous" compare-label="vs previous period"></bi-value>;
    the average order moved by <bi-value table="orders" measure="avg(revenue)" format="eur"
      compare="previous" show="change"></bi-value>.
    ```

??? info "Attributes of a value"
    | Attribute | |
    |---|---|
    | `show` | `value` (default without `compare`), `change` (the variation, then `compare-label`), `both` (default with `compare`: "€851,204 (+4.2% vs last year)") or `previous` (the value of the period compared). `change` and `previous` need `compare`. |
    | `compare`, `compare-label`, `good`, `variation` | As a [score card](#score-card). The change is green or red as its badge, with a sign, so it does not rely on color. |

    It reads `table` and SQL expressions in `measure` as every component, or a named measure. It has no `by`, `limit` nor `title`: one value. While it loads it shows "…", without a value "—", and an error as a dotted underline with the message in its title. A screen reader reads the value and its change in words ("up 4.2% compared with the previous period").

    `<bi-value>` replaced `<inline-value>`, removed: write `<bi-value>` where you wrote `<inline-value>`, with the same attributes.

## Tables

### Data table

Dimensions, then measures, in the declared order. Click a column header to sort, click a row to filter the other components (`Ctrl` / `Cmd` + click to select several rows).

=== "Result"
    <data-table
      table="orders"
      by="country"
      measure="sum(revenue) as Revenue, count(*) as Orders, round(avg(revenue), 2) as Average"
      format="Revenue:eur, Orders:int, Average:eur"
      sort-by="Revenue desc">
    </data-table>

=== "HTML"
    ``` html
    <data-table
      table="orders"
      by="country"
      measure="sum(revenue) as Revenue, count(*) as Orders, round(avg(revenue), 2) as Average"
      format="Revenue:eur, Orders:int, Average:eur"
      sort-by="Revenue desc">
    </data-table>
    ```

`format` also draws the cells: a `bar`, a `heatmap` or a `delta`. Below, with a total row (`totals`), a `search` box and pages of eight rows (`page-size`). "Web vs Store" compares the revenue of the web shop with the revenue of the stores: −25 % means the web sells a quarter less.

=== "Result"
    <data-table
      table="orders"
      by="country, category"
      measure="sum(revenue) as Revenue, sum(revenue) / sum(quantity) as Price, sum(case when channel = 'Web' then revenue end) / sum(case when channel = 'Store' then revenue end) - 1 as Web_vs_Store"
      format="Revenue:eur:bar, Price:eur:heatmap, Web_vs_Store:pct:delta"
      totals search page-size="8"
      sort-by="Revenue desc" max-height="420px">
    </data-table>

=== "HTML"
    ``` html
    <data-table
      table="orders"
      by="country, category"
      measure="sum(revenue) as Revenue, sum(revenue) / sum(quantity) as Price, sum(case when channel = 'Web' then revenue end) / sum(case when channel = 'Store' then revenue end) - 1 as Web_vs_Store"
      format="Revenue:eur:bar, Price:eur:heatmap, Web_vs_Store:pct:delta"
      totals search page-size="8"
      sort-by="Revenue desc" max-height="420px">
    </data-table>
    ```

??? info "Attributes of a data table"
    | Attribute | |
    |---|---|
    | `by` | One or several dimensions: `by="country, channel"`. A click on a row filters on the first. |
    | `measure` | Several measures, separated by commas. Commas inside parentheses do not split: `round(avg(revenue), 2)` is one measure. |
    | `attributes` | Columns that describe a dimension, shown after the dimensions: `attributes="city, manager"`. |
    | `format` | One format for every measure, `format="eur"`, or one per column: `format="Revenue:eur, Orders:int"`. After the format, or instead of it, how to draw the cells of the column: `bar`, `heatmap` or `delta`, as in `format="Revenue:eur:bar"`. See below. |
    | `max-height` | The height from which the table scrolls, under a fixed header: `max-height="400px"`. |
    | `totals` | A total row at the bottom, which stays visible when the table scrolls. The engine computes it with a second query, so the total of a rate is the rate of the whole (the price of the whole is not the sum of the prices), and rows cut by `limit` are counted. It follows the filters of the page as the rows do. There is no total row when a measure of a `table="..."` table is not an aggregate, and when the total query fails. |
    | `search` | A search box above the table. It filters the rows already loaded, on the text of every cell as displayed, ignoring case and accents; several words must all be found. The text is local to the table: it does not filter the page. When `limit` cut the result, a line under the table says how many rows the search covers. |
    | `page-size` | Shows the rows by pages of this size, with previous and next buttons and "1–20 of 143": `page-size="20"`. The pages are made in the browser from the rows loaded: `limit` still bounds what is asked. Sorting on a header goes back to the first page, and the total row stays on every page. |
    | `compare` | With named measures: a column named "Δ" next to each measure, its variation versus the comparison period, signed and colored as a `delta` column. The total row has it too. When the server gives a `variation` column, the "Δ" column shows it as it is. |
    | `variation` | How the "Δ" columns read: `ratio` ("+6.7%", by default) or `absolute` ("+2.0 pts" for a `pct` measure, "+3" for a count), as on a [score card](#score-card). |
    | `breakdown-by` | A pivot table: a dimension in columns, a group of columns per value and a column per measure in each, values in ascending order. With `totals`, a "Total" column at the right too. See below. |
    | `breakdown-limit` | With `breakdown-by`: how many values to show in columns (12). With `table`, the biggest on the first measure; without, the first ones the server returns. |
    | `subtotals` | With two dimensions or more in `by`: a subtotal row before each group of the first dimension (two levels with three dimensions), with an arrow that closes and opens the group. See below. |

??? info "Cell formats"
    After the number format of a column in `format`:

    | Cell format | |
    |---|---|
    | `bar` | A bar behind the number: `format="Revenue:eur:bar"`. The length of a bar is its value over the largest absolute value of the column. With negative values, the bars start from a line in the center and the negative ones go left. |
    | `heatmap` | The cell is shaded, from nothing for the smallest value of the column to the primary color for the largest: `format="Price:eur:heatmap"`. |
    | `delta` | A variation: `format="Web_vs_Store:pct:delta"`. The value is written with its sign, in green when positive and in red when negative, as the badge of a score card. |

    One cell format per column. The number format may be left out (`Price:heatmap`), and the order of the two words does not matter. Bars and shades are measured on the rows loaded, never on the total row, and use the colors of the [theme](../guides/customization.md).

A pivot table puts the values of a dimension in columns: `breakdown-by`, the same attribute as on charts. With `totals`, the "Total" column at the right is each row without the breakdown, and the total row is each column without the rows. Every number is computed by the engine: the price of a row in the "Total" column is the price of all its orders, not a sum of prices.

=== "Result"
    <data-table
      table="orders"
      by="country"
      breakdown-by="channel"
      measure="sum(revenue) as Revenue, sum(revenue) / sum(quantity) as Price"
      format="Revenue:eur, Price:eur"
      totals>
    </data-table>

=== "HTML"
    ``` html
    <data-table
      table="orders"
      by="country"
      breakdown-by="channel"
      measure="sum(revenue) as Revenue, sum(revenue) / sum(quantity) as Price"
      format="Revenue:eur, Price:eur"
      totals>
    </data-table>
    ```

`subtotals` adds a row before each group of the first dimension, computed by the engine too. Click its arrow to close or open the group; click the row itself to filter on its value, as on any row.

=== "Result"
    <data-table
      table="orders"
      by="country, category"
      measure="sum(revenue) as Revenue, sum(revenue) / sum(quantity) as Price"
      format="Revenue:eur:bar, Price:eur"
      sort-by="Revenue desc"
      subtotals totals max-height="420px">
    </data-table>

=== "HTML"
    ``` html
    <data-table
      table="orders"
      by="country, category"
      measure="sum(revenue) as Revenue, sum(revenue) / sum(quantity) as Price"
      format="Revenue:eur:bar, Price:eur"
      sort-by="Revenue desc"
      subtotals totals max-height="420px">
    </data-table>
    ```

??? info "How a pivot table works"
    - Only the header of a dimension and the header of the "Total" column sort the rows: the engine cannot sort on one value of the breakdown.
    - `bar` and `heatmap` are measured on every cell of the measure, all values together; never on the "Total" column, the subtotals or the total row.
    - The groups are in the order of `sort-by` when it is a measure or the first dimension, else from A to Z. The rows of a group keep the order of the table. The groups are open at start; closing one does not filter the page.
    - `limit` cuts the rows, not the subtotals: a subtotal counts every row of its group, as the total row does. A note under the table says so.
    - `search` keeps a group when one of its rows matches. `page-size` counts the rows, not the subtotal rows; a group cut by a page shows its subtotal row again at the top of the next page.
    - Without `table`, the server receives the breakdown as a last dimension, as for a chart, and `limit` counts what it returns: one row per (row, value) pair. Leave `limit` out, or set it high.
    - The CSV of `download` is the grid as shown: a column per value and measure, named "Web · Revenue", and a first column that marks the subtotal and total rows.

`format` also takes rules, a line over time and widths, and `link` makes a column a link. Below, the share of the web is red under 29 %, amber under 31 % and green from 32 %; each country has its revenue per month; a click on a country opens its page on Wikipedia.

=== "Result"
    <data-table
      table="orders"
      by="country"
      measure="sum(revenue) as Revenue, sum(case when channel = 'Web' then revenue end) / sum(revenue) as Web_share"
      format="country:10em, Revenue:eur:sparkline, Web_share:pct:bad<0.29:warn<0.31:good>=0.32"
      sparkline="month"
      link="https://en.wikipedia.org/wiki/{country}"
      sort-by="Revenue desc" totals>
    </data-table>

=== "HTML"
    ``` html
    <data-table
      table="orders"
      by="country"
      measure="sum(revenue) as Revenue, sum(case when channel = 'Web' then revenue end) / sum(revenue) as Web_share"
      format="country:10em, Revenue:eur:sparkline, Web_share:pct:bad<0.29:warn<0.31:good>=0.32"
      sparkline="month"
      link="https://en.wikipedia.org/wiki/{country}"
      sort-by="Revenue desc" totals>
    </data-table>
    ```

??? info "Rules, sparklines, widths, links and labels"
    | Word or attribute | |
    |---|---|
    | Rules | `good`, `bad` or `warn`, an operator (`<`, `<=`, `>`, `>=`, `=`) and a number: `format="Margin_rate:pct:bad<0.1:warn<0.2:good>=0.3"`. The first rule that matches colors the cell: the text in the color of the level, and a light shade of it behind. A rule compares the value, not its text: 0.1 is `0.1`, not `10%`. A rule is absolute, so it colors the total row too, and it wins over the colors of `delta`. The colors come from the [theme](../guides/customization.md): `--bic-success`, `--bic-error` and `--bic-warning`. |
    | `sparkline` | A cell format that adds a column after the measure, with no header: its line over time, for the row. `format="Revenue:eur:sparkline"`, or `Revenue:eur:bar:sparkline` with a bar too. The table sends one more query for every row, once the rows are there: its own query, per period, on the rows loaded (500 at most). The line covers the selected period. If that query fails, the column stays empty. Search, pages and the CSV ignore it. The table needs `by`; with `table`, a date column. |
    | `sparkline` (attribute) | The grain of these lines: `day`, `week`, `month`, `quarter` or `year`. Without it, or alone, the option `date_granularity` of the page (`month`). |
    | Widths | A number with `em`, `rem`, `ch`, `px` or `%`: `format="store:14em"`. Long text wraps. |
    | `link` | A link per row: `link="https://shop.example.com/stores/{store}"`. Each `{column}` is replaced by the value of that column in the row (a dimension, an attribute or a measure, by its name or its alias), encoded. The column named first shows the link; a click on the rest of the row still filters the page. Only `http:`, `https:` and addresses relative to the page: anything else is written as text. The page opens in a new tab. In a sandboxed dashboard, the Host opens it, and only if it allows the address: see [Sandbox](embed-dashboard.md#links). |
    | Labels | The header of a column is its alias with `table` (`sum(revenue) as Revenue`, or words of letters and digits: `ca_2025 as CA 2025`; in double quotes with any other character: `sum(revenue) as "Chiffre d'affaires"`), else the `label` your server gives on the column, else its name. |

    When the table is wider than its box, the columns of `by` stay in view while it scrolls sideways.

### Leaderboard

The values of a dimension ranked by a measure, as the [measures explorer](#measures-explorer) shows them: a bar each, the share of the total (for a measure that adds up), and with `compare` the change (Δ) and the change in percent (Δ%). A click on a value filters the page, a second click removes it, Ctrl + click (Cmd + click on a Mac) keeps only this value. Its own filter is left out of its query: the other values stay, greyed, and the selected values beyond the first rows come under a rule.

=== "Result"
    <leaderboard-table table="orders" measure="sum(revenue) as Revenue" by="country" format="eur" compare="previous"></leaderboard-table>

=== "HTML"
    ``` html
    <leaderboard-table table="orders" measure="sum(revenue) as Revenue" by="country" format="eur" compare="previous"></leaderboard-table>
    ```

??? info "Attributes of a leaderboard"
    | Attribute | |
    |---|---|
    | `measure`, `by` | One measure, one dimension. |
    | `limit` | The values shown: 7. |
    | `columns` | Other measures as columns: `columns="orders, avg_order_value"`, 250 values. |
    | `sort-by` | `sort-by="revenue desc"`, or `share`, `delta`, `ratio`. Written `sort-by="$sort\|revenue desc"`, the headers sort, writing the [view value](#view-values) `sort`. |
    | `search` | `search="$search"`: a search box above, writing the view value `search`; your engine answers the values that contain it. |
    | `sets` | A click on the title writes `by` in this view value: `sets="dimension"`. |
    | `tools` | "Select all" and "Exclude" buttons above the table. |

    In an output, a leaderboard is drawn as bars in Teams, Slack and Google Chat, without its shares and changes.

### Table by period

A measure with a column per period: the total and its change, then with `compare` the period before and the change of each period. With `by`, a row per value of the dimension instead: its first values by the measure, then the selected ones; a click on a row filters the page.

=== "Result"
    <period-table table="orders" measure="sum(revenue) as Revenue" time="month" by="channel" format="eur"></period-table>

=== "HTML"
    ``` html
    <period-table table="orders" measure="sum(revenue) as Revenue" time="month" by="channel" format="eur"></period-table>
    ```

It takes `measure`, `time`, `by`, `limit` (7 values), `compare`, `format`, and `table`, `where`, `date-column` as every component. The outputs refuse it for now.

## Filters

Filters apply to the whole page: every component asks again with the new selection.

### Period

Quick presets and two dates. It applies to the tables that declare a `date-column`, or is sent to your server.

=== "Result"
    <period-filter presets="all, last_month, this_quarter, last_quarter, ytd, last_year, 90d" max="2026-11-30"></period-filter>

=== "HTML"
    ``` html
    <period-filter presets="all, last_month, this_quarter, last_quarter, ytd, last_year, 90d" max="2026-11-30"></period-filter>
    ```

??? info "Attributes of the period"
    | Attribute | |
    |---|---|
    | `presets` | The presets of the list, separated by commas (default: `all,7d,30d,90d,365d,mtd,ytd`). A label after a colon replaces the one of the component: `presets="last_month:Previous month, ytd"`. |
    | `max` | The last day of the presets, when it is not today: the last day of your data. |
    | `default` | The period at start: a preset (`default="last_month"`) or two dates (`default="2026-06-01, 2026-11-29"`). A preset that `presets` leaves out is added at the end of the list, so the list shows it rather than « Custom ». |
    | `required` | The components wait for a period other than `all`. See [A filter to choose first](#a-filter-to-choose-first). |

    | Preset | Period |
    |---|---|
    | `all` | No period. |
    | `today`, `yesterday` | One day. |
    | `7d`, `30d`... | The last N days, today included. |
    | `3m`, `12m`... | The last N months, ending today. |
    | `wtd`, `mtd`, `qtd`, `ytd` | From the start of the week (a Monday), month, quarter or year to today. Also written `this_month`, `this_quarter`, `this_year`. |
    | `last_week`, `last_month`, `last_quarter`, `last_year` | The previous one, whole: on 31 March, `last_month` is 1 to 28 February. |

    Dates are days in UTC, from `max` or from today. A word that is not a preset is left out of the list, with a warning in the console; the validator reports it, and a `default` that is neither a preset nor two dates (`invalid-value`).

### Dimension filter

`<value-filter>` filters one dimension: buttons (`type="segmented"`), a list (`type="select"`, with `multiple` for several values) or a checkbox (`type="toggle"`); a number between two bounds (`type="range"`) or a text the values contain (`type="text"`). A long list takes `searchable`, and a list can follow another filter with `depends-on`.

=== "Result"
    <value-filter dimension="channel" type="segmented" choices="Web:Online, Store:In store, Marketplace" label="Channel"></value-filter>

    <value-filter dimension="category" type="select" table="orders" label="Category"></value-filter>

    <value-filter dimension="country" type="select" table="orders" label="Countries" multiple></value-filter>

    <value-filter dimension="customer_type" value="Returning" type="toggle" label="Returning customers only"></value-filter>

=== "HTML"
    ``` html
    <value-filter dimension="channel" type="segmented" choices="Web:Online, Store:In store, Marketplace" label="Channel"></value-filter>
    <value-filter dimension="category" type="select" table="orders" label="Category"></value-filter>
    <value-filter dimension="country" type="select" table="orders" label="Countries" multiple></value-filter>
    <value-filter dimension="customer_type" value="Returning" type="toggle" label="Returning customers only"></value-filter>
    ```

`searchable` replaces the list by a search field: type a few letters (case and accents do not matter), move with the arrows, choose with Enter, close with Escape. With `multiple`, the chosen values are chips, removed by a click or by Backspace. The list draws the first 200 matches. `depends-on="country"` reads the values with the filters on `country` (a list of cities in the selected countries), and again when they change; a selected value that is no longer offered is removed. `depends-on="*"` follows every other filter and the period.

=== "Result"
    <value-filter dimension="country" type="select" table="orders" label="Country" searchable></value-filter>

    <value-filter dimension="category" type="select" table="orders" label="Categories sold there" depends-on="country" searchable multiple></value-filter>

=== "HTML"
    ``` html
    <value-filter dimension="country" type="select" table="orders" label="Country" searchable></value-filter>
    <value-filter dimension="category" type="select" table="orders" label="Categories sold there" depends-on="country" searchable multiple></value-filter>
    ```

??? info "Attributes of a dimension filter"
    | Attribute | |
    |---|---|
    | `dimension` | The dimension to filter on. |
    | `type` | `select` (default), `segmented` (buttons), `toggle` (a checkbox), `range` (from and to over a slider) or `text` (a search field). |
    | `choices` | The values to offer: `choices="Web, Store"`, or with labels `choices="web:Online, store:In store"`. Without it, the values are read from the data: from `table`, or asked to your server. |
    | `table` | Where to read the values, or the bounds of a range, with SQL expressions. |
    | `label` | The text before the control. `label=""` for none. |
    | `multiple` | A select that takes several values. |
    | `searchable` | A search field with the matching values under it, for a long list. |
    | `depends-on` | The values offered follow the filters on these dimensions: `depends-on="country"`, or `depends-on="*"` for every other filter and the period. |
    | `value` | For a toggle: the value it filters on. |
    | `min`, `max`, `step` | A range: its bounds and step. Without them, the bounds are read from `table`. |
    | `format` | A range: the format of the values shown, such as `eur`. |
    | `required` | The components wait for a value. See [A filter to choose first](#a-filter-to-choose-first). |
    | `default` | The selection at start: `default="Web"`, `default="Web, Store"`; a range `default="10, 100"`, a text `default="dup"`. |

`type="range"` filters the rows from one value to another, both included: two sliders and the two values. Moving an end back to its bound removes that side of the condition, so the rows with no value come back. `type="text"` keeps the values that contain the text, whatever the case, after you stop typing. Both send a condition rather than a value: `{"between": [10, 100]}` (`null` for an open end) and `{"contains": "dup"}`. A server receives them in its filters: see [What your server must check](query-contract.md#what-your-server-must-check).

=== "Result"
    <value-filter dimension="revenue" type="range" table="orders" step="10" format="eur" label="Revenue of the order"></value-filter>

    <value-filter dimension="country" type="text" label="Country contains"></value-filter>

=== "HTML"
    ``` html
    <value-filter dimension="revenue" type="range" table="orders" step="10" format="eur" label="Revenue of the order"></value-filter>
    <value-filter dimension="country" type="text" label="Country contains"></value-filter>
    ```

### A filter to choose first

With `required`, on a `<value-filter>` or a `<period-filter>`, the components of the page wait for a value: they show "Choose Country to see the data" and send no query. Use it when the data without that filter is too large or means nothing. A chart broken down by that dimension does not wait. A link that carries the selection (see [Selection in the address](#selection-in-the-address)) shows the data at once.

``` html
<value-filter dimension="country" type="select" table="orders" label="Country" searchable required></value-filter>
```

`required` is not an access rule: anyone can still send a query without that filter. To restrict the rows a person can see, use `restrictFilters` in your Host or server: see [Who is looking](../guides/your-server.md#3-who-is-looking).

### Option of the page

`<option-filter>` sets an option of the page rather than a filter. It takes `option`, `type`, `choices`, `label` and `default`, as a dimension filter does; a toggle needs no `choices`: it sets `true` or `false`. Two options are known to the components, and you can add your own:

``` html
<!-- Drives every component written with `time` (or `sparkline`) and no value -->
<option-filter option="date_granularity" type="segmented" choices="week:Week, month:Month" default="month"></option-filter>

<!-- Drives every component written with `compare` and no value -->
<option-filter
  option="period_comparison_method"
  type="segmented"
  choices="previous:vs previous period, year:vs last year"
  default="year">
</option-filter>

<!-- A switch of your own, read by your server -->
<option-filter option="exclude_discounts" type="toggle" label="Exclude discounted orders"></option-filter>
```

How your server reads an option of your own: [Your own parameters](query-contract.md#your-own-parameters).

With `variable` instead of `option`, it writes a [view value](#view-values): `<option-filter variable="grain" choices="week:Week, month:Month" default="week">`. Its `default` is what it shows until the viewer picks a value, never written in the view: the attributes that read it give the same fallback, `time="$grain|week"`.

### Active filters

The filters of the page as pills. A click on the text of a pill turns its values into an exclusion and back ("Exclude Country France"); its cross removes the filter, "Clear filters" removes them all. An exclusion is written as the values kept, so it works with every engine: the dimension must have at most 1,000 values.

``` html
<active-filters labels="country:Country, channel:Sales channel"></active-filters>
```

`labels` names the dimensions; `exclude="false"` leaves the pills without the switch; with `table`, the values of an excluded dimension are asked from that table. The outputs refuse it: they say the filters in their own header.

### View values

What a component shows can be a value of the page that the viewer chooses: the measure of a chart, the table opened, a sort. An attribute whose whole value is `$name` reads the view value `name`; `$name|text` reads `text` until the view has one.

=== "Result"
    <option-filter variable="shown" label="Measure" choices="sum(revenue) as Revenue:Revenue, count(*) as Orders:Orders" default="sum(revenue) as Revenue"></option-filter>

    <line-chart table="orders" measure="$shown|sum(revenue) as Revenue" time="month" height="300px"></line-chart>

=== "HTML"
    ``` html
    <option-filter variable="shown" label="Measure" choices="revenue:Revenue, orders:Orders" default="revenue"></option-filter>
    <line-chart measure="$shown|revenue" time="month"></line-chart>

    <!-- A click on a card chooses the measure of the chart -->
    <score-card measure="revenue" sets="shown"></score-card>
    <score-card measure="orders" sets="shown"></score-card>
    ```

A view value is written by `<option-filter variable="...">`, a component with `sets` (a [score card](#score-card), the title of a [leaderboard](#leaderboard)), or a script: `dashboard.filters.setView('shown', 'orders')`. Unlike an option, it is in no query: only the attributes it changes are. A value `""` leaves the attribute out. `$$` starts a value that is a plain `$`: `title="$$100 club"`. With `<url-state>` it goes in the address as `v.shown=orders`, and it crosses a sandbox as the options do. A composed component, such as the [measures explorer](#measures-explorer), has view values of its own: [Components of your own](define.md#view-values-of-a-composition).

### What the viewer chooses to see

A component queries again when one of its attributes changes. On a page written by hand, a `<select>` and a line of script (or Alpine.js) let the viewer choose the measure or the dimension of a chart:

=== "Result"
    <select onchange="document.querySelector('#chosen-measure').setAttribute('measure', this.value)">
      <option value="sum(revenue) as Revenue">Revenue</option>
      <option value="count(*) as Orders">Orders</option>
    </select>

    <line-chart id="chosen-measure" table="orders" measure="sum(revenue) as Revenue" time="month" height="300px"></line-chart>

=== "HTML"
    ``` html
    <select onchange="document.querySelector('#sales').setAttribute('measure', this.value)">
      <option value="sum(revenue) as Revenue">Revenue</option>
      <option value="count(*) as Orders">Orders</option>
    </select>
    <line-chart id="sales" table="orders" measure="sum(revenue) as Revenue" time="month"></line-chart>

    <!-- The dimension, with named measures -->
    <select onchange="document.querySelector('#split').setAttribute('by', this.value)">
      <option value="country">Country</option>
      <option value="category">Category</option>
    </select>
    <bar-chart id="split" measure="revenue" by="country"></bar-chart>
    ```

A choice made this way is not part of the selection of the dashboard, as a filter or an option is: `<url-state>` and `writeUrlState` do not keep it in the address, and the Host is not told about it. A [view value](#view-values) is. (`measure-option`, `by-option` and `breakdown-by-option` were removed in 1.8.0.)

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

    - A filter is `f.<dimension>=<value>`, repeated for several values. The period is `from` and `to`. An option is `o.<name>=<value>`, a [view value](#view-values) `v.<name>=<value>`.
    - A value is a text. A number or a boolean is written `json:2026`, `json:true`. A range or a text search is one parameter: `f.revenue=json:{"between":[100,500]}`, `f.country=json:{"contains":"an"}`.
    - The element shows nothing, and its place in the page does not matter: the dashboard reads the address when it starts, before the filters and the first queries. The address wins over the `default` of a filter. A filter that has a `default` and is not in the address starts from its default: a link cannot say "no filter" for it.
    - Each change rewrites the address in place: no reload, no new entry in the history of the browser. The other parameters of the address are kept.
    - The address holds two dates, not a preset. "Last 30 days" opened a month later shows the dates of the day the link was made, and the period control shows "Custom".
    - The sort order of a table and other choices made inside one component are not in the address, unless they are view values.

    The address is written by anyone. It only sets what a click sets, within limits (100 filters, 100 options, 100 view values, 1000 values per filter, 256 characters per value; what does not fit is ignored), and every query still goes through the checks of your server.

    In a [sandbox](embed-dashboard.md#the-selection-in-the-address) the frame cannot read the address: the tag does nothing there (the validator warns), and the Host uses `readUrlState` and `writeUrlState`. A model writing a sandboxed dashboard is not told about it.

## Text

`<bi-markdown>` is commentary in Markdown, where a block goes: the words of the author, the figures of the data. Every figure is a [`<bi-value>`](#value-in-a-sentence): it follows the filters, and it is never typed.

<div class="bic-text-example">
<bi-markdown>
## What happened

Revenue reached **<bi-value table="orders" measure="sum(revenue)" format="eur"></bi-value>** over the period, <bi-value table="orders" measure="sum(revenue)" format="eur" compare="previous" show="change" compare-label="vs the period before"></bi-value>.

- Orders: <bi-value table="orders" measure="count(*)" format="int"></bi-value>
- Average order: <bi-value table="orders" measure="avg(revenue)" format="eur" compare="previous"></bi-value>

> Filter a country above: the figures follow, the words stay. See [how a model writes it](../guides/generative-ai.md#commentary-text-and-figures).
</bi-markdown>
</div>

``` html
<bi-markdown>
## What happened

Revenue reached **<bi-value measure="revenue" format="eur"></bi-value>** over the period,
<bi-value measure="revenue" format="eur" compare="previous" show="change" compare-label="vs the period before"></bi-value>.

- Orders: <bi-value measure="orders" format="int"></bi-value>
- Average order: <bi-value measure="avg_order_value" format="eur" compare="previous"></bi-value>

> Filter a country above: the figures follow, the words stay.
</bi-markdown>
```

It reads a small part of Markdown, the part commentary needs:

| Write | For |
|---|---|
| `## Title` (`#` to `####`) | A heading |
| A blank line | A new paragraph; a line break inside a paragraph is a space |
| `**bold**`, `*italic*` (or `__`, `_`) | Emphasis, around a value too: `**<bi-value ...></bi-value>**` |
| `[text](https://...)` | A link: `http`, `https` or `mailto` only; any other address stays text |
| `- item`, `1. item` | A list; two spaces more for a list inside an item (two levels) |
| `> text` | A quote |
| `\*`, `\#`, `\[` | The character itself |

Tables, images, code, raw HTML and other Markdown are not read: they stay as text, and the validator says so. The rest of the page is HTML, so two characters are written as in HTML:

| Character | Write | Why |
|---|---|---|
| `<` before a letter, `/` or `!` | `&lt;` | The browser would read a tag, and the text after it disappears |
| `&` before a name and `;` | `&amp;` | `&copy;` would become ©; `R&D` and `&` alone stay as they are |

The text may be indented as the page around it: the indentation of its first line is taken off every line. The component has no attribute. Its blocks are in its shadow root; style them with `::part`: `bi-markdown::part(h2)`, `::part(p)`, `::part(ul)`, `::part(li)`, `::part(blockquote)`, `::part(a)`, `::part(strong)`. A link opens in a new tab; in a frame of a Host, it asks the Host to open it. An empty block takes no room. In an [output](#outputs), the text goes into the message with its values formatted.

## Layout

A dashboard is its tags in reading order. With [layout.css](theme.md#layout), the page lays them out: consecutive score cards in one row, each chart and table in a card, and `<bi-row>` for components side by side. No CSS and no class.

### Side by side

``` html
<bi-row>
  <bar-chart measure="revenue" by="country" title="Revenue by country"></bar-chart>
  <line-chart measure="revenue" time="month" title="Revenue by month"></line-chart>
</bi-row>
```

`<bi-row>` puts its children side by side, in equal columns that end together, and stacks them below 600 px. It has no attribute and no script: `layout.css` styles it. A row of one element is a column, so the validator warns about a `<bi-row>` with fewer than two. It replaced `<div class="bic-row">` in 1.12.0. In a page of your own, `<bi-dashboard>` gives its children the layout of a dashboard (a frame gets it on `<body>`): see [Layout](theme.md#layout).

### Tabs

<tab-group>
  <section>
    <h2>By country</h2>
    <bar-chart table="orders" measure="sum(revenue) as Revenue" by="country" height="260px"></bar-chart>
  </section>
  <section>
    <h2>By month</h2>
    <line-chart table="orders" measure="sum(revenue) as Revenue" time="month" height="260px"></line-chart>
  </section>
</tab-group>

``` html
<tab-group>
  <section>
    <h2>By country</h2>
    <bar-chart table="orders" measure="sum(revenue) as Revenue" by="country"></bar-chart>
  </section>
  <section>
    <h2>By month</h2>
    <line-chart table="orders" measure="sum(revenue) as Revenue" time="month"></line-chart>
  </section>
</tab-group>
```

`<tab-group>` shows one `<section>` at a time. The name of each tab is the first heading of its section, which the tab shows instead. It has no attribute.

- Every section queries when the page opens, as the rest of the page: a tab opens at once, and a print, an export or a copy for a Host has every section. A print shows them one under the other, each with its heading.
- A chart of a section not shown is drawn at its width: it is ready when its tab opens.
- The tabs are buttons with the roles of a tab list: Tab reaches the open one, the arrows, Home and End move between them.
- The open tab is the viewer's, as the sort of a table: it is not in the selection of the dashboard, not in the address with `<url-state>`, and the engine never hears of it. A script reads or sets it with `element.selectedIndex`.
- Without the script (a page that does not load the components), the same HTML reads as sections with their titles.
- Its look: `--bic-primary`, `--bic-muted`, `--bic-border`, and `::part(tablist)`, `::part(tab)`.

## Rows of the page { #static-data }

`<static-data>` holds rows, in JSON. It shows nothing: any component reads it with `table="its name"`, in the dashboard and in every [output](outputs.md), with no query.

```html
<static-data name="targets">[{"country": "France", "target": 120000}, {"country": "Italy", "target": 80000}]</static-data>
<bar-chart table="targets" by="country" measure="target" format="eur"></bar-chart>
```

Use it for what a [dashboard script](../guides/outputs.md#static-data) computed (a gap, a ranking, two answers joined), or for a few values that are in no database. Figures of the database are queried, never copied here: a copy does not follow the data, the filters or the rights.

- **`by` and `measure` name columns**, never an expression: `measure="target"`, or `measure="target as Target"` for a label. `sort-by` and `limit` work.
- **The rows are shown as they are**, never aggregated: one row for each value of `by`. A `<score-card>` reads a table of one row.
- **No filter, no period.** The filters of the page change nothing in it, and a click on it filters nothing. A dashboard script runs again when a filter changes, and writes the rows again.
- **Refused, with a message**: `time` (write the column of dates in `by`), `compare`, `totals`, `subtotals`, `sparkline`, `where`, `date-column`, `normalized`, `param-*`.
- **1,000 rows at most**, each value a text, a number, `true`, `false` or `null`.
- **It is HTML**: write `<` as `&lt;` and `&` as `&amp;`. In a script, `element.textContent = JSON.stringify(rows)` needs nothing; in `innerHTML`, write `${dashboard.escape(JSON.stringify(rows))}`.
- A component of the page whose rows a script writes: put an empty `<static-data name="...">` in the page, and let the script fill it.
- `dashboard.query` does not read it in a dashboard script, which has the rows already.
- Everyone who opens the page can read all its rows.

| Attribute | |
|---|---|
| `name` | Required. The name components use in `table`: letters without accents, digits and `_`. |

## Data sources

Invisible elements that say where the data comes from. A page has one connector: `<source-table>` elements (DuckDB-WASM, in the browser), or one `<source-api>`, one `<source-cube>` or one `<source-supabase>`. A dashboard in a [sandbox](../guides/model-in-your-app.md) has none: its Host answers, and neither has a dashboard in a [Claude artifact](claude-artifacts.md): an MCP connector of the viewer answers. Anywhere else, a page with no source tag has no data: each component says "No data source" (DuckDB-WASM is installed by `<source-table>` only), and a source tag added later installs its connector. [Who loads what](#who-loads-what-who-runs-the-queries) sums up who answers in each place.

A `<source-view>` is not a connector: it gives its view to the one of the page, whichever it is, and again to each one installed later. With `<source-table>`, it is a view of the database in the browser. With `<source-api>` and in a Claude artifact, each table-mode query on its name leaves with its SQL, `view: { sql, date_column }`, for the server to check and run at each run (`ViewRegistry.engine` of `bi_components.views` accepts it; see [Views written by the model](../guides/measures-and-sql.md#views-written-by-the-model)). `<source-cube>` and `<source-supabase>` have no views: the components that read one say "views are not supported by this source". In a sandbox, the Host keeps the view and the frame never gets its SQL.

### Who loads what, who runs the queries

| Context | Who loads which files | Who runs the queries |
|---|---|---|
| A conversation in an MCP client (Claude, ChatGPT) | The client shows `ui://bi-components/dashboard.html`; it loads `bi-components-host.js` from our server, and its frame loads `bi-components.js`, `layout.css` and `echarts.js` at the version of the result, from jsDelivr, or from the server for its own version | Nobody: the figures are in the result. `query_data` ran them before, on the server, with the rights of the person who converses |
| A Claude artifact | Its script line loads `bi-components.js` from jsDelivr, at the exact version; the library adds `layout.css` and Inter from the same folder, and loads `echarts.js` when a chart needs it | `run_queries` of the first declared connector that has it, through `window.claude.use("mcp")`, with the viewer's connection and rights |
| A saved artifact, `/artifacts/{id}` | A Host page of the server imports its `bi-components-host.js`; `embedDashboard` gives its frame the server's `bi-components.js`, `layout.css` and Inter, in place of the script line | The Host, through `/api/queries` on the server, the same function as `run_queries`, with the rights of the viewer; the frame has no network |
| The playground, a visual of the thread | The page imports the chat kit, `bi-components-chat.js` (which imports `bi-components-host.js`), and links `chat.css`; `embedDashboard` gives each frame `bi-components.js`, `layout.css` and Inter | Nobody: `query_data` ran them, its figures are in the frame |
| The playground, the panel | The same | The Host, through `/api/queries`, with the rights of the viewer the page names and the engine it chose |
| The Streamlit example, a visual or a saved dashboard | Streamlit serves the component of the package and its files; the component gives each frame `bi-components.js`, `layout.css` and Inter, and links `conversation.css` (`chat.css`, under its former name) | A visual: nobody, as in the playground. A saved dashboard: Python (`resolve_query`), with the rights of the viewer the page names |
| Your application | The Host page imports `bi-components-host.js`; `embedDashboard` gives its frame `bi-components.js`, `layout.css` and Inter | The Host (`resolveQuery`), with the session of the page; the frame has no network |
| A plain page, `<source-table>` | The script line; DuckDB-WASM from jsDelivr when the first query needs it. `<source-table>` is the only tag that installs it | DuckDB-WASM, in the browser, on the files of the page |
| A plain page, `<source-view>` | Nothing more: it is no connector | The connector of the page: a view of DuckDB-WASM with `<source-table>`; sent with each query with `<source-api>` and in a Claude artifact, for the server to check and run; not supported by Cube and Supabase |
| A plain page, `<source-api>` | The script line | Your backend, one `POST` per batch of queries |
| A plain page, `<source-cube>` | The script line | Cube, called from the browser with a token for the viewer |
| A plain page, `<source-supabase>` | The script line | Postgres, through `bi.bi_query`, with the session of the signed-in user and the row-level security of your tables |
| A plain page, no source tag | The script line | Nobody: each component says "No data source" (DuckDB-WASM is never installed by default) |

**Opened from disk** (`file://`): the library still adds `layout.css` and Inter from the folder of its script (Firefox may refuse the font: the page then uses the system font). Browsers do not let such a page fetch a file next to it, so a `<source-table>` on a local file needs the folder served (`python3 -m http.server`). Outside Claude there is no `window.claude`: with no source tag, the page says "No data source".

### Source table

Loads a file, or records given by a script, into the database of the browser: the answer [A · On a file](../guides/on-a-file.md). The `orders` table of this page is one, [at the top](#components).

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
    | `measures-file` | A [file of measures](measures-file.md) in JSON, for this table. Components without `table` then ask for its measures and dimensions by name: `<bar-chart measure="revenue" by="country">`, as they would a backend. The file needs no `table`: it is the table of this element. Without `time_column`, it takes `date-column`. |

    Without `url`: set `element.data = records`, then call `element.load(true)`; `element.measures = { ... }` gives a file of measures as an object. It emits `data-loaded` when its data is ready.

#### Loading a file

``` html
<!-- A file: Parquet, CSV or JSON (gzip too: orders.csv.gz), recognized by its extension -->
<source-table name="orders" url="data/orders.parquet" date-column="date"></source-table>

<!-- Choose or compute columns while loading -->
<source-table name="orders" url="orders.csv" columns="*, date_trunc('month', date) as month, revenue - cost as margin"></source-table>

<!-- An API that returns JSON; `format` says what it is when the address has no extension -->
<source-table name="stars" url="https://example.com/api/stars" format="json"></source-table>
```

**The format of a file** is the `format` attribute (`parquet`, `csv`, `tsv`, `json`) when it is there; else the extension of the address (`.parquet`, `.csv`, `.tsv`, `.json`, `.ndjson`, with or without `.gz`); else the `Content-Type` of the answer (`text/csv`, `application/json`, `...parquet`); else the first bytes of the file (`PAR1` is Parquet, `[` or `{` is JSON); else CSV. A gzip file (`.csv.gz`, or any file that starts as gzip) is unzipped in the page. An export API without extension (Opendatasoft, Eurostat) is read as it is, without `format`.

**When it fails**: a download that meets a network error or an error of the server (5xx) is tried twice more, after a short wait; then each component of the table says which file could not be read, and why (HTTP 404, or no answer, CORS included). A table that takes more than 3 minutes to load, or a DuckDB-WASM that does not start within a minute, is an error too, never a skeleton forever. DuckDB-WASM cannot run in a Claude artifact, whose page may not download it: the components say so; there, the figures come from the MCP connector of the dashboards ([Claude artifacts](claude-artifacts.md)).

**Dates with a time zone** (`2026-12-10T23:15:03Z` in a CSV, `TIMESTAMP WITH TIME ZONE` in a Parquet file) are read as timestamps in UTC: `time::date`, `time - interval 7 day` and `date-column="time"` work as with any date.

**From a script**, for data you fetch or compute yourself: leave `url` out, give the records, then load. Calling `load(true)` again replaces the data and refreshes every component. A `<source-table>` given another `url` or other `columns` loads again by itself.

``` html
<source-table name="stars"></source-table>

<script type="module">
  const table = document.querySelector('source-table[name="stars"]');
  table.data = await (await fetch('https://example.com/api/stars')).json();   // an array of records
  await table.load(true);
</script>
```

Things to know:

- **The browser downloads the file**, so a file on another domain must allow cross-origin requests (CORS). Whoever opens the page can read all of it: see [a static page](security-controls.md#a-static-page) to serve each viewer their own.
- **Several tables** can live in one page. A click filters the components of every table that has the clicked column.
- **Parquet and JSON files** make DuckDB-WASM download a reader from `extensions.duckdb.org` the first time; CSV files and records pushed by a script need nothing more.

### Source view

A SQL query used as a table: `table="top_days"`. It takes `name` and `date-column` as above, and installs no connector. With `<source-table>`, it reads the tables of the page, and a script reads it with `window.dashboard.query('top_days')`; with `<source-api>` or in a Claude artifact, it reads the tables of the server, which checks its SQL at each query (see Data sources above).

``` html
<source-view name="top_days">
  select date, sum(revenue) as revenue from orders group by 1 order by 2 desc limit 5
</source-view>
```

### Source API

Sends the queries of the page to your server, one `POST` per render: the answer [B · Your server](../guides/your-server.md). The components then use named measures.

``` html
<source-api url="/api/queries" body='{"workspace": "emea"}'></source-api>
```

??? info "Attributes of a source API"
    | Attribute | |
    |---|---|
    | `url` | Where the queries go, relative to the page. |
    | `body` | A JSON object added to every request. |
    | `credentials` | `same-origin` (default) or `include`, for an API on another site. |

    Its `headers` and `body` properties take an object or a function: see [Who is looking](../guides/your-server.md#3-who-is-looking). Its properties, its methods and the protocol: [Query contract](query-contract.md#source-api).

### Source Cube

Sends the queries of the page to the REST API of [Cube](semantic-layers.md#cube), from the browser. Your backend gives a token for the viewer; Cube checks it and applies its own rules.

``` html
<source-cube url="https://cube.example.com/cubejs-api/v1" token-url="/cube-token"></source-cube>
```

??? info "Attributes of a source Cube"
    | Attribute | |
    |---|---|
    | `url` | The REST API of Cube, `.../cubejs-api/v1`. |
    | `token-url` | An address of your backend that answers `{"token": "..."}` for the viewer. Asked at the first query, again a minute before the token expires, and when Cube refuses it. |
    | `token` | A token written in the page, instead of `token-url`. Whoever reads the page can use it: public data only. |
    | `time-dimension` | The Cube time dimension of time series and periods, when Cube has several. |

    Its `headers` property takes an object or a function, for an app that already holds a token: `element.headers = () => ({ authorization: token })`. Its `params` property gives the [`param-*`](query-contract.md#your-own-parameters) as Cube filters. See [Cube from the browser](semantic-layers.md#from-the-browser).

### Source Supabase

Sends the queries of the page to a [Supabase](../guides/semantic-layers.md) project, from the browser, with the session of the signed-in user. Postgres answers them with `bi.bi_query`, a function that builds the SQL from names and values, and the row-level security of your tables decides which rows each user sees.

``` html
<source-supabase url="https://abcdefgh.supabase.co" anon-key="sb_publishable_..."></source-supabase>
```

??? info "Attributes of a source Supabase"
    | Attribute | |
    |---|---|
    | `url` | The project, `https://<project>.supabase.co`, or a PostgREST of your own. |
    | `anon-key` | The publishable key of the project (`sb_publishable_...`, or the legacy anon key). Public: it is sent as `apikey`, and gives no access to `bi.bi_query` by itself. Never the secret key (`sb_secret_...`): the tag refuses it. |
    | `token-url` | An address of your backend that answers `{"token": "..."}`: the JWT of the user, when the page has no supabase-js session. |
    | `token` | The JWT of the user, set by the page (the [live demo](supabase.md#the-live-demo) signs in with `fetch` and sets it), or written in the page for tests. |
    | `storage-key` | Where supabase-js keeps the session, when not `sb-<project>-auth-token`. |
    | `rest-path` | The path of the REST API: `/rest/v1` by default, `""` for a PostgREST served at `url` itself. |

    Its `client` property takes the supabase-js client of the page: `element.client = supabase`. Its session gives the JWT, and a sign-in or sign-out makes the components ask again. Without `client`, `token-url` or `token`, it reads the session supabase-js keeps in `localStorage`. See [Supabase](../guides/semantic-layers.md).

## Explore a table

Four components to look at a dataset, before or instead of building its dashboard.

### Measures explorer

Every measure by every dimension, in one tag. On the left, a key figure per measure, with its change and a small line. In the middle, the selected measure over time. Below, a leaderboard per dimension: the value, its share of the total, its change (Δ) and its change in percent (Δ%).

A click on a value filters the whole page; a second click removes it. Ctrl + click (Cmd + click on a Mac) keeps only this value. A leaderboard ignores the filter on its own dimension, so its other values stay visible, greyed.

=== "Result"
    <period-filter presets="all,90d,365d,ytd" max="2026-11-30" default="90d"></period-filter>

    <measures-explorer
      table="orders"
      measure="sum(revenue) as Revenue, count(*) as Orders, avg(revenue) as Basket"
      by="country, channel, category, customer_type"
      format="Revenue:eur, Basket:eur"
      compare="previous">
    </measures-explorer>

=== "HTML"
    ``` html
    <period-filter presets="all,90d,365d,ytd" max="2026-11-30" default="90d"></period-filter>

    <measures-explorer
      table="orders"
      measure="sum(revenue) as Revenue, count(*) as Orders, avg(revenue) as Basket"
      by="country, channel, category, customer_type"
      format="Revenue:eur, Basket:eur"
      compare="previous">
    </measures-explorer>
    ```

With named measures, the tag is shorter. Without `measure` and `by`, it shows every measure and dimension your engine declares:

``` html
<measures-explorer measure="revenue, orders, avg_order_value" by="country, channel, category" compare="previous"></measures-explorer>
<measures-explorer></measures-explorer>
```

Three views:

- **Overview**: the key figures, the chart of the selected measure, the leaderboards. Click a key figure to change the measure of the chart and the leaderboards.
- **A dimension**: click the name of a leaderboard. Every measure is a column. Sort on any column, search a value, select all the values shown, or exclude them.
- **A measure**: click "Detail over time". A tall chart, and a [table by period](#table-by-period). Choose a dimension in "Rows": a row per value, and a line per checked value.

The toolbar shows the period, chooses the comparison ("No comparison" or a method, with the dates compared) and the grain of the charts. Until the viewer picks a grain, it follows the period. With named measures, the methods are the ones your engine declares. With `table`, the explorer asks the same query for the period before, as a [score card](#score-card) does; its chart then draws no line for the period compared (a chart compares with an engine of named measures only), the key figures, the leaderboards and the table by period do.

The filters show as [pills](#active-filters) above the views: click a text to switch between "keep these values" and "exclude these values".

The explorer is made of the components of this page: [score cards](#score-card) with `sets`, a line chart, [leaderboards](#leaderboard), a [table by period](#table-by-period), [active filters](#active-filters), and two option filters, tied by [view values](#view-values). These values are its own: named after its `id`, else its tag (`measures-explorer`, then `measures-explorer-2`...), so two explorers of a page are independent. With a [`<url-state>`](#selection-in-the-address) on the page, they go in the address next to the filters, `v.<id>.<name>`: `v.sales.dimension=country&v.sales.sort=ratio%20asc` for `<measures-explorer id="sales">`, with `measure`, `dimension`, `detail`, `rows`, `sort`, `search`, `compare` and `grain`. The dimensions in exclude mode are the page's: `v.exclude=country`. The keys of 1.25 (`x.measure`...) are refused, with a warning in the console that says what to write.

Below 600 pixels wide, the key figures go two by two, the leaderboards one per row, and the Δ column is hidden (its value is in the tooltip of Δ%).

??? info "Attributes of a measures explorer"
    | Attribute | |
    |---|---|
    | `measure` | Several measures. Without it, every measure the engine declares; `count(*)` with `table`. |
    | `by` | A leaderboard per dimension. Without it, every dimension the engine declares; the text columns with `table`. |
    | `time` | The grain of the charts at start: `day`, `week`, `month`, `quarter` or `year`. Absent, it follows the length of the period (days up to two months, then weeks, months, quarters). |
    | `compare` | The comparison at start: `previous`, `year`, `month`, or a method your engine declares. Alone, it follows the option `period_comparison_method` of the page. Absent, no comparison until the viewer switches it on. |
    | `limit` | The values of each leaderboard: 7. The table of a dimension shows 250. |
    | `table`, `where`, `date-column` | As every component, with SQL expressions. A comparison and a chart need a date column. |
    | `format`, `title` | As every component: `format="revenue:eur, margin:pct"`. |

    The share of the total is shown only for a measure that adds up: in every leaderboard, no value is negative and the values add up to no more than the total. An average or a rate has no share.

    Inspired by the Explore dashboards of [Rill](https://www.rilldata.com). Re-implemented here: no code of Rill is used.

### Bar chart grid

One small chart per dimension, all filtering each other. Without `by`, every text column of the table gets its chart. `time` adds line charts above the bars, one per grain: `time="month"`, or `time="week, month"`. With SQL expressions, on the date column of the grid or of its `<source-table>`.

=== "Result"
    <bar-chart-grid
      table="orders"
      measure="count(*)"
      by="country, channel, category, customer_type"
      time="month"
      limit="6"
      horizontal>
    </bar-chart-grid>

=== "HTML"
    ``` html
    <bar-chart-grid
      table="orders"
      measure="count(*)"
      by="country, channel, category, customer_type"
      time="month"
      limit="6"
      horizontal>
    </bar-chart-grid>
    ```

With SQL expressions, each chart shows shares of the total, and the tool at its top right breaks the other charts down by its dimension.

### Tables and columns

In a static page, `<tables-list>` lists the tables of the page and `<table-columns>` the columns of one:

=== "Result"
    <tables-list></tables-list>

    <table-columns table="orders"></table-columns>

=== "HTML"
    ``` html
    <tables-list></tables-list>

    <table-columns table="orders"></table-columns>
    ```

## Outputs

The same page can also be sent: as an email, a Microsoft Teams card, a Slack message, a Google Chat card, an Excel file or PNG images. One tag per output, at the end of the page, after the content. They draw nothing in the dashboard; a page with two outputs or more gets a row of tabs at its top that previews each one. A render on a server (`bi-components render`, or the Python package) writes the files, and your scheduler sends them: see [One dashboard, every output](../guides/outputs.md).

``` html
<section id="kpis">
  <h2>Key figures</h2>
  <score-card measure="revenue" compare="previous"></score-card>
</section>
<bar-chart id="countries" measure="revenue" by="country" horizontal limit="5"></bar-chart>
<data-table id="detail" by="country, channel" measure="revenue, orders" for="xlsx"></data-table>

<output-xlsx id="data" include="#countries, #detail" file-name="weekly-sales-{period}"></output-xlsx>
<output-png id="chart" include="#countries" file-name="countries" width="1200"></output-png>
<output-email include="#kpis, #countries" subject="Weekly sales · {period}" preheader="Revenue by country" attach="#data, #chart" link="https://example.com/sales" max-rows="25" lang="en" timezone="Europe/Paris"></output-email>
<output-teams include="#kpis, #countries" title="Weekly sales"></output-teams>
<output-slack include="#kpis, #countries" text="Weekly sales · {period}"></output-slack>
<output-google-chat include="#kpis, #countries"></output-google-chat>
```

### Attributes of the output tags { #output-attributes }

One `<output-email>`, `<output-teams>`, `<output-slack>` and `<output-google-chat>` per page; as many `<output-xlsx>` and `<output-png>` as you like, each with its `id`. An output tag is a direct child of the page (or of `<bi-dashboard>`), after the content, and has no content.

| Attribute | Tags | |
|---|---|---|
| `include` | all | What the output takes: selectors separated by commas, in the order of the page. A tag (`bar-chart`), `#id`, `.class`, `[attr]`, `[attr="value"]`, compounds (`section.kpi`), and descendants (`#detail bar-chart`). No `>`, `+`, `~`, `*` nor pseudo-classes. Without it, the whole page. A selector that matches nothing is an error. |
| `title` | all | The heading of the card or mail, the name of the file: the first `<h1>` by default. |
| `link` | all | The https address of "Open the dashboard". No button without it; `--link` of the render wins over it. |
| `max-rows` | all | The rows of each `<data-table>`: email 25, Teams 10, Slack 20, Google Chat 10 by default, at most 500, 50, 100 and 50. The Excel file takes every row. |
| `lang` | all | The language of its texts and formats (`en`, `fr`): the `lang` of the page by default. |
| `timezone` | all | The IANA time zone of today, of the period and of "Data at" (`UTC` by default). |
| `id` | all | Names the output in `attach`, `for` and `--output`; required when a page has two outputs of one kind. |
| `subject` | `<output-email>` | The subject: the title by default. |
| `preheader` | `<output-email>` | The text a mailbox shows after the subject: the selection by default. |
| `attach` | `<output-email>` | The `#id`s of `<output-xlsx>` and `<output-png>` to attach: `attach="#data, #chart"`. |
| `text` | `<output-slack>` | The text of the notification: the title and the first key figure by default. |
| `file-name` | `<output-xlsx>`, `<output-png>` | The name of the file, without extension: the title by default (`-2`, `-3` after it for several images). |
| `width` | `<output-png>` | The width of the images in pixels, 300 to 2000 (1200). |

In `subject`, `preheader`, `title`, `text` and `file-name`, `{period}` (November 2026), `{as_of}` (1 December 2026) and `{title}` are replaced when the output is rendered. Never write a figure there: the validator warns (`output-literal-figure`), since it would not change with the data. Filters are frozen at their default.

**`for`**, on any element, keeps it, and what it holds, to some outputs: the kinds (`email`, `teams`, `slack`, `google_chat`, `xlsx`, `png`), `dashboard` (the live page), or the `#id` of an output. An element with `for` and without `dashboard` is hidden in the dashboard. `<label for>` and `<output for>` keep their HTML meaning.

The files each tag writes, what each channel does with each component, the codes of the validator and the limits of each channel: [Outputs](outputs.md).

## Attributes of every component

Shared by charts, key figures and tables. An alias gives the displayed name of an expression: `measure="sum(revenue) as Revenue"`.

??? info "Shared attributes"
    | Attribute | | SQL expressions | Named measures |
    |---|---|:-:|:-:|
    | `table` | The table to query: a `<source-table>` or `<source-view>` of the page, or a table your Host exposes. Its presence selects SQL expressions. | ✓ | |
    | `measure` | What to compute. Several, separated by commas, for the columns of a `<data-table>` and the [series](#several-measures) of a bar, line or area chart. | ✓ | ✓ |
    | `by` | The dimension to split by. Clicking one of its values filters the other components. | ✓ | ✓ |
    | `breakdown-by` | A second dimension: one series per value. | ✓ | ✓ |
    | `sort-by` | A measure or a dimension, with an optional direction: `sort-by="sum(revenue) desc"`. | ✓ | ✓ |
    | `limit` | The number of rows. | ✓ | ✓ |
    | `format` | `eur`, `pct`, `int`, `dec`, or a currency: `usd`, `gbp`, any code of ISO 4217, or `currency:USD`. See [number formats](theme.md#number-formats). Charts and tables also take one per measure (`format="revenue:usd, margin_rate:pct"`). Numbers are written in the language of the page. With named measures, your server can give it. | ✓ | ✓ |
    | `title` | A title above the component. | ✓ | ✓ |
    | `download` | A download button on the component: see [Download](#download). | ✓ | ✓ |
    | `where` | A SQL condition for this component only. Static page only. | ✓ | |
    | `date-column` | The column the period and `time` apply to, when it is not the one of the table. | ✓ | |
    | `breakdown-limit` | With `breakdown-by`: how many series to keep, the biggest first (6). | ✓ | |
    | `time` | A time series: `day`, `week`, `month`, `quarter` or `year`, with no `by`. With `table`, the date column is truncated. Charts only. | ✓ | ✓ |
    | `compare` | A comparison with another period: `year`, `month` or `previous`. With `table`: on a [score card](#score-card) only. | | ✓ |
    | `attributes` | Columns that describe a dimension, for a table: `attributes="city, manager"`. | ✓ | ✓ |
    | `param-*` | Anything else your server understands: `param-scope="like_for_like"`. | ✓ | ✓ |

    An attribute changed after the first render, by a script or a framework, is followed: the component asks again if its query changed, and draws again otherwise.

    `time` and `compare` written without a value follow the page: an `<option-filter option="date_granularity">` or `<option-filter option="period_comparison_method">` then drives every component at once.

### Download

`download` adds a small button at the top right of a chart, a key figure or a table, shown when the pointer is over it. `download` alone offers every format the component has; `download="csv"` that one only, `download="csv, xlsx"` those two.

=== "Result"
    <div class="grid" markdown>

    <bar-chart title="Revenue by country" table="orders" measure="sum(revenue) as Revenue" by="country" format="eur" height="260px" download></bar-chart>

    <data-table title="Orders by channel" table="orders" by="channel" measure="count(*) as Orders" format="Orders:int" download="csv"></data-table>

    </div>

=== "HTML"
    ``` html
    <bar-chart title="Revenue by country" table="orders" measure="sum(revenue) as Revenue" by="country" format="eur" height="260px" download></bar-chart>

    <data-table title="Orders by channel" table="orders" by="channel" measure="count(*) as Orders" format="Orders:int" download="csv"></data-table>
    ```

??? info "What the button saves"
    The button shows when the pointer is over the component, or when it has the focus. It saves what the component shows:

    - `csv`, for all: the rows of the last answer, so at most `limit` rows, with no new query. The columns are in the order the component shows them, under the same names: the periods of a time series first (headed as on the chart, "Day", "Month"), then the dimensions, the attributes and the measures, each followed by its comparison when there is one (the period compared with, its variation). Values are raw (`1234.5`, not `€1,235`), so a spreadsheet reads numbers as numbers. A text that a spreadsheet would run as a formula (`=1+1`) gets a leading apostrophe;
    - `xlsx`, for all: the same rows as an Excel sheet, which LibreOffice and Google Sheets open too. Numbers are numbers with the format of their column (`eur`, `pct`, `int`, `dec`, or the spreadsheet pattern of a key figure), `YYYY-MM-DD` values are dates, the header row is bold and stays in view. A cell is never a formula: `=1+1` is a text;
    - `png`, for charts: the image of the chart, on the background of the theme.

    With one format the button downloads at once; with several it opens a menu. The file is named after the `title` of the component, or its measure.

    There is no button while the component is loading, empty or in error. In a [sandbox](../guides/model-in-your-app.md) there is one only when the Host accepts downloads: the `downloads` option of [`embedDashboard`](embed-dashboard.md#options).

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
<data-table by="store" measure="revenue, margin_rate" download="csv, xlsx"></data-table>
<div class="print-only">Figures as of the date printed below.</div>
<section class="page-break">...</section>
```

A layout of its own for paper (landscape, margins) goes in your CSS, with `@page` and `@media print`. A [custom chart](../guides/custom-charts.md) prints as its canvas. A sandboxed dashboard prints from a button of its Host: see [Print a dashboard](embed-dashboard.md#print).

### A PDF on the server

To send a dashboard by e-mail or archive it, print it in a headless browser such as [Playwright](https://playwright.dev/), with the session of the person the PDF is for:

``` js
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
await page.goto('https://your.app/dashboards/sales', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => new Promise((resolve) => document.addEventListener('dashboard-rendered', resolve, { once: true })));
await page.pdf({ path: 'sales.pdf', format: 'A4', printBackground: true });
await browser.close();
```

`page.pdf()` prints as `Ctrl` + `P` does: see above. The PDF holds what the token may see.

## Language

The components speak the language of the page, or of the element around them: `lang="fr"` on a `<div>` puts this part of the page in French. Numbers, dates and currencies follow.

=== "Result"
    <div lang="fr" class="grid" markdown>

    <period-filter presets="all, 30d, 90d, ytd"></period-filter>

    <score-card title="Chiffre d'affaires" table="orders" measure="sum(revenue)" format="usd"></score-card>

    <bar-chart title="Chiffre d'affaires par pays" table="orders" measure="sum(revenue) as CA" by="country" format="eur" height="260px" download></bar-chart>

    <data-table title="Commandes par catégorie" table="orders" by="category" measure="count(*) as Commandes, sum(revenue) as CA" format="CA:eur" totals search page-size="3"></data-table>

    </div>

=== "HTML"
    ``` html
    <div lang="fr">
      <period-filter presets="all, 30d, 90d, ytd"></period-filter>
      <score-card title="Chiffre d'affaires" table="orders" measure="sum(revenue)" format="usd"></score-card>
      <bar-chart title="Chiffre d'affaires par pays" table="orders" measure="sum(revenue) as CA" by="country" format="eur" height="260px" download></bar-chart>
      <data-table title="Commandes par catégorie" table="orders" by="category" measure="count(*) as Commandes, sum(revenue) as CA" format="CA:eur" totals search page-size="3"></data-table>
    </div>
    ```

English and French are shipped; an app changes some texts or adds a language with `BIComponents.setMessages`. See [Language](theme.md#language) and [the dictionary](theme.md#the-dictionary).

## What every component does

- **It waits.** A grey placeholder is shown until the first answer, and the content is dimmed while a new one loads.
- **It says when there is nothing**: "No data" for an empty answer, in the [language](#language) of the page.
- **It shows its error**: an unknown table or measure, a refused query. The text comes from the database or from your server, and it is what to give back to a model that wrote the dashboard.
- **It filters the page**: a click on a value of its `by` dimension selects it, `Ctrl` / `Cmd` + click adds to the selection, a second click or a click on the background removes it. The clicked component keeps showing every value, with the selection highlighted.
- **Its legend filters too**, when it lists values of a dimension (a chart with `breakdown-by`, or a pie): a click on an item adds the value to the selection, a second click removes it. A chart with `breakdown-by` keeps showing every series, the selected ones in color and the others faded. A legend of measures, or of the comparison period, hides and shows the series.
- **Frozen figures do neither.** A component whose `table` cites a result of `query_data` (`table="q_..."`, rows written in the page, see [MCP server](mcp-server.md#frozen-figures-in-the-conversation)) is not interactive: a click on a bar, a slice, a legend or a row filters nothing, nothing shows a pointer or a selection, and the filters of the page do not change it. Tooltips, sorting and scrolling stay. A `<period-filter>`, `<value-filter>` or `<option-filter>` in a page with frozen figures is an error of the validator (`frozen-filter`). To explore, make a live dashboard.
- **It follows the theme** of the page: see [Theme, layout, formats, language](../guides/customization.md).
- **It is read by screen readers**: a chart is an image whose text says what it shows (its measures, its extremes, its total); the headers of a table are buttons that sort from the keyboard. See [Accessibility](theme.md#accessibility).

When no component fits, write the chart yourself: [Custom charts and scripts](../guides/custom-charts.md).

<script type="module" src="../../src/bi-components.js"></script>
