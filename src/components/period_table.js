// <period-table measure="revenue" time="month" compare="previous" by="country">
//
// A definition (src/registry.js) at the level html: a measure by period, a column per period. Its first row is the
// total of the whole period (and its change against the period compared); with a comparison and no by, a row of the
// period before and a row of the change in percent follow. With by, a row per value of the dimension (its first
// values by the measure, then the selected ones): a click on a row filters the page as a leaderboard does
// (src/selection.js). Pure module.
import { valueCompare as compareAttribute, dateColumn, format, limit, measure, table, time, title, where } from '../attributes.js';
import { comparisonMethod, splitList } from '../query_spec.js';
import { change, dayOf, LEADERBOARD_ROWS, mergePrevious, previousOf, previousSpec, timeColumn } from './explorer_model.js';

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
// The rows of a value by period asked at most: values x periods
const SERIES_ROWS = 5000;

const CSS = `
  :host { display: block; }
  .pt-scroll { overflow-x: auto; }
  table { border-collapse: collapse; font-size: .875em; font-variant-numeric: tabular-nums; }
  th, td { padding: 0 .5rem; height: 1.9rem; white-space: nowrap; border-bottom: 1px solid var(--bic-border, color-mix(in srgb, currentColor 12%, transparent)); }
  thead th { font-weight: 600; text-align: right; }
  thead th:first-child, tbody th { text-align: left; position: sticky; left: 0; background: var(--bic-bg, Canvas); }
  tbody th { font-weight: 400; }
  td { text-align: right; }
  .pt-total th, .pt-total td { font-weight: 600; }
  tr[data-value] { cursor: pointer; }
  tr[data-value]:hover td, tr[data-value]:hover th { background: color-mix(in srgb, currentColor 5%, transparent); }
  tr.selected th { font-weight: 600; }
  tr.excluded th, tr.excluded td { color: color-mix(in srgb, currentColor 45%, transparent); }
  tr:focus-visible { outline: 2px solid var(--bic-primary, #0e7490); outline-offset: -2px; }
  .up { color: var(--bic-success, #0b7a3e); } .down { color: var(--bic-error, #c62a1f); }
`;

function methodOf(attrs, state) {
  try {
    return comparisonMethod(attrs.compare ?? null, state.options?.period_comparison_method);
  }
  catch {
    return null;
  }
}

const sizeOf = (attrs) => parseInt(attrs.limit, 10) || LEADERBOARD_ROWS;
const none = (spec) => (spec.mode === 'table' ? [] : null);
const omit = (object, key) => Object.fromEntries(Object.entries(object || {}).filter(([name]) => name !== key));

