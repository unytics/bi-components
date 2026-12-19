// Global filter components, plugged on `window.dashboard.filters`.
import { followDashboard, watchAttributes, escapeHtml, formatValue } from './base_chart.js';
import { MESSAGES_EVENT, languageOf, localeOf, msg } from '../i18n.js';
import { MAX_CONDITION_TEXT, isCondition, selectedValues, splitList } from '../query_spec.js';
import { requirementOf } from '../dashboard.js';
import { layoutAttributes } from '../print.js';
import { DEFAULT_PRESETS, PRESETS, isPreset, presetRange } from '../periods.js';

const CSS = `
  /* Safari on iOS enlarges text in a shadow root even where the page turns that off: keep the sizes written here */
  :host, * { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  /* Controls of one height, a visible edge; hover, focus and pressed states */
  :host {
    display: inline-flex; flex-wrap: wrap; align-items: center; gap: .25em .5em; max-width: 100%;
    color: var(--bic-fg, inherit); font-family: var(--bic-font, inherit); font-size: 1em; vertical-align: middle;
  }
  label { font-size: .8125em; font-weight: 500; color: var(--bic-muted, inherit); }
  /* One height (not a min-height) and no native look: Safari on iOS gives a select, a date and a button their own */
  select, input, button {
    font: inherit; font-size: .875em; line-height: 1.25; color: inherit; background-color: var(--bic-bg, #fff);
    border: 1px solid color-mix(in srgb, var(--bic-fg, currentColor) 28%, transparent);
    border-radius: var(--bic-radius, .25rem); padding: 0 .65em; height: 2.5em; margin: 0; max-width: 100%; box-sizing: border-box;
    vertical-align: middle; -webkit-appearance: none; appearance: none;
  }
  select {
    padding-right: 1.9em;
    background-image: linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%);
    background-position: right 1em center, right .7em center; background-size: .3em .3em; background-repeat: no-repeat;
  }
  select[multiple] { height: auto; padding: .3em .65em; background-image: none; }
  /* An empty date keeps its size (Safari on iOS shows nothing in it) */
  input[type="date"] { min-width: 8.75em; text-align: left; }
  input[type="date"]::-webkit-date-and-time-value { text-align: left; min-height: 1.25em; margin: 0; }
  input[type="date"]::-webkit-datetime-edit { padding: 0; }
  /* The two dates: on the line of the preset, or together on the next one, half of it each */
  .dates { display: inline-flex; gap: .5em; flex: 1 1 auto; max-width: 100%; }
  .dates input { flex: 1 1 0; width: auto; }
  select, button { cursor: pointer; }
  select:hover, input:hover, button:hover { border-color: color-mix(in srgb, var(--bic-fg, currentColor) 55%, transparent); }
  select:focus-visible, input:focus-visible, button:focus-visible { outline: 2px solid var(--bic-primary, #0e7490); outline-offset: 1px; position: relative; z-index: 1; }
  button:active { background-color: color-mix(in srgb, var(--bic-primary, #0e7490) 10%, var(--bic-bg, #fff)); }
  .segments { display: inline-flex; flex-wrap: wrap; max-width: 100%; }
  .segments button { border-radius: 0; margin-left: -1px; }
  .segments button:first-child { border-radius: var(--bic-radius, .25rem) 0 0 var(--bic-radius, .25rem); margin-left: 0; }
  .segments button:last-child { border-radius: 0 var(--bic-radius, .25rem) var(--bic-radius, .25rem) 0; }
  button[aria-pressed="true"] { background: var(--bic-primary, #0e7490); border-color: var(--bic-primary, #0e7490); color: var(--bic-bg, #fff); position: relative; }
  input[type="checkbox"] { height: 1.1em; width: 1.1em; padding: 0; -webkit-appearance: checkbox; appearance: auto; accent-color: var(--bic-primary, #0e7490); }
  .problem { color: var(--bic-error, #c62a1f); font-size: .8125em; }
  /* searchable: a text field with the matching values under it, and the selected ones as chips (multiple) */
  .combo { position: relative; display: inline-flex; flex-wrap: wrap; align-items: center; gap: .3em; }
  .chip { height: auto; min-height: 2em; padding: .15em .6em; border-radius: var(--bic-radius, .25rem); cursor: pointer; font-size: .8125em; }
  .chip span { opacity: .6; margin-left: .3em; }
  [role="listbox"] {
    position: absolute; top: calc(100% + .2em); left: 0; z-index: 10; min-width: 100%; max-height: 16em; overflow: auto;
    margin: 0; padding: .2em 0; list-style: none; box-sizing: border-box; background: var(--bic-bg, #fff);
    border: 1px solid var(--bic-border, #e3e0d5); border-radius: var(--bic-radius, .25rem); box-shadow: 0 2px 6px rgb(0 0 0 / .08);
  }
  [role="listbox"][hidden] { display: none; }
  [role="option"] { padding: .55em .75em; cursor: pointer; white-space: nowrap; }
  [role="option"].active { background: color-mix(in srgb, var(--bic-primary, #0e7490) 18%, transparent); }
  [role="option"][aria-selected="true"] { font-weight: 600; }
  [role="option"][aria-selected="true"]::after { content: " ✓"; color: var(--bic-primary, #0e7490); }
  .more { padding: .4em .75em; color: var(--bic-muted, inherit); font-size: .8125em; }
  /* type="range": two numbers over a slider with two thumbs (two range inputs stacked) */
  .range { display: inline-flex; align-items: center; gap: .4em; flex-wrap: wrap; }
  .range input[type="number"] { width: 6.5em; }
  .range output { color: var(--bic-muted, inherit); font-size: .8125em; white-space: nowrap; }
  .slider { position: relative; display: inline-block; width: 10em; height: 2.5em; }
  .slider::before, .fill { content: ""; position: absolute; top: 50%; height: 4px; margin-top: -2px; border-radius: 2px; }
  .slider::before { left: 0; right: 0; background: var(--bic-border, #e3e0d5); }
  .fill { background: var(--bic-primary, #0e7490); }
  .slider input[type="range"] {
    position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; min-height: 0;
    background: none; pointer-events: none; -webkit-appearance: none; appearance: none;
  }
  .slider input[type="range"]::-webkit-slider-runnable-track { background: none; }
  .slider input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none; pointer-events: auto; width: 1.1em; height: 1.1em; border-radius: 50%; cursor: pointer;
    background: var(--bic-primary, #0e7490); border: 2px solid var(--bic-bg, #fff);
  }
  .slider input[type="range"]::-moz-range-track { background: none; }
  .slider input[type="range"]::-moz-range-thumb {
    pointer-events: auto; width: 1em; height: 1em; border-radius: 50%; cursor: pointer;
    background: var(--bic-primary, #0e7490); border: 2px solid var(--bic-bg, #fff);
  }
  /* type="text": a text field with a clear button inside */
  .text-field { position: relative; display: inline-flex; align-items: center; }
  .text-field input { padding-right: 2.5em; }
  .text-field .clear { position: absolute; z-index: 1; right: 0; border: 0; background: none; height: 2.5em; min-width: 2.5em; padding: 0; cursor: pointer; color: var(--bic-muted, inherit); }
  .text-field .clear[hidden] { display: none; }
  /* Print: the filter as a line of text, "Region: North, South", not as a control */
  .bic-print-text { display: none; }
  @media print {
    label, select, input, button, output, .segments, .combo, [role="listbox"], .range, .text-field, .dates, .problem { display: none !important; }
    .bic-print-text { display: inline; }
  }
`;

