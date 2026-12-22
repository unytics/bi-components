// What window.dashboard reads, and the query it sends. One code for window.dashboard (src/dashboard.js) and for the
// `dashboard` of a dashboard script on a server (src/outputs/dashboard_script_linkedom.js): the same names, the same
// answers. Pure module.
import { formatOf, labelOf } from './answer.js';
import { CONTRACT } from './capabilities.js';

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// The query of a script, whole. It can omit `filters` / `date_range`: the current selection is used. Every query says the
// contract of this library, unless the script names one itself: the engine refuses one it does not answer.
export function wholeQuery(spec, state) {
  return {
    ...spec,
    contract: Object.hasOwn(spec, 'contract') ? spec.contract : CONTRACT,
    mode: spec.mode || (spec.table ? 'table' : 'semantic'),
    filters: spec.filters === undefined ? clone(state.filters || {}) : spec.filters,
    date_range: spec.date_range === undefined ? clone(state.dateRange ?? null) : spec.date_range,
  };
}

// state(): { filters, dateRange, options, view, variables }; formatText(value, format): the text of a value (formatValue of
// format.js, in the locale of the page)
export function dashboardReaders({ state, formatText }) {
  return {
    // 'eur', 'pct' (a ratio: 0.5 is 50%), 'int', '#,##0.0'...
    format: (value, format) => String(formatText(value, format ?? undefined)),
    // A text made safe in HTML
    escape: (text) => String(text ?? '').replace(/[&<>"']/g, (char) => ENTITIES[char]),
    // The displayed name and the format of a column of an answer: a script reads them here, never the structure of the answer
    labelOf,
    formatOf,
    filters: {
      get: (dimension) => clone(state().filters?.[dimension]),
      getAll: () => clone(state().filters || {}),
      getDateRange: () => clone(state().dateRange ?? null),
      getOptions: () => clone(state().options || {}),
      getView: () => clone(state().view || {}),
    },
    get variables() {
      return Object.freeze(clone(state().variables || {}));
    },
  };
}
