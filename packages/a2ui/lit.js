// The renderer side of the A2UI catalog of BI Components: one small element per component, which draws the tag
// of BI Components with the props the agent gave as its attributes. They are universal A2UI elements
// (A2uiLitElement of @a2ui/web_core): the Lit, React and Angular renderers of A2UI mount them as they are.
//
//   import { MessageProcessor } from '@a2ui/web_core';
//   import { biCatalog } from 'bi-components/a2ui/lit';
//
//   const catalog = biCatalog({
//     measures,                                             // the names the agent may use (as for a2uiCatalog)
//     source: { tag: 'source-api', url: '/api/queries', headers: () => ({ authorization: `Bearer ${token()}` }) },
//   });
//   const processor = new MessageProcessor([basicCatalog, catalog], undefined, { outboundListener: send, unifiedOutbound: true });
//
// `source` is the connection of the Dashboard component, which the agent never gives: a node of the JSON form
// (`<source-api>`, or `<source-table>` on a file), whose functions are set as properties (headers). Without it,
// the page has its own connection (a <source-api> of the application).
//
// Needs @a2ui/web_core, lit and zod, which the A2UI renderers already need. One connection per page: the
// components of every surface of the page ask the engine of the last Dashboard shown.
import { html, nothing } from 'lit';
import { html as staticHtml, unsafeStatic } from 'lit/static-html.js';
import { ref, createRef } from 'lit/directives/ref.js';
import { repeat } from 'lit/directives/repeat.js';
import { Catalog } from '@a2ui/web_core';
import { A2uiLitElement } from '@a2ui/web_core/universal';
import { a2uiCatalog, CATALOG_ID, PROTOCOL_VERSION, STATE_PATH } from './index.js';
import { DASHBOARD, SPAN_PROP, catalogComponents, propsToNode } from '../catalog_core.js';
import { loadComponents, watchDashboard } from '../core.js';

export { CATALOG_ID, STATE_PATH };

// The prefix of the tags of the elements: <bic-a2ui-bar-chart> holds <bar-chart>
export const TAG_PREFIX = 'bic-a2ui-';

const childKey = (child) => (typeof child === 'object' && child !== null ? `${child.basePath ?? ''}/${child.id}` : String(child));
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// The element of one component: its tag, with the props as attributes
class TagElement extends A2uiLitElement {
  inner = createRef();

  connectedCallback() {
    super.connectedCallback();
    loadComponents();
  }

  render() {
    const tag = unsafeStatic(this.constructor.tag);
    return staticHtml`<${tag} ${ref(this.inner)}></${tag}>`;
  }

  updated(changed) {
    super.updated(changed);
    const element = this.inner.value;
    const props = this.controller.props;
    if (!element || !props) {
      return;
    }
    const given = {};
    for (const [name, value] of Object.entries(props)) {
      if (typeof value !== 'function' && name !== 'accessibility') {
        given[name] = value;
      }
    }
    const span = given[SPAN_PROP];
    this.style.gridColumn = Number.isInteger(span) && span > 1 ? `span ${Math.min(span, 4)}` : '';
    const { node } = propsToNode(this.constructor.component, given);
    const { tag, class: _class, children, ...attributes } = node;
    const wanted = new Map(Object.entries(attributes).map(([name, value]) => [name, value === true ? '' : isObject(value) || Array.isArray(value) ? JSON.stringify(value) : String(value)]));
    // The id of the component, to find it in the page (tests, a script of the application)
    const id = this.node?.componentId ?? this.node?.id;
    if (id) {
      wanted.set('data-a2ui-id', id);
    }
    for (const { name } of Array.from(element.attributes)) {
      if (!wanted.has(name)) {
        element.removeAttribute(name);
      }
    }
    for (const [name, value] of wanted) {
      if (element.getAttribute(name) !== value) {
        element.setAttribute(name, value);
      }
    }
  }
}

