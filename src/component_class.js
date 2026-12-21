// PROTOTYPE (branch claude/proto-classes, docs/proto/classes-vs-objects.md): a component written as a class, next to
// the object of define. Not released.
//
//   class AcmeGauge extends BIComponents.EChartsElement {
//     static tag = 'acme-gauge';
//     static summary = 'A measure against its maximum, as a gauge.';
//     static attributes = { measure: { required: true }, max: { type: 'integer', default: 100, description: '...' } };
//     static render({ value, attrs }) {
//       return { series: [{ type: 'gauge', max: attrs.max, data: [{ value }] }] };
//     }
//   }
//   BIComponents.define(AcmeGauge);
//
// The class IS the custom element of the page (customElements.get('acme-gauge') === AcmeGauge). Its static fields are
// the data and the drawing of the object form, read by definitionOfClass into the same definition: the registry, the
// manifest, the validators and the outputs see no difference. Hooks with state of their own are instance methods:
// update(el, data, ctx) and unmount(el) of an Element (a map of Leaflet kept in a #private field).
//
// This module needs no DOM: in Node (the validators, the manifest, the outputs, `--components`) and in the bundles
// without drawing (the Host), the three bases are empty classes over HTMLElement, or over an empty class where there
// is none, so that `class X extends EChartsElement` evaluates anywhere. In a page, the module of each type gives the
// base its real parent (adoptParent: src/components/echarts.js, element.js), before any element is made.

import { readClassesWith } from './registry.js';

// The definition of a class (its entry in the registry), on the class: read by the classes of the types
export const DEFINITION = Symbol('definition');
// The type of a base (echarts, element), and whether it is a key figure (kind value)
const TYPE = Symbol('type');

const Root = typeof HTMLElement === 'undefined' ? class {} : class extends HTMLElement {};

// A base: an element made by `new` (or by the parser) before BIComponents.define(Class) says so
const base = (type, extra = {}) => {
  const Base = class extends Root {
    constructor() {
      super();
      if (!this.constructor[DEFINITION]) {
        throw new TypeError(`<${this.localName || type}>: a component class is registered with BIComponents.define(${this.constructor.name || 'Class'}), which tells the library its tag, attributes and drawing; customElements.define alone does not.`);
      }
    }
  };
  Object.defineProperty(Base, TYPE, { value: { type, ...extra } });
  return Base;
};

// The public bases. Names chosen for the prototype: EChartsElement (static render returns an ECharts option), Element
// (static render returns HTML, or update(el, data, ctx) keeps a display), ValueElement (an Element of one measure that
// gets value, text, comparison and trend: a key figure)
export const EChartsElement = base('echarts');
export const Element = base('element');
export const ValueElement = base('element', { kind: 'value' });
export const BASES = { EChartsElement, Element, ValueElement };

// The real parent of a base, given by the module of its type in a page: the class of the library that draws it. The
// base keeps its identity (classes written before or after extend the same object); only what it inherits changes.
export function adoptParent(Base, Parent) {
  Object.setPrototypeOf(Base.prototype, Parent.prototype);
  Object.setPrototypeOf(Base, Parent);
  PARENTS.set(Base, Parent);
}
const PARENTS = new Map();

// Is it a component class: a class that extends one of the bases
export function isComponentClass(value) {
  return typeof value === 'function' && Boolean(baseOf(value));
}

function baseOf(Class) {
  for (let one = Class; one && one !== Function.prototype; one = Object.getPrototypeOf(one)) {
    if (Object.values(BASES).includes(one)) {
      return one;
    }
  }
  return null;
}

// What a class gives as static fields, as the object form writes them
const STATIC_KEYS = ['tag', 'kind', 'summary', 'example', 'attributes', 'check', 'query', 'uses', 'scope', 'describe', 'outputs', 'render', 'click', 'maps', 'css', 'actions', 'escape', 'title', 'empty'];
// What a class gives as methods of its elements (state of their own)
const INSTANCE_HOOKS = ['update', 'unmount'];
export const CLASS_HOOKS = { static: STATIC_KEYS, instance: INSTANCE_HOOKS };

