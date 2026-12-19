// <bi-value measure="revenue" compare="year" compare-label="vs last year">: its declaration (src/definitions/bi_value.js)
// and its drawing, at the level element: a key figure of the library (KeyFigure, score_cards.js) written as inline text,
// with states of its own (a value in a sentence has no overlay, no title, no skeleton), which a figure cannot do.
import declaration from '../definitions/bi_value.js';
import { escapeHtml } from '../format.js';
import { comparisonNote, previousColumn } from '../answer.js';
import { localeOf } from '../i18n.js';
import { layoutAttributes } from '../print.js';
import { drawBuiltin } from '../registry.js';
import { KeyFigure, RULE_CSS, formatFigure } from './score_cards.js';

// One figure in a sentence, of <bi-markdown> or of any text of the page. The value, its change against the
// period of comparison (a sign and a percentage, no arrow: the sign is text, never a colour alone), or both, as
// `show` says. Inline: no title, no overlay, no skeleton; each state is a short text, and words for screen readers.
class BiValue extends KeyFigure {

  get css() {
    return `
      :host { display: inline-block; font-variant-numeric: tabular-nums; min-width: 2ch; }
      /* (the states of a component hide its content behind an overlay: a value has none, its content says the state) */
      :host([data-state]) .bic-content, :host([data-blank]) .bic-content { visibility: visible; }
      .bic-placeholder { color: var(--bic-muted, inherit); }
      .bic-unavailable { text-decoration: underline dotted; text-underline-offset: .2em; cursor: help; }
      .bic-change.good { color: var(--bic-success, #0b7a3e); }
      .bic-change.bad { color: var(--bic-error, #c62a1f); }
      ${RULE_CSS}
    `;
  }

  // The content is the text a reader sees (part="content"); the words for screen readers are beside it
  init_html() {
    this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = '<style></style><span class="bic-content" part="content"></span><span class="bic-sr-only" part="spoken"></span>';
    this.styleElement = this.shadowRoot.querySelector('style');
    this.styleElement.textContent = this.base_css + this.css;
    this.contentElement = this.shadowRoot.querySelector('.bic-content');
    this.spokenElement = this.shadowRoot.querySelector('.bic-sr-only');
  }

  // What `show` asks: value (default), change, both (default with compare), previous
  get shown() {
    const written = (this.getAttribute('show') || '').trim();
    return ['value', 'change', 'both', 'previous'].includes(written) ? written : this.hasAttribute('compare') ? 'both' : 'value';
  }

  // A text in place of the value: "…" while it loads the first time, "—" for no value, a wait or an error
  placeholder(text, spoken, { unavailable = false, title = '' } = {}) {
    const mark = document.createElement('span');
    mark.className = `bic-placeholder${unavailable ? ' bic-unavailable' : ''}`;
    mark.textContent = text;
    this.contentElement.replaceChildren(mark);
    this.contentElement.setAttribute('aria-hidden', 'true');
    this.contentElement.title = title;
    this.spokenElement.textContent = spoken;
  }

  set_state(state, message = '') {
    this.state = state;
    this.dataset.state = state;
    if (state !== 'loading') {
      this.shows_content = state === 'ready';
    }
    if (state === 'loading') {
      this.setAttribute('aria-busy', 'true');
    }
    else {
      this.removeAttribute('aria-busy');
    }
    if (state === 'loading' && !this.shows_content) {
      this.placeholder('…', this.msg('state.loading'));
    }
    else if (state === 'empty') {
      this.placeholder('—', this.msg('value.empty'));
    }
    else if (state === 'waiting') {
      this.placeholder('—', message);
    }
    else if (state === 'error') {
      this.placeholder('—', this.msg('value.error', { message }), { unavailable: true, title: message });
    }
  }

  // The value of the period of comparison: the answer on the previous period (table), or its column (named measures)
  previous_value(result, measure) {
    if (result.previous) {
      if (result.meta?.sql && result.meta.sql === result.previous.meta?.sql) {
        return null;
      }
      return result.previous.rows?.[0]?.[measure] ?? null;
    }
    const column = previousColumn(result, measure);
    return column ? result.rows[0]?.[column] ?? null : null;
  }

  async generate_html(result, spec) {
    const measure = spec.measures[0];
    const raw = result.rows[0]?.[measure];
    if (raw === null || raw === undefined) {
      this.placeholder('—', this.msg('value.empty'));
      return;
    }
    const pattern = this.measure_format(result, measure);
    const show = this.shown;
    const variation = this.hasAttribute('compare') ? this.read_variation(result, measure) : { value: null };
    const delta = variation.value;
    const label = (this.getAttribute('compare-label') || '').trim();
    const good = this.getAttribute('good');
    // What the engine says of the comparison: on hover of the change or of the previous value, and to screen readers
    const note = this.hasAttribute('compare') ? comparisonNote(result, measure) : null;
    let noted_shown = false;
    const span = (part, className, text, { noted = false } = {}) => {
      const element = document.createElement('span');
      element.setAttribute('part', part);
      if (className) {
        element.className = className;
      }
      element.textContent = text;
      if (noted && note) {
        element.title = note;
        noted_shown = true;
      }
      return element;
    };
    const change = () => {
      const text = this.format_variation(variation, pattern);
      // (a change too small to be written, "0%", is not in the colour of a rise or a fall)
      const tone = good === 'none' || !/[1-9]/.test(text) ? 'neutral' : (good === 'down' ? delta <= 0 : delta >= 0) ? 'good' : 'bad';
      return [span('change', `bic-change ${tone}`, text, { noted: true }), ...(label ? [` ${label}`] : [])];
    };
    let nodes;
    if (show === 'previous') {
      const previous = this.previous_value(result, measure);
      nodes = [span('value', '', previous === null ? '—' : await formatFigure(previous, pattern, localeOf(this)), { noted: previous !== null })];
    }
    else if (show === 'change') {
      nodes = delta === null ? [span('change', 'bic-change neutral', '—')] : change();
    }
    else {
      nodes = [span('value', this.rule_class(result, spec), await this.formatted_value(result, spec))];
      if (show === 'both' && delta !== null) {
        nodes.push(' (', ...change(), ')');
      }
    }
    this.contentElement.replaceChildren(...nodes);
    this.contentElement.removeAttribute('aria-hidden');
    this.contentElement.title = '';
    // The change is read with what it compares to: the label written, else "compared with the previous period"
    this.spokenElement.textContent = [
      delta !== null && ['change', 'both'].includes(show) && !label ? ` ${this.msg('scorecard.change')}` : '',
      noted_shown ? ` (${note})` : '',
    ].join('');
  }

  // The copy in a page a Host prints: the text it shows, in a <span>
  print_html() {
    return `<span${layoutAttributes(this, 'bic-print bic-print-bi-value')}>${escapeHtml(this.contentElement.textContent)}</span>`;
  }

}

drawBuiltin(declaration, { tag: 'bi-value', element: BiValue });
