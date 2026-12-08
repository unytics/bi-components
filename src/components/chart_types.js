// The chart types beyond bars, lines, areas and pies: <scatter-chart>, <histogram-chart>, <heatmap-chart>,
// <funnel-chart> and <waterfall-chart>. Each extends `Chart` (src/components/echarts.js): it keeps its ECharts
// instance, its theme, its click on a value of `by`, its download and its states, and draws its own shape.
// What it draws is computed by the pure functions of src/components/chart_shapes.js, tested in Node.

import { ChartElement, t } from './base_chart.js';
import { Chart, cssColor, echarts } from './echarts.js';
import { escapeHtml, formatValue, parseFormat } from '../format.js';
import { displayName, splitList } from '../query_spec.js';
import { checkSeriesOptions, namesMeasure } from './series.js';
import {
  HISTOGRAM_BINS, binFilter, binWidth, boundsQuery, chartQuery, checkChartAttributes, funnelSteps, heatmapCells, histogramBars, measureName, pointSize,
  readBounds, scatterPoints, selectedBin, waterfallSteps,
} from './chart_shapes.js';


// What the five tags share
class ShapeChart extends Chart {

  get multi_measures() {
    return true;
  }

  // The attributes, with measure and by as their option makes them (measure-option="metric")
  get attributes_object() {
    const attrs = Object.fromEntries([...this.attributes].map((attribute) => [attribute.name, attribute.value]));
    for (const name of ['measure', 'by']) {
      const value = this.attr(name);
      if (value !== undefined) {
        attrs[name] = value;
      }
    }
    return attrs;
  }

  // A tag that draws the values of `by` cannot draw without it
  get needs_by() {
    return false;
  }

  // The query of the tag, after its checks: an error is shown in the component, before any query
  build_spec() {
    const attrs = this.attributes_object;
    if (this.needs_by && !this.by) {
      throw new Error(`<${this.localName}> needs a "by" attribute.`);
    }
    if (!this.multi_measures) {
      checkSeriesOptions({ measures: splitList(this.attr('measure')), single: true, tag: this.localName });
    }
    checkChartAttributes(this.localName, attrs);
    const spec = chartQuery(this.localName, ChartElement.prototype.build_spec.call(this), attrs);
    checkSeriesOptions({ measures: spec.metrics, named: parseFormat(this.getAttribute('format')).entries.map((entry) => entry.column) });
    return spec;
  }

  // The columns of the CSV: dimensions, attributes, measures
  export_columns(result, spec) {
    return ChartElement.prototype.export_columns.call(this, result, spec);
  }

  // format="eur, margin_rate:pct": the format of a measure, else the one of the chart, else the server's
  format_of(name, meta = {}) {
    const { shared, entries } = parseFormat(this.getAttribute('format'));
    const own = entries.find((entry) => entry.format !== null && namesMeasure(entry.column, name));
    return own?.format ?? shared ?? meta.formats?.[name];
  }

  get selection() {
    return this.by ? [].concat(this.dashboard.filters.get(this.by) ?? []).map(String) : [];
  }

  get show_axis_names() {
    return !this.hasAttribute('hide-axis-names');
  }

  // The background of the page: white on a printed sheet
  get background_color() {
    return this.printing ? '#ffffff' : cssColor('--bic-bg', this.dashboard.theme.mode === 'dark' ? '#1d232a' : '#ffffff');
  }

}


// <scatter-chart by="store" measure="revenue, margin_rate" size="orders" color="region">
class ScatterChart extends ShapeChart {

  get needs_by() {
    return true;
  }

  get default_sort() {
    // The points kept under `limit` are the biggest on X
    return { sort_by: splitList(this.attr('measure'))[0] || null, sort_ascending: false };
  }