// A period as its column says it: "Q3 2026", "Sep 2026", "Sep 7, 2026"
function periodLabel(day, grain, lang) {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return day ?? '';
  }
  const date = new Date(`${day}T00:00:00Z`);
  if (grain === 'year') {
    return String(date.getUTCFullYear());
  }
  if (grain === 'quarter') {
    return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${date.getUTCFullYear()}`;
  }
  const options = grain === 'month' ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short', year: 'numeric' };
  try {
    return new Intl.DateTimeFormat(lang || 'en', { ...options, timeZone: 'UTC' }).format(date);
  }
  catch {
    return day;
  }
}

function number(ctx, value, format, { full = false } = {}) {
  return isNumber(value) ? ctx.numberFormat(value, format, { compact: !full && Math.abs(value) >= 10000 && format !== 'pct' }) : '—';
}
const ratio = (ctx, value) => (isNumber(value) ? ctx.variationText({ value: Math.round(value * 1000) / 1000 || 0, format: 'ratio' }) : '—');
// The colour of a change: none for a change too small to be written (ratio: "0%")
const tone = (value) => (!isNumber(value) || Math.round(value * 1000) === 0 ? '' : value > 0 ? 'up' : 'down');

export default {
  tag: 'period-table',
  manifest: {
    kind: 'table',
    summary: 'A measure by period, a column per period: the total and its change, then the period before and the change, or a row per value of a dimension (a click filters the page).',
    example: '<period-table measure="revenue" time="month" compare="previous" by="country"></period-table>',
    requires: [['measure']],
    attributes: {
      table,
      measure,
      time: { ...time, description: 'The period of a column: day, week, month (by default), quarter or year.' },
      by: { type: 'dimension', description: 'A row per value of this dimension, its first values by the measure, then the selected ones. A click on a row filters the page.' },
      limit: { ...limit, description: 'The values of by shown (7).' },
      compare: compareAttribute,
      format,
      title,
      where,
      'date-column': dateColumn,
    },
  },

  query: {
    check(attrs) {
      if (splitList(attrs.measure).length > 1) {
        throw Object.assign(new Error(`<period-table> shows one measure: measure="${splitList(attrs.measure)[0]}".`), { code: 'several-measures' });
      }
    },
    // The total by period
    spec(spec) {
      return { ...spec, dimensions: none(spec), sort_by: null, limit: null };
    },
    // The total of the whole period; with by, its first values and their periods (without its own filter: every
    // value stays, the selected ones marked); with table, the same queries on the period compared
    extras(spec, attrs, state) {
      const [by] = splitList(attrs.by);
      const method = spec.mode === 'table' ? methodOf(attrs, state) : null;
      const total = { ...spec, date_granularity: null };
      const top = by ? { ...total, dimensions: [by], filters: omit(spec.filters, by), sort_by: spec.measures[0], sort_ascending: false, limit: sizeOf(attrs) } : null;
      const series = by ? { ...spec, dimensions: [by], filters: omit(spec.filters, by), period_comparison_method: null, limit: SERIES_ROWS } : null;
      return {
        total,
        top,
        series,
        previous: previousSpec(spec, method),
        total_previous: previousSpec(total, method),
        top_previous: top ? previousSpec(top, method) : null,
      };
    },
  },

  html: {
    css: CSS,
    render(answer, ctx) {
      const { spec, extras } = ctx;
      const measure = spec.measures[0];
      const by = splitList(ctx.attr('by'))[0] || null;
      const grain = spec.date_granularity;
      const format = ctx.formatOf(measure);
      const merged = (one, previous, dimensions, time = false) => (one && previous ? mergePrevious(one, previous.rows || [], { measures: [measure], dimensions, time }) : one);
      const main = merged(answer, extras.previous, [], true);
      const totals = merged(extras.total, extras.total_previous, []);
      const top = merged(extras.top, extras.top_previous, by ? [by] : []);
      const method = spec.period_comparison_method || (extras.previous ? 'table' : null);
      const time = timeColumn(main);
      const periods = (main.rows || []).map((row) => dayOf(row[time]));
      const values = (main.rows || []).map((row) => (isNumber(row[measure]) ? row[measure] : null));
      const previous = (main.rows || []).map((row) => previousOf(row, main, measure));
      const totalRow = totals?.rows?.[0] || {};
      const total = change(totalRow[measure], previousOf(totalRow, totals, measure));
      const cells = (list) => list.map((value) => `<td title="${ctx.escape(number(ctx, value, format, { full: true }))}">${ctx.escape(number(ctx, value, format))}</td>`).join('');
      const changeCell = (one) => (method ? `<td class="${tone(one.ratio)}">${ctx.escape(ratio(ctx, one.ratio))}</td>` : '');
      let body = `<tr class="pt-total"><th scope="row">${ctx.escape(ctx.msg('explorer.total'))}</th>${cells([total.value])}${changeCell(total)}${cells(values)}</tr>`;
      if (by) {
        const at = new Map(periods.map((period, index) => [period, index]));
        const seriesTime = timeColumn(extras.series);
        const byValue = new Map();
        for (const row of extras.series?.rows || []) {
          const key = String(row[by]);
          const list = byValue.get(key) || byValue.set(key, periods.map(() => null)).get(key);
          const index = at.get(dayOf(row[seriesTime]));
          if (index !== undefined) {
            list[index] = isNumber(row[measure]) ? row[measure] : null;
          }
        }
        const selection = ctx.selectionOf(by);
        const listed = (top?.rows || []).map((row) => ({ key: row[by], ...change(row[measure], previousOf(row, top, measure)) }));
        const known = new Set(listed.map((one) => String(one.key)));
        if (selection.mode === 'include') {
          listed.push(...selection.values.filter((value) => !known.has(value)).map((value) => ({ key: value, ...change(null, null) })));
        }
        body += listed.map((one) => {
          const state = ctx.rowState(by, one.key);
          const name = one.key === null || one.key === undefined ? '∅' : String(one.key);
          return `
            <tr class="${state.checked ? 'selected' : state.excluded ? 'excluded' : ''}" tabindex="0" data-value="${ctx.escape(JSON.stringify(one.key ?? null))}" data-dimension="${ctx.escape(by)}" aria-pressed="${state.checked}" aria-label="${ctx.escape(ctx.msg(state.checked ? 'explorer.unselect' : 'explorer.select', { value: name }))}">
              <th scope="row">${ctx.escape(name)}</th>${cells([one.value])}${changeCell(one)}${cells(byValue.get(String(one.key)) || periods.map(() => null))}
            </tr>`;
        }).join('');
      }
      else if (method) {
        body += `
          <tr><th scope="row">${ctx.escape(ctx.msg('explorer.previous'))}</th>${cells([total.previous])}<td></td>${cells(previous)}</tr>
          <tr><th scope="row">Δ%</th><td></td><td></td>${values.map((value, index) => `<td class="${tone(change(value, previous[index]).ratio)}">${ctx.escape(ratio(ctx, change(value, previous[index]).ratio))}</td>`).join('')}</tr>`;
      }
      return `
        <div class="pt-scroll">
          <table part="table">
            <thead>
              <tr>
                <th>${ctx.escape(by ? ctx.label(by) : ctx.label(measure))}</th>
                <th>${ctx.escape(ctx.msg('explorer.total'))}</th>
                ${method ? '<th>Δ%</th>' : ''}
                ${periods.map((period) => `<th>${ctx.escape(periodLabel(period, grain, ctx.locale))}</th>`).join('')}
              </tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>`;
    },
    empty: false,
  },

  outputs: {
    verdicts: (attrs, { refused }) => Object.fromEntries(['email', 'teams', 'slack', 'google_chat', 'xlsx', 'png'].map((kind) => [kind, refused('is a table of the page only, for now')])),
  },
};