// The members of the parent of a base an element of the page runs (its internals), which a class must not write over:
// what is not a hook of the list above is internal. Known in a page only (the parent is adopted there).
function internalNames(Base) {
  const names = new Set();
  for (let proto = PARENTS.get(Base)?.prototype; proto && proto !== Object.prototype && (typeof HTMLElement === 'undefined' || proto !== HTMLElement.prototype); proto = Object.getPrototypeOf(proto)) {
    Object.getOwnPropertyNames(proto).forEach((name) => names.add(name));
  }
  names.delete('constructor');
  return names;
}

// The names a class (and the classes of the company between it and the base) writes on its elements
function ownNames(Class, Base) {
  const names = [];
  for (let proto = Class.prototype; proto && proto !== Base.prototype; proto = Object.getPrototypeOf(proto)) {
    names.push(...Object.getOwnPropertyNames(proto).filter((name) => name !== 'constructor'));
  }
  return names;
}

// The public members a class inherits from its base in this realm (the measure of the docs: how much a subclass sees)
export function inheritedSurface(Base) {
  return [...internalNames(Base)].filter((name) => !name.startsWith('#'));
}

const refuse = (message) => new TypeError(`BIComponents.define: ${message}`);

// A class -> the definition define takes (its data and its drawing), with the class under CLASS: the element of the page
export const CLASS = Symbol('class');
export function definitionOfClass(Class) {
  const Base = baseOf(Class);
  if (!Base) {
    throw refuse(`${Class?.name || 'a class'} does not extend BIComponents.EChartsElement, Element or ValueElement.`);
  }
  const { type, kind } = Base[TYPE];
  const tag = Class.tag;
  // What the class writes over the internals of its base (a page only: elsewhere the base has no parent)
  const internal = internalNames(Base);
  const clash = ownNames(Class, Base).filter((name) => internal.has(name) && !INSTANCE_HOOKS.includes(name));
  if (clash.length) {
    throw refuse(`<${tag}>: ${clash.map((name) => `${name}`).join(', ')} ${clash.length > 1 ? 'are members' : 'is a member'} of the base class, which the library runs: a class writes its hooks (static ${STATIC_KEYS.filter((one) => one !== 'tag').slice(0, 3).join(', ')}..., ${INSTANCE_HOOKS.join(', ')}) and names the rest of its own as #private fields.`);
  }
  if (typeof Class.prototype.render === 'function' && Class.prototype.render !== PARENTS.get(Base)?.prototype.render) {
    throw refuse(`<${tag}>: render is static (static render(data, ctx)): the outputs call it without an element.`);
  }
  const definition = { type };
  for (const key of STATIC_KEYS) {
    if (Class[key] !== undefined && !(key === 'render' && Class[key] === Base.render)) {
      // (a static function keeps its class as this: static render may call static helpers of its own)
      definition[key] = typeof Class[key] === 'function' ? Class[key].bind(Class) : Class[key];
    }
  }
  if (kind && definition.kind === undefined) {
    definition.kind = kind;
  }
  for (const key of INSTANCE_HOOKS) {
    const method = Class.prototype[key];
    if (typeof method === 'function' && method !== PARENTS.get(Base)?.prototype[key]) {
      // (called on the element, src/components/element.js: this is the element)
      definition[key] = method;
    }
  }
  if (type === 'echarts' && (definition.update || definition.unmount)) {
    throw refuse(`<${tag}>: update and unmount are hooks of an Element; an EChartsElement returns its option from static render.`);
  }
  definition[CLASS] = Class;
  return definition;
}

// The class of an entry of the registry, if written as a class
export const classOf = (definition) => definition?.[CLASS] || null;

// The registry reads classes once this module is loaded (src/registry.js): a class is read into its definition, and
// is the element of its entry, which it learns (DEFINITION: the classes of the types read it there)
readClassesWith({
  read: (given) => (isComponentClass(given) ? definitionOfClass(given) : given),
  element(entry) {
    const written = classOf(entry);
    if (written && !Object.hasOwn(written, DEFINITION)) {
      Object.defineProperty(written, DEFINITION, { value: entry });
    }
    return written;
  },
});