  generate_html({ rows, meta = {} }, spec) {
    if (!this.chart) {
      this.mount_chart();
    }
    const [x, y] = spec.metrics;
    const size = (this.getAttribute('size') || '').trim() ? spec.metrics[2] : null;
    const color = (this.getAttribute('color') || '').trim() || null;
    const by = this.by;
    const { groups, labelValues, maxSize } = scatterPoints(rows, { by, x, y, size, color });
    this.label_values = labelValues;
    this.label_index = 3;  // a point is [x, y, size, label]
    const selection = this.selection;
    const palette = this.dashboard.theme.palette;
    const count = groups.reduce((total, group) => total + group.points.length, 0);
    const labels = meta.labels || {};
    const line = (name, value, format) => `${escapeHtml(measureName(name, labels))}: <b>${escapeHtml(formatValue(value, format))}</b>`;
    const tooltip = (params) => {
      const [px, py, psize, label] = params.value;
      return [
        `<b>${escapeHtml(label)}</b>`,
        line(x, px, this.format_of(x, meta)),
        line(y, py, this.format_of(y, meta)),
        ...(size ? [line(size, psize, this.format_of(size, meta))] : []),
        ...(color ? [`${escapeHtml(labels[color] || displayName(color))}: ${escapeHtml(params.seriesName)}`] : []),
      ].join('<br>');
    };
    const axis = (name) => ({
      type: 'value',
      scale: true,
      name: this.show_axis_names ? measureName(name, labels) : undefined,
      nameLocation: 'middle',
      nameGap: 34,
      axisLabel: { formatter: (value) => formatValue(value, this.format_of(name, meta), { compact: true }) },
    });
    const truncated = spec.limit && rows.length >= spec.limit;
    const muted = echarts.color.modifyAlpha(this.text_color(), 0.65);
    this.chart.setOption({
      animationDuration: 250,
      tooltip: { trigger: 'item', formatter: tooltip },
      legend: color ? { type: 'scroll', top: 0 } : { show: false },
      grid: { containLabel: true, left: 24, right: 24, top: color ? 40 : 30, bottom: truncated ? 48 : 30 },
      xAxis: axis(x),
      yAxis: { ...axis(y), nameLocation: 'end', nameGap: 12, nameTextStyle: { align: 'left' } },
      series: groups.map((group, k) => {
        const base = palette[k % palette.length];
        return {
          type: 'scatter',
          name: group.name ?? measureName(y, labels),
          large: count > 1000,
          largeThreshold: 1000,
          symbolSize: size ? (value) => pointSize(value[2], maxSize) : 9,
          itemStyle: {
            color: selection.length ? (params) => (selection.includes(String(params.value[3])) ? base : echarts.color.modifyAlpha(base, 0.2)) : base,
            opacity: 0.8,
          },
          data: group.points.map((point) => [point.x, point.y, point.size, point.label]),
        };
      }),
      // The rows reached `limit`: there may be more points than drawn
      graphic: truncated ? [{
        type: 'text',
        left: 'center',
        bottom: 4,
        silent: true,
        style: {
          text: t(`Les ${formatValue(spec.limit, 'int')} premiers points par ${displayName(spec.sort_by || '')}`, `The first ${formatValue(spec.limit, 'int')} points by ${displayName(spec.sort_by || '')}`),
          fill: muted,
          fontSize: 11,
        },
      }] : [],
    }, true);
  }

}


// <histogram-chart table="orders" by="amount" bins="20">, <histogram-chart by="basket_amount" measure="orders" bin-width="50">
// The engine computes the bins (`bins` of the query): the browser never has the rows.
class HistogramChart extends ShapeChart {

  get needs_by() {
    return true;
  }

  get multi_measures() {
    return false;
  }

  // A click on a bar filters `by` on its bin, { between: [start, end] }; a click on the selected bar clears it.
  // (The click of Chart filters on a value: a bin is a range.)
  init_chart(element) {
    const chart = super.init_chart(element);
    chart.on('click', (params) => {
      const bar = this.bars?.[params.dataIndex];
      if (bar && this.by) {
        this.dashboard.filters.set(this.by, binFilter(bar, this.dashboard.filters.get(this.by)));
      }
    });
    return chart;
  }

  // bins="20" with table: the width is read from the bounds of `by` first, with the filters of the chart
  async get_data(spec) {
    if (spec.bins || spec.mode !== 'table' || this.hasAttribute('bin-width')) {
      return super.get_data(spec);
    }
    const bounds = readBounds((await this.dashboard.query(boundsQuery(spec), { key: this.uid })).rows);
    if (!bounds) {
      return { rows: [], meta: {} };
    }
    const count = parseInt(this.getAttribute('bins'), 10) || HISTOGRAM_BINS;
    return super.get_data({ ...spec, bins: { [spec.dimensions[0]]: binWidth(bounds.min, bounds.max, count) } });
  }

