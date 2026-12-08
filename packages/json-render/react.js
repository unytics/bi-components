// The React side of the json-render catalog of BI Components: the registry maps each element of a spec to the
// React wrapper of its tag (bi-components/react). React 19, as json-render needs.
//
//   import { Renderer, JSONUIProvider } from '@json-render/react';
//   import { biCatalog, biRegistry } from 'bi-components/json-render/react';
//
//   const catalog = biCatalog({ measures });                 // defineCatalog with the components of BI Components
//   const { registry } = biRegistry(catalog, { source: { tag: 'source-api', url: '/api/queries' } });
//   <JSONUIProvider registry={registry}><Renderer spec={spec} registry={registry} /></JSONUIProvider>
//
// `source` is the connection of the Dashboard element, which the agent never gives: a node of the JSON form
// (<source-api>, its headers a function; or <source-table> on a file). Without it, the page has its own.
// To mix with other components (shadcn...), spread biComponents() in your catalog and biRegistryComponents()
// in your registry. No JSX here: this file runs as it is, with no build.
import { createElement, useEffect, useRef } from 'react';
import { defineCatalog } from '@json-render/core';
import { defineRegistry, useStateStore } from '@json-render/react';
import { schema } from '@json-render/react/schema';
import * as wrappers from '../react/index.js';
import { biComponents, STATE_PATH } from './index.js';
import { DASHBOARD, SPAN_PROP, catalogComponents, propsToNode } from '../catalog_core.js';
import { watchDashboard } from '../core.js';

export { STATE_PATH };

// defineCatalog(schema of @json-render/react, the components of BI Components and `components` of your own)
export function biCatalog({ components = {}, actions, ...options } = {}) {
  return defineCatalog(schema, { components: { ...biComponents(options), ...components }, ...(actions ? { actions } : {}) });
}

// The props of an element -> the props of its wrapper: the attributes of its tag
function element(component) {
  const Wrapper = wrappers[component.name];
  function Element({ props }) {
    const { node } = propsToNode(component, props);
    const { tag, class: _class, children, ...attributes } = node;
    const span = props?.[SPAN_PROP];
    // min-width 0: a cell of the grid of the Dashboard, never wider than its column (a key figure keeps 8em
    // otherwise in WebKit, and three of them on a phone run into each other)
    return createElement(Wrapper, { ...attributes, style: { minWidth: 0, ...(Number.isInteger(span) && span > 1 ? { gridColumn: `span ${Math.min(span, 4)}` } : {}) } });
  }
  Element.displayName = `Bi${component.name}`;
  return Element;
}

function sourceElement(source) {
  if (!source) {
    return null;
  }
  const { tag, children, ...props } = source;
  if (tag === 'source-api') {
    return createElement(wrappers.SourceApi, props);
  }
  if (tag === 'source-cube') {
    return createElement(wrappers.SourceCube, props);
  }
  if (tag === 'source-supabase') {
    return createElement(wrappers.SourceSupabase, props);
  }
  if (tag === 'source-table') {
    return createElement(wrappers.SourceTable, props);
  }
  return createElement(tag, props, children?.join(''));
}

// A hook that never throws: the state store of json-render, when the spec is rendered inside a provider
function useStoreIfAny() {
  try {
    return useStateStore();
  }
  catch {
    return null;
  }
}

function dashboard({ source, onChange }) {
  return function Dashboard({ props, children, emit }) {
    const store = useStoreIfAny();
    const latest = useRef({});
    latest.current = { store, emit };
    const acted = useRef(false);
    useEffect(() => watchDashboard(() => ({
      onChange: (state, change) => {
        const value = { filters: state.filters, dateRange: state.dateRange, options: state.options };
        latest.current.store?.set(STATE_PATH, value);
        // Once the viewer acted in the Dashboard: the defaults of the filters, at start, are no news
        if (acted.current && ['filters', 'dateRange', 'options'].includes(change?.type)) {
          onChange?.(value);
          latest.current.emit?.('filterChange');
        }
      },
    })), []);
    const columns = Number.isInteger(props?.columns) ? Math.min(Math.max(props.columns, 1), 4) : 1;
    const markActed = () => { acted.current = true; };
    return createElement('div', { className: 'bic-json-render-dashboard', onPointerDownCapture: markActed, onKeyDownCapture: markActed },
      createElement(wrappers.Dashboard, null, sourceElement(source)),
      props?.title ? createElement('h2', { className: 'bic-json-render-title' }, props.title) : null,
      createElement('div', { style: { display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: '1rem', alignItems: 'start' } }, children));
  };
}

// The components of the registry: { Dashboard, BarChart, ... } -> render functions of defineRegistry
// - source: the connection of the Dashboard (see above)
// - onChange(state): the viewer changed a filter, the period or an option
export function biRegistryComponents({ source, onChange, manifest } = {}) {
  const components = { [DASHBOARD]: dashboard({ source, onChange }) };
  for (const component of catalogComponents(manifest)) {
    components[component.name] = element(component);
  }
  return components;
}

// defineRegistry(catalog, the components of BI Components and `components` of your own): { registry, ... }
export function biRegistry(catalog, { components = {}, actions, ...options } = {}) {
  return defineRegistry(catalog, { components: { ...biRegistryComponents(options), ...components }, ...(actions ? { actions } : {}) });
}
