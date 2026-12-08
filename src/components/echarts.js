import * as echarts from 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.esm.min.js';
import { ChartElement, followDashboard, t } from './base_chart.js';
import { DEFAULT_PALETTE } from '../dashboard.js';
import { formatValue, parseFormat } from '../format.js';
import { displayName, selectedValues, splitList } from '../query_spec.js';
import { axisBounds, buildSeries, checkSeriesOptions, parseReferences, toPercent } from './series.js';
import { drawPanels, panelsCss } from './panels.js';


// ---------------------------------------------------------------------------
// ECharts theme "app": follows `window.dashboard.theme` (light / dark + palette) and the
// DaisyUI CSS variables of the page when present. Custom charts can use it too:
//
//   const chart = window.echarts.init(element, 'app');
// ---------------------------------------------------------------------------

// Resolves a CSS variable to a plain `rgba(...)` string ECharts can manipulate
// (DaisyUI colors are written in oklch).
let colorContext;  // one canvas for every conversion

function cssColor(variable, fallback) {
  const probe = document.createElement('span');
  probe.style.cssText = `display: none; color: var(${variable}, ${fallback})`;
  document.documentElement.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  colorContext = colorContext || document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const context = colorContext;
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(3)})`;
}

let registeredTheme;

// Called by the module and by every chart on a theme change: the work is done once per theme.
export function registerAppTheme(theme = {}) {
  const signature = JSON.stringify([theme, document.documentElement.dataset.theme]);
  if (signature === registeredTheme) {
    return;
  }
  registeredTheme = signature;
  const dark = theme.mode === 'dark';
  echarts.registerTheme('app', appTheme({
    text: cssColor('--bic-fg', dark ? '#e5e7eb' : '#1f2937'),
    line: cssColor('--bic-border', dark ? '#374151' : '#e5e7eb'),
    background: cssColor('--bic-bg', dark ? '#1d232a' : '#ffffff'),
    palette: theme.palette,
  }));
}

// The colours of a printed chart: those of a light page, whatever the theme of the screen
const PRINT_COLORS = { text: '#1f2937', line: '#e5e7eb', background: '#ffffff' };

function appTheme({ text, line, background, palette }) {
  const muted = echarts.color.modifyAlpha(text, 0.65);
  const axis = {
    axisLine: { lineStyle: { color: line } },
    axisTick: { lineStyle: { color: line } },
    axisLabel: { color: muted },
    splitLine: { lineStyle: { color: line } },
    nameTextStyle: { color: muted },
  };
  return {
    color: palette?.length ? palette : DEFAULT_PALETTE,
    backgroundColor: 'transparent',
    textStyle: { color: text },
    title: { textStyle: { color: text }, subtextStyle: { color: muted } },
    legend: { textStyle: { color: text }, pageTextStyle: { color: muted }, pageIconColor: muted, itemGap: 10 },
    // Sizes kept from ECharts 5, so that charts look the same in ECharts 6
    line: { symbolSize: 4 },
    pie: { labelLine: { length2: 15 } },
    tooltip: { backgroundColor: background, borderColor: line, textStyle: { color: text } },
    categoryAxis: { ...axis, splitLine: { show: false } },
    valueAxis: axis,
    timeAxis: axis,
    logAxis: axis,
    radar: { axisName: { color: muted }, splitLine: { lineStyle: { color: line } }, axisLine: { lineStyle: { color: line } }, splitArea: { show: false } },
    toolbox: { iconStyle: { borderColor: muted } },
  };
}

registerAppTheme();
window.echarts = window.echarts || echarts;
let unsubscribeTheme;
followDashboard((dashboard) => {
  registerAppTheme(dashboard.theme);
  unsubscribeTheme?.();
  unsubscribeTheme = dashboard.subscribe((change) => change.type === 'theme' && registerAppTheme(dashboard.theme));
});


const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;
const SELECT_ICON = 'path://M432.45,595.444c0,2.177-4.661,6.82-11.305,6.82c-6.475,0-11.306-4.567-11.306-6.82s4.852-6.812,11.306-6.812C427.841,588.632,432.452,593.191,432.45,595.444L432.45,595.444z M421.155,589.876c-3.009,0-5.448,2.495-5.448,5.572s2.439,5.572,5.448,5.572c3.01,0,5.449-2.495,5.449-5.572C426.604,592.371,424.165,589.876,421.155,589.876L421.155,589.876z M421.146,591.891c-1.916,0-3.47,1.589-3.47,3.549c0,1.959,1.554,3.548,3.47,3.548s3.469-1.589,3.469-3.548C424.614,593.479,423.062,591.891,421.146,591.891L421.146,591.891zM421.146,591.891';


class Chart extends ChartElement {

  // Each tag says its own: bar, line, pie or doughnut
  get chart_type() {
    return 'bar';
  }

  get is_horizontal() {
    return this.hasAttribute('horizontal') && this.getAttribute('horizontal') !== 'false';
  }

  // Filled series: <area-chart>
  get is_area() {
    return false;
  }

  // Several measures (`measure="a, b"`), one series each. A pie shows one.
  get multi_measures() {
    return !['pie', 'doughnut'].includes(this.chart_type);
  }

  get default_sort() {
    // Without explicit sort: follow the dimension (time, categories A -> Z)
    return { sort_by: this.attr('by') || null, sort_ascending: true };
  }

  // repeat-by="region": one small chart per value (src/components/panels.js)
  get repeat_by() {
    return (this.getAttribute('repeat-by') || '').trim() || null;
  }

  get css() {
    if (this.repeat_by) {
      return panelsCss(this.getAttribute('height') || '200px');
    }
    return `.bic-content { width: 100%; height: ${this.getAttribute('height') || '400px'}; }`;
  }

  connectedCallback() {
    super.connectedCallback();
    this.resize_observer = this.resize_observer || new ResizeObserver(() => this.charts.forEach((chart) => chart.resize()));
    this.resize_observer.observe(this.contentElement);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.resize_observer?.disconnect();
    this.dispose_charts();
  }

  // The ECharts instances of the chart: one, or one per panel with repeat-by (`this.chart` is the first)
  get charts() {
    return this.panels?.charts ?? (this.chart ? [this.chart] : []);
  }

  dispose_charts() {
    this.charts.forEach((chart) => chart.dispose());
    if (this.panels) {
      echarts.disconnect(this.panels.group);
      this.contentElement.replaceChildren();
    }
    this.chart = undefined;
    this.panels = undefined;
  }

  get export_formats() {
    return ['csv', 'xlsx', 'png'];
  }

  // The rows as the engine returned them: the label (a dimension, or the time of a time series), the
  // breakdown, then each measure with its comparison.
  export_columns({ rows, meta = {} }, spec) {
    const metrics = spec.metrics || [];
    const breakdown = this.attr('breakdown-by', 'repeat-by');
    const label = this.by || meta.time_col || Object.keys(rows[0] || {}).find((key) => !metrics.includes(key) && key !== breakdown);
    const compared = (metric) => [meta.comparisons?.[metric]].filter((column) => column && rows.some((row) => row[column] !== undefined));
    return [label, breakdown, ...metrics.flatMap((metric) => [metric, ...compared(metric)])].filter(Boolean);
  }

  // The image of the chart, as a data URL. Charts are transparent: the PNG gets the background of the
  // theme, or it would be unreadable once pasted in a dark slide.
  export_png() {
    const dark = this.dashboard.theme.mode === 'dark';
    const options = { type: 'png', pixelRatio: 2, backgroundColor: cssColor('--bic-bg', dark ? '#1d232a' : '#ffffff') };
    // repeat-by: every panel, in one image
    return this.panels ? this.chart.getConnectedDataURL(options) : this.chart.getDataURL(options);
  }

  // ---- Print ----

  // The chart drawn again, as SVG text, for a sheet of paper: the same option, in light colours, without
  // animation, by the server-side rendering of ECharts (synchronous: ready before the sheets are laid out).
  // At most 720 px wide (an A4 or Letter sheet with its margins), with the ratio of the screen: a vector drawing
  // then scales to the sheet without blur. null when there is nothing drawn.
  print_figure() {
    if (this.state !== 'ready' || !this.chart || !this.last_result) {
      return null;
    }
    const box = this.contentElement;
    const screenWidth = box.clientWidth || 720;
    const width = Math.min(screenWidth, 720);
    const height = Math.max(1, Math.round((box.clientHeight || parseInt(this.getAttribute('height'), 10) || 400) * width / screenWidth));
    echarts.registerTheme('app-print', appTheme({ ...PRINT_COLORS, palette: this.dashboard.theme.palette }));
    const screen = this.chart;
    const figure = echarts.init(null, 'app-print', { renderer: 'svg', ssr: true, width, height });
    const setOption = figure.setOption.bind(figure);
    figure.setOption = (option, ...rest) => setOption({ ...option, animation: false }, ...rest);
    this.chart = figure;
    this.printing = true;
    try {
      this.generate_html(this.last_result, this.build_spec());
      return figure.renderToSVGString({ useViewBox: true });
    }
    finally {
      this.chart = screen;
      this.printing = false;
      figure.dispose();
    }
  }

  before_print() {
    const svg = this.print_figure();
    if (!svg) {
      return;
    }
    this.figureElement ||= Object.assign(document.createElement('div'), { className: 'bic-print-figure' });
    this.figureElement.innerHTML = svg;
    this.contentElement.after(this.figureElement);
    this.contentElement.classList.add('bic-printed');
  }

  after_print() {
    this.figureElement?.remove();
    this.contentElement.classList.remove('bic-printed');
  }

  // In a page a Host prints: the drawing, else the image of the canvas
  print_body() {
    const svg = this.print_figure();
    if (svg) {
      return `<div class="bic-print-figure">${svg}</div>`;
    }
    return this.chart ? `<img class="bic-print-image" src="${this.chart.getDataURL({ type: 'png', pixelRatio: 2 })}" alt="">` : '';
  }

  // The colour of the text of the theme (a printed chart: the one of a light page)
  text_color() {
    return this.printing ? PRINT_COLORS.text : cssColor('--bic-fg', this.dashboard.theme.mode === 'dark' ? '#e5e7eb' : '#1f2937');
  }

  // Label of the element under the mouse: `name` on a category axis, one item of `value` on a time axis
  label_of(params) {
    return String(Array.isArray(params.value) ? params.value[this.label_index] : params.name);
  }

  // (Re)creates the ECharts instance, with the current "app" theme.
  mount_chart() {
    this.dispose_charts();
    this.chart = this.init_chart(this.contentElement);
  }

  // An ECharts instance in `element`, whose clicks filter on `by`
  init_chart(element) {
    const chart = echarts.init(element, 'app');
    chart.on('click', (params) => {
      const dimension = this.by;
      const value = this.label_values?.get(this.label_of(params));
      if (dimension && value !== undefined) {
        const event = params.event?.event || {};
        // Ctrl / Cmd + click adds the value to the selection
        this.dashboard.filters.toggle(dimension, value, { multi: Boolean(event.ctrlKey || event.metaKey) });
      }
    });
    chart.getZr().on('click', (event) => {
      // Click on the background: reset the selection made on this chart
      if (!event.target && this.by && selectedValues(this.dashboard.filters.get(this.by)).length) {
        this.dashboard.filters.set(this.by, null);
      }
    });
    return chart;
  }

  on_theme_change() {
    registerAppTheme(this.dashboard.theme);
    if (this.chart && this.last_result && this.state === 'ready') {
      this.dispose_charts();
      this.generate_html(this.last_result, this.build_spec());
    }
  }

  // What the chart draws beyond its query: read from the attributes in one place, checked before the query
  // leaves (`build_spec`) and used by the drawing (`generate_html`).
  // format="eur, margin_rate:pct:line:right": the format of every measure, then for one measure its format and
  // how it is drawn.
  get series_options() {
    const { shared, entries } = parseFormat(this.getAttribute('format'));
    const drawn = (word) => entries.filter((entry) => entry.draw.includes(word)).map((entry) => entry.column);
    return {
      // (measures drawn as lines are drawn over bars: on another chart every series is already a line)
      lines: this.chart_type === 'bar' ? drawn('line') : [],
      right_axis: drawn('right'),
      named: entries.map((entry) => entry.column),
      formats: Object.fromEntries(entries.filter((entry) => entry.format !== null).map((entry) => [entry.column, entry.format])),
      shared_format: shared,
      stacked: this.hasAttribute('stacked'),
      percent: this.getAttribute('stacked') === 'percent',
      references: parseReferences(this.getAttribute('reference')),
    };
  }

  // What the chart cannot draw is an error shown in the component, before any query.
  build_spec() {
    const spec = super.build_spec();
    if (!this.multi_measures) {
      checkSeriesOptions({ measures: splitList(this.attr('measure')), repeat: this.repeat_by, single: true, tag: this.localName });
      return spec;
    }
    const { named, references } = this.series_options;
    checkSeriesOptions({
      measures: spec.metrics,
      breakdown: this.attr('breakdown-by'),
      repeat: this.repeat_by,
      named,
      references,
    });
    return spec;
  }

  generate_html(result, spec) {
    if (this.repeat_by) {
      return drawPanels(this, result, spec, echarts);
    }
    if (!this.chart || this.panels) {
      this.mount_chart();
    }
    this.chart.setOption(this.chart_option(result, spec), true);
  }

  // The ECharts option of one chart: the whole chart, or one panel of repeat-by
  chart_option({ rows, meta = {} }, spec) {
    const metrics = spec.metrics;
    const metric = metrics[0];
    const by = this.by;
    const breakdown = this.attr('breakdown-by');
    // Time series (time="month") have no `by`: the engine names the time column.
    const has_by = Boolean(by);
    const label_key = has_by ? by : (meta.time_col || Object.keys(rows[0]).find((key) => !metrics.includes(key) && key !== breakdown));
    const options = this.series_options;
    // The format of a measure: its own (format="revenue:eur"), else the one of the chart (format="eur"), else
    // the one the server gives
    const format_of = (name) => options.formats[name] ?? options.formats[displayName(name)] ?? (options.shared_format || meta.formats?.[name] || (spec.normalized ? 'pct' : undefined));
    const format = format_of(metric);
    const palette = this.dashboard.theme.palette;

    // Long rows (label, breakdown, value) -> one series per measure, or per breakdown value
    const built = buildSeries(rows, {
      metrics,
      breakdown,
      labelKey: label_key,
      labels: meta.labels,
      comparison: { column: meta.comparisons?.[metric], name: t('Période de comparaison', 'Comparison period') },
      lines: options.lines,
      rightAxis: options.right_axis,
      stacked: options.stacked,
    });
    this.label_values = built.labelValues;
    const labels = built.labels;
    const is_time = labels.length > 0 && labels.every((label) => ISO_DATE.test(label));
    // Only values are highlighted: a condition on the dimension (a range) selects no bar
    const selection = (has_by ? selectedValues(this.dashboard.filters.get(by)) : []).map(String);
    const horizontal = this.is_horizontal;
    // On a time axis a point is [time, value]; with horizontal bars time is the Y axis: [value, time]
    this.label_index = horizontal ? 1 : 0;
    const is_selected = (params) => selection.includes(this.label_of(params));
    const multiple_series = built.series.length > 1;

    if (['pie', 'doughnut'].includes(this.chart_type)) {
      const values = built.series[0].values;
      return {
        tooltip: { trigger: 'item', valueFormatter: (value) => formatValue(value, format) },
        legend: { type: 'scroll', top: 0 },
        animationDuration: 250,
        series: [{
          type: 'pie',
          radius: this.chart_type === 'doughnut' ? ['45%', '70%'] : '70%',
          center: ['50%', '55%'],
          data: labels.map((label, k) => ({
            name: label,
            value: values[k],
            itemStyle: { opacity: selection.length && !selection.includes(label) ? 0.3 : 1, color: palette[k % palette.length] },
          })),
        }],
      };
    }

    // `stacked="percent"`: computed here, for each label. (the `normalized` field of a query divides by the
    // total of the whole answer)
    const drawn = options.percent ? toPercent(built.series) : built.series;
    // Two value axes only when each has a series: one with nothing on it would have no scale
    const has_right_axis = drawn.some((item) => item.axis === 1) && drawn.some((item) => item.axis === 0);
    const axis_of = (item) => (has_right_axis ? item.axis : 0);
    const value_of = (value) => (Array.isArray(value) ? value[1 - this.label_index] : value);
    const series = drawn.map((item, k) => {
      const color = palette[k % palette.length];
      const is_reference = item.kind === 'comparison';  // comparison period
      const type = item.kind === 'line' ? 'line' : this.chart_type;
      const item_format = format_of(item.metric);
      return {
        name: item.name,
        type,
        [horizontal ? 'xAxisIndex' : 'yAxisIndex']: axis_of(item),
        symbol: 'circle',
        showSymbol: labels.length <= 60 || selection.length > 0,
        connectNulls: false,
        stack: item.stack || undefined,
        lineStyle: { color, type: is_reference ? 'dashed' : 'solid' },
        // Areas that are not stacked overlap: light enough to see the ones behind
        areaStyle: this.is_area && !is_reference ? { color, opacity: item.stack ? 0.6 : 0.2 } : undefined,
        itemStyle: {
          color: selection.length ? (params) => (is_selected(params) ? color : echarts.color.modifyAlpha(color, 0.25)) : color,
          opacity: is_reference && type === 'bar' ? 0.45 : 1,
        },
        tooltip: {
          // A share is shown with the value it comes from
          valueFormatter: (value, index) => (item.raw
            ? `${formatValue(value_of(value), 'pct')} (${formatValue(item.raw[index], item_format)})`
            : formatValue(value_of(value), item_format)),
        },
        data: item.values.map((value, index) => {
          const label = labels[index];
          return !is_time ? value : horizontal ? [value, label] : [label, value];
        }),
      };
    });

    // One value axis, or two with a measure on the right (format="m:right"). Each takes the format of its first measure.
    const references = options.references.map((reference) => reference.value);
    const first_on = (index) => drawn.find((item) => axis_of(item) === index);
    const is_percent = (index) => drawn.some((item) => item.raw && axis_of(item) === index);
    const format_of_axis = (index) => (is_percent(index) ? 'pct' : format_of(first_on(index)?.metric));
    const value_axis = (index) => {
      // A reference line beyond the values would be out of the chart: the axis goes as far as it
      const beyond = index === 0 && references.length > 0 && !is_percent(index);
      return {
        type: 'value',
        name: index === 1 || multiple_series || this.hasAttribute('hide-axis-names') ? undefined : (meta.labels?.[metric] || displayName(metric)),
        axisLabel: { formatter: (value) => formatValue(value, format_of_axis(index), { compact: true }) },
        min: is_percent(index) ? 0 : beyond ? (extent) => axisBounds(references, extent).min : undefined,
        max: is_percent(index) ? 1 : beyond ? (extent) => axisBounds(references, extent).max : undefined,
        // The grid lines of the first axis are enough: two sets would not fall on the same values
        ...(index === 1 ? { position: horizontal ? 'top' : 'right', alignTicks: true, splitLine: { show: false } } : {}),
      };
    };
    const value_axes = (change) => (has_right_axis ? [change(value_axis(0)), change(value_axis(1))] : change(value_axis(0)));
    // (no series, when the chart has no measure: nothing to carry the lines)
    if (references.length && first_on(0)) {
      // Drawn with the first series of the first axis, in the color of the text: it belongs to no series
      const text = this.text_color();
      series[drawn.indexOf(first_on(0))].markLine = {
        silent: true,
        symbol: 'none',
        animation: false,
        lineStyle: { color: text, type: 'dashed', width: 1.5, opacity: 0.75 },
        // Above a vertical line, where a horizontal chart is empty; along it when the second axis is there
        label: { color: text, position: !horizontal || has_right_axis ? 'insideEndTop' : 'start' },
        data: references.map((value, k) => {
          const label = options.references[k].label || formatValue(value, format_of_axis(0), { compact: true });
          return { [horizontal ? 'xAxis' : 'yAxis']: value, label: { formatter: () => label } };
        }),
      };
    }
    const label_axis = {
      type: is_time ? 'time' : 'category',
      data: is_time ? undefined : labels,
      name: this.hasAttribute('hide-axis-names') ? undefined : displayName(label_key),
      nameLocation: 'middle',
      nameGap: 28,
    };
    const select_tool = this.getAttribute('select_tool');
    // The measures of a label are read together: the tooltip lists them all
    const several_measures = metrics.length > 1 && !breakdown;
    return {
      useUTC: true,
      animationDuration: 250,
      tooltip: {
        trigger: this.chart_type === 'line' || is_time || several_measures ? 'axis' : 'item',
        axisPointer: several_measures && this.chart_type === 'bar' && !is_time ? { type: 'shadow' } : undefined,
      },
      legend: multiple_series ? { type: 'scroll', top: 0 } : { show: false },
      grid: { containLabel: true, left: 12, right: 24, top: multiple_series ? 40 : 30, bottom: horizontal ? 12 : 34 },
      xAxis: horizontal ? value_axes((axis) => ({ ...axis, name: undefined })) : label_axis,
      yAxis: horizontal ? { ...label_axis, name: undefined, inverse: true } : value_axes((axis) => ({ ...axis, nameTextStyle: { align: 'left' } })),
      series,
      toolbox: select_tool ? {
        feature: {
          myTool1: {
            show: true,
            title: 'Select',
            icon: SELECT_ICON,
            onclick: () => {
              this.dispatchEvent(new CustomEvent('custom-select', { detail: select_tool, bubbles: true, composed: true }));
            },
          },
        },
      } : undefined,
    };
  }

}


class LineChart extends Chart {

  get chart_type() {
    return 'line';
  }

}

// A line chart whose series are filled.
class AreaChart extends LineChart {

  get is_area() {
    return true;
  }

}

class BarChart extends Chart {

  get chart_type() {
    return 'bar';
  }

  get default_sort() {
    // Horizontal bars are rankings: biggest values first (with several measures, of the first one)
    const measure = splitList(this.attr('measure'))[0];
    return this.is_horizontal ? { sort_by: measure, sort_ascending: false } : super.default_sort;
  }

}

class DoughnutChart extends Chart {

  get chart_type() {
    return 'doughnut';
  }

}

class PieChart extends Chart {

  get chart_type() {
    return 'pie';
  }

  get default_sort() {
    return { sort_by: this.attr('measure'), sort_ascending: false };
  }

}


customElements.define('line-chart', LineChart);
customElements.define('area-chart', AreaChart);
customElements.define('bar-chart', BarChart);
customElements.define('doughnut-chart', DoughnutChart);
customElements.define('pie-chart', PieChart);

export { echarts, Chart };
