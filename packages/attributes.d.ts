// The attributes of every tag of BI Components, for the React and Vue wrappers.
// Written by `npm run build` from src/manifest.js (scripts/wrapper_types.mjs): do not edit.
//
// A prop is an attribute in camelCase: breakdownBy for breakdown-by. true writes an attribute with no value
// (horizontal), false or undefined none; an object is written as JSON.

/** <bar-chart>: Compares a measure across the values of a dimension. */
export interface BarChartAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A time series, with no by. With table, on the date column. Without a value, follows the date_granularity option of the page. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | true | (string & {});
  /** A comparison with the period a year before, a month before, or just before, or a comparison the engine declares (yoy_364): a second series on a chart (with by too), a column in a table. Without a value, follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | true | (string & {});
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** A second dimension: one series per value. With one measure only. */
  breakdownBy?: string;
  /** With breakdown-by: how many series to keep, the biggest first (6). */
  breakdownLimit?: number | string;
  /** With breakdown-by or several measures: the series add up. Without a value, their values; "percent": their shares of 100 %. */
  stacked?: 'percent' | true | (string & {});
  /** Dashed lines across the chart at values, with labels, or a band: reference="80000:Minimum, 100000:Target", reference="80000..100000:Target zone". */
  reference?: string;
  /** Small multiples: one small chart per value (12 at most), with the same axes; height is then the height of one (200px). With one measure, without breakdown-by. */
  repeatBy?: string;
  /** Values on the marks: labels alone writes each value (on a pie, with its share), "last" the name and last value at the end of each line instead of a legend, "total" the total above each stack. */
  labels?: 'last' | 'total' | true | (string & {});
  /** Bounds and scale of the value axis: axis="0..120000", axis="..1" (a maximum only), axis="log"; a second group for the right axis: axis="0..150000, right 0..1". */
  axis?: string;
  /** A color per series, by measure, value of breakdown-by or slice: colors="Web:#2563eb, Store:#f59e0b"; or the palette of the chart: colors="#2563eb, #f59e0b". #rgb, #rrggbb, a CSS color name or var(--name). */
  colors?: string;
  /** Texts on the label axis: a line at a date or a label, a band over a range: annotations="2026-03-01..2026-03-15:Spring sale, 2026-06-12:Launch". */
  annotations?: string;
  /** Measures shown in the tooltip, not drawn: tooltip="orders, avg_basket". Not with breakdown-by. */
  tooltip?: string;
  /** Horizontal bars: a ranking, the biggest values first. */
  horizontal?: boolean;
}

/** <line-chart>: A trend over time. */
export interface LineChartAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A time series, with no by. With table, on the date column. Without a value, follows the date_granularity option of the page. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | true | (string & {});
  /** A comparison with the period a year before, a month before, or just before, or a comparison the engine declares (yoy_364): a second series on a chart (with by too), a column in a table. Without a value, follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | true | (string & {});
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** A second dimension: one series per value. With one measure only. */
  breakdownBy?: string;
  /** With breakdown-by: how many series to keep, the biggest first (6). */
  breakdownLimit?: number | string;
  /** With breakdown-by or several measures: the series add up. Without a value, their values; "percent": their shares of 100 %. */
  stacked?: 'percent' | true | (string & {});
  /** Dashed lines across the chart at values, with labels, or a band: reference="80000:Minimum, 100000:Target", reference="80000..100000:Target zone". */
  reference?: string;
  /** Small multiples: one small chart per value (12 at most), with the same axes; height is then the height of one (200px). With one measure, without breakdown-by. */
  repeatBy?: string;
  /** Values on the marks: labels alone writes each value (on a pie, with its share), "last" the name and last value at the end of each line instead of a legend, "total" the total above each stack. */
  labels?: 'last' | 'total' | true | (string & {});
  /** Bounds and scale of the value axis: axis="0..120000", axis="..1" (a maximum only), axis="log"; a second group for the right axis: axis="0..150000, right 0..1". */
  axis?: string;
  /** A color per series, by measure, value of breakdown-by or slice: colors="Web:#2563eb, Store:#f59e0b"; or the palette of the chart: colors="#2563eb, #f59e0b". #rgb, #rrggbb, a CSS color name or var(--name). */
  colors?: string;
  /** Texts on the label axis: a line at a date or a label, a band over a range: annotations="2026-03-01..2026-03-15:Spring sale, 2026-06-12:Launch". */
  annotations?: string;
  /** Measures shown in the tooltip, not drawn: tooltip="orders, avg_basket". Not with breakdown-by. */
  tooltip?: string;
}

