// Base class of every BI component.
//
// A component never builds SQL and never imports a connector. It only:
// 1. turns its HTML attributes into a QuerySpec (`build_spec`)
// 2. asks `window.dashboard.query(spec)` for `{ contract, columns, rows, meta }`
// 3. renders the result (`generate_html`)
// 4. re-renders when `window.dashboard.subscribe` reports a change

import { buildQuerySpec, displayName, namedIn, selectedValues, splitList } from '../query_spec.js';
import { isStateResult } from '../state_results.js';
import { CSV, PNG, XLSX, exportColumns, exportLabels, fileName, toCsv, toTable } from '../export.js';
import { answerColumn, formatOf, isVariation, variationFormat } from '../answer.js';
import { escapeHtml, formatValue, formatVariation, parseFormat, parseFormats, slugify, titleify, unitless } from '../format.js';
import { MESSAGES_EVENT, languageOf, localeOf, msg } from '../i18n.js';
import { layoutAttributes, watchPrint, unwatchPrint } from '../print.js';
import { RenderGuard, attributesOf, watchAttributes } from './render_guard.js';
import { readsView, resolveValue } from '../view.js';
import { definitionOf } from '../registry.js';
import { checkRules } from '../checks.js';
import { answerFrom } from '../dashboard_script.js';


// Resolves with `window.dashboard` as soon as a connector has installed it.
// (and, inside a sandboxed iframe, as soon as the Host has sent the initial state)
export function whenDashboard() {
  // Read after the current DOM operation: an element inserted with the components (<source-api>,
  // <source-table>) installs its connector first, wherever it is in the page.
  return Promise.resolve().then(() => new Promise((resolve) => {
    if (typeof window.dashboard?.query === 'function') {
      return resolve(window.dashboard);
    }
    document.addEventListener('dashboard-ready', () => resolve(window.dashboard), { once: true });
  })).then((dashboard) => Promise.resolve(dashboard.whenReady).then(() => dashboard));
}

// Calls `bind(dashboard)` with `window.dashboard`, then again each time another one is installed: a page
// reached without reloading (instant navigation) may bring a <source-api> or a <source-table> whose
// connector is defined after the components were given the previous one. Returns a function that stops.
export function followDashboard(bind) {
  let current;
  let stopped = false;
  const check = () => whenDashboard().then((dashboard) => {
    // (an older check may finish after a newer one: only the dashboard of the page counts)
    if (!stopped && dashboard !== current && dashboard === window.dashboard) {
      current = dashboard;
      bind(dashboard);
    }
  });
  document.addEventListener('dashboard-ready', check);
  check();
  return () => {
    stopped = true;
    document.removeEventListener('dashboard-ready', check);
  };
}

// `watchAttributes` lives with the guard of the render loop (render_guard.js); the filters and the sources take it from here
export { watchAttributes };

// Hidden on screen, read by screen readers: "Loading" in the placeholder
export const SR_ONLY_CSS = '.bic-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }';

