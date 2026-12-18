import { ChartElement, escapeHtml } from './base_chart.js';
import { columnLabel, parseFormat, readVariation, ruleOf } from '../format.js';
import { answerColumn, comparisonNote, formatOf, previousColumn, variationColumn } from '../answer.js';
import { namedIn, splitList } from '../query_spec.js';
import { toCsv } from '../export.js';
import { sparklinePoints } from './sparkline.js';
import {
  barOf, columnScale, linkNames, linkOf, pageOf, pickColumns, searchRows, shareOf, sparklineSeries, sparklineSpec, totalsSpec,
} from './table_helpers.js';
import { measureCells, pageGrid, pivotCsv, pivotGrid, pivotSpecs, rowDimensions, searchGrid } from './pivot.js';


// <data-table by="store_code" attributes="city, brand" measure="revenue, gross_margin" format="revenue:eur">
// - columns are always displayed in the declared order: dimensions, attributes, measures
// - click on a column header to sort, click on a row to filter the other components
//   (Ctrl / Cmd + click to select several rows)
// - totals: a total row, computed by the engine with a second query
// - search: a search box, which filters the rows already loaded
// - page-size: the rows loaded are shown by pages
// - format="revenue:eur:bar, price:heatmap, growth:pct:delta": after the number format of a column, how to draw
//   its cells: a bar behind the number, a shade of the cell, a signed and colored value. format="eur": every measure
// - breakdown-by="channel": a pivot table, one group of columns per value of channel (pivot.js)
// - subtotals: with two dimensions or more in `by`, a subtotal row before each group, which opens and closes
// - compare (named measures): a column "Δ" next to each measure, its variation versus the comparison period
// - format="rate:pct:bad<0.1:good>=0.3": a color when a value crosses a threshold (the first rule that matches)
// - format="revenue:eur:sparkline": a column after the measure with its line over time, per `sparkline` (a grain,
//   else the date_granularity option of the page): one more query for every row, sent once the rows are there
// - format="store:14em": the width of a column
// - link="https://shop.example.com/stores/{store}": the first column named is a link, with the values of the row
// - the dimensions stay in view when the table scrolls sideways

// A flag is on when the attribute is there, unless it says "false"
const on = (value) => value !== undefined && value !== 'false';

// `sparkline` alone or absent: the option of the page, else month
const GRAINS = ['day', 'week', 'month', 'quarter', 'year'];
const SPARKLINE_WIDTH = 80;
const SPARKLINE_HEIGHT = 20;

// What a pivot table adds to the style of a table: two header rows that stay in view together, subtotal rows
const PIVOT_CSS = `
  thead.bic-pivot { position: sticky; top: 0; z-index: 1; background: var(--bic-bg, #fff); }
  thead.bic-pivot th { position: static; }
  th.bic-group { text-align: center; }
  tr.bic-subtotal:not(.selected) td { background: color-mix(in srgb, currentColor 4%, transparent); }
  tr.bic-subtotal td { font-weight: 600; }
  .bic-toggle { padding: 0 .4em 0 0; font: inherit; line-height: 1; color: inherit; background: none; border: 0; cursor: pointer; }
  .bic-toggle:focus-visible { outline: 2px solid var(--bic-primary, #0e7490); outline-offset: 1px; }
`;


class DataTable extends ChartElement {

  get multi_measures() {
    return true;
  }

