// <measures-explorer measure="revenue, orders, avg_order_value" by="country, channel, category" compare="previous">
//
// Every measure and every dimension at once, to explore them: a key figure per measure with its trend, the time
// series of the selected one, and a leaderboard of that measure for each dimension, with its change and its share
// of the total. A click on a value filters the page; a dimension opens a table of all its values by every measure;
// a measure opens its detail over time. Inspired by the Explore dashboards of Rill (https://www.rilldata.com),
// re-implemented here: no code of Rill is copied.
//
// - measure, by: the measures and dimensions. Without them, every one the engine declares (its capabilities); with
//   table, count(*) by every text column.
// - time: the grain of the time series; without a value, the date_granularity option of the page; absent, a grain
//   that suits the period (day up to three months, week up to two years, then month).
// - compare: the period compared with, as on other components (without a value, the period_comparison_method option
//   of the page). The toolbar turns it on and off and offers the comparisons the engine declares.
// - limit: the values of each leaderboard (7).
//
// The selection is the one of the page: a click on a value adds it to the filter of its dimension or takes it out
// (Ctrl / Cmd + click: only this value), and every component of the page follows. A leaderboard leaves out the
// filter on its own dimension, so that it keeps showing every value, the selected ones checked. "Exclude" turns the
// filter of a dimension around: the checked values are taken out. With <url-state>, the view (selected measure,
// opened dimension or measure, grain, comparison) is kept in the address next to the selection.
//
// Queries: one for the key figures (every measure), one for their time series, one per leaderboard, and a few
// small ones (the share of a dimension that is filtered, the selected values outside the first rows). They are sent
// together: with <source-api>, in one request. An answer already received for the same query is not asked again
// when only the view changes.

import { ChartElement, escapeHtml, titleify } from './base_chart.js';
import { attachElement } from '../registry.js';
import './definitions.js';
import { parseFormat, parseFormats } from '../format.js';
import { answerColumn, comparisonNote, formatOf } from '../answer.js';
import { buildQuerySpec, COMPARISONS, comparisonMethod, displayName, namedIn, splitList } from '../query_spec.js';
import { previousRange } from '../periods.js';
import {
  GRAINS, LEADERBOARD_ROWS, MAX_VALUES, METHODS, TABLE_ROWS, autoGrain, axisLabels, barWidths, change, chartScale, dayOf,
  decodeView, excludeFilter, leaderboardRows, linePaths, looksAdditive, mergePrevious, mergeView, missingSelected,
  previousOf, previousSpec, selectionOf, sortRows, timeColumn, toggled,
} from './explorer_model.js';

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
// A value of a dimension in a data attribute: its JSON, so that a number stays a number
const encodeValue = (value) => escapeHtml(JSON.stringify(value ?? null));
const omit = (object, key) => {
  const { [key]: _, ...rest } = object || {};
  return rest;
};

const CHART_WIDTH = 1000;  // viewBox units: the chart is stretched to its box, its texts are HTML over it
const ICONS = {
  calendar: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3"/></svg>',
  funnel: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12L9.5 8.5V13L6.5 14V8.5Z"/></svg>',
  back: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg>',
  check: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8.5 3.2 3L13 4.5"/></svg>',
  cross: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
  expand: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9 3h4v4M13 3 8 8M7 13H3V9"/></svg>',
};


class MeasuresExplorer extends ChartElement {

  constructor() {
    super();
    this.view = { view: 'overview' };
    this.exclusions = {};  // dimension -> { values: every value, excluded: the values taken out }
    this.search = '';
    this.cache = new Map();  // JSON of a query -> its answer (a promise), for the queries of the last render
    this.charts = [];
  }

  connectedCallback() {
    const first = !this.shadowRoot;
    super.connectedCallback();
    if (first) {
      this.view = { view: 'overview', ...this.read_address() };
      this.contentElement.addEventListener('click', (event) => this.on_click(event));
      this.contentElement.addEventListener('change', (event) => this.on_input(event));
      this.contentElement.addEventListener('input', (event) => this.on_input(event));
      this.contentElement.addEventListener('keydown', (event) => this.on_key(event));
      this.contentElement.addEventListener('pointermove', (event) => this.on_hover(event));
      this.contentElement.addEventListener('pointerleave', () => this.hide_hover(), true);
    }
  }

  // A filter of the page changes the answers; the view too, but it is part of the query (build_spec)
  get rerender_when_filter_changes() {
    return true;
  }

  on_attributes_change(names) {
    this.setup_promise = undefined;
    super.on_attributes_change(names);
  }

  is_empty() {
    return false;
  }

  get css() {
    return EXPLORER_CSS;
  }

  // ---- What the explorer shows ----

  get table_name() {
    return (this.getAttribute('table') || '').trim() || null;
  }

  get rows_per_board() {
    return parseInt(this.getAttribute('limit'), 10) || LEADERBOARD_ROWS;
  }

  // The attributes every query of the explorer takes from the element: table, where, date-column, param-*
  get base_attributes() {
    return Object.fromEntries(Object.entries(this.attributes_map).filter(([name]) => ['table', 'where', 'date-column'].includes(name) || name.startsWith('param-')));
  }

  // Everything the queries depend on: render() asks again when it changes. The view is part of it.
  build_spec() {
    const filters = this.dashboard?.filters;
    return {
      explorer: true,
      attributes: this.attributes_map,
      filters: filters?.getAll() ?? {},
      dateRange: filters?.getDateRange() ?? null,
      options: filters?.getOptions() ?? {},
      view: this.view,
      search: this.search,
    };
  }

  // A query of the explorer, built as a component builds its own (query_spec.js), with the filters given
  spec_for({ measures, by = null, time = null, filters = {}, limit = null, sort = null, method = null }) {
    const attrs = {
      ...this.base_attributes,
      measure: measures.join(', '),
      ...(by ? { by } : {}),
      ...(time ? { time } : {}),
      ...(limit ? { limit: String(limit) } : {}),
      ...(sort ? { 'sort-by': sort } : {}),
      ...(method && !this.table_name ? { compare: method } : {}),
    };
    return buildQuerySpec(attrs, { filters, dateRange: this.dashboard.filters.getDateRange(), options: {} }, { multi: true, excludeOwnFilter: false });
  }

  // Sends a query once per render: an answer already received for the same query is reused. Each query has its own
  // key, so that the connector does not cancel one with another (it drops the previous query of a key).
  ask(name, spec) {
    const json = JSON.stringify(spec);
    this.used.add(json);
    if (!this.cache.has(json)) {
      const promise = this.dashboard.query(spec, { key: `${this.uid}:${name}` });
      promise.catch(() => this.cache.delete(json));
      this.cache.set(json, promise);
    }
    return this.cache.get(json);
  }

  // A query and, with table and a comparison, the same query on the period before, merged (a column of role previous
  // per measure)
  async ask_compared(name, spec, method, { dimensions = [], time = false } = {}) {
    const previous = previousSpec(spec, method);
    if (!previous) {
      return this.ask(name, spec);
    }
    const [current, before] = await Promise.all([this.ask(name, spec), this.ask(`${name}:prev`, previous).catch(() => null)]);
    if (!before) {
      return current;
    }
    // The same SQL for both periods: the table has no date column, the period did not apply
    if (current.meta?.sql && current.meta.sql === before.meta?.sql) {
      return current;
    }
    return mergePrevious(current, before.rows, { measures: spec.measures, dimensions, time });
  }

  // ---- Setup: measures, dimensions, comparisons ----

  // Asked once per attributes: the dictionary of the engine when measure or by are not written, the comparisons it
  // declares, and the values of the dimensions the address says are excluded
  setup() {
    this.setup_promise ||= this.load_setup().catch((error) => {
      this.setup_promise = undefined;
      throw error;
    });
    return this.setup_promise;
  }

  async load_setup() {
    let measures = splitList(this.getAttribute('measure'));
    let dimensions = splitList(this.getAttribute('by'));
    let methods = METHODS.map((name) => ({ name }));
    const labels = {};
    if (this.table_name) {
      measures = measures.length ? measures : ['count(*)'];
      if (!dimensions.length) {
        const { rows } = await this.dashboard.query({ mode: 'describe', table: this.table_name }, { key: `${this.uid}:describe` });
        dimensions = rows.filter((row) => row.column_type === 'VARCHAR').map((row) => row.column_name);
      }
    }
    else {
      // An engine that does not answer its capabilities (or refuses them in a sandbox) accepts year, month and previous
      const capabilities = await this.dashboard.query({ mode: 'capabilities', filters: {}, date_range: null }, { key: `${this.uid}:capabilities` })
        .then((answer) => answer?.capabilities || null).catch(() => null);
      // An empty list is an engine that does not know yet (a file of measures still loading): the usual three
      methods = Array.isArray(capabilities?.comparisons) && capabilities.comparisons.length
        ? capabilities.comparisons.map((item) => (typeof item === 'string' ? { name: item } : item)).filter((item) => /^\w{1,100}$/.test(item?.name || ''))
        : Object.values(COMPARISONS).map((name) => ({ name }));
      const dictionary = capabilities?.dictionary || {};
      for (const item of [...(dictionary.measures || []), ...(dictionary.dimensions || [])]) {
        if (item?.name && item.label) {
          labels[item.name] = item.label;
        }
      }
      measures = measures.length ? measures : (dictionary.measures || []).map((item) => item.name).filter(Boolean);
      dimensions = dimensions.length ? dimensions : (dictionary.dimensions || []).filter((item) => item.name && !item.attribute_of).map((item) => item.name);
    }
    if (!measures.length || !dimensions.length) {
      throw new Error(this.msg('explorer.no_names'));
    }
    // Rill compares with the period just before: first when the engine has it
    methods.sort((a, b) => (b.name === 'prev_period') - (a.name === 'prev_period'));
    // The exclusions of the address: the values of each dimension, to know which ones the filter leaves out
    for (const dimension of [].concat(this.view.exclude || [])) {
      const filter = this.dashboard.filters.get(dimension);
      if (dimensions.includes(dimension) && filter !== undefined) {
        try {
          const values = await this.values_of(dimension, measures[0]);
          const kept = new Set([].concat(filter).map(String));
          this.exclusions[dimension] = { values, excluded: values.filter((value) => !kept.has(String(value))) };
        }
        catch {
          // too many values, or a refused query: the filter is shown as the list it is
        }
      }
    }
    return { measures, dimensions, methods, labels };
  }

