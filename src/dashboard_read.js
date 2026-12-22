// What window.dashboard reads: the rows a component shows, a value as the components write it, the selection. One code for
// window.dashboard (src/dashboard.js) and for the `dashboard` of the dashboard script on a server (src/dashboard_script_server.js):
// the same names, the same answers. Pure module.
import { formatOf, labelOf } from './answer.js';

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// state(): { filters, dateRange, options, view, variables }; answerOf(id): the answer a component shows, or null;
// formatText(value, format): the text of a value (formatValue of format.js, in the locale of the page)
export function dashboardReaders({ state, answerOf, formatText }) {
  const shown = (id) => {
    const answer = answerOf(String(id));
    if (!answer) {
      throw new Error(`dashboard: no answer of a component with id="${id}". Write the id of a chart, a table or a key figure of the page, once it is ready.`);
    }
    return answer;
  };
  const answerFor = (answer) => (typeof answer === 'string' ? shown(answer) : answer);
  return {
    // The rows of the component with this id, in the order of its answer: copies
    rows: (id) => (shown(id).rows || []).map((row) => ({ ...row })),
    // 'eur', 'pct' (a ratio: 0.5 is 50%), 'int', '#,##0.0'...
    format: (value, format) => String(formatText(value, format ?? undefined)),
    // A text made safe in HTML
    escape: (text) => String(text ?? '').replace(/[&<>"']/g, (char) => ENTITIES[char]),
    // The displayed name and the format of a column of an answer, or of the answer of the component with this id
    labelOf: (answer, name) => labelOf(answerFor(answer), name),
    formatOf: (answer, name) => formatOf(answerFor(answer), name),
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