  generate_html({ rows, meta = {} }, spec) {
    const by = spec.dimensions[0];
    const measure = spec.metrics[0];
    // A server that does not compute bins (it ignores the field, or a Host drops it) answers one row per value:
    // drawn as bins, they would be wrong. The chart says so instead.
    const width = Number(meta.bins?.[by]);
    if (!(width > 0)) {
      throw new Error(t(
        'Ce serveur ne calcule pas les intervalles : un histogramme a besoin d\'un moteur qui lit le champ bins de la requête et renvoie meta.bins.',
        'This server does not compute bins: a histogram needs an engine that reads the bins field of the query and answers meta.bins.',
      ));
    }
    if (!this.chart) {
      this.mount_chart();
    }
    const bars = histogramBars(rows, { by, measure, width });
    this.bars = bars;
    // No value to filter on: init_chart filters on the bin
    this.label_values = new Map();
    // The filter on by is left out of the query: every bin is drawn, the selected one highlighted
    const selected = selectedBin(bars, this.dashboard.filters.get(this.by));
    const labels = meta.labels || {};
    const format = this.format_of(measure, meta);
    const color = this.dashboard.theme.palette[0];
    const background = this.background_color;
    const bound = (value) => formatValue(value, undefined);
    this.chart.setOption({
      animationDuration: 250,
      tooltip: {
        trigger: 'item',
        formatter: (params) => {
          const [start, end, value] = params.value;
          return `${escapeHtml(labels[by] || displayName(by))}: ${escapeHtml(bound(start))} – ${escapeHtml(bound(end))}<br>${escapeHtml(measureName(measure, labels))}: <b>${escapeHtml(formatValue(value, format))}</b>`;
        },
      },
      grid: { containLabel: true, left: 12, right: 24, top: 30, bottom: 34 },
      xAxis: {
        type: 'value',
        min: bars[0]?.start,
        max: bars.at(-1)?.end,
        name: this.show_axis_names ? labels[by] || displayName(by) : undefined,
        nameLocation: 'middle',
        nameGap: 28,
        axisLabel: { formatter: (value) => formatValue(value, undefined, { compact: true }) },
        splitLine: { show: false },
      },
      yAxis: {
        type: 'value',
        name: this.show_axis_names ? measureName(measure, labels) : undefined,
        nameTextStyle: { align: 'left' },
        axisLabel: { formatter: (value) => formatValue(value, format, { compact: true }) },
      },
      series: [{
        type: 'custom',
        name: measureName(measure, labels),
        // A bar from the start of its bin to its end, with no gap: a thin line of the background between two
        renderItem: (params, api) => {
          const [x0, y0] = api.coord([api.value(0), api.value(2)]);
          const [x1, y1] = api.coord([api.value(1), 0]);
          const faded = selected !== -1 && params.dataIndex !== selected;
          return {
            type: 'rect',
            shape: { x: x0, y: Math.min(y0, y1), width: x1 - x0, height: Math.abs(y1 - y0) },
            style: { fill: color, stroke: background, lineWidth: 1, opacity: faded ? 0.3 : 1 },
          };
        },
        encode: { x: [0, 1], y: 2, tooltip: 2 },
        data: bars.map((bar) => [bar.start, bar.end, bar.value]),
      }],
    }, true);
  }

}


// <heatmap-chart by="weekday, hour" measure="orders">: the first dimension on X, the second on Y.
// <heatmap-chart by="store" time="month" measure="revenue">: time on X, the values of by on Y.
// A click filters on the first dimension, as on every chart.
class HeatmapChart extends ShapeChart {

  get needs_by() {
    return true;
  }

  get multi_measures() {
    return false;
  }

  get default_sort() {
    return { sort_by: this.by || null, sort_ascending: true };
  }