  // Every value of a dimension, on the whole data: what an exclusion keeps is written from them
  async values_of(dimension, measure) {
    const spec = buildQuerySpec({ ...this.base_attributes, measure: measure, by: dimension, 'sort-by': dimension, limit: String(MAX_VALUES + 1) }, { filters: {}, dateRange: null, options: {} }, { excludeOwnFilter: false });
    const { rows } = await this.dashboard.query(spec, { key: `${this.uid}:values:${dimension}` });
    if (rows.length > MAX_VALUES) {
      throw new RangeError(this.msg('explorer.too_many', { n: MAX_VALUES }));
    }
    return rows.map((row) => row[dimension]);
  }

  // ---- The current choices ----

  // The comparison: the one of the address, else of the attribute (without a value: the option of the page)
  method(setup) {
    const written = this.getAttribute('compare');
    let method = null;
    if (this.view.compare !== undefined) {
      method = this.view.compare === 'none' ? null : this.view.compare;
    }
    else if (written !== null) {
      try {
        method = comparisonMethod(written, this.dashboard.filters.getOptions().period_comparison_method);
      }
      catch {
        method = null;
      }
    }
    // A table compares with the methods of periods.js only
    if (method && this.table_name && !METHODS.includes(method)) {
      return null;
    }
    return method && (setup.methods.some((item) => item.name === method) || !this.table_name) ? method : null;
  }

  grain() {
    if (this.view.grain) {
      return this.view.grain;
    }
    const written = this.getAttribute('time');
    if (written && GRAINS.includes(written.trim())) {
      return written.trim();
    }
    const option = this.dashboard.filters.getOptions().date_granularity;
    if (written === '' && GRAINS.includes(option)) {
      return option;
    }
    const range = this.dashboard.filters.getDateRange();
    return range ? autoGrain(range) : 'week';
  }

  selected_measure(setup) {
    return setup.measures.includes(this.view.measure) ? this.view.measure : setup.measures[0];
  }

  // ---- Queries ----

  async get_data() {
    this.used = new Set();
    const setup = await this.setup();
    this.forget_stale_exclusions();
    const method = this.method(setup);
    let result;
    try {
      result = await this.load(setup, method);
    }
    catch (error) {
      if (!method || error?.name === 'AbortError') {
        throw error;
      }
      // An engine that refuses the comparison: the explorer works without it, and says so
      result = { ...(await this.load(setup, null)), compare_error: error?.message || String(error) };
    }
    // Only the answers of this render are kept for the next one
    for (const json of Array.from(this.cache.keys())) {
      if (!this.used.has(json)) {
        this.cache.delete(json);
      }
    }
    return { rows: [{}], setup, method, ...result };
  }

  async load(setup, method) {
    const filters = this.dashboard.filters.getAll();
    const grain = this.grain();
    const measure = this.selected_measure(setup);
    const view = VIEWS_OF[this.view.view] ? this.view.view : 'overview';
    const dimension = setup.dimensions.includes(this.view.dimension) ? this.view.dimension : null;
    const totals = this.ask_compared('totals', this.spec_for({ measures: setup.measures, filters, method }), method);
    // A time series fails on an engine without a time column: the explorer goes on without charts
    const series = this.ask_compared('series', this.spec_for({ measures: setup.measures, time: grain, filters, method }), method, { time: true })
      .catch((error) => (error?.name === 'AbortError' ? Promise.reject(error) : { columns: [], rows: [], error: error?.message || String(error) }));
    const parts = { totals, series };
    if (view === 'overview') {
      parts.boards = Promise.all(setup.dimensions.map((name) => this.load_board(name, measure, filters, method).catch((error) => {
        if (error?.name === 'AbortError') {
          throw error;
        }
        return { dimension: name, error: error?.message || String(error) };
      })));
    }
    else if (view === 'dimension' && dimension) {
      parts.table = this.load_table(setup, dimension, measure, filters, method);
    }
    else if (view === 'measure') {
      const rows = setup.dimensions.includes(this.view.rows) ? this.view.rows : null;
      parts.detail = rows ? this.load_detail(rows, measure, grain, filters, method) : null;
    }
    const names = Object.keys(parts);
    const values = await Promise.all(Object.values(parts));
    return { grain, measure, view: view === 'dimension' && !dimension ? 'overview' : view, dimension, ...Object.fromEntries(names.map((name, index) => [name, values[index]])) };
  }

  // A leaderboard: the values of a dimension sorted by the measure, without the filter on that dimension. Plus
  // the total without that filter (for the shares) and the selected values outside the first rows.
  async load_board(dimension, measure, filters, method) {
    const others = omit(filters, dimension);
    const size = this.rows_per_board;
    const ascending = this.view.sort === 'measure:asc';
    const spec = this.spec_for({ measures: [measure], by: dimension, filters: others, limit: size + 1, sort: `${measure} ${ascending ? 'asc' : 'desc'}`, method });
    const selected = this.selected_values(dimension);
    const [answer, total] = await Promise.all([
      this.ask_compared(`board:${dimension}`, spec, method, { dimensions: [dimension] }),
      Object.hasOwn(filters, dimension) ? this.ask(`board-total:${dimension}`, this.spec_for({ measures: [measure], filters: others })) : null,
    ]);
    const missing = missingSelected(answer.rows, dimension, selected, size);
    const extra = missing.length
      ? await this.ask_compared(`board-extra:${dimension}`, this.spec_for({ measures: [measure], by: dimension, filters: { ...others, [dimension]: missing }, method }), method, { dimensions: [dimension] }).catch(() => null)
      : null;
    return { dimension, answer, total, extra };
  }

  // The table of a dimension: its values (250 at most) by every measure, without the filter on that dimension.
  // The search is a condition of that query (`contains`), answered by the engine.
  async load_table(setup, dimension, measure, filters, method) {
    const others = omit(filters, dimension);
    const where = this.search ? { ...others, [dimension]: { contains: this.search } } : others;
    const spec = this.spec_for({ measures: setup.measures, by: dimension, filters: where, limit: TABLE_ROWS, sort: `${measure} desc`, method });
    const [answer, total] = await Promise.all([
      this.ask_compared(`table:${dimension}`, spec, method, { dimensions: [dimension] }),
      Object.hasOwn(filters, dimension) ? this.ask(`table-total:${dimension}`, this.spec_for({ measures: setup.measures, filters: others })) : null,
    ]);
    return { dimension, answer, total };
  }

  // The detail of a measure by the values of a dimension: its first values (the query of its leaderboard), then
  // their time series
  async load_detail(dimension, measure, grain, filters, method) {
    const others = omit(filters, dimension);
    const size = this.rows_per_board;
    const top = await this.ask_compared(`board:${dimension}`, this.spec_for({ measures: [measure], by: dimension, filters: others, limit: size + 1, sort: `${measure} desc`, method }), method, { dimensions: [dimension] });
    const values = Array.from(new Set([...top.rows.slice(0, size).map((row) => row[dimension]), ...(this.selection_of(dimension).mode === 'include' ? this.selected_values(dimension) : [])]));
    if (!values.length) {
      return { dimension, top, series: { columns: [], rows: [] }, values };
    }
    const series = await this.ask(`detail:${dimension}`, this.spec_for({ measures: [measure], by: dimension, time: grain, filters: { ...others, [dimension]: values } }));
    return { dimension, top, series, values };
  }

  // ---- Labels and numbers ----

  // The displayed name of a column: its label in the answer, else in the dictionary of the engine, else its name
  label(name, answer, setup) {
    return answerColumn(answer, name)?.label || setup?.labels?.[name] || titleify(displayName(name)).trim();
  }

  format_of(measure, answer) {
    const own = parseFormats(this.getAttribute('format'));
    return namedIn(own, measure) ?? parseFormat(this.getAttribute('format')).shared ?? formatOf(answer, measure);
  }

  // As Rill: big values shortened (€140.2K), the whole value in the tooltip
  number(value, format, { full = false, sign = false } = {}) {
    if (!isNumber(value)) {
      return '—';
    }
    const text = this.format_value(value, format, { compact: !full && Math.abs(value) >= 10000 && format !== 'pct' });
    // A value that rounds to zero has no sign: -0.0004 is "0%", not "-0%"
    if (!/[1-9]/.test(text)) {
      return text.replace(/^[-−]/, '');
    }
    return sign && value > 0 ? `+${text}` : text;
  }

  // Rounded first: a change of -0.004% would read "-0%"
  ratio(value) {
    return isNumber(value) ? this.format_variation({ value: Math.round(value * 1000) / 1000 || 0, format: 'ratio' }) : '—';
  }