/** <area-chart>: A line chart whose series are filled: volumes over time, and with stacked their sum or their shares. */
export interface AreaChartAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A time series, with no by. With table, on the date column. Without a value, follows the date_granularity option of the page. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | true | (string & {});
  /** A comparison with the period a year before, a month before, or just before, or a comparison the engine declares (yoy_364): a second series on a chart (with by too), a column in a table. Without a value, follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | true | (string & {});
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** A second dimension: one series per value. With one measure only. */
  breakdownBy?: string;
  /** With breakdown-by: how many series to keep, the biggest first (6). */
  breakdownLimit?: number | string;
  /** With breakdown-by or several measures: the series add up. Without a value, their values; "percent": their shares of 100 %. */
  stacked?: 'percent' | true | (string & {});
  /** Dashed lines across the chart at values, with labels, or a band: reference="80000:Minimum, 100000:Target", reference="80000..100000:Target zone". */
  reference?: string;
  /** Small multiples: one small chart per value (12 at most), with the same axes; height is then the height of one (200px). With one measure, without breakdown-by. */
  repeatBy?: string;
  /** Values on the marks: labels alone writes each value (on a pie, with its share), "last" the name and last value at the end of each line instead of a legend, "total" the total above each stack. */
  labels?: 'last' | 'total' | true | (string & {});
  /** Bounds and scale of the value axis: axis="0..120000", axis="..1" (a maximum only), axis="log"; a second group for the right axis: axis="0..150000, right 0..1". */
  axis?: string;
  /** A color per series, by measure, value of breakdown-by or slice: colors="Web:#2563eb, Store:#f59e0b"; or the palette of the chart: colors="#2563eb, #f59e0b". #rgb, #rrggbb, a CSS color name or var(--name). */
  colors?: string;
  /** Texts on the label axis: a line at a date or a label, a band over a range: annotations="2026-03-01..2026-03-15:Spring sale, 2026-06-12:Launch". */
  annotations?: string;
  /** Measures shown in the tooltip, not drawn: tooltip="orders, avg_basket". Not with breakdown-by. */
  tooltip?: string;
}

/** <pie-chart>: The share of each value of a dimension. */
export interface PieChartAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A time series, with no by. With table, on the date column. Without a value, follows the date_granularity option of the page. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | true | (string & {});
  /** A comparison with the period a year before, a month before, or just before, or a comparison the engine declares (yoy_364): a second series on a chart (with by too), a column in a table. Without a value, follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | true | (string & {});
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** Values on the marks: labels alone writes each value (on a pie, with its share), "last" the name and last value at the end of each line instead of a legend, "total" the total above each stack. */
  labels?: 'last' | 'total' | true | (string & {});
  /** A color per series, by measure, value of breakdown-by or slice: colors="Web:#2563eb, Store:#f59e0b"; or the palette of the chart: colors="#2563eb, #f59e0b". #rgb, #rrggbb, a CSS color name or var(--name). */
  colors?: string;
  /** Measures shown in the tooltip, not drawn: tooltip="orders, avg_basket". Not with breakdown-by. */
  tooltip?: string;
}

/** <doughnut-chart>: A pie chart with a hole. */
export interface DoughnutChartAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A time series, with no by. With table, on the date column. Without a value, follows the date_granularity option of the page. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | true | (string & {});
  /** A comparison with the period a year before, a month before, or just before, or a comparison the engine declares (yoy_364): a second series on a chart (with by too), a column in a table. Without a value, follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | true | (string & {});
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** Values on the marks: labels alone writes each value (on a pie, with its share), "last" the name and last value at the end of each line instead of a legend, "total" the total above each stack. */
  labels?: 'last' | 'total' | true | (string & {});
  /** A color per series, by measure, value of breakdown-by or slice: colors="Web:#2563eb, Store:#f59e0b"; or the palette of the chart: colors="#2563eb, #f59e0b". #rgb, #rrggbb, a CSS color name or var(--name). */
  colors?: string;
  /** Measures shown in the tooltip, not drawn: tooltip="orders, avg_basket". Not with breakdown-by. */
  tooltip?: string;
}