// The look of every component: the --bic-* variables of the page (src/theme.css), with defaults of their own, so
// that a component looks right in any page, with or without layout.css (which only arranges the page around them).
const BASE_CSS = `
  /* Safari on iOS enlarges text in a shadow root even where the page turns that off: keep the sizes written here */
  :host, * { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  :host {
    display: block; color: var(--bic-fg, inherit); font: inherit; font-family: var(--bic-font, inherit);
    font-variant-numeric: tabular-nums; -webkit-tap-highlight-color: transparent;
  }
  .bic-title { font-weight: 600; font-size: 1em; line-height: 1.35; margin-bottom: .5em; text-wrap: balance; }
  .bic-body { position: relative; min-height: 2.4em; }
  /* An answer computed from a view written in the dashboard (meta.certified false), not from a measure of the engine.
     ::part(badge) restyles it; the texts 'badge.exploratory' and 'badge.exploratory_title' (src/i18n.js) rename it */
  .bic-marks { display: flex; margin: -.15em 0 .4em; }
  .bic-marks[hidden] { display: none; }
  .bic-mark {
    font-size: .6875em; line-height: 1.5; padding: 0 .55em; border-radius: 999px; white-space: nowrap;
    color: var(--bic-muted, inherit); border: 1px dashed color-mix(in srgb, currentColor 45%, transparent);
  }
  .bic-content { transition: opacity .15s; }
  :host([data-state="loading"]) .bic-content { opacity: .45; }
  :host([data-state="empty"]) .bic-content, :host([data-state="error"]) .bic-content, :host([data-state="waiting"]) .bic-content, :host([data-blank="true"]) .bic-content { visibility: hidden; }
  .bic-overlay {
    position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    text-align: center; font-size: .8125em; color: var(--bic-muted, inherit); pointer-events: none; overflow: hidden;
  }
  .bic-overlay[hidden] { display: none; }
  .bic-skeleton {
    width: 100%; height: 100%; min-height: 2.4em; border-radius: var(--bic-radius, .25rem);
    background: linear-gradient(90deg, transparent, color-mix(in srgb, currentColor 10%, transparent), transparent)
      color-mix(in srgb, currentColor 5%, transparent);
    background-size: 200% 100%; animation: bic-shimmer 1.2s linear infinite;
  }
  .bic-empty, .bic-waiting { opacity: .8; }
  .bic-error {
    color: var(--bic-error, #c62a1f); padding: .5em .75em; border-radius: var(--bic-radius, .25rem); pointer-events: auto;
    border: 1px solid color-mix(in srgb, currentColor 40%, transparent); max-height: 100%; overflow: auto;
    overflow-wrap: anywhere; white-space: pre-wrap; text-align: left;
  }
  /* The download button (attribute download): in the row of the title, or over the corner of a component without
     one. A target of 44px, drawn smaller; always there on a touch screen */
  :host([data-download]) { position: relative; }
  :host([data-download]) .bic-title { min-height: 2.25em; padding-right: 2.5em; display: flex; align-items: center; margin-top: -.5em; margin-bottom: 0; }
  .bic-download { position: absolute; top: -.5em; right: -.5em; z-index: 2; opacity: 0; transition: opacity .15s; font-size: .8125em; line-height: 1; }
  :host(:hover) .bic-download, .bic-download:focus-within, .bic-download.open { opacity: 1; }
  @media (hover: none) { .bic-download { opacity: 1; } }
  .bic-download[hidden], .bic-download-menu[hidden] { display: none; }
  .bic-download button {
    font: inherit; color: var(--bic-muted, inherit); background: var(--bic-bg, #fff); cursor: pointer;
    border: 1px solid transparent; border-radius: var(--bic-radius, .25rem);
  }
  .bic-download button:hover { color: var(--bic-primary, #0e7490); border-color: var(--bic-border, #e3e0d5); }
  .bic-download button:focus-visible { color: var(--bic-primary, #0e7490); outline: 2px solid var(--bic-primary, #0e7490); outline-offset: -2px; }
  .bic-download button:active { background: color-mix(in srgb, var(--bic-primary, #0e7490) 10%, var(--bic-bg, #fff)); }
  .bic-download-button { display: flex; align-items: center; justify-content: center; width: 2.25em; height: 2.25em; padding: 0; }
  .bic-download-button svg { width: 1.15em; height: 1.15em; }
  .bic-download-menu {
    position: absolute; top: calc(100% + .25rem); right: 0; display: flex; flex-direction: column; min-width: 9em; padding: .25rem;
    background: var(--bic-bg, #fff); border: 1px solid var(--bic-border, #e3e0d5); border-radius: var(--bic-radius, .25rem);
    box-shadow: 0 2px 6px rgb(0 0 0 / .08);
  }
  .bic-download-menu button { min-height: 2.25em; padding: 0 .75em; text-align: left; white-space: nowrap; color: var(--bic-fg, inherit); }
  ${SR_ONLY_CSS}
  @keyframes bic-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
  @media (prefers-reduced-motion: reduce) { .bic-skeleton { animation: none; } .bic-content, .bic-download { transition: none; } }
  /* Print: a component is kept whole on a sheet, without its button; a chart prints its vector drawing */
  .bic-print-figure { display: none; }
  @media print {
    :host { break-inside: avoid; }
    .bic-download { display: none !important; }
    .bic-print-figure { display: block; }
    .bic-print-figure svg { display: block; width: 100%; height: auto; }
    .bic-content.bic-printed { display: none; }
  }
`;

const DOWNLOAD_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v8M4.5 6.8 8 10.3l3.5-3.5M2.5 13.5h11"/></svg>';
const DOWNLOAD_TYPES = { csv: CSV, xlsx: XLSX, png: PNG };

// The errors JavaScript raises itself: a bug, not a message written for the author
const JS_ERRORS = [TypeError, ReferenceError, RangeError, SyntaxError];

// Attributes no component of this kind reads, written for another one: value="..." meant measure="...".
// A warning in the console; an error in the component when the attribute meant is missing (nothing to draw).
export const MISNAMED = { value: 'measure', values: 'measure', metric: 'measure', metrics: 'measure', measures: 'measure', dimension: 'by', dimensions: 'by', 'group-by': 'by' };

