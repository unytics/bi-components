// The ECharts option of a chart block (content.js), for an image: the email's PNGs and <output-png>. Light print
// theme (solid white background, for dark mailboxes), the bundled Inter font, no animation, no tooltip, sizes in
// pixels of the image (a 1200 px image is shown at 600 px: everything is drawn twice as large). Pure module.
//
// The dashboard's components build their own option in the page (src/components/series_option.js...), with interactions
// this one does not need; both read the same series (series.js, chart_shapes.js) and the same palette.
import { formatValue } from '../format.js';
import { PALETTE_PAIRS } from '../dashboard.js';
import { definitionOf } from '../registry.js';
import { attrOf, echartsOption, optionContext } from '../definition_context.js';

export const PRINT = { text: '#141413', muted: '#73726c', line: '#e3e0d5', background: '#ffffff', good: '#15803d', bad: '#b42318' };
export const PALETTE = PALETTE_PAIRS.map(([light]) => light);
export const FONT = 'Inter';
export const DEFAULT_WIDTH = 1200;

// The height of an image of `width` pixels: half its width, more for many horizontal bars
export function chartSize(block, width = DEFAULT_WIDTH) {
  const scale = width / 600;
  let height = Math.round(width * 0.5);
  if ((block.shape === 'bars' && block.horizontal) || block.shape === 'horizontal-bars') {
    height = Math.max(height, Math.round((60 + block.categories.length * 26) * scale));
  }
  if (block.shape === 'heatmap' && block.cells) {
    height = Math.max(height, Math.round((80 + block.cells.yLabels.length * 24) * scale));
  }
  return { width, height: Math.min(height, width * 2) };
}

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

