// The drawing the charts of series share (<bar-chart>, <line-chart>, <area-chart>, <pie-chart>, <doughnut-chart>): the
// ECharts option of an answer (src/registry.js, type echarts), and the checks of the page before its query. Their
// declarations are src/components/series_charts.js. Pure module: no DOM, no ECharts (the colours and the clicks come
// from ctx, src/definition_context.js).
import { columnLabel, isDateColumn, parseFormat } from '../format.js';
import { comparisonNote, formatOf, labelKey, previousColumn } from '../answer.js';
import { answerLabels } from '../export.js';
import { displayName, namedIn, splitList } from '../query_spec.js';
import { axisBounds, axisTitle, buildSeries, checkSeriesOptions, namedColor, parseAnnotations, parseAxis, parseColors, parseLabels, parseReferences, placeAnnotations, stackTotals, toPercent, tooltipRows } from './series.js';
import { timeAxisLabels } from '../periods.js';
import { dayOf } from './explorer_model.js';
import { drawnCount } from './series_charts.js';

const SELECT_ICON = 'path://M432.45,595.444c0,2.177-4.661,6.82-11.305,6.82c-6.475,0-11.306-4.567-11.306-6.82s4.852-6.812,11.306-6.812C427.841,588.632,432.452,593.191,432.45,595.444L432.45,595.444z M421.155,589.876c-3.009,0-5.448,2.495-5.448,5.572s2.439,5.572,5.448,5.572c3.01,0,5.449-2.495,5.449-5.572C426.604,592.371,424.165,589.876,421.155,589.876L421.155,589.876z M421.146,591.891c-1.916,0-3.47,1.589-3.47,3.549c0,1.959,1.554,3.548,3.47,3.548s3.469-1.589,3.469-3.548C424.614,593.479,423.062,591.891,421.146,591.891L421.146,591.891zM421.146,591.891';

const PIES = ['pie', 'doughnut'];
// What a chart of this type draws its measures as: bars, lines, or slices
const seriesType = (type) => (PIES.includes(type) ? 'pie' : type === 'bar' ? 'bar' : 'line');
const on = (value) => value !== null && value !== undefined && value !== 'false';

// What the chart draws beyond its query, read from its attributes: format="eur, margin_rate:pct:line:right" gives the
// format of every measure, then for one measure its format and how it is drawn. Each parser throws, with a message
// for the author, on a value it cannot read.
export function seriesOptions(type, attr) {
  const { shared, entries } = parseFormat(attr('format'));
  const drawn = (word) => entries.filter((entry) => entry.draw.includes(word)).map((entry) => entry.column);
  return {
    // (measures drawn as lines are drawn over bars: on another chart every series is already a line)
    lines: type === 'bar' ? drawn('line') : [],
    right_axis: drawn('right'),
    named: entries.map((entry) => entry.column),
    formats: Object.fromEntries(entries.filter((entry) => entry.format !== null).map((entry) => [entry.column, entry.format])),
    shared_format: shared,
    stacked: attr('stacked') !== null,
    percent: attr('stacked') === 'percent',
    references: parseReferences(attr('reference')),
    labels: parseLabels(attr('labels')),
    axis: parseAxis(attr('axis')),
    colors: parseColors(attr('colors')),
    annotations: parseAnnotations(attr('annotations')),
    tooltip: splitList(attr('tooltip')),
  };
}

// What the chart cannot draw, checked in the page before its query leaves: an error shown in the component.
// (spec: its query, the measures of tooltip after those drawn)
export function checkDrawing(type, spec, attrs) {
  const attr = (name) => (Object.hasOwn(attrs, name) ? attrs[name] : null);
  const { named, references, labels, stacked, axis, percent, tooltip } = seriesOptions(type, attr);
  const tag = `${type}-chart`;
  const repeat = (attrs['repeat-by'] || '').trim() || null;
  if (PIES.includes(type)) {
    checkSeriesOptions({ measures: splitList(attrs.measure), repeat, single: true, tag, type: 'pie', labels });
    return;
  }
  checkSeriesOptions({
    measures: spec.measures.slice(0, drawnCount(type, attrs)),
    breakdown: attrs['breakdown-by'],
    repeat,
    named,
    references,
    tag,
    type: seriesType(type),
    labels,
    stacked,
    axis,
    percent,
    tooltip,
  });
}

