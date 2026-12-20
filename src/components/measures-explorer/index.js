// <measures-explorer>: its declaration (declaration.js) and its drawing, an element without a query of its own made of
// the components of the library (src/components/element.js): layout only. What it shows (the measures, the dimensions,
// their labels, the comparison and the grain in force, the attributes its parts take) comes from the helpers of ctx
// any composition has (src/components/composition.js). The components it is made of are its declaration's uses.
import declaration from './declaration.js';
import { drawBuiltin } from '../../registry.js';
import '../element.js';
import { parseFormat, parseFormats } from '../../format.js';
import { namedIn } from '../../query_spec.js';
import { GRAINS } from '../explorer_model.js';
import { excludedDimensions } from '../../selection.js';

const ICONS = {
  back: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg>',
  expand: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9 3h4v4M13 3 8 8M7 13H3V9"/></svg>',
  calendar: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3"/></svg>',
};

const CSS = `
  :host { container-type: inline-size; --mx-rule: var(--bic-border, color-mix(in srgb, currentColor 15%, transparent)); }
  svg { width: 1em; height: 1em; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .mx { display: flex; flex-direction: column; gap: .75rem; font-size: .9375em; }
  .mx-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem 1.25rem; }
  .mx-period { display: inline-flex; align-items: center; gap: .4rem; font-weight: 600; }
  .mx-period svg { color: var(--bic-muted, inherit); }
  .mx-dates { color: var(--bic-muted, inherit); font-size: .875em; margin-left: -.75rem; }
  active-filters { padding-bottom: .75rem; border-bottom: 1px solid var(--mx-rule); }
  .mx-overview { display: grid; grid-template-columns: minmax(12rem, 17rem) minmax(0, 1fr); gap: 1.25rem 1.75rem; align-items: start; }
  .mx-measures { display: flex; flex-direction: column; gap: .25rem; min-width: 0; }
  .mx-measures score-card { padding: .6rem .75rem; }
  .mx-main { display: flex; flex-direction: column; gap: 1rem; min-width: 0; }
  .mx-panel-head, .mx-detail-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .25rem 1rem; }
  .mx-detail-bar { justify-content: flex-start; gap: .5rem .75rem; }
  h3 { margin: 0; font-size: 1em; font-weight: 600; line-height: 1.35; }
  .mx-link { display: inline-flex; align-items: center; gap: .3rem; min-height: 2.25rem; padding: 0 .25rem; border: 0; background: none; color: var(--bic-primary, #0e7490); }
  .mx-link:hover { text-decoration: underline; }
  .mx-boards-head { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; padding-top: .25rem; border-top: 1px solid var(--mx-rule); color: var(--bic-muted, inherit); }
  .mx-select { min-height: 2.25rem; padding: 0 .5rem; border: 1px solid var(--mx-rule); border-radius: var(--bic-radius, .25rem); background: var(--bic-bg, Canvas); color: var(--bic-fg, inherit); max-width: 100%; }
  .mx-boards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 23rem), 1fr)); gap: 1.5rem 2rem; }
  .mx-detail { display: flex; flex-direction: column; gap: 1rem; min-width: 0; }
  .mx-error { color: var(--bic-error, #c62a1f); }
  @container (width < 900px) {
    .mx-overview { grid-template-columns: minmax(0, 1fr); }
    .mx-measures { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 13rem), 1fr)); gap: .5rem; }
  }
  @container (width < 600px) {
    .mx-measures { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .mx-boards { grid-template-columns: minmax(0, 1fr); }
  }
`;

