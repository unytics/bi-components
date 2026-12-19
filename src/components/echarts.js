// Without a build, this import is ECharts itself, downloaded with the module, as the page always did. The build
// replaces it with an empty module (scripts/build.mjs): bi-components.js then loads echarts.js, next to it, when
// the first chart renders (src/components/libraries.js). A page with no chart never downloads it.
import * as withModule from 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.esm.min.js';
import { loadLibrary } from './libraries.js';
import { libraryOn } from '../libraries.js';
import { ChartElement, followDashboard } from './base_chart.js';
import { DEFAULT_PALETTE } from '../dashboard.js';
import { columnLabel, escapeHtml, isDateColumn, parseFormat } from '../format.js';
import { comparisonNote, formatOf, labelKey, previousColumn } from '../answer.js';
import { answerLabels } from '../export.js';
import { displayName, namedIn, selectedValues, splitList } from '../query_spec.js';
import { axisBounds, axisTitle, buildSeries, echartsLocale as localeFor, checkSeriesOptions, namedColor, parseAnnotations, parseAxis, parseColors, parseLabels, parseReferences, placeAnnotations, stackTotals, toPercent, tooltipRows } from './series.js';
import { drawPanels, panelsCss } from './panels.js';
import { describeChart } from '../describe.js';
import { localeOf } from '../i18n.js';
import { timeAxisLabels } from '../periods.js';
import { dayOf } from './explorer_model.js';


// ---------------------------------------------------------------------------
// ECharts theme "app": follows `window.dashboard.theme` (light / dark + palette) and the --bic-* variables of the
// page (src/theme.css lists them: colours, --bic-palette and --bic-font are read here, as a canvas has no CSS).
// Fine rules, few gridlines, labels of 13px in the muted colour, the reference lines in the accent. Custom charts
// can use it too:
//
//   const chart = window.echarts.init(element, 'app');
// ---------------------------------------------------------------------------

// Resolves a CSS variable to a plain `rgba(...)` string ECharts can manipulate (a variable may hold oklch(),
// light-dark(), another var(): the page resolves it, in its own light or dark mode).
let colorContext;  // one canvas for every conversion

export function cssColor(variable, fallback) {
  return rgba(`var(${variable}, ${fallback})`);
}