/** <scatter-chart>: One point per value of by, placed by two measures, X then Y. 2000 points at most, unless limit says otherwise. */
export interface ScatterChartAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A third measure: the area of each point. */
  size?: string;
  /** A column that describes by (the region of a store): one color per value, with a legend. */
  color?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A title above the component. */
  title?: string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
}

/** <histogram-chart>: How the values of a number spread: one bar per bin, its rows counted (or a measure). The engine computes the bins. */
export interface HistogramChartAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What each bar shows: count(*) by default with table; without table, required: a measure that counts, such as orders. */
  measure?: string;
  /** The number to cut into bins: an amount, a duration. */
  by?: string;
  /** About how many bins (20): the width is a round number read from the bounds of by. */
  bins?: number | string;
  /** The width of each bin: bin-width="50". Required without table. */
  binWidth?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A title above the component. */
  title?: string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
}

/** <heatmap-chart>: A measure for each pair of values of two dimensions, as shades of a color. */
export interface HeatmapChartAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** Two dimensions, X then Y: by="weekday, hour". Or one, with time: by="store" time="month". A click filters on the first. */
  by?: string;
  /** With one dimension in by: time on X, the values of by on Y. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | (string & {});
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A title above the component. */
  title?: string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
}

/** <funnel-chart>: The steps of a process, each with its share of the first: one measure per step, or one measure by a dimension (biggest first, or in the order of sort-by). */
export interface FunnelChartAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A title above the component. */
  title?: string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
}

/** <waterfall-chart>: A bridge: a start, then changes up and down, and their total. Or one change per value of by, in its order. */
export interface WaterfallChartAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A last bar with the sum: total alone, or total="Revenue 2026" to name it. */
  total?: string | true;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A title above the component. */
  title?: string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
}

/** <score-card>: A key figure with its title and, on demand, its variation, its trend and its progress to a target. */
export interface ScoreCardAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A title above the component. */
  title?: string;
  /** The change against a period, as compare above, without a value too; with table, it needs a selected period and a date column. */
  compare?: 'year' | 'month' | 'previous' | true | (string & {});
  /** A short text after the change: compare-label="vs last year". */
  compareLabel?: string;
  /** How the change reads: ratio (+6.7%, default), or absolute, in the unit of the measure: +2.0 pts for a pct, +3 for a count. */
  variation?: 'ratio' | 'absolute' | (string & {});
  /** Which change is good news, in green: up (default), down for a cost or a churn rate, none for no colour. */
  good?: 'up' | 'down' | 'none' | (string & {});
  /** A small line under the value, per grain as time (without a value: the date_granularity option, else month). */
  sparkline?: 'day' | 'week' | 'month' | 'quarter' | 'year' | true | (string & {});
  /** A number to reach, and its name after a colon: target="1200000:Budget". A progress bar and "82% of Budget" under the value. */
  target?: string;
  /** A big value shortened, €190.5K for €190,466 (from 10,000), with a named format. */
  compact?: boolean;
  /** With sparkline, compare and named measures: the period compared too, dashed behind the line. */
  sparklineCompare?: boolean;
  /** With compare: the change in the unit of the measure before its ratio, +€5,951 +3.2%. */
  delta?: boolean;
  /** A view value a click writes with the measure of the card: sets="measure", read elsewhere as measure="$measure". The card is tinted while it is the one chosen. */
  sets?: string;
  /** With sets: the card is the one chosen, whatever the view says (a template writes it on its default). */
  selected?: boolean;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
}

/** <bi-value>: A figure in a sentence: in <bi-markdown>, a <p>, a <li>, a heading or a cell. The value, its change, or both. */
export interface BiValueAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** The change against a period, as compare above, without a value too; with table, it needs a selected period and a date column. */
  compare?: 'year' | 'month' | 'previous' | true | (string & {});
  /** What it writes: the value (default), the change (+4.2% then compare-label), both (default with compare: "€851,204 (+4.2% vs last year)"), or the value of the period compared. */
  show?: 'value' | 'change' | 'both' | 'previous' | (string & {});
  /** A short text after the change: compare-label="vs last year". */
  compareLabel?: string;
  /** How the change reads: ratio (+6.7%, default), or absolute, in the unit of the measure: +2.0 pts for a pct, +3 for a count. */
  variation?: 'ratio' | 'absolute' | (string & {});
  /** Which change is good news, in green: up (default), down for a cost or a churn rate, none for no colour. */
  good?: 'up' | 'down' | 'none' | (string & {});
}