drawBuiltin(declaration, {
  tag: 'measures-explorer',
  css: CSS,
  // Escape closes the table of a dimension and the detail of a measure
  escape: (attrs, view) => (view.dimension || view.detail ? { dimension: null, detail: null, sort: null, search: null } : {}),
  async render({ attrs }, ctx) {
    const { view } = ctx;
    const dictionary = await ctx.dictionary();
    const { measures, dimensions, comparisons, label } = dictionary;
    const e = (value) => ctx.escape(String(value));
    const measure = measures.includes(view.measure) ? view.measure : measures[0];
    const dimension = dimensions.includes(view.dimension) ? view.dimension : null;
    const detail = view.detail === 'measure' && !dimension;
    const method = ctx.comparison(dictionary);
    const grain = ctx.grain();
    // What every part takes from the explorer: its table, its condition, its date column, its param-*
    const base = ctx.forward();
    const formatOf = (name) => namedIn(parseFormats(attrs.format), name) ?? parseFormat(attrs.format).shared;
    const format = (name) => (formatOf(name) ? `format="${e(formatOf(name))}"` : '');
    const formats = attrs.format ? `format="${e(attrs.format)}"` : '';
    const compare = method ? `compare="${e(method)}"` : '';
    // A chart compares with the engine (named measures); with table, the leaderboards and the cards do it themselves
    const chartCompare = dictionary.table ? '' : compare;
    const size = attrs.limit || null;
    const period = ctx.period(method);
    const choices = (items) => e(items.map(([name, text]) => `${name}:${text.replace(/\s*[,:]\s*/g, ' ')}`).join(', '));
    const toolbar = `
      <div class="mx-toolbar" part="toolbar">
        <span class="mx-period" title="${e(ctx.msg('period.label'))}">${ICONS.calendar}<span>${e(period.text)}</span></span>
        <option-filter variable="compare" label="${e(ctx.msg('explorer.compare_with'))}" default="${e(method || 'none')}"
          choices="${choices([['none', ctx.msg('explorer.no_comparison')], ...comparisons.map((item) => [item.name, item.label])])}"></option-filter>
        ${period.previous ? `<span class="mx-muted mx-dates">${e(period.previous)}</span>` : ''}
        <option-filter variable="grain" label="${e(ctx.msg('explorer.by'))}" default="${e(grain)}"
          choices="${choices(GRAINS.map((name) => [name, ctx.msg(`grain.${name}`)]))}"></option-filter>
      </div>
      <active-filters data-key="filters" ${dictionary.table ? `table="${e(dictionary.table)}"` : ''} labels="${choices(dimensions.map((name) => [name, label(name)]))}"></active-filters>
    `;
    const measureSelect = (className) => `
      <select class="mx-select ${className}" data-set="measure" aria-label="${e(ctx.msg('explorer.measure'))}">
        ${measures.map((name) => `<option value="${e(name)}" ${name === measure ? 'selected' : ''}>${e(label(name))}</option>`).join('')}
      </select>`;
    const chart = (height, more = '') => `
      <line-chart data-key="chart" measure="${e(measure)}" time="${e(grain)}" ${chartCompare} height="${height}" ${base} ${format(measure)} ${more}></line-chart>`;

    if (dimension) {
      const others = measures.filter((name) => name !== measure);
      return `
        <div class="mx" data-view="dimension">
          ${toolbar}
          <div class="mx-detail" part="dimension">
            <div class="mx-detail-bar">
              <button type="button" class="mx-link" data-set="dimension, sort, search">${ICONS.back}${e(ctx.msg('explorer.all_dimensions'))}</button>
              <h3>${e(label(dimension))}</h3>
            </div>
            <leaderboard-table data-key="table:${e(dimension)}" by="${e(dimension)}" measure="${e(measure)}" columns="${e(others.join(', '))}" title="${e(label(dimension))}"
              sort-by="$sort|${e(measure)} desc" search="$search" tools ${compare} ${formats} ${base}></leaderboard-table>
          </div>
        </div>`;
    }
    if (detail) {
      const rows = dimensions.includes(view.rows) ? view.rows : null;
      // A line per value once values of rows are selected (the others greyed); the total alone before
      const chosen = rows && ctx.filters[rows] !== undefined && !excludedDimensions(ctx.page).includes(rows);
      return `
        <div class="mx" data-view="measure">
          ${toolbar}
          <div class="mx-detail" part="measure-detail">
            <div class="mx-detail-bar">
              <button type="button" class="mx-link" data-set="detail">${ICONS.back}${e(ctx.msg('explorer.all_measures'))}</button>
              ${measureSelect('mx-title-select')}
              <label class="mx-boards-head" style="border: 0">${e(ctx.msg('explorer.rows'))}
                <select class="mx-select" data-set="rows">
                  <option value="" ${rows ? '' : 'selected'}>${e(ctx.msg('explorer.total'))}</option>
                  ${dimensions.map((name) => `<option value="${e(name)}" ${name === rows ? 'selected' : ''}>${e(label(name))}</option>`).join('')}
                </select>
              </label>
            </div>
            ${chart('260px', chosen ? `breakdown-by="${e(rows)}" breakdown-limit="${size || 7}"` : '')}
            <period-table data-key="periods" measure="${e(measure)}" time="${e(grain)}" ${rows ? `by="${e(rows)}"` : ''} ${size ? `limit="${size}"` : ''} ${compare} ${format(measure)} ${base}></period-table>
          </div>
        </div>`;
    }
    return `
      <div class="mx" data-view="overview">
        ${toolbar}
        <div class="mx-overview">
          <div class="mx-measures" part="measures" role="group" aria-label="${e(ctx.msg('explorer.measures'))}">
            ${measures.map((name) => `<score-card data-key="card:${e(name)}" measure="${e(name)}" sets="measure" ${name === measure ? 'selected' : ''} compact delta title="${e(label(name))}" sparkline="${e(grain)}" ${compare ? `${compare} sparkline-compare` : ''} ${format(name)} ${base}></score-card>`).join('')}
          </div>
          <div class="mx-main">
            <section class="mx-panel" part="chart">
              <div class="mx-panel-head">
                <h3>${e(ctx.msg('explorer.chart_title', { measure: label(measure), grain: ctx.msg(`grain.${grain}`).toLowerCase() }))}</h3>
                <button type="button" class="mx-link" data-set="detail" data-to="measure">${e(ctx.msg('explorer.open_measure'))}${ICONS.expand}</button>
              </div>
              ${chart('200px')}
            </section>
            <div class="mx-boards-head">
              <span>${e(ctx.msg('explorer.showing'))}</span>
              ${measureSelect('')}
            </div>
            <div class="mx-boards" part="leaderboards">
              ${dimensions.map((name) => `<leaderboard-table data-key="board:${e(name)}" by="${e(name)}" measure="$measure|${e(measures[0])}" title="${e(label(name))}" sets="dimension" ${size ? `limit="${size}"` : ''} ${compare} ${formats} ${base}></leaderboard-table>`).join('')}
            </div>
          </div>
        </div>
      </div>`;
  },
});