  get css() {
    // With a search box or pages, the table scrolls between them: they stay in view
    return `
      ${this.has_tools ? '.bic-scroll' : '.bic-content'} { overflow: auto; max-height: ${this.length_of('max-height', this.getAttribute('max-height'), 'none')}; }
      table { width: 100%; border-collapse: collapse; font-size: .9375em; line-height: 1.4; font-variant-numeric: tabular-nums; }
      /* break-word, not anywhere: a column is as wide as its longest word at least ("South" never becomes "Sout h" in
         a narrow frame: the table scrolls instead); only a word longer than the whole line is cut */
      th, td { border-bottom: 1px solid var(--bic-border, #e3e0d5); padding: .5em .75em; text-align: left; overflow-wrap: break-word; vertical-align: top; }
      th:first-child, td:first-child { padding-left: 0; }
      th:last-child, td:last-child { padding-right: 0; }
      th {
        position: sticky; top: 0; background: var(--bic-bg, #fff); cursor: pointer; user-select: none; white-space: nowrap;
        font-size: .8667em; font-weight: 600; color: var(--bic-muted, inherit); vertical-align: bottom;
        border-bottom-color: color-mix(in srgb, var(--bic-fg, currentColor) 45%, transparent);
      }
      th:hover { color: var(--bic-primary, #0e7490); }
      th:not([data-column]) { cursor: default; color: var(--bic-muted, inherit); }
      /* A sortable header is a button that looks like its text */
      th button.bic-sort { all: unset; cursor: pointer; display: inline; white-space: inherit; }
      th button.bic-sort:focus-visible { outline: 2px solid var(--bic-primary, #0e7490); outline-offset: 2px; border-radius: .2em; }
      td.number, th.number { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
      tbody tr[data-value] { cursor: pointer; }
      tbody tr:hover { background: color-mix(in srgb, currentColor 5%, transparent); }
      tbody tr.selected { background: color-mix(in srgb, var(--bic-primary, #0e7490) 14%, transparent); box-shadow: inset 2px 0 0 var(--bic-primary, #0e7490); }
      /* (a line drawn as a shadow: the border of a sticky cell does not follow it when borders are collapsed) */
      /* Only theme variables: the cells follow light and dark themes */
      td.bar {
        --bar: linear-gradient(to right, transparent var(--bar-from), var(--bar-color) var(--bar-from), var(--bar-color) var(--bar-to), transparent var(--bar-to));
        --bar-color: color-mix(in srgb, var(--bic-primary, #0e7490) 22%, transparent);
        --bar-line: color-mix(in srgb, currentColor 35%, transparent);
        /* (as wide as the text of the cell, which has .75em of padding on each side) */
        background: var(--bar) center / calc(100% - 1.5em) 1.5em no-repeat;
        min-width: 7em;  /* room for a bar next to a short number */
      }
      td.bar.centered { background: linear-gradient(var(--bar-line), var(--bar-line)) center / 1px 100% no-repeat, var(--bar) center / calc(100% - 1.5em) 1.5em no-repeat; }
      td.up { color: var(--bic-success, #0b7a3e); }
      td.down { color: var(--bic-error, #c62a1f); }
      td.bic-none { text-align: center; color: var(--bic-muted, inherit); }
      .bic-tools { margin-bottom: .5em; }
      .bic-search {
        box-sizing: border-box; width: 100%; max-width: 20em; height: 2.5em; margin: 0; padding: 0 .65em; font: inherit; font-size: .875em; line-height: 1.25; -webkit-appearance: none; appearance: none;
        color: inherit; background: var(--bic-bg, transparent); border: 1px solid color-mix(in srgb, var(--bic-fg, currentColor) 30%, transparent); border-radius: var(--bic-radius, .25rem);
      }
      .bic-search:focus-visible { outline: 2px solid var(--bic-primary, #0e7490); outline-offset: -1px; }
      .bic-foot { display: flex; flex-wrap: wrap; align-items: center; gap: .5em 1em; margin-top: .5em; font-size: .8125em; }
      .bic-note { color: var(--bic-muted, inherit); }
      .bic-pager { display: flex; align-items: center; gap: .6em; margin-left: auto; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .bic-pager button {
        min-width: 2.25em; min-height: 2.25em; padding: 0 .75em; font: inherit; line-height: 1; color: inherit; background: var(--bic-bg, transparent);
        border: 1px solid var(--bic-border, #e3e0d5); border-radius: var(--bic-radius, .25rem); cursor: pointer;
      }
      .bic-pager button:hover:not(:disabled) { color: var(--bic-primary, #0e7490); border-color: currentColor; }
      .bic-pager button:focus-visible { outline: 2px solid var(--bic-primary, #0e7490); outline-offset: 1px; }
      .bic-pager button:disabled { opacity: .4; cursor: default; }
      .bic-tools[hidden], .bic-foot[hidden], .bic-pager[hidden] { display: none; }
      tfoot td { position: sticky; bottom: 0; background: var(--bic-bg, #fff); font-weight: 600; border-bottom: 0; box-shadow: inset 0 1px 0 color-mix(in srgb, var(--bic-fg, currentColor) 45%, transparent); }
      /* Rules: the color of the level on the text, 14 % of it behind (as the badge of a score card). After delta: a rule wins */
      td.bic-good { color: var(--bic-success, #0b7a3e); background-color: color-mix(in srgb, var(--bic-success, #0b7a3e) 14%, transparent); }
      td.bic-bad { color: var(--bic-error, #c62a1f); background-color: color-mix(in srgb, var(--bic-error, #c62a1f) 14%, transparent); }
      td.bic-warn { color: var(--bic-warning, #9a5b00); background-color: color-mix(in srgb, var(--bic-warning, #9a5b00) 14%, transparent); }
      th.bic-wide { white-space: normal; }
      td.bic-spark { padding-top: .3em; padding-bottom: 0; width: ${SPARKLINE_WIDTH}px; }
      .bic-spark svg { display: block; overflow: visible; }
      .bic-spark polyline { fill: none; stroke: var(--bic-primary, #0e7490); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
      a.bic-link { color: var(--bic-primary, #0e7490); }
      /* Frozen dimensions (a table wider than its box): above the cells that scroll under them, the corner above all */
      th { z-index: 2; }
      th.bic-frozen { z-index: 3; }
      td.bic-frozen { position: sticky; z-index: 1; background-color: var(--bic-bg, #fff); }
      tfoot td.bic-frozen { z-index: 2; }
      tbody tr:hover > td.bic-frozen { background-image: linear-gradient(color-mix(in srgb, currentColor 6%, transparent), color-mix(in srgb, currentColor 6%, transparent)); }
      tbody tr.selected > td.bic-frozen { background-image: linear-gradient(color-mix(in srgb, var(--bic-primary, #0e7490) 22%, transparent), color-mix(in srgb, var(--bic-primary, #0e7490) 22%, transparent)); }
      .bic-frozen.bic-edge { box-shadow: inset -1px 0 0 var(--bic-border, #e3e0d5); }
      /* A pivot: its header sticks as a whole, above the frozen cells; its frozen header cells stick to the left */
      table > thead.bic-pivot { z-index: 3; }
      table > thead.bic-pivot th.bic-frozen { position: sticky; background: var(--bic-bg, #fff); }
      /* Print: the whole table, out of its scroll box (its header then repeats on each sheet), no search, no pages */
      @media print {
        :host { break-inside: auto; }
        .bic-scroll, .bic-content { max-height: none !important; overflow: visible !important; }
        th, tfoot td, td.bic-frozen { position: static; }
        tr { break-inside: avoid; }
        .bic-tools, .bic-foot { display: none !important; }
      }
    ` + (this.is_pivot ? PIVOT_CSS : '');
  }

