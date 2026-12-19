// <active-filters labels="country:Country, channel:Channel"></active-filters>
//
// A definition (src/registry.js) at the level html, with no query of its own: the filters of the page as pills. A click
// on the name of a list turns it into an exclusion and back (src/selection.js: the checked values become the excluded
// ones), the cross removes a filter, "Clear filters" removes them all. An excluded dimension asks its values, to say
// which ones are left out. Pure module.
import { splitList } from '../query_spec.js';
import { titleify } from '../format.js';
import { excludedDimensions } from '../selection.js';
import { MAX_VALUES } from './explorer_model.js';

const ICONS = {
  funnel: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12L9.5 8.5V13L6.5 14V8.5Z"/></svg>',
  cross: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
};

const CSS = `
  :host { display: block; --af-tint: color-mix(in srgb, var(--bic-primary, #0e7490) 13%, transparent); }
  svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  button { font: inherit; color: inherit; }
  button:focus-visible { outline: 2px solid var(--bic-primary, #0e7490); outline-offset: -2px; }
  .af { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem .75rem; min-width: 0; font-size: .9375em; }
  .af > svg { width: 1.05em; height: 1.05em; flex: none; color: var(--bic-muted, inherit); }
  .af-muted { color: var(--bic-muted, inherit); }
  .af-pill { display: inline-flex; align-items: stretch; max-width: 100%; border-radius: 1em; background: var(--af-tint); font-size: .875em; }
  .af-pill.exclude { background: color-mix(in srgb, var(--bic-error, #c62a1f) 12%, transparent); }
  .af-body { display: inline-flex; align-items: center; gap: .35em; min-height: 2rem; padding: 0 .25rem 0 .75rem; border: 0; background: none; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; border-radius: 1em 0 0 1em; }
  .af-mode { font-weight: 600; color: var(--bic-error, #c62a1f); }
  .af-remove { display: inline-flex; align-items: center; justify-content: center; width: 2rem; min-height: 2rem; border: 0; background: none; border-radius: 0 1em 1em 0; }
  .af-remove svg { width: .9em; height: .9em; }
  button.af-body:hover, .af-remove:hover { background: color-mix(in srgb, currentColor 8%, transparent); }
  .af-clear { min-height: 2.25rem; padding: 0 .25rem; border: 0; background: none; color: var(--bic-primary, #0e7490); }
  .af-clear:hover { text-decoration: underline; }
`;

// labels="country:Country, channel:Channel": the names of the dimensions, else from their names
const labelsOf = (written) => Object.fromEntries(splitList(written).map((entry) => entry.split(':').map((part) => part.trim())).filter(([name]) => name));

export default {
  tag: 'active-filters',
  manifest: {
    kind: 'filter',
    summary: 'The filters of the page as pills: a click on a pill turns its values into an exclusion and back, its cross removes it, Clear filters removes them all.',
    example: '<active-filters labels="country:Country, channel:Sales channel"></active-filters>',
    attributes: {
      labels: { type: 'text', description: 'The names of the dimensions: labels="country:Country, channel:Sales channel". Without, from their names.' },
      exclude: { type: 'boolean', description: 'A click on a pill turns its values into an exclusion and back (on by default; exclude="false" for none).' },
    },
  },

  query: {
    none: true,
    // The values of each excluded dimension, to say which ones the filter leaves out
    extras(_, attrs, state) {
      const view = state.view || {};
      return Object.fromEntries(excludedDimensions(view).filter((name) => state.filters?.[name] !== undefined).map((name) => [name, {
        ...(attrs.table ? { table: attrs.table, mode: 'table' } : {}),
        measures: [], dimensions: [name], filters: {}, date_range: null, sort_by: name, sort_ascending: true, limit: MAX_VALUES + 1,
      }]));
    },
  },

  html: {
    css: CSS,
    render(answer, ctx) {
      const labels = labelsOf(ctx.attr('labels'));
      const switches = ctx.attr('exclude') !== 'false';
      const excluded = excludedDimensions(ctx.view);
      const pills = Object.entries(ctx.filters).map(([dimension, filter]) => {
        const label = labels[dimension] || titleify(dimension).trim();
        const condition = filter && typeof filter === 'object' && !Array.isArray(filter);
        let text;
        let mode = 'include';
        if (condition) {
          text = 'contains' in filter ? ctx.msg('filter.contains', { text: filter.contains })
            : (filter.between || []).map((end) => (end === null || end === undefined ? '…' : String(end))).join(' – ');
        }
        else {
          let values = [].concat(filter).map(String);
          if (excluded.includes(dimension)) {
            mode = 'exclude';
            const all = ctx.extras[dimension]?.rows?.map((row) => String(row[dimension]));
            values = all ? all.filter((value) => !values.includes(value)) : values;
          }
          text = values.length <= 3 ? values.join(', ') : `${values.slice(0, 2).join(', ')} ${ctx.msg('explorer.others', { n: values.length - 2 })}`;
        }
        const toggle = switches && !condition;
        return `
          <span class="af-pill${mode === 'exclude' ? ' exclude' : ''}" part="pill" data-dimension="${ctx.escape(dimension)}">
            ${toggle ? `<button type="button" class="af-body" data-action="mode" data-dimension="${ctx.escape(dimension)}" title="${ctx.escape(ctx.msg(mode === 'exclude' ? 'explorer.include' : 'explorer.exclude'))}">` : '<span class="af-body">'}
              ${mode === 'exclude' ? `<span class="af-mode">${ctx.escape(ctx.msg('explorer.excluded'))}</span>` : ''}
              <b>${ctx.escape(label)}</b> <span>${ctx.escape(text)}</span>
            ${toggle ? '</button>' : '</span>'}
            <button type="button" class="af-remove" data-action="remove" data-dimension="${ctx.escape(dimension)}" aria-label="${ctx.escape(ctx.msg('filter.remove', { value: label }))}">${ICONS.cross}</button>
          </span>
        `;
      });
      return `
        <div class="af" part="filters">
          ${ICONS.funnel}
          ${pills.length ? pills.join('') : `<span class="af-muted">${ctx.escape(ctx.msg('explorer.no_filters'))}</span>`}
          ${pills.length ? `<button type="button" class="af-clear" data-action="clear">${ctx.escape(ctx.msg('explorer.clear'))}</button>` : ''}
        </div>
      `;
    },
    actions: {
      mode: ({ data, event }, page) => page.selection.switchMode(page.dashboard, data.dimension, { table: event.target.getRootNode().host.getAttribute('table') }),
      remove: ({ data }, page) => page.selection.removeFilter(page.dashboard, data.dimension),
      clear: (_, page) => page.selection.clearFilters(page.dashboard),
    },
  },

  outputs: {
    verdicts: (attrs, { refused }) => Object.fromEntries(['email', 'teams', 'slack', 'google_chat', 'xlsx', 'png'].map((kind) => [kind, refused('is a control of the live page: the outputs say the filters in their own header')])),
  },
};