// At most this many values are drawn in the list of a searchable filter: the first that match
const MAX_MATCHES = 200;

// The id of an entry of the list: an index of the values, or -1 for "All"
const choiceId = (index) => (index < 0 ? 'choice-all' : `choice-${index}`);

// A label as it is searched: lower case, without accents ("Évry" is found with "evry")
const searchable = (text) => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const iso = (date) => date.toISOString().slice(0, 10);

// A condition as text, on paper: "10 – 100", "≥ 10", "contains “dup”", in the language of `element`
function conditionText(value, format, element) {
  if ('contains' in value) {
    return msg('filter.contains', { text: value.contains }, element);
  }
  const [from, to] = value.between.map((end) => (end === null ? null : formatValue(end, format, { locale: localeOf(element) })));
  return from === null ? `≤ ${to}` : to === null ? `≥ ${from}` : `${from} – ${to}`;
}

class FilterElement extends HTMLElement {

  // A text of the dictionary, in the language of the filter (i18n.js)
  msg(key, params) {
    return msg(key, params, languageOf(this));
  }

  // A number in the locale of the filter
  format_value(value, format) {
    return formatValue(value, format, { locale: localeOf(this) });
  }

  connectedCallback() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
    }
    this.stop_following?.();
    this.stop_following = followDashboard((dashboard) => {
      if (!this.isConnected) {
        return;
      }
      this.dashboard = dashboard;
      this.register_requirement();
      // `default="..."`: the value at start, when the dashboard has none yet (each page with a <source-api>
      // gets a new dashboard, so each page starts from its defaults)
      // (not for a value of the view, <option-filter variable>: its default is what it shows until the viewer picks
      // one, never written, so that a default that changes, such as the grain of the period, keeps changing)
      const text = this.getAttribute('default');
      if (text !== null && !this.drives?.variable && (this.current_value ?? null) === null) {
        const value = this.parse_default(text.trim());
        if (value !== null && value !== undefined) {
          this.current_value = value;
        }
      }
      this.unsubscribe?.();
      this.unsubscribe = dashboard.subscribe((change) => {
        // (the variables may bring texts of the dictionary: messages)
        if (this.reloads_on?.(change) || (change.type === 'variables' && this.built)) {
          this.reload();
        }
        // Not before the control is built: reload() calls update() once it is
        else if (this.watched_changes.includes(change.type) && this.built) {
          this.update();
        }
      });
      this.reload();
    });
    // setMessages (i18n.js): the control is built again, with the new texts
    this.on_messages ||= () => this.built && this.reload();
    document.addEventListener(MESSAGES_EVENT, this.on_messages);
    // An attribute changed by a script or a framework: the control is built again (its values too)
    this.stop_watching?.();
    this.stop_watching = watchAttributes(this, () => {
      if (this.dashboard) {
        this.register_requirement();
        this.reload();
      }
    });
  }

  // required: while this filter has no value, the components of the page wait (see filters.require in
  // dashboard.js). installDashboard registers the filters of the page; this one is registered again when it
  // is connected later, and released when it leaves.
  register_requirement() {
    this.release_requirement?.();
    this.release_requirement = undefined;
    const requirement = this.hasAttribute('required') ? requirementOf(this) : null;
    if (requirement) {
      this.release_requirement = this.dashboard.filters.require(requirement.key, requirement.label, this);
    }
  }

  // (Re)builds the control. The latest call wins when several overlap.
  async reload() {
    const token = this.reload_token = (this.reload_token || 0) + 1;
    await this.init();
    if (token === this.reload_token) {
      this.built = true;
      this.update();
    }
  }

  disconnectedCallback() {
    document.removeEventListener(MESSAGES_EVENT, this.on_messages);
    this.stop_watching?.();
    this.stop_following?.();
    this.unsubscribe?.();
    this.release_requirement?.();
    this.release_requirement = undefined;
  }

  // ---- Print ----

  // "Region: North, South": what the filter holds, as text (print_label and print_value of each filter)
  get print_text() {
    const label = this.print_label;
    return label ? this.msg('filter.print', { label, value: this.print_value }) : this.print_value;
  }

  // Kept up to date with the control (`update`), shown only on paper
  update_print_text() {
    let element = this.shadowRoot.querySelector('.bic-print-text');
    if (!element) {
      element = Object.assign(document.createElement('span'), { className: 'bic-print-text' });
      this.shadowRoot.append(element);
    }
    element.textContent = this.print_text;
  }

  // In a page a Host prints (sandbox): the same text
  print_html() {
    return `<span${layoutAttributes(this, 'bic-print bic-print-filter')}>${escapeHtml(this.dashboard ? this.print_text : '')}</span>`;
  }

}

