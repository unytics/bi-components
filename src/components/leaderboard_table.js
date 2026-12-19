// <leaderboard-table measure="revenue" by="country" compare="previous" limit="7">
//
// A definition (src/registry.js) at the level html: the values of a dimension ranked by a measure, a bar behind each,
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
import { comparisonNote } from '../answer.js';
import { barWidths, change, LEADERBOARD_ROWS, leaderboardRows, TABLE_ROWS, looksAdditive, mergePrevious, previousOf, previousSpec, sortRows } from './explorer_model.js';

const ICONS = {
  check: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8.5 3.2 3L13 4.5"/></svg>',
  cross: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
};
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

const CSS = `
  :host { display: block; container-type: inline-size; --lb-tint: color-mix(in srgb, var(--bic-primary, #0e7490) 13%, transparent);
    --lb-tint-strong: color-mix(in srgb, var(--bic-primary, #0e7490) 26%, transparent);
    --lb-rule: var(--bic-border, color-mix(in srgb, currentColor 15%, transparent)); }
  svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  button, input { font: inherit; color: inherit; }
  button:focus-visible, input:focus-visible, tr:focus-visible { outline: 2px solid var(--bic-primary, #0e7490); outline-offset: -2px; }
  .lb-tools { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem .75rem; margin-bottom: .75rem; }
  .lb-search { min-height: 2.25rem; padding: 0 .6rem; font-size: 1rem; border: 1px solid var(--lb-rule); border-radius: var(--bic-radius, .25rem); background: var(--bic-bg, Canvas); width: 12rem; max-width: 100%; }
  .lb-button { min-height: 2.25rem; padding: 0 .75rem; border: 1px solid var(--lb-rule); border-radius: var(--bic-radius, .25rem); background: var(--bic-bg, Canvas); cursor: pointer; }
  .lb-button[aria-pressed="true"] { background: color-mix(in srgb, var(--bic-error, #c62a1f) 12%, transparent); border-color: var(--bic-error, #c62a1f); color: var(--bic-error, #c62a1f); }
  .lb-scroll { overflow: auto; max-height: 36rem; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: .875em; }
  table.lb-wide { table-layout: auto; }
  th { font-weight: 600; text-align: left; padding: 0 .35rem .35rem; border-bottom: 1px solid var(--lb-rule); white-space: nowrap; background: var(--bic-bg, Canvas); position: sticky; top: 0; z-index: 1; }
  td { padding: 0 .35rem; height: 1.9rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lb-gutter { width: 1.5rem; padding: 0; text-align: center; }
  .lb-gutter svg { width: 1em; height: 1em; vertical-align: middle; }
  .lb-num { text-align: right; font-variant-numeric: tabular-nums; }
  .lb-value { width: 4.75rem; } .lb-share { width: 3.25rem; } .lb-change { width: 4.75rem; } .lb-ratio { width: 3.75rem; }
  .lb-wide .lb-num { width: auto; min-width: 5rem; }
  th.lb-dim { white-space: normal; }
  .lb-head, .lb-sort { display: inline-flex; align-items: center; gap: .2rem; max-width: 100%; min-height: 2rem; padding: 0; border: 0; background: none; font-weight: 600; text-align: inherit; }
  button.lb-head:hover, .lb-sort:hover { color: var(--bic-primary, #0e7490); cursor: pointer; }
  th.lb-num .lb-sort { justify-content: flex-end; width: 100%; }
  .lb-row { cursor: pointer; }
  .lb-row:hover td { background: color-mix(in srgb, currentColor 5%, transparent); }
  .lb-row td.lb-dim { position: relative; }
  .lb-bar { position: absolute; left: 0; top: 3px; bottom: 3px; background: var(--lb-tint); border-radius: 0 2px 2px 0; pointer-events: none; }
  .lb-name { position: relative; }
  .lb-row.selected .lb-bar { background: var(--lb-tint-strong); }
  .lb-row.selected td.lb-dim { font-weight: 600; }
  .lb-row.excluded td { color: color-mix(in srgb, currentColor 45%, transparent); }
  .lb-row.excluded .lb-bar { background: color-mix(in srgb, currentColor 8%, transparent); }
  .lb-row.below td { border-top: 1px solid var(--lb-rule); }
  .up { color: var(--bic-success, #0b7a3e); } .down { color: var(--bic-error, #c62a1f); }
  .lb-muted { color: var(--bic-muted, inherit); }
  .lb-empty { margin: .5rem 0 0 1.75rem; font-size: .875em; color: var(--bic-muted, inherit); }
  .lb-more { margin: .25rem 0 0 1.25rem; min-height: 2rem; border: 0; background: none; color: var(--bic-primary, #0e7490); font-size: .875em; cursor: pointer; }
  /* Narrow: the names first, the absolute change stays in the tooltip of Δ% */
  @container (width < 30rem) { .lb-change { display: none; } .lb-value { width: 4.5rem; } .lb-share, .lb-ratio { width: 3.5rem; } }
`;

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

