// Without a build, this import is ECharts itself, downloaded with the module, as the page always did. The build
// replaces it with an empty module (scripts/build.mjs): bi-components.js then loads echarts.js, next to it, when
// the first chart renders (src/components/libraries.js). A page with no chart never downloads it.
import * as withModule from 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.esm.min.js';
import { loadLibrary } from './libraries.js';
import { libraryOn } from '../libraries.js';
import { ChartElement, followDashboard } from './base_chart.js';
import { DEFAULT_PALETTE } from '../dashboard.js';
import { columnLabel, isDateColumn, parseFormat } from '../format.js';
import { labelKey } from '../answer.js';
import { selectedValues, splitList } from '../query_spec.js';
import { echartsLocale as localeFor, checkSeriesOptions } from './series.js';
import { drawPanels, panelsCss } from './panels.js';
import { describeChart } from '../describe.js';
import { localeOf } from '../i18n.js';
import { echartsOption, formatIn, optionContext, registerMaps } from '../definition_context.js';
import { queryOf, setTypeClass, takesSeveral } from '../registry.js';
import { DEFINITION, EChartsElement, adoptParent } from '../component_class.js';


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

// The ECharts chart of the page: its instance (one, or one per panel with repeat-by), its theme, its size, its clicks
// on a value of by, its downloads, its print and its states. A definition of type echarts is drawn by the class
// chartElement(definition) makes of it (below); a drawing of the library may extend that class (<histogram-chart>).
export class EChart extends ChartElement {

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
      // (a render that waits for other answers prints the option drawn on the screen)
      if (this.waited_option) {
        figure.setOption(this.waited_option, true);
      }
      else {
        this.generate_html(this.last_result, this.build_spec());
      }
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
    chart.on('click', (params) => this.on_mark_click(params));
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

  // A click on a mark filters by on its value
  on_mark_click(params) {
    const dimension = this.by;
    const value = this.label_values?.get(this.label_of(params));
    if (dimension && value !== undefined) {
      const event = params.event?.event || {};
      // Ctrl / Cmd + click adds the value to the selection
      this.dashboard.filters.toggle(dimension, value, { multi: Boolean(event.ctrlKey || event.metaKey) });
    }
  }

  on_theme_change() {
    registerAppTheme(this.dashboard.theme);
    if (this.chart && this.last_result && this.state === 'ready') {
      this.dispose_charts();
      this.generate_html(this.last_result, this.build_spec());
    }
  }

  // The colour of the background of the page: white on a printed sheet
  get background_color() {
    return this.printing ? '#ffffff' : cssColor('--bic-bg', this.dashboard.theme.mode === 'dark' ? '#11162a' : '#ffffff');
  }

  // A chart with breakdown-by keeps every series when the page filters on it: the selection is highlighted
  get exclude_breakdown_filter() {
    return true;
  }

  get attributes_object() {
    return this.attributes_map;
  }

  // The values of by selected in the page
  get selection() {
    return this.selected_values(this.by);
  }

  // format="eur, margin_rate:pct": the format of a measure, else the one of the chart, else the server's
  format_of(name, result) {
    return formatIn(this.getAttribute('format'), result, name);
  }

  // ECharts is loaded while the query runs, the first time
  async get_data(spec) {
    const [result] = await Promise.all([this.ask_answer(spec), loadECharts()]);
    return result;
  }

  ask_answer(spec) {
    return super.get_data(spec);
  }

}


// The class of a definition of type echarts (src/registry.js): the chart of the library, with the option render
// returns. render may be async (ctx.query: the answer of another query); click(params, ctx), when written, is called
// by a click on a mark in place of the filter on a value of by.
// PROTOTYPE: one class for every definition, which reads its definition on the class of the element (DEFINITION,
// src/component_class.js): the parent of BIComponents.EChartsElement, so that a class of a company extends it.
class DefinedChart extends EChart {

    get [DEFINITION]() {
      return this.constructor[DEFINITION];
    }

    get multi_measures() {
      return takesSeveral(this[DEFINITION]);
    }

    get default_sort() {
      return this[DEFINITION].query?.sort?.(this.attributes_object) || {};
    }

    // repeat-by="region": one small chart per value (src/components/panels.js), for a definition that has it
    // (Babel in loose mode reads a getter of super on the prototype, where `this` is not the element: not used)
    get repeat_by() {
      return this[DEFINITION].manifest.attributes['repeat-by'] ? (this.getAttribute('repeat-by') || '').trim() || null : null;
    }

