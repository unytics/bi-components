// The attributes of every tag of BI Components, for the React and Vue wrappers.
// Written by `npm run build` from src/manifest.js (scripts/wrapper_types.mjs): do not edit.
//
// A prop is an attribute in camelCase: breakdownBy for breakdown-by. true writes an attribute with no value
// (horizontal), false or undefined none; an object is written as JSON.

/** <bar-chart>: Compares a measure across the values of a dimension. */
export interface BarChartAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A time series: the measure per day, week, month, quarter or year, with no by. With table, on the date column. Without a value (or "auto"), follows the date_granularity option of the page. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | 'auto' | true | (string & {});
  /** A comparison with the period a year before, a month before, or just before. Without a value (or "auto"), follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | 'auto' | true | (string & {});
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** No name on the axes. */
  hideAxisNames?: boolean;
  /** A second dimension: one series per value. With one measure only. */
  breakdownBy?: string;
  /** With breakdown-by: how many series to keep, the biggest first (6). */
  breakdownLimit?: number | string;
  /** With breakdown-by or several measures: the series are added up. Without a value, their values; with "percent", their shares: each bar or point adds up to 100 %. */
  stacked?: 'percent' | true | (string & {});
  /** Dashed lines across the chart, each at a value with an optional label, or a band for a range: reference="100000:Target", reference="80000:Minimum, 100000:Target", reference="80000..100000:Target zone". */
  reference?: string;
  /** Small multiples: one small chart per value (12 at most), with the same axes; height is then the height of one (200px). With one measure, without breakdown-by. */
  repeatBy?: string;
  /** Like measure-option, for breakdown-by. */
  breakdownByOption?: string;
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
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A time series: the measure per day, week, month, quarter or year, with no by. With table, on the date column. Without a value (or "auto"), follows the date_granularity option of the page. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | 'auto' | true | (string & {});
  /** A comparison with the period a year before, a month before, or just before. Without a value (or "auto"), follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | 'auto' | true | (string & {});
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** No name on the axes. */
  hideAxisNames?: boolean;
  /** A second dimension: one series per value. With one measure only. */
  breakdownBy?: string;
  /** With breakdown-by: how many series to keep, the biggest first (6). */
  breakdownLimit?: number | string;
  /** With breakdown-by or several measures: the series are added up. Without a value, their values; with "percent", their shares: each bar or point adds up to 100 %. */
  stacked?: 'percent' | true | (string & {});
  /** Dashed lines across the chart, each at a value with an optional label, or a band for a range: reference="100000:Target", reference="80000:Minimum, 100000:Target", reference="80000..100000:Target zone". */
  reference?: string;
  /** Small multiples: one small chart per value (12 at most), with the same axes; height is then the height of one (200px). With one measure, without breakdown-by. */
  repeatBy?: string;
  /** Like measure-option, for breakdown-by. */
  breakdownByOption?: string;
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
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A time series: the measure per day, week, month, quarter or year, with no by. With table, on the date column. Without a value (or "auto"), follows the date_granularity option of the page. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | 'auto' | true | (string & {});
  /** A comparison with the period a year before, a month before, or just before. Without a value (or "auto"), follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | 'auto' | true | (string & {});
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** No name on the axes. */
  hideAxisNames?: boolean;
  /** A second dimension: one series per value. With one measure only. */
  breakdownBy?: string;
  /** With breakdown-by: how many series to keep, the biggest first (6). */
  breakdownLimit?: number | string;
  /** With breakdown-by or several measures: the series are added up. Without a value, their values; with "percent", their shares: each bar or point adds up to 100 %. */
  stacked?: 'percent' | true | (string & {});
  /** Dashed lines across the chart, each at a value with an optional label, or a band for a range: reference="100000:Target", reference="80000:Minimum, 100000:Target", reference="80000..100000:Target zone". */
  reference?: string;
  /** Small multiples: one small chart per value (12 at most), with the same axes; height is then the height of one (200px). With one measure, without breakdown-by. */
  repeatBy?: string;
  /** Like measure-option, for breakdown-by. */
  breakdownByOption?: string;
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
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A time series: the measure per day, week, month, quarter or year, with no by. With table, on the date column. Without a value (or "auto"), follows the date_granularity option of the page. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | 'auto' | true | (string & {});
  /** A comparison with the period a year before, a month before, or just before. Without a value (or "auto"), follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | 'auto' | true | (string & {});
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** No name on the axes. */
  hideAxisNames?: boolean;
  /** Values on the marks: labels alone writes each value (on a pie, with its share), "last" the name and last value at the end of each line instead of a legend, "total" the total above each stack. */
  labels?: 'last' | 'total' | true | (string & {});
  /** A color per series, by measure, value of breakdown-by or slice: colors="Web:#2563eb, Store:#f59e0b"; or the palette of the chart: colors="#2563eb, #f59e0b". #rgb, #rrggbb, a CSS color name or var(--name). */
  colors?: string;
  /** Measures shown in the tooltip, not drawn: tooltip="orders, avg_basket". Not with breakdown-by. */
  tooltip?: string;
}

