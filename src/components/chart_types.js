// The chart types beyond bars, lines, areas and pies: <scatter-chart>, <histogram-chart> and <waterfall-chart>
// (<heatmap-chart> and <funnel-chart> are definitions, heatmap_chart.js and funnel_chart.js, drawn by chartElement
// below). Each extends `Chart` (src/components/echarts.js): it keeps its ECharts
// instance, its theme, its click on a value of `by`, its download and its states, and draws its own shape.
// What it draws is computed by the pure functions of src/components/chart_shapes.js, tested in Node.

import { ChartElement } from './base_chart.js';
import { Chart, cssColor, echarts, themePalette } from './echarts.js';
import { escapeHtml, parseFormat } from '../format.js';
import { binWidth as binWidthOf } from '../answer.js';
import { answerLabels } from '../export.js';
import { displayName, splitList } from '../query_spec.js';
import { axisTitle, checkSeriesOptions } from './series.js';
import { formatIn, optionContext } from '../definition_context.js';
import { localeOf } from '../i18n.js';
import { queryOf, setLevelClass, takesSeveral } from '../registry.js';
import './definitions.js';
import {
  HISTOGRAM_BINS, binFilter, binWidth, boundsQuery, chartQuery, checkChartAttributes, histogramBars, measureName, pointSize,
  readBounds, scatterPoints, selectedBin, waterfallSteps,
} from './chart_shapes.js';


// What the chart types share, and the charts of definitions (chartElement)
class ShapeChart extends Chart {

  get multi_measures() {
    return true;
  }

  get attributes_object() {
    return Object.fromEntries(Array.from(this.attributes).map((attribute) => [attribute.name, attribute.value]));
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
    checkSeriesOptions({ measures: spec.measures, named: parseFormat(this.getAttribute('format')).entries.map((entry) => entry.column) });
    return spec;
  }

  // The text alternative speaks of every measure of the query (x, y, size...), each in its format
  described_measures(spec) {
    return spec.measures || [];
  }

  described_format(name, result) {
    return this.format_of(name, result);
  }

  // format="eur, margin_rate:pct": the format of a measure, else the one of the chart, else the server's
  format_of(name, result) {
    return formatIn(this.getAttribute('format'), result, name);
  }

  get selection() {
    return this.selected_values(this.by);
  }