// `window.dashboard.ready()` is called once, when every component present in the page
// has finished its first render.
let pendingFirstRenders = 0;
let readyAnnounced = false;
let uid = 0;

function firstRenderDone() {
  pendingFirstRenders -= 1;
  setTimeout(() => {
    if (pendingFirstRenders === 0 && !readyAnnounced) {
      readyAnnounced = true;
      window.dashboard?.ready();
    }
  }, 0);
}

// HTMLElement where there is one: the modules of the components also load in Node (the validators, the outputs, the
// manifest), where nothing is drawn. `extends HTMLElement` written as such: Babel in loose mode (Docusaurus, Create
// React App) constructs a native class only when it reads its name there, and would call HTMLElement as a function
const Element = typeof HTMLElement === 'undefined' ? class {} : class extends HTMLElement {};

class ChartElement extends Element {

  // An attribute is read through the view of the page (src/view.js): measure="$measure|revenue" is "revenue" until
  // a click sets the view value `measure`. Everything a component reads goes through these three.
  getAttribute(name) {
    const written = super.getAttribute(name);
    return written === null ? null : resolveValue(written, this.dashboard?.filters?.getView?.());
  }

  hasAttribute(name) {
    return this.getAttribute(name) !== null;
  }

  // Does an attribute read the view?
  get reads_view() {
    return readsView(Object.fromEntries(Array.from(this.attributes).map((attribute) => [attribute.name, attribute.value])));
  }

  // Several measures (`measure="a, b"`): accepted by tables, and by bar, line and area charts.
  get multi_measures() {
    return false;
  }

  get default_sort() {
    return {};
  }

  // How many values of `breakdown-by` the query keeps when `breakdown-limit` is not given
  get default_breakdown_limit() {
    return 6;
  }

  get rerender_when_filter_changes() {
    return true;
  }

  // Frozen figures: the component reads a result of query_data (table="q_...", src/state_results.js). It is not
  // interactive: a click filters nothing, nothing shows a pointer or a selection, and the filters of the page
  // change nothing in it (they serve the live components of the page, if any). Hover and tooltips stay.
  get frozen() {
    return isStateResult(this.getAttribute('table'));
  }

  // The values of `dimension` selected in the page, as text: what the component highlights. None in frozen figures,
  // and none for a condition on the dimension (a range selects no value).
  selected_values(dimension) {
    return !dimension || this.frozen || !this.dashboard ? [] : selectedValues(this.dashboard.filters.get(dimension)).map(String);
  }

  get css() {
    return '';
  }

  // The look every component shares, before its own `css`
  get base_css() {
    return BASE_CSS;
  }

  // ---- Language ----

  // The language of the texts of the component: its `lang`, or the one of a parent, or of the page (i18n.js)
  get language() {
    return languageOf(this);
  }

  // A text of the dictionary, in the language of the component: this.msg('table.total')
  msg(key, params) {
    return msg(key, params, this.language);
  }

  // A number in the locale of the component: `variables.locale`, else its language
  format_value(value, format, options) {
    return formatValue(value, format, { locale: localeOf(this), ...options });
  }

  // A variation, { value, format } as readVariation gives it, with its sign: "+6.7%", "+2.0 pts" on a measure of
  // format pct when it is absolute
  format_variation(variation, measureFormat) {
    return formatVariation(variation, measureFormat, { locale: localeOf(this) });
  }

  // A message for the author in the console, once per component
  warn_once(message) {
    this.warnings ||= new Set();
    if (!this.warnings.has(message)) {
      this.warnings.add(message);
      console.warn(`<${this.localName}>: ${message}`);
    }
  }

  // A length given in an attribute: length_of('height', this.getAttribute('height'), '400px'). `fallback` when
  // absent; a bare number is read in px, with a warning.
  length_of(name, given, fallback) {
    const value = (given || '').trim();
    const px = unitless(value);
    if (px) {
      this.warn_once(`${name}="${value}" has no unit: read as ${px}. Write ${name}="${px}".`);
    }
    return px || value || fallback;
  }

  // What the attributes get wrong, that the component can tell without a schema (see MISNAMED), and what its
  // definition cannot draw (query.check, src/checks.js): an error shown in the component, before any query
  check_attributes() {
    for (const [name, meant] of Object.entries(MISNAMED)) {
      if (this.hasAttribute(name)) {
        const message = `unknown attribute ${name}="${this.getAttribute(name)}": did you mean ${meant}="..."?`;
        this.warn_once(message);
        if (!this.hasAttribute(meant)) {
          throw new Error(message);
        }
      }
    }
    if (this.hasAttribute('from') && !this.loaded_from) {
      throw new Error(`from="${this.getAttribute('from')}": only a component added by the <script type="dashboard"> of the page reuses the answer of another.`);
    }
    checkRules(definitionOf(this.localName)?.query?.check, this.attributes_map);
  }

