import {
  STATE_PATH,
  biComponents
} from "./host-3QFCC5MP.js";
import {
  DASHBOARD,
  SPAN_PROP,
  catalogComponents,
  propsToNode
} from "./host-5GIENBCU.js";
import "./host-SHAWJBLP.js";
import "./host-MT3JZBXY.js";
import "./host-RYGRQSZO.js";
import "./host-IE6K6DCB.js";

// packages/json-render/react.js
import { createElement, useEffect, useRef } from "react";
import { defineCatalog } from "@json-render/core";
import { defineRegistry, useStateStore } from "@json-render/react";
import { schema } from "@json-render/react/schema";
import * as wrappers from "../../packages/react/index.js";
import { watchDashboard } from "../../packages/core.js";
function biCatalog({ components = {}, actions, ...options } = {}) {
  return defineCatalog(schema, { components: { ...biComponents(options), ...components }, ...actions ? { actions } : {} });
}
function element(component) {
  const Wrapper = wrappers[component.name];
  function Element({ props }) {
    const { node } = propsToNode(component, props);
    const { tag, class: _class, children, ...attributes } = node;
    const span = props?.[SPAN_PROP];
    return createElement(Wrapper, { ...attributes, style: { minWidth: 0, ...Number.isInteger(span) && span > 1 ? { gridColumn: `span ${Math.min(span, 4)}` } : {} } });
  }
  Element.displayName = `Bi${component.name}`;
  return Element;
}
function sourceElement(source) {
  if (!source) {
    return null;
  }
  const { tag, children, ...props } = source;
  if (tag === "source-api") {
    return createElement(wrappers.SourceApi, props);
  }
  if (tag === "source-cube") {
    return createElement(wrappers.SourceCube, props);
  }
  if (tag === "source-supabase") {
    return createElement(wrappers.SourceSupabase, props);
  }
  if (tag === "source-table") {
    return createElement(wrappers.SourceTable, props);
  }
  return createElement(tag, props, children?.join(""));
}
function useStoreIfAny() {
  try {
    return useStateStore();
  } catch {
    return null;
  }
}
function dashboard({ source, onChange }) {
  return function Dashboard2({ props, children, emit }) {
    const store = useStoreIfAny();
    const latest = useRef({});
    latest.current = { store, emit };
    const acted = useRef(false);
    useEffect(() => watchDashboard(() => ({
      onChange: (state, change) => {
        const value = { filters: state.filters, dateRange: state.dateRange, options: state.options };
        latest.current.store?.set(STATE_PATH, value);
        if (acted.current && ["filters", "dateRange", "options"].includes(change?.type)) {
          onChange?.(value);
          latest.current.emit?.("filterChange");
        }
      }
    })), []);
    const columns = Number.isInteger(props?.columns) ? Math.min(Math.max(props.columns, 1), 4) : 1;
    const markActed = () => {
      acted.current = true;
    };
    return createElement(
      "div",
      { className: "bic-json-render-dashboard", onPointerDownCapture: markActed, onKeyDownCapture: markActed },
      createElement(wrappers.Dashboard, null, sourceElement(source)),
      props?.title ? createElement("h2", { className: "bic-json-render-title" }, props.title) : null,
      createElement("div", { style: { display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: "1rem", alignItems: "start" } }, children)
    );
  };
}
function biRegistryComponents({ source, onChange, manifest } = {}) {
  const components = { [DASHBOARD]: dashboard({ source, onChange }) };
  for (const component of catalogComponents(manifest)) {
    components[component.name] = element(component);
  }
  return components;
}
function biRegistry(catalog, { components = {}, actions, ...options } = {}) {
  return defineRegistry(catalog, { components: { ...biRegistryComponents(options), ...components }, ...actions ? { actions } : {} });
}
export {
  STATE_PATH,
  biCatalog,
  biRegistry,
  biRegistryComponents
};
