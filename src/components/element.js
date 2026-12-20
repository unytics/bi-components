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
//   { dashboard, filters, view, query, selection } (src/selection.js for the last).
//
// render(data, ctx) returns HTML (a text, or a Node), laid over what is shown: the elements that stay are updated in
// place (their attributes set, their children compared the same way), so that a part keeps its chart, its answer and
// its focus. It may be async. What it is given (src/definition_context.js for data and most of ctx):
// - with a query (the one its attributes make, query.sort / spec / extras): the answer read, data.rows, data.value...,
//   and data.extras, the answers of query.extras(spec, attrs, state) by name (null for one that failed).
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
// ({ checked, excluded }), select(value, event) (a click on a value of by), query(spec) (an answer, kept while the
// spec does not change), capabilities() (those of the engine, asked once), lang and locale.
//
// mount(el, ctx) builds once what a library keeps from one answer to the next (a map of Leaflet), update(el, data, ctx)
// draws each answer into it, unmount(el) when the element leaves the page. Without update, render is laid over what
// mount built.
import { ChartElement } from './base_chart.js';
import { KeyFigure, RULE_CSS } from './score_cards.js';
import { optionContext, renderData } from '../definition_context.js';
import { localeOf } from '../i18n.js';
import { missingParts, queryOf, setTypeClass } from '../registry.js';
import { SCOPE, ownView, scopeElements, scopedName, viewReference } from '../view.js';
import { serialize } from '../print.js';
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

export function elementClass(definition) {
  const asks = !definition.query?.none;
  // One measure: a key figure, its comparison and its trend asked and computed (KeyFigure, score_cards.js)
  const figure = asks && definition.manifest.kind === 'value';
  const Base = figure ? KeyFigure : ChartElement;

  return class DefinedElement extends Base {

    connectedCallback() {
      const first = !this.shadowRoot;
      super.connectedCallback();
      if (first) {
        this.contentElement.addEventListener('click', (event) => this.on_click(event));
        this.contentElement.addEventListener('keydown', (event) => this.on_key(event));
        this.contentElement.addEventListener('change', (event) => this.on_input(event));
        this.contentElement.addEventListener('input', (event) => this.on_input(event));
      }
    }

    disconnectedCallback() {
      super.disconnectedCallback();
      const mounting = this.mounting;
      if (mounting) {
        this.mounting = null;
        const element = this.contentElement;
        mounting.then(() => definition.unmount?.(element)).finally(() => element.replaceChildren());
      }
    }

    get css() {
      return `${RULES}\n${figure ? RULE_CSS : ''}\n${definition.css || ''}`;
    }

    // Its HTML says the selection (checked, excluded) and reads the view: drawn again when they change (a key figure
    // only when it writes the view: sets)
    get follows_view() {
      return figure ? this.hasAttribute('sets') : true;
    }

    // title: false for a definition that writes its title itself (a leaderboard, in the head of its table); a key
    // figure writes it in its card
    get show_title() {
      return !figure && definition.title !== false;
    }

    // Without a query of its own, it never waits for a required filter: its parts do
    get waits_for_filters() {
      return asks;
    }

    get multi_measures() {
      return Boolean(definition.query?.multi);
    }

    build_spec() {
      if (!asks) {
        return { none: true };
      }
      const spec = queryOf(definition, this.attributes_map, this.query_state());
      // (a value is one row)
      return figure && spec.mode === 'table' ? { ...spec, limit: 1 } : spec;
    }

    is_empty(result) {
      return asks && definition.empty !== false ? super.is_empty(result) : false;
    }

    async get_data(spec) {
      if (!asks) {
        return { columns: [], rows: [], meta: {} };
      }
      const extras = definition.query?.extras?.(spec, this.attributes_map, this.extras_state()) || {};
      this.asked_extras = JSON.stringify(extras);
      const named = Object.entries(extras).filter(([, one]) => one);
      // Sent together, each with its own key (a connector drops the previous query of a key): one request with <source-api>
      const [answer, ...others] = await Promise.all([
        super.get_data(spec),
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
      if (asks && definition.query?.extras && this.last_result && ['filters', 'view', 'options'].includes(change.type)) {
        try {
          const spec = this.build_spec();
          if (JSON.stringify(definition.query.extras(spec, this.attributes_map, this.extras_state()) || {}) !== this.asked_extras) {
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
      if (asks || definition.scope === 'page') {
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

    // An answer for a spec render writes, kept while the spec does not change (those a drawing does not ask again
    // are forgotten)
    query(spec) {
      const key = JSON.stringify(spec);
      this.answers ||= new Map();
      this.used_answers?.add(key);
      if (!this.answers.has(key)) {
        this.answers.set(key, this.dashboard.query(spec, { key: `${this.uid}:${this.answers.size}` }).catch((error) => {
          this.answers.delete(key);
          throw error;
        }));
      }
      return this.answers.get(key);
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
      return Object.assign(ctx, {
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
        query: (one) => this.query(one),
        capabilities: () => this.capabilities(),
        // (for the drawings of the library)
        selectionOf: (dimension) => selection.selectionOf(all, page, dimension),
        rowState: (dimension, value) => selection.rowState(selection.selectionOf(all, page, dimension), value),
        variableOf: (name) => viewReference(this.attributes.getNamedItem(name)?.value)?.name ?? null,
        numberFormat: (value, format, more) => this.format_value(value, format, more),
        variationText: (variation, measureFormat) => this.format_variation(variation, measureFormat),
      });
    }

    async data_of(result, spec, ctx) {
      const data = renderData(result, ctx, definition.manifest.attributes, this.attributes_map);
      if (!figure) {
        return data;
      }
      const one = await this.figure_of(result, spec);
      return { ...data, value: one.raw, text: one.value, comparison: one.change, trend: one.trend, title: one.title, rule: one.rule, format: one.format };
    }

    // The tags it writes (uses) must be defined by the page: a module loaded after this one has a moment to define
    // them, then the element says which are missing
    async parts_defined() {
      if (!missingParts(definition).length) {
        return;
      }
      const defined = Promise.all(missingParts(definition).map((tag) => customElements.whenDefined(tag)));
      await Promise.race([defined, new Promise((resolve) => setTimeout(resolve, 1000))]);
      const missing = missingParts(definition);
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
      if (definition.mount && !this.mounting) {
        this.mounting = Promise.resolve(definition.mount(this.contentElement, ctx));
      }
      await this.mounting;
      if (token !== this.draw_token) {
        return;
      }
      if (definition.update) {
        await definition.update(this.contentElement, data, ctx);
      }
      else if (definition.render) {
        this.used_answers = new Set();
        const html = await definition.render(data, ctx);
        // (the answers render no longer asks are forgotten)
        for (const key of this.answers?.keys() || []) {
          if (!this.used_answers.has(key)) {
            this.answers.delete(key);
          }
        }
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
      return { dashboard, filters: dashboard.filters, view: dashboard.filters.getView(), query: (spec, options) => dashboard.query(spec, options), selection };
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
        const action = definition.actions?.[target.dataset.action];
        Promise.resolve(action?.({ data: { ...target.dataset }, event }, this.page)).catch((error) => console.warn(`<${this.localName}>: ${error?.message || error}`));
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
      if (!definition.escape || event.target.closest('select') || !this.dashboard) {
        return;
      }
      const scope = this.scope;
      const values = definition.escape(this.attributes_map, ownView(this.dashboard.filters.getView(), scope)) || {};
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
}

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