  // The value of the first attribute present among names: this.attr('sort-by')
  attr(...names) {
    for (const name of names) {
      if (this.hasAttribute(name)) {
        return this.getAttribute(name);
      }
    }
    return undefined;
  }

  // The dimension shown by the component: clicking one of its values filters the other components.
  get by() {
    return splitList(this.attr('by'))[0];
  }

  // React 19 gives a prop as a property when the element has one of that name: `<bar-chart by="country">`
  // then sets `element.by`. The attribute stays what the component reads.
  set by(value) {
    if (value === null || value === undefined) {
      this.removeAttribute('by');
    }
    else {
      this.setAttribute('by', value);
    }
  }

  get is_table_mode() {
    return this.hasAttribute('table');
  }

  connectedCallback() {
    if (!this.shadowRoot) {
      // A data component, whatever its tag (one defined outside the library too): layout.css puts it in a card
      this.toggleAttribute('data-component', true);
      this.uid = ++uid;
      this.render_token = 0;
      this.guard = new RenderGuard();
      this.init_html();
      this.first_render_pending = true;
      pendingFirstRenders += 1;
    }
    this.stop_following?.();
    this.stop_following = followDashboard((dashboard) => {
      if (!this.isConnected) {
        return;
      }
      this.page_dashboard = dashboard;
      this.dashboard = this.reused_answer();
      this.unsubscribe?.();
      this.unsubscribe = dashboard.subscribe((change) => this.on_change(change));
      this.render({ force: true });
    });
    // An attribute changed by a script or a framework (React, Vue, Svelte): the component follows it
    this.stop_watching?.();
    this.stop_watching = watchAttributes(this, (names) => this.on_attributes_change(names));
    watchPrint(this);
    // setMessages (i18n.js): the texts are written again, from the last answer
    this.on_messages ||= () => {
      this.reset_texts();
      this.render();
    };
    document.addEventListener(MESSAGES_EVENT, this.on_messages);
  }

  disconnectedCallback() {
    document.removeEventListener(MESSAGES_EVENT, this.on_messages);
    unwatchPrint(this);
    this.stop_watching?.();
    this.stop_following?.();
    this.unsubscribe?.();
    if (this.close_download_menu) {
      document.removeEventListener('pointerdown', this.close_download_menu, true);
    }
    this.render_token += 1;  // a render still running is abandoned
    if (this.first_render_pending) {
      // Removed before its first render: it must not hold `dashboard.ready()` back forever
      this.first_render_pending = false;
      firstRenderDone();
    }
  }

  init_html() {
    this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = `
      <style></style>
      <div class="bic-title" part="title" hidden></div>
      <div class="bic-marks" part="badges" hidden><span class="bic-mark" part="badge"></span></div>
      <div class="bic-body" part="body">
        <div class="bic-content" part="content"></div>
        <div class="bic-overlay" part="overlay" hidden></div>
      </div>
    `;
    this.styleElement = this.shadowRoot.querySelector('style');
    this.styleElement.textContent = this.base_css + this.css;
    this.titleElement = this.shadowRoot.querySelector('.bic-title');
    this.badgesElement = this.shadowRoot.querySelector('.bic-marks');
    this.contentElement = this.shadowRoot.querySelector('.bic-content');
    this.overlayElement = this.shadowRoot.querySelector('.bic-overlay');
  }

  // The attributes, as { name: value }, read through the view of the page
  get attributes_map() {
    return Object.fromEntries(Array.from(this.attributes).map((attribute) => [attribute.name, this.getAttribute(attribute.name)]).filter(([, value]) => value !== null));
  }

  // from="id", on a component the dashboard script added: it asks nothing. Whatever it queries is read in the answer of that
  // component (answerFrom), and refused when that answer does not have it. loaded: { id, spec, answer }, or null
  reuse_answer(loaded) {
    this.loaded_from = loaded;
    if (this.page_dashboard) {
      this.dashboard = this.reused_answer();
    }
  }

  reused_answer() {
    if (!this.loaded_from) {
      return this.page_dashboard;
    }
    return Object.create(this.page_dashboard, { query: { value: async (spec) => answerFrom(spec, this.loaded_from, { tag: this.localName }) } });
  }

