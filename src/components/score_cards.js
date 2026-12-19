import { ChartElement, escapeHtml, formatValue, titleify } from './base_chart.js';
import { sparklinePoints } from './sparkline.js';
import { isNumberFormat, localizeDigits, readVariation, ruleOf, splitRules, variationBetween } from '../format.js';
import { answerColumn, comparisonNote, formatOf, labelKey, previousColumn, variationFormat } from '../answer.js';
import { localeOf } from '../i18n.js';
import { optionContext } from '../definition_context.js';
import { queryOf, setLevelClass } from '../registry.js';
import './definitions.js';
import { layoutAttributes } from '../print.js';
import { previousRange } from '../periods.js';
import { comparisonMethod, displayName, splitList } from '../query_spec.js';
import { loadLibrary } from './libraries.js';

// Formats: eur | pct | int | dec, a currency (usd, currency:USD), or a spreadsheet pattern such as '#,##0' /
// '$#,##0.0,"k"' (https://customformats.com/). `locale`: the one of the component.
async function format(value, pattern, locale) {
  if (!pattern || isNumberFormat(pattern) || typeof value !== 'number') {
    return formatValue(value, pattern, { locale });
  }
  // SSF, loaded the first time a pattern needs it: ssf.js next to bi-components.js (src/libraries.js)
  const ssf = await loadLibrary('ssf');
  // (in the separators of the language of the page: 7,4 and 29 683 in French)
  return localizeDigits(ssf.format(pattern, value), pattern, locale);
}


// What a key figure and a value in a sentence share: one measure, its format and its rules
class ValueElement extends ChartElement {

  get show_title() {
    return false;
  }

  // format="pct:bad<0.1:good>=0.3": the format, and the rules that color the value
  get format_rules() {
    return splitRules(this.getAttribute('format'));
  }

  // The class of the value: the level of the first rule it matches
  rule_class({ rows }, spec) {
    const level = ruleOf(rows[0]?.[spec.measures[0]], this.format_rules.rules);
    return level ? `bic-${level}` : '';
  }

  // A value is a single row: the first one when the query returns several rows.
  build_spec() {
    const spec = super.build_spec();
    return spec.mode === 'table' ? { ...spec, limit: 1 } : spec;
  }

  // The format of the measure: the one of the tag, else the one of its column
  measure_format(result, measure) {
    return this.format_rules.format || formatOf(result, measure);
  }

  async formatted_value(result, spec) {
    const measure = spec.measures[0];
    return this.compact_or(result.rows[0][measure], this.measure_format(result, measure));
  }

  // compact (a <score-card>): a big value shortened (€190.5K), the whole value in the tooltip of the card
  async compact_or(value, pattern) {
    if (this.hasAttribute('compact') && this.getAttribute('compact') !== 'false' && typeof value === 'number' && Math.abs(value) >= 10000 && pattern !== 'pct' && (!pattern || isNumberFormat(pattern))) {
      return this.format_value(value, pattern, { compact: true });
    }
    return format(value, pattern, localeOf(this));
  }

  async generate_html(result, spec) {
    const value = await this.formatted_value(result, spec);
    const level = this.rule_class(result, spec);
    this.contentElement.innerHTML = level ? `<span class="${level}">${escapeHtml(value)}</span>` : escapeHtml(value);
  }

}


// `sparkline` alone follows the option of the page, as `choice()` does in buildQuerySpec.
// `value` is undefined when the attribute is absent.
const follow = (value, option) => (value === undefined ? null : value === '' ? (option ?? null) : value);

// A rule colors the value: the color of its level, 14 % of it behind, as the badge
const RULE_CSS = ['good:success:#0b7a3e', 'bad:error:#c62a1f', 'warn:warning:#9a5b00'].map((rule) => {
  const [level, name, fallback] = rule.split(':');
  return `.bic-${level} { color: var(--bic-${name}, ${fallback}); background: color-mix(in srgb, var(--bic-${name}, ${fallback}) 14%, transparent); border-radius: .3em; padding: 0 .3em; }`;
}).join(' ');

const SPARKLINE_WIDTH = 120;
const SPARKLINE_HEIGHT = 28;


// What a key figure of a definition (src/registry.js, level figure: <score-card>) and a <bi-value> share: the
// queries of the value, of the period compared and of the trend, and what the card writes, as `figure`
class KeyFigure extends ValueElement {