/** <data-table>: A table: dimensions, attributes, then measures. A click on a header sorts, a click on a row filters. */
export interface DataTableAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** One or several dimensions: by="country, channel". A click on a row filters on the first. */
  by?: string;
  /** Columns that describe a dimension: attributes="city, manager". */
  attributes?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A comparison with the period a year before, a month before, or just before, or a comparison the engine declares (yoy_364): a second series on a chart (with by too), a column in a table. Without a value, follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | true | (string & {});
  /** A download button: download alone offers every format of the component (csv, xlsx, png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height from which the table scrolls, under a fixed header. */
  maxHeight?: string;
  /** How the change reads: ratio (+6.7%, default), or absolute, in the unit of the measure: +2.0 pts for a pct, +3 for a count. */
  variation?: 'ratio' | 'absolute' | (string & {});
  /** A total row, computed by the engine on everything the table covers, not on the rows loaded. With breakdown-by, a Total column too. */
  totals?: boolean;
  /** A dimension in columns: a group of columns per value, a column per measure in each. */
  breakdownBy?: string;
  /** With breakdown-by: how many values to show in columns, the biggest first with table (12). */
  breakdownLimit?: number | string;
  /** With two dimensions or more in by: a subtotal row, computed by the engine, before each group, which opens and closes. With totals, the total row too. */
  subtotals?: boolean;
  /** A search box above the table. It filters the rows loaded, on the text of their cells. */
  search?: boolean;
  /** The rows loaded are shown by pages of this size, with previous and next buttons. */
  pageSize?: number | string;
  /** The grain of the sparkline columns of format, as time (without a value: the date_granularity option, else month). */
  sparkline?: 'day' | 'week' | 'month' | 'quarter' | 'year' | true | (string & {});
  /** A link per row: link="https://shop.example.com/stores/{store}". Each {column} is the value of the row; the first column named shows it. http, https or relative only. In a sandboxed dashboard, only if the Host allows the address. */
  link?: string;
}

/** <leaderboard-table>: The values of a dimension ranked by a measure: a bar each, the share of the total, the change against the period compared. A click filters the page, Ctrl / Cmd + click keeps only that value. */
export interface LeaderboardTableAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension ranked. Its own filter is left out of the query: every value stays, the selected ones checked. */
  by?: string;
  /** Other measures as columns, after the change: columns="orders, avg_order_value". */
  columns?: string;
  /** The values shown (7); the selected values beyond them are added under a rule. */
  limit?: number | string;
  /** The change against a period, as compare above, without a value too; with table, it needs a selected period and a date column. */
  compare?: 'year' | 'month' | 'previous' | true | (string & {});
  /** The order: sort-by="revenue desc" (the measure, biggest first). sort-by="$sort|revenue desc" makes the headers sort, writing the view value sort. */
  sortBy?: string;
  /** search="$search": a search box that writes the view value search; the engine answers the values that contain it. */
  search?: string;
  /** A view value the title writes with by when clicked: sets="dimension". */
  sets?: string;
  /** Select all and Exclude buttons above the table. */
  tools?: boolean;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
}

/** <period-table>: A measure by period, a column per period: the total and its change, then the period before and the change, or a row per value of a dimension (a click filters the page). */
export interface PeriodTableAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The period of a column: day, week, month (by default), quarter or year. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | (string & {});
  /** A row per value of this dimension, its first values by the measure, then the selected ones. A click on a row filters the page. */
  by?: string;
  /** The values of by shown (7). */
  limit?: number | string;
  /** The change against a period, as compare above, without a value too; with table, it needs a selected period and a date column. */
  compare?: 'year' | 'month' | 'previous' | true | (string & {});
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
}

/** <active-filters>: The filters of the page as pills: a click on a pill turns its values into an exclusion and back, its cross removes it, Clear filters removes them all. */
export interface ActiveFiltersAttributes {
  /** The names of the dimensions: labels="country:Country, channel:Sales channel". Without, from their names. */
  labels?: string;
  /** A click on a pill turns its values into an exclusion and back (on by default; exclude="false" for none). */
  exclude?: boolean;
}

