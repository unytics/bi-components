// The element of a definition of level compose (src/registry.js): a template of other tags. The definition gives
// template(attrs, ctx), the HTML of its parts from its attributes and the view of the page (src/view.js); the
// library writes it in the shadow root of the element, under the definition's css, and writes it again when the
// attributes, the view, the options or the period change. The tags that stay are updated in place (their attributes
// set, their children compared the same way), so that a part keeps its chart, its answer and its focus: a new value
// of the view only changes the attributes that differ, and each part asks again only if its query changed.
//
// ctx: { attr(name), view, options, dateRange, msg(key, params), escape(text), lang, capabilities() (a promise of the
// capabilities of the engine, or null; asked once per element) }.
// In the template, data-set="name" data-to="value" on a button writes the view on click (without data-to, it
// removes the value); `escape: (attrs, view) => ({ name: value })` of the definition is what Escape writes.
// The template draws nothing itself and asks nothing but the capabilities: its parts do.
import { escapeHtml } from '../format.js';
import { languageOf, msg } from '../i18n.js';
import { setLevelClass } from '../registry.js';
import { followDashboard, watchAttributes } from './base_chart.js';
import './definitions.js';

const BASE = `
  :host { display: block; }
  button, select, input { font: inherit; color: inherit; }
  [data-set] { cursor: pointer; }
`;

// The attributes of an element, as written
const written = (element) => Object.fromEntries(Array.from(element.attributes).map((attribute) => [attribute.name, attribute.value]));

// ---- Morphing: the new HTML laid over what is there ----

const sameNode = (a, b) => a.nodeType === b.nodeType && (a.nodeType !== 1 || (a.localName === b.localName && (a.dataset?.key ?? null) === (b.dataset?.key ?? null)));

// The attributes the template wrote on each element: only those are removed when it no longer writes them (a
// component writes its own: data-state, aria-pressed...)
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
        // A list keeps the choice of the viewer: its value is the one the template selects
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

// Writes `html` into `container`, keeping the nodes that stay
export function morph(container, html) {
  const template = container.ownerDocument.createElement('template');
  template.innerHTML = html;
  morphChildren(container, template.content, container.ownerDocument);
}

export function composeElement(definition) {
  return class DefinedComposition extends HTMLElement {

    connectedCallback() {
      if (!this.shadowRoot) {
        this.attachShadow({ mode: 'open' });
        this.shadowRoot.innerHTML = `<style>${BASE}\n${definition.compose.css || ''}</style><div class="bic-composed" part="content"></div>`;
        this.root = this.shadowRoot.querySelector('.bic-composed');
        this.dataset.state = 'loading';
        this.root.addEventListener('click', (event) => this.on_click(event));
        this.root.addEventListener('change', (event) => this.on_change_input(event));
        this.root.addEventListener('keydown', (event) => this.on_key(event));
      }
      this.stop_following?.();
      this.stop_following = followDashboard((dashboard) => {
        if (!this.isConnected) {
          return;
        }
        this.dashboard = dashboard;
        this.unsubscribe?.();
        this.unsubscribe = dashboard.subscribe((change) => {
          if (['view', 'filters', 'options', 'dateRange', 'variables'].includes(change.type)) {
            this.render();
          }
        });
        this.render();
      });
      this.stop_watching?.();
      this.stop_watching = watchAttributes(this, () => {
        this.capabilities_promise = undefined;
        this.render();
      });
    }

    disconnectedCallback() {
      this.stop_following?.();
      this.stop_watching?.();
      this.unsubscribe?.();
    }

    get language() {
      return languageOf(this);
    }

    // The capabilities of the engine, once per element: the names, labels and comparisons it declares
    capabilities() {
      this.capabilities_promise ||= this.dashboard.query({ mode: 'capabilities', filters: {}, date_range: null }, { key: `compose:${this.localName}:capabilities` })
        .then((answer) => answer?.capabilities || null).catch(() => null);
      return this.capabilities_promise;
    }

    context() {
      const filters = this.dashboard.filters;
      const attrs = written(this);
      return {
        attr: (name) => (Object.hasOwn(attrs, name) ? attrs[name] : null),
        view: filters.getView(),
        options: filters.getOptions(),
        filters: filters.getAll(),
        dateRange: filters.getDateRange(),
        lang: this.language,
        msg: (key, params) => msg(key, params, this.language),
        escape: escapeHtml,
        capabilities: () => this.capabilities(),
      };
    }

    // Once for the changes made together (a click that sets the view and a filter)
    render() {
      if (this.rendering || !this.dashboard) {
        return this.rendering;
      }
      this.rendering = new Promise((resolve) => queueMicrotask(resolve)).then(() => this.compose()).finally(() => {
        this.rendering = undefined;
      });
      return this.rendering;
    }

    async compose() {
      const token = (this.token || 0) + 1;
      this.token = token;
      try {
        const html = await definition.compose.template(written(this), this.context());
        if (token !== this.token) {
          return;
        }
        morph(this.root, html);
        this.dataset.state = 'ready';
      }
      catch (error) {
        if (token !== this.token) {
          return;
        }
        this.root.innerHTML = `<div class="bic-error" role="alert">${escapeHtml(error?.message || String(error))}</div>`;
        this.dataset.state = 'error';
      }
    }

    on_click(event) {
      const target = event.target.closest('button[data-set], a[data-set]');
      if (target && this.dashboard) {
        event.preventDefault();
        // data-set="dimension, sort": several values, the first set to data-to, the others removed
        target.dataset.set.split(',').map((name) => name.trim()).filter(Boolean).forEach((name, index) => {
          this.dashboard.filters.setView(name, index === 0 ? target.dataset.to ?? null : null);
        });
      }
    }

    on_change_input(event) {
      const target = event.target.closest('select[data-set]');
      if (target && this.dashboard) {
        this.dashboard.filters.setView(target.dataset.set, target.value || null);
      }
    }

    on_key(event) {
      if (event.key !== 'Escape' || !definition.escape || event.target.closest('select') || !this.dashboard) {
        return;
      }
      const values = definition.escape(written(this), this.dashboard.filters.getView()) || {};
      if (Object.keys(values).length) {
        event.preventDefault();
        for (const [name, value] of Object.entries(values)) {
          this.dashboard.filters.setView(name, value);
        }
      }
    }

  };
}

setLevelClass('compose', composeElement);
