// BIComponents.define: the public API to write a component (src/registry.js, docs/reference/define.md).
//
// A definition becomes a custom element once the class of its type is known, each given by the module that holds it,
// so that a definition says what it draws and never how a component of the page works:
// - echarts: a chart of ECharts (chartElement, src/components/echarts.js): ECharts loaded with the query, its
//   theme, its resize, its click on a value of by, its states, download, print and text alternative.
// - element: HTML of its own (elementClass, src/components/element.js): its query, its states, the marks of its HTML,
//   a key figure, a value in a sentence, a composition of other tags, or a display another library built (update).
// This module imports those classes only, never a component: the components of the library are src/components/index.js.
import { TYPES, checkShapesWith, define, definitions, onDefine } from '../registry.js';
import { DATA_KEYS, oldShape } from '../definition_shape.js';
import { BASES, definitionOfClass, isComponentClass } from '../component_class.js';
import './echarts.js';
import './element.js';

// What the page refuses of a definition: an earlier shape, said with the new form, and a type it does not know. The
// rest of what is wrong is said by the validators, `bi-components manifest --components` and the tests
// (src/definition_check.js), where a model or its author reads it.
checkShapesWith((definition, _shared, options) => oldShape(definition, options) || (TYPES.includes(definition.type) ? null : `type is 'echarts' (render returns an ECharts option) or 'element' (render returns HTML), not ${JSON.stringify(definition.type)}.`));

// The block of JSON of a tag in the page: what a dashboard writes of a component it defines, which the validators read
// (src/definition_blocks.js), or null
function blockOf(tag) {
  for (const script of document.querySelectorAll('script[type="application/json"][data-bi-definition]')) {
    try {
      const block = JSON.parse(script.textContent);
      if (block?.tag === tag) {
        return block;
      }
    }
    catch {
      // Not JSON: the validator says so
    }
  }
  return null;
}

// BIComponents.define in a page: a definition whose tag has a block of JSON is that block (its data) and what define()
// gives (what draws it, the functions of query)
function defineInPage(given) {
  // PROTOTYPE: a class (src/component_class.js) is read into the same definition, its class kept
  const definition = isComponentClass(given) ? definitionOfClass(given) : given;
  const classForm = definition !== given;
  const block = definition && typeof definition === 'object' ? blockOf(definition.tag) : null;
  if (!block) {
    return define(definition);
  }
  const code = definition.query || {};
  const twice = [
    // (the type of a class is its base: the block may say it again, the same)
    ...DATA_KEYS.filter((key) => !['tag', 'query', ...(classForm && block.type === definition.type ? ['type'] : [])].includes(key) && definition[key] !== undefined && block[key] !== undefined),
    ...(block.query && typeof block.query === 'object' ? Object.keys(block.query).filter((key) => key in code).map((key) => `query.${key}`) : []),
  ];
  if (twice.length) {
    throw new TypeError(`BIComponents.define: <${definition.tag}> has ${twice.join(' and ')} in its <script type="application/json" data-bi-definition>: define() gives what draws it, not ${twice.join(' nor ')}.`);
  }
  const query = block.query === false ? false : definition.query === false ? false : { ...block.query, ...code };
  return define({ ...block, ...definition, query });
}

// A definition as it was written: what define() was given
const written = (definition) => definition.source;

// What an earlier version gave, said with what to write instead
const REMOVED = {
  Component: "BIComponents.Component was removed: define({ tag, type: 'element', summary, attributes, render(data, ctx) }) draws HTML, update(el, data, ctx) in place of render a display another library built (docs/reference/define.md).",
  attributes: "BIComponents.attributes was removed: a definition names the attributes of the library it takes, attributes: { measure: { required: true }, by: {} } (docs/reference/define.md).",
};

window.BIComponents = Object.assign(window.BIComponents || {}, {
  define: defineInPage,
  // PROTOTYPE: the bases of a component written as a class (src/component_class.js)
  ...BASES,
  // The components the page defined (BIComponents.define, a bundle of its own), as written, and a listener of those
  // defined later: the tabs of the outputs (bi-components-outputs.js, a bundle of its own) define them again
  definitions: () => definitions().filter((definition) => !definition.builtin).map(written),
  onDefine: (listener) => onDefine((definition) => !definition.builtin && listener(written(definition))),
  // The tags of the components of the library the page holds (all, or those of a bundle of its own)
  builtins: () => definitions().filter((definition) => definition.builtin).map((definition) => definition.tag),
});
for (const [name, message] of Object.entries(REMOVED)) {
  Object.defineProperty(window.BIComponents, name, { configurable: true, enumerable: false, get: () => {
    throw new TypeError(message);
  } });
}

// A file of components may run before the library: a resource of a sandboxed frame (embedDashboard runs them before
// bi-components.js), a script without defer. It writes
//   (window.BIComponentsReady ||= []).push(({ define }) => { define({ ... }); });
// The functions waiting run once every module of the library is there (the definitions of the library first, whose
// prefixes a page cannot take); those pushed later run at once. Each gets window.BIComponents.
function ready(callback) {
  try {
    if (typeof callback !== 'function') {
      throw new TypeError(`BIComponentsReady.push takes a function ({ define }) => ..., not ${typeof callback}.`);
    }
    callback(window.BIComponents);
  }
  catch (error) {
    console.error(error);
  }
}
const waiting = Array.isArray(window.BIComponentsReady) ? window.BIComponentsReady : [];
window.BIComponentsReady = { push: (...callbacks) => callbacks.forEach(ready) };
queueMicrotask(() => waiting.forEach(ready));