// The Dashboard: the connection of the application, and the components the agent placed in it
let dashboards = 0;
function dashboardElement({ source, onChange }) {
  return class DashboardElement extends A2uiLitElement {
    holder = createRef();

    connectedCallback() {
      super.connectedCallback();
      loadComponents();
      // The viewer filters: the state goes to the data model, then the action of the agent, if any, is sent.
      // Only once the viewer acted in the Dashboard: the defaults of the filters, at start, are no news.
      const acted = () => { this.viewerActed = true; };
      this.addEventListener('pointerdown', acted, true);
      this.addEventListener('keydown', acted, true);
      this.stopWatching = watchDashboard(() => ({
        onChange: (state, change) => {
          const value = { filters: state.filters, dateRange: state.dateRange, options: state.options };
          const dataModel = (this.node?.context ?? this.context)?.dataContext?.dataModel;
          dataModel?.set(STATE_PATH, value);
          if (!this.viewerActed || !['filters', 'dateRange', 'options'].includes(change?.type)) {
            return;
          }
          onChange?.(value, { surfaceId: this.node?.context?.surfaceComponents?.surfaceId, componentId: this.node?.componentId });
          this.controller.props?.onFilterChange?.();
        },
      }));
    }

    disconnectedCallback() {
      super.disconnectedCallback();
      this.stopWatching?.();
    }

    firstUpdated() {
      if (!source || !this.holder.value) {
        return;
      }
      const { tag, children, ...rest } = source;
      const element = document.createElement(tag);
      for (const [name, value] of Object.entries(rest)) {
        if (typeof value === 'function' || (isObject(value) && name === 'headers')) {
          element[name] = value;
        }
        else if (value === true) {
          element.setAttribute(name, '');
        }
        else if (value !== false && value !== null && value !== undefined) {
          element.setAttribute(name, isObject(value) ? JSON.stringify(value) : String(value));
        }
      }
      if (Array.isArray(children)) {
        element.textContent = children.join('');
      }
      this.holder.value.append(element);
    }

    render() {
      const props = this.controller.props;
      if (!props) {
        return nothing;
      }
      const children = Array.isArray(props.children) ? props.children : [];
      const columns = Number.isInteger(props.columns) ? Math.min(Math.max(props.columns, 1), 4) : 1;
      return html`<div ${ref(this.holder)} hidden></div>${props.title ? html`<h2 class="bic-a2ui-title">${props.title}</h2>` : nothing}<div class="bic-a2ui-grid" style="display: grid; grid-template-columns: repeat(${columns}, minmax(0, 1fr)); gap: 1rem; align-items: start">${repeat(children, childKey, (child) => this.renderNode(child))}</div>`;
    }
  };
}

const elements = new Map();
function elementOf(component) {
  if (!elements.has(component.tag)) {
    elements.set(component.tag, class extends TagElement {
      static tag = component.tag;
      static component = component;
    });
  }
  return elements.get(component.tag);
}

// The catalog of the renderer: the components of a2uiCatalog (the same options: catalogId, measures,
// capabilities, dictionary), each with its element.
// - source: the connection of the Dashboard (see above). Without it, the page has its own.
// - onChange(state, { surfaceId, componentId }): the viewer changed a filter, the period or an option.
// - functions: the functions of the catalog (none by default; the basic catalog has its own).
export function biCatalog({ source, onChange, functions = [], ...options } = {}) {
  const document = a2uiCatalog(options);
  const loaded = Catalog.fromJson(document);
  const components = catalogComponents(options.manifest);
  const byName = new Map(components.map((component) => [component.name, component]));
  // A tag per catalog: each has its own connection
  dashboards += 1;
  const dashboardTag = `${TAG_PREFIX}dashboard${dashboards > 1 ? `-${dashboards}` : ''}`;
  const dashboard = dashboardElement({ source, onChange });
  const entries = Array.from(loaded.components.values()).map((api) => {
    const component = byName.get(api.name);
    const element = component ? elementOf(component) : dashboard;
    return {
      name: api.name,
      schema: api.schema,
      ...(api.allowedParents ? { allowedParents: api.allowedParents } : {}),
      tagName: component ? `${TAG_PREFIX}${component.tag}` : dashboardTag,
      element,
    };
  });
  return new Catalog(document.catalogId, PROTOCOL_VERSION, entries, functions, { instructions: document.instructions, title: document.title, description: document.description });
}

export { DASHBOARD };