/** <doughnut-chart>: A pie chart with a hole. */
export interface DoughnutChartAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A time series: the measure per day, week, month, quarter or year, with no by. With table, on the date column. Without a value (or "auto"), follows the date_granularity option of the page. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | 'auto' | true | (string & {});
  /** A comparison with the period a year before, a month before, or just before. Without a value (or "auto"), follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | 'auto' | true | (string & {});
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** No name on the axes. */
  hideAxisNames?: boolean;
  /** Values on the marks: labels alone writes each value (on a pie, with its share), "last" the name and last value at the end of each line instead of a legend, "total" the total above each stack. */
  labels?: 'last' | 'total' | true | (string & {});
  /** A color per series, by measure, value of breakdown-by or slice: colors="Web:#2563eb, Store:#f59e0b"; or the palette of the chart: colors="#2563eb, #f59e0b". #rgb, #rrggbb, a CSS color name or var(--name). */
  colors?: string;
  /** Measures shown in the tooltip, not drawn: tooltip="orders, avg_basket". Not with breakdown-by. */
  tooltip?: string;
}

/** <scatter-chart>: One point per value of by, placed by two measures, X then Y. 2000 points at most, unless limit says otherwise. */
export interface ScatterChartAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** No name on the axes. */
  hideAxisNames?: boolean;
  /** A third measure: the area of each point. */
  size?: string;
  /** A column that describes by (the region of a store): one color per value, with a legend. */
  color?: string;
}

/** <histogram-chart>: How the values of a number spread: one bar per bin, its rows counted (or a measure). The engine computes the bins. */
export interface HistogramChartAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What each bar shows: count(*) by default with table; required without. */
  measure?: string;
  /** The number to cut into bins: an amount, a duration. */
  by?: string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** No name on the axes. */
  hideAxisNames?: boolean;
  /** About how many bins (20): the width is a round number read from the bounds of by. */
  bins?: number | string;
  /** The width of each bin: bin-width="50". Required without table. */
  binWidth?: string;
}

/** <heatmap-chart>: A measure for each pair of values of two dimensions, as shades of a color. */
export interface HeatmapChartAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** Two dimensions, X then Y: by="weekday, hour". Or one, with time: by="store" time="month". A click filters on the first. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** No name on the axes. */
  hideAxisNames?: boolean;
  /** With one dimension in by: time on X, the values of by on Y. */
  time?: 'day' | 'week' | 'month' | 'quarter' | 'year' | 'auto' | (string & {});
}

/** <funnel-chart>: The steps of a process, each with its share of the first: one measure per step, or one measure by a dimension (biggest first, or in the order of sort-by). */
export interface FunnelChartAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
}

