import {
  CATALOG_ID,
  PROTOCOL_VERSION,
  STATE_PATH,
  a2uiCatalog
} from "./host-KIMWHJXK.js";
import {
  DASHBOARD,
  SPAN_PROP,
  catalogComponents,
  propsToNode
} from "./host-JLRNSXQ2.js";
import "./host-HCQLGA4G.js";
import "./host-ZFPK7RSZ.js";
import "./host-QNYXL4O2.js";
import {
  __publicField
} from "./host-E5UH7JOA.js";

// packages/a2ui/lit.js
import { html, nothing } from "lit";
import { html as staticHtml, unsafeStatic } from "lit/static-html.js";
import { ref, createRef } from "lit/directives/ref.js";
import { repeat } from "lit/directives/repeat.js";
import { Catalog } from "@a2ui/web_core";
import { A2uiLitElement } from "@a2ui/web_core/universal";
import { loadComponents, watchDashboard } from "../../packages/core.js";
var TAG_PREFIX = "bic-a2ui-";
var childKey = (child) => typeof child === "object" && child !== null ? `${child.basePath ?? ""}/${child.id}` : String(child);
var isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
var TagElement = class extends A2uiLitElement {
  constructor() {
    super(...arguments);
    __publicField(this, "inner", createRef());
  }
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
      if (typeof value !== "function" && name !== "accessibility") {
        given[name] = value;
      }
    }
    const span = given[SPAN_PROP];
    this.style.gridColumn = Number.isInteger(span) && span > 1 ? `span ${Math.min(span, 4)}` : "";
    const { node } = propsToNode(this.constructor.component, given);
    const { tag, class: _class, children, ...attributes } = node;
    const wanted = new Map(Object.entries(attributes).map(([name, value]) => [name, value === true ? "" : isObject(value) || Array.isArray(value) ? JSON.stringify(value) : String(value)]));
    const id = this.node?.componentId ?? this.node?.id;
    if (id) {
      wanted.set("data-a2ui-id", id);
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
};
var dashboards = 0;
function dashboardElement({ source, onChange }) {
  return class DashboardElement extends A2uiLitElement {
    constructor() {
      super(...arguments);
      __publicField(this, "holder", createRef());
    }
    connectedCallback() {
      super.connectedCallback();
      loadComponents();
      const acted = () => {
        this.viewerActed = true;
      };
      this.addEventListener("pointerdown", acted, true);
      this.addEventListener("keydown", acted, true);
      this.stopWatching = watchDashboard(() => ({
        onChange: (state, change) => {
          const value = { filters: state.filters, dateRange: state.dateRange, options: state.options };
          const dataModel = (this.node?.context ?? this.context)?.dataContext?.dataModel;
          dataModel?.set(STATE_PATH, value);
          if (!this.viewerActed || !["filters", "dateRange", "options"].includes(change?.type)) {
            return;
          }
          onChange?.(value, { surfaceId: this.node?.context?.surfaceComponents?.surfaceId, componentId: this.node?.componentId });
          this.controller.props?.onFilterChange?.();
        }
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
        if (typeof value === "function" || isObject(value) && name === "headers") {
          element[name] = value;
        } else if (value === true) {
          element.setAttribute(name, "");
        } else if (value !== false && value !== null && value !== void 0) {
          element.setAttribute(name, isObject(value) ? JSON.stringify(value) : String(value));
        }
      }
      if (Array.isArray(children)) {
        element.textContent = children.join("");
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
var elements = /* @__PURE__ */ new Map();
function elementOf(component) {
  var _a;
  if (!elements.has(component.tag)) {
    elements.set(component.tag, (_a = class extends TagElement {
    }, __publicField(_a, "tag", component.tag), __publicField(_a, "component", component), _a));
  }
  return elements.get(component.tag);
}
function biCatalog({ source, onChange, functions = [], ...options } = {}) {
  const document2 = a2uiCatalog(options);
  const loaded = Catalog.fromJson(document2);
  const components = catalogComponents(options.manifest);
  const byName = new Map(components.map((component) => [component.name, component]));
  dashboards += 1;
  const dashboardTag = `${TAG_PREFIX}dashboard${dashboards > 1 ? `-${dashboards}` : ""}`;
  const dashboard = dashboardElement({ source, onChange });
  const entries = Array.from(loaded.components.values()).map((api) => {
    const component = byName.get(api.name);
    const element = component ? elementOf(component) : dashboard;
    return {
      name: api.name,
      schema: api.schema,
      ...api.allowedParents ? { allowedParents: api.allowedParents } : {},
      tagName: component ? `${TAG_PREFIX}${component.tag}` : dashboardTag,
      element
    };
  });
  return new Catalog(document2.catalogId, PROTOCOL_VERSION, entries, functions, { instructions: document2.instructions, title: document2.title, description: document2.description });
}
export {
  CATALOG_ID,
  DASHBOARD,
  STATE_PATH,
  TAG_PREFIX,
  biCatalog
};