  // The background of the page: white on a printed sheet
  get background_color() {
    return this.printing ? '#ffffff' : cssColor('--bic-bg', this.dashboard.theme.mode === 'dark' ? '#11162a' : '#ffffff');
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

  generate_html(result, spec) {
    const { rows } = result;
    if (!this.chart) {
      this.mount_chart();
    }
    const [x, y] = spec.measures;
    const size = (this.getAttribute('size') || '').trim() ? spec.measures[2] : null;
    const color = (this.getAttribute('color') || '').trim() || null;
    const by = this.by;
    const { groups, labelValues, maxSize } = scatterPoints(rows, { by, x, y, size, color });
    this.label_values = labelValues;
    this.label_index = 3;  // a point is [x, y, size, label]
    const selection = this.selection;
    const palette = themePalette(this.dashboard.theme);
    const count = groups.reduce((total, group) => total + group.points.length, 0);
    const labels = answerLabels(result);
    const line = (name, value, format) => `${escapeHtml(measureName(name, labels))}: <b>${escapeHtml(this.format_value(value, format))}</b>`;
    const tooltip = (params) => {
      const [px, py, psize, label] = params.value;
      return [
        `<b>${escapeHtml(label)}</b>`,
        line(x, px, this.format_of(x, result)),
        line(y, py, this.format_of(y, result)),
        ...(size ? [line(size, psize, this.format_of(size, result))] : []),
        ...(color ? [`${escapeHtml(labels[color] || displayName(color))}: ${escapeHtml(params.seriesName)}`] : []),
      ].join('<br>');
    };
    const axis = (name) => ({
      type: 'value',
      scale: true,
      name: measureName(name, labels),
      nameLocation: 'middle',
      nameGap: 34,
      axisLabel: { formatter: (value) => this.format_value(value, this.format_of(name, result), { compact: true, axis: true }) },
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
          text: this.msg('chart.first_points', { n: this.format_value(spec.limit, 'int'), column: displayName(spec.sort_by || '') }),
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
    if (this.frozen) {
      return chart;
    }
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
      return { columns: [], rows: [] };
    }
    const count = parseInt(this.getAttribute('bins'), 10) || HISTOGRAM_BINS;
    return super.get_data({ ...spec, bins: { [spec.dimensions[0]]: binWidth(bounds.min, bounds.max, count) } });
  }

  generate_html(result, spec) {
    const { rows } = result;
    const by = spec.dimensions[0];
    const measure = spec.measures[0];
    // A server that does not compute bins (it ignores the field, or a Host drops it) answers one row per value:
    // drawn as bins, they would be wrong. The chart says so instead.
    const width = binWidthOf(result, by);
    if (width === null) {
      throw new Error(this.msg('error.no_bins'));
    }
    if (!this.chart) {
      this.mount_chart();
    }
    const bars = histogramBars(rows, { by, measure, width });
    this.bars = bars;
    // No value to filter on: init_chart filters on the bin
    this.label_values = new Map();
    // The filter on by is left out of the query: every bin is drawn, the selected one highlighted
    const selected = this.frozen ? -1 : selectedBin(bars, this.dashboard.filters.get(this.by));
    const labels = answerLabels(result);
    const format = this.format_of(measure, result);
    const color = themePalette(this.dashboard.theme)[0];
    const background = this.background_color;
    const bound = (value) => this.format_value(value, undefined);
    this.chart.setOption({
      animationDuration: 250,
      tooltip: {
        trigger: 'item',
        formatter: (params) => {
          const [start, end, value] = params.value;
          return `${escapeHtml(labels[by] || displayName(by))}: ${escapeHtml(bound(start))} – ${escapeHtml(bound(end))}<br>${escapeHtml(measureName(measure, labels))}: <b>${escapeHtml(this.format_value(value, format))}</b>`;
        },
      },
      grid: { containLabel: true, left: 12, right: 24, top: 30, bottom: 34 },
      xAxis: {
        type: 'value',
        min: bars[0]?.start,
        max: bars.at(-1)?.end,
        name: labels[by] || displayName(by),
        nameLocation: 'middle',
        nameGap: 28,
        axisLabel: { formatter: (value) => this.format_value(value, undefined, { compact: true, axis: true }) },
        splitLine: { show: false },
      },
      yAxis: {
        type: 'value',
        name: axisTitle(measure, labels),
        nameTextStyle: { align: 'left' },
        axisLabel: { formatter: (value) => this.format_value(value, format, { compact: true, axis: true }) },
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


// <waterfall-chart measure="revenue_2025, price_effect, volume_effect" total="Revenue 2026">: a bridge, the first measure
// the start, the others changes. <waterfall-chart by="month" measure="net_new_customers">: one change per value, in
// the order of by; a click filters on it. total adds a last bar with the sum.
class WaterfallChart extends ShapeChart {

  get default_sort() {
    return { sort_by: this.by || null, sort_ascending: true };
  }

  generate_html(result, spec) {
    const { rows } = result;
    if (!this.chart) {
      this.mount_chart();
    }
    const by = this.by;
    const labels = answerLabels(result);
    const measures = spec.measures;
    const named = by ? rows.map((row) => String(row[by])) : measures.map((measure) => measureName(measure, labels));
    const values = by ? rows.map((row) => row[measures[0]]) : measures.map((measure) => rows[0]?.[measure]);
    const totalName = this.hasAttribute('total') ? (this.getAttribute('total').trim() || this.msg('chart.total')) : null;
    const steps = waterfallSteps(values, { start: !by, total: Boolean(totalName) });
    const names = [...named, ...(totalName ? [totalName] : [])];
    this.label_index = 0;  // a bar is [name, low, high]
    this.label_values = new Map(by ? rows.map((row) => [String(row[by]), row[by]]) : []);
    const selection = this.selection;
    const format_of = (index) => this.format_of(by ? measures[0] : measures[Math.min(index, measures.length - 1)], result) ?? this.format_of(measures[0], result);
    const colors = {
      up: cssColor('--bic-success', '#0b7a3e'),
      down: cssColor('--bic-error', '#c62a1f'),
      start: cssColor('--bic-primary', '#0e7490'),
      total: cssColor('--bic-primary', '#0e7490'),
    };
    const muted = echarts.color.modifyAlpha(this.text_color(), 0.8);
    const signed = (step, index) => {
      const text = this.format_value(step.value, format_of(index), { compact: true });
      return ['up', 'down'].includes(step.kind) && step.value > 0 ? `+${text}` : text;
    };
    this.chart.setOption({
      animationDuration: 250,
      tooltip: {
        trigger: 'item',
        formatter: (params) => {
          const step = steps[params.dataIndex];
          const value = this.format_value(step.value, format_of(params.dataIndex));
          return `<b>${escapeHtml(names[params.dataIndex])}</b>: ${escapeHtml(['up', 'down'].includes(step.kind) && step.value > 0 ? `+${value}` : value)}`;
        },
      },
      grid: { containLabel: true, left: 12, right: 24, top: 30, bottom: 34 },
      xAxis: { type: 'category', data: names, name: by ? labels[by] || displayName(by) : undefined, nameLocation: 'middle', nameGap: 28 },
      yAxis: {
        type: 'value',
        name: by ? measureName(measures[0], labels) : undefined,
        nameTextStyle: { align: 'left' },
        axisLabel: { formatter: (value) => this.format_value(value, format_of(0), { compact: true, axis: true }) },
      },
      series: [{
        type: 'custom',
        name: by ? measureName(measures[0], labels) : '',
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


// The class of a definition that draws an ECharts option (src/registry.js): the chart of the library, with the
// option of the definition
function chartElement(definition) {
  // A tag that draws the values of by cannot draw without it
  const needsBy = (definition.manifest.requires || []).some((group) => group.length === 1 && group[0] === 'by');

  return class DefinedChart extends ShapeChart {

    get multi_measures() {
      return takesSeveral(definition, this.attributes_object);
    }

    get default_sort() {
      return definition.query?.sort?.(this.attributes_object) || {};
    }

    get needs_by() {
      return needsBy;
    }

    // The query of the definition, after the checks every chart makes: an error is shown in the component
    build_spec() {
      if (this.needs_by && !this.by) {
        throw new Error(`<${this.localName}> needs a "by" attribute.`);
      }
      if (!this.multi_measures) {
        checkSeriesOptions({ measures: splitList(this.attr('measure')), single: true, tag: this.localName });
      }
      const spec = queryOf(definition, this.attributes_object, this.query_state(), { defaultBreakdownLimit: this.default_breakdown_limit });
      checkSeriesOptions({ measures: spec.measures, named: parseFormat(this.getAttribute('format')).entries.map((entry) => entry.column) });
      return spec;
    }

    generate_html(result, spec) {
      if (!this.chart) {
        this.mount_chart();
      }
      // What a click filters on: set again by the option, when it has marks to click
      this.label_values = undefined;
      this.label_index = undefined;
      this.chart.setOption(definition.option(result, this.option_context(result, spec)), true);
    }

    // The `ctx` of the option (src/definition_context.js): the colours of the theme, read when the option asks
    // (a printed chart: those of a light page), the selection of the page
    option_context(result, spec) {
      const element = this;
      const colors = {
        get palette() {
          return themePalette(element.dashboard.theme);
        },
        get text() {
          return element.text_color();
        },
        get background() {
          return element.background_color;
        },
        get accent() {
          return element.accent_color();
        },
        get primary() {
          return cssColor('--bic-primary', '#0e7490');
        },
        get success() {
          return cssColor('--bic-success', '#0b7a3e');
        },
        get error() {
          return cssColor('--bic-error', '#c62a1f');
        },
      };
      return optionContext(result, {
        spec,
        attr: (name) => this.getAttribute(name),
        locale: localeOf(this),
        lang: this.language,
        printing: Boolean(this.printing),
        colors,
        selection: this.selection,
        selectable: (values, { index } = {}) => {
          this.label_values = values;
          this.label_index = index;
        },
        fade: (color, alpha) => echarts.color.modifyAlpha(color, alpha),
        mix: (t, from, to) => echarts.color.lerp(t, [from, to]),
      });
    }

  };
}


customElements.define('scatter-chart', ScatterChart);
customElements.define('histogram-chart', HistogramChart);
customElements.define('waterfall-chart', WaterfallChart);
setLevelClass('option', chartElement);

export { ShapeChart, ScatterChart, HistogramChart, WaterfallChart };