  // The state of the page a query is built with: its filters, its period, its options
  query_state() {
    const filters = this.dashboard?.filters;
    // Frozen figures take no filter of the page: their query never changes with them
    return !filters ? {} : this.frozen ? { filters: {}, dateRange: null, options: filters.getOptions() } : { filters: filters.getAll(), dateRange: filters.getDateRange(), options: filters.getOptions() };
  }

  build_spec() {
    const attrs = this.attributes_map;
    const state = this.query_state();
    return buildQuerySpec(attrs, state, { multi: this.multi_measures, defaultSort: this.default_sort, defaultBreakdownLimit: this.default_breakdown_limit, excludeBreakdownFilter: Boolean(this.exclude_breakdown_filter) });
  }

  async get_data(spec) {
    return this.dashboard.query(spec, { key: this.uid });
  }

  is_empty(result) {
    return !result.rows || result.rows.length === 0;
  }

  // An answer a drawing asks (ctx.query of a definition), kept while its spec does not change: those a drawing
  // (from used_answers = new Set() to forget_answers()) no longer asks are forgotten
  answer_of(spec) {
    const key = JSON.stringify(spec);
    this.answers ||= new Map();
    this.used_answers?.add(key);
    if (!this.answers.has(key)) {
      this.asked = (this.asked || 0) + 1;
      this.answers.set(key, this.dashboard.query(spec, { key: `${this.uid}:${this.asked}` }).catch((error) => {
        this.answers.delete(key);
        throw error;
      }));
    }
    return this.answers.get(key);
  }

  forget_answers() {
    for (const key of this.answers?.keys() || []) {
      if (!this.used_answers.has(key)) {
        this.answers.delete(key);
      }
    }
  }

  generate_html(result, spec) {
    throw new Error('Not implemented');
  }

  on_change(change) {
    if (change.type === 'theme') {
      return this.on_theme_change();
    }
    // The view changes only the components whose attributes read it
    if (change.type === 'view' && !this.reads_view && !this.follows_view) {
      return;
    }
    // variables.messages and variables.locale change the texts; other variables only the answers
    const { messages, locale } = this.dashboard?.variables || {};
    const texts = JSON.stringify([messages, locale]);
    if (change.type === 'variables' && texts !== (this.texts_stamp ?? JSON.stringify([undefined, undefined]))) {
      this.reset_texts();
    }
    this.texts_stamp = texts;
    if (change.type === 'sourcesReady') {
      // Queries wait for their table by themselves: only a data reload needs a new render.
      if (this.is_table_mode && (change.reload || this.state === 'error')) {
        this.render({ force: true });
      }
      return;
    }
    // (frozen figures do not follow the filters of the page)
    if (this.rerender_when_filter_changes && !(this.frozen && ['filters', 'dateRange'].includes(change.type))) {
      this.render({ force: change.type === 'variables' });
    }
  }

  on_theme_change() {
  }

  // The texts of the dictionary changed: what is written once and kept (the download button) is written again
  reset_texts() {
    if (this.downloadElement) {
      delete this.dataset.download;
    }
  }

  // Attributes changed after the first render: the style may depend on them (height), the query too.
  // `render` asks the connector again only when the query changed; otherwise it draws the last answer again.
  on_attributes_change(names) {
    this.styleElement.textContent = this.base_css + this.css;
    this.render();
  }

  // ---- Download (attribute `download`) ----

  // The formats this component can give. A subclass adds its own with a method `export_<format>()`
  // that returns the content of the file (charts: `png`).
  get export_formats() {
    return ['csv', 'xlsx'];
  }

  // What the button offers: `download` alone, every format; `download="csv"`, that one.
  get download_formats() {
    if (!this.hasAttribute('download')) {
      return [];
    }
    const asked = splitList(this.getAttribute('download')).map((format) => format.toLowerCase());
    return asked.length ? this.export_formats.filter((format) => asked.includes(format)) : this.export_formats;
  }

  // The columns of the CSV, in the order the component shows them: the periods of a time series (`date`), the
  // dimensions, attributes and breakdown, each measure with its comparison (exportColumns of export.js)
  export_columns(result, spec) {
    return exportColumns(result, spec);
  }

  // The headers of the CSV: the labels of the answer, the periods as on the chart ("Day")
  export_labels(result, spec) {
    return exportLabels(result, spec, { lang: this.language });
  }

  // The rows of the last answer: what the component shows. No new query.
  export_csv() {
    const result = this.last_result || { rows: [] };
    const spec = this.build_spec();
    return toCsv(result.rows, this.export_columns(result, spec), { labels: this.export_labels(result, spec) });
  }