  // The queries a card sends besides the one of its value:
  // - previous: with `table` and `compare`, the same query on the period of comparison. (With named
  //   measures the engine computes the comparison itself: `period_comparison_method` of the main query.)
  // - trend: the measure over time, for the sparkline. With table, the engine truncates the date column.
  extra_specs(spec) {
    const options = this.dashboard.filters.getOptions();
    const extras = {};
    const granularity = follow(this.attr('sparkline'), options.date_granularity ?? 'month');
    if (spec.mode === 'table') {
      const method = comparisonMethod(this.attr('compare'), options.period_comparison_method);
      // Without a selected period there is nothing to compare with
      const range = method && spec.date_range ? previousRange(spec.date_range, method) : null;
      if (range) {
        extras.previous = { ...spec, date_range: range };
      }
      if (granularity) {
        extras.trend = { ...spec, dimensions: [], attributes: [], date_granularity: granularity, sort_by: null, sort_ascending: true, limit: null };
      }
    }
    else if (granularity) {
      // sparkline-compare: the engine gives the period compared too, drawn dashed behind the line
      const compared = this.hasAttribute('sparkline-compare') && this.getAttribute('sparkline-compare') !== 'false';
      extras.trend = { ...spec, dimensions: null, date_granularity: granularity, ...(compared ? {} : { period_comparison_method: null }), sort_by: null, limit: null };
    }
    return extras;
  }

  // Up to three queries, sent together: with <source-api> they leave in one request.
  // Each has its own key: a connector drops the previous query of a key when a new one arrives, so three
  // queries with the key of the component would cancel each other.
  async get_data(spec) {
    const extras = this.extra_specs(spec);
    this.extras_json = JSON.stringify(extras);
    // A failed comparison or sparkline must not hide the value: the card is drawn without that part
    const optional = (name) => (extras[name] ? this.dashboard.query(extras[name], { key: `${this.uid}:${name}` }).catch(() => null) : null);
    const [result, previous, trend] = await Promise.all([super.get_data(spec), optional('previous'), optional('trend')]);
    // (the query of the trend says which column holds its periods: labelKey)
    return { ...result, previous, trend, trend_spec: extras.trend ?? null };
  }

  // `render` asks again when the query of the value changed. The comparison and the sparkline may change
  // alone (the option of the page they follow, their attribute): the last answer is then forgotten.
  forget_stale_extras() {
    if (!this.dashboard || !this.last_result) {
      return;
    }
    try {
      if (JSON.stringify(this.extra_specs(this.build_spec())) !== this.extras_json) {
        this.last_spec_json = undefined;
      }
    }
    catch {
      // an invalid query: `render` reports it
    }
  }

  on_change(change) {
    if (change.type === 'options') {
      this.forget_stale_extras();
    }
    super.on_change(change);
  }

  on_attributes_change(names) {
    this.forget_stale_extras();
    super.on_attributes_change(names);
  }

  // The variation against the period of comparison, { value, format } (readVariation), value null when there is
  // none. variation="absolute" (or "ratio") on the tag wins over the column of the measure.
  read_variation(result, measure, attr = this.getAttribute('variation')) {
    if (!result.previous) {
      return readVariation(result.rows[0], result, measure, { attr });
    }
    // Table mode: the same query on the period of comparison, a second answer
    const format = variationFormat(result, measure, attr);
    // The same SQL for both periods (duckdb-wasm gives it): no date column is known for this table,
    // the period did not apply and the variation would always be 0.
    if (result.meta?.sql && result.meta.sql === result.previous.meta?.sql) {
      return { value: null, format };
    }
    return { value: variationBetween(result.rows[0][measure], result.previous.rows?.[0]?.[measure], format), format };
  }

  // The change against the period compared, or null: its text, its tone (good="down": a cost or a churn rate, where
  // a decrease is the good news; good="none": no judgement), what a screen reader says ("+4.2% compared with the
  // previous period") and what the engine says of the comparison (`note`, comparisonNote)
  change_of(variation, measureFormat, note = null) {
    const delta = variation.value;
    if (delta === null) {
      return null;
    }
    const good = this.getAttribute('good');
    const label = this.getAttribute('compare-label');
    const written = this.format_variation(variation, measureFormat);
    // A change too small to be written ("0%", "-0.0%") is no change: said so, never in the colour of a fall
    if (!/[1-9]/.test(written)) {
      const text = this.msg('explorer.no_change');
      return { value: 0, text, tone: 'neutral', label: label || '', spoken: `${text} ${label || this.msg('scorecard.change')}`, note: note || null, none: true };
    }
    const tone = good === 'none' ? 'neutral' : (good === 'down' ? delta <= 0 : delta >= 0) ? 'good' : 'bad';
    return { value: delta, text: written, tone, label: label || '', spoken: `${written} ${label || this.msg('scorecard.change')}`, note: note || null };
  }

  with_delta(change, result, measure, pattern) {
    if (!change || change.none || !this.hasAttribute('delta') || this.getAttribute('delta') === 'false' || pattern === 'pct') {
      return change;
    }
    // From the two values, not from a column of change the engine may give as a ratio
    const row = result.rows[0];
    const before = result.previous ? result.previous.rows?.[0]?.[measure] : row?.[previousColumn(result, measure)];
    const absolute = { value: variationBetween(row?.[measure], before, 'absolute'), format: 'absolute' };
    // (no change: nothing to add to the 0%)
    if (absolute.value === null || absolute.value === 0) {
      return change;
    }
    const big = Math.abs(absolute.value) >= 10000 && this.hasAttribute('compact');
    const text = big ? `${absolute.value > 0 ? '+' : ''}${this.format_value(absolute.value, pattern, { compact: true })}` : this.format_variation(absolute, pattern);
    return { ...change, text: `${text} ${change.text}`, spoken: `${text} ${change.spoken}` };
  }