  init_html() {
    super.init_html();
    // The arrow of a subtotal row opens and closes its group. Caught first: a click on it does not filter.
    this.contentElement.addEventListener('click', (event) => {
      const toggle = event.target.closest('.bic-toggle');
      if (toggle) {
        event.stopPropagation();
        this.toggle_group(toggle.dataset.key);
      }
    }, true);
    this.contentElement.addEventListener('click', (event) => {
      // A link opens its page, through the connector (in a sandboxed frame, the Host decides): the row is not selected
      const link = event.target.closest('a.bic-link');
      if (link) {
        event.preventDefault();
        if (typeof this.dashboard?.open === 'function') {
          Promise.resolve(this.dashboard.open(link.href)).catch((error) => console.error(error));
        }
        return;
      }
      const header = event.target.closest('th');
      const row = event.target.closest('tbody tr');
      const pager = event.target.closest('.bic-pager button');
      if (pager) {
        this.page = (this.page || 0) + (pager.classList.contains('bic-next') ? 1 : -1);
        this.redraw();
        this.contentElement.querySelector('.bic-scroll').scrollTop = 0;
      }
      else if (header?.dataset.column !== undefined) {
        // Same column again: reverse the order
        const ascending = this.sort?.sort_by === header.dataset.column ? !this.sort.sort_ascending : false;
        this.sort = { sort_by: header.dataset.column, sort_ascending: ascending };
        this.page = 0;
        this.render();
      }
      // (a row of frozen figures filters nothing)
      else if (row && this.by && !this.frozen && this.row_values?.[row.dataset.index] !== undefined) {
        const value = this.row_values[row.dataset.index];
        this.dashboard.filters.toggle(this.by, value, { multi: event.ctrlKey || event.metaKey });
      }
    });
    // Frozen dimensions follow the width of the table
    this.resize_observer = new ResizeObserver(() => this.freeze());
    this.resize_observer.observe(this);
    // The search text is local to the table: it is not a filter of the page, and nothing is asked again
    this.contentElement.addEventListener('input', (event) => {
      if (event.target.matches('.bic-search')) {
        this.search_text = event.target.value;
        this.page = 0;
        this.redraw();
      }
    });
  }

  // Draws the last answer again, without asking the engine
  redraw() {
    if (this.drawn) {
      this.generate_html(...this.drawn);
    }
  }

  build_spec() {
    return { ...super.build_spec(), ...(this.sort || {}) };
  }

  get has_totals() {
    return on(this.attr('totals'));
  }

  get has_search() {
    return on(this.attr('search'));
  }

  // 0: every row on one page
  get page_size() {
    const size = parseInt(this.getAttribute('page-size'), 10);
    return size > 0 ? size : 0;
  }

  // What is drawn around the table
  get has_tools() {
    return this.has_search || this.page_size > 0 || this.is_pivot;
  }

  get default_breakdown_limit() {
    return 12;  // a year of months
  }

  get pivot_breakdown() {
    return (this.attr('breakdown-by') || '').trim() || null;
  }

  get has_subtotals() {
    return on(this.attr('subtotals'));
  }

  // A pivot table: values of a dimension in columns, or subtotals (with two dimensions or more)
  get is_pivot() {
    return Boolean(this.pivot_breakdown) || (this.has_subtotals && splitList(this.attr('by')).length >= 2);
  }

  // The rows, and with `totals` the total row: two queries sent together (one request with <source-api>).
  // The second has its own key: a connector drops the previous query of a key when a new one arrives, so
  // with the key of the component the two would cancel each other.
  async get_data(spec) {
    if (this.is_pivot) {
      return this.get_pivot_data(spec);
    }
    const rows = this.dashboard.query(spec, { key: this.uid });
    const totals_spec = this.has_totals ? totalsSpec(spec) : null;
    if (!totals_spec) {
      return this.with_sparklines(await rows, spec);
    }
    // A total that fails does not hide the rows: the table is drawn without its total row
    const totals = this.dashboard.query(totals_spec, { key: `${this.uid}:totals` }).catch(() => null);
    const [result, total] = await Promise.all([rows, totals]);
    return this.with_sparklines({ ...result, totals: total?.rows?.[0] ? total : undefined }, spec);
  }

  // The grain of the sparklines: the `sparkline` attribute, else the date_granularity option of the page, else month
  get sparkline_grain() {
    const value = (this.getAttribute('sparkline') || '').trim();
    const option = this.dashboard?.filters.getOptions().date_granularity;
    return GRAINS.includes(value) ? value : GRAINS.includes(option) ? option : 'month';
  }

  // The measures with a sparkline (format="revenue:eur:sparkline")
  sparkline_measures(spec) {
    const words = parseFormat(this.getAttribute('format')).entries.filter((entry) => entry.sparkline).map((entry) => entry.column);
    return words.length ? pickColumns(words, spec.measures || []) : [];
  }

  // Once the rows are there, one query for the lines of every row. The table is drawn without waiting for it,
  // then again when it comes back; if it fails, the column stays empty.
  with_sparklines(result, spec) {
    const measures = this.sparkline_measures(spec);
    const grain = this.sparkline_grain;
    this.sparkline_asked = this.sparkline_stamp(spec);
    const trend = sparklineSpec(spec, measures, result.rows || [], grain);
    if (!trend) {
      return result;
    }
    const answer = { ...result, sparklines: undefined };
    this.dashboard.query(trend, { key: `${this.uid}:sparkline` })
      .then((lines) => sparklineSeries(lines, trend, measures), () => null)
      .then((series) => {
        answer.sparklines = series;
        if (this.drawn?.[0] === answer) {
          this.redraw();
        }
      });
    return answer;
  }