/** <waterfall-chart>: A bridge: a start, then changes up and down, and their total. Or one change per value of by, in its order. */
export interface WaterfallChartAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** The height of the chart (400px). */
  height?: string;
  /** No name on the axes. */
  hideAxisNames?: boolean;
  /** A last bar with the sum: total alone, or total="Revenue 2026" to name it. */
  total?: string | true;
}

/** <score-card>: A key figure with its title and, on demand, its variation, its trend and its progress to a target. */
export interface ScoreCardAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** A title above the component. */
  title?: string;
  /** A badge with the variation against the period a year before, a month before, or just before. Without a value (or "auto"), follows the period_comparison_method option of the page. With table, it needs a selected period and a date column. */
  compare?: 'year' | 'month' | 'previous' | 'auto' | true | (string & {});
  /** A short text after the badge: compare-label="vs last year". */
  compareLabel?: string;
  /** Which variation is green: up (default), down for a cost or a churn rate, none for a neutral badge. */
  good?: 'up' | 'down' | 'none' | (string & {});
  /** A small line under the value: the measure per day, week, month, quarter or year. Without a value (or "auto"), follows the date_granularity option of the page (month). With table, on the date column. */
  sparkline?: 'day' | 'week' | 'month' | 'quarter' | 'year' | 'auto' | true | (string & {});
  /** A number to reach, and its name after a colon: target="1200000:Budget". A progress bar and "82% of Budget" under the value. */
  target?: string;
}

/** <inline-value>: A value alone, to put in a sentence. */
export interface InlineValueAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** The dimension to split by. Clicking one of its values filters the other components. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
}

/** <data-table>: A table: dimensions, attributes, then measures. A click on a header sorts, a click on a row filters. */
export interface DataTableAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** What to compute: the name of a measure, or with table an SQL aggregate such as sum(revenue). "sum(revenue) as Revenue" names it. Bar, line, area, scatter, funnel and waterfall charts and tables take several, separated by commas: measure="revenue, margin_rate". */
  measure?: string;
  /** One or several dimensions: by="country, channel". A click on a row filters on the first. */
  by?: string;
  /** A measure or a dimension, with an optional direction: sort-by="revenue desc". */
  sortBy?: string;
  /** The number of rows. */
  limit?: number | string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A comparison with the period a year before, a month before, or just before. Without a value (or "auto"), follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | 'auto' | true | (string & {});
  /** The name of an option of the page whose value replaces measure (by-option: by; breakdown-by-option: breakdown-by), so an <option-filter> switches it. */
  measureOption?: string;
  /** Like measure-option, for by. */
  byOption?: string;
  /** A download button on the component: download alone offers every format it has (csv, xlsx, and png for a chart), download="csv" that one only. */
  download?: string | true;
  /** Columns that describe a dimension: attributes="city, manager". */
  attributes?: string;
  /** The height from which the table scrolls, under a fixed header. */
  maxHeight?: string;
  /** A total row, computed by the engine on everything the table covers, not on the rows loaded. With breakdown-by, a Total column too. */
  totals?: boolean;
  /** A dimension in columns: a group of columns per value, a column per measure in each. */
  breakdownBy?: string;
  /** With breakdown-by: how many values to show in columns, the biggest first with table (12). */
  breakdownLimit?: number | string;
  /** With two dimensions or more in by: a subtotal row, computed by the engine, before each group, which opens and closes. */
  subtotals?: boolean;
  /** A search box above the table. It filters the rows loaded, on the text of their cells. */
  search?: boolean;
  /** The rows loaded are shown by pages of this size, with previous and next buttons. */
  pageSize?: number | string;
  /** The grain of the sparkline columns of format. Without it (or "auto"), the date_granularity option of the page (month). With table, on the date column. */
  sparkline?: 'day' | 'week' | 'month' | 'quarter' | 'year' | 'auto' | (string & {});
  /** A link per row: link="https://shop.example.com/stores/{store}". Each {column} is the value of the row; the first column named shows it. http, https or relative only. In a sandboxed dashboard, only if the Host allows the address. */
  link?: string;
}

