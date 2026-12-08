// Global filter components, plugged on `window.dashboard.filters`.
import { followDashboard, watchAttributes, escapeHtml, t } from './base_chart.js';
import { splitList } from '../query_spec.js';
import { layoutAttributes } from '../print.js';
import { presetRange } from '../periods.js';

const CSS = `
  :host { display: inline-flex; align-items: center; gap: .4em; color: var(--bic-fg, inherit); font-size: .9em; vertical-align: middle; }
  label { opacity: .75; }
  select, input, button {
    font: inherit; color: inherit; background: var(--bic-bg, #fff); border: 1px solid var(--bic-border, #d1d5db);
    border-radius: .4em; padding: .35em .6em; min-height: 2.2em; box-sizing: border-box;
  }
  .segments { display: inline-flex; }
  .segments button { border-radius: 0; margin-left: -1px; cursor: pointer; }
  .segments button:first-child { border-radius: .4em 0 0 .4em; margin-left: 0; }
  .segments button:last-child { border-radius: 0 .4em .4em 0; }
  button[aria-pressed="true"] { background: var(--bic-primary, #00bdd6); border-color: var(--bic-primary, #00bdd6); color: #fff; }
  input[type="checkbox"] { min-height: 0; width: 1.1em; height: 1.1em; accent-color: var(--bic-primary, #00bdd6); }
  .problem { color: var(--bic-error, #b91c1c); font-size: .9em; }
  /* Print: the filter as a line of text, "Region: North, South", not as a control */
  .bic-print-text { display: none; }
  @media print {
    label, select, input, button, .segments, .problem { display: none !important; }
    .bic-print-text { display: inline; }
  }
`;

const iso = (date) => date.toISOString().slice(0, 10);