/** <bar-chart-grid>: One bar chart per dimension, to explore a table. */
export interface BarChartGridAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimensions, one chart each. With table and without by: every text column. */
  by?: string;
  /** One line chart per grain: time="month", or time="week, month". With table, on the date column. */
  time?: (string & {});
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** Horizontal bars: a ranking, the biggest values first. */
  horizontal?: boolean;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A comparison with the period a year before, a month before, or just before, or a comparison the engine declares (yoy_364): a second series on a chart (with by too), a column in a table. Without a value, follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | true | (string & {});
}

/** <measures-explorer>: Explores every measure by every dimension: key figures and their trend, a leaderboard per dimension with changes and shares, the table of a dimension, a measure over time. A click filters the page. */
export interface MeasuresExplorerAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** Several measures; without it, every one the engine declares (count(*) with table). */
  measure?: string;
  /** A leaderboard per dimension; without it, every one the engine declares (the text columns with table). */
  by?: string;
  /** The grain of the time series (without a value: the date_granularity option; absent: from the period). */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | true | (string & {});
  /** The comparison shown at start, as compare above; the toolbar switches it. */
  compare?: 'year' | 'month' | 'previous' | (string & {});
  /** The values of each leaderboard (7). */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
}

/** <tables-list>: Static page: the tables of the page. */
export interface TablesListAttributes {
  /** A title above the component. */
  title?: string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** The height from which the table scrolls, under a fixed header. */
  maxHeight?: string;
}

/** <table-columns>: Static page: the columns of a table and their types. */
export interface TableColumnsAttributes {
  /** The table to query: measure and by are then SQL, computed by the database. */
  table?: string;
  /** A title above the component. */
  title?: string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** The height from which the table scrolls, under a fixed header. */
  maxHeight?: string;
}

/** <period-filter>: The period of the page: presets and two dates. */
export interface PeriodFilterAttributes {
  /** Among all, today, yesterday, <N>d, <N>m (the last N days or months), wtd, mtd, qtd, ytd (to date), last_week, last_month, last_quarter, last_year; a label after a colon: presets="last_month:Previous month, ytd". Without a label, it is written in the language of the page. */
  presets?: string;
  /** The last day of the presets, when it is not today: YYYY-MM-DD. */
  max?: string;
  /** The period at start: a preset, or two dates separated by a comma. */
  default?: string;
  /** The components wait for a period: a message asks for one. */
  required?: boolean;
}

/** <value-filter>: A filter on the values of a dimension. */
export interface ValueFilterAttributes {
  /** The dimension to filter on. */
  dimension?: string;
  /** A list (default), buttons, a checkbox, from and to over a slider (numbers), or a text the values contain. */
  type?: 'select' | 'segmented' | 'toggle' | 'range' | 'text' | (string & {});
  /** The values to offer: choices="Web, Store", or with labels choices="web:Online, store:In store". Without it, the values are read from the data. */
  choices?: string;
  /** Where to read the values (or the bounds of a range), with SQL expressions. */
  table?: string;
  /** The text before the control. label="" for none. */
  label?: string;
  /** A list that takes several values. */
  multiple?: boolean;
  /** A list with a search field, for many values: type, then arrows and Enter. */
  searchable?: boolean;
  /** The values offered follow the filters on these dimensions: depends-on="country". "*": every other filter and the period. */
  dependsOn?: string;
  /** For a toggle: the value it filters on. */
  value?: string;
  /** type="range": the lowest value. Without table, min and max are needed. */
  min?: string;
  /** type="range": the highest value. */
  max?: string;
  /** type="range": the step. */
  step?: string;
  /** eur, pct, int, dec or a currency (usd, gbp: any ISO 4217 code) for every measure, or one per measure or column, then how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts: line (over bars), right (a second axis). Tables: bar, heatmap, delta (cells), sparkline (a line over time in the next column), a width (store:14em). Tables and key figures take rules; the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures: eur, revenue:eur or a spreadsheet pattern (#,##0). */
  format?: string;
  /** The components wait for a value: a message asks for one. Not an access rule. */
  required?: boolean;
  /** The selection at start: default="Web", default="Web, Store"; a range default="10, 100", a text default="dup". */
  default?: string;
}