  generate_html({ rows, meta = {} }, spec) {
    if (!this.chart) {
      this.mount_chart();
    }
    const measure = spec.metrics[0];
    const [first, second] = splitList(this.attr('by'));
    const timeKey = second ? null : meta.time_col || Object.keys(rows[0]).find((key) => key !== first && key !== measure);
    const [x, y] = second ? [first, second] : [timeKey, first];
    const { xLabels, yLabels, cells, values, min, max } = heatmapCells(rows, { x, y, measure, sorted: !this.attr('sort-by') });
    // The first dimension: on X with two dimensions, on Y with time
    this.label_index = second ? 0 : 1;
    this.label_values = second ? values.x : values.y;
    const selection = this.selection;
    const labels = meta.labels || {};
    const format = this.format_of(measure, meta);
    const primary = cssColor('--bic-primary', '#00bdd6');
    const background = this.background_color;
    const name = (column) => (this.show_axis_names ? labels[column] || displayName(column) : undefined);
    const axis = (data, column) => ({ type: 'category', data, name: name(column), nameLocation: 'middle', nameGap: 28, splitArea: { show: false } });
    this.chart.setOption({
      animationDuration: 250,
      tooltip: {
        trigger: 'item',
        formatter: (params) => {
          const [xLabel, yLabel, value] = params.value;
          return `${escapeHtml(xLabel)} · ${escapeHtml(yLabel)}<br>${escapeHtml(measureName(measure, labels))}: <b>${escapeHtml(formatValue(value, format))}</b>`;
        },
      },
      grid: { containLabel: true, left: 12, right: 84, top: 30, bottom: 34 },
      xAxis: axis(xLabels, x),
      // The first label at the top, as in a table
      yAxis: { ...axis(yLabels, y), inverse: true, nameLocation: 'start', nameGap: 12, nameTextStyle: { align: 'left' } },
      // From the background to the primary color, the ends in the format of the measure
      visualMap: {
        type: 'continuous',
        min,
        max: max > min ? max : min + 1,
        text: [formatValue(max, format, { compact: true }), formatValue(min, format, { compact: true })],
        calculable: false,
        orient: 'vertical',
        right: 0,
        top: 'middle',
        itemHeight: 140,
        inRange: { color: [echarts.color.lerp(0.06, [background, primary]), primary] },
        formatter: (value) => formatValue(value, format, { compact: true }),
        textStyle: { color: this.text_color() },
      },
      series: [{
        type: 'heatmap',
        name: measureName(measure, labels),
        // A value in each cell when they are few enough to be read
        label: { show: cells.length < 200, formatter: (params) => formatValue(params.value[2], format, { compact: true }), fontSize: 11 },
        itemStyle: { borderColor: background, borderWidth: 1 },
        emphasis: { itemStyle: { borderColor: this.text_color() } },
        data: cells.map((cell) => ({
          value: cell,
          itemStyle: selection.length && !selection.includes(cell[this.label_index]) ? { opacity: 0.25 } : undefined,
        })),
      }],
    }, true);
  }

}


// <funnel-chart measure="visits, carts, orders">: each measure a step, in the order written.
// <funnel-chart by="step" measure="users">: one step per value, biggest first or in the order of sort-by; a click
// filters on it.
class FunnelChart extends ShapeChart {

  get default_sort() {
    return { sort_by: splitList(this.attr('measure'))[0] || null, sort_ascending: false };
  }

  generate_html({ rows, meta = {} }, spec) {
    if (!this.chart) {
      this.mount_chart();
    }
    const by = this.by;
    const labels = meta.labels || {};
    const steps = funnelSteps(rows, { measures: spec.metrics, by, labels });
    const format = (index) => this.format_of(by ? spec.metrics[0] : spec.metrics[index], meta);
    this.label_values = new Map(by ? steps.map((step) => [step.name, step.raw]) : []);
    const selection = this.selection;
    const palette = this.dashboard.theme.palette;
    const percent = (ratio) => (ratio === null ? '' : formatValue(ratio, 'pct'));
    this.chart.setOption({
      animationDuration: 250,
      tooltip: {
        trigger: 'item',
        formatter: (params) => {
          const step = steps[params.dataIndex];
          return [
            `<b>${escapeHtml(step.name)}</b>: ${escapeHtml(formatValue(step.value, format(params.dataIndex)))}`,
            ...(params.dataIndex ? [
              `${escapeHtml(percent(step.share))} ${escapeHtml(t('de la première étape', 'of the first step'))}`,
              `${escapeHtml(percent(step.previous))} ${escapeHtml(t('de l\'étape précédente', 'of the step before'))}`,
            ] : []),
          ].join('<br>');
        },
      },
      series: [{
        type: 'funnel',
        name: by ? measureName(spec.metrics[0], labels) : '',
        // The steps in the order of the query, never sorted again
        sort: 'none',
        left: '4%',
        top: 12,
        bottom: 12,
        width: '62%',
        min: 0,
        max: Math.max(0, ...steps.map((step) => step.value ?? 0)) || 1,
        minSize: '2%',
        gap: 2,
        label: {
          position: 'right',
          color: this.text_color(),
          formatter: (params) => {
            const step = steps[params.dataIndex];
            const value = formatValue(step.value, format(params.dataIndex), { compact: true });
            return params.dataIndex ? `${step.name}  ${value} · ${percent(step.share)}` : `${step.name}  ${value}`;
          },
        },
        labelLine: { show: true },
        data: steps.map((step, index) => ({
          name: step.name,
          value: step.value,
          itemStyle: {
            color: palette[index % palette.length],
            opacity: selection.length && !selection.includes(step.name) ? 0.3 : 1,
          },
        })),
      }],
    }, true);
  }

}


