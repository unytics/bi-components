// The element of a definition of type element (src/registry.js): the definition writes HTML, the library asks its
// queries, shows its states, downloads (CSV, XLSX) and prints it, and wires the marks of that HTML, so that a
// definition has no class:
//
// - data-value="<JSON of a value>" (and data-dimension, else the first of by): a click filters, as a leaderboard
//   does (src/selection.js): the value goes in or out of the filter, Ctrl / Cmd + click keeps only it; Enter or
//   Space on a focused row too.
// - data-set="name" data-to="value": a click writes the view (src/view.js); without data-to, it removes the value;
//   data-set="dimension, sort": several, the first set to data-to, the others removed. On a <select> or an <input>,
//   its value is written (an input after a pause in typing).
// - data-action="name": a click calls actions[name]({ data, event }, page) of the definition, where page is
//   { dashboard, filters, view, query, selection, filter } (src/selection.js for selection). An event `name` a tag of
//   its HTML sends (ctx.send of an echarts, `custom-select`) calls it too, data being its detail.
//
// render(data, ctx) returns HTML (a text, or a Node), laid over what is shown: the elements that stay are updated in
// place (their attributes set, their children compared the same way), so that a part keeps its chart, its answer and
// its focus. It may be async. What it is given (src/definition_context.js for data and most of ctx):
// - with a query (the one its attributes make, query.sort / spec / extras / answer): the answer read, data.rows,
//   data.value..., and data.extras, the answers of query.extras(spec, attrs, state) by name (null for one that failed).
// - of one measure (kind value): a key figure, the library asks the value, the period compared (compare) and the
//   trend (sparkline): data.value, data.text (formatted), data.comparison ({ value, text, tone, label, spoken }),
//   data.trend ({ lines, previous, width, height, title }), data.title, data.rule.
// - query: false: no query of its own: it draws from its attributes and the view, a control or other tags (uses: the
//   tags it writes, each loaded by the page, else it says which). Its view values are its own: the names its HTML
//   reads and writes ($measure, data-set, sets, <option-filter variable>, escape) are kept in the view of the page as
//   `<scope>.<name>`, the scope being its id, else its tag, then its tag and its rank (measures-explorer-2); ctx.view
//   holds them without the scope, ctx.page the whole view; scope: 'page' keeps them in the page. escape(attrs, view)
//   of the definition is what Escape writes.
// ctx adds view, page, filters, dateRange, options (the state of the page), attrs, stateOf(value, dimension)
// ({ checked, excluded }), select(value, event) (a click on a value of by), filter(dimension, condition) (a filter of
// the page: a value, a list, { between: [a, b] }...; null removes it), query(spec) (an answer, kept while the spec does
// not change), capabilities() (those of the engine, asked once), lang and locale; and, for a composition of other tags,
// dictionary(), comparison(dictionary), grain() and forward(...names) (src/components/composition.js).
//
// update(el, data, ctx) in place of render: a display another library built (a map of Leaflet), changed at each
// answer. el stays the same while the element is in the page: the first call builds (el.map ||= L.map(el)), the
// others change it; unmount(el), when given, frees it when the element leaves the page (a new el then).
//
// inline: true: a value in a sentence (<bi-value>): what render returns sits in the text, without a card, a title, an
// overlay or a download button; while it loads a "…", for no value or an error a "—" (the message on hover and for
// screen readers).
import { ChartElement, SR_ONLY_CSS, escapeHtml } from './base_chart.js';
import { KeyFigure, RULE_CSS } from './score_cards.js';
import { compositionHelpers } from './composition.js';
import { optionContext, renderData } from '../definition_context.js';
import { localeOf } from '../i18n.js';
import { missingParts, queryOf, setTypeClass } from '../registry.js';
import { DEFINITION, Element, ValueElement, adoptParent, classOf } from '../component_class.js';
import { SCOPE, ownView, scopeElements, scopedName, viewReference } from '../view.js';
import { layoutAttributes, serialize } from '../print.js';
import * as selection from '../selection.js';

const RULES = `
  .bic-content { overflow: visible; }
  [data-value], [data-set], [data-action] { cursor: pointer; }
  button, select, input { font: inherit; color: inherit; }
`;

// ---- Morphing: the new HTML laid over what is there ----

