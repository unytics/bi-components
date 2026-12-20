// <bi-value measure="revenue" compare="year" compare-label="vs last year">: its declaration (declaration.js) and its
// drawing, of type element, inline: one figure in a sentence, of <bi-markdown> or of any text of the page. The value,
// its change against the period of comparison (a sign and a percentage, no arrow: the sign is text, never a colour
// alone), or both, as `show` says; words for screen readers beside it.
import declaration from './declaration.js';
import { comparisonNote } from '../../answer.js';
import { drawBuiltin } from '../../registry.js';
import { formatFigure, previousValue, variationOf } from '../score_cards.js';
import '../element.js';

const CSS = `
  .bic-change.good { color: var(--bic-success, #0b7a3e); }
  .bic-change.bad { color: var(--bic-error, #c62a1f); }
`;

drawBuiltin(declaration, {
  tag: 'bi-value',
  inline: true,
  css: CSS,
  async render({ answer, measure, value, text, format, rule }, ctx) {
    const e = (one) => ctx.escape(String(one));
    if (value === null || value === undefined) {
      return `<span class="bic-content" part="content" aria-hidden="true"><span class="bic-placeholder">—</span></span><span class="bic-sr-only" part="spoken">${e(ctx.msg('value.empty'))}</span>`;
    }
    const compared = ctx.attr('compare') !== null;
    const written = (ctx.attr('show') || '').trim();
    const show = ['value', 'change', 'both', 'previous'].includes(written) ? written : compared ? 'both' : 'value';
    const variation = compared ? variationOf(answer, measure, ctx.attr('variation')) : { value: null };
    const delta = variation.value;
    const label = (ctx.attr('compare-label') || '').trim();
    // What the engine says of the comparison: on hover of the change or of the previous value, and to screen readers
    const note = compared ? comparisonNote(answer, measure) : null;
    let noted = false;
    const span = (part, className, shown, { hint = false } = {}) => {
      noted ||= hint && Boolean(note);
      return `<span part="${part}"${className ? ` class="${className}"` : ''}${hint && note ? ` title="${e(note)}"` : ''}>${e(shown)}</span>`;
    };
    const change = () => {
      const good = ctx.attr('good');
      const shown = ctx.variationText(variation, format);
      // (a change too small to be written, "0%", is not in the colour of a rise or a fall)
      const tone = good === 'none' || !/[1-9]/.test(shown) ? 'neutral' : (good === 'down' ? delta <= 0 : delta >= 0) ? 'good' : 'bad';
      return `${span('change', `bic-change ${tone}`, shown, { hint: true })}${label ? ` ${e(label)}` : ''}`;
    };
    let html;
    if (show === 'previous') {
      const previous = previousValue(answer, measure);
      html = span('value', '', previous === null ? '—' : await formatFigure(previous, format, ctx.locale), { hint: previous !== null });
    }
    else if (show === 'change') {
      html = delta === null ? span('change', 'bic-change neutral', '—') : change();
    }
    else {
      html = `${span('value', rule ? `bic-${rule}` : '', text)}${show === 'both' && delta !== null ? ` (${change()})` : ''}`;
    }
    // The change is read with what it compares to: the label written, else "compared with the previous period"
    const spoken = `${delta !== null && ['change', 'both'].includes(show) && !label ? ` ${ctx.msg('scorecard.change')}` : ''}${noted ? ` (${note})` : ''}`;
    return `<span class="bic-content" part="content">${html}</span><span class="bic-sr-only" part="spoken">${e(spoken)}</span>`;
  },
});