// As the explorer of Rill: big values shortened (€140.2K), the whole value in the tooltip
function number(ctx, value, format, { full = false, sign = false } = {}) {
  if (!isNumber(value)) {
    return '—';
  }
  const text = ctx.numberFormat(value, format, { compact: !full && Math.abs(value) >= 10000 && format !== 'pct' });
  if (!/[1-9]/.test(text)) {
    return text.replace(/^[-−]/, '');
  }
  return sign && value > 0 ? `+${text}` : text;
}
const ratio = (ctx, value) => (isNumber(value) ? ctx.variationText({ value: Math.round(value * 1000) / 1000 || 0, format: 'ratio' }) : '—');
// The colour of a change: none for a change too small to be written ("0", "0%"), as a key figure says "no change"
const tone = (delta, text) => (!/[1-9]/.test(text) ? '' : isNumber(delta) && delta > 0 ? 'up' : isNumber(delta) && delta < 0 ? 'down' : '');

export default {
  tag: 'leaderboard-table',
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

  html: {
    css: CSS,
    render(answer, ctx) {
      const { spec, extras } = ctx;
      const by = ctx.by;
      const measure = spec.measures[0];
      const columns = spec.measures.slice(1);
      // With table, the comparison is computed here: the same query on the period before, merged
      const merged = (one, previous, dimensions) => (one && previous ? mergePrevious(one, previous.rows || [], { measures: spec.measures, dimensions }) : one);
      const main = merged(answer, extras.previous, [by]);
      const totalAnswer = merged(extras.total, extras.total_previous, []);
      const selectedAnswer = merged(extras.selected, extras.selected_previous, [by]);
      const method = spec.period_comparison_method || (extras.previous ? 'table' : null);
      const total = totalAnswer?.rows?.[0]?.[measure] ?? null;
      const selection = ctx.selectionOf(by);
      const size = ctx.attr('columns') ? TABLE_ROWS : (parseInt(ctx.attr('limit'), 10) || LEADERBOARD_ROWS);
      const values = (main.rows || []).map((row) => row[measure]);
      const additive = looksAdditive([{ values, total }]);
      let { rows, more } = leaderboardRows({
        rows: main.rows || [], extra: selectedAnswer?.rows || [], answer: main, dimension: by, measure, total, size,
        selected: selection.mode === 'include' ? selection.values : [], additive,
      });
      // Sorted here on what the engine does not sort (the share, the change)
      const sortVariable = ctx.variableOf('sort-by');
      const [key = measure, direction = 'desc'] = (ctx.attr('sort-by') || '').trim().split(/\s+/).filter(Boolean);
      const keys = { [measure]: 'measure', [by]: 'value', share: 'share', delta: 'delta', ratio: 'ratio' };
      if (['share', 'delta', 'ratio'].includes(key) || (key === measure && direction === 'asc')) {
        rows = sortRows(rows, keys[key], direction === 'asc');
      }
      const widths = barWidths(rows.map((one) => one.measure));
      const format = ctx.formatOf(measure);
      const note = method ? comparisonNote(main, measure) : null;
      const noted = (text) => (note ? `${text}\n${note}` : text);
      const label = ctx.attr('title') || ctx.label(by);
      const sets = ctx.attr('sets');
      const head = sets
        ? `<button type="button" class="lb-head" data-set="${ctx.escape(sets)}" data-to="${ctx.escape(by)}" title="${ctx.escape(ctx.msg('explorer.open_dimension', { dimension: label }))}">${ctx.escape(label)}</button>`
        : `<span class="lb-head">${ctx.escape(label)}</span>`;
      // A header that sorts: it writes the view value sort-by reads
      const sortable = (name, text, className, hint) => {
        const arrow = key === name ? (direction === 'asc' ? '↑' : '↓') : '';
        if (!sortVariable) {
          return `<th class="${className}"${hint ? ` title="${ctx.escape(hint)}"` : ''}>${ctx.escape(text)}${arrow && name === measure ? arrow : ''}</th>`;
        }
        const next = `${name} ${key === name && direction === 'desc' ? 'asc' : name === by && key !== name ? 'asc' : 'desc'}`;
        return `<th class="${className}" aria-sort="${key === name ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" class="lb-sort" data-set="${ctx.escape(sortVariable)}" data-to="${ctx.escape(next)}" data-key="${ctx.escape(name)}"${hint ? ` title="${ctx.escape(hint)}"` : ''}>${ctx.escape(text)}<span aria-hidden="true">${arrow}</span></button></th>`;
      };
      const searchVariable = ctx.variableOf('search');
      const tools = ctx.attr('tools') !== null && ctx.attr('tools') !== 'false';
      const toolbar = searchVariable || tools ? `
        <div class="lb-tools" part="tools">
          ${searchVariable ? `<input type="search" class="lb-search" data-set="${ctx.escape(searchVariable)}" value="${ctx.escape(ctx.attr('search') || '')}" placeholder="${ctx.escape(ctx.msg('filter.search'))}" aria-label="${ctx.escape(ctx.msg('explorer.search', { dimension: label }))}">` : ''}
          ${tools ? `
            <button type="button" class="lb-button" data-action="select-all" ${rows.length ? '' : 'disabled'}>${ctx.escape(ctx.msg('explorer.select_all'))}</button>
            <button type="button" class="lb-button" data-action="exclude" aria-pressed="${selection.mode === 'exclude'}">${ctx.escape(ctx.msg('explorer.exclude'))}</button>` : ''}
        </div>` : '';
      const body = rows.map((one, position) => {
        const state = ctx.rowState(by, one.value);
        const below = one.below && !rows[position - 1]?.below;
        const classes = ['lb-row', state.checked ? 'selected' : '', state.excluded ? 'excluded' : '', below ? 'below' : ''].filter(Boolean).join(' ');
        const name = one.value === null || one.value === undefined ? '∅' : String(one.value);
        const row = main.rows.find((item) => String(item[by]) === String(one.value)) || {};
        const mark = state.checked ? ICONS.check : selection.mode === 'exclude' && state.excluded ? ICONS.cross : '';
        return `
          <tr class="${classes}" tabindex="0" data-value="${ctx.escape(JSON.stringify(one.value ?? null))}" data-dimension="${ctx.escape(by)}" aria-pressed="${state.checked}" aria-label="${ctx.escape(ctx.msg(state.checked ? 'explorer.unselect' : 'explorer.select', { value: name }))}">
            <td class="lb-gutter" aria-hidden="true">${mark}</td>
            <td class="lb-dim"><span class="lb-bar" style="width: ${Math.round(widths[position] * 1000) / 10}%"></span><span class="lb-name" title="${ctx.escape(name)}">${ctx.escape(name)}</span></td>
            <td class="lb-num" title="${ctx.escape(number(ctx, one.measure, format, { full: true }))}">${ctx.escape(number(ctx, one.measure, format))}</td>
            ${additive ? `<td class="lb-num lb-muted">${isNumber(one.share) ? ctx.escape(ctx.numberFormat(one.share, 'pct')) : '—'}</td>` : ''}
            ${method ? `
              <td class="lb-num lb-change ${tone(one.delta, number(ctx, one.delta, format, { sign: true }))}" title="${ctx.escape(ctx.msg('explorer.previous_value', { value: number(ctx, one.previous, format, { full: true }) }))}">${ctx.escape(number(ctx, one.delta, format, { sign: true }))}</td>
              <td class="lb-num ${tone(one.delta, ratio(ctx, one.ratio))}">${ctx.escape(ratio(ctx, one.ratio))}</td>` : ''}
            ${columns.map((name) => `<td class="lb-num">${ctx.escape(number(ctx, row[name], ctx.formatOf(name)))}</td>`).join('')}
          </tr>
        `;
      }).join('');
      return `
        ${toolbar}
        <div class="${columns.length ? 'lb-scroll' : ''}">
        <table class="${columns.length ? 'lb-wide' : ''}" part="table">
          <thead>
            <tr>
              <th class="lb-gutter" aria-hidden="true"></th>
              ${sortVariable && columns.length ? sortable(by, label, 'lb-dim', ctx.msg('explorer.sort', { label })) : `<th class="lb-dim">${head}</th>`}
              ${sortable(measure, columns.length ? ctx.label(measure) : '#', 'lb-num lb-value', ctx.msg('explorer.sort', { label: ctx.label(measure) }))}
              ${additive ? sortable('share', '%', 'lb-num lb-share', ctx.msg('explorer.share')) : ''}
              ${method ? `${sortable('delta', 'Δ', 'lb-num lb-change', noted(ctx.msg('explorer.change')))}${sortable('ratio', 'Δ%', 'lb-num lb-ratio', noted(ctx.msg('explorer.change_ratio')))}` : ''}
              ${columns.map((name) => sortable(name, ctx.label(name), 'lb-num', ctx.msg('explorer.sort', { label: ctx.label(name) }))).join('')}
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
        </div>
        ${!rows.length ? `<p class="lb-empty">${ctx.escape(ctx.msg('explorer.no_values'))}</p>` : ''}
        ${more && sets ? `<button type="button" class="lb-more" data-set="${ctx.escape(sets)}" data-to="${ctx.escape(by)}">${ctx.escape(ctx.msg('explorer.expand'))}</button>` : ''}
      `;
    },
    // An empty answer is a leaderboard without values: it says so in its table
    empty: false,
    // Its title is the head of its first column
    title: false,
    actions: {
      'select-all': (_, page) => {
        const element = _.event.target.getRootNode().host;
        const by = splitList(element.getAttribute('by'))[0];
        const values = Array.from(element.shadowRoot.querySelectorAll('tr[data-value]')).map((row) => JSON.parse(row.dataset.value));
        page.selection.selectAll(page.dashboard, by, values);
      },
      exclude: async (_, page) => {
        const element = _.event.target.getRootNode().host;
        const by = splitList(element.getAttribute('by'))[0];
        const table = element.getAttribute('table');
        await page.selection.switchMode(page.dashboard, by, { table, measure: table ? null : splitList(element.getAttribute('measure'))[0] });
      },
    },
  },

  outputs: {
    verdicts: (attrs, { pass, simplified }) => ({
      email: pass, xlsx: pass, png: pass,
      teams: simplified('is drawn as horizontal bars of its values in Teams, without its shares and changes'),
      slack: simplified('is drawn as bars of its values in Slack, without its shares and changes'),
      google_chat: simplified('is drawn as text bars in Google Chat'),
    }),
    shape: 'horizontal-bars',
    block(answer, ctx) {
      const { spec, by } = ctx;
      const measure = spec.measures[0];
      const size = parseInt(ctx.attr('limit'), 10) || LEADERBOARD_ROWS;
      const rows = (answer.rows || []).slice(0, size);
      const total = rows.reduce((sum, row) => sum + (isNumber(row[measure]) ? row[measure] : 0), 0);
      return {
        categories: rows.map((row) => ctx.labelText(row[by])),
        series: [{ name: ctx.label(measure), kind: 'main', values: rows.map((row) => (isNumber(row[measure]) ? row[measure] : null)), format: ctx.formatOf(measure) }],
        shares: rows.map((row) => (isNumber(row[measure]) && total ? row[measure] / total : null)),
        previous: rows.map((row) => previousOf(row, answer, measure)),
        changes: rows.map((row) => change(row[measure], previousOf(row, answer, measure)).ratio),
      };
    },
  },
};

function omit(object, key) {
  const { [key]: _, ...rest } = object || {};
  return rest;
}