  // What the sparklines ask: their measures and their grain
  sparkline_stamp(spec) {
    const measures = this.sparkline_measures(spec);
    return JSON.stringify(measures.length ? [measures, this.sparkline_grain] : []);
  }

  // The sparklines are not part of the query of the rows: when they change alone (`format`, `sparkline`, the
  // option of the page they follow), the last answer is forgotten, or `render` would draw it again
  forget_stale_sparklines() {
    try {
      if (this.last_result && this.sparkline_asked !== this.sparkline_stamp(this.build_spec())) {
        this.last_result = undefined;
      }
    }
    catch {
      // an invalid query: `render` reports it
    }
  }

  on_attributes_change(names) {
    // A new order given by the page replaces the one chosen by clicking a column
    if (names.some((name) => /sort|order/.test(name))) {
      this.sort = undefined;
    }
    // The total row is not part of the query of the rows: without this, `render` would draw the last answer again
    if (names.includes('totals') || names.includes('subtotals')) {
      this.last_result = undefined;
    }
    this.forget_stale_sparklines();
    super.on_attributes_change(names);
  }

  on_change(change) {
    if (change.type === 'options') {
      this.forget_stale_sparklines();
    }
    super.on_change(change);
  }

  // The search box and the pager are made once: made again with the new texts (the search text is kept)
  reset_texts() {
    super.reset_texts();
    if (this.contentElement.querySelector('.bic-scroll')) {
      this.contentElement.replaceChildren();
    }
  }