// "2026-01-01" -> "1 Jan 2026" (in the locale of `element`)
function longDate(day, element) {
  const options = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' };
  let format;
  try {
    format = new Intl.DateTimeFormat(localeOf(element), options);
  }
  catch {
    format = new Intl.DateTimeFormat('en', options);
  }
  return format.format(new Date(`${day}T00:00:00Z`));
}


// <period-filter presets="all,30d,90d,ytd" max="2026-11-30"></period-filter>
// Quick presets + start / end dates, plugged on `filters.setDateRange`.
// `max` is the reference day of the presets ("today" when omitted).
// `default="90d"` (a preset) or `default="2026-06-01, 2026-11-29"`: the period at start.
class PeriodFilter extends FilterElement {

  get watched_changes() {
    return ['dateRange'];
  }

  get current_value() {
    return this.dashboard.filters.getDateRange();
  }

  set current_value(range) {
    this.dashboard.filters.setDateRange(range);
  }

  parse_default(text) {
    const dates = splitList(text);
    if (dates.length === 2 && dates.every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))) {
      return dates;
    }
    const range = this.range_of(text);
    if (range === undefined) {
      console.warn(`<${this.localName}>: default="${text}" is neither a preset nor two dates (default="2026-06-01, 2026-11-30"): the period is left open.`);
    }
    return range;
  }

  // The label of a preset in the language of `element` (the keys period.<preset>, period.days and period.months
  // of the dictionary), undefined for a word that is not a preset
  static label(preset, element) {
    const count = /^(\d+)([dm])$/.exec(preset);
    if (count) {
      return msg(count[2] === 'd' ? 'period.days' : 'period.months', { n: count[1] }, element);
    }
    const key = { this_month: 'mtd', this_quarter: 'qtd', this_year: 'ytd' }[preset] || preset;
    return PRESETS.includes(key) ? msg(`period.${key}`, {}, element) : undefined;
  }

  // The day the presets end on: `max`, or today (in UTC, as the dates of the period)
  get today() {
    return this.getAttribute('max') || iso(new Date());
  }

  // preset -> ["YYYY-MM-DD", "YYYY-MM-DD"] | null (all) | undefined (not a preset)
  range_of(preset) {
    return presetRange(preset, this.today);
  }

  // presets="last_month:Previous month, ytd": the presets offered, with their label. A word that is not a
  // preset is left out, with a warning. The preset of `default` is offered too, after the others, when the list
  // does not hold it: default="last_month" shows « Last month », not « Custom ».
  get preset_choices() {
    const presets = [];
    for (const item of splitList(this.getAttribute('presets') || DEFAULT_PRESETS.join(','))) {
      const [preset, ...label] = item.split(':');
      const value = preset.trim();
      if (!isPreset(value)) {
        console.warn(`<${this.localName}>: "${value}" is not a preset. The presets are ${PRESETS.slice(0, 3).join(', ')}, <N>d, <N>m, ${PRESETS.slice(3).join(', ')}.`);
        continue;
      }
      presets.push({ value, label: label.join(':').trim() || PeriodFilter.label(value, this) || value });
    }
    const initial = (this.getAttribute('default') || '').trim();
    if (initial && !initial.includes(',') && isPreset(initial) && !presets.some(({ value }) => JSON.stringify(this.range_of(value)) === JSON.stringify(this.range_of(initial)))) {
      presets.push({ value: initial, label: PeriodFilter.label(initial, this) || initial });
    }
    return presets;
  }

  init() {
    this.shadowRoot.innerHTML = `
      <style>${CSS}</style>
      <select aria-label="${escapeHtml(this.msg('period.label'))}">
        ${this.preset_choices.map(({ value, label }) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join('')}
        <option value="custom">${escapeHtml(this.msg('period.custom'))}</option>
      </select>
      <span class="dates">
        <input type="date" name="start" aria-label="${escapeHtml(this.msg('period.start'))}">
        <input type="date" name="end" aria-label="${escapeHtml(this.msg('period.end'))}">
      </span>
    `;
    [this.select, this.start, this.end] = this.shadowRoot.querySelectorAll('select, input');
    this.select.addEventListener('change', () => {
      if (this.select.value !== 'custom') {
        this.dashboard.filters.setDateRange(this.range_of(this.select.value) ?? null);
      }
    });
    for (const input of [this.start, this.end]) {
      input.addEventListener('change', () => {
        if (this.start.value && this.end.value && this.start.value <= this.end.value) {
          this.dashboard.filters.setDateRange([this.start.value, this.end.value]);
        }
      });
    }
  }

  update() {
    const range = this.dashboard.filters.getDateRange();
    this.start.value = range?.[0] || '';
    this.end.value = range?.[1] || '';
    const preset = Array.from(this.select.options).find((option) => JSON.stringify(this.range_of(option.value)) === JSON.stringify(range) && option.value !== 'custom');
    this.select.value = preset ? preset.value : 'custom';
    this.update_print_text();
  }

  get print_label() {
    return this.msg('period.label');
  }

  get print_value() {
    const range = this.dashboard.filters.getDateRange();
    return range ? `${longDate(range[0], this)} – ${longDate(range[1], this)}` : PeriodFilter.label('all', this);
  }

}