// The ECharts option of one chart: the whole chart, or one panel of repeat-by
export function seriesOption(type, result, ctx) {
  const { spec } = ctx;
  let { rows } = result;
  const format_value = ctx.format;
  // The displayed names of the columns: { column: label }
  const labels_of_columns = answerLabels(result);
  // (the measures of `tooltip` come after the ones drawn)
  const drawn_count = drawnCount(type, { measure: ctx.attr('measure') });
  const all_measures = spec.measures;
  const measures = all_measures.slice(0, drawn_count);
  const extra_measures = all_measures.slice(drawn_count);
  const measure = measures[0];
  const by = ctx.by;
  const breakdown = ctx.attr('breakdown-by');
  // Time series (time="month") have no `by`: their periods are in the column date.
  const has_by = Boolean(by);
  const label_key = labelKey(spec, by);
  const options = seriesOptions(type, ctx.attr);
  // The format of a measure: its own (format="revenue:eur"), else the one of the chart (format="eur"), else
  // the one the server gives
  const format_of = (name) => namedIn(options.formats, name) ?? (options.shared_format || formatOf(result, name) || (spec.normalized ? 'pct' : undefined));
  const format = format_of(measure);
  // colors="Web:#2563eb" or colors="#2563eb, #f59e0b": given to ECharts, which draws on a canvas. var(--name)
  // is read from the page, so that it follows the theme.
  const theme_palette = ctx.colors.palette;
  const resolve = (color, k) => ctx.color(color, theme_palette[k % theme_palette.length]);
  const palette = options.colors.palette.length ? options.colors.palette.map(resolve) : theme_palette;
  const color_of = (k, name, measure) => {
    const named = namedColor(options.colors, name, measure);
    return named ? resolve(named, k) : palette[k % palette.length];
  };

  // Labels that are dates draw a time axis (not a pie). A row whose label is null has no place in time: it is
  // left out, rather than drawn at "null".
  const is_pie = PIES.includes(type);
  const is_time = !is_pie && isDateColumn(rows.map((row) => row[label_key]));
  if (is_time) {
    rows = rows.filter((row) => row[label_key] !== null && row[label_key] !== undefined);
  }

  // Long rows (label, breakdown, value) -> one series per measure, or per breakdown value
  const built = buildSeries(rows, {
    measures,
    breakdown,
    labelKey: label_key,
    labels: labels_of_columns,
    comparison: { column: previousColumn(result, measure), name: ctx.msg('chart.comparison') },
    lines: options.lines,
    rightAxis: options.right_axis,
    stacked: options.stacked,
  });
  const horizontal = on(ctx.attr('horizontal'));
  // On a time axis a point is [time, value]; with horizontal bars time is the Y axis: [value, time]
  const label_index = horizontal ? 1 : 0;
  // A click on a mark filters by on its value
  ctx.selectable(built.labelValues, { index: label_index });
  // The legend lists the values of a dimension: a click on one filters on it
  const legend_dimension = is_pie ? by : breakdown || undefined;
  ctx.legend(is_pie ? built.labelValues : breakdown ? new Map(rows.map((row) => [String(row[breakdown]), row[breakdown]])) : undefined, legend_dimension);
  const legend_selection = ctx.selectionOf(legend_dimension);
  const faded = (name) => legend_selection.length > 0 && !legend_selection.includes(name);
  // The values not selected are faded in the legend too
  const legend_data = (names) => names.map((name) => (faded(name) ? { name, textStyle: { opacity: 0.4 } } : { name }));
  const labels = built.labels;
  // Only values are highlighted: a condition on the dimension (a range) selects no bar
  const selection = has_by ? ctx.selection : [];
  // Label of the element under the mouse: `name` on a category axis, one item of `value` on a time axis
  const label_of = (params) => String(Array.isArray(params.value) ? params.value[label_index] : params.name);
  const is_selected = (params) => selection.includes(label_of(params));
  const multiple_series = built.series.length > 1;
  // tooltip="orders": their values under the series, each in its format. The text of the data is escaped: the
  // tooltip is HTML.
  const extra_values = extra_measures.length ? tooltipRows(rows, label_key, extra_measures) : null;
  const extra_lines = (label) => extra_measures.map((name) => {
    const value = extra_values.get(label)?.[name];
    return `<div>${ctx.escape(columnLabel(result, name))} <b style="float: right; margin-left: 16px">${ctx.escape(format_value(value, format_of(name)))}</b></div>`;
  }).join('');

  // What the engine says of the comparison (`note` of its column): one more line of the tooltip of the period
  // compared with, never written on the chart
  const note = built.series.some((item) => item.kind === 'comparison') ? comparisonNote(result, measure) : null;
  const note_line = `<div style="margin-top: 4px; max-width: 280px; white-space: normal; opacity: .75">${ctx.escape(note ?? '')}</div>`;

  if (is_pie) {
    const values = built.series[0].values;
    return {
      tooltip: extra_values ? {
        trigger: 'item',
        formatter: (params) => `<div>${params.marker}${ctx.escape(params.name)} <b style="float: right; margin-left: 16px">${ctx.escape(format_value(params.value, format))}</b></div>${extra_lines(params.name)}`,
      } : { trigger: 'item', valueFormatter: (value) => format_value(value, format) },
      legend: { type: 'scroll', top: 0, data: legend_data(labels) },
      animationDuration: 250,
      series: [{
        type: 'pie',
        radius: type === 'doughnut' ? ['45%', '70%'] : '70%',
        center: ['50%', '55%'],
        // labels: the value and the share of each slice, under its name
        label: options.labels ? { formatter: (params) => `${params.name}\n${format_value(params.value, format, { compact: true })} · ${format_value(params.percent / 100, 'pct')}` } : undefined,
        data: labels.map((label, k) => ({
          name: label,
          value: values[k],
          itemStyle: { opacity: selection.length && !selection.includes(label) ? 0.3 : 1, color: color_of(k, label) },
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
  const value_of = (value) => (Array.isArray(value) ? value[1 - label_index] : value);
  // labels: the value on each mark (above 60 labels, on one in two), or the total of each stack
  const totals = options.labels === 'total' ? stackTotals(drawn) : null;
  const value_label = (item, k, series_type, item_format) => {
    if (totals) {
      return totals[k].some((total) => total !== null) ? {
        show: true,
        position: horizontal ? 'right' : 'top',
        color: ctx.colors.text,
        formatter: (params) => (totals[k][params.dataIndex] === null ? '' : format_value(totals[k][params.dataIndex], item_format, { compact: true })),
      } : undefined;
    }
    if (options.labels !== 'value' || item.kind === 'comparison') {
      return undefined;
    }
    const inside = series_type === 'bar' && item.stack;
    return {
      show: true,
      position: inside ? 'inside' : series_type === 'bar' && horizontal ? 'right' : 'top',
      formatter: (params) => {
        const value = value_of(params.value);
        return value === null || value === undefined || (labels.length > 60 && params.dataIndex % 2) ? '' : format_value(value, item.raw ? 'pct' : item_format, { compact: true });
      },
    };
  };
  // labels="last": the name and the last value of each line at its end, instead of a legend
  const end_labels = options.labels === 'last';
  const series = drawn.map((item, k) => {
    const own_color = color_of(k, item.name, item.kind === 'comparison' ? undefined : item.measure);
    // breakdown-by: the values selected keep their color, the others fade
    const color = breakdown && faded(item.name) ? ctx.fade(own_color, 0.25) : own_color;
    const is_reference = item.kind === 'comparison';  // comparison period
    const series_type = item.kind === 'line' ? 'line' : seriesType(type);
    const item_format = format_of(item.measure);
    return {
      name: item.name,
      type: series_type,
      [horizontal ? 'xAxisIndex' : 'yAxisIndex']: axis_of(item),
      symbol: 'circle',
      showSymbol: labels.length <= 60 || selection.length > 0,
      connectNulls: false,
      stack: item.stack || undefined,
      label: value_label(item, k, series_type, item_format),
      endLabel: end_labels && series_type === 'line' ? {
        show: true,
        formatter: (params) => `${params.seriesName} ${format_value(value_of(params.value), item.raw ? 'pct' : item_format, { compact: true })}`,
      } : undefined,
      lineStyle: { color, type: is_reference ? 'dashed' : 'solid' },
      // Areas that are not stacked overlap: light enough to see the ones behind
      areaStyle: type === 'area' && !is_reference ? { color, opacity: item.stack ? 0.6 : 0.2 } : undefined,
      itemStyle: {
        color: selection.length ? (params) => (is_selected(params) ? color : ctx.fade(color, 0.25)) : color,
        opacity: is_reference && series_type === 'bar' ? 0.45 : 1,
      },
      tooltip: {
        // A share is shown with the value it comes from
        valueFormatter: (value, index) => (item.raw
          ? `${format_value(value_of(value), 'pct')} (${format_value(item.raw[index], item_format)})`
          : format_value(value_of(value), item_format)),
      },
      data: item.values.map((value, index) => {
        const label = labels[index];
        return !is_time ? value : horizontal ? [value, label] : [label, value];
      }),
    };
  });

  // One value axis, or two with a measure on the right (format="m:right"). Each takes the format of its first measure.
  // (a range of reference draws a band: both of its ends must be on the axis)
  const references = options.references.flatMap((reference) => (reference.to === undefined ? [reference.value] : [reference.value, reference.to]));
  const first_on = (index) => drawn.find((item) => axis_of(item) === index);
  const is_percent = (index) => drawn.some((item) => item.raw && axis_of(item) === index);
  const format_of_axis = (index) => (is_percent(index) ? 'pct' : format_of(first_on(index)?.measure));
  // axis="log": a value at or below zero cannot be drawn
  for (const item of drawn) {
    const wrong = options.axis[axis_of(item)].log && item.values.find((value) => value !== null && value !== undefined && Number(value) <= 0);
    if (wrong !== undefined && wrong !== false) {
      throw new Error(`axis="log": ${displayName(item.measure)} has a value of ${wrong}, which a logarithmic axis cannot draw. Remove log, or filter out the values at or below zero.`);
    }
  }
  const value_axis = (index) => {
    // axis="0..120000": a bound written wins
    const bounds = options.axis[index];
    // A reference line beyond the values would be out of the chart: the axis goes as far as it
    const beyond = index === 0 && references.length > 0 && !is_percent(index) && !bounds.log;
    const end = (side, fallback) => bounds[side] ?? fallback;
    return {
      type: bounds.log ? 'log' : 'value',
      name: index === 1 || multiple_series ? undefined : axisTitle(measure, labels_of_columns),
      axisLabel: { formatter: (value) => format_value(value, format_of_axis(index), { compact: true, axis: true }) },
      min: end('min', is_percent(index) ? 0 : beyond ? (extent) => axisBounds(references, extent).min : undefined),
      max: end('max', is_percent(index) ? 1 : beyond ? (extent) => axisBounds(references, extent).max : undefined),
      // The grid lines of the first axis are enough: two sets would not fall on the same values
      ...(index === 1 ? { position: horizontal ? 'top' : 'right', alignTicks: true, splitLine: { show: false } } : {}),
    };
  };
  const value_axes = (change) => (has_right_axis ? [change(value_axis(0)), change(value_axis(1))] : change(value_axis(0)));
  // Lines and bands: reference (on the value axis) and annotations (on the label axis)
  const value_key = horizontal ? 'xAxis' : 'yAxis';
  const label_key_of_mark = horizontal ? 'yAxis' : 'xAxis';
  const written = (value) => format_value(value, format_of_axis(0), { compact: true });
  const lines = [];
  const bands = [];
  for (const reference of options.references) {
    if (reference.to === undefined) {
      lines.push({ [value_key]: reference.value, label: { formatter: () => reference.label || written(reference.value) } });
    }
    else {
      const label = reference.label || `${written(reference.value)} – ${written(reference.to)}`;
      bands.push([{ [value_key]: reference.value, label: { formatter: () => label, position: horizontal ? 'insideTop' : 'insideTopLeft' } }, { [value_key]: reference.to }]);
    }
  }
  for (const { from, to, text: label } of placeAnnotations(options.annotations, labels, is_time)) {
    if (to === null) {
      lines.push({ [label_key_of_mark]: from, label: { formatter: () => label, position: horizontal ? 'insideEndTop' : 'end' } });
    }
    else {
      bands.push([{ [label_key_of_mark]: from, label: { formatter: () => label, position: horizontal ? 'insideLeft' : 'insideTop' } }, { [label_key_of_mark]: to }]);
    }
  }
  // (no series, when the chart has no measure: nothing to carry the lines)
  if ((lines.length || bands.length) && first_on(0)) {
    // Drawn with the first series of the first axis, in the accent: it belongs to no series
    const text = ctx.colors.accent;
    const carrier = series[drawn.indexOf(first_on(0))];
    carrier.markLine = lines.length ? {
      silent: true,
      symbol: 'none',
      animation: false,
      lineStyle: { color: text, type: 'dashed', width: 1.5, opacity: 0.9 },
      // Above a vertical line, where a horizontal chart is empty; along it when the second axis is there
      label: { color: text, position: !horizontal || has_right_axis ? 'insideEndTop' : 'start' },
      data: lines,
    } : undefined;
    carrier.markArea = bands.length ? {
      silent: true,
      animation: false,
      itemStyle: { color: text, opacity: 0.08 },
      label: { color: text },
      data: bands,
    } : undefined;
  }
  // The periods of a grain (time="week") are labelled on their own points, a few of them, as "Jul 6" or "Q3 2026":
  // the ticks ECharts chooses fall between weekly points, crowded ("Jul 6 8")
  const period_labels = is_time ? timeAxisLabels(labels.map((label) => dayOf(label)).filter(Boolean), spec?.date_granularity, {
    count: Math.max(2, Math.floor(ctx.width / 90)),
    locale: ctx.locale,
  }) : null;
  const period_text = new Map((period_labels || []).map(({ day, text }) => [Date.parse(`${day}T00:00:00Z`), text]));
  const label_axis = {
    type: is_time ? 'time' : 'category',
    data: is_time ? undefined : labels,
    // A time axis writes a label at each month and at days between them: on a narrow chart they would overlap.
    // Never `axisLabel: undefined`: ECharts takes it as the whole setting and draws no label on the axis.
    ...(is_time ? { axisLabel: { hideOverlap: true } } : {}),
    ...(period_labels ? {
      axisLabel: { hideOverlap: true, customValues: Array.from(period_text.keys()), formatter: (value) => period_text.get(value) ?? '' },
      axisTick: { customValues: Array.from(period_text.keys()) },
    } : {}),
    // (the dates of a time series need no title: the time column is named by the engine, not by the author)
    name: is_time && !has_by ? undefined : axisTitle(label_key, labels_of_columns),
    nameLocation: 'middle',
    nameGap: 28,
  };
  const repeat = (ctx.attr('repeat-by') || '').trim() || null;
  const horizontal_value_name = horizontal && [].concat(value_axes((axis) => axis)).some((axis) => axis.name);
  const horizontal_label_name = horizontal && !repeat && label_axis.name;
  const legend_shown = multiple_series && !end_labels;
  // The measures of a label are read together: the tooltip lists them all
  const several_measures = measures.length > 1 && !breakdown;
  return {
    useUTC: true,
    animationDuration: 250,
    tooltip: {
      trigger: seriesType(type) === 'line' || is_time || several_measures || extra_values ? 'axis' : 'item',
      axisPointer: (several_measures || extra_values) && type === 'bar' && !is_time ? { type: 'shadow' } : undefined,
      // tooltip="orders": the series of the label, then the measures not drawn; the note of the comparison under
      // the period compared with
      formatter: extra_values || note ? (params) => {
        const list = [].concat(params);
        const label = label_of(list[0]);
        const drawn_lines = list.map((point) => `<div>${point.marker}${ctx.escape(point.seriesName)} <b style="float: right; margin-left: 16px">${ctx.escape(series[point.seriesIndex].tooltip.valueFormatter(point.value, point.dataIndex))}</b></div>`).join('');
        const compared = note && list.some((point) => drawn[point.seriesIndex]?.kind === 'comparison');
        return `<div>${ctx.escape(list[0].axisValueLabel ?? label)}</div>${drawn_lines}${extra_values ? extra_lines(label) : ''}${compared ? note_line : ''}`;
      } : undefined,
    },
    legend: legend_shown ? { type: 'scroll', top: 0, data: breakdown ? legend_data(drawn.map((item) => item.name)) : undefined } : { show: false },
    grid: horizontal ? {
      // Horizontal bars: the grid holds the titles of the axes too, not only their labels. The title of the dimension,
      // above the labels and aligned on their right, may be wider than them: it would be cut at the left edge.
      // (the titles take the room kept for them otherwise: 25 px above for the dimension, 25 px below for the measure)
      left: 12, right: end_labels ? 120 : 24, top: legend_shown ? (horizontal_label_name ? 24 : 40) : (horizontal_label_name ? 5 : 30), bottom: horizontal_value_name ? 9 : 12,
      outerBoundsMode: 'same', outerBoundsContain: 'all',
    } : { containLabel: true, left: 12, right: end_labels ? 120 : 24, top: legend_shown ? 40 : 30, bottom: 34 },
    // Horizontal bars: the measure below its axis, the dimension above its labels, as on a vertical chart turned
    xAxis: horizontal ? value_axes((axis) => ({ ...axis, nameLocation: 'middle', nameGap: 28 })) : label_axis,
    yAxis: horizontal
      // (not in a panel of repeat-by, whose title is above it)
      ? { ...label_axis, name: horizontal_label_name || undefined, inverse: true, nameLocation: 'start', nameGap: 12, nameTextStyle: { align: 'right' } }
      : value_axes((axis) => ({ ...axis, nameTextStyle: { align: 'left' } })),
    series,
    toolbox: selectTool(ctx),
  };
}

// select_tool="country" (set by <bar-chart-grid> on its charts): a button that sends custom-select with the dimension,
// which the grid reads to break its other charts down by it
function selectTool(ctx) {
  const dimension = ctx.attr('select_tool');
  return dimension ? {
    feature: { myTool1: { show: true, title: 'Select', icon: SELECT_ICON, onclick: () => ctx.send('custom-select', dimension) } },
  } : undefined;
}

// The drawing of a chart of series: { tag, option, check } (check: before the query, in the page only)
export function seriesDrawing(type) {
  return {
    tag: `${type}-chart`,
    render: (data, ctx) => seriesOption(type, data.answer, ctx),
    check: (spec, attrs) => checkDrawing(type, spec, attrs),
  };
}