  // The same rows for Excel: the table as JSON, which whoever saves turns into a file (export.js, toTable).
  // Each column keeps its number format: its own in `format`, else the shared one for a measure, else the one of the
  // answer. The period compared with takes the format of its measure, a variation "pct" (or, absolute, the format of
  // its measure).
  export_xlsx() {
    const result = this.last_result || { rows: [] };
    const spec = this.build_spec();
    const columns = this.export_columns(result, spec);
    const own = parseFormats(this.getAttribute('format'));
    const { shared } = parseFormat(this.getAttribute('format'));
    const format_of = (column) => namedIn(own, column) ?? ((shared && (spec.measures || []).includes(column)) ? shared : null) ?? formatOf(result, column);
    const variation = this.getAttribute('variation');
    const formats = Object.fromEntries(columns.map((column) => {
      const { role, of } = answerColumn(result, column) || {};
      if (role === 'previous' && of) {
        return [column, format_of(of)];
      }
      if (role === 'variation' && of) {
        return [column, variationFormat(result, of, isVariation(variation) ? variation : null) === 'absolute' ? format_of(of) : 'pct'];
      }
      return [column, format_of(column)];
    }));
    return toTable(result.rows, columns, { labels: this.export_labels(result, spec), formats });
  }

  // The file is named after the title of the component, or its first measure
  export_name() {
    const spec = this.build_spec();
    return this.getAttribute('title') || displayName(spec.measures?.[0] || spec.dimensions?.[0] || '');
  }

  // The component never saves a file itself: the connector does (in a sandboxed frame, the Host decides).
  async download_file(format) {
    try {
      const content = await this[`export_${format}`]();
      await this.dashboard.download({ name: fileName(this.export_name(), format), type: DOWNLOAD_TYPES[format], content });
    }
    catch (error) {
      console.error(error);
    }
  }