const sameNode = (a, b) => a.nodeType === b.nodeType && (a.nodeType !== 1 || (a.localName === b.localName && (a.dataset?.key ?? null) === (b.dataset?.key ?? null)));

// The attributes the HTML wrote on each element: only those are removed when it no longer writes them (a component
// writes its own: data-state, aria-pressed...)
const WRITTEN = new WeakMap();
const remember = (element) => {
  WRITTEN.set(element, new Set(Array.from(element.attributes).map((attribute) => attribute.name)));
  for (const child of element.children) {
    remember(child);
  }
};

function patchAttributes(target, source) {
  const before = WRITTEN.get(target) || new Set();
  for (const name of before) {
    if (!source.hasAttribute(name)) {
      target.removeAttribute(name);
    }
  }
  for (const { name, value } of Array.from(source.attributes)) {
    if (target.getAttribute(name) !== value) {
      target.setAttribute(name, value);
    }
  }
  WRITTEN.set(target, new Set(Array.from(source.attributes).map((attribute) => attribute.name)));
}

function morphChildren(parent, next, document) {
  const olds = Array.from(parent.childNodes);
  const news = Array.from(next.childNodes);
  news.forEach((node, index) => {
    const old = olds[index];
    if (old && sameNode(old, node)) {
      if (old.nodeType === 1) {
        patchAttributes(old, node);
        morphChildren(old, node, document);
        // A list keeps the choice of the viewer: its value is the one the HTML selects
        if (old.localName === 'select') {
          const chosen = Array.from(node.options).find((option) => option.hasAttribute('selected'));
          if (chosen && old.value !== chosen.value) {
            old.value = chosen.value;
          }
        }
        if (old.localName === 'input' && old !== old.getRootNode().activeElement && old.value !== (node.getAttribute('value') ?? '')) {
          old.value = node.getAttribute('value') ?? '';
        }
      }
      else if (old.nodeValue !== node.nodeValue) {
        old.nodeValue = node.nodeValue;
      }
      return;
    }
    const fresh = document.importNode(node, true);
    if (fresh.nodeType === 1) {
      remember(fresh);
    }
    if (old) {
      parent.replaceChild(fresh, old);
    }
    else {
      parent.appendChild(fresh);
    }
  });
  olds.slice(news.length).forEach((node) => node.remove());
}

// Writes `html` into `container`, keeping the nodes that stay; its view names put in `scope`
export function morph(container, html, scope = null) {
  const template = container.ownerDocument.createElement('template');
  template.innerHTML = html;
  scopeElements(template.content, scope);
  morphChildren(container, template.content, container.ownerDocument);
}

const splitFirst = (text) => (text || '').split(',')[0].trim() || null;

// inline: a value in a sentence, its own look in place of the card of the others
const INLINE_CSS = `
  :host { display: inline-block; color: var(--bic-fg, inherit); font: inherit; font-family: var(--bic-font, inherit); font-variant-numeric: tabular-nums; min-width: 2ch; }
  .bic-inline { transition: opacity .15s; }
  :host([data-state="loading"]) .bic-inline { opacity: .45; }
  .bic-placeholder { color: var(--bic-muted, inherit); }
  .bic-unavailable { text-decoration: underline dotted; text-underline-offset: .2em; cursor: help; }
  ${SR_ONLY_CSS}
  @media (prefers-reduced-motion: reduce) { .bic-inline { transition: none; } }
`;