// <waterfall-chart measure="revenue_2025, price_effect, volume_effect" total="Revenue 2026">: a bridge, the first measure
// the start, the others changes. <waterfall-chart by="month" measure="net_new_customers">: one change per value, in
// the order of by; a click filters on it. total adds a last bar with the sum.
class WaterfallChart extends ShapeChart {

  get default_sort() {
    return { sort_by: this.by || null, sort_ascending: true };
  }

  generate_html({ rows, meta = {} }, spec) {
    if (!this.chart) {
      this.mount_chart();
    }
    const by = this.by;
    const labels = meta.labels || {};
    const metrics = spec.metrics;
    const named = by ? rows.map((row) => String(row[by])) : metrics.map((metric) => measureName(metric, labels));
    const values = by ? rows.map((row) => row[metrics[0]]) : metrics.map((metric) => rows[0]?.[metric]);
    const totalName = this.hasAttribute('total') ? (this.getAttribute('total').trim() || t('Total', 'Total')) : null;
    const steps = waterfallSteps(values, { start: !by, total: Boolean(totalName) });
    const names = [...named, ...(totalName ? [totalName] : [])];
    this.label_index = 0;  // a bar is [name, low, high]
    this.label_values = new Map(by ? rows.map((row) => [String(row[by]), row[by]]) : []);
    const selection = this.selection;
    const format_of = (index) => this.format_of(by ? metrics[0] : metrics[Math.min(index, metrics.length - 1)], meta) ?? this.format_of(metrics[0], meta);
    const colors = {
      up: cssColor('--bic-success', '#16a34a'),
      down: cssColor('--bic-error', '#dc2626'),
      start: cssColor('--bic-primary', '#00bdd6'),
      total: cssColor('--bic-primary', '#00bdd6'),
    };
    const muted = echarts.color.modifyAlpha(this.text_color(), 0.8);
    const signed = (step, index) => {
      const text = formatValue(step.value, format_of(index), { compact: true });
      return ['up', 'down'].includes(step.kind) && step.value > 0 ? `+${text}` : text;
    };
    this.chart.setOption({
      animationDuration: 250,
      tooltip: {
        trigger: 'item',
        formatter: (params) => {
          const step = steps[params.dataIndex];
          const value = formatValue(step.value, format_of(params.dataIndex));
          return `<b>${escapeHtml(names[params.dataIndex])}</b>: ${escapeHtml(['up', 'down'].includes(step.kind) && step.value > 0 ? `+${value}` : value)}`;
        },
      },
      grid: { containLabel: true, left: 12, right: 24, top: 30, bottom: 34 },
      xAxis: { type: 'category', data: names, name: this.show_axis_names && by ? labels[by] || displayName(by) : undefined, nameLocation: 'middle', nameGap: 28 },
      yAxis: {
        type: 'value',
        name: this.show_axis_names && by ? measureName(metrics[0], labels) : undefined,
        nameTextStyle: { align: 'left' },
        axisLabel: { formatter: (value) => formatValue(value, format_of(0), { compact: true }) },
      },
      series: [{
        type: 'custom',
        name: by ? measureName(metrics[0], labels) : '',
        // A bar from the low end to the high end of its step, its value written above it
        renderItem: (params, api) => {
          const step = steps[params.dataIndex];
          const [x, top] = api.coord([api.value(0), api.value(2)]);
          const [, bottom] = api.coord([api.value(0), api.value(1)]);
          const width = api.size([1, 0])[0] * 0.6;
          const faded = selection.length && !selection.includes(names[params.dataIndex]) && step.kind !== 'total';
          return {
            type: 'group',
            children: [
              { type: 'rect', shape: { x: x - width / 2, y: top, width, height: Math.max(bottom - top, 1) }, style: { fill: colors[step.kind], opacity: faded ? 0.3 : 1 } },
              { type: 'text', x, y: top - 4, style: { text: signed(step, params.dataIndex), fill: muted, fontSize: 11, align: 'center', verticalAlign: 'bottom' }, silent: true },
            ],
          };
        },
        encode: { x: 0, y: [1, 2] },
        data: steps.map((step, index) => [names[index], step.low, step.high]),
      }],
    }, true);
  }

}


customElements.define('scatter-chart', ScatterChart);
customElements.define('histogram-chart', HistogramChart);
customElements.define('heatmap-chart', HeatmapChart);
customElements.define('funnel-chart', FunnelChart);
customElements.define('waterfall-chart', WaterfallChart);

export { ShapeChart, ScatterChart, HistogramChart, HeatmapChart, FunnelChart, WaterfallChart };
