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
// - It lives in the page state next to the options (src/dashboard.js), in the address as v.<name>=<value> with
//   <url-state> (src/url_state.js), and crosses a sandboxed frame in the messages that carry the options
//   (FILTER_SET, STATE_SYNC). It never goes into a query: only what it changes in the attributes does.
//
// Pure module: the components, the validator and the outputs read it.

const REFERENCE = /^\$([A-Za-z_]\w{0,99})(?:\|([\s\S]*))?$/;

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