/** <period-filter>: The period of the page: presets and two dates. */
export interface PeriodFilterAttributes {
  /** Among all, today, yesterday, <N>d, <N>m (the last N days or months), wtd, mtd, qtd, ytd (to date), last_week, last_month, last_quarter, last_year; a label after a colon: presets="last_month:Previous month, ytd". */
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
  /** type="range": the bounds (min, max) and step of the slider. Without table, min and max are needed. */
  min?: string;
  /** type="range": the highest value. */
  max?: string;
  /** type="range": the step. */
  step?: string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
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
  /** A list (default), buttons or a checkbox. */
  type?: 'select' | 'segmented' | 'toggle' | (string & {});
  /** The values to offer: choices="week, month", or with labels choices="week:Week, month:Month". A toggle needs none: it gives true or false. */
  choices?: string;
  /** The text before the control. label="" for none. */
  label?: string;
  /** The value at start: default="month", default="true" for a toggle. */
  default?: string;
}

/** <url-state>: A page of your own: keeps the filters, the period and the options in the address, so a view can be shared as a link. Renders nothing. */
export interface UrlStateAttributes {
  /** For several dashboards in one page: prefix="sales" gives ?sales.f.region=North. */
  prefix?: string;
  /** query (default: ?f.region=North) or hash (#f.region=North), for a server that refuses parameters it does not know. */
  mode?: 'query' | 'hash' | (string & {});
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
  /** When the address does not end with it. */
  format?: 'parquet' | 'csv' | 'tsv' | 'json' | (string & {});
  /** A file of measures (JSON) for this table: components without table then ask for its measures and dimensions by name, measure="revenue" by="country". */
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

/** <bar-chart-grid>: One bar chart per dimension, to explore a table. */
export interface BarChartGridAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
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
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** A title above the component. */
  title?: string;
  /** An SQL condition for this component only. Refused in a sandboxed dashboard. */
  where?: string;
  /** The column the period of the page and time apply to, when it is not the one of the table. */
  dateColumn?: string;
  /** A comparison with the period a year before, a month before, or just before. Without a value (or "auto"), follows the period_comparison_method option of the page. */
  compare?: 'year' | 'month' | 'previous' | 'auto' | true | (string & {});
}

/** <tables-list>: Static page: the tables of the page. */
export interface TablesListAttributes {
  /** A title above the component. */
  title?: string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** The height from which the table scrolls, under a fixed header. */
  maxHeight?: string;
}

/** <table-columns>: Static page: the columns of a table and their types. */
export interface TableColumnsAttributes {
  /** The table to query. Its presence selects SQL expressions: measure and by are then SQL, computed by the database. */
  table?: string;
  /** A title above the component. */
  title?: string;
  /** eur, pct, int, dec or a currency (usd, gbp, currency:USD: any ISO 4217 code) for every measure, or a format per measure or column, followed by how it is drawn: format="revenue:eur, margin_rate:pct:line:right". Charts draw line (over bars) and right (a second axis); tables bar, heatmap, delta (cells), sparkline (a line over time in the next column) and a width (store:14em). Tables and key figures take rules, the first that matches colors the value: margin_rate:pct:bad<0.1:good>=0.3 (good, bad, warn; <, <=, >, >=, =). Key figures take one format, or a spreadsheet pattern such as #,##0. */
  format?: string;
  /** The height from which the table scrolls, under a fixed header. */
  maxHeight?: string;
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
  'inline-value': InlineValueAttributes;
  'data-table': DataTableAttributes;
  'period-filter': PeriodFilterAttributes;
  'value-filter': ValueFilterAttributes;
  'option-filter': OptionFilterAttributes;
  'url-state': UrlStateAttributes;
  'source-table': SourceTableAttributes;
  'source-view': SourceViewAttributes;
  'source-api': SourceApiAttributes;
  'bar-chart-grid': BarChartGridAttributes;
  'tables-list': TablesListAttributes;
  'table-columns': TableColumnsAttributes;
}