/** <option-filter>: A switch for an option of the page: the time of the charts, the comparison, or a business option the server reads. */
export interface OptionFilterAttributes {
  /** The option: date_granularity (what time and sparkline follow), period_comparison_method (what compare follows: year, month, previous), or a name the server reads. */
  option?: string;
  /** Instead of option, a value of the view that attributes read as $name: variable="grain" for time="$grain|week". It is never sent to the server. */
  variable?: string;
  /** A list (default), buttons or a checkbox. */
  type?: 'select' | 'segmented' | 'toggle' | (string & {});
  /** The values to offer: choices="week, month", or with labels choices="week:Week, month:Month". A toggle needs none: it gives true or false. */
  choices?: string;
  /** The text before the control. label="" for none. */
  label?: string;
  /** The value at start: default="month", default="true" for a toggle. */
  default?: string;
}

/** <tab-group>: Tabs: one <section> at a time, named by its first heading. */
export interface TabGroupAttributes {
}

/** <bi-markdown>: Commentary in Markdown, where a block goes: ## headings, paragraphs, **bold**, *italic*, [links](https://...), - and 1. lists, > quotes. Every figure is a <bi-value>, never typed. Write &lt; before a letter. No HTML, tables or images inside. */
export interface BiMarkdownAttributes {
}

/** <bi-row>: Side by side, stacked on a narrow screen. Elsewhere, the page lays the tags out in order: no CSS. */
export interface BiRowAttributes {
}

/** <bi-dashboard>: A page of your own: its children get the layout of a dashboard, as the <body> of a frame does. */
export interface BiDashboardAttributes {
}

/** <url-state>: A page of your own: keeps the filters, the period and the options in the address, so a view can be shared as a link. Renders nothing. */
export interface UrlStateAttributes {
  /** For several dashboards in one page: prefix="sales" gives ?sales.f.region=North. */
  prefix?: string;
  /** query (default: ?f.region=North) or hash (#f.region=North), for a server that refuses parameters it does not know. */
  mode?: 'query' | 'hash' | (string & {});
}

/** <static-data>: Rows of the page, in JSON, for any component with table="gaps" by="country" measure="gap" (column names, no expression): what a <script type="dashboard"> computed, or a few targets. Shown as they are: one row per value of by, no filter, period, compare or total. In innerHTML, dashboard.escape(JSON.stringify(rows)). Figures of the database are queried, never copied here. */
export interface StaticDataAttributes {
  /** What table names: letters, digits and _. */
  name?: string;
}

/** <source-table>: Static page: a file queried in the browser, used as table="name"; with measures-file, its named measures too. */
export interface SourceTableAttributes {
  /** The name components use in table="...". */
  name?: string;
  /** A Parquet, CSV or JSON file, or an API that returns JSON. */
  url?: string;
  /** The columns to keep or compute, as in an SQL select. * by default. */
  columns?: string;
  /** The column the period of the page applies to. */
  dateColumn?: string;
  /** Else guessed: extension, type, bytes. */
  format?: 'parquet' | 'csv' | 'tsv' | 'json' | (string & {});
  /** A file of measures (JSON) for this table: components without table then ask for its measures and dimensions by name. */
  measuresFile?: string;
}

/** <source-view>: Static page: an SQL query on the source tables, used as table="name". */
export interface SourceViewAttributes {
  /** The name components use in table="...". */
  name?: string;
  /** The column the period of the page applies to. */
  dateColumn?: string;
}

/** <source-api>: Your backend: the queries of the page go to this address, one POST per batch. */
export interface SourceApiAttributes {
  /** Where the queries go, relative to the page. */
  url?: string;
  /** A JSON object added to every request. */
  body?: string | Record<string, unknown> | unknown[];
  /** same-origin (default), or include for an API on another site. */
  credentials?: 'same-origin' | 'include' | 'omit' | (string & {});
}

/** <source-cube>: Cube, called from the browser: the queries of the page go to its REST API, with a token for the viewer. */
export interface SourceCubeAttributes {
  /** The REST API of Cube (.../cubejs-api/v1). */
  url?: string;
  /** An address of your backend that gives a token for the viewer, asked again before it expires. */
  tokenUrl?: string;
  /** A token written in the page: public data only. */
  token?: string;
  /** The Cube time dimension of time series, when Cube has several. */
  timeDimension?: string;
}