  generate_html(result, spec) {
    if (result.pivot) {
      return this.generate_pivot_html(result, spec);
    }
    const { rows, totals } = result;
    if (result !== this.drawn?.[0]) {
      this.page = 0;  // another answer (a filter, another order): back to its first page
    }
    this.drawn = [result, spec];
    const declared = [...(spec.dimensions || []), ...(spec.attributes || []), ...(spec.measures || [])];
    // (a named query names no column: the ones its answer describes, in their order)
    const names = declared.length ? declared : (result.columns || []).map((column) => column.name);
    const { shared, entries } = parseFormat(this.getAttribute('format'));
    const own = Object.fromEntries(entries.filter((entry) => entry.format !== null).map((entry) => [entry.column, entry.format]));
    // A column's own format, else for a measure the format of every measure, else the one the server gives
    const format_of = (name) => namedIn(own, name) ?? ((shared && spec.measures?.includes(name) ? shared : null) || formatOf(result, name));
    const formats = Object.fromEntries(names.map((name) => [name, format_of(name)]));
    // variation="absolute" (or "ratio"): how the "Δ" columns read, winning over the columns of the answer
    const variation_attr = this.getAttribute('variation');
    // The scales of bars and colors are measured on every row loaded (not on a page, never on the total row)
    const picked = (cell) => pickColumns(entries.filter((entry) => entry.cell === cell).map((entry) => entry.column), names);
    const [bars, heatmap, deltas] = [picked('bar'), picked('heatmap'), picked('delta')];
    // Rules, width and sparkline of a column, by its name or its alias, whatever the case
    const entry_of = (name) => entries.find((entry) => pickColumns([entry.column], [name]).length);
    const sparklines = result.sparklines;
    // What the engine says of a comparison (`note`): on hover of the header of its column and of its cells, never
    // written in the table. A column of role previous or variation of the answer has its own; a "Δ" that of its measure.
    const own_note = (name) => {
      const { role, note } = answerColumn(result, name) || {};
      return (role === 'previous' || role === 'variation') && typeof note === 'string' && note.trim() ? note.trim() : null;
    };
    const columns = names.flatMap((name) => [{
      name,
      label: columnLabel(result, name),
      format: formats[name] ?? undefined,
      number: rows.some((row) => typeof row[name] === 'number'),
      bars: bars.includes(name) ? columnScale(rows, name) : null,
      heatmap: heatmap.includes(name) ? columnScale(rows, name) : null,
      delta: deltas.includes(name),
      rules: entry_of(name)?.rules || [],
      width: entry_of(name)?.width || null,
      note: own_note(name),
    },
    // With `compare`, the answer has a column of the period compared with (role previous) of a measure, or of its
    // variation: the variation is shown next to it. The engine cannot sort on it: its header has no `data-column`.
    ...((previousColumn(result, name) || variationColumn(result, name)) && spec.measures?.includes(name) ? [{ variation_of: name, label: 'Δ', number: true, delta: true, note: comparisonNote(result, name) }] : []),
    // A line over time: no header text, no sort, nothing to search or to export
    ...(spec.measures?.includes(name) && entry_of(name)?.sparkline && spec.dimensions?.length ? [{ sparkline_of: name, label: '', format: formats[name] ?? undefined }] : []),
    ]);
    // link="https://shop.example.com/stores/{store}": the first column named holds the link. Only for a
    // connector that can open a page (in a sandboxed frame, a Host that accepts links)
    const template = this.getAttribute('link');
    const link_column = template && typeof this.dashboard.open === 'function' ? pickColumns(linkNames(template).slice(0, 1), names)[0] : undefined;
    const by = this.by;
    // Only values are highlighted: a condition on the dimension (a range) selects no row
    const selection = this.selected_values(by);
    // (the total row is another answer, with its own `columns`). A column of variation is shown as it is.
    const variation = (row, column, answer) => readVariation(row, answer, column.variation_of, { attr: variation_attr });
    const value = (row, column, answer = result) => (column.variation_of ? variation(row, column, answer).value : column.sparkline_of ? null : row[column.name]);
    // A delta is written with its sign: +4.2%
    const signed = (number) => typeof number === 'number' && number > 0;
    const text = (row, column, answer) => {
      if (column.sparkline_of) {
        return '';
      }
      if (column.variation_of) {
        return this.format_variation(variation(row, column, answer ?? result), formats[column.variation_of]);
      }
      const number = value(row, column, answer);
      return (column.delta && signed(number) ? '+' : '') + this.format_value(number, column.format);
    };
    // Pages are made here, from the rows loaded: `limit` still bounds what is asked from the engine
    // The text of the rows is read once per answer, not at each key pressed in the search box
    const stamp = JSON.stringify([names, formats, deltas]);
    if (this.search_cache?.result !== result || this.search_cache.stamp !== stamp) {
      this.search_cache = { result, stamp, texts: new Map() };
    }
    // On paper, every row loaded: the search and the pages are things of the screen
    const found = this.has_search && !this.printing ? searchRows(rows, columns, this.search_text, text, this.search_cache.texts) : rows;
    const page = pageOf(found, this.page, this.printing ? 0 : this.page_size);
    const shown = page.rows;
    if (!this.printing) {
      this.page = page.page;
    }
    // The index of a row is its place among the rows drawn: a click finds the right value once the rows are
    // searched and paged
    this.row_values = shown.map((row) => (by ? row[by] : undefined));

    const content = (row, column) => {
      if (column.sparkline_of) {
        return sparklines ? this.sparkline_svg(sparklines.lines.get(sparklines.key(row))?.[column.sparkline_of], column) : '';
      }
      const url = column.name === link_column ? linkOf(template, row, names) : null;
      return url ? `<a class="bic-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text(row, column))}</a>` : escapeHtml(text(row, column));
    };
    const cell = (row, column) => `<td${this.cell_look(value(row, column), column)}>${content(row, column)}</td>`;
    const arrow = (column) => (spec.sort_by !== column.name ? '' : spec.sort_ascending ? ' ▲' : ' ▼');
    // format="store:14em": the width of the column; its header wraps
    const width = (column) => (column.width ? ` style="width: ${column.width}; min-width: ${column.width}"` : '');
    // (the note of a comparison: a tooltip, and the description screen readers give of the header)
    const noted = (column) => (column.note ? ` title="${escapeHtml(column.note)}" aria-description="${escapeHtml(column.note)}"` : '');
    const header = columns.map((column) => (column.variation_of || column.sparkline_of ? `<th class="number"${noted(column)}>${escapeHtml(column.label)}</th>` : this.sort_header(
      column.name, column.label, arrow(column), ` class="${[column.number ? 'number' : '', column.width ? 'bic-wide' : ''].filter(Boolean).join(' ')}"${width(column)}${noted(column)}`,
    ))).join('');
    const body = shown.map((row, index) => `
      <tr data-index="${index}" ${by && !this.frozen ? 'data-value' : ''} class="${by && selection.includes(String(row[by])) ? 'selected' : ''}">
        ${columns.map((column) => cell(row, column)).join('')}
      </tr>
    `).join('') || `<tr><td class="bic-none" colspan="${columns.length}">${escapeHtml(this.msg('table.no_match'))}</td></tr>`;
    const total_cell = (column) => `<td${this.cell_look(value(totals.rows[0], column, totals), column, { total: true })}>${escapeHtml(text(totals.rows[0], column, totals))}</td>`;
    const table = `<table><thead><tr>${header}</tr></thead><tbody>${body}</tbody>${this.total_row(totals, columns, spec, total_cell)}</table>`;
    // The dimensions stay in view when the table scrolls sideways
    this.frozen_count = spec.dimensions?.length || 0;
    if (!this.has_tools) {
      this.contentElement.innerHTML = table;
      this.freeze();
      return;
    }
    const parts = this.tools();
    parts.scroll.innerHTML = table;
    this.freeze();
    parts.tools.hidden = !this.has_search;
    // The search only sees the rows loaded: say so when `limit` cut the result
    const cut = this.has_search && spec.limit && rows.length >= spec.limit;
    parts.note.textContent = cut ? this.msg('table.search_cut', { n: this.format_value(rows.length) }) : '';
    parts.pager.hidden = !this.page_size;
    parts.range.textContent = this.page_range(page);
    parts.previous.disabled = page.page === 0;
    parts.next.disabled = page.page >= page.pages - 1;
    parts.foot.hidden = !cut && !this.page_size;
  }

  // Print: every row loaded, drawn before the sheets are laid out, then the table as it was
  before_print() {
    this.printing = true;
    this.redraw();
  }

  after_print() {
    this.printing = false;
    this.redraw();
  }

  // In a page a Host prints: the table of every row loaded
  print_body() {
    const printing = this.printing;
    this.printing = true;
    this.redraw();
    // (on paper a header is its text: the buttons that sort are things of the screen)
    const table = (this.contentElement.querySelector('table')?.outerHTML || '').replace(/<button type="button" class="bic-sort">(.*?)<\/button>/g, '$1');
    this.printing = printing;
    this.redraw();
    return `<div class="bic-print-scroll">${table}</div>`;
  }