// A value in a sentence: no title, no overlay, no skeleton, no download; each state is a short text, with words for
// screen readers beside it
const inlineClass = (Base) => class InlineElement extends Base {

  get base_css() {
    return INLINE_CSS;
  }

  get show_title() {
    return false;
  }

  init_html() {
    this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = '<style></style><span class="bic-inline" part="inline"></span>';
    this.styleElement = this.shadowRoot.querySelector('style');
    this.styleElement.textContent = this.base_css + this.css;
    this.contentElement = this.shadowRoot.querySelector('.bic-inline');
  }

  set_state(state, message = '') {
    this.state = state;
    this.dataset.state = state;
    if (state !== 'loading') {
      this.shows_content = state === 'ready';
    }
    if (state === 'loading') {
      this.setAttribute('aria-busy', 'true');
    }
    else {
      this.removeAttribute('aria-busy');
    }
    const [text, spoken, title] = state === 'loading' && !this.shows_content ? ['…', this.msg('state.loading')]
      : state === 'empty' ? ['—', this.msg('value.empty')]
        : state === 'waiting' ? ['—', message]
          : state === 'error' ? ['—', this.msg('value.error', { message }), message] : [];
    if (text) {
      this.contentElement.innerHTML = `<span class="bic-content" part="content" aria-hidden="true"${title ? ` title="${escapeHtml(title)}"` : ''}><span class="bic-placeholder${title ? ' bic-unavailable' : ''}">${text}</span></span><span class="bic-sr-only" part="spoken">${escapeHtml(spoken)}</span>`;
      Array.from(this.contentElement.children).forEach(remember);
    }
  }

  // The copy in a page a Host prints: the text it shows, in a <span>
  print_html() {
    const copy = this.contentElement.cloneNode(true);
    copy.querySelectorAll('.bic-sr-only').forEach((node) => node.remove());
    return `<span${layoutAttributes(this, `bic-print bic-print-${this.localName}`)}>${escapeHtml(copy.textContent)}</span>`;
  }

};

