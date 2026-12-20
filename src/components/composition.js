// What an element made of other tags (<measures-explorer>, an element of your own with query: false) reads to lay them
// out: its ctx has them (src/components/element.js, docs/reference/define.md).
//
//   dictionary()      the measures and dimensions it shows, with their labels: those of its attributes (measure, by),
//                     else those the engine declares (its capabilities); and the comparisons the engine takes.
//                     { table, measures, dimensions, comparisons: [{ name, label }], label(name) }. Async.
//   comparison(dict)  the comparison in force: the view value compare (an <option-filter variable="compare">), else its
//                     attribute compare (written without a value: the option of the page); null for none
//   grain()           the grain of time in force: the view value grain, else its attribute time (without a value: the
//                     option of the page), else one that suits the period of the page
//   period(method)    the period of the page as text ("Jul 1 – Sep 30, 2026", "All time"), and the one a comparison
//                     compares it with: { text, previous } (previous null without a comparison or a period)
//   forward(...names) the attributes each part takes as written, ready to put in its tag: table, where, date-column and
//                     param-*, and the names given (forward('format'))
import { COMPARISONS, comparisonMethod, displayName, splitList } from '../query_spec.js';
import { escapeHtml, titleify } from '../format.js';
import { GRAINS, METHODS, autoGrain } from './explorer_model.js';
import { previousRange } from '../periods.js';

const FORWARDED = ['table', 'where', 'date-column'];
const named = (item) => (typeof item === 'string' ? { name: item } : item);

// written: the attributes of the element as written ({ name: value }, read through the view); ctx: its ctx
export function compositionHelpers(written, ctx) {
  async function dictionary() {
    const table = (written.table || '').trim() || null;
    let measures = splitList(written.measure);
    let dimensions = splitList(written.by);
    const labels = {};
    let declared = null;
    if (table) {
      measures = measures.length ? measures : ['count(*)'];
    }
    else {
      const capabilities = await ctx.capabilities();
      declared = Array.isArray(capabilities?.comparisons) && capabilities.comparisons.length
        ? capabilities.comparisons.map(named).filter((item) => /^\w{1,100}$/.test(item?.name || '')) : null;
      const engine = capabilities?.dictionary || {};
      for (const item of [...(engine.measures || []), ...(engine.dimensions || [])]) {
        if (item?.name && item.label) {
          labels[item.name] = item.label;
        }
      }
      measures = measures.length ? measures : (engine.measures || []).map((item) => item.name).filter(Boolean);
      dimensions = dimensions.length ? dimensions : (engine.dimensions || []).filter((item) => item.name && !item.attribute_of).map((item) => item.name);
    }
    if (!measures.length || !dimensions.length) {
      throw new Error(ctx.msg('explorer.no_names'));
    }
    // The period just before first, when the engine has it
    const comparisons = (declared || (table ? METHODS : Object.values(COMPARISONS)).map((name) => ({ name })))
      .sort((a, b) => (b.name === 'prev_period') - (a.name === 'prev_period'))
      .map(({ name, label }) => {
        const text = ctx.msg(`explorer.method.${name}`);
        return { name, label: label || (text === `explorer.method.${name}` ? name : text) };
      });
    return { table, measures, dimensions, comparisons, label: (name) => labels[name] || titleify(displayName(name)).trim() };
  }

  function comparison({ table, comparisons }) {
    const names = comparisons.map((item) => item.name);
    const chosen = ctx.view.compare;
    if (chosen !== undefined) {
      return names.includes(String(chosen)) ? String(chosen) : null;
    }
    try {
      const method = comparisonMethod(written.compare ?? null, ctx.options.period_comparison_method);
      return method && (names.includes(method) || !table) ? method : null;
    }
    catch {
      return null;
    }
  }

  function grain() {
    return [ctx.view.grain, (written.time ?? '').trim(), written.time === '' ? ctx.options.date_granularity : null].find((one) => GRAINS.includes(one)) || autoGrain(ctx.dateRange);
  }

  // A period as a toolbar says it: "Jul 1 – Sep 30, 2026"
  function rangeText(range) {
    if (!range) {
      return ctx.msg('period.all');
    }
    const [start, end] = range.map((day) => new Date(`${day}T00:00:00Z`));
    const options = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' };
    let format;
    try {
      format = new Intl.DateTimeFormat(ctx.lang, options);
    }
    catch {
      format = new Intl.DateTimeFormat('en', options);
    }
    return typeof format.formatRange === 'function' ? format.formatRange(start, end) : `${format.format(start)} – ${format.format(end)}`;
  }

  const period = (method = null) => ({
    text: rangeText(ctx.dateRange),
    previous: method && ctx.dateRange ? rangeText(previousRange(ctx.dateRange, method)) : null,
  });

  const forward = (...names) => Object.entries(written)
    .filter(([name]) => FORWARDED.includes(name) || name.startsWith('param-') || names.includes(name))
    .map(([name, value]) => `${name}="${escapeHtml(String(value))}"`).join(' ');

  return { dictionary, comparison, grain, period, forward };
}