  // The elements around the table. They are made once and kept from one drawing to the next: the search
  // box must keep its text and the focus while the rows change under it, the buttons of the pages too.
  tools() {
    const find = (name) => this.contentElement.querySelector(`.bic-${name}`);
    if (!find('scroll')) {
      const label = (key) => escapeHtml(this.msg(key));
      this.contentElement.innerHTML = `
        <div class="bic-tools" role="search"><input class="bic-search" type="search" placeholder="${label('table.search')}" aria-label="${label('table.search_label')}"></div>
        <div class="bic-scroll"></div>
        <div class="bic-foot">
          <span class="bic-note" aria-live="polite"></span>
          <span class="bic-pager" role="group" aria-label="${label('table.pages')}">
            <button type="button" class="bic-previous" aria-label="${label('table.previous_page')}">‹</button>
            <span class="bic-range" aria-live="polite"></span>
            <button type="button" class="bic-next" aria-label="${label('table.next_page')}">›</button>
          </span>
        </div>
      `;
      find('search').value = this.search_text || '';
    }
    return Object.fromEntries(['tools', 'scroll', 'foot', 'note', 'pager', 'previous', 'range', 'next'].map((name) => [name, find(name)]));
  }

  // "21–40 of 135"
  page_range(page) {
    const count = (value) => this.format_value(value);
    return page.total ? this.msg('table.range', { from: count(page.from), to: count(page.to), total: count(page.total) }) : this.msg('table.range', { from: 0, to: 0, total: 0 }).replace(/^0[–-]0/, '0');
  }

  // A header that sorts the table: a button, reached with Tab and pressed with Enter or Space. aria-sort says
  // the order of the column the table is sorted by.
  sort_header(name, label, arrow, attributes = '') {
    const sorted = arrow ? ` aria-sort="${arrow.includes('▲') ? 'ascending' : 'descending'}"` : '';
    return `<th${attributes} data-column="${escapeHtml(name)}"${sorted}><button type="button" class="bic-sort">${escapeHtml(label)}${arrow ? `<span aria-hidden="true">${arrow}</span>` : ''}</button></th>`;
  }

  // The line of a row in a cell: the values of one measure, period by period
  sparkline_svg(values, column) {
    const lines = sparklinePoints(values, SPARKLINE_WIDTH, SPARKLINE_HEIGHT);
    if (!lines.length) {
      return '';
    }
    const ends = [values.find((one) => typeof one === 'number'), values.findLast((one) => typeof one === 'number')];
    const title = escapeHtml(ends.map((one) => this.format_value(one, column.format)).join(' → '));
    return `<svg viewBox="0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}" width="${SPARKLINE_WIDTH}" height="${SPARKLINE_HEIGHT}" role="img" aria-label="${title}"><title>${title}</title>${lines.map((points) => `<polyline points="${points}"></polyline>`).join('')}</svg>`;
  }

  // When the table is wider than its box, the cells of the dimensions stick to the left while it scrolls
  // sideways, each at the offset of its column. Measured after drawing, and again when the box changes size.
  freeze() {
    const table = this.contentElement?.querySelector('table');
    if (!table) {
      return;
    }
    for (const cell of table.querySelectorAll('.bic-frozen')) {
      cell.classList.remove('bic-frozen', 'bic-edge');
      cell.style.removeProperty('left');
      if (!cell.style.length) {
        cell.removeAttribute('style');
      }
    }
    const box = table.parentElement;
    const count = Math.min(this.frozen_count || 0, table.tHead?.rows[0]?.cells.length || 0);
    if (!count || box.scrollWidth <= box.clientWidth) {
      return;
    }
    // (measured before any cell sticks: the offsets of the columns as they are laid out)
    const lefts = Array.from(table.tHead.rows[0].cells).slice(0, count).map((cell) => cell.offsetLeft);
    // (the first header row only: a pivot has a second one, of measures, under its groups)
    const rows = [table.tHead.rows[0], ...Array.from(table.tBodies).flatMap((body) => Array.from(body.rows)), ...(table.tFoot ? Array.from(table.tFoot.rows) : [])];
    for (const row of rows) {
      for (let index = 0; index < count && index < row.cells.length && row.cells[index].colSpan === 1; index += 1) {
        const cell = row.cells[index];
        cell.classList.add('bic-frozen');
        cell.classList.toggle('bic-edge', index === count - 1);
        cell.style.left = `${lefts[index]}px`;
      }
    }
  }

  // The class and the style of a cell: ` class="number"` as ever, plus what the cell formats bar, heatmap and delta draw.
  // In the total row (`total`), only the color of a delta: a total is on another scale than the rows. A rule is
  // absolute: it colors the total too, and wins over the colors of a delta.
  cell_look(value, column, { total = false } = {}) {
    if (column.sparkline_of) {
      return ' class="bic-spark"';
    }
    const classes = [column.number ? 'number' : ''];
    const styles = [];
    if (column.bars && !total) {
      const bar = barOf(value, column.bars);
      classes.push(bar.centered ? 'bar centered' : 'bar');
      styles.push(`--bar-from: ${bar.from}%; --bar-to: ${bar.to}%`);
    }
    if (column.heatmap && !total) {
      // From transparent (the smallest value) to 45 % of the primary color (the largest)
      styles.push(`background-color: color-mix(in srgb, var(--bic-primary, #0e7490) ${Math.round(45 * shareOf(value, column.heatmap))}%, transparent)`);
    }
    const level = ruleOf(value, column.rules);
    if (level) {
      classes.push(`bic-${level}`);
    }
    else if (column.delta && typeof value === 'number' && value !== 0) {
      classes.push(value > 0 ? 'up' : 'down');
    }
    // The note of a comparison, on hover of its cells too
    return ` class="${classes.filter(Boolean).join(' ')}"${styles.length ? ` style="${styles.join('; ')}"` : ''}${column.note ? ` title="${escapeHtml(column.note)}"` : ''}`;
  }

