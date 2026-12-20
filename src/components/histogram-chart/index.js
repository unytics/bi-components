// <histogram-chart table="orders" by="amount" bins="20">, <histogram-chart by="basket_amount" measure="orders" bin-width="50">:
// its declaration (declaration.js) and its drawing, a class of the library: the ECharts chart of the
// library (chartElement, echarts.js), which asks the bounds of by before its bins (bins="20" with table) and filters a
// range on a click, neither of which an option can do. The engine computes the bins (`bins` of the query): the browser
// never has the rows.
import declaration from './declaration.js';
import { escapeHtml } from '../../format.js';
import { binWidth as binWidthOf } from '../../answer.js';
import { answerLabels } from '../../export.js';
import { displayName } from '../../query_spec.js';
import { axisTitle } from '../series.js';
import { HISTOGRAM_BINS, binFilter, binWidth, boundsQuery, histogramBars, measureName, readBounds, selectedBin } from '../chart_shapes.js';
import { chartElement, themePalette } from '../echarts.js';
import { declareBuiltin, drawBuiltin } from '../../registry.js';

// (the class of the charts of ECharts, made from the declaration as the registry reads it)
class HistogramChart extends chartElement(declareBuiltin(declaration)) {

  // A click on a bar filters `by` on its bin, { between: [start, end] }; a click on the selected bar clears it.
  // (The click of the chart filters on a value: a bin is a range.)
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

drawBuiltin(declaration, { tag: 'histogram-chart', element: HistogramChart });