/** <source-supabase>: Supabase, called from the browser with the session of the signed-in user: row-level security decides the rows. */
export interface SourceSupabaseAttributes {
  /** The project, https://<project>.supabase.co. */
  url?: string;
  /** The anon (publishable) key of the project: public, sent as apikey. */
  anonKey?: string;
  /** An address of your backend that gives the JWT of the user, without a supabase-js session. */
  tokenUrl?: string;
  /** A JWT written in the page: tests and demos only. */
  token?: string;
  /** Where supabase-js keeps the session: sb-<project>-auth-token by default. */
  storageKey?: string;
  /** The path of the REST API: /rest/v1 by default, "" for a PostgREST served at the url itself. */
  restPath?: string;
}

/** <output-email>: An email: key figures and tables as text, charts as images, files of other outputs attached. */
export interface OutputEmailAttributes {
  /** What the output takes: selectors separated by commas (a tag, #id, .class, [attr], and descendants: "#detail bar-chart"), in the order of the page. Without it, the whole page. */
  include?: string;
  /** The heading of the card or mail, the name of the file: the first <h1> by default. */
  title?: string;
  /** The https address of "Open the dashboard". No button without it (the render may give it). */
  link?: string;
  /** The rows of each <data-table> (email 25, Teams 10, Slack 20, Google Chat 10 by default). */
  maxRows?: number | string;
  /** The language of its texts and formats (en, fr): the lang of the page by default. */
  lang?: string;
  /** The IANA time zone of today, of the period and of "Data at" (UTC by default). */
  timezone?: string;
  /** The subject: the title by default. {period}, {as_of} and {title} are replaced; never a figure. */
  subject?: string;
  /** The text a mailbox shows after the subject: the selection by default. */
  preheader?: string;
  /** The #ids of <output-xlsx> and <output-png> to attach: attach="#data, #chart". */
  attach?: string;
}

/** <output-teams>: A Microsoft Teams card (Adaptive Card 1.5), with the charts Teams draws. */
export interface OutputTeamsAttributes {
  /** What the output takes: selectors separated by commas (a tag, #id, .class, [attr], and descendants: "#detail bar-chart"), in the order of the page. Without it, the whole page. */
  include?: string;
  /** The heading of the card or mail, the name of the file: the first <h1> by default. */
  title?: string;
  /** The https address of "Open the dashboard". No button without it (the render may give it). */
  link?: string;
  /** The rows of each <data-table> (email 25, Teams 10, Slack 20, Google Chat 10 by default). */
  maxRows?: number | string;
  /** The language of its texts and formats (en, fr): the lang of the page by default. */
  lang?: string;
  /** The IANA time zone of today, of the period and of "Data at" (UTC by default). */
  timezone?: string;
}

/** <output-slack>: A Slack message for a bot (Block Kit), with the charts and tables Slack draws. */
export interface OutputSlackAttributes {
  /** What the output takes: selectors separated by commas (a tag, #id, .class, [attr], and descendants: "#detail bar-chart"), in the order of the page. Without it, the whole page. */
  include?: string;
  /** The heading of the card or mail, the name of the file: the first <h1> by default. */
  title?: string;
  /** The https address of "Open the dashboard". No button without it (the render may give it). */
  link?: string;
  /** The rows of each <data-table> (email 25, Teams 10, Slack 20, Google Chat 10 by default). */
  maxRows?: number | string;
  /** The language of its texts and formats (en, fr): the lang of the page by default. */
  lang?: string;
  /** The IANA time zone of today, of the period and of "Data at" (UTC by default). */
  timezone?: string;
  /** The notification text: the title and the first key figure by default. */
  text?: string;
}

/** <output-google-chat>: A Google Chat card: key figures, charts as text bars, tables as grids. */
export interface OutputGoogleChatAttributes {
  /** What the output takes: selectors separated by commas (a tag, #id, .class, [attr], and descendants: "#detail bar-chart"), in the order of the page. Without it, the whole page. */
  include?: string;
  /** The heading of the card or mail, the name of the file: the first <h1> by default. */
  title?: string;
  /** The https address of "Open the dashboard". No button without it (the render may give it). */
  link?: string;
  /** The rows of each <data-table> (email 25, Teams 10, Slack 20, Google Chat 10 by default). */
  maxRows?: number | string;
  /** The language of its texts and formats (en, fr): the lang of the page by default. */
  lang?: string;
  /** The IANA time zone of today, of the period and of "Data at" (UTC by default). */
  timezone?: string;
}

