// <leaderboard-table measure="revenue" by="country" compare="previous" limit="7">
//
// The declaration of a definition (src/registry.js) at the level html, its drawing src/components/leaderboard_table.js: the values of a dimension ranked by a measure, a bar behind each,
// its share of the total when the measure adds up, and its change against the period compared. A click on a value
// filters the page (src/selection.js): it goes in or out of the filter, Ctrl / Cmd + click keeps only it. Its own
// dimension's filter is left out of its query, so that it keeps showing every value, the selected ones checked and
// the others greyed; the selected values beyond the first rows are added under a rule. Pure module.
//
// - columns="orders, avg_order_value": other measures as columns (the table of a dimension).
// - sort-by="$sort|revenue desc": a click on a header sorts, writing the view value the attribute reads (src/view.js).
// - search="$search": a search box above, writing that view value; the engine answers the values that contain it.
// - sets="dimension": a click on the title writes the view value `dimension` with by (opens its detail).
// - tools: "Select all" and "Exclude" buttons above (src/selection.js).
//
// Inspired by the leaderboards of the Explore dashboards of Rill (https://www.rilldata.com), re-implemented here.
import { valueCompare as compareAttribute, dateColumn, format, limit, measure, measures, table, title, where } from '../attributes.js';
import { comparisonMethod, splitList } from '../query_spec.js';
import { LEADERBOARD_ROWS, TABLE_ROWS, previousSpec } from '../components/explorer_model.js';


// The comparison of the query: the one the engine computes (named measures), else with table the one asked
function methodOf(attrs, state) {
  try {
    return comparisonMethod(attrs.compare ?? null, state.options?.period_comparison_method);
  }
  catch {
    return null;
  }
}

const sizeOf = (attrs) => parseInt(attrs.limit, 10) || LEADERBOARD_ROWS;

export default {
  tag: 'leaderboard-table',
  level: 'html',
  manifest: {
    kind: 'table',
    summary: 'The values of a dimension ranked by a measure: a bar each, the share of the total, the change against the period compared. A click filters the page, Ctrl / Cmd + click keeps only that value.',
    example: '<leaderboard-table measure="revenue" by="country" compare="previous" limit="7"></leaderboard-table>',
    requires: [['measure'], ['by']],
    attributes: {
      table,
      measure,
      by: { type: 'dimension', description: 'The dimension ranked. Its own filter is left out of the query: every value stays, the selected ones checked.' },
      columns: { ...measures, description: 'Other measures as columns, after the change: columns="orders, avg_order_value".' },
      limit: { ...limit, description: 'The values shown (7); the selected values beyond them are added under a rule.' },
      compare: compareAttribute,
      'sort-by': { type: 'text', description: 'The order: sort-by="revenue desc" (the measure, biggest first). sort-by="$sort|revenue desc" makes the headers sort, writing the view value sort.' },
      search: { type: 'text', description: 'search="$search": a search box that writes the view value search; the engine answers the values that contain it.' },
      sets: { type: 'text', description: 'A view value the title writes with by when clicked: sets="dimension".' },
      tools: { type: 'boolean', description: 'Select all and Exclude buttons above the table.' },
      format,
      title,
      where,
      'date-column': dateColumn,
    },
  },

  query: {
    multi: true,
    check(attrs) {
      if (splitList(attrs.measure).length > 1) {
        throw Object.assign(new Error(`<leaderboard-table> ranks by one measure: measure="${splitList(attrs.measure)[0]}", and the others in columns="...".`), { code: 'several-measures' });
      }
    },
    // The measure first, then the columns; the order of sort-by on a column it shows, else the measure, biggest first
    sort(attrs) {
      return { sort_by: splitList(attrs.measure)[0] || null, sort_ascending: false };
    },
    spec(spec, attrs) {
      const columns = splitList(attrs.columns).filter((name) => !spec.measures.includes(name));
      const [by] = splitList(attrs.by);
      const search = (attrs.search || '').trim();
      // The search: a condition on its own dimension, answered by the engine
      const filters = search && by ? { ...(spec.filters || {}), [by]: { contains: search.slice(0, 256) } } : spec.filters;
      const sorted = ['delta', 'ratio', 'share'].includes(spec.sort_by) ? { sort_by: spec.measures[0], sort_ascending: false } : {};
      return { ...spec, measures: [...spec.measures, ...columns], filters, ...sorted, limit: attrs.columns ? TABLE_ROWS : sizeOf(attrs) + 1 };
    },
    // The total without the filter on by (the share of each value), the selected values (those beyond the first
    // rows are shown under a rule), and with table the same queries on the period compared
    extras(spec, attrs, state) {
      const [by] = splitList(attrs.by);
      const selected = [].concat(state.filters?.[by] ?? []).filter((value) => typeof value !== 'object');
      const others = omit(spec.filters || {}, by);
      const total = { ...spec, dimensions: spec.mode === 'table' ? [] : null, sort_by: null, limit: null, filters: spec.mode === 'table' || Object.keys(others).length ? others : null };
      const chosen = selected.length && !attrs.columns ? { ...spec, filters: { ...(spec.filters || {}), [by]: selected.length > 1 ? selected : selected[0] }, limit: null } : null;
      const method = spec.mode === 'table' ? methodOf(attrs, state) : null;
      return {
        total,
        selected: chosen,
        previous: previousSpec(spec, method),
        selected_previous: chosen ? previousSpec(chosen, method) : null,
        total_previous: previousSpec(total, method),
      };
    },
  },

  outputs: {
    verdicts: {
      email: 'pass', xlsx: 'pass', png: 'pass',
      teams: { simplified: 'is drawn as horizontal bars of its values in Teams, without its shares and changes' },
      slack: { simplified: 'is drawn as bars of its values in Slack, without its shares and changes' },
      google_chat: { simplified: 'is drawn as text bars in Google Chat' },
    },
    shape: 'horizontal-bars',
  },
};

function omit(object, key) {
  const { [key]: _, ...rest } = object || {};
  return rest;
}