  // The total row: "Total" in the first column, nothing under the other dimensions and attributes
  total_row(totals, columns, spec, cell) {
    if (!totals) {
      return '';
    }
    const measures = spec.measures || [];
    const cells = columns.map((column, index) => (
      index === 0 ? `<td>${escapeHtml(this.msg('table.total'))}</td>` :
      measures.includes(column.variation_of ?? column.name) ? cell(column) :
      '<td></td>'
    ));
    return `<tfoot><tr>${cells.join('')}</tr></tfoot>`;
  }

  // ---- Pivot table (breakdown-by, subtotals) ----

  // How many values of the breakdown the table shows. With table, the query already keeps that many; without,
  // the server decides what it returns and the table keeps the first ones.
  get column_limit() {
    return parseInt(this.attr('breakdown-limit'), 10) || this.default_breakdown_limit;
  }

  // The cells, and the queries of the totals and subtotals, sent together (one request with <source-api>),
  // each with its own key. One of them that fails leaves its cells out; the cells must arrive.
  async get_pivot_data(spec) {
    const specs = pivotSpecs(spec, { breakdown: this.pivot_breakdown, subtotals: this.has_subtotals, totals: this.has_totals });
    const asked = Object.entries(specs).map(([suffix, query]) => {
      const answer = this.dashboard.query(query, { key: suffix ? `${this.uid}:${suffix}` : this.uid });
      return suffix ? answer.catch(() => null) : answer;
    });
    const [cells, ...others] = await Promise.all(asked);
    const pivot = Object.fromEntries(Object.keys(specs).slice(1).map((suffix, index) => [suffix, others[index]]).filter(([, answer]) => answer?.rows));
    return { ...cells, pivot };
  }

  // The grid of an answer and how its cells are drawn, made once per answer: a search, a page or a group
  // closed draws it again
  pivot_view(result, spec) {
    const breakdown = this.pivot_breakdown ? (spec.mode === 'table' ? spec.breakdown : spec.dimensions?.at(-1)) : null;
    const stamp = JSON.stringify([this.getAttribute('format'), this.column_limit, breakdown]);
    if (this.pivot_cache?.result === result && this.pivot_cache.stamp === stamp) {
      return this.pivot_cache;
    }
    const dimensions = rowDimensions(spec, breakdown);
    const attributes = spec.attributes || [];
    const measures = spec.measures || [];
    const grid = pivotGrid({ '': result, ...result.pivot }, { dimensions, attributes, breakdown, measures, columnLimit: this.column_limit });
    const { shared, entries } = parseFormat(this.getAttribute('format'));
    const own = Object.fromEntries(entries.filter((entry) => entry.format !== null).map((entry) => [entry.column, entry.format]));
    const format_of = (name) => namedIn(own, name) ?? ((shared && measures.includes(name) ? shared : null) || formatOf(result, name));
    const picked = (cell) => pickColumns(entries.filter((entry) => entry.cell === cell).map((entry) => entry.column), [...dimensions, ...attributes, ...measures]);
    const [bars, heatmap, deltas] = [picked('bar'), picked('heatmap'), picked('delta')];
    // The scales of bars and colors are measured on every cell of a measure, all values of the breakdown
    // together; never on the "Total" column, the subtotals or the total row
    const scale = (measure) => columnScale(measureCells(grid, measure), 'value');
    const data_rows = grid.rows.filter((row) => row.kind === 'row');
    const columns = grid.columns.map((column) => {
      const name = column.kind === 'measure' ? column.measure : column.name;
      return {
        ...column,
        format: format_of(name) ?? undefined,
        number: column.kind === 'measure' || data_rows.some((row) => typeof row.data[column.name] === 'number'),
        bars: bars.includes(name) && !column.total ? scale(name) : null,
        heatmap: heatmap.includes(name) && !column.total ? scale(name) : null,
        delta: deltas.includes(name),
      };
    });
    const label_of = (name) => columnLabel(result, name);
    const value_text = (value) => this.format_value(value);
    const signed = (number) => typeof number === 'number' && number > 0;
    const text = (row, column) => {
      const number = row.data[column.name];
      return (column.delta && signed(number) ? '+' : '') + this.format_value(number, column.format);
    };
    this.pivot_cache = { result, stamp, grid, columns, data_rows, breakdown, label_of, value_text, text, texts: new Map() };
    return this.pivot_cache;
  }

