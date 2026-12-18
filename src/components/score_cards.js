import { ChartElement, escapeHtml, formatValue, titleify } from './base_chart.js';
import { sparklinePoints } from './sparkline.js';
import { isNumberFormat, localizeDigits, readVariation, ruleOf, splitRules, variationBetween } from '../format.js';
import { answerColumn, comparisonNote, formatOf, labelKey, previousColumn, variationFormat } from '../answer.js';
import { localeOf } from '../i18n.js';
import { layoutAttributes } from '../print.js';
import { previousRange } from '../periods.js';
import { comparisonMethod, displayName } from '../query_spec.js';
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
    return format(result.rows[0][measure], this.measure_format(result, measure), localeOf(this));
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


class ScoreCard extends ValueElement {

  // Left-aligned, as a column of figures: the label, the figure (tabular, never cut), its change and its trend
  get css() {
    return `
      /* (a container: the figure gets smaller in a narrow card, rather than cut. Never wider than its cell:
         three cards side by side on a phone stay in their columns rather than run into each other) */
      :host { display: block; container-type: inline-size; min-width: min(8em, 100%); }
      .container { text-align: left; }
      p { margin: 0; }
      .title { font-size: .8125em; font-weight: 500; line-height: 1.35; color: var(--bic-muted, inherit); }
      .value { font-size: 2em; font-weight: 600; line-height: 1.15; letter-spacing: -.01em; margin-top: .15rem; white-space: pre-line; }
      .value code { font: inherit; font-variant-numeric: tabular-nums; white-space: nowrap; }
      @container (width < 14em) { .value { font-size: 1.5em; } }
      /* Narrower: the figure follows the width of the card (about 6em for "€1,121,103"), and wraps as a last resort */
      @container (width < 10em) { .value { font-size: clamp(.9em, 15cqi, 1.25em); } .value code { white-space: normal; overflow-wrap: anywhere; } }
      .delta-row { margin-top: .3rem; font-size: .8125em; line-height: 1.35; }
      .delta { display: inline-block; padding: 0 .35em; border-radius: calc(var(--bic-radius, .25rem) * .75); font-weight: 600; white-space: nowrap; }
      .delta.good { color: var(--bic-success, #0b7a3e); background: color-mix(in srgb, var(--bic-success, #0b7a3e) 12%, transparent); }
      .delta.bad { color: var(--bic-error, #c62a1f); background: color-mix(in srgb, var(--bic-error, #c62a1f) 12%, transparent); }
      .delta.neutral { background: color-mix(in srgb, currentColor 8%, transparent); }
      .delta-label, .target-text { color: var(--bic-muted, inherit); }
      .sparkline { display: block; margin: .5rem 0 0; width: 100%; max-width: 100%; height: 28px; overflow: visible; }
      .sparkline polyline { fill: none; stroke: var(--bic-primary, #0e7490); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
      .target { margin: .6rem 0 0; }
      .target-bar { height: 4px; border-radius: 2px; overflow: hidden; background: color-mix(in srgb, currentColor 10%, transparent); }
      .target-fill { height: 100%; border-radius: 2px; background: var(--bic-primary, #0e7490); }
      .target.reached .target-fill { background: var(--bic-success, #0b7a3e); }
      .target-text { margin-top: .3rem; font-size: .8125em; }
      ${RULE_CSS}
    `;
  }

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
      extras.trend = { ...spec, dimensions: null, date_granularity: granularity, period_comparison_method: null, sort_by: null, limit: null };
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
  read_variation(result, measure) {
    const attr = this.getAttribute('variation');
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

  // `note`: what the engine says of the comparison (comparisonNote), shown only on hover (title) and given to screen
  // readers as the description of the badge; nothing more is written on the card.
  badge_html(variation, measureFormat, note = null) {
    const delta = variation.value;
    if (delta === null) {
      return '';
    }
    // good="down": a cost or a churn rate, where a decrease is the good news. good="none": no judgement.
    const good = this.getAttribute('good');
    const tone = good === 'none' ? 'neutral' : (good === 'down' ? delta <= 0 : delta >= 0) ? 'good' : 'bad';
    const label = this.getAttribute('compare-label');
    // Read as a whole by a screen reader: "+4.2% compared with the previous period" (the badge alone says "+4.2%")
    const text = this.format_variation(variation, measureFormat);
    const spoken = `${text} ${label || this.msg('scorecard.change')}`;
    const noted = note ? escapeHtml(note) : '';
    return `<p class="delta-row"${noted ? ` title="${noted}"` : ''}><span class="delta ${delta < 0 ? 'down' : 'up'} ${tone}" role="img" aria-label="${escapeHtml(spoken)}"${noted ? ` aria-description="${noted}"` : ''}>${escapeHtml(text)}</span>${label ? ` <span class="delta-label" aria-hidden="true">${escapeHtml(label)}</span>` : ''}</p>`;
  }

  // An inline SVG: a card stays light, without ECharts.
  async sparkline_html(result, spec, pattern) {
    const rows = result.trend?.rows;
    if (!rows) {
      return '';
    }
    const measure = spec.measures[0];
    const values = rows.map((row) => (typeof row[measure] === 'number' && Number.isFinite(row[measure]) ? row[measure] : null));
    const lines = sparklinePoints(values, SPARKLINE_WIDTH, SPARKLINE_HEIGHT);
    if (!lines.length) {
      return '';
    }
    // First and last values, with their period: for screen readers and the tooltip
    const time = labelKey(result.trend_spec);
    const describe = async (index) => {
      // (a period that is a number, such as a year, is written as it is: 2026, not 2,026)
      const at = time ? rows[index][time] : null;
      const period = typeof at === 'number' ? String(at) : this.format_value(at).replace(/T00:00:00(\.000)?Z?$/, '');
      return `${period === '—' ? '' : `${period}: `}${await format(values[index], pattern, localeOf(this))}`;
    };
    const title = escapeHtml(`${await describe(values.findIndex((value) => value !== null))} → ${await describe(values.findLastIndex((value) => value !== null))}`);
    return `
      <svg class="sparkline" part="sparkline" viewBox="0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}" preserveAspectRatio="none" width="${SPARKLINE_WIDTH}" height="${SPARKLINE_HEIGHT}" role="img" aria-label="${title}">
        <title>${title}</title>
        ${lines.map((points) => `<polyline points="${points}"></polyline>`).join('')}
      </svg>
    `;
  }

  // target="1200000": a thin progress bar and "82% of target". target="1200000:Budget": "82% of Budget".
  // The bar is full and green from 100 %.
  target_html(value) {
    // A number as a whole: "1,200,000" or "1.2M" draws nothing, rather than the progress to 1
    const written = this.getAttribute('target') || '';
    const colon = written.indexOf(':');
    const raw = (colon === -1 ? written : written.slice(0, colon)).trim();
    const label = colon === -1 ? '' : written.slice(colon + 1).trim();
    const target = raw ? Number(raw) : NaN;
    if (!Number.isFinite(target) || target <= 0 || typeof value !== 'number' || !Number.isFinite(value)) {
      return '';
    }
    const percent = Math.round((value / target) * 100);
    const filled = Math.max(0, Math.min(100, percent));
    const share = this.format_value(percent / 100, 'pct');
    const text = label ? this.msg('scorecard.target_named', { share, label }) : this.msg('scorecard.target', { share });
    return `
      <div class="target${value >= target ? ' reached' : ''}">
        <div class="target-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${filled}" aria-label="${escapeHtml(text)}">
          <div class="target-fill" style="width: ${value >= target ? 100 : Math.min(filled, 99)}%"></div>
        </div>
        <p class="target-text">${escapeHtml(text)}</p>
      </div>
    `;
  }

  async generate_html(result, spec) {
    const measure = spec.measures[0];
    const title = this.getAttribute('title') || answerColumn(result, measure)?.label || titleify(displayName(measure));
    const value = await this.formatted_value(result, spec);
    const pattern = this.measure_format(result, measure);
    // Comparison (compare="year"): colored badge with the variation versus the comparison period
    const badge = this.badge_html(this.read_variation(result, measure), pattern, comparisonNote(result, measure));
    const sparkline = await this.sparkline_html(result, spec, pattern);
    const level = this.rule_class(result, spec);
    this.contentElement.innerHTML = `
      <div class="container" part="card" role="group" aria-labelledby="bic-card-title">
        <p class="title" part="label" id="bic-card-title">${escapeHtml(title)}</p>
        <p class="value" part="value"><code${level ? ` class="${level}"` : ''}>${escapeHtml(value)}</code></p>
        ${badge}
        ${sparkline}
        ${this.target_html(result.rows[0][measure])}
      </div>
    `;
  }

}

// <bi-value>: one figure in a sentence, of <bi-markdown> or of any text of the page. The value, its change against the
// period of comparison (a sign and a percentage, no arrow: the sign is text, never a colour alone), or both, as
// `show` says. Inline: no title, no overlay, no skeleton; each state is a short text, and words for screen readers.
class BiValue extends ScoreCard {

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
      const tone = good === 'none' || delta === 0 ? 'neutral' : (good === 'down' ? delta <= 0 : delta >= 0) ? 'good' : 'bad';
      return [span('change', `bic-change ${tone}`, this.format_variation(variation, pattern), { noted: true }), ...(label ? [` ${label}`] : [])];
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

customElements.define('score-card', ScoreCard);
customElements.define('bi-value', BiValue);