class FilterElement extends HTMLElement {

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
      // `default="..."`: the value at start, when the dashboard has none yet (each page with a <source-api>
      // gets a new dashboard, so each page starts from its defaults)
      const text = this.getAttribute('default');
      if (text !== null && (this.current_value ?? null) === null) {
        const value = this.parse_default(text.trim());
        if (value !== null && value !== undefined) {
          this.current_value = value;
        }
      }
      this.unsubscribe?.();
      this.unsubscribe = dashboard.subscribe((change) => {
        if (this.reloads_on?.(change)) {
          this.reload();
        }
        // Not before the control is built: reload() calls update() once it is
        else if (this.watched_changes.includes(change.type) && this.built) {
          this.update();
        }
      });
      this.reload();
    });
    // An attribute changed by a script or a framework: the control is built again (its values too)
    this.stop_watching?.();
    this.stop_watching = watchAttributes(this, () => this.dashboard && this.reload());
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
    this.stop_watching?.();
    this.stop_following?.();
    this.unsubscribe?.();
  }

  // ---- Print ----

  // "Region: North, South": what the filter holds, as text (print_label and print_value of each filter)
  get print_text() {
    const label = this.print_label;
    return label ? `${label}: ${this.print_value}` : this.print_value;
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

// "2026-01-01" -> "1 Jan 2026" (in the language of the page)
const longDate = (day) => new Intl.DateTimeFormat(document.documentElement.lang || 'en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));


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
    return this.range_of(text);
  }

  // The label of a preset, in the language of the page
  static label(preset) {
    const labels = {
      all: t('Toute la période', 'All Time'),
      today: t("Aujourd'hui", 'Today'),
      yesterday: t('Hier', 'Yesterday'),
      wtd: t('Semaine en cours', 'Week to date'),
      last_week: t('Semaine dernière', 'Last week'),
      mtd: t('Mois en cours', 'Month To Date'),
      this_month: t('Mois en cours', 'Month To Date'),
      last_month: t('Mois dernier', 'Last month'),
      qtd: t('Trimestre en cours', 'Quarter to date'),
      this_quarter: t('Trimestre en cours', 'Quarter to date'),
      last_quarter: t('Trimestre dernier', 'Last quarter'),
      ytd: t('Année en cours', 'Year To Date'),
      this_year: t('Année en cours', 'Year To Date'),
      last_year: t('Année dernière', 'Last year'),
    };
    const count = /^(\d+)([dm])$/.exec(preset);
    if (count) {
      return count[2] === 'd' ? t(`${count[1]} derniers jours`, `Last ${count[1]} days`) : t(`${count[1]} derniers mois`, `Last ${count[1]} months`);
    }
    return labels[preset];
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
  // preset is left out, with a warning.
  get preset_choices() {
    const presets = [];
    for (const item of splitList(this.getAttribute('presets') || 'all,7d,30d,90d,365d,mtd,ytd')) {
      const [preset, ...label] = item.split(':');
      const value = preset.trim();
      if (presetRange(value, '2026-01-01') === undefined) {
        console.warn(`<${this.localName}>: "${value}" is not a preset. The presets are all, today, yesterday, <N>d, <N>m, wtd, last_week, mtd, last_month, qtd, last_quarter, ytd, last_year.`);
        continue;
      }
      presets.push({ value, label: label.join(':').trim() || PeriodFilter.label(value) || value });
    }
    return presets;
  }

  init() {
    this.shadowRoot.innerHTML = `
      <style>${CSS}</style>
      <select aria-label="${t('Période', 'Period')}">
        ${this.preset_choices.map(({ value, label }) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join('')}
        <option value="custom">${t('Personnalisée', 'Custom')}</option>
      </select>
      <input type="date" name="start" aria-label="${t('Début', 'Start')}">
      <input type="date" name="end" aria-label="${t('Fin', 'End')}">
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
    const preset = [...this.select.options].find((option) => JSON.stringify(this.range_of(option.value)) === JSON.stringify(range) && option.value !== 'custom');
    this.select.value = preset ? preset.value : 'custom';
    this.update_print_text();
  }

  get print_label() {
    return t('Période', 'Period');
  }

  get print_value() {
    const range = this.dashboard.filters.getDateRange();
    return range ? `${longDate(range[0])} – ${longDate(range[1])}` : PeriodFilter.presets.all;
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
    return this.option ? ['options'] : ['filters'];
  }

  // Values read from the data are read again when the data is reloaded or when the Host changes
  // the variables (another user profile means other allowed values).
  reloads_on(change) {
    const from_data = this.getAttribute('type') !== 'toggle' && !this.hasAttribute('choices');
    return from_data && (change.type === 'variables' || (change.type === 'sourcesReady' && change.reload));
  }

  get value() {
    return this.option ? this.dashboard.filters.getOptions()[this.option] : this.dashboard.filters.get(this.dimension);
  }

  // `default="year"` (an option; "true" / "false" for a toggle) or `default="Web"`, `default="Web, Store"` (a dimension)
  get current_value() {
    const { option, dimension } = this.drives;
    return option ? this.dashboard.filters.getOptions()[option] : this.dashboard.filters.get(dimension);
  }

  set current_value(value) {
    const { option, dimension } = this.drives;
    if (option) {
      this.dashboard.filters.setOption(option, value);
    }
    else {
      this.dashboard.filters.set(dimension, value);
    }
  }

  parse_default(text) {
    if (this.drives.option) {
      return text === 'true' ? true : text === 'false' ? false : text;
    }
    const values = splitList(text);
    return values.length > 1 ? values : (values[0] ?? null);
  }

  set value(value) {
    if (this.option) {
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
    const spec = {
      ...(table ? { table } : {}),  // no `table` key at all in semantic mode
      metrics: measure ? [measure] : [],
      dimensions: [this.dimension],
      filters: null,
      date_range: null,
      sort_by: this.dimension,
      sort_ascending: true,
    };
    const { rows } = await this.dashboard.query(spec);
    return rows.map((row) => ({ value: row[this.dimension], label: String(row[this.dimension]) }));
  }

  async init() {
    ({ dimension: this.dimension, option: this.option } = this.drives);
    this.type = this.getAttribute('type') || 'select';
    const label = this.getAttribute('label') ?? this.dimension ?? this.option;
    const id = 'control';
    this.error = undefined;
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
      }
      if (!this.choices.length && !this.error) {
        this.error = t('Aucune valeur disponible', 'No value available');
      }
      const choices = this.choices.map((choice, index) => ({ ...choice, index, label: escapeHtml(choice.label) }));
      if (this.type === 'segmented') {
        control = `<span class="segments" role="group" id="${id}">${choices.map((choice) => `<button type="button" data-index="${choice.index}">${choice.label}</button>`).join('')}</span>`;
      }
      else {
        control = `
          <select id="${id}" ${this.hasAttribute('multiple') ? 'multiple' : ''}>
            ${this.hasAttribute('multiple') ? '' : `<option value="">${t('Tous', 'All')}</option>`}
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
          this.value = this.value === value && !this.option ? null : value;
        }
      });
    }
    else {
      this.control.addEventListener('change', () => {
        const values = [...this.control.selectedOptions].filter((option) => option.value !== '').map((option) => this.choices[option.value].value);
        this.value = values.length > 1 ? values : (values[0] ?? null);
      });
    }
  }

  update() {
    const selected = [].concat(this.value ?? []);
    if (this.type === 'toggle') {
      this.control.checked = this.dimension ? selected.includes(this.getAttribute('value')) : this.value === true;
    }
    else if (this.type === 'segmented') {
      this.control.querySelectorAll('button').forEach((button) => {
        button.setAttribute('aria-pressed', String(selected.includes(this.choices[button.dataset.index].value)));
      });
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
      return value === true ? t('Oui', 'Yes') : t('Non', 'No');
    }
    const selected = [].concat(value ?? []);
    if (!selected.length) {
      return t('Tous', 'All');
    }
    // The label of a value when the filter has one ("day:Jour"), else the value
    return selected.map((item) => this.choices?.find((choice) => choice.value === item)?.label ?? String(item)).join(', ');
  }

}


// <value-filter dimension="region">: a filter on the values of a dimension
class ValueFilter extends ChoiceFilter {

  get drives() {
    return { dimension: this.getAttribute('dimension'), option: null };
  }

}


// <option-filter option="date_granularity">: a switch for an option of the page
class OptionFilter extends ChoiceFilter {

  get drives() {
    return { dimension: null, option: this.getAttribute('option') };
  }

}


customElements.define('period-filter', PeriodFilter);
customElements.define('value-filter', ValueFilter);
customElements.define('option-filter', OptionFilter);

export { PeriodFilter, ValueFilter, OptionFilter };