    // The query of the definition, after the checks of the page: an error is shown in the component, before any query.
    // A drawing of the library may check more (its check, src/registry.js); otherwise the checks every chart makes.
    build_spec() {
      const attrs = this.attributes_object;
      if (this[DEFINITION].pageCheck) {
        const spec = queryOf(this[DEFINITION], attrs, this.query_state());
        this[DEFINITION].pageCheck(spec, attrs);
        return spec;
      }
      // A tag that draws the values of by cannot draw without it
      const needsBy = (this[DEFINITION].manifest.requires || []).some((group) => group.length === 1 && group[0] === 'by');
      if (needsBy && !this.by) {
        throw new Error(`<${this.localName}> needs a "by" attribute.`);
      }
      if (!this.multi_measures) {
        checkSeriesOptions({ measures: splitList(this.attr('measure')), single: true, tag: this.localName });
      }
      const spec = queryOf(this[DEFINITION], attrs, this.query_state());
      checkSeriesOptions({ measures: spec.measures, named: parseFormat(this.getAttribute('format')).entries.map((entry) => entry.column) });
      return spec;
    }

    // query.answer(spec, attrs, query): an answer that takes several queries (the bounds of a histogram, then its bins)
    ask_answer(spec) {
      return this[DEFINITION].query?.answer ? this[DEFINITION].query.answer(spec, this.attributes_object, (one) => this.dashboard.query(one, { key: this.uid })) : super.ask_answer(spec);
    }

    on_mark_click(params) {
      if (this[DEFINITION].click) {
        this[DEFINITION].click(params, this.click_context);
      }
      else {
        super.on_mark_click(params);
      }
    }

    generate_html(result, spec) {
      if (this.repeat_by) {
        return drawPanels(this, result, spec, echarts);
      }
      const token = (this.draw_token || 0) + 1;
      this.draw_token = token;
      this.used_answers = new Set();
      const option = this.chart_option(result, spec);
      const draw = (one) => {
        if (!this.chart || this.panels) {
          this.mount_chart();
        }
        this.chart.setOption(one, true);
      };
      if (typeof option?.then !== 'function') {
        this.waited_option = undefined;
        return draw(option);
      }
      // A render that waits for other answers (ctx.query)
      const printing = this.printing;
      return option.then((one) => {
        this.forget_answers();
        if (token === this.draw_token && !printing) {
          this.waited_option = one;
          draw(one);
        }
      });
    }

    // The option of one chart: the whole chart, or one panel of repeat-by. What a click filters on is set again by the
    // option, when it has marks to click.
    chart_option(result, spec) {
      this.label_values = undefined;
      this.label_index = undefined;
      this.legend_values = undefined;
      this.legend_dimension = undefined;
      registerMaps(echarts, this[DEFINITION]);
      return echartsOption(this[DEFINITION], result, this.option_context(result, spec), this.attributes_object);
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
      const ctx = optionContext(result, {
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
        selectionOf: (dimension) => this.selected_values(dimension),
        legend: (values, dimension) => {
          this.legend_values = values;
          this.legend_dimension = values ? dimension : undefined;
        },
        color: (written, fallback) => (String(written).startsWith('var(') ? cssColor(String(written).slice(4, -1), fallback) : written),
        width: this.clientWidth || 600,
        send: (type, detail) => this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })),
        fade: (color, alpha) => echarts.color.modifyAlpha(color, alpha),
        mix: (t, from, to) => echarts.color.lerp(t, [from, to]),
      });
      // The state of the page, a filter it sets (click), another answer (render may then be async)
      Object.assign(ctx, {
        filters: this.frozen ? {} : this.dashboard.filters.getAll(),
        filter: (dimension, condition) => !this.frozen && dimension && this.dashboard.filters.set(dimension, condition ?? null),
        query: (one) => this.answer_of(one),
      });
      this.click_context = ctx;
      return ctx;
    }

    // ---- Text alternative ----

    // "Bar chart, Revenue by country. 5 points. Revenue: lowest €1,234 (Spain), highest..." (src/describe.js). The
    // measures it speaks of: those the definition draws (describe.measures), else every measure of the query.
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
      const measures = this[DEFINITION].describe?.measures?.(spec, this.attributes_object) ?? spec.measures ?? [];
      return describeChart({
        tag: this.localName,
        title: this.getAttribute('title'),
        measures: measures.map((name) => ({ key: name, label: label(name), format: this.format_of(name, result) ?? (spec.normalized ? 'pct' : undefined) })),
        dimensions,
        dimensionLabel: dimensions.map(dimension).join(', '),
        rows,
        time,
        lang: this.language,
        locale: localeOf(this),
      });
    }

}

export function chartElement(definition) {
  return class extends DefinedChart {
    static [DEFINITION] = definition;
  };
}
adoptParent(EChartsElement, DefinedChart);

setTypeClass('echarts', chartElement);

export { echarts };