// <value-filter dimension="region" type="select" choices="Nord, Sud" label="Région" multiple>
// <value-filter dimension="channel" type="segmented" table="sales">      (choices read from the data)
// <value-filter dimension="region">                                    (semantic mode: values asked to the Host)
// <option-filter option="show_forecast" type="toggle" label="Forecast">
// <option-filter option="date_granularity" type="segmented" choices="day:Day, month:Month">
//
// <value-filter> drives `filters.set(dimension, ...)`, <option-filter> a global option of the page:
// `filters.setOption(option, ...)`. The two share this class: `dimension` or `option` is set by each.
class ChoiceFilter extends FilterElement {

  // What the control drives: the dimension (<value-filter>) or the option (<option-filter>)
  get drives() {
    return {};
  }

  get watched_changes() {
    return this.variable ? ['view'] : this.option ? ['options'] : ['filters'];
  }

  // Values read from the data are read again when the data is reloaded or when the Host changes
  // the variables (another user profile means other allowed values).
  // With depends-on, they are also read again when the filters they depend on change.
  reloads_on(change) {
    const from_data = this.getAttribute('type') !== 'toggle' && !this.hasAttribute('choices');
    if (from_data && this.hasAttribute('depends-on') && ['filters', 'dateRange'].includes(change.type)) {
      return JSON.stringify(this.narrowing) !== this.narrowed_with;
    }
    return from_data && (change.type === 'variables' || (change.type === 'sourcesReady' && change.reload));
  }

  // depends-on="country, brand": the values offered are those left by the filters on these dimensions, as they
  // are (a value, a list or a condition). depends-on="*": by every other filter, and by the period.
  get narrowing() {
    const names = splitList(this.getAttribute('depends-on'));
    const every = names.includes('*');
    const filters = Object.entries(this.dashboard.filters.getAll())
      .filter(([dimension]) => dimension !== this.dimension && (every || names.includes(dimension)));
    return {
      filters: filters.length ? Object.fromEntries(filters) : null,
      date_range: every ? this.dashboard.filters.getDateRange() : null,
    };
  }

  get value() {
    if (this.variable) {
      const value = this.dashboard.filters.getView()[this.variable];
      const text = this.getAttribute('default');
      return value ?? (text === null ? undefined : this.parse_default(text.trim()));
    }
    return this.option ? this.dashboard.filters.getOptions()[this.option] : this.dashboard.filters.get(this.dimension);
  }

  // `default="year"` (an option; "true" / "false" for a toggle) or `default="Web"`, `default="Web, Store"` (a dimension)
  get current_value() {
    const { option, dimension, variable } = this.drives;
    if (variable) {
      return this.dashboard.filters.getView()[variable];
    }
    return option ? this.dashboard.filters.getOptions()[option] : this.dashboard.filters.get(dimension);
  }

  set current_value(value) {
    const { option, dimension, variable } = this.drives;
    if (variable) {
      this.dashboard.filters.setView(variable, value);
    }
    else if (option) {
      this.dashboard.filters.setOption(option, value);
    }
    else {
      this.dashboard.filters.set(dimension, value);
    }
  }

  parse_default(text) {
    if (this.drives.option || this.drives.variable) {
      return text === 'true' ? true : text === 'false' ? false : text;
    }
    const values = splitList(text);
    return values.length > 1 ? values : (values[0] ?? null);
  }

  set value(value) {
    if (this.variable) {
      this.dashboard.filters.setView(this.variable, value);
    }
    else if (this.option) {
      this.dashboard.filters.setOption(this.option, value);
    }
    else {
      this.dashboard.filters.set(this.dimension, value);
    }
  }