export function chartOption(block, { width = DEFAULT_WIDTH, height, locale = 'en', title = false } = {}) {
  const s = width / 600;
  const size = (px) => Math.round(px * s);
  const compact = (format) => (value) => formatValue(value, format, { compact: true, axis: true, locale });
  const label = { color: PRINT.muted, fontSize: size(13), fontFamily: FONT };
  const valueAxis = (format) => ({
    type: 'value',
    axisLabel: { ...label, formatter: compact(format) },
    axisLine: { show: false },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: PRINT.line, width: Math.max(1, size(0.5)) } },
  });
  const categoryAxis = (data) => ({
    type: 'category',
    data,
    axisLabel: { ...label, hideOverlap: true },
    axisLine: { show: true, lineStyle: { color: PRINT.muted, width: Math.max(1, size(0.5)) } },
    axisTick: { show: false },
  });
  const many = block.series?.length > 1;
  const base = {
    animation: false,
    backgroundColor: PRINT.background,
    color: PALETTE,
    textStyle: { fontFamily: FONT, color: PRINT.text, fontSize: size(12) },
    ...(title && block.title ? { title: { text: block.title, left: size(8), top: size(6), textStyle: { fontFamily: FONT, fontWeight: 600, fontSize: size(15), color: PRINT.text } } } : {}),
    ...(many ? { legend: { top: size(title && block.title ? 34 : 6), left: size(8), icon: 'roundRect', itemWidth: size(10), itemHeight: size(10), itemGap: size(14), textStyle: { ...label, color: PRINT.text } } } : {}),
    // Room on the right for the last date of a line, and for the values written after the bars of a funnel
    grid: { left: size(12), right: size(['lines', 'areas'].includes(block.shape) ? 44 : block.shape === 'horizontal-bars' || (block.shape === 'bars' && block.horizontal) ? 64 : 20), top: size((title && block.title ? 34 : 8) + (many ? 30 : 8)), bottom: size(10), containLabel: true },
  };
  // What it draws: the shape of its definition (src/registry.js, outputs.shape)
  const shape = block.shape;
  const format = block.format || block.series?.[0]?.format;

  if (['bars', 'bins', 'lines', 'areas'].includes(shape)) {
    const horizontal = shape === 'bars' && block.horizontal;
    const percent = block.stacked === 'percent';
    const stackSums = block.categories.map((_, index) => block.series.filter((one) => one.kind !== 'comparison').reduce((sum, one) => sum + (Number(one.values[index]) || 0), 0));
    const series = block.series.map((item) => {
      const comparison = item.kind === 'comparison';
      const values = percent && !comparison ? item.values.map((value, at) => (isNumber(value) && stackSums[at] ? value / stackSums[at] : value === null ? null : 0)) : item.values;
      const kind = shape === 'lines' || shape === 'areas' || item.kind === 'line' ? 'line' : 'bar';
      return {
        name: item.name,
        type: kind,
        data: horizontal ? [...values].reverse() : values,
        ...(block.stacked && !comparison && kind === 'bar' ? { stack: 'total' } : {}),
        ...(shape === 'areas' ? { areaStyle: { opacity: 0.18 }, stack: block.stacked ? 'total' : undefined } : {}),
        ...(kind === 'line' ? { symbol: 'none', connectNulls: true, lineStyle: { width: size(2), ...(comparison ? { type: 'dashed' } : {}) } } : {}),
        ...(kind === 'bar' ? { barMaxWidth: size(48), barCategoryGap: shape === 'bins' ? '4%' : '30%', itemStyle: { borderRadius: horizontal ? [0, size(2), size(2), 0] : [size(2), size(2), 0, 0] } } : {}),
        ...(comparison ? { color: '#b8b6ad' } : {}),
        // Values on the bars when they are few, as the dashboard does on small charts
        ...(kind === 'bar' && !block.stacked && !many && block.categories.length <= 12 ? {
          label: { show: true, position: horizontal ? 'right' : 'top', color: PRINT.text, fontSize: size(11), fontFamily: FONT, formatter: ({ value }) => compact(item.format)(value) },
        } : {}),
      };
    });
    const categories = horizontal ? [...block.categories].reverse() : block.categories;
    const values = valueAxis(percent ? 'pct' : format);
    return {
      ...base,
      xAxis: horizontal ? values : { ...categoryAxis(categories), boundaryGap: shape !== 'lines' && shape !== 'areas' },
      yAxis: horizontal ? categoryAxis(categories) : values,
      series,
    };
  }
  if (shape === 'pie' || shape === 'doughnut') {
    const data = block.categories.map((name, index) => ({ name, value: block.series[0]?.values[index] })).filter((item) => isNumber(item.value) && item.value > 0);
    const sum = data.reduce((total, item) => total + item.value, 0) || 1;
    return {
      ...base,
      legend: undefined,
      series: [{
        type: 'pie',
        radius: shape === 'doughnut' ? ['45%', '70%'] : [0, '70%'],
        center: ['50%', title && block.title ? '55%' : '50%'],
        data,
        itemStyle: { borderColor: PRINT.background, borderWidth: size(1) },
        label: { color: PRINT.text, fontSize: size(12), fontFamily: FONT, formatter: ({ name, value }) => `${name}\n${formatValue(value / sum, 'pct', { locale })}` },
        labelLine: { length: size(10), length2: size(12) },
      }],
    };
  }
  // Horizontal bars in their order, each with its share of the first when the block has them (<funnel-chart>)
  if (shape === 'horizontal-bars') {
    const categories = [...block.categories].reverse();
    const series = block.series[0];
    return {
      ...base,
      xAxis: valueAxis(format),
      yAxis: categoryAxis(categories),
      series: [{
        type: 'bar', name: series.name, data: [...series.values].reverse(), barMaxWidth: size(40),
        label: {
          show: true, position: 'right', color: PRINT.text, fontSize: size(11), fontFamily: FONT,
          formatter: ({ value, dataIndex }) => {
            const share = block.shares?.[block.categories.length - 1 - dataIndex];
            return `${compact(series.format)(value)}${isNumber(share) ? ` (${formatValue(share, 'pct', { locale })})` : ''}`;
          },
        },
      }],
    };
  }
  // A start, then changes up and down (<waterfall-chart>)
  if (shape === 'steps') {
    const steps = block.steps || [];
    const color = (kind) => ({ up: PRINT.good, down: PRINT.bad })[kind] || PALETTE[0];
    return {
      ...base,
      xAxis: categoryAxis(block.categories),
      yAxis: valueAxis(format),
      series: [
        { type: 'bar', stack: 'w', silent: true, itemStyle: { color: 'transparent' }, data: steps.map((step) => step.low) },
        {
          type: 'bar', stack: 'w', barMaxWidth: size(48),
          data: steps.map((step) => ({ value: step.high - step.low, itemStyle: { color: color(step.kind) } })),
          label: { show: steps.length <= 12, position: 'top', color: PRINT.text, fontSize: size(11), fontFamily: FONT, formatter: ({ dataIndex }) => compact(format)(steps[dataIndex].value) },
        },
      ],
    };
  }
  // A point per row, placed by two measures (<scatter-chart>)
  if (shape === 'points') {
    const points = block.points || [];
    const largest = Math.max(...points.map((point) => (isNumber(point.size) ? point.size : 0)), 0);
    return {
      ...base,
      xAxis: { ...valueAxis(block.axes?.x.format), name: block.axes?.x.name, nameLocation: 'middle', nameGap: size(26), nameTextStyle: label, scale: true },
      yAxis: { ...valueAxis(block.axes?.y.format), name: block.axes?.y.name, nameTextStyle: label, scale: true },
      grid: { ...base.grid, bottom: size(30) },
      series: [{
        type: 'scatter',
        data: points.map((point) => [point.x, point.y]),
        symbolSize: (_, { dataIndex }) => (largest ? size(6 + (26 * Math.sqrt(Math.max(0, points[dataIndex].size || 0))) / Math.sqrt(largest)) : size(8)),
        itemStyle: { opacity: 0.75 },
      }],
    };
  }
  // A value per pair of labels (<heatmap-chart>)
  if (shape === 'heatmap') {
    const cells = block.cells || { xLabels: [], yLabels: [], cells: [], min: 0, max: 0 };
    return {
      ...base,
      grid: { ...base.grid, bottom: size(46) },
      xAxis: { ...categoryAxis(cells.xLabels), splitArea: { show: false } },
      yAxis: { ...categoryAxis(cells.yLabels), axisLine: { show: false } },
      visualMap: {
        min: cells.min, max: cells.max, calculable: false, orient: 'horizontal', left: 'center', bottom: 0,
        itemWidth: size(10), itemHeight: size(120), textStyle: label, formatter: compact(block.format),
        inRange: { color: ['#e6f2f5', PALETTE[0]] },
      },
      series: [{
        type: 'heatmap',
        data: cells.cells.map(([x, y, value]) => [cells.xLabels.indexOf(x), cells.yLabels.indexOf(y), value]),
        label: { show: cells.xLabels.length * cells.yLabels.length <= 60, fontSize: size(10), fontFamily: FONT, color: PRINT.text, formatter: ({ value }) => compact(block.format)(value[2]) },
        itemStyle: { borderColor: PRINT.background, borderWidth: size(1) },
      }],
    };
  }
  // A definition without a shape of its own (src/registry.js): the option of its page, in the light theme
  const definition = definitionOf(block.tag);
  if (definition?.type === 'echarts' && definition.render) {
    return definedOption(definition, block, { locale });
  }
  // A component of a bundle of your own whose module was not given: its manifest says it is an image, the module draws it
  if (!definition) {
    throw new Error(`No image for <${block.tag}>: the module that draws it is not loaded. Give it to the render: --components <module> of bi-components render, components=[...] of Artifact.render in Python.`);
  }
  throw new Error(`No image for <${block.tag}>`);
}