// Any CSS color (a name, #hex, oklch(...), var(--name)) as `rgba(...)`, read from the page
function rgba(color) {
  const probe = document.createElement('span');
  probe.style.cssText = `display: none; color: ${color}`;
  document.documentElement.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  colorContext = colorContext || document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const context = colorContext;
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = computed;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(3)})`;
}

// The value of a custom property of the page (the theme file sets them on :root), '' when not set
function rootProperty(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// "#0f766e, rgb(245, 158, 11), var(--brand-3)" -> its colors: the commas inside parentheses do not split
export function splitColors(text) {
  const colors = [];
  let depth = 0;
  let current = '';
  for (const character of String(text)) {
    depth += character === '(' ? 1 : character === ')' ? -1 : 0;
    if (character === ',' && depth === 0) {
      colors.push(current.trim());
      current = '';
    }
    else {
      current += character;
    }
  }
  colors.push(current.trim());
  return colors.filter(Boolean);
}

// --bic-palette of the theme file: the colors of the series. Read once per value and mode (a var() in it may
// change with the mode). A word that is not a color is left out, so a typo never paints a series black.
let paletteCache = { key: null, colors: null };

// Which side of light-dark() the page is on now: data-theme, a color-scheme of the page, or the system's
function schemeKey() {
  return rgba('light-dark(#000, #fff)');
}

export function cssPalette() {
  const text = rootProperty('--bic-palette');
  const key = `${text}|${document.documentElement.dataset.theme || ''}|${schemeKey()}`;
  if (key !== paletteCache.key) {
    const colors = splitColors(text).filter((color) => color.startsWith('var(') || CSS.supports('color', color)).map(rgba);
    paletteCache = { key, colors: colors.length ? colors : null };
  }
  return paletteCache.colors;
}

const samePalette = (a, b) => a.length === b.length && a.every((color, index) => color === b[index]);

// The colors of the series: a palette given in JavaScript (dashboard.sync, the state of a Host) wins, then
// --bic-palette of the page, then the default one.
export function themePalette(theme = {}) {
  const given = Array.isArray(theme.palette) && theme.palette.length ? theme.palette : null;
  if (given && !samePalette(given, DEFAULT_PALETTE)) {
    return given;
  }
  return cssPalette() || DEFAULT_PALETTE;
}

// --bic-font of the theme file: the font of the components is CSS, that of a chart is drawn on a canvas and
// must be given to ECharts. Without it, the font of the page, as the other components; null without a page.
export function cssFont() {
  return rootProperty('--bic-font') || (document.body && getComputedStyle(document.body).fontFamily) || null;
}

let registeredTheme;
let lastTheme = {};

// Called by the module and by every chart on a theme change: the work is done once per theme. Before ECharts is
// loaded, the theme is kept for when it is.
export function registerAppTheme(theme = {}) {
  lastTheme = theme;
  if (!echarts) {
    return;
  }
  const dark = theme.mode === 'dark';
  const colors = {
    text: cssColor('--bic-fg', dark ? '#e9ecf5' : '#141413'),
    muted: cssColor('--bic-muted', dark ? '#a2aac0' : '#73726c'),
    line: cssColor('--bic-border', dark ? '#2f3846' : '#e3e0d5'),
    background: cssColor('--bic-bg', dark ? '#11162a' : '#ffffff'),
    palette: themePalette(theme),
    font: cssFont(),
  };
  const signature = JSON.stringify([theme, colors]);
  if (signature === registeredTheme) {
    return;
  }
  registeredTheme = signature;
  echarts.registerTheme('app', appTheme(colors));
}

// The colours of a printed chart: those of a light page, whatever the theme of the screen
const PRINT_COLORS = { text: '#141413', muted: '#73726c', line: '#e3e0d5', background: '#ffffff', accent: '#e63e0c' };

function appTheme({ text, muted = echarts.color.modifyAlpha(text, 0.7), line, background, palette, font }) {
  const label = { color: muted, fontSize: 13 };
  const axis = {
    axisLine: { show: false, lineStyle: { color: line } },
    axisTick: { show: false, lineStyle: { color: line } },
    axisLabel: label,
    splitLine: { lineStyle: { color: line } },
    nameTextStyle: { color: muted, fontSize: 13 },
  };
  return {
    color: palette?.length ? palette : DEFAULT_PALETTE,
    backgroundColor: 'transparent',
    textStyle: font ? { color: text, fontFamily: font, fontSize: 13 } : { color: text, fontSize: 13 },
    title: { textStyle: { color: text }, subtextStyle: { color: muted } },
    legend: { textStyle: { color: text, fontSize: 13 }, pageTextStyle: { color: muted }, pageIconColor: muted, itemGap: 16, itemWidth: 12, itemHeight: 12, icon: 'roundRect' },
    // Sizes kept from ECharts 5, so that charts look the same in ECharts 6
    line: { symbolSize: 4, lineStyle: { width: 2 } },
    bar: { barMaxWidth: 56 },
    pie: { labelLine: { length2: 15 }, itemStyle: { borderColor: background, borderWidth: 1 } },
    tooltip: {
      backgroundColor: background, borderColor: line, borderWidth: 1, padding: [8, 12],
      textStyle: { color: text, fontSize: 13 },
      extraCssText: 'box-shadow: 0 2px 6px rgb(0 0 0 / .08); border-radius: 4px; font-variant-numeric: tabular-nums;',
    },
    // The axis of the labels keeps its line, the baseline; the value axis has its gridlines only
    categoryAxis: { ...axis, axisLine: { show: true, lineStyle: { color: muted } }, splitLine: { show: false } },
    valueAxis: axis,
    timeAxis: { ...axis, axisLine: { show: true, lineStyle: { color: muted } }, splitLine: { show: false } },
    logAxis: axis,
    radar: { axisName: { color: muted }, splitLine: { lineStyle: { color: line } }, axisLine: { lineStyle: { color: line } }, splitArea: { show: false } },
    toolbox: { iconStyle: { borderColor: muted } },
  };
}

// ECharts, once loaded: the one of the page when it has one (custom charts use window.echarts), else ours
let echarts;

function adopt(library) {
  if (!echarts) {
    // (window.echarts may also be an element with id="echarts": replaced, as a classic echarts.js would do)
    window.echarts = libraryOn(window, 'echarts') || library;
    echarts = window.echarts;
    registerAppTheme(lastTheme);
  }
  return echarts;
}

// The library, loaded once: every chart waits for it next to its query. Custom scripts of a page of your own wait
// for it too: `const echarts = await BIComponents.echarts()` (docs/guides/custom-charts.md).
export function loadECharts() {
  return echarts ? Promise.resolve(echarts) : loadLibrary('echarts').then(adopt);
}
window.BIComponents = Object.assign(window.BIComponents || {}, { echarts: loadECharts });

// At start-up, at once: ECharts imported with this module (no build), or already on the page: loaded by the page
// before bi-components.js, or put there by a Host for a dashboard that mentions echarts. Custom scripts that run
// next then find window.echarts and the theme "app". Otherwise ECharts comes with the first chart, or when a script
// asks for it: nothing here can know that a script of the page will use window.echarts before that.
if (withModule.init || libraryOn(window, 'echarts')) {
  adopt(libraryOn(window, 'echarts') || withModule);
}
let unsubscribeTheme;
// The charts of the page: drawn again when the system goes light or dark (a page whose colours follow it, as
// layout.css does: its variables change without any change of the dashboard)
const CHARTS = new Set();
let schemeMedia;
if (typeof window.matchMedia === 'function') {
  schemeMedia = window.matchMedia('(prefers-color-scheme: dark)');
  schemeMedia.addEventListener?.('change', () => {
    registerAppTheme(lastTheme);
    CHARTS.forEach((chart) => chart.dashboard && chart.on_theme_change());
  });
}
followDashboard((dashboard) => {
  registerAppTheme(dashboard.theme);
  unsubscribeTheme?.();
  unsubscribeTheme = dashboard.subscribe((change) => change.type === 'theme' && registerAppTheme(dashboard.theme));
});


const SELECT_ICON = 'path://M432.45,595.444c0,2.177-4.661,6.82-11.305,6.82c-6.475,0-11.306-4.567-11.306-6.82s4.852-6.812,11.306-6.812C427.841,588.632,432.452,593.191,432.45,595.444L432.45,595.444z M421.155,589.876c-3.009,0-5.448,2.495-5.448,5.572s2.439,5.572,5.448,5.572c3.01,0,5.449-2.495,5.449-5.572C426.604,592.371,424.165,589.876,421.155,589.876L421.155,589.876z M421.146,591.891c-1.916,0-3.47,1.589-3.47,3.549c0,1.959,1.554,3.548,3.47,3.548s3.469-1.589,3.469-3.548C424.614,593.479,423.062,591.891,421.146,591.891L421.146,591.891zM421.146,591.891';


// The chart of frozen figures (table="q_..."): nothing in it is clickable. Its marks show no pointer and its legend
// hides nothing; hover and tooltips stay. No handler is registered: a click filters nothing.
function inert(chart) {
  const setOption = chart.setOption.bind(chart);
  const still = (item) => (item && typeof item === 'object' ? { ...item, cursor: 'default' } : item);
  chart.setOption = (option, ...rest) => setOption(option && typeof option === 'object' ? {
    ...option,
    ...(option.series ? { series: Array.isArray(option.series) ? option.series.map(still) : still(option.series) } : {}),
    ...(option.legend && typeof option.legend === 'object' && !Array.isArray(option.legend) ? { legend: { ...option.legend, selectedMode: false } } : {}),
  } : option, ...rest);
  return chart;
}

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
      return panelsCss(this.length_of('height', this.getAttribute('height'), '200px'));
    }
    return `.bic-content { width: 100%; height: ${this.length_of('height', this.getAttribute('height'), '400px')}; }`;
  }

  connectedCallback() {
    super.connectedCallback();
    CHARTS.add(this);
    this.resize_observer = this.resize_observer || new ResizeObserver(() => this.charts.forEach((chart) => chart.resize()));
    this.resize_observer.observe(this.contentElement);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    CHARTS.delete(this);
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

  // The image of the chart, as a data URL. Charts are transparent: the PNG gets the background of the
  // theme, or it would be unreadable once pasted in a dark slide.
  export_png() {
    const dark = this.dashboard.theme.mode === 'dark';
    const options = { type: 'png', pixelRatio: 2, backgroundColor: cssColor('--bic-bg', dark ? '#11162a' : '#ffffff') };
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
    echarts.registerTheme('app-print', appTheme({ ...PRINT_COLORS, palette: themePalette(this.dashboard.theme), font: cssFont() }));
    const screen = this.chart;
    const figure = echarts.init(null, 'app-print', { renderer: 'svg', ssr: true, width, height, locale: localeFor(localeOf(this), echarts) });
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
    return this.printing ? PRINT_COLORS.text : cssColor('--bic-fg', this.dashboard.theme.mode === 'dark' ? '#e9ecf5' : '#141413');
  }

  // The accent: what matters, drawn over the series (reference lines, targets)
  accent_color() {
    return this.printing ? PRINT_COLORS.accent : cssColor('--bic-accent', this.dashboard.theme.mode === 'dark' ? '#ff7a4d' : '#e63e0c');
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
    // The theme file may come after the module: read it again (nothing is done when it did not change)
    if (this.dashboard) {
      registerAppTheme(this.dashboard.theme);
    }
    const chart = echarts.init(element, 'app', { locale: localeFor(localeOf(this), echarts) });
    if (this.frozen) {
      return inert(chart);
    }
    chart.on('click', (params) => {
      const dimension = this.by;
      const value = this.label_values?.get(this.label_of(params));
      if (dimension && value !== undefined) {
        const event = params.event?.event || {};
        // Ctrl / Cmd + click adds the value to the selection
        this.dashboard.filters.toggle(dimension, value, { multi: Boolean(event.ctrlKey || event.metaKey) });
      }
    });
    // A legend of the values of a dimension (breakdown-by, or the slices of a pie): a click filters on the value,
    // as Ctrl + click on a bar, instead of hiding its series. ECharts has already hidden it when it tells: the
    // legend is put back first. A legend of measures still hides and shows them.
    chart.on('legendselectchanged', (params) => {
      const value = this.legend_values?.get(params.name);
      if (!this.legend_dimension || value === undefined) {
        return;
      }
      chart.dispatchAction({ type: 'legendAllSelect' });
      this.dashboard.filters.toggle(this.legend_dimension, value, { multi: true });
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
      // (each parser throws, with a message for the author, on a value it cannot read)
      labels: parseLabels(this.getAttribute('labels')),
      axis: parseAxis(this.getAttribute('axis')),
      colors: parseColors(this.getAttribute('colors')),
      annotations: parseAnnotations(this.getAttribute('annotations')),
      tooltip: splitList(this.getAttribute('tooltip')),
    };
  }

  // A chart with breakdown-by keeps every series when the page filters on it: the selection is highlighted
  get exclude_breakdown_filter() {
    return true;
  }

  // The measures the chart draws: those of `measure`. `build_spec` adds the ones of `tooltip` after them.
  get drawn_count() {
    const raw = this.attr('measure') ?? '';
    return this.multi_measures ? splitList(raw).length : [raw.trim()].filter(Boolean).length;
  }

  // What the chart cannot draw is an error shown in the component, before any query.
  build_spec() {
    const spec = super.build_spec();
    const { named, references, labels, stacked, axis, percent, tooltip } = this.series_options;
    const type = this.multi_measures ? (this.chart_type === 'bar' ? 'bar' : 'line') : 'pie';
    // tooltip="orders": more measures in the same query, shown in the tooltip and not drawn
    const with_tooltip = () => ({ ...spec, measures: [...spec.measures, ...tooltip.filter((measure, k) => !spec.measures.includes(measure) && tooltip.indexOf(measure) === k)] });
    if (!this.multi_measures) {
      checkSeriesOptions({ measures: splitList(this.attr('measure')), repeat: this.repeat_by, single: true, tag: this.localName, type, labels });
      return with_tooltip();
    }
    checkSeriesOptions({
      measures: spec.measures,
      breakdown: this.attr('breakdown-by'),
      repeat: this.repeat_by,
      named,
      references,
      tag: this.localName,
      type,
      labels,
      stacked,
      axis,
      percent,
      tooltip,
    });
    return with_tooltip();
  }

  // ECharts is loaded while the query runs, the first time
  async get_data(spec) {
    const [result] = await Promise.all([super.get_data(spec), loadECharts()]);
    return result;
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

  // ---- Text alternative ----

  // The measures the description speaks of: those drawn, not those of the tooltip
  described_measures(spec) {
    return spec.measures.slice(0, this.drawn_count);
  }

  // The format of a measure, as chart_option finds it
  described_format(name, result, spec) {
    const options = this.series_options;
    return namedIn(options.formats, name) ?? (options.shared_format || formatOf(result, name) || (spec.normalized ? 'pct' : undefined));
  }

  // "Bar chart, Revenue by country. 5 points. Revenue: lowest €1,234 (Spain), highest..." (describe.js)
  describe(result, spec) {
    const rows = result.rows || [];
    const label = (name) => columnLabel(result, name);
    // (the periods of a time series without a label read as their grain: "Revenue by month")
    const dimension = (name) => columnLabel(result, name, { spec, lang: this.language, lower: true });
    const breakdown = this.attr('breakdown-by') || this.repeat_by;
    // The columns that name a point: the dimensions of the query, else the time column of a time series
    const fallback = labelKey(spec);
    const dimensions = spec.dimensions?.length ? [...spec.dimensions] : [fallback].filter(Boolean);
    if (breakdown && !dimensions.includes(breakdown) && rows.some((row) => row[breakdown] !== undefined)) {
      dimensions.push(breakdown);
    }
    const first = dimensions[0];
    const time = Boolean(first) && isDateColumn(rows.map((row) => row[first]));
    return describeChart({
      tag: this.localName,
      title: this.getAttribute('title'),
      measures: this.described_measures(spec).map((name) => ({ key: name, label: label(name), format: this.described_format(name, result, spec) })),
      dimensions,
      dimensionLabel: dimensions.map(dimension).join(', '),
      rows,
      time,
      lang: this.language,
      locale: localeOf(this),
    });
  }

  // The ECharts option of one chart: the whole chart, or one panel of repeat-by
  chart_option(result, spec) {
    let { rows } = result;
    // The displayed names of the columns: { column: label }
    const labels_of_columns = answerLabels(result);
    // (the measures of `tooltip` come after the ones drawn)
    const all_measures = spec.measures;
    const measures = all_measures.slice(0, this.drawn_count);
    const extra_measures = all_measures.slice(this.drawn_count);
    const measure = measures[0];
    const by = this.by;
    const breakdown = this.attr('breakdown-by');
    // Time series (time="month") have no `by`: their periods are in the column date.
    const has_by = Boolean(by);
    const label_key = labelKey(spec, by);
    const options = this.series_options;
    // The format of a measure: its own (format="revenue:eur"), else the one of the chart (format="eur"), else
    // the one the server gives
    const format_of = (name) => namedIn(options.formats, name) ?? (options.shared_format || formatOf(result, name) || (spec.normalized ? 'pct' : undefined));
    const format = format_of(measure);
    // colors="Web:#2563eb" or colors="#2563eb, #f59e0b": given to ECharts, which draws on a canvas. var(--name)
    // is read from the page, so that it follows the theme.
    const theme_palette = themePalette(this.dashboard.theme);
    const resolve = (color, k) => (color.startsWith('var(') ? cssColor(color.slice(4, -1), theme_palette[k % theme_palette.length]) : color);
    const palette = options.colors.palette.length ? options.colors.palette.map(resolve) : theme_palette;
    const color_of = (k, name, measure) => {
      const named = namedColor(options.colors, name, measure);
      return named ? resolve(named, k) : palette[k % palette.length];
    };

    // Labels that are dates draw a time axis (not a pie). A row whose label is null has no place in time: it is
    // left out, rather than drawn at "null".
    const is_pie = ['pie', 'doughnut'].includes(this.chart_type);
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
      comparison: { column: previousColumn(result, measure), name: this.msg('chart.comparison') },
      lines: options.lines,
      rightAxis: options.right_axis,
      stacked: options.stacked,
    });
    this.label_values = built.labelValues;
    // The legend lists the values of a dimension: a click on one filters on it
    this.legend_dimension = is_pie ? by : breakdown || undefined;
    this.legend_values = is_pie ? built.labelValues : breakdown ? new Map(rows.map((row) => [String(row[breakdown]), row[breakdown]])) : undefined;
    const legend_selection = this.selected_values(this.legend_dimension);
    const faded = (name) => legend_selection.length > 0 && !legend_selection.includes(name);
    // The values not selected are faded in the legend too
    const legend_data = (names) => names.map((name) => (faded(name) ? { name, textStyle: { opacity: 0.4 } } : { name }));
    const labels = built.labels;
    // Only values are highlighted: a condition on the dimension (a range) selects no bar
    const selection = has_by ? this.selected_values(by) : [];
    const horizontal = this.is_horizontal;
    // On a time axis a point is [time, value]; with horizontal bars time is the Y axis: [value, time]
    this.label_index = horizontal ? 1 : 0;
    const is_selected = (params) => selection.includes(this.label_of(params));
    const multiple_series = built.series.length > 1;
    // tooltip="orders": their values under the series, each in its format. The text of the data is escaped: the
    // tooltip is HTML.
    const extra_values = extra_measures.length ? tooltipRows(rows, label_key, extra_measures) : null;
    const extra_lines = (label) => extra_measures.map((name) => {
      const value = extra_values.get(label)?.[name];
      return `<div>${escapeHtml(columnLabel(result, name))} <b style="float: right; margin-left: 16px">${escapeHtml(this.format_value(value, format_of(name)))}</b></div>`;
    }).join('');

    // What the engine says of the comparison (`note` of its column): one more line of the tooltip of the period
    // compared with, never written on the chart
    const note = built.series.some((item) => item.kind === 'comparison') ? comparisonNote(result, measure) : null;
    const note_line = `<div style="margin-top: 4px; max-width: 280px; white-space: normal; opacity: .75">${escapeHtml(note ?? '')}</div>`;

    if (['pie', 'doughnut'].includes(this.chart_type)) {
      const values = built.series[0].values;
      return {
        tooltip: extra_values ? {
          trigger: 'item',
          formatter: (params) => `<div>${params.marker}${escapeHtml(params.name)} <b style="float: right; margin-left: 16px">${escapeHtml(this.format_value(params.value, format))}</b></div>${extra_lines(params.name)}`,
        } : { trigger: 'item', valueFormatter: (value) => this.format_value(value, format) },
        legend: { type: 'scroll', top: 0, data: legend_data(labels) },
        animationDuration: 250,
        series: [{
          type: 'pie',
          radius: this.chart_type === 'doughnut' ? ['45%', '70%'] : '70%',
          center: ['50%', '55%'],
          // labels: the value and the share of each slice, under its name
          label: options.labels ? { formatter: (params) => `${params.name}\n${this.format_value(params.value, format, { compact: true })} · ${this.format_value(params.percent / 100, 'pct')}` } : undefined,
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
    const value_of = (value) => (Array.isArray(value) ? value[1 - this.label_index] : value);
    // labels: the value on each mark (above 60 labels, on one in two), or the total of each stack
    const totals = options.labels === 'total' ? stackTotals(drawn) : null;
    const value_label = (item, k, type, item_format) => {
      if (totals) {
        return totals[k].some((total) => total !== null) ? {
          show: true,
          position: horizontal ? 'right' : 'top',
          color: this.text_color(),
          formatter: (params) => (totals[k][params.dataIndex] === null ? '' : this.format_value(totals[k][params.dataIndex], item_format, { compact: true })),
        } : undefined;
      }
      if (options.labels !== 'value' || item.kind === 'comparison') {
        return undefined;
      }
      const inside = type === 'bar' && item.stack;
      return {
        show: true,
        position: inside ? 'inside' : type === 'bar' && horizontal ? 'right' : 'top',
        formatter: (params) => {
          const value = value_of(params.value);
          return value === null || value === undefined || (labels.length > 60 && params.dataIndex % 2) ? '' : this.format_value(value, item.raw ? 'pct' : item_format, { compact: true });
        },
      };
    };
    // labels="last": the name and the last value of each line at its end, instead of a legend
    const end_labels = options.labels === 'last';
    const series = drawn.map((item, k) => {
      const own_color = color_of(k, item.name, item.kind === 'comparison' ? undefined : item.measure);
      // breakdown-by: the values selected keep their color, the others fade
      const color = breakdown && faded(item.name) ? echarts.color.modifyAlpha(own_color, 0.25) : own_color;
      const is_reference = item.kind === 'comparison';  // comparison period
      const type = item.kind === 'line' ? 'line' : this.chart_type;
      const item_format = format_of(item.measure);
      return {
        name: item.name,
        type,
        [horizontal ? 'xAxisIndex' : 'yAxisIndex']: axis_of(item),
        symbol: 'circle',
        showSymbol: labels.length <= 60 || selection.length > 0,
        connectNulls: false,
        stack: item.stack || undefined,
        label: value_label(item, k, type, item_format),
        endLabel: end_labels && type === 'line' ? {
          show: true,
          formatter: (params) => `${params.seriesName} ${this.format_value(value_of(params.value), item.raw ? 'pct' : item_format, { compact: true })}`,
        } : undefined,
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
            ? `${this.format_value(value_of(value), 'pct')} (${this.format_value(item.raw[index], item_format)})`
            : this.format_value(value_of(value), item_format)),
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
        axisLabel: { formatter: (value) => this.format_value(value, format_of_axis(index), { compact: true, axis: true }) },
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
    const written = (value) => this.format_value(value, format_of_axis(0), { compact: true });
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
      const text = this.accent_color();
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
      count: Math.max(2, Math.floor((this.clientWidth || 600) / 90)),
      locale: localeOf(this),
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
    const select_tool = this.getAttribute('select_tool');
    const horizontal_value_name = horizontal && [].concat(value_axes((axis) => axis)).some((axis) => axis.name);
    const horizontal_label_name = horizontal && !this.repeat_by && label_axis.name;
    const legend_shown = multiple_series && !end_labels;
    // The measures of a label are read together: the tooltip lists them all
    const several_measures = measures.length > 1 && !breakdown;
    return {
      useUTC: true,
      animationDuration: 250,
      tooltip: {
        trigger: this.chart_type === 'line' || is_time || several_measures || extra_values ? 'axis' : 'item',
        axisPointer: (several_measures || extra_values) && this.chart_type === 'bar' && !is_time ? { type: 'shadow' } : undefined,
        // tooltip="orders": the series of the label, then the measures not drawn; the note of the comparison under
        // the period compared with
        formatter: extra_values || note ? (params) => {
          const list = [].concat(params);
          const label = this.label_of(list[0]);
          const drawn_lines = list.map((point) => `<div>${point.marker}${escapeHtml(point.seriesName)} <b style="float: right; margin-left: 16px">${escapeHtml(series[point.seriesIndex].tooltip.valueFormatter(point.value, point.dataIndex))}</b></div>`).join('');
          const compared = note && list.some((point) => drawn[point.seriesIndex]?.kind === 'comparison');
          return `<div>${escapeHtml(list[0].axisValueLabel ?? label)}</div>${drawn_lines}${extra_values ? extra_lines(label) : ''}${compared ? note_line : ''}`;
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
    // Otherwise the sort of Chart, written again: Babel in loose mode reads `super.default_sort` on the prototype,
    // where `this` is not the element
    return this.is_horizontal ? { sort_by: measure, sort_ascending: false } : { sort_by: this.attr('by') || null, sort_ascending: true };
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
