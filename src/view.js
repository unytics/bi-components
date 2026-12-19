// The view of a page: named values the viewer chooses by clicking, that components read in their attributes.
//
//   <score-card measure="revenue" sets="measure"></score-card>          a click sets the view value `measure`
//   <score-card measure="orders" sets="measure"></score-card>
//   <line-chart measure="$measure|revenue" time="$grain|week"></line-chart>   reads it, `revenue` until then
//
// - An attribute whose whole value is `$name` reads the value `name` of the view; `$name|text` reads `text` while
//   the view has none. A value of the view that is empty ("") removes the attribute: compare="$compare|previous"
//   with the view value compare="" draws no comparison. `$$` starts a value that is a plain `$`: title="$$100 club".
// - Who writes: <option-filter variable="name">, a component with sets="name" (a click on a <score-card> writes
//   its measure, on the title of a <leaderboard-table> its dimension), the data-set buttons of a composed component
//   (src/components/compose_element.js), or a script: dashboard.filters.setView(name, value).
// - A composed component (level compose of src/registry.js) has view values of its own: the names its template
//   reads and writes are kept as `<scope>.<name>`, its scope being its id, else its tag (measures-explorer, then
//   measures-explorer-2...), so that two explorers of one page do not share their `measure`. See scopeHtml.
// - It lives in the page state next to the options (src/dashboard.js), in the address as v.<name>=<value> with
//   <url-state> (src/url_state.js), and crosses a sandboxed frame in the messages that carry the options
//   (FILTER_SET, STATE_SYNC). It never goes into a query: only what it changes in the attributes does.
//
// Pure module: the components, the validator and the outputs read it.

// A name of the view: `measure`, or `<scope>.measure` for the values of a composed component
const NAME = '(?:[A-Za-z_][\\w-]{0,63}\\.)?[A-Za-z_]\\w{0,99}';
const REFERENCE = new RegExp(`^\\$(${NAME})(?:\\|([\\s\\S]*))?$`);
const VIEW_NAME = new RegExp(`^${NAME}$`);
// The scope of a composed component: its id, as written
export const SCOPE = /^[A-Za-z_][\w-]{0,63}$/;

// Is this the name of a value of the view? (the address and a Host keep only those)
export const isViewName = (name) => typeof name === 'string' && VIEW_NAME.test(name);

// '$measure|revenue' -> { name: 'measure', fallback: 'revenue' }; '$measure' -> { name, fallback: null }; else null
export function viewReference(value) {
  if (typeof value !== 'string' || value.startsWith('$$')) {
    return null;
  }
  const match = REFERENCE.exec(value.trim());
  return match ? { name: match[1], fallback: match[2] === undefined ? null : match[2].trim() } : null;
}

// The value an attribute is read with: null when absent (no value in the view and no fallback, or an empty one)
export function resolveValue(value, view = {}) {
  if (typeof value === 'string' && value.startsWith('$$')) {
    return value.slice(1);
  }
  const reference = viewReference(value);
  if (!reference) {
    return value;
  }
  const own = Object.hasOwn(view || {}, reference.name) ? view[reference.name] : undefined;
  if (own === undefined || own === null) {
    return reference.fallback;
  }
  return own === '' ? null : String(own);
}

// { name: value as written } -> { name: value as read }, the attributes that resolve to nothing left out
export function resolveAttributes(attrs = {}, view = {}) {
  const resolved = {};
  for (const [name, value] of Object.entries(attrs)) {
    const read = resolveValue(value, view);
    if (read !== null && read !== undefined) {
      resolved[name] = read;
    }
  }
  return resolved;
}

// Does one of these attributes read the view? (a change of the view draws again only those components)
export const readsView = (attrs = {}) => Object.values(attrs).some((value) => viewReference(value) !== null);

// The names of the view the attributes read
export const viewNames = (attrs = {}) => Object.values(attrs).map(viewReference).filter(Boolean).map((one) => one.name);

// ---- The view values of a composed component ----

// 'measure' in the scope 'sales' -> 'sales.measure'; a name that already has a scope is kept as written
export const scopedName = (scope, name) => (!scope || name.includes('.') ? name : `${scope}.${name}`);

// The values of one scope, without it: { 'sales.measure': 'orders', compare: 'yoy' } -> { measure: 'orders' }
export function ownView(view = {}, scope) {
  if (!scope) {
    return { ...view };
  }
  const start = `${scope}.`;
  return Object.fromEntries(Object.entries(view || {}).filter(([name]) => name.startsWith(start)).map(([name, value]) => [name.slice(start.length), value]));
}

// The elements of the HTML of a template (a DocumentFragment), their view names put in the scope: the attributes
// that read the view ($measure|revenue), data-set="dimension, sort", sets="measure" and <option-filter variable>.
export function scopeElements(root, scope) {
  if (!scope) {
    return;
  }
  for (const element of root.querySelectorAll('*')) {
    for (const { name, value } of Array.from(element.attributes)) {
      const reference = viewReference(value);
      if (reference && !reference.name.includes('.')) {
        element.setAttribute(name, `$${scopedName(scope, reference.name)}${reference.fallback === null ? '' : `|${reference.fallback}`}`);
      }
      else if (name === 'data-set' || name === 'sets' || (name === 'variable' && element.localName === 'option-filter')) {
        element.setAttribute(name, value.split(',').map((one) => one.trim()).filter(Boolean).map((one) => scopedName(scope, one)).join(', '));
      }
    }
  }
}