// The image of a definition drawn from its option: the chart of the page, in the colours of a printed one. The option
// is written for a chart of the page, about 600 px wide: it is drawn at half the size of the image, then scaled up
// (imageScale), as a screen of pixel ratio 2 would.
export const imageScale = (block) => (!block.shape && definitionOf(block.tag)?.type === 'echarts' ? 0.5 : 1);

// The answer and the ctx a definition draws an image from: those of its page, in the colours of a printed one
function printContext(block, { locale }) {
  const answer = { columns: block.columns, rows: block.rows, meta: block.meta };
  const ctx = optionContext(answer, { spec: block.spec, attr: attrOf(block.attrs), locale, lang: block.lang || locale, printing: true, colors: { ...PRINT, palette: PALETTE, primary: PALETTE[0], accent: '#e63e0c', success: PRINT.good, error: PRINT.bad } });
  return { answer, ctx };
}

function definedOption(definition, block, { locale }) {
  const { answer, ctx } = printContext(block, { locale });
  const option = echartsOption(definition, answer, ctx, block.attrs);
  return { ...option, animation: false, backgroundColor: PRINT.background, color: option.color || PALETTE, textStyle: { fontFamily: FONT, color: PRINT.text, fontSize: 13, ...option.textStyle } };
}

// The image of a definition that draws its own SVG (outputs.svg(answer, ctx, { width, height }), src/registry.js): a
// map, a chart of another library. Null for a definition without: its image is an ECharts option.
export function definedSvg(block, { width, height, locale = 'en' }) {
  const definition = definitionOf(block.tag);
  if (typeof definition?.outputs?.svg !== 'function') {
    return null;
  }
  const { answer, ctx } = printContext(block, { locale });
  const svg = definition.outputs.svg(answer, ctx, { width, height });
  if (typeof svg !== 'string' || !/^\s*<svg[\s>]/.test(svg)) {
    throw new Error(`<${block.tag}>: outputs.svg returns the text of an <svg> element, not ${typeof svg === 'string' ? `"${svg.slice(0, 20)}..."` : typeof svg}`);
  }
  return svg;
}