  // "3 Mar", "Mar 2026", "Q1 2026", "2026": a period of a time series, at its grain
  period_label(day, grain, { long = false } = {}) {
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      return day ?? '';
    }
    const date = new Date(`${day}T00:00:00Z`);
    const locale = this.locale_safe;
    if (grain === 'year') {
      return String(date.getUTCFullYear());
    }
    if (grain === 'quarter') {
      return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${date.getUTCFullYear()}`;
    }
    const options = grain === 'month' ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short', ...(long ? { year: 'numeric' } : {}) };
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(date);
  }

  get locale_safe() {
    try {
      return Intl.DateTimeFormat.supportedLocalesOf([this.locale_of_page()]).length ? this.locale_of_page() : 'en';
    }
    catch {
      return 'en';
    }
  }

  locale_of_page() {
    const locale = globalThis.dashboard?.variables?.locale;
    return typeof locale === 'string' && locale ? locale : this.language;
  }

  range_label(range) {
    if (!range) {
      return this.msg('period.all');
    }
    const format = new Intl.DateTimeFormat(this.locale_safe, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const [start, end] = range.map((day) => new Date(`${day}T00:00:00Z`));
    return typeof format.formatRange === 'function' ? format.formatRange(start, end) : `${format.format(start)} – ${format.format(end)}`;
  }

  method_label(name, setup) {
    const declared = setup.methods.find((item) => item.name === name);
    const key = `explorer.method.${name}`;
    const text = this.msg(key);
    return declared?.label || (text === key ? name : text);
  }

  // ---- Drawing ----

  generate_html(result) {
    this.result = result;
    this.charts = [];
    const { setup, totals, view } = result;
    const body = view === 'dimension' ? this.dimension_html(result)
      : view === 'measure' ? this.measure_html(result)
        : this.overview_html(result);
    this.contentElement.innerHTML = `
      <div class="mx" part="explorer" data-view="${view}">
        ${this.toolbar_html(result)}
        ${this.filters_html(setup, totals)}
        ${body}
      </div>
    `;
  }

  toolbar_html({ setup, method, grain, compare_error: compareError }) {
    const range = this.dashboard.filters.getDateRange();
    const previous = method && range ? previousRange(range, method) : null;
    const methods = setup.methods.length ? setup.methods : [];
    const switchable = methods.length > 0;
    return `
      <div class="mx-toolbar" part="toolbar">
        <span class="mx-period" title="${escapeHtml(this.msg('period.label'))}">${ICONS.calendar}<span>${escapeHtml(this.range_label(range))}</span></span>
        ${switchable ? `
          <label class="mx-switch">
            <input type="checkbox" role="switch" data-action="compare-toggle" ${method ? 'checked' : ''}>
            <span>${escapeHtml(this.msg('explorer.comparing'))}</span>
          </label>
          <select class="mx-select" data-action="compare-method" aria-label="${escapeHtml(this.msg('explorer.compare_with'))}" ${method ? '' : 'disabled'}>
            ${methods.map((item) => `<option value="${escapeHtml(item.name)}" ${item.name === (method || methods[0].name) ? 'selected' : ''}>${escapeHtml(this.method_label(item.name, setup))}</option>`).join('')}
          </select>
          ${previous ? `<span class="mx-muted mx-dates">${escapeHtml(this.range_label(previous))}</span>` : ''}
          ${method && this.table_name && !range ? `<span class="mx-muted">${escapeHtml(this.msg('explorer.compare_needs_period'))}</span>` : ''}
          ${compareError ? `<span class="mx-note" role="status">${escapeHtml(this.msg('explorer.compare_failed'))}</span>` : ''}
        ` : ''}
        <label class="mx-grain">
          <span>${escapeHtml(this.msg('explorer.by'))}</span>
          <select class="mx-select" data-action="grain">
            ${GRAINS.map((name) => `<option value="${name}" ${name === grain ? 'selected' : ''}>${escapeHtml(this.msg(`grain.${name}`))}</option>`).join('')}
          </select>
        </label>
      </div>
    `;
  }

  // The filters of the page, as pills: a click on the name turns an include into an exclude, the cross removes it
  filters_html(setup, answer) {
    const filters = this.dashboard.filters.getAll();
    const pills = Object.entries(filters).map(([dimension, filter]) => {
      const label = this.label(dimension, answer, setup);
      let text;
      let mode = 'include';
      if (filter && typeof filter === 'object' && !Array.isArray(filter)) {
        text = 'contains' in filter ? this.msg('filter.contains', { text: filter.contains })
          : (filter.between || []).map((end) => (end === null || end === undefined ? '…' : String(end))).join(' – ');
      }
      else {
        const selection = this.selection_of(dimension);
        mode = selection.mode;
        // Up to three values in full, else two and how many more (always a plural)
        const values = selection.values;
        text = values.length <= 3 ? values.join(', ') : `${values.slice(0, 2).join(', ')} ${this.msg('explorer.others', { n: values.length - 2 })}`;
      }
      const toggle = setup.dimensions.includes(dimension) && mode && !(filter && typeof filter === 'object' && !Array.isArray(filter));
      return `
        <span class="mx-pill${mode === 'exclude' ? ' exclude' : ''}" part="pill">
          ${toggle ? `<button type="button" class="mx-pill-body" data-action="pill-mode" data-dimension="${escapeHtml(dimension)}" title="${escapeHtml(this.msg(mode === 'exclude' ? 'explorer.include' : 'explorer.exclude'))}">` : '<span class="mx-pill-body">'}
            ${mode === 'exclude' ? `<span class="mx-pill-mode">${escapeHtml(this.msg('explorer.excluded'))}</span>` : ''}
            <b>${escapeHtml(label)}</b> <span>${escapeHtml(text)}</span>
          ${toggle ? '</button>' : '</span>'}
          <button type="button" class="mx-pill-remove" data-action="remove-filter" data-dimension="${escapeHtml(dimension)}" aria-label="${escapeHtml(this.msg('filter.remove', { value: label }))}">${ICONS.cross}</button>
        </span>
      `;
    });
    return `
      <div class="mx-filters" part="filters">
        ${ICONS.funnel}
        ${pills.length ? pills.join('') : `<span class="mx-muted">${escapeHtml(this.msg('explorer.no_filters'))}</span>`}
        ${pills.length ? `<button type="button" class="mx-link" data-action="clear">${escapeHtml(this.msg('explorer.clear'))}</button>` : ''}
        ${this.notice ? `<span class="mx-note" role="status">${escapeHtml(this.notice)}</span>` : ''}
      </div>
    `;
  }

  // The time series of every measure, by measure: { periods, values: { measure: [...] }, previous: { measure: [...] } }
  series_of(series, setup) {
    const rows = series?.rows || [];
    const time = timeColumn(series);
    const periods = rows.map((row) => dayOf(row[time]));
    const values = {};
    const previous = {};
    for (const measure of setup.measures) {
      values[measure] = rows.map((row) => (isNumber(row[measure]) ? row[measure] : null));
      previous[measure] = rows.map((row) => previousOf(row, series, measure));
    }
    return { periods, values, previous };
  }

  overview_html(result) {
    const { setup, totals, series, measure, method, boards, grain } = result;
    const row = totals.rows?.[0] || {};
    const trend = this.series_of(series, setup);
    const hasSeries = trend.periods.length > 0;
    const cards = setup.measures.map((name, index) => {
      const format = this.format_of(name, totals);
      const { value, delta: exact, ratio } = change(row[name], previousOf(row, totals, name));
      // A change too small to be written is no change
      const delta = exact !== null && !/[1-9]/.test(this.number(exact, format)) ? 0 : exact;
      const selected = name === measure;
      const tone = ratio === null && delta === null ? '' : (delta ?? 0) > 0 ? 'up' : (delta ?? 0) < 0 ? 'down' : '';
      // What the engine says of the comparison: on hover of the change only
      const note = method ? comparisonNote(totals, name) : null;
      return `
        <button type="button" class="mx-kpi${selected ? ' selected' : ''}" part="measure" data-action="measure" data-index="${index}" aria-pressed="${selected}">
          <span class="mx-kpi-name">${escapeHtml(this.label(name, totals, setup))}</span>
          <span class="mx-kpi-value" title="${escapeHtml(this.number(value, format, { full: true }))}">${escapeHtml(this.number(value, format))}</span>
          ${method ? `<span class="mx-kpi-change ${tone}"${note ? ` title="${escapeHtml(note)}"` : ''}>
            ${delta === null ? `<span class="mx-muted">${escapeHtml(this.msg('explorer.no_previous'))}</span>` : delta === 0 ? `<span class="mx-muted">${escapeHtml(this.msg('explorer.no_change'))}</span>` : `
              <span class="mx-delta" title="${escapeHtml(this.number(delta, format, { full: true, sign: true }))}">${escapeHtml(this.number(delta, format, { sign: true }))}</span>
              ${format !== 'pct' && ratio !== null ? `<span class="mx-ratio">${escapeHtml(this.ratio(ratio))}</span>` : ''}`}
          </span>` : ''}
          ${hasSeries ? this.sparkline_html(trend.values[name], method ? trend.previous[name] : null) : ''}
        </button>
      `;
    }).join('');
    const label = this.label(measure, totals, setup);
    const format = this.format_of(measure, totals);
    const chart = hasSeries ? `
      <section class="mx-panel mx-main-chart" part="chart">
        <div class="mx-panel-head">
          <h3>${escapeHtml(this.msg('explorer.chart_title', { measure: label, grain: this.msg(`grain.${grain}`).toLowerCase() }))}</h3>
          <button type="button" class="mx-link" data-action="open-measure">${escapeHtml(this.msg('explorer.open_measure'))}${ICONS.expand}</button>
        </div>
        ${this.chart_html({ periods: trend.periods, grain, format, height: 200, series: [{ label, values: trend.values[measure], previous: method ? trend.previous[measure] : null }] })}
      </section>` : '';
    return `
      <div class="mx-overview">
        <div class="mx-measures" part="measures" role="group" aria-label="${escapeHtml(this.msg('explorer.measures'))}">${cards}</div>
        <div class="mx-main">
          ${chart}
          <div class="mx-boards-head">
            <span class="mx-muted">${escapeHtml(this.msg('explorer.showing'))}</span>
            <select class="mx-select" data-action="measure-select" aria-label="${escapeHtml(this.msg('explorer.measure'))}">
              ${setup.measures.map((name, index) => `<option value="${index}" ${name === measure ? 'selected' : ''}>${escapeHtml(this.label(name, totals, setup))}</option>`).join('')}
            </select>
          </div>
          <div class="mx-boards" part="leaderboards">${this.boards_html(result, boards)}</div>
        </div>
      </div>
    `;
  }

  // A sparkline fills its height: from the lowest to the highest value (a flat line in the middle)
  sparkline_html(values, previous) {
    const numbers = [...values, ...(previous || [])].filter(isNumber);
    const low = Math.min(...numbers);
    const high = Math.max(...numbers);
    const pad = high === low ? Math.abs(high) || 1 : (high - low) * 0.08;
    const box = { width: 120, height: 32, min: low - pad, max: high + pad };
    const main = linePaths(values, box);
    const before = previous ? linePaths(previous, box) : null;
    return `
      <svg class="mx-spark" part="sparkline" viewBox="0 0 120 32" preserveAspectRatio="none" aria-hidden="true">
        <path class="mx-area" d="${main.area}"/>
        ${before ? `<path class="mx-prev" d="${before.line}"/>` : ''}
        <path class="mx-line" d="${main.line}"/>
      </svg>
    `;
  }

  // A chart of time series: SVG stretched to its box (lines keep their width), the texts in HTML over it.
  // series: [{ label, values, previous?, color? }]. The hover is drawn by on_hover, from this.charts.
  chart_html({ periods, grain, format, height, series }) {
    const index = this.charts.push({ periods, grain, format, series }) - 1;
    const scale = chartScale(series.flatMap((one) => [one.values, one.previous || []]));
    const box = { width: CHART_WIDTH, height, min: scale.min, max: scale.max };
    const lines = series.map((one, position) => {
      const main = linePaths(one.values, box);
      const before = one.previous ? linePaths(one.previous, box) : null;
      const color = one.color ? ` style="--mx-color: ${one.color}"` : '';
      return `
        ${series.length === 1 ? `<path class="mx-area" d="${main.area}"/>` : ''}
        ${before ? `<path class="mx-prev" d="${before.line}"${color}/>` : ''}
        <path class="mx-line${position ? ' mx-line-other' : ''}" d="${main.line}"${color}/>
      `;
    }).join('');
    const y = (value) => ((scale.max - value) / (scale.max - scale.min || 1)) * 100;
    const grid = scale.ticks.map((tick) => `<line x1="0" x2="${CHART_WIDTH}" y1="${(y(tick) * height) / 100}" y2="${(y(tick) * height) / 100}"/>`).join('');
    const yLabels = scale.ticks.map((tick) => `<span style="top: ${y(tick)}%">${escapeHtml(this.format_value(tick, format, { compact: format !== 'pct' }))}</span>`).join('');
    const step = periods.length > 1 ? 100 / (periods.length - 1) : 0;
    const xLabels = axisLabels(periods, 5).map(({ index: at, period }) => `<span style="left: ${periods.length > 1 ? at * step : 50}%">${escapeHtml(this.period_label(period, grain))}</span>`).join('');
    return `
      <div class="mx-chart" data-chart="${index}" style="--mx-height: ${height}px">
        <div class="mx-plot">
          <svg viewBox="0 0 ${CHART_WIDTH} ${height}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(this.chart_summary(series, periods, grain, format))}">
            <g class="mx-grid">${grid}</g>
            ${lines}
          </svg>
          <div class="mx-y" aria-hidden="true">${yLabels}</div>
          <div class="mx-cursor" hidden></div>
          <div class="mx-tip" role="status" hidden></div>
        </div>
        <div class="mx-x" aria-hidden="true">${xLabels}</div>
      </div>
    `;
  }

  // For a screen reader: the first and last values of the first series
  chart_summary(series, periods, grain, format) {
    const [first] = series;
    const values = first?.values || [];
    const start = values.findIndex(isNumber);
    const end = values.findLastIndex(isNumber);
    if (start < 0) {
      return first?.label || '';
    }
    return `${first.label}: ${this.period_label(periods[start], grain, { long: true })} ${this.number(values[start], format, { full: true })} → ${this.period_label(periods[end], grain, { long: true })} ${this.number(values[end], format, { full: true })}`;
  }

  boards_html(result, boards = []) {
    const { setup, totals, measure, method } = result;
    const filters = this.dashboard.filters.getAll();
    const total = totals.rows?.[0]?.[measure];
    // Shares only for a measure whose values add up (a sum, a count): read from the answers
    const additive = looksAdditive(boards.filter((board) => board.answer).map((board) => ({
      values: [...board.answer.rows, ...(board.extra?.rows || [])].map((row) => row[measure]),
      total: board.total ? board.total.rows?.[0]?.[measure] : total,
    })));
    const format = this.format_of(measure, totals);
    const ascending = this.view.sort === 'measure:asc';
    // What the engine says of the comparison, under the title of the headers of the change
    const note = method ? comparisonNote(totals, measure) : null;
    const noted = (title) => (note ? `${title}\n${note}` : title);
    return boards.map((board) => {
      const index = setup.dimensions.indexOf(board.dimension);
      const label = this.label(board.dimension, board.answer, setup);
      const head = `<button type="button" class="mx-dim-name" data-action="open-dimension" data-index="${index}" title="${escapeHtml(this.msg('explorer.open_dimension', { dimension: label }))}">${escapeHtml(label)}</button>`;
      if (board.error) {
        return `<section class="mx-board" part="leaderboard"><div class="mx-board-title">${head}</div><p class="mx-error" role="alert">${escapeHtml(board.error)}</p></section>`;
      }
      const selection = this.selection_of(board.dimension);
      const { rows, more } = leaderboardRows({
        rows: board.answer.rows,
        extra: board.extra?.rows || [],
        answer: board.answer,
        dimension: board.dimension,
        measure: measure,
        total: board.total ? board.total.rows?.[0]?.[measure] : total,
        size: this.rows_per_board,
        selected: selection.values,
        additive,
      });
      const widths = barWidths(rows.map((one) => one.measure));
      const share = additive;
      return `
        <section class="mx-board" part="leaderboard" data-dimension="${escapeHtml(board.dimension)}">
          <table>
            <thead>
              <tr>
                <th class="mx-gutter" aria-hidden="true"></th>
                <th class="mx-dim">${head}</th>
                <th class="mx-num mx-value"><button type="button" class="mx-sort" data-action="sort-board" aria-label="${escapeHtml(this.msg('explorer.sort', { label: this.label(measure, totals, setup) }))}">#<span aria-hidden="true">${ascending ? '↑' : '↓'}</span></button></th>
                ${share ? `<th class="mx-num mx-share" title="${escapeHtml(this.msg('explorer.share'))}">%</th>` : ''}
                ${method ? `<th class="mx-num mx-change" title="${escapeHtml(noted(this.msg('explorer.change')))}">Δ</th><th class="mx-num mx-ratio-col" title="${escapeHtml(noted(this.msg('explorer.change_ratio')))}">Δ%</th>` : ''}
              </tr>
            </thead>
            <tbody>
              ${rows.map((one, position) => this.row_html(board.dimension, one, widths[position], { selection, share, method, format, first: one.below && !rows[position - 1]?.below })).join('')}
            </tbody>
          </table>
          ${!rows.length ? `<p class="mx-muted mx-empty">${escapeHtml(this.msg('explorer.no_values'))}</p>` : ''}
          ${more ? `<button type="button" class="mx-link mx-expand" data-action="open-dimension" data-index="${index}">${escapeHtml(this.msg('explorer.expand'))}</button>` : ''}
        </section>
      `;
    }).join('');
  }

  // A row of a leaderboard or of the table of a dimension: a click filters
  row_html(dimension, one, width, { selection, share, method, format, first = false, extra = '' }) {
    const active = selection.values.length > 0;
    const listed = selection.values.includes(String(one.value));
    const excluded = selection.mode === 'exclude' ? listed : active && !listed;
    const checked = selection.mode === 'include' && listed;
    const classes = ['mx-row', checked ? 'selected' : '', excluded ? 'excluded' : '', first ? 'below' : ''].filter(Boolean).join(' ');
    const name = one.value === null || one.value === undefined ? '∅' : String(one.value);
    const tone = (delta) => (isNumber(delta) && delta > 0 ? 'up' : isNumber(delta) && delta < 0 ? 'down' : '');
    return `
      <tr class="${classes}" tabindex="0" data-action="value" data-dimension="${escapeHtml(dimension)}" data-value="${encodeValue(one.value)}" aria-pressed="${checked}" aria-label="${escapeHtml(this.msg(checked ? 'explorer.unselect' : 'explorer.select', { value: name }))}">
        <td class="mx-gutter" aria-hidden="true">${checked ? ICONS.check : selection.mode === 'exclude' && listed ? ICONS.cross : ''}</td>
        <td class="mx-dim"><span class="mx-bar" style="width: ${Math.round(width * 1000) / 10}%"></span><span class="mx-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span></td>
        <td class="mx-num" title="${escapeHtml(this.number(one.measure, format, { full: true }))}">${escapeHtml(this.number(one.measure, format))}</td>
        ${share ? `<td class="mx-num mx-muted">${isNumber(one.share) ? escapeHtml(this.format_value(one.share, 'pct')) : '—'}</td>` : ''}
        ${method ? `
          <td class="mx-num mx-change ${tone(one.delta)}" title="${escapeHtml(this.msg('explorer.previous_value', { value: this.number(one.previous, format, { full: true }) }))}">${escapeHtml(this.number(one.delta, format, { sign: true }))}</td>
          <td class="mx-num ${tone(one.delta)}" title="${escapeHtml(this.number(one.delta, format, { full: true, sign: true }))}">${escapeHtml(this.ratio(one.ratio))}</td>` : ''}
        ${extra}
      </tr>
    `;
  }

  // The table of a dimension: every value (250 at most) by every measure; the selected measure has its share and
  // its changes. A click on a header sorts.
  dimension_html(result) {
    const { setup, totals, table, measure, method } = result;
    const { dimension, answer, total: ownTotal } = table;
    const label = this.label(dimension, answer, setup);
    const filters = this.dashboard.filters.getAll();
    const selection = this.selection_of(dimension);
    const total = ownTotal ? ownTotal.rows?.[0]?.[measure] : totals.rows?.[0]?.[measure];
    const values = answer.rows.map((row) => row[measure]);
    const additive = looksAdditive([{ values, total }]);
    const [key = 'measure', direction = 'desc'] = (this.view.sort || '').split(':');
    let rows = answer.rows.map((row) => {
      const { previous, delta, ratio } = change(row[measure], previousOf(row, answer, measure));
      return { row, value: row[dimension], measure: row[measure], previous, delta, ratio, share: additive && isNumber(row[measure]) && isNumber(total) && total ? row[measure] / total : null };
    });
    if (['value', 'measure', 'share', 'delta', 'ratio'].includes(key)) {
      rows = sortRows(rows, key, direction === 'asc');
    }
    const widths = barWidths(rows.map((one) => one.measure));
    const format = this.format_of(measure, totals);
    const arrow = (name) => (key === name ? (direction === 'asc' ? '↑' : '↓') : '');
    const sortButton = (name, text, title) => `<button type="button" class="mx-sort" data-action="sort-table" data-key="${name}" title="${escapeHtml(title)}">${escapeHtml(text)}<span aria-hidden="true">${arrow(name)}</span></button>`;
    const others = setup.measures.filter((name) => name !== measure);
    const sorted = key === 'measure' ? (direction === 'asc' ? 'ascending' : 'descending') : 'none';
    return `
      <div class="mx-detail" part="dimension">
        <div class="mx-detail-bar">
          <button type="button" class="mx-link mx-back" data-action="back">${ICONS.back}${escapeHtml(this.msg('explorer.all_dimensions'))}</button>
          <h3>${escapeHtml(label)}</h3>
          <input type="search" class="mx-search" data-action="search" value="${escapeHtml(this.search)}" placeholder="${escapeHtml(this.msg('filter.search'))}" aria-label="${escapeHtml(this.msg('explorer.search', { dimension: label }))}">
          <button type="button" class="mx-button" data-action="select-all" ${rows.length ? '' : 'disabled'}>${escapeHtml(this.msg('explorer.select_all'))}</button>
          <button type="button" class="mx-button" data-action="exclude-mode" data-dimension="${escapeHtml(dimension)}" aria-pressed="${selection.mode === 'exclude'}">${escapeHtml(this.msg('explorer.exclude'))}</button>
        </div>
        <div class="mx-scroll">
          <table class="mx-table">
            <thead>
              <tr>
                <th class="mx-gutter" aria-hidden="true"></th>
                <th class="mx-dim" aria-sort="${key === 'value' ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}">${sortButton('value', label, this.msg('explorer.sort', { label }))}</th>
                <th class="mx-num" aria-sort="${sorted}">${sortButton('measure', this.label(measure, totals, setup), this.msg('explorer.sort', { label: this.label(measure, totals, setup) }))}</th>
                ${additive ? `<th class="mx-num" aria-sort="${key === 'share' ? sorted : 'none'}">${sortButton('share', '%', this.msg('explorer.share'))}</th>` : ''}
                ${method ? `<th class="mx-num">${sortButton('delta', 'Δ', this.msg('explorer.change'))}</th><th class="mx-num">${sortButton('ratio', 'Δ%', this.msg('explorer.change_ratio'))}</th>` : ''}
                ${others.map((name) => `<th class="mx-num"><button type="button" class="mx-sort" data-action="measure-header" data-index="${setup.measures.indexOf(name)}" title="${escapeHtml(this.msg('explorer.sort', { label: this.label(name, totals, setup) }))}">${escapeHtml(this.label(name, totals, setup))}</button></th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${rows.map((one, position) => this.row_html(dimension, one, widths[position], {
                selection, share: additive, method, format,
                extra: others.map((name) => `<td class="mx-num" title="${escapeHtml(this.number(one.row[name], this.format_of(name, totals), { full: true }))}">${escapeHtml(this.number(one.row[name], this.format_of(name, totals)))}</td>`).join(''),
              })).join('')}
            </tbody>
          </table>
          ${!rows.length ? `<p class="mx-muted mx-empty">${escapeHtml(this.msg('explorer.no_values'))}</p>` : ''}
          ${answer.rows.length >= TABLE_ROWS ? `<p class="mx-muted mx-empty">${escapeHtml(this.msg('explorer.first_rows', { n: TABLE_ROWS }))}</p>` : ''}
        </div>
      </div>
    `;
  }

  // The detail of a measure over time: a tall chart, then a table with a column per period. Rows: the total (and
  // with a comparison, the period before and the change), or the first values of a dimension.
  measure_html(result) {
    const { setup, totals, series, measure, method, grain, detail } = result;
    const label = this.label(measure, totals, setup);
    const format = this.format_of(measure, totals);
    const trend = this.series_of(series, setup);
    const values = trend.values[measure] || [];
    const previous = method ? trend.previous[measure] : null;
    const rowsDimension = detail?.dimension || '';
    const row = totals.rows?.[0] || {};
    const total = change(row[measure], previousOf(row, totals, measure));
    let lines = [{ label, values, previous }];
    let tableRows;
    const head = (text) => `<th class="mx-dim" scope="row">${escapeHtml(text)}</th>`;
    const cells = (list, options = {}) => list.map((value) => `<td class="mx-num" title="${escapeHtml(this.number(value, format, { full: true, ...options }))}">${escapeHtml(this.number(value, format, options))}</td>`).join('');
    if (detail) {
      const filters = this.dashboard.filters.getAll();
      const selection = this.selection_of(rowsDimension);
      const time = timeColumn(detail.series);
      const at = new Map(trend.periods.map((period, index) => [period, index]));
      const byValue = new Map();
      for (const one of detail.series.rows) {
        const key = String(one[rowsDimension]);
        const list = byValue.get(key) || byValue.set(key, trend.periods.map(() => null)).get(key);
        const index = at.get(dayOf(one[time]));
        if (index !== undefined) {
          list[index] = isNumber(one[measure]) ? one[measure] : null;
        }
      }
      const topRows = leaderboardRows({ rows: detail.top.rows, answer: detail.top, dimension: rowsDimension, measure: measure, size: this.rows_per_board, selected: selection.values, additive: false }).rows;
      const known = new Set(topRows.map((one) => String(one.value)));
      const listed = [...topRows, ...detail.values.filter((value) => !known.has(String(value))).map((value) => ({ value, measure: null, ratio: null }))];
      const palette = ['var(--mx-c1)', 'var(--mx-c2)', 'var(--mx-c3)', 'var(--mx-c4)', 'var(--mx-c5)', 'var(--mx-c6)', 'var(--mx-c7)'];
      // The selected values get a line each, in the colors of the page
      const chosen = selection.mode === 'include' ? selection.values.slice(0, palette.length) : [];
      lines = [{ label, values, previous }, ...chosen.map((value, index) => ({ label: value, values: byValue.get(String(value)) || [], color: palette[index] }))];
      tableRows = listed.map((one) => {
        const index = chosen.indexOf(String(one.value));
        const checked = selection.mode === 'include' && selection.values.includes(String(one.value));
        const name = one.value === null || one.value === undefined ? '∅' : String(one.value);
        return `
          <tr class="mx-row${checked ? ' selected' : ''}" tabindex="0" data-action="value" data-dimension="${escapeHtml(rowsDimension)}" data-value="${encodeValue(one.value)}" aria-pressed="${checked}" aria-label="${escapeHtml(this.msg(checked ? 'explorer.unselect' : 'explorer.select', { value: name }))}">
            <th class="mx-dim" scope="row">${index >= 0 ? `<span class="mx-key" style="--mx-color: ${palette[index]}"></span>` : ''}${escapeHtml(name)}</th>
            ${cells([one.measure])}
            ${method ? `<td class="mx-num">${escapeHtml(this.ratio(one.ratio))}</td>` : ''}
            ${cells(byValue.get(String(one.value)) || trend.periods.map(() => null))}
          </tr>
        `;
      }).join('');
      tableRows = `<tr class="mx-total">${head(this.msg('explorer.total'))}${cells([total.value])}${method ? `<td class="mx-num">${escapeHtml(this.ratio(total.ratio))}</td>` : ''}${cells(values)}</tr>${tableRows}`;
    }
    else {
      tableRows = `
        <tr class="mx-total">${head(this.msg('explorer.total'))}${cells([total.value])}${method ? `<td class="mx-num">${escapeHtml(this.ratio(total.ratio))}</td>` : ''}${cells(values)}</tr>
        ${method ? `
          <tr>${head(this.msg('explorer.previous'))}${cells([total.previous])}<td class="mx-num"></td>${cells(previous)}</tr>
          <tr>${head('Δ%')}<td class="mx-num"></td><td class="mx-num"></td>${values.map((value, index) => `<td class="mx-num">${escapeHtml(this.ratio(change(value, previous[index]).ratio))}</td>`).join('')}</tr>` : ''}
      `;
    }
    return `
      <div class="mx-detail" part="measure-detail">
        <div class="mx-detail-bar">
          <button type="button" class="mx-link mx-back" data-action="back">${ICONS.back}${escapeHtml(this.msg('explorer.all_measures'))}</button>
          <select class="mx-select mx-title-select" data-action="measure-select" aria-label="${escapeHtml(this.msg('explorer.measure'))}">
            ${setup.measures.map((name, index) => `<option value="${index}" ${name === measure ? 'selected' : ''}>${escapeHtml(this.label(name, totals, setup))}</option>`).join('')}
          </select>
          <span class="mx-kpi-value mx-inline" title="${escapeHtml(this.number(total.value, format, { full: true }))}">${escapeHtml(this.number(total.value, format))}</span>
          ${method && total.ratio !== null ? `<span class="mx-kpi-change ${total.delta > 0 ? 'up' : total.delta < 0 ? 'down' : ''}"><span class="mx-delta">${escapeHtml(this.number(total.delta, format, { sign: true }))}</span> <span class="mx-ratio">${escapeHtml(this.ratio(total.ratio))}</span></span>` : ''}
          <label class="mx-grain">
            <span>${escapeHtml(this.msg('explorer.rows'))}</span>
            <select class="mx-select" data-action="rows">
              <option value="">${escapeHtml(this.msg('explorer.total'))}</option>
              ${setup.dimensions.map((name) => `<option value="${escapeHtml(name)}" ${name === rowsDimension ? 'selected' : ''}>${escapeHtml(this.label(name, totals, setup))}</option>`).join('')}
            </select>
          </label>
        </div>
        ${trend.periods.length ? `<section class="mx-panel" part="chart">${this.chart_html({ periods: trend.periods, grain, format, height: 260, series: lines })}</section>` : `<p class="mx-muted mx-empty">${escapeHtml(series?.error || this.msg('state.empty'))}</p>`}
        ${trend.periods.length ? `
        <div class="mx-scroll">
          <table class="mx-table mx-time-table">
            <thead>
              <tr>
                <th class="mx-dim">${escapeHtml(rowsDimension ? this.label(rowsDimension, totals, setup) : label)}</th>
                <th class="mx-num">${escapeHtml(this.msg('explorer.total'))}</th>
                ${method ? '<th class="mx-num">Δ%</th>' : ''}
                ${trend.periods.map((period) => `<th class="mx-num">${escapeHtml(this.period_label(period, grain, { long: grain === 'day' || grain === 'week' }))}</th>`).join('')}
              </tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>` : ''}
      </div>
    `;
  }

  // ---- Interactions ----

  // The selection on a dimension: { mode, values }. A dimension turned to exclude mode with nothing excluded yet
  // has no filter, and stays in that mode until a value is clicked.
  selection_of(dimension) {
    const filter = this.dashboard.filters.get(dimension);
    const exclusion = this.exclusions[dimension];
    if (exclusion && !exclusion.excluded.length && filter === undefined) {
      return { mode: 'exclude', values: [] };
    }
    return selectionOf(filter, exclusion);
  }

  // The values listed by the selection, as the filter (or the exclusion) holds them: a number stays a number
  selected_values(dimension) {
    const selection = this.selection_of(dimension);
    if (selection.mode === 'exclude') {
      return [...(this.exclusions[dimension]?.excluded || [])];
    }
    return selection.values.map((one) => this.original_value(dimension, one));
  }

  // An exclusion whose filter was changed elsewhere (another component, the address) is forgotten
  forget_stale_exclusions() {
    const stale = Object.keys(this.exclusions).filter((dimension) => this.selection_of(dimension).mode !== 'exclude');
    stale.forEach((dimension) => delete this.exclusions[dimension]);
    if (stale.length) {
      this.update_exclusions();
    }
  }

  // The view changed: it goes into the address, then the explorer draws again (asking only what is new)
  set_view(changes) {
    this.view = { ...this.view, ...changes };
    for (const [key, value] of Object.entries(this.view)) {
      if (value === undefined || value === null || value === '') {
        delete this.view[key];
      }
    }
    this.write_address();
    this.render();
  }

  on_click(event) {
    const target = event.target.closest('[data-action]');
    if (!target || !this.result || target.matches('select, input')) {
      return;
    }
    const { setup } = this.result;
    const index = Number(target.dataset.index);
    switch (target.dataset.action) {
      case 'measure':
      case 'measure-header':
        this.set_view({ measure: setup.measures[index], sort: target.dataset.action === 'measure-header' ? 'measure:desc' : this.view.sort });
        break;
      case 'open-measure':
        this.set_view({ view: 'measure' });
        break;
      case 'open-dimension':
        this.search = '';
        this.set_view({ view: 'dimension', dimension: setup.dimensions[index], sort: undefined });
        break;
      case 'back':
        this.search = '';
        this.set_view({ view: 'overview', dimension: undefined, sort: undefined });
        break;
      case 'value':
        this.toggle_value(target.dataset.dimension, JSON.parse(target.dataset.value), { only: event.ctrlKey || event.metaKey });
        break;
      case 'sort-board':
        this.set_view({ sort: this.view.sort === 'measure:asc' ? undefined : 'measure:asc' });
        break;
      case 'sort-table': {
        const [key, direction] = (this.view.sort || 'measure:desc').split(':');
        const next = target.dataset.key;
        this.set_view({ sort: `${next}:${key === next && direction === 'desc' ? 'asc' : next === 'value' && key !== next ? 'asc' : 'desc'}` });
        break;
      }
      case 'clear':
        this.exclusions = {};
        this.update_exclusions();
        this.dashboard.filters.clear();
        break;
      case 'remove-filter':
        delete this.exclusions[target.dataset.dimension];
        this.update_exclusions();
        this.dashboard.filters.set(target.dataset.dimension, null);
        break;
      case 'pill-mode':
      case 'exclude-mode':
        this.switch_mode(target.dataset.dimension);
        break;
      case 'select-all':
        this.select_all();
        break;
      default:
        break;
    }
  }

  on_input(event) {
    const target = event.target.closest('[data-action]');
    if (!target || !this.result) {
      return;
    }
    const { setup } = this.result;
    const action = target.dataset.action;
    if (action === 'search' && event.type === 'input') {
      clearTimeout(this.search_timer);
      this.search_timer = setTimeout(() => {
        this.search = target.value.trim().slice(0, 256);
        this.render();
      }, 250);
      return;
    }
    if (event.type !== 'change') {
      return;
    }
    if (action === 'measure-select') {
      this.set_view({ measure: setup.measures[Number(target.value)] });
    }
    else if (action === 'rows') {
      this.set_view({ rows: target.value || undefined });
    }
    else if (action === 'grain') {
      // time without a value follows the option of the page: the explorer changes it
      if (this.getAttribute('time') === '') {
        this.dashboard.filters.setOption('date_granularity', target.value);
      }
      else {
        this.set_view({ grain: target.value });
      }
    }
    else if (action === 'compare-toggle' || action === 'compare-method') {
      const select = this.contentElement.querySelector('[data-action="compare-method"]');
      const on = this.contentElement.querySelector('[data-action="compare-toggle"]').checked;
      const method = on ? select.value : null;
      if (this.getAttribute('compare') === '') {
        this.dashboard.filters.setOption('period_comparison_method', method);
      }
      else {
        this.set_view({ compare: method || 'none' });
      }
    }
  }

  on_key(event) {
    if (event.key === 'Escape' && this.view.view !== 'overview' && !event.target.matches('select')) {
      event.preventDefault();
      this.search = '';
      this.set_view({ view: 'overview', dimension: undefined, sort: undefined });
      this.focus_after = '[data-action="measure"][aria-pressed="true"]';
      return;
    }
    const row = event.target.closest('tr[data-action="value"]');
    if (row && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.focus_after = `tr[data-dimension="${CSS.escape(row.dataset.dimension)}"][data-value="${CSS.escape(row.dataset.value)}"]`;
      this.toggle_value(row.dataset.dimension, JSON.parse(row.dataset.value), { only: event.ctrlKey || event.metaKey });
    }
  }

  // After a new drawing, the keyboard stays where it was
  async render(options) {
    await super.render(options);
    if (this.focus_after) {
      const element = this.contentElement.querySelector(this.focus_after);
      if (element) {
        this.focus_after = undefined;
        element.focus();
      }
    }
  }

  // A click on a value: in include mode, the value goes in or out of the filter; in exclude mode, out or back in
  async toggle_value(dimension, value, { only = false } = {}) {
    const filters = this.dashboard.filters;
    const exclusion = this.exclusions[dimension];
    const selection = this.selection_of(dimension);
    if (selection.mode === 'exclude' && exclusion) {
      this.apply_exclusion(dimension, exclusion.values, toggled(exclusion.excluded, value, { only }));
      return;
    }
    // A text value stays a text, a number a number: the filter holds the values of the answers
    const next = toggled(selection.values.map((one) => this.original_value(dimension, one)), value, { only });
    delete this.exclusions[dimension];
    filters.set(dimension, next.length > 1 ? next : next[0] ?? null);
  }

  // The value of a dimension as the page filter holds it (the selection compares them as texts)
  original_value(dimension, text) {
    const current = [].concat(this.dashboard.filters.get(dimension) ?? []);
    return current.find((value) => String(value) === text) ?? text;
  }

  // Include <-> exclude: the checked values become the excluded ones, and the other way round
  async switch_mode(dimension) {
    const filters = this.dashboard.filters;
    const exclusion = this.exclusions[dimension];
    const selection = this.selection_of(dimension);
    if (selection.mode === 'exclude') {
      const excluded = exclusion.excluded;
      delete this.exclusions[dimension];
      this.update_exclusions();
      filters.set(dimension, excluded.length > 1 ? excluded : excluded[0] ?? null);
      return;
    }
    try {
      const values = await this.values_of(dimension, this.result.setup.measures[0]);
      const excluded = selection.values.map((one) => values.find((value) => String(value) === one) ?? one);
      this.apply_exclusion(dimension, values, excluded);
    }
    catch (error) {
      this.notice = error?.message || String(error);
      this.render({ force: false });
      this.notice = undefined;
    }
  }

  apply_exclusion(dimension, values, excluded) {
    try {
      const kept = excludeFilter(values, excluded);
      this.exclusions[dimension] = { values, excluded };
      this.update_exclusions();
      // Nothing excluded yet: the dimension stays in exclude mode, without a filter, until a value is clicked
      if (kept === null) {
        this.dashboard.filters.set(dimension, null);
        return;
      }
      this.dashboard.filters.set(dimension, kept.length === 1 ? kept[0] : kept);
    }
    catch (error) {
      this.notice = this.msg('explorer.too_many', { n: MAX_VALUES });
      this.render();
      this.notice = undefined;
    }
  }

  // Every value of the table of a dimension (as searched) in the filter
  select_all() {
    const { table } = this.result;
    if (!table) {
      return;
    }
    const values = table.answer.rows.map((row) => row[table.dimension]);
    const current = [].concat(this.dashboard.filters.get(table.dimension) ?? []);
    const all = [...current, ...values.filter((value) => !current.some((one) => String(one) === String(value)))];
    delete this.exclusions[table.dimension];
    this.update_exclusions();
    this.dashboard.filters.set(table.dimension, all.length > 1 ? all : all[0] ?? null);
  }

  update_exclusions() {
    this.view = { ...this.view, exclude: Object.keys(this.exclusions) };
    if (!this.view.exclude.length) {
      delete this.view.exclude;
    }
    this.write_address();
  }

  // ---- Hover on a chart ----

  on_hover(event) {
    const plot = event.target.closest?.('.mx-plot');
    if (!plot) {
      this.hide_hover();
      return;
    }
    const chart = this.charts[Number(plot.parentElement.dataset.chart)];
    if (!chart || !chart.periods.length) {
      return;
    }
    const box = plot.getBoundingClientRect();
    const count = chart.periods.length;
    const index = count > 1 ? Math.max(0, Math.min(count - 1, Math.round(((event.clientX - box.left) / box.width) * (count - 1)))) : 0;
    const left = count > 1 ? (index / (count - 1)) * 100 : 50;
    const cursor = plot.querySelector('.mx-cursor');
    const tip = plot.querySelector('.mx-tip');
    cursor.hidden = false;
    cursor.style.left = `${left}%`;
    const lines = chart.series.map((one) => {
      const value = one.values[index];
      const before = one.previous?.[index];
      const { ratio } = change(value, before);
      return `
        <div class="mx-tip-line"><span class="mx-key" style="--mx-color: ${one.color || 'var(--bic-primary, #0e7490)'}"></span><span>${escapeHtml(String(one.label))}</span><b>${escapeHtml(this.number(value, chart.format, { full: true }))}</b></div>
        ${one.previous ? `<div class="mx-tip-line mx-muted"><span class="mx-key prev"></span><span>${escapeHtml(this.msg('explorer.previous'))}</span><span>${escapeHtml(this.number(before, chart.format, { full: true }))}${ratio !== null ? ` · ${escapeHtml(this.ratio(ratio))}` : ''}</span></div>` : ''}
      `;
    }).join('');
    tip.innerHTML = `<div class="mx-tip-period">${escapeHtml(this.period_label(chart.periods[index], chart.grain, { long: true }))}</div>${lines}`;
    tip.hidden = false;
    tip.classList.toggle('left', left > 60);
    tip.style.left = `${left}%`;
  }

  hide_hover() {
    for (const element of this.contentElement.querySelectorAll('.mx-cursor, .mx-tip')) {
      element.hidden = true;
    }
  }

  // ---- The address ----

  // The <url-state> of the page, when there is one: the view is written next to the selection, with its prefix
  get address_settings() {
    const element = document.querySelector('url-state');
    return element ? { prefix: element.getAttribute('prefix') || '', mode: element.getAttribute('mode') === 'hash' ? 'hash' : 'search' } : null;
  }

  read_address() {
    const settings = this.address_settings;
    if (!settings) {
      return {};
    }
    const text = String(window.location[settings.mode] || '').slice(1);
    return decodeView(new URLSearchParams(`&${text}`), { prefix: settings.prefix });
  }

  write_address() {
    const settings = this.address_settings;
    if (!settings) {
      return;
    }
    const { location, history } = window;
    const before = String(location[settings.mode] || '');
    const { view, ...rest } = this.view;
    const merged = mergeView(before.slice(1), { ...rest, ...(view && view !== 'overview' ? { view } : {}) }, { prefix: settings.prefix });
    const after = merged ? (settings.mode === 'hash' ? '#' : '?') + merged : '';
    if (after === before) {
      return;
    }
    try {
      history.replaceState(history.state, '', location.pathname + (settings.mode === 'hash' ? location.search + after : after + location.hash));
    }
    catch {
      // a page that cannot change its address: the view works the same
    }
  }

}

const VIEWS_OF = { overview: true, measure: true, dimension: true };

// The look of the explorer: the --bic-* variables of the page, fine rules, one color for the marks
const EXPLORER_CSS = `
  :host { container-type: inline-size; --mx-tint: color-mix(in srgb, var(--bic-primary, #0e7490) 13%, transparent);
    --mx-tint-strong: color-mix(in srgb, var(--bic-primary, #0e7490) 26%, transparent);
    --mx-rule: var(--bic-border, color-mix(in srgb, currentColor 15%, transparent));
    --mx-c1: var(--bic-accent, #e63e0c); --mx-c2: #0f9c8c; --mx-c3: #d99a00; --mx-c4: #8b3fc9; --mx-c5: #c2407e; --mx-c6: #6b8a1c; --mx-c7: #0b2a8a; }
  svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .mx { display: flex; flex-direction: column; gap: .75rem; font-size: .9375em; }
  .mx-muted { color: var(--bic-muted, inherit); }
  .mx-note { color: var(--bic-warning, #9a5b00); font-size: .875em; }
  .mx-error { color: var(--bic-error, #c62a1f); font-size: .875em; }
  .mx-empty { margin: .5rem 0 0 1.75rem; font-size: .875em; }
  button, select, input { font: inherit; color: inherit; }
  button { cursor: pointer; }
  button:focus-visible, select:focus-visible, input:focus-visible, tr:focus-visible, .mx-kpi:focus-visible {
    outline: 2px solid var(--bic-primary, #0e7490); outline-offset: -2px; }

  /* Toolbar and filters: a tinted band, a fine rule under it */
  .mx-toolbar, .mx-filters { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem .75rem; min-width: 0; }
  .mx-toolbar { padding-bottom: .5rem; }
  .mx-filters { padding-bottom: .75rem; border-bottom: 1px solid var(--mx-rule); }
  .mx-toolbar svg, .mx-filters > svg { width: 1.05em; height: 1.05em; flex: none; color: var(--bic-muted, inherit); }
  .mx-period { display: inline-flex; align-items: center; gap: .4rem; font-weight: 600; }
  .mx-dates { font-size: .875em; }
  .mx-select { min-height: 2.25rem; padding: 0 .5rem; border: 1px solid var(--mx-rule); border-radius: var(--bic-radius, .25rem); background: var(--bic-bg, Canvas); max-width: 100%; }
  .mx-select:disabled { opacity: .55; }
  .mx-switch { display: inline-flex; align-items: center; gap: .4rem; min-height: 2.25rem; cursor: pointer; }
  .mx-switch input { appearance: none; width: 2.1em; height: 1.2em; border-radius: 1em; margin: 0; position: relative; cursor: pointer;
    background: color-mix(in srgb, currentColor 22%, transparent); transition: background .15s; }
  .mx-switch input::after { content: ""; position: absolute; top: .15em; left: .15em; width: .9em; height: .9em; border-radius: 50%; background: var(--bic-bg, #fff); transition: transform .15s; }
  .mx-switch input:checked { background: var(--bic-primary, #0e7490); }
  .mx-switch input:checked::after { transform: translateX(.9em); }
  .mx-grain { display: inline-flex; align-items: center; gap: .4rem; color: var(--bic-muted, inherit); }
  .mx-pill { display: inline-flex; align-items: stretch; max-width: 100%; border-radius: 1em; background: var(--mx-tint); color: var(--bic-fg, inherit); font-size: .875em; }
  .mx-pill.exclude { background: color-mix(in srgb, var(--bic-error, #c62a1f) 12%, transparent); }
  .mx-pill-body { display: inline-flex; align-items: center; gap: .35em; min-height: 2rem; padding: 0 .25rem 0 .75rem; border: 0; background: none; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; border-radius: 1em 0 0 1em; }
  .mx-pill-mode { font-weight: 600; color: var(--bic-error, #c62a1f); }
  .mx-pill-remove { display: inline-flex; align-items: center; justify-content: center; width: 2rem; min-height: 2rem; border: 0; background: none; border-radius: 0 1em 1em 0; }
  .mx-pill-remove svg { width: .9em; height: .9em; }
  .mx-pill-body:hover, .mx-pill-remove:hover { background: color-mix(in srgb, currentColor 8%, transparent); }
  .mx-link { display: inline-flex; align-items: center; gap: .3rem; min-height: 2.25rem; padding: 0 .25rem; border: 0; background: none; color: var(--bic-primary, #0e7490); }
  .mx-link:hover { text-decoration: underline; }
  .mx-link svg { width: 1em; height: 1em; }
  .mx-button { min-height: 2.25rem; padding: 0 .75rem; border: 1px solid var(--mx-rule); border-radius: var(--bic-radius, .25rem); background: var(--bic-bg, Canvas); }
  .mx-button:hover { border-color: var(--bic-primary, #0e7490); }
  .mx-button[aria-pressed="true"] { background: color-mix(in srgb, var(--bic-error, #c62a1f) 12%, transparent); border-color: var(--bic-error, #c62a1f); color: var(--bic-error, #c62a1f); }
  .mx-button:disabled { opacity: .5; cursor: default; }

  /* Overview: the measures in a column at the left, the chart and the leaderboards at the right */
  .mx-overview { display: grid; grid-template-columns: minmax(12rem, 17rem) minmax(0, 1fr); gap: 1.25rem 1.75rem; align-items: start; }
  .mx-measures { display: flex; flex-direction: column; gap: .25rem; min-width: 0; }
  .mx-main { display: flex; flex-direction: column; gap: 1rem; min-width: 0; }
  .mx-kpi { display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "name name" "value spark" "change spark";
    align-items: end; gap: .1rem .75rem; width: 100%; padding: .6rem .75rem; text-align: left; border: 1px solid transparent; border-radius: var(--bic-radius, .25rem); background: none; }
  .mx-kpi:hover { border-color: var(--mx-rule); }
  .mx-kpi.selected { background: var(--mx-tint); border-color: transparent; }
  .mx-kpi-name { grid-area: name; font-size: .875em; font-weight: 500; color: var(--bic-muted, inherit); }
  .mx-kpi.selected .mx-kpi-name { color: var(--bic-primary, #0e7490); font-weight: 600; }
  .mx-kpi-value { grid-area: value; font-size: 1.6em; font-weight: 600; line-height: 1.15; letter-spacing: -.01em; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .mx-kpi-change { grid-area: change; display: inline-flex; gap: .5em; font-size: .8125em; font-weight: 600; white-space: nowrap; }
  .mx-kpi-change.up, .mx-num.up { color: var(--bic-success, #0b7a3e); }
  .mx-kpi-change.down, .mx-num.down { color: var(--bic-error, #c62a1f); }
  .mx-kpi-change .mx-muted { font-weight: 400; font-style: italic; }
  .mx-spark { grid-area: spark; width: 5.5rem; height: 2rem; align-self: center; overflow: visible; }
  .mx-inline { font-size: 1.35em; }

  /* Charts: one line in the color of the page, the period compared with dashed and quiet, a pale area */
  .mx-panel { min-width: 0; }
  .mx-panel-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .25rem 1rem; margin-bottom: .5rem; }
  h3 { margin: 0; font-size: 1em; font-weight: 600; line-height: 1.35; }
  .mx-chart { position: relative; padding-right: 3.75rem; }
  .mx-plot { position: relative; height: var(--mx-height); touch-action: pan-y; }
  .mx-plot svg, .mx-spark { display: block; width: 100%; height: 100%; overflow: visible; }
  .mx-spark { width: 5.5rem; height: 2rem; }
  .mx-grid line { stroke: var(--mx-rule); stroke-width: 1; vector-effect: non-scaling-stroke; }
  .mx-line { stroke: var(--mx-color, var(--bic-primary, #0e7490)); stroke-width: 2; vector-effect: non-scaling-stroke; }
  .mx-line-other { stroke-width: 1.75; }
  .mx-spark .mx-line { stroke-width: 1.5; }
  .mx-prev { stroke: var(--mx-color, var(--bic-muted, #73726c)); stroke-width: 1.25; stroke-dasharray: 4 3; opacity: .7; vector-effect: non-scaling-stroke; }
  .mx-area { fill: var(--mx-tint); stroke: none; }
  .mx-y { position: absolute; top: 0; bottom: 0; left: calc(100% + .5rem); width: 3.25rem; font-size: .8125em; color: var(--bic-muted, inherit); }
  .mx-y span { position: absolute; left: 0; transform: translateY(-50%); white-space: nowrap; }
  .mx-x { position: relative; height: 1.5em; margin-top: .35rem; font-size: .8125em; color: var(--bic-muted, inherit); }
  .mx-x span { position: absolute; top: 0; transform: translateX(-50%); white-space: nowrap; }
  .mx-x span:first-child { transform: none; }
  .mx-x span:last-child:not(:first-child) { transform: translateX(-100%); }
  .mx-cursor { position: absolute; top: 0; bottom: 0; width: 0; border-left: 1px solid color-mix(in srgb, currentColor 45%, transparent); pointer-events: none; }
  .mx-tip { position: absolute; top: 0; z-index: 2; margin-left: .75rem; min-width: 11rem; max-width: 18rem; padding: .5rem .65rem; font-size: .8125em;
    background: var(--bic-bg, Canvas); border: 1px solid var(--mx-rule); border-radius: var(--bic-radius, .25rem); box-shadow: 0 2px 6px rgb(0 0 0 / .08); pointer-events: none; }
  .mx-tip.left { transform: translateX(calc(-100% - 1.5rem)); }
  .mx-tip-period { font-weight: 600; margin-bottom: .25rem; }
  .mx-tip-line { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: .5rem; align-items: center; }
  .mx-tip-line b { font-weight: 600; }
  .mx-key { display: inline-block; width: .75em; height: 2px; background: var(--mx-color, var(--bic-primary, #0e7490)); vertical-align: middle; margin-right: .4em; }
  .mx-key.prev { background: none; border-top: 2px dashed var(--bic-muted, #73726c); height: 0; }

  /* Leaderboards: a grid of tables, a bar behind each value, the selected ones checked */
  .mx-boards-head { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; padding-top: .25rem; border-top: 1px solid var(--mx-rule); }
  .mx-boards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 23rem), 1fr)); gap: 1.5rem 2rem; }
  .mx-board { min-width: 0; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: .875em; }
  th { font-weight: 600; text-align: left; padding: 0 .35rem .35rem; border-bottom: 1px solid var(--mx-rule); white-space: nowrap; }
  td { padding: 0 .35rem; height: 1.9rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mx-gutter { width: 1.5rem; padding: 0; text-align: center; }
  .mx-gutter svg { width: 1em; height: 1em; vertical-align: middle; stroke-width: 2; }
  th.mx-dim, td.mx-dim { width: auto; }
  .mx-num { text-align: right; font-variant-numeric: tabular-nums; }
  .mx-board .mx-value { width: 4.75rem; }
  .mx-board .mx-share { width: 3.25rem; }
  .mx-board .mx-change { width: 4.75rem; }
  .mx-board .mx-ratio-col { width: 3.75rem; }
  /* A long name of dimension wraps rather than being cut */
  .mx-board th.mx-dim { white-space: normal; }
  .mx-board th.mx-dim .mx-dim-name { white-space: normal; text-align: left; line-height: 1.2; }
  .mx-dim-name, .mx-sort { display: inline-flex; align-items: center; gap: .2rem; max-width: 100%; min-height: 2rem; padding: 0; border: 0; background: none; font-weight: 600; text-align: inherit; overflow: hidden; text-overflow: ellipsis; }
  .mx-dim-name:hover, .mx-sort:hover { color: var(--bic-primary, #0e7490); }
  th.mx-num .mx-sort { justify-content: flex-end; width: 100%; }
  .mx-row { cursor: pointer; }
  .mx-row:hover td, .mx-row:hover th { background: color-mix(in srgb, currentColor 5%, transparent); }
  .mx-row td.mx-dim { position: relative; }
  .mx-bar { position: absolute; left: 0; top: 3px; bottom: 3px; background: var(--mx-tint); border-radius: 0 2px 2px 0; pointer-events: none; }
  .mx-name { position: relative; }
  .mx-row.selected .mx-bar { background: var(--mx-tint-strong); }
  .mx-row.selected td.mx-dim, .mx-row.selected th.mx-dim { font-weight: 600; }
  .mx-row.excluded td { color: color-mix(in srgb, currentColor 45%, transparent); }
  .mx-row.excluded .mx-bar { background: color-mix(in srgb, currentColor 8%, transparent); }
  .mx-row.below td { border-top: 1px solid var(--mx-rule); }
  .mx-expand { margin-left: 1.25rem; font-size: .875em; }

  /* The table of a dimension, the detail of a measure */
  .mx-detail { display: flex; flex-direction: column; gap: 1rem; min-width: 0; }
  .mx-detail-bar { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem .75rem; }
  .mx-back { margin-left: -.25rem; }
  .mx-title-select { font-weight: 600; }
  .mx-search { min-height: 2.25rem; padding: 0 .6rem; font-size: 1rem; border: 1px solid var(--mx-rule); border-radius: var(--bic-radius, .25rem); background: var(--bic-bg, Canvas); min-width: 0; width: 12rem; max-width: 100%; }
  .mx-scroll { overflow: auto; max-height: 36rem; min-width: 0; }
  .mx-table { table-layout: auto; }
  .mx-table th { position: sticky; top: 0; background: var(--bic-bg, Canvas); z-index: 1; }
  .mx-table .mx-num { width: auto; min-width: 5rem; }
  .mx-table .mx-dim { min-width: 9rem; max-width: 18rem; }
  .mx-time-table tbody th { position: sticky; left: 0; background: var(--bic-bg, Canvas); font-weight: 400; border-bottom: 0; padding: 0 .5rem; height: 1.9rem; }
  .mx-time-table thead th:first-child { left: 0; z-index: 2; }
  .mx-total td, .mx-total th { font-weight: 600 !important; }

  @container (width < 900px) {
    .mx-overview { grid-template-columns: minmax(0, 1fr); }
    .mx-measures { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 13rem), 1fr)); gap: .5rem; }
  }
  @container (width < 600px) {
    .mx { font-size: .9375em; }
    .mx-measures { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .mx-kpi { grid-template-columns: minmax(0, 1fr); grid-template-areas: "name" "value" "change" "spark"; padding: .5rem; }
    .mx-kpi-value { font-size: 1.3em; }
    .mx-spark { width: 100%; height: 1.75rem; margin-top: .25rem; }
    .mx-chart { padding-right: 3.25rem; }
    .mx-boards { grid-template-columns: minmax(0, 1fr); }
    /* The names first: the absolute change stays in the tooltip of Δ% */
    .mx-board .mx-change { display: none; }
    .mx-board .mx-value { width: 4.5rem; }
    .mx-board .mx-share, .mx-board .mx-ratio-col { width: 3.5rem; }
    .mx-x span:nth-child(even):not(:last-child) { display: none; }
    .mx-dates { display: none; }
  }
  @media (prefers-reduced-motion: reduce) { .mx-switch input, .mx-switch input::after { transition: none; } }
`;

// Its definition (measures_explorer_definition.js) is registered with the others: the element joins it
attachElement('measures-explorer', MeasuresExplorer);