  toggle_download_menu(open) {
    const menu = this.downloadElement.querySelector('.bic-download-menu');
    const button = this.downloadElement.querySelector('.bic-download-button');
    if (!menu) {
      return;
    }
    menu.hidden = !open;
    this.downloadElement.classList.toggle('open', open);
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      menu.querySelector('button').focus();  // the keyboard is in the menu: Tab goes through it, Escape closes it
    }
    // A click anywhere else closes the menu
    this.close_download_menu ||= (event) => !event.composedPath().includes(this.downloadElement) && this.toggle_download_menu(false);
    document[open ? 'addEventListener' : 'removeEventListener']('pointerdown', this.close_download_menu, true);
  }

  // Called at each change of state. Without `download`, or with a connector that cannot save a file,
  // nothing is added to the component.
  update_download_button(state) {
    const formats = typeof this.dashboard?.download === 'function' ? this.download_formats : [];
    if (!formats.length) {
      if (this.downloadElement) {
        this.toggle_download_menu(false);
        this.downloadElement.remove();
        this.downloadElement = undefined;
        delete this.dataset.download;
      }
      return;
    }
    if (!this.downloadElement) {
      this.downloadElement = document.createElement('div');
      this.downloadElement.className = 'bic-download';
      this.downloadElement.addEventListener('click', (event) => {
        const menu = this.downloadElement.querySelector('.bic-download-menu');
        const item = event.target.closest('[data-format]');
        if (!event.target.closest('button')) {
          return;
        }
        if (item || !menu) {
          this.download_file(item ? item.dataset.format : this.download_formats[0]);
        }
        if (item) {
          // The entry is about to be hidden: the focus goes back to the button, not nowhere
          this.downloadElement.querySelector('.bic-download-button').focus();
        }
        this.toggle_download_menu(!item && menu?.hidden);
      });
      this.downloadElement.addEventListener('keydown', (event) => {
        if (!this.downloadElement.classList.contains('open')) {
          return;
        }
        if (event.key === 'Escape') {
          this.toggle_download_menu(false);
          this.downloadElement.querySelector('.bic-download-button').focus();
        }
        // Tab leaves the menu: left open, it would stay over the component. (Seen once the focus has moved,
        // and from the key rather than from `focusout`: a click on an entry does not focus it in Safari.)
        if (event.key === 'Tab') {
          setTimeout(() => this.downloadElement && !this.downloadElement.contains(this.shadowRoot.activeElement) && this.toggle_download_menu(false));
        }
        // A menu is walked with the arrows
        const items = Array.from(this.downloadElement.querySelectorAll('[role="menuitem"]'));
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (step) {
          event.preventDefault();
          items[(items.indexOf(this.shadowRoot.activeElement) + step + items.length) % items.length].focus();
        }
      });
      this.shadowRoot.append(this.downloadElement);
    }
    if (this.dataset.download !== formats.join(' ')) {
      this.toggle_download_menu(false);
      this.dataset.download = formats.join(' ');
      const menu = formats.length > 1;
      const label = escapeHtml(menu ? this.msg('download.button') : this.msg('download.as', { format: formats[0].toUpperCase() }));
      const item = (format) => escapeHtml(this.msg('download.as', { format: format.toUpperCase() }));
      this.downloadElement.innerHTML = `
        <button type="button" class="bic-download-button" part="download-button" aria-label="${label}" title="${label}" ${menu ? 'aria-haspopup="menu" aria-expanded="false"' : ''}>${DOWNLOAD_ICON}</button>
        ${menu ? `<div class="bic-download-menu" role="menu" aria-label="${label}" hidden>${formats.map((format) => `<button type="button" role="menuitem" data-format="${format}" aria-label="${item(format)}">${format.toUpperCase()}</button>`).join('')}</div>` : ''}
      `;
    }
    // Nothing to download while the component is loading, empty or in error
    this.downloadElement.hidden = state !== 'ready';
    if (state !== 'ready') {
      this.toggle_download_menu(false);
    }
    // The button sits in the row of the title: without a title, the row is kept for it
    if (this.show_title !== false && this.titleElement.hidden) {
      this.titleElement.hidden = false;
      this.titleElement.textContent = '';
    }
  }

  // ---- Print ----

  // Called before and after the browser prints the page (print.js): nothing to do for most components
  before_print() {
  }

  after_print() {
  }

  // The copy of the component in a page a Host prints (sandbox): static HTML, no script, no shadow DOM.
  // The classes and the style of the element are kept: they place it in the layout of the page.
  print_html() {
    const title = this.getAttribute('title');
    const head = title && this.show_title !== false ? `<div class="bic-print-title">${escapeHtml(title)}</div>` : '';
    const body = this.state === 'ready' ? this.print_body() : `<div class="bic-print-note">${escapeHtml(this.overlayElement.textContent.trim())}</div>`;
    return `<div${layoutAttributes(this, `bic-print bic-print-${this.localName}`)}>${head}${body}</div>`;
  }

  // ---- Text alternative ----

  // What the component shows, as a sentence for screen readers, or null: a chart describes its answer
  // (echarts.js). A table, a card, a filter are read as they are.
  describe(result, spec) {
    return null;
  }

  // The drawing is an image for a screen reader, named by its description; nothing when there is none
  update_description(result, spec) {
    let text = null;
    try {
      text = result && this.state === 'ready' ? this.describe(result, spec) : null;
    }
    catch (error) {
      console.error(error);  // a description that fails never hides the chart
    }
    if (text) {
      this.contentElement.setAttribute('role', 'img');
      this.contentElement.setAttribute('aria-label', text);
    }
    else {
      this.contentElement.removeAttribute('role');
      this.contentElement.removeAttribute('aria-label');
    }
  }

  // What the component shows, as HTML
  print_body() {
    return this.contentElement.innerHTML;
  }

  // states: loading (skeleton on first load, dimmed content afterwards) | ready | empty | error | waiting (a
  // required filter has no value: the message says which)
  set_state(state, message = '') {
    this.state = state;
    this.dataset.state = state;
    // What was drawn before an error or an empty answer is out of date (it may even have been
    // computed for another viewer): while the next answer loads, a skeleton is shown, never that drawing.
    if (state !== 'loading') {
      this.shows_content = state === 'ready';
    }
    if (state !== 'ready' && state !== 'loading') {
      this.update_description(null);
    }
    const first_load = state === 'loading' && !this.shows_content;
    this.dataset.blank = String(first_load);
    this.overlayElement.hidden = !(first_load || ['empty', 'error', 'waiting'].includes(state));
    this.overlayElement.innerHTML = (
      first_load ? `<div class="bic-skeleton" role="status"><span class="bic-sr-only">${escapeHtml(this.msg('state.loading'))}</span></div>` :
      state === 'empty' ? `<div class="bic-empty">${escapeHtml(this.msg('state.empty'))}</div>` :
      state === 'waiting' ? `<div class="bic-waiting">${escapeHtml(message)}</div>` :
      state === 'error' ? `<div class="bic-error" role="alert">${escapeHtml(message)}</div>` :
      ''
    );
    const title = this.getAttribute('title');
    const show_title = Boolean(title) && this.show_title !== false;
    this.titleElement.hidden = !show_title;
    if (show_title) {
      this.titleElement.textContent = title;
    }
    this.update_download_button(state);
  }

  // Everything a render depends on, as a text, but the data (a reload forces a render): the guard compares it
  // after a render that threw (render_guard.js)
  render_inputs() {
    const inputs = [attributesOf(this), this.language];
    try {
      const filters = this.dashboard.filters;
      inputs.push(filters.getAll(), filters.getDateRange(), filters.getOptions(), this.dashboard.variables, filters.missing?.(), this.build_spec());
    }
    catch (error) {
      inputs.push(String(error?.message || error));
    }
    return JSON.stringify(inputs);
  }

  async render({ force = false } = {}) {
    if (!this.dashboard) {
      return;
    }
    // After a render that threw, the error stays until what the component shows changes: drawing the same thing
    // again would throw again, and a render that leads to another one would never end
    if (this.guard.failure && !this.guard.allows(this.render_inputs(), { force })) {
      return;
    }
    const token = ++this.render_token;
    // While the query runs, an error is the answer of the engine (or of the network)
    let querying = false;
    try {
      // A required filter without a value: no query, a message instead. A component that shows the dimension
      // of that filter is one way to choose a value: it is not held back.
      // Frozen figures wait for no filter, nor a component without a query of its own (its parts do).
      const missing = this.frozen || this.waits_for_filters === false ? [] : (this.dashboard.filters.missing?.() || []).filter(({ key }) => key !== this.by);
      if (missing.length) {
        const { key, label } = missing[0];
        this.last_result = undefined;
        this.set_state('waiting', key === 'period' && !label ? this.msg('state.waiting_period') : this.msg('state.waiting', { label }));
        this.guard.succeeded();
        this.done_first_render();
        return;
      }
      this.check_attributes();
      const spec = this.build_spec();
      // The answer also depends on the global options the Host may read (a business switch such as
      // <option-filter option="exclude_discounts" type="toggle">), even though they are not part of the spec.
      const { date_granularity, period_comparison_method, ...host_options } = this.dashboard.filters.getOptions();
      const spec_json = JSON.stringify([spec, host_options]);
      if (force || spec_json !== this.last_spec_json || !this.last_result) {
        this.set_state('loading');
        querying = true;
        const result = await this.get_data(spec);
        querying = false;
        if (token !== this.render_token) {
          return;  // a newer render started meanwhile
        }
        this.last_result = result;
        this.last_spec_json = spec_json;
      }
      this.update_badge(this.last_result);
      // Same query as before (e.g. the selection of this very chart changed): no round trip.
      if (this.is_empty(this.last_result)) {
        this.set_state('empty');
      }
      else {
        this.set_state('ready');
        await this.generate_html(this.last_result, spec);
        this.update_description(this.last_result, spec);
      }
      this.guard.succeeded();
    }
    catch (error) {
      if (token !== this.render_token || error?.name === 'AbortError') {
        return;
      }
      const message = error?.message || String(error);
      const { log, stopped } = this.guard.failed(this.render_inputs(), message);
      // A message the component writes on purpose (`new Error`: attributes it cannot draw, a server that lacks a
      // feature) is for the author, in the component. An error JavaScript raises itself (a TypeError such as "Cannot
      // read properties of undefined") is a bug: it goes to the console too, with its stack, once.
      if (log && !querying && JS_ERRORS.some((type) => error instanceof type)) {
        console.error(`<${this.localName}> could not render: ${message}`, error);
      }
      if (stopped) {
        console.warn(`<${this.localName}> failed ${this.guard.limit} times in ${this.guard.windowMs / 1000} s, or ${this.guard.consecutive} times in a row: it stops rendering until its attributes or the filters change.`);
      }
      this.last_result = undefined;
      this.update_badge(undefined);
      this.set_state('error', message);
    }
    this.done_first_render();
  }

  // "Exploratory" over a component whose answer comes from a view written in the dashboard (`meta.certified: false`,
  // set by the engine), not from the measures of the engine: the viewer tells the two apart
  update_badge(result) {
    if (!this.badgesElement) {
      return;
    }
    const exploratory = result?.meta?.certified === false;
    this.badgesElement.hidden = !exploratory;
    this.toggleAttribute('data-exploratory', exploratory);
    if (exploratory) {
      const badge = this.badgesElement.firstElementChild;
      badge.textContent = this.msg('badge.exploratory');
      badge.title = this.msg('badge.exploratory_title');
    }
  }

  // The first render counts once, whatever it showed: `dashboard.ready()` is never held back
  done_first_render() {
    if (this.first_render_pending) {
      this.first_render_pending = false;
      firstRenderDone();
    }
  }

}


export {
  ChartElement,
  escapeHtml,
  formatValue,
  formatValue as humanize,
  slugify,
  titleify,
};
