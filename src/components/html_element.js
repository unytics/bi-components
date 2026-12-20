// The element of a definition of level html (src/registry.js): the definition writes HTML from its answer, the library
// asks its queries, shows its states and wires the marks of that HTML, so that a definition has no class:
//
// - data-value="<JSON of a value>" (and data-dimension, else the first of by): a click filters, as a leaderboard
//   does (src/selection.js): the value goes in or out of the filter, Ctrl / Cmd + click keeps only it; Enter or
//   Space on a focused row too. The focus stays on the row after the new drawing.
// - data-set="name" data-to="value": a click writes the view (src/view.js); without data-to, it removes the value.
//   On a <select> or an <input>, its value is written (an input after a pause in typing).
// - data-action="name": a click calls actions[name]({ data, event }, page) of the definition, where page is
//   { dashboard, filters, view, query, selection } (src/selection.js for the last).
//
// The answer it is given holds the extra queries of `query.extras(spec, attrs, state)` as answer.extras[name] (null
// for one that failed: a definition draws without it). A definition with `query: { none: true }` has no query of its
// own, only its extras (given spec null).
import { ChartElement } from './base_chart.js';
import { optionContext } from '../definition_context.js';
import { localeOf } from '../i18n.js';
import { queryOf, setLevelClass } from '../registry.js';
import { viewReference } from '../view.js';
import * as selection from '../selection.js';
import { morph } from './compose_element.js';

const RULES = `
  .bic-content { overflow: visible; }
  [data-value], [data-set], [data-action] { cursor: pointer; }
`;

export function htmlElement(definition) {
  const asks = !definition.query?.none;

  return class DefinedHtml extends ChartElement {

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

    get css() {
      return `${RULES}\n${definition.html.css || ''}`;
    }

    // Its HTML says the selection (checked, excluded) and reads the view: drawn again when they change
    get follows_view() {
      return true;
    }

    // html.title: false for a definition that writes its title itself (a leaderboard, in the head of its table)
    get show_title() {
      return definition.html.title !== false;
    }

    get multi_measures() {
      return Boolean(definition.query?.multi);
    }

    build_spec() {
      if (!asks) {
        return { none: true, extras: definition.query?.extras?.(null, this.attributes_map, this.extras_state()) || {} };
      }
      return queryOf(definition, this.attributes_map, this.query_state());
    }

    is_empty(result) {
      return asks && definition.html.empty !== false ? super.is_empty(result) : false;
    }

    async get_data(spec) {
      const extras = definition.query?.extras?.(asks ? spec : null, this.attributes_map, this.extras_state()) || {};
      this.asked_extras = JSON.stringify(extras);
      const named = Object.entries(extras).filter(([, one]) => one);
      // Sent together, each with its own key (a connector drops the previous query of a key): one request with <source-api>
      const [answer, ...others] = await Promise.all([
        asks ? super.get_data(spec) : { columns: [], rows: [], meta: {} },
        ...named.map(([name, one]) => this.dashboard.query(one, { key: `${this.uid}:${name}` }).catch((error) => (error?.name === 'AbortError' ? Promise.reject(error) : null))),
      ]);
      return { ...answer, extras: Object.fromEntries(named.map(([name], index) => [name, others[index]])) };
    }

    // The state the extra queries read: the one of the query, and the view
    extras_state() {
      return { ...this.query_state(), view: this.dashboard?.filters?.getView?.() || {} };
    }

    extras_of(spec) {
      return JSON.stringify(definition.query?.extras?.(spec, this.attributes_map, this.extras_state()) || {});
    }

    // The extra queries may depend on what the query leaves out (the filter on its own dimension: the values selected
    // outside the first rows): when they change alone, the last answer is forgotten
    on_change(change) {
      if (this.last_result && ['filters', 'view', 'options'].includes(change.type)) {
        try {
          const spec = asks ? this.build_spec() : null;
          if (this.extras_of(spec) !== this.asked_extras) {
            this.last_spec_json = undefined;
          }
        }
        catch {
          // an invalid query: render reports it
        }
      }
      super.on_change(change);
    }

    context(result, spec) {
      const filters = this.dashboard.filters;
      const view = filters.getView();
      return {
        ...optionContext(result, { spec, attr: (name) => this.getAttribute(name), locale: localeOf(this), lang: this.language, selection: this.selected_values(splitFirst(this.getAttribute('by'))) }),
        extras: result.extras || {},
        locale: localeOf(this),
        view,
        filters: filters.getAll(),
        dateRange: filters.getDateRange(),
        // The name of the view value an attribute reads (sort-by="$sort" -> "sort"), or null: a control writes it
        variableOf: (name) => viewReference(this.attributes.getNamedItem(name)?.value)?.name ?? null,
        selectionOf: (dimension) => selection.selectionOf(filters.getAll(), view, dimension),
        rowState: (dimension, value) => selection.rowState(selection.selectionOf(filters.getAll(), view, dimension), value),
        numberFormat: (value, format, more) => this.format_value(value, format, more),
        variationText: (variation, measureFormat) => this.format_variation(variation, measureFormat),
      };
    }

    generate_html(result, spec) {
      const focused = this.shadowRoot.activeElement;
      const key = focused ? focusKey(focused) : null;
      const html = definition.html.render(result, this.context(result, spec));
      // PROTOTYPE: an element of the short shape is laid over what is shown, the nodes that stay kept (morph)
      if (definition.html.morph) {
        if (typeof html === 'string') {
          morph(this.contentElement, html);
        }
        else {
          this.contentElement.replaceChildren(html);
        }
      }
      else {
        this.contentElement.innerHTML = html;
      }
      if (key) {
        this.contentElement.querySelector(key)?.focus();
      }
    }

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
        const action = definition.html.actions?.[target.dataset.action];
        Promise.resolve(action?.({ data: { ...target.dataset }, event }, this.page)).catch((error) => console.warn(`<${this.localName}>: ${error?.message || error}`));
      }
      else if (target.dataset.set) {
        this.dashboard.filters.setView(target.dataset.set, target.dataset.to ?? null);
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
      const row = event.target.closest('[data-value]');
      if (row && (event.key === 'Enter' || event.key === ' ') && !event.target.closest('input, select, button')) {
        event.preventDefault();
        this.toggle(row, event);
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

const splitFirst = (text) => (text || '').split(',')[0].trim() || null;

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

setLevelClass('html', htmlElement);