// PROTOTYPE: one class per parent (a card, a key figure, inline), which reads its definition on the class of the
// element (DEFINITION, src/component_class.js): the parents of BIComponents.Element and ValueElement, so that a class
// of a company extends them. figure: a key figure (one measure, its comparison and its trend asked and computed).
const ASKS = Symbol('asks');
const DEFINED = new Map();
function definedElement(Base, figure) {
  const key = `${Base.name}|${figure}`;
  if (DEFINED.has(key)) {
    return DEFINED.get(key);
  }
  const Defined = class DefinedElement extends Base {

    get [DEFINITION]() {
      return this.constructor[DEFINITION];
    }

    // Does it ask a query of its own
    get [ASKS]() {
      return !this[DEFINITION].query?.none;
    }

    connectedCallback() {
      const first = !this.shadowRoot;
      super.connectedCallback();
      if (first) {
        // (on the shadow root: the content of update is a new element after the element left the page)
        const within = (handler) => (event) => this.contentElement.contains(event.target) && handler(event);
        this.shadowRoot.addEventListener('click', within((event) => this.on_click(event)));
        this.shadowRoot.addEventListener('keydown', within((event) => this.on_key(event)));
        this.shadowRoot.addEventListener('change', within((event) => this.on_input(event)));
        this.shadowRoot.addEventListener('input', within((event) => this.on_input(event)));
        // An event of that name sent by a tag of its HTML calls an action
        for (const name of Object.keys(this[DEFINITION].actions || {})) {
          this.shadowRoot.addEventListener(name, (event) => event instanceof CustomEvent && this.act(name, { data: event.detail, event }));
        }
      }
    }

    // What update built is freed (unmount), and the next update gets a new el
    disconnectedCallback() {
      super.disconnectedCallback();
      const updating = this.updating;
      if (updating) {
        this.updating = null;
        this.draw_token = (this.draw_token || 0) + 1;
        const element = this.contentElement;
        this.contentElement = Object.assign(document.createElement(element.localName), { className: element.className });
        this.contentElement.setAttribute('part', 'content');
        element.replaceWith(this.contentElement);
        const definition = this[DEFINITION];
        updating.catch(() => {}).then(() => (classOf(definition) ? definition.unmount?.call(this, element) : definition.unmount?.(element)));
      }
    }

    get css() {
      return `${RULES}\n${figure ? RULE_CSS : ''}\n${this[DEFINITION].css || ''}`;
    }

    // Its HTML says the selection (checked, excluded) and reads the view: drawn again when they change (a key figure
    // only when it writes the view: sets)
    get follows_view() {
      return figure ? this.hasAttribute('sets') : true;
    }

    // title: false for a definition that writes its title itself (a leaderboard, in the head of its table); a key
    // figure writes it in its card
    get show_title() {
      return !figure && !this[DEFINITION].inline && this[DEFINITION].title !== false;
    }

    // Without a query of its own, it never waits for a required filter: its parts do
    get waits_for_filters() {
      return this[ASKS];
    }

    get multi_measures() {
      return Boolean(this[DEFINITION].query?.multi);
    }

    build_spec() {
      if (!this[ASKS]) {
        return { none: true };
      }
      const spec = queryOf(this[DEFINITION], this.attributes_map, this.query_state());
      // (a value is one row)
      return figure && spec.mode === 'table' ? { ...spec, limit: 1 } : spec;
    }

    is_empty(result) {
      return this[ASKS] && this[DEFINITION].empty !== false ? super.is_empty(result) : false;
    }

    async get_data(spec) {
      if (!this[ASKS]) {
        return { columns: [], rows: [], meta: {} };
      }
      const extras = this[DEFINITION].query?.extras?.(spec, this.attributes_map, this.extras_state()) || {};
      this.asked_extras = JSON.stringify(extras);
      const named = Object.entries(extras).filter(([, one]) => one);
      // Sent together, each with its own key (a connector drops the previous query of a key): one request with <source-api>
      const [answer, ...others] = await Promise.all([
        this[DEFINITION].query?.answer ? this[DEFINITION].query.answer(spec, this.attributes_map, (one) => this.dashboard.query(one, { key: this.uid })) : super.get_data(spec),
        ...named.map(([name, one]) => this.dashboard.query(one, { key: `${this.uid}:${name}` }).catch((error) => (error?.name === 'AbortError' ? Promise.reject(error) : null))),
      ]);
      return { ...answer, extras: Object.fromEntries(named.map(([name], index) => [name, others[index]])) };
    }

    // The state the extra queries read: the one of the query, and the view
    extras_state() {
      return { ...this.query_state(), view: this.dashboard?.filters?.getView?.() || {} };
    }

    // The extra queries may depend on what the query leaves out (the filter on its own dimension: the values selected
    // outside the first rows): when they change alone, the last answer is forgotten
    on_change(change) {
      if (this[ASKS] && this[DEFINITION].query?.extras && this.last_result && ['filters', 'view', 'options'].includes(change.type)) {
        try {
          const spec = this.build_spec();
          if (JSON.stringify(this[DEFINITION].query.extras(spec, this.attributes_map, this.extras_state()) || {}) !== this.asked_extras) {
            this.last_spec_json = undefined;
          }
        }
        catch {
          // an invalid query: render reports it
        }
      }
      super.on_change(change);
    }

    // ---- What render is given ----

    // The scope of its view values: its id, else its tag and its rank; null with a query, or scope: 'page'
    get scope() {
      if (this[ASKS] || this[DEFINITION].scope === 'page') {
        return null;
      }
      const id = this.id;
      if (id) {
        if (!SCOPE.test(id)) {
          throw new Error(`<${this.localName} id="${id}">: the id of a component without a query of its own names its values in the view and the address (v.<id>.measure): letters, digits, "_" and "-", starting with a letter.`);
        }
        return id;
      }
      const peers = Array.from(this.getRootNode().querySelectorAll?.(this.localName) || []).filter((element) => !element.id);
      const rank = peers.indexOf(this);
      return rank > 0 ? `${this.localName}-${rank + 1}` : this.localName;
    }

    // The capabilities of the engine, once per element: the names, labels and comparisons it declares
    capabilities() {
      this.capabilities_promise ||= this.dashboard.query({ mode: 'capabilities', filters: {}, date_range: null }, { key: `${this.uid}:capabilities` })
        .then((answer) => answer?.capabilities || null).catch(() => null);
      return this.capabilities_promise;
    }

    on_attributes_change(names) {
      this.capabilities_promise = undefined;
      super.on_attributes_change(names);
    }

    context(result, spec, scope) {
      const filters = this.dashboard.filters;
      const page = filters.getView?.() || {};
      const all = filters.getAll?.() || {};
      const by = splitFirst(this.getAttribute('by'));
      const ctx = optionContext(result, { spec, attr: (name) => this.getAttribute(name), locale: localeOf(this), lang: this.language, selection: this.selected_values(by) });
      Object.assign(ctx, {
        extras: result.extras || {},
        lang: this.language,
        view: scope ? ownView(page, scope) : page,
        page,
        scope,
        filters: all,
        dateRange: filters.getDateRange?.() ?? null,
        options: filters.getOptions?.() || {},
        stateOf: (value, dimension = by) => selection.rowState(selection.selectionOf(all, page, dimension), value),
        select: (value, event = {}) => {
          if (by && !this.frozen) {
            selection.toggleValue(this.dashboard, by, value, { only: Boolean(event.ctrlKey || event.metaKey) });
          }
        },
        filter: (dimension, condition) => this.filter(dimension, condition),
        query: (one) => this.answer_of(one),
        capabilities: () => this.capabilities(),
        // (for the drawings of the library)
        selectionOf: (dimension) => selection.selectionOf(all, page, dimension),
        rowState: (dimension, value) => selection.rowState(selection.selectionOf(all, page, dimension), value),
        variableOf: (name) => viewReference(this.attributes.getNamedItem(name)?.value)?.name ?? null,
        numberFormat: (value, format, more) => this.format_value(value, format, more),
        variationText: (variation, measureFormat) => this.format_variation(variation, measureFormat),
      });
      return Object.assign(ctx, compositionHelpers(this.attributes_map, ctx));
    }

    // A filter of the page set from its HTML or its actions: a value, a list, a condition ({ between: [a, b] }); null
    // removes it. Frozen figures filter nothing.
    filter(dimension, condition) {
      if (dimension && !this.frozen) {
        this.dashboard.filters.set(dimension, condition ?? null);
      }
    }

    async data_of(result, spec, ctx) {
      const data = renderData(result, ctx, this[DEFINITION].manifest.attributes, this.attributes_map);
      if (!figure) {
        return data;
      }
      const one = await this.figure_of(result, spec);
      return { ...data, value: one.raw, text: one.value, comparison: one.change, trend: one.trend, title: one.title, rule: one.rule, format: one.format };
    }

    // The tags it writes (uses) must be defined by the page: a module loaded after this one has a moment to define
    // them, then the element says which are missing
    async parts_defined() {
      if (!missingParts(this[DEFINITION]).length) {
        return;
      }
      const defined = Promise.all(missingParts(this[DEFINITION]).map((tag) => customElements.whenDefined(tag)));
      await Promise.race([defined, new Promise((resolve) => setTimeout(resolve, 1000))]);
      const missing = missingParts(this[DEFINITION]);
      if (missing.length) {
        throw new Error(`<${this.localName}> is made of ${missing.map((tag) => `<${tag}>`).join(', ')}, which this page does not define: load bi-components.js, or the module of each (src/components/index.js lists them).`);
      }
    }

    async generate_html(result, spec) {
      const token = (this.draw_token || 0) + 1;
      this.draw_token = token;
      await this.parts_defined();
      const scope = this.scope;
      const ctx = this.context(result, spec, scope);
      const data = await this.data_of(result, spec, ctx);
      ctx.attrs = data.attrs;
      if (token !== this.draw_token) {
        return;
      }
      if (this[DEFINITION].update) {
        // One update after the other, on the same el; one a newer drawing replaced is skipped
        const element = this.contentElement;
        this.updating = Promise.resolve(this.updating).catch(() => {}).then(() => token === this.draw_token && (classOf(this[DEFINITION]) ? this[DEFINITION].update.call(this, element, data, ctx) : this[DEFINITION].update(element, data, ctx)));
        await this.updating;
      }
      else {
        this.used_answers = new Set();
        const html = await this[DEFINITION].render(data, ctx);
        this.forget_answers();
        if (token !== this.draw_token) {
          return;
        }
        this.write(html, scope);
      }
      if (figure) {
        this.update_choice(data.measure);
      }
    }

    // The HTML laid over what is there; a Node replaces it. The focus stays on the row or the control it was on.
    write(html, scope) {
      if (html && typeof html === 'object' && typeof html.nodeType === 'number') {
        this.contentElement.replaceChildren(html);
        return;
      }
      // (the first drawing is written at once)
      if (!this.contentElement.firstChild && !scope) {
        this.contentElement.innerHTML = String(html ?? '');
        Array.from(this.contentElement.children || []).forEach(remember);
        return;
      }
      const focused = this.shadowRoot.activeElement;
      const key = focused ? focusKey(focused) : null;
      morph(this.contentElement, String(html ?? ''), scope);
      if (key && this.shadowRoot.activeElement !== focused) {
        this.contentElement.querySelector(key)?.focus();
      }
    }

    // In a page a Host prints: its HTML, each component in it as its own copy
    print_body() {
      return Array.from(this.contentElement.childNodes).map(serialize).join('');
    }

    // ---- The marks of its HTML ----

    get page() {
      const { dashboard } = this;
      return { dashboard, filters: dashboard.filters, view: dashboard.filters.getView(), query: (spec, options) => dashboard.query(spec, options), selection, filter: (dimension, condition) => this.filter(dimension, condition) };
    }

    // actions[name]({ data, event }, page)
    act(name, payload) {
      if (!this.dashboard) {
        return;
      }
      Promise.resolve(this[DEFINITION].actions?.[name]?.(payload, this.page)).catch((error) => console.warn(`<${this.localName}>: ${error?.message || error}`));
    }

    on_click(event) {
      if (event.target.closest('select, input')) {
        return;
      }
      const target = event.target.closest('[data-value], [data-set], [data-action]');
      if (!target || !this.dashboard) {
        return;
      }
      if (target.dataset.action) {
        this.act(target.dataset.action, { data: { ...target.dataset }, event });
      }
      else if (target.dataset.set) {
        event.preventDefault();
        // data-set="dimension, sort": the first set to data-to, the others removed
        target.dataset.set.split(',').map((name) => name.trim()).filter(Boolean).forEach((name, index) => {
          this.dashboard.filters.setView(name, index === 0 ? target.dataset.to ?? null : null);
        });
      }
      else if (target.dataset.value !== undefined) {
        this.toggle(target, event);
      }
    }

    toggle(target, event) {
      const dimension = target.dataset.dimension || splitFirst(this.getAttribute('by'));
      if (dimension && !this.frozen) {
        selection.toggleValue(this.dashboard, dimension, JSON.parse(target.dataset.value), { only: event.ctrlKey || event.metaKey });
      }
    }

    on_key(event) {
      if (event.key === 'Escape') {
        this.on_escape(event);
        return;
      }
      const row = event.target.closest('[data-value]');
      if (row && (event.key === 'Enter' || event.key === ' ') && !event.target.closest('input, select, button')) {
        event.preventDefault();
        this.toggle(row, event);
      }
    }

    // escape(attrs, view) of the definition: the view values Escape writes
    on_escape(event) {
      if (!this[DEFINITION].escape || event.target.closest('select') || !this.dashboard) {
        return;
      }
      const scope = this.scope;
      const values = this[DEFINITION].escape(this.attributes_map, ownView(this.dashboard.filters.getView(), scope)) || {};
      if (Object.keys(values).length) {
        event.preventDefault();
        for (const [name, value] of Object.entries(values)) {
          this.dashboard.filters.setView(scopedName(scope, name), value);
        }
      }
    }

    on_input(event) {
      const target = event.target.closest('select[data-set], input[data-set]');
      if (!target || !this.dashboard) {
        return;
      }
      const write = () => this.dashboard.filters.setView(target.dataset.set, target.value.trim().slice(0, 256) || null);
      if (target.matches('input') && target.type !== 'checkbox') {
        if (event.type === 'input') {
          clearTimeout(this.input_timer);
          this.input_timer = setTimeout(write, 250);
        }
        return;
      }
      if (event.type === 'change') {
        write();
      }
    }

  };
  DEFINED.set(key, Defined);
  return Defined;
}

export function elementClass(definition) {
  const asks = !definition.query?.none;
  // One measure: a key figure, its comparison and its trend asked and computed (KeyFigure, score_cards.js)
  const figure = asks && definition.manifest.kind === 'value';
  const Base = definition.inline ? inlineClass(figure ? KeyFigure : ChartElement) : figure ? KeyFigure : ChartElement;
  return class extends definedElement(Base, figure) {
    static [DEFINITION] = definition;
  };
}
adoptParent(Element, definedElement(ChartElement, false));
adoptParent(ValueElement, definedElement(KeyFigure, true));

// A selector that finds the same mark after a new drawing: a row by its value, a control by what it writes
function focusKey(element) {
  const escape = (text) => CSS.escape(text);
  if (element.dataset.value !== undefined) {
    return `[data-value="${escape(element.dataset.value)}"]${element.dataset.dimension ? `[data-dimension="${escape(element.dataset.dimension)}"]` : ''}`;
  }
  if (element.dataset.set) {
    return `[data-set="${escape(element.dataset.set)}"]${element.dataset.to !== undefined ? `[data-to="${escape(element.dataset.to)}"]` : ''}`;
  }
  return null;
}

setTypeClass('element', elementClass);