  generate_pivot_html(result, spec) {
    if (result !== this.drawn?.[0]) {
      this.page = 0;
    }
    this.drawn = [result, spec];
    const { grid, columns, data_rows, breakdown, label_of, value_text, text, texts } = this.pivot_view(result, spec);
    const closed = this.closed_groups || (this.closed_groups = new Set());

    // The search keeps a group when one of its rows matches; pages count the rows, not the subtotal rows
    let found = grid.rows;
    if (this.has_search) {
      const matched = new Set(searchRows(data_rows, columns, this.search_text, text, texts));
      found = searchGrid(grid.rows, (row) => matched.has(row));
    }
    const page = pageGrid(found, this.page, this.page_size, closed);
    const shown = page.rows;
    this.page = page.page;
    const by = this.by;
    this.row_values = shown.map((row) => (by ? row.data[by] : undefined));
    const selection = this.selected_values(by);

    // The header. The engine cannot sort on one value of the breakdown: only the "Total" column sorts.
    const arrow = (name) => (spec.sort_by !== name ? '' : spec.sort_ascending ? ' ▲' : ' ▼');
    const th = ({ column, value, total, span = 1, rowspan = 1 }) => {
      const spans = `${span > 1 ? ` colspan="${span}"` : ''}${rowspan > 1 ? ` rowspan="${rowspan}"` : ''}`;
      const key = column && column.kind !== 'measure';
      const label = key ? label_of(column.name) : value !== undefined ? value_text(value) : total ? this.msg('table.total') : label_of(column.measure);
      const sort_name = column && (key ? column.name : column.measure);
      const sortable = column && (key || !breakdown || column.total);
      const classes = [key ? '' : 'number', span > 1 ? 'bic-group' : ''].filter(Boolean).join(' ');
      return sortable ? this.sort_header(sort_name, label, arrow(sort_name), ` class="${classes}"${spans}`) : `<th class="${classes}"${spans}>${escapeHtml(label)}</th>`;
    };
    const head = grid.headers.map((cells) => `<tr>${cells.map(th).join('')}</tr>`).join('');

    // A subtotal row: the values of its dimensions, the arrow in the column of its level, the measures of the engine
    const cell = (row, column, index) => {
      const value = row.data[column.name];
      if (row.kind !== 'subtotal') {
        return `<td${this.cell_look(value, column, { total: Boolean(column.total) })}>${escapeHtml(text(row, column))}</td>`;
      }
      const open = !closed.has(row.key);
      const toggle = index !== row.level - 1 ? '' : `<button type="button" class="bic-toggle" data-key="${escapeHtml(row.key)}" aria-expanded="${open}" aria-label="${escapeHtml(open ? this.msg('table.close') : this.msg('table.open'))}">${open ? '▾' : '▸'}</button>`;
      const hidden = column.kind === 'attribute' || (column.kind === 'dimension' && index >= row.level);
      return `<td${this.cell_look(value, column, { total: true })}>${toggle}${hidden ? '' : escapeHtml(text(row, column))}</td>`;
    };
    const body = shown.map((row, index) => {
      const classes = [row.kind === 'subtotal' ? 'bic-subtotal' : '', by && selection.includes(String(row.data[by])) ? 'selected' : ''].filter(Boolean).join(' ');
      return `<tr data-index="${index}" ${by && !this.frozen ? 'data-value' : ''} class="${classes}">${columns.map((column, i) => cell(row, column, i)).join('')}</tr>`;
    }).join('') || `<tr><td class="bic-none" colspan="${columns.length}">${escapeHtml(this.msg('table.no_match'))}</td></tr>`;
    const foot = !grid.total ? '' : `<tfoot><tr>${columns.map((column, index) => (
      index === 0 ? `<td>${escapeHtml(this.msg('table.total'))}</td>` :
      column.kind !== 'measure' ? '<td></td>' :
      `<td${this.cell_look(grid.total.data[column.name], column, { total: true })}>${escapeHtml(text(grid.total, column))}</td>`
    )).join('')}</tr></tfoot>`;

    const parts = this.tools();
    parts.scroll.innerHTML = `<table><thead class="bic-pivot">${head}</thead><tbody>${body}</tbody>${foot}</table>`;
    // The dimensions stay in view when the pivot scrolls sideways
    this.frozen_count = columns.filter((column) => column.kind === 'dimension').length;
    this.freeze();
    parts.tools.hidden = !this.has_search;
    const notes = [];
    if (grid.cut) {
      notes.push(this.msg('table.columns_cut', { shown: this.format_value(grid.cut.shown), total: this.format_value(grid.cut.total) }));
    }
    const limited = spec.limit && result.rows.length >= spec.limit;
    if (limited && grid.rows.some((row) => row.kind === 'subtotal')) {
      notes.push(this.msg('table.subtotals_cut'));
    }
    if (limited && this.has_search) {
      notes.push(this.msg('table.search_cut', { n: this.format_value(data_rows.length) }));
    }
    parts.note.textContent = notes.join(' · ');
    parts.pager.hidden = !this.page_size;
    parts.range.textContent = this.page_range(page);
    parts.previous.disabled = page.page === 0;
    parts.next.disabled = page.page >= page.pages - 1;
    parts.foot.hidden = !notes.length && !this.page_size;
  }

  // Opens or closes a group. Its state is local to the table, like the search text: not a filter of the page.
  toggle_group(key) {
    const closed = this.closed_groups || (this.closed_groups = new Set());
    if (closed.has(key)) {
      closed.delete(key);
    }
    else {
      closed.add(key);
    }
    this.redraw();
  }

  // The CSV of a pivot table: the grid as shown, every group open, with its subtotal and total rows
  export_csv() {
    const result = this.last_result;
    if (!result?.pivot) {
      return super.export_csv();
    }
    const { grid, label_of, value_text } = this.pivot_view(result, this.build_spec());
    const words = { kind: this.msg('table.row'), subtotal: this.msg('table.subtotal'), total: this.msg('table.total') };
    const csv = pivotCsv(grid, { label: label_of, valueText: value_text, words });
    return toCsv(csv.rows, csv.columns, { labels: csv.labels });
  }

}


// <table-columns table="stocks">: columns and types of a table
class TableColumns extends DataTable {

  build_spec() {
    return { mode: 'describe', table: this.getAttribute('table') };
  }

}


// <tables-list>: every table known by the connector
class TablesList extends DataTable {

  build_spec() {
    return { mode: 'tables' };
  }

  on_change(change) {
    if (change.type === 'sourcesReady') {
      this.render({ force: true });
    }
  }

}


customElements.define('data-table', DataTable);
customElements.define('table-columns', TableColumns);
customElements.define('tables-list', TablesList);