  // choices="value:Label, other" or, without the attribute, the distinct values of the dimension,
  // asked to the connector: a query with one dimension and no measure. It works with `table="..."`
  // and in semantic mode (no other attribute needed; `measure` is optional).
  async load_choices() {
    if (this.hasAttribute('choices')) {
      return splitList(this.getAttribute('choices')).map((choice) => {
        const [value, label] = choice.split(':');
        return { value: value.trim(), label: (label || value).trim() };
      });
    }
    const table = this.getAttribute('table');
    const measure = this.getAttribute('measure');
    if (!this.dimension) {
      return [];
    }
    const narrowing = this.narrowing;
    this.narrowed_with = JSON.stringify(narrowing);
    const spec = {
      ...(table ? { table } : {}),  // no `table` key at all in semantic mode
      measures: measure ? [measure] : [],
      dimensions: [this.dimension],
      ...narrowing,
      sort_by: this.dimension,
      sort_ascending: true,
    };
    const { rows } = await this.dashboard.query(spec);
    return rows.map((row) => ({ value: row[this.dimension], label: String(row[this.dimension]) }));
  }

  async init() {
    ({ dimension: this.dimension, option: this.option, variable: this.variable } = this.drives);
    this.type = this.getAttribute('type') || 'select';
    const label = this.getAttribute('label') ?? this.dimension ?? this.option ?? this.variable;
    const id = 'control';
    this.error = undefined;
    this.load_failed = false;
    let control;
    if (this.type === 'toggle') {
      control = `<input type="checkbox" id="${id}">`;
    }
    else {
      try {
        this.choices = await this.load_choices();
      }
      catch (error) {
        // Never a silently empty control: the reason is shown next to it
        console.warn(`<${this.localName}>: could not load the values of ${this.dimension}`, error);
        this.choices = [];
        this.error = error?.message || String(error);
        this.load_failed = true;
      }
      if (!this.choices.length && !this.error) {
        this.error = this.msg('filter.no_value');
      }
      const choices = this.choices.map((choice, index) => ({ ...choice, index, label: escapeHtml(choice.label) }));
      if (this.type === 'segmented') {
        control = `<span class="segments" role="group" id="${id}">${choices.map((choice) => `<button type="button" data-index="${choice.index}">${choice.label}</button>`).join('')}</span>`;
      }
      else if (this.is_searchable) {
        // The list is drawn while typing, from this.choices: a list of thousands of values is never in the page
        control = `
          <span class="combo">
            <span class="chips"></span>
            <input id="${id}" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="choices"
              autocomplete="off" spellcheck="false" placeholder="${escapeHtml(this.hasAttribute('multiple') ? this.msg('filter.search') : this.msg('filter.all'))}">
            <ul id="choices" role="listbox" ${this.hasAttribute('multiple') ? 'aria-multiselectable="true"' : ''} aria-label="${escapeHtml(label || '')}" hidden></ul>
          </span>`;
      }
      else {
        control = `
          <select id="${id}" ${this.hasAttribute('multiple') ? 'multiple' : ''}>
            ${this.hasAttribute('multiple') || this.variable ? '' : `<option value="">${escapeHtml(this.msg('filter.all'))}</option>`}
            ${choices.map((choice) => `<option value="${choice.index}">${choice.label}</option>`).join('')}
          </select>`;
      }
    }
    const problem = this.error ? `<span class="problem" role="alert">${escapeHtml(this.error)}</span>` : '';
    this.shadowRoot.innerHTML = `<style>${CSS}</style>${label ? `<label for="${id}">${escapeHtml(label)}</label>` : ''}${control}${problem}`;
    this.dataset.state = this.error ? 'error' : 'ready';
    this.control = this.shadowRoot.getElementById(id);

    if (this.type === 'toggle') {
      // A toggle is a boolean option, or a filter on a fixed value: <value-filter dimension="channel" value="Web" type="toggle">
      this.control.addEventListener('change', () => {
        const on = this.dimension ? this.getAttribute('value') : true;
        this.value = this.control.checked ? on : (this.dimension ? null : false);
      });
    }
    else if (this.type === 'segmented') {
      this.control.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (button) {
          const value = this.choices[button.dataset.index].value;
          // Options always keep a value; a dimension filter is removed by a second click
          this.value = this.value === value && !this.option && !this.variable ? null : value;
        }
      });
    }
    else if (this.is_searchable) {
      this.init_search();
    }
    else {
      this.control.addEventListener('change', () => {
        const values = Array.from(this.control.selectedOptions).filter((option) => option.value !== '').map((option) => this.choices[option.value].value);
        this.value = values.length > 1 ? values : (values[0] ?? null);
      });
    }
    this.drop_values_not_offered();
  }

  // depends-on: a selected value the new list no longer offers is removed, once, after the values are loaded
  // (a city of another country). A condition (a range, a text) is kept: it is not a value of the list.
  drop_values_not_offered() {
    if (!this.dimension || !this.hasAttribute('depends-on') || this.load_failed) {
      return;
    }
    const offered = new Set(this.choices.map((choice) => JSON.stringify(choice.value)));
    const selected = selectedValues(this.value);
    const kept = selected.filter((value) => offered.has(JSON.stringify(value)));
    if (kept.length !== selected.length) {
      this.value = kept.length > 1 ? kept : (kept[0] ?? null);
    }
  }

  get is_searchable() {
    return this.hasAttribute('searchable') && this.getAttribute('searchable') !== 'false' && this.type === 'select';
  }

  // searchable: a combobox. Typing filters the list on the labels, ignoring case and accents; the arrows move,
  // Enter selects, Escape closes. With multiple, the selected values are chips, removed by a click or Backspace.
  init_search() {
    const input = this.control;
    const list = this.shadowRoot.getElementById('choices');
    const multiple = this.hasAttribute('multiple');
    this.search = { input, list, chips: this.shadowRoot.querySelector('.chips'), matches: [], active: -1 };
    const open = (state) => {
      list.hidden = !state;
      input.setAttribute('aria-expanded', String(state));
      if (state) {
        this.draw_matches();
      }
      else {
        input.removeAttribute('aria-activedescendant');
        this.update();  // the field shows the selection again
      }
    };
    const move = (step) => {
      const { matches } = this.search;
      if (matches.length) {
        this.search.active = (this.search.active + step + matches.length) % matches.length;
        this.draw_active();
      }
    };
    input.addEventListener('input', () => {
      this.search.active = 0;
      open(true);
    });
    input.addEventListener('click', () => open(list.hidden));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (list.hidden) {
          this.search.active = 0;
          open(true);
        }
        else {
          move(event.key === 'ArrowDown' ? 1 : -1);
        }
      }
      else if (event.key === 'Enter') {
        event.preventDefault();
        const index = this.search.matches[this.search.active];
        if (!list.hidden && index !== undefined) {
          this.pick(index);
          if (!multiple) {
            open(false);
          }
        }
        else if (!multiple && !input.value.trim()) {
          this.value = null;  // an empty field, the list closed: every value
        }
      }
      else if (event.key === 'Escape') {
        if (!list.hidden) {
          event.preventDefault();
          open(false);
        }
      }
      else if (event.key === 'Backspace' && multiple && !input.value) {
        const selected = selectedValues(this.value);
        if (selected.length) {
          this.unpick(selected.at(-1));
        }
      }
    });
    input.addEventListener('blur', () => {
      if (!multiple && !input.value.trim() && selectedValues(this.value).length) {
        this.value = null;
      }
      open(false);
    });
    // A click in the list must not take the focus from the field
    list.addEventListener('mousedown', (event) => event.preventDefault());
    list.addEventListener('click', (event) => {
      const item = event.target.closest('[role="option"]');
      if (item) {
        this.pick(Number(item.dataset.index));
        if (!multiple) {
          open(false);
        }
      }
    });
    this.search.chips.addEventListener('click', (event) => {
      const chip = event.target.closest('.chip');
      if (chip) {
        this.unpick(selectedValues(this.value)[chip.dataset.position]);
        input.focus();
      }
    });
  }

  // The values whose label contains the text typed, the first MAX_MATCHES of them (indexes in this.choices)
  draw_matches() {
    const { input, list } = this.search;
    // A single value shows its label in the field: the whole list is offered until something else is typed
    const selected = selectedValues(this.value);
    const shown = !this.hasAttribute('multiple') && this.choices.some((choice) => choice.label === input.value && selected.includes(choice.value));
    const text = shown ? '' : searchable(input.value.trim());
    const matches = [];
    let count = 0;
    this.choices.forEach((choice, index) => {
      if (searchable(choice.label).includes(text)) {
        count += 1;
        if (matches.length < MAX_MATCHES) {
          matches.push(index);
        }
      }
    });
    // A single value: "All" first, until something is typed
    if (!this.hasAttribute('multiple') && !text) {
      matches.unshift(-1);
    }
    this.search.matches = matches;
    this.search.active = Math.min(Math.max(this.search.active, 0), matches.length - 1);
    list.innerHTML = matches.map((index) => (index < 0
      ? `<li role="option" id="${choiceId(index)}" data-index="-1" aria-selected="${selected.length === 0}">${escapeHtml(this.msg('filter.all'))}</li>`
      : `<li role="option" id="${choiceId(index)}" data-index="${index}" aria-selected="${selected.includes(this.choices[index].value)}">${escapeHtml(this.choices[index].label)}</li>`)).join('')
      + (count > matches.length ? `<li class="more" aria-hidden="true">${escapeHtml(this.msg('filter.more', { n: this.format_value(count - matches.length) }))}</li>` : '')
      + (count === 0 ? `<li class="more" aria-hidden="true">${escapeHtml(this.msg('filter.no_match'))}</li>` : '');
    this.draw_active();
  }

  draw_active() {
    const { input, list, matches, active } = this.search;
    list.querySelectorAll('.active').forEach((item) => item.classList.remove('active'));
    const item = matches[active] === undefined ? null : list.querySelector(`#${choiceId(matches[active])}`);
    if (item) {
      item.classList.add('active');
      item.scrollIntoView?.({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', item.id);
    }
    else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  // A value chosen in the list: the value (single), or added to / removed from the selection (multiple)
  pick(index) {
    const value = index < 0 ? null : this.choices[index].value;
    if (!this.hasAttribute('multiple')) {
      this.value = value;
      return;
    }
    const selected = selectedValues(this.value);
    if (selected.includes(value)) {
      this.unpick(value);
      return;
    }
    const next = [...selected, value];
    this.value = next.length > 1 ? next : next[0];
    this.search.input.value = '';
    this.draw_matches();
  }

  // A value removed from the selection (a chip)
  unpick(value) {
    const next = selectedValues(this.value).filter((one) => one !== value);
    this.value = next.length > 1 ? next : (next[0] ?? null);
  }

  update_search(selected) {
    const { input, list, chips } = this.search;
    const label = (value) => {
      const choice = this.choices.find((one) => one.value === value);
      return choice ? choice.label : String(value);
    };
    if (this.hasAttribute('multiple')) {
      chips.innerHTML = selected.map((value, position) => `<button type="button" class="chip" data-position="${position}" aria-label="${escapeHtml(this.msg('filter.remove', { value: label(value) }))}">${escapeHtml(label(value))}<span aria-hidden="true">×</span></button>`).join('');
    }
    else if (this.shadowRoot.activeElement !== input || list.hidden) {
      input.value = selected.length ? label(selected[0]) : '';
    }
    if (!list.hidden) {
      this.draw_matches();
    }
  }

  update() {
    // Only values: a condition ({ between }, { contains }) set by another control selects nothing here
    const selected = selectedValues(this.value);
    if (this.type === 'toggle') {
      this.control.checked = this.dimension ? selected.includes(this.getAttribute('value')) : this.value === true;
    }
    else if (this.type === 'segmented') {
      this.control.querySelectorAll('button').forEach((button) => {
        button.setAttribute('aria-pressed', String(selected.includes(this.choices[button.dataset.index].value)));
      });
    }
    else if (this.is_searchable) {
      this.update_search(selected);
    }
    else {
      for (const option of this.control.options) {
        option.selected = option.value === '' ? selected.length === 0 : selected.includes(this.choices[option.value].value);
      }
    }
    this.update_print_text();
  }

  get print_label() {
    return this.getAttribute('label') ?? this.getAttribute('dimension') ?? this.getAttribute('option');
  }

  get print_value() {
    const value = this.value;
    if (this.type === 'toggle' && !this.dimension) {
      return value === true ? this.msg('filter.yes') : this.msg('filter.no');
    }
    if (isCondition(value)) {
      return conditionText(value, this.getAttribute('format'), this);
    }
    const selected = [].concat(value ?? []);
    if (!selected.length) {
      return this.msg('filter.all');
    }
    // The label of a value when the filter has one ("day:Jour"), else the value
    return selected.map((item) => this.choices?.find((choice) => choice.value === item)?.label ?? String(item)).join(', ');
  }

}


// <value-filter dimension="region">: a filter on the values of a dimension
// <value-filter dimension="amount" type="range" table="orders" step="10" format="eur">: from and to, a condition
//   { between: [from, to] }; an end left at its bound is null
// <value-filter dimension="customer_name" type="text">: { contains: text }
class ValueFilter extends ChoiceFilter {

  get drives() {
    return { dimension: this.getAttribute('dimension'), option: null };
  }

  get condition_type() {
    const type = this.getAttribute('type');
    return type === 'range' || type === 'text' ? type : null;
  }

  // A range or a text reads no list: only a range without min and max reads its bounds again, as a list
  // reads its values
  reloads_on(change) {
    if (this.condition_type === 'range' && !(this.hasAttribute('min') && this.hasAttribute('max'))) {
      return change.type === 'variables' || (change.type === 'sourcesReady' && change.reload);
    }
    return this.condition_type ? false : super.reloads_on(change);
  }

  // default="10, 100" (a range; an end may be empty: "10,"), default="dup" (a text)
  parse_default(text) {
    if (this.condition_type === 'text') {
      return text ? { contains: text } : null;
    }
    if (this.condition_type === 'range') {
      const ends = text.split(',').map((end) => (end.trim() === '' ? null : Number(end.trim())));
      return ends.length === 2 && ends.every((end) => end === null || Number.isFinite(end)) && ends.some((end) => end !== null) ? { between: ends } : null;
    }
    return super.parse_default(text);
  }

  async init() {
    if (!this.condition_type) {
      return super.init();
    }
    ({ dimension: this.dimension, option: this.option } = this.drives);
    this.type = this.condition_type;
    const label = this.getAttribute('label') ?? this.dimension;
    this.error = undefined;
    const control = this.type === 'range' ? await this.range_control() : `
      <span class="text-field">
        <input id="control" type="text" maxlength="${MAX_CONDITION_TEXT}" autocomplete="off" placeholder="${escapeHtml(this.msg('filter.contains_placeholder'))}">
        <button type="button" class="clear" aria-label="${escapeHtml(this.msg('filter.clear'))}" hidden>×</button>
      </span>`;
    const problem = this.error ? `<span class="problem" role="alert">${escapeHtml(this.error)}</span>` : '';
    this.shadowRoot.innerHTML = `<style>${CSS}</style>${label ? `<label for="control">${escapeHtml(label)}</label>` : ''}${control}${problem}`;
    this.dataset.state = this.error ? 'error' : 'ready';
    this.control = this.shadowRoot.getElementById('control');
    if (this.type === 'text') {
      this.init_text();
    }
    else if (!this.error) {
      this.init_range();
    }
  }

  // The bounds of a range: min and max, or read from the data with table (one query, min and max of the
  // dimension). Without table, min and max are needed.
  async range_bounds() {
    const written = ['min', 'max'].map((name) => (this.hasAttribute(name) ? Number(this.getAttribute(name)) : undefined));
    if (written.every((end) => end !== undefined)) {
      return written;
    }
    const table = this.getAttribute('table');
    if (!table) {
      throw new Error(this.msg('filter.range_needs_bounds'));
    }
    const measures = [`min(${this.dimension})`, `max(${this.dimension})`];
    const { rows } = await this.dashboard.query({ table, measures, dimensions: [], filters: null, date_range: null });
    return measures.map((measure, index) => written[index] ?? Number(rows[0]?.[measure]));
  }

  async range_control() {
    try {
      this.bounds = await this.range_bounds();
      if (!this.bounds.every(Number.isFinite) || this.bounds[0] > this.bounds[1]) {
        throw new Error(this.msg('filter.invalid_bounds', { bounds: this.bounds.join(', ') }));
      }
    }
    catch (error) {
      console.warn(`<${this.localName}>: no range for ${this.dimension}`, error);
      this.error = error?.message || String(error);
      return '';
    }
    const [min, max] = this.bounds;
    const step = escapeHtml(this.getAttribute('step') || 'any');
    const limits = `min="${min}" max="${max}" step="${step}"`;
    const [from, to] = [escapeHtml(this.msg('filter.from')), escapeHtml(this.msg('filter.to'))];
    return `
      <span class="range" role="group">
        <input id="control" type="number" name="from" ${limits} aria-label="${from}">
        <span class="slider"><span class="fill"></span>
          <input type="range" name="low" ${limits} aria-label="${from}">
          <input type="range" name="high" ${limits} aria-label="${to}">
        </span>
        <input type="number" name="to" ${limits} aria-label="${to}">
        <output aria-live="polite"></output>
      </span>`;
  }

  // Two number fields over a slider with two thumbs. Moving a thumb shows the values; the filter is set on
  // `change` only (the thumb released, Enter, leaving a field), never on each move.
  init_range() {
    const [from, low, high, to] = this.shadowRoot.querySelectorAll('.range input');
    const [min, max] = this.bounds;
    this.range = { from, low, high, to };
    const clamp = (value, fallback) => (value === '' || !Number.isFinite(Number(value)) ? fallback : Math.min(max, Math.max(min, Number(value))));
    low.addEventListener('input', () => {
      if (Number(low.value) > Number(high.value)) {
        low.value = high.value;
      }
      this.show_range(Number(low.value), Number(high.value));
    });
    high.addEventListener('input', () => {
      if (Number(high.value) < Number(low.value)) {
        high.value = low.value;
      }
      this.show_range(Number(low.value), Number(high.value));
    });
    const commit = (start, end) => {
      const ends = [start <= min ? null : start, end >= max ? null : end];
      this.value = ends.every((one) => one === null) ? null : { between: ends };
      this.show_range(start, end);
    };
    for (const slider of [low, high]) {
      slider.addEventListener('change', () => commit(Number(low.value), Number(high.value)));
    }
    for (const field of [from, to]) {
      field.addEventListener('change', () => {
        let start = clamp(from.value, min);
        let end = clamp(to.value, max);
        if (start > end) {
          [start, end] = [end, start];
        }
        commit(start, end);
      });
    }
  }

  show_range(start, end) {
    const { from, low, high, to } = this.range;
    const [min, max] = this.bounds;
    [from.value, low.value, high.value, to.value] = [start, start, end, end].map(String);
    const format = this.getAttribute('format');
    this.shadowRoot.querySelector('.range output').textContent = `${this.format_value(start, format)} – ${this.format_value(end, format)}`;
    const share = (value) => (max > min ? ((value - min) / (max - min)) * 100 : 0);
    const fill = this.shadowRoot.querySelector('.fill');
    fill.style.left = `${share(start)}%`;
    fill.style.right = `${100 - share(end)}%`;
  }

  // A text field: the filter is set 400 ms after the last key, or on Enter. An empty text removes it.
  init_text() {
    const input = this.control;
    const clear = this.shadowRoot.querySelector('.clear');
    const commit = () => {
      clearTimeout(this.typing);
      const text = input.value.trim();
      clear.hidden = !input.value;
      const value = text ? { contains: text } : null;
      if (JSON.stringify(value) !== JSON.stringify(this.value ?? null)) {
        this.value = value;
      }
    };
    input.addEventListener('input', () => {
      clear.hidden = !input.value;
      clearTimeout(this.typing);
      this.typing = setTimeout(commit, 400);
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        commit();
      }
    });
    clear.addEventListener('click', () => {
      input.value = '';
      commit();
      input.focus();
    });
  }

  update() {
    if (!this.condition_type) {
      return super.update();
    }
    const value = this.value;
    if (this.type === 'text') {
      const text = isCondition(value) && 'contains' in value ? value.contains : '';
      if (this.shadowRoot.activeElement !== this.control) {
        this.control.value = text;
      }
      this.shadowRoot.querySelector('.clear').hidden = !this.control.value;
    }
    else if (this.range) {
      const [min, max] = this.bounds;
      const numbers = isCondition(value) && 'between' in value && value.between.every((end) => end === null || typeof end === 'number');
      const [start, end] = numbers ? value.between : [null, null];
      this.show_range(Math.max(min, start ?? min), Math.min(max, end ?? max));
    }
    this.update_print_text();
  }

}


// <option-filter option="date_granularity">: a switch for an option of the page
class OptionFilter extends ChoiceFilter {

  // option="date_granularity": an option of the page; variable="grain": a value of the view (src/view.js), that
  // attributes read as $grain
  get drives() {
    const variable = this.getAttribute('variable');
    return { dimension: null, option: variable ? null : this.getAttribute('option'), variable: variable || null };
  }

}


customElements.define('period-filter', PeriodFilter);
customElements.define('value-filter', ValueFilter);
customElements.define('option-filter', OptionFilter);

export { PeriodFilter, ValueFilter, OptionFilter };