/** <output-xlsx>: An Excel file: a sheet per chart or table (every row), key figures, and an About sheet. */
export interface OutputXlsxAttributes {
  /** What the output takes: selectors separated by commas (a tag, #id, .class, [attr], and descendants: "#detail bar-chart"), in the order of the page. Without it, the whole page. */
  include?: string;
  /** The heading of the card or mail, the name of the file: the first <h1> by default. */
  title?: string;
  /** The https address of "Open the dashboard". No button without it (the render may give it). */
  link?: string;
  /** The rows of each <data-table> (email 25, Teams 10, Slack 20, Google Chat 10 by default). */
  maxRows?: number | string;
  /** The language of its texts and formats (en, fr): the lang of the page by default. */
  lang?: string;
  /** The IANA time zone of today, of the period and of "Data at" (UTC by default). */
  timezone?: string;
  /** The name of the file, without extension: the title by default. */
  fileName?: string;
}

/** <output-png>: A PNG image per chart. */
export interface OutputPngAttributes {
  /** What the output takes: selectors separated by commas (a tag, #id, .class, [attr], and descendants: "#detail bar-chart"), in the order of the page. Without it, the whole page. */
  include?: string;
  /** The heading of the card or mail, the name of the file: the first <h1> by default. */
  title?: string;
  /** The https address of "Open the dashboard". No button without it (the render may give it). */
  link?: string;
  /** The rows of each <data-table> (email 25, Teams 10, Slack 20, Google Chat 10 by default). */
  maxRows?: number | string;
  /** The language of its texts and formats (en, fr): the lang of the page by default. */
  lang?: string;
  /** The IANA time zone of today, of the period and of "Data at" (UTC by default). */
  timezone?: string;
  /** The name of the file, without extension: the title by default. */
  fileName?: string;
  /** The width of the image in pixels, 300 to 2000 (1200). */
  width?: number | string;
}

/** Every tag, with the interface of its attributes */
export interface TagAttributes {
  'bar-chart': BarChartAttributes;
  'line-chart': LineChartAttributes;
  'area-chart': AreaChartAttributes;
  'pie-chart': PieChartAttributes;
  'doughnut-chart': DoughnutChartAttributes;
  'scatter-chart': ScatterChartAttributes;
  'histogram-chart': HistogramChartAttributes;
  'heatmap-chart': HeatmapChartAttributes;
  'funnel-chart': FunnelChartAttributes;
  'waterfall-chart': WaterfallChartAttributes;
  'score-card': ScoreCardAttributes;
  'bi-value': BiValueAttributes;
  'data-table': DataTableAttributes;
  'leaderboard-table': LeaderboardTableAttributes;
  'period-table': PeriodTableAttributes;
  'active-filters': ActiveFiltersAttributes;
  'bar-chart-grid': BarChartGridAttributes;
  'measures-explorer': MeasuresExplorerAttributes;
  'tables-list': TablesListAttributes;
  'table-columns': TableColumnsAttributes;
  'period-filter': PeriodFilterAttributes;
  'value-filter': ValueFilterAttributes;
  'option-filter': OptionFilterAttributes;
  'tab-group': TabGroupAttributes;
  'bi-markdown': BiMarkdownAttributes;
  'bi-row': BiRowAttributes;
  'bi-dashboard': BiDashboardAttributes;
  'url-state': UrlStateAttributes;
  'static-data': StaticDataAttributes;
  'source-table': SourceTableAttributes;
  'source-view': SourceViewAttributes;
  'source-api': SourceApiAttributes;
  'source-cube': SourceCubeAttributes;
  'source-supabase': SourceSupabaseAttributes;
  'output-email': OutputEmailAttributes;
  'output-teams': OutputTeamsAttributes;
  'output-slack': OutputSlackAttributes;
  'output-google-chat': OutputGoogleChatAttributes;
  'output-xlsx': OutputXlsxAttributes;
  'output-png': OutputPngAttributes;
}