  // The trend of `sparkline`, or null: the points of its lines, and its first and last values with their period
  async trend_of(result, spec, pattern) {
    const rows = result.trend?.rows;
    if (!rows) {
      return null;
    }
    const measure = spec.measures[0];
    const values = rows.map((row) => (typeof row[measure] === 'number' && Number.isFinite(row[measure]) ? row[measure] : null));
    const column = previousColumn(result.trend, measure);
    const before = column ? rows.map((row) => (typeof row[column] === 'number' && Number.isFinite(row[column]) ? row[column] : null)) : [];
    const lines = sparklinePoints(values, SPARKLINE_WIDTH, SPARKLINE_HEIGHT, 2, before);
    if (!lines.length) {
      return null;
    }
    const previous = before.length ? sparklinePoints(before, SPARKLINE_WIDTH, SPARKLINE_HEIGHT, 2, values) : [];
    const time = labelKey(result.trend_spec);
    const describe = async (index) => {
      // (a period that is a number, such as a year, is written as it is: 2026, not 2,026)
      const at = time ? rows[index][time] : null;
      const period = typeof at === 'number' ? String(at) : this.format_value(at).replace(/T00:00:00(\.000)?Z?$/, '');
      return `${period === '—' ? '' : `${period}: `}${await format(values[index], pattern, localeOf(this))}`;
    };
    const title = `${await describe(values.findIndex((value) => value !== null))} → ${await describe(values.findLastIndex((value) => value !== null))}`;
    return { lines, previous, width: SPARKLINE_WIDTH, height: SPARKLINE_HEIGHT, title };
  }

  // What a key figure shows, for its definition to write (src/components/score_card.js)
  async figure_of(result, spec) {
    const measure = spec.measures[0];
    const pattern = this.measure_format(result, measure);
    const raw = result.rows[0][measure];
    return {
      measure,
      title: this.getAttribute('title') || answerColumn(result, measure)?.label || titleify(displayName(measure)),
      value: await this.formatted_value(result, spec),
      raw,
      format: pattern,
      rule: ruleOf(raw, this.format_rules.rules) || null,
      // Comparison (compare="year"): the variation versus the period compared; with delta, the change in the unit of
      // the measure before it (+€5,951 +3.2%)
      change: this.with_delta(this.change_of(this.read_variation(result, measure), pattern, comparisonNote(result, measure)), result, measure, pattern),
      trend: await this.trend_of(result, spec, pattern),
    };
  }

}

// The element of a definition of level figure: the library asks and computes, the definition writes
export function figureElement(definition) {
  return class DefinedFigure extends KeyFigure {

    get css() {
      return `${definition.figure.css || ''}\n${RULE_CSS}`;
    }

    // The query of the definition; one row with table, as every value
    build_spec() {
      const spec = queryOf(definition, this.attributes_map, this.query_state());
      return spec.mode === 'table' ? { ...spec, limit: 1 } : spec;
    }

    async generate_html(result, spec) {
      const figure = await this.figure_of(result, spec);
      const ctx = optionContext(result, { spec, attr: (name) => this.getAttribute(name), locale: localeOf(this), lang: this.language });
      this.contentElement.innerHTML = definition.figure.html(figure, ctx);
      this.update_choice(spec.measures[0]);
    }

    // sets="measure": a click writes the view value `measure` with the measure of the card (src/view.js); the card
    // is chosen while the view has it (or with the attribute selected, which a template writes)
    get follows_view() {
      return this.hasAttribute('sets');
    }

    update_choice(measure) {
      const name = this.getAttribute('sets');
      if (!name) {
        // (only a card that was a choice has something to take back)
        if (this.choosing) {
          this.removeAttribute('data-selected');
          this.removeAttribute('role');
        }
        return;
      }
      const chosen = this.hasAttribute('selected') || String(this.dashboard.filters.getView()[name] ?? '') === measure;
      this.toggleAttribute('data-selected', chosen);
      this.setAttribute('role', 'button');
      this.setAttribute('aria-pressed', String(chosen));
      if (this.tabIndex < 0) {
        this.tabIndex = 0;
      }
      if (!this.choosing) {
        this.choosing = (event) => {
          if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') {
            return;
          }
          event.preventDefault();
          const sets = this.getAttribute('sets');
          const own = splitList(this.getAttribute('measure'))[0];
          if (sets && own) {
            this.dashboard.filters.setView(sets, own);
          }
        };
        this.addEventListener('click', this.choosing);
        this.addEventListener('keydown', this.choosing);
      }
    }

  };
}

// <bi-value>: one figure in a sentence, of <bi-markdown> or of any text of the page. The value, its change against the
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
      nodes = [span('value', '', previous === null ? '—' : await format(previous, pattern, localeOf(this)), { noted: previous !== null })];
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

customElements.define('bi-value', BiValue);
setLevelClass('figure', figureElement);
