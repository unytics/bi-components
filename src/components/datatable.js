import { ChartElement, escapeHtml, formatValue, t } from './base_chart.js';
import { formatDelta, parseFormat, readDelta, ruleOf } from '../format.js';
import { displayName } from '../query_spec.js';
import { sparklinePoints } from './sparkline.js';
import {
  barOf, columnScale, linkNames, linkOf, pageOf, pickColumns, searchRows, shareOf, sparklineSeries, sparklineSpec, totalsSpec,
} from './table_helpers.js';


// <data-table by="store_code" attributes="city, brand" measure="revenue, gross_margin" format="revenue:eur">
// - columns are always displayed in the declared order: dimensions, attributes, measures
// - click on a column header to sort, click on a row to filter the other components
//   (Ctrl / Cmd + click to select several rows)
// - totals: a total row, computed by the engine with a second query
// - search: a search box, which filters the rows already loaded
// - page-size: the rows loaded are shown by pages
// - format="revenue:eur:bar, price:heatmap, growth:pct:delta": after the number format of a column, how to draw
//   its cells: a bar behind the number, a shade of the cell, a signed and colored value. format="eur": every measure
// - compare (named measures): a column "Δ" next to each measure, its variation versus the comparison period
// - format="rate:pct:bad<0.1:good>=0.3": a color when a value crosses a threshold (the first rule that matches)
// - format="revenue:eur:sparkline": a column after the measure with its line over time, per `sparkline` (a grain,
//   else the date_granularity option of the page): one more query for every row, sent once the rows are there
// - format="store:14em": the width of a column
// - link="https://shop.example.com/stores/{store}": the first column named is a link, with the values of the row
// - the dimensions stay in view when the table scrolls sideways

// A flag is on when the attribute is there, unless it says "false"
const on = (value) => value !== undefined && value !== 'false';

// `sparkline` alone, "auto" or absent: the option of the page, else month
const GRAINS = ['day', 'week', 'month', 'quarter', 'year'];
const SPARKLINE_WIDTH = 80;
const SPARKLINE_HEIGHT = 20;


class DataTable extends ChartElement {

  get multi_measures() {
    return true;
  }

  get css() {
    // With a search box or pages, the table scrolls between them: they stay in view
    return `
      ${this.has_tools ? '.bic-scroll' : '.bic-content'} { overflow: auto; max-height: ${this.getAttribute('max-height') || 'none'}; }
      table { width: 100%; border-collapse: collapse; font-size: .9em; }
      th, td { border-bottom: 1px solid var(--bic-border, #ddd); padding: .45em .6em; text-align: left; overflow-wrap: anywhere; vertical-align: top; }
      th { position: sticky; top: 0; background: var(--bic-bg, #fff); cursor: pointer; user-select: none; white-space: nowrap; }
      th:hover { color: var(--bic-primary, #00bdd6); }
      th:not([data-column]) { cursor: default; color: inherit; }
      td.number, th.number { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
      tbody tr[data-value] { cursor: pointer; }
      tbody tr:hover { background: color-mix(in srgb, currentColor 6%, transparent); }
      tbody tr.selected { background: color-mix(in srgb, var(--bic-primary, #00bdd6) 22%, transparent); }
      /* (a line drawn as a shadow: the border of a sticky cell does not follow it when borders are collapsed) */
      /* Only theme variables: the cells follow light and dark themes */
      td.bar {
        --bar: linear-gradient(to right, transparent var(--bar-from), var(--bar-color) var(--bar-from), var(--bar-color) var(--bar-to), transparent var(--bar-to));
        --bar-color: color-mix(in srgb, var(--bic-primary, #00bdd6) 25%, transparent);
        --bar-line: color-mix(in srgb, currentColor 35%, transparent);
        /* (as wide as the text of the cell, which has .6em of padding on each side) */
        background: var(--bar) center / calc(100% - 1.2em) 1.5em no-repeat;
        min-width: 7em;  /* room for a bar next to a short number */
      }
      td.bar.centered { background: linear-gradient(var(--bar-line), var(--bar-line)) center / 1px 100% no-repeat, var(--bar) center / calc(100% - 1.2em) 1.5em no-repeat; }
      td.up { color: var(--bic-success, #15803d); }
      td.down { color: var(--bic-error, #b91c1c); }
      td.bic-none { text-align: center; opacity: .6; }
      .bic-tools { margin-bottom: .5em; }
      .bic-search {
        box-sizing: border-box; width: 100%; max-width: 20em; padding: .35em .6em; font: inherit; font-size: .9em;
        color: inherit; background: transparent; border: 1px solid var(--bic-border, #ddd); border-radius: .4em;
      }
      .bic-search:focus-visible { outline: 2px solid var(--bic-primary, #00bdd6); outline-offset: -1px; }
      .bic-foot { display: flex; align-items: center; gap: 1em; margin-top: .5em; font-size: .85em; }
      .bic-note { opacity: .7; }
      .bic-pager { display: flex; align-items: center; gap: .6em; margin-left: auto; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .bic-pager button {
        padding: .3em .7em; font: inherit; line-height: 1; color: inherit; background: transparent;
        border: 1px solid var(--bic-border, #ddd); border-radius: .4em; cursor: pointer;
      }
      .bic-pager button:hover:not(:disabled) { color: var(--bic-primary, #00bdd6); border-color: currentColor; }
      .bic-pager button:disabled { opacity: .4; cursor: default; }
      .bic-tools[hidden], .bic-foot[hidden], .bic-pager[hidden] { display: none; }
      tfoot td { position: sticky; bottom: 0; background: var(--bic-bg, #fff); font-weight: 600; border-bottom: 0; box-shadow: inset 0 1px 0 var(--bic-border, #ddd); }
      /* Rules: the color of the level on the text, 14 % of it behind (as the badge of a score card). After delta: a rule wins */
      td.bic-good { color: var(--bic-success, #15803d); background-color: color-mix(in srgb, var(--bic-success, #15803d) 14%, transparent); }
      td.bic-bad { color: var(--bic-error, #b91c1c); background-color: color-mix(in srgb, var(--bic-error, #b91c1c) 14%, transparent); }
      td.bic-warn { color: var(--bic-warning, #b45309); background-color: color-mix(in srgb, var(--bic-warning, #b45309) 14%, transparent); }
      th.bic-wide { white-space: normal; }
      td.bic-spark { padding-top: .3em; padding-bottom: 0; width: ${SPARKLINE_WIDTH}px; }
      .bic-spark svg { display: block; overflow: visible; }
      .bic-spark polyline { fill: none; stroke: var(--bic-primary, #00bdd6); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
      a.bic-link { color: var(--bic-primary, #00bdd6); }
      /* Frozen dimensions (a table wider than its box): above the cells that scroll under them, the corner above all */
      th { z-index: 2; }
      th.bic-frozen { z-index: 3; }
      td.bic-frozen { position: sticky; z-index: 1; background-color: var(--bic-bg, #fff); }
      tfoot td.bic-frozen { z-index: 2; }
      tbody tr:hover > td.bic-frozen { background-image: linear-gradient(color-mix(in srgb, currentColor 6%, transparent), color-mix(in srgb, currentColor 6%, transparent)); }
      tbody tr.selected > td.bic-frozen { background-image: linear-gradient(color-mix(in srgb, var(--bic-primary, #00bdd6) 22%, transparent), color-mix(in srgb, var(--bic-primary, #00bdd6) 22%, transparent)); }
      .bic-frozen.bic-edge { box-shadow: inset -1px 0 0 var(--bic-border, #ddd); }
    `;
  }

  init_html() {
    super.init_html();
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
      else if (row && this.by && this.row_values?.[row.dataset.index] !== undefined) {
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
    return this.has_search || this.page_size > 0;
  }

  // The rows, and with `totals` the total row: two queries sent together (one request with <source-api>).
  // The second has its own key: a connector drops the previous query of a key when a new one arrives, so
  // with the key of the component the two would cancel each other.
  async get_data(spec) {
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
  sparkline_metrics(spec) {
    const words = parseFormat(this.getAttribute('format')).entries.filter((entry) => entry.sparkline).map((entry) => entry.column);
    return words.length ? pickColumns(words, spec.metrics || []) : [];
  }

  // Once the rows are there, one query for the lines of every row. The table is drawn without waiting for it,
  // then again when it comes back; if it fails, the column stays empty.
  with_sparklines(result, spec) {
    const metrics = this.sparkline_metrics(spec);
    const grain = this.sparkline_grain;
    this.sparkline_asked = this.sparkline_stamp(spec);
    const trend = sparklineSpec(spec, metrics, result.rows || [], grain);
    if (!trend) {
      return result;
    }
    const answer = { ...result, sparklines: undefined };
    this.dashboard.query(trend, { key: `${this.uid}:sparkline` })
      .then((lines) => sparklineSeries(lines, spec.dimensions, metrics), () => null)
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
    const metrics = this.sparkline_metrics(spec);
    return JSON.stringify(metrics.length ? [metrics, this.sparkline_grain] : []);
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
    // The total row is not part of the query of the rows either
    if (names.includes('totals')) {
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

  generate_html(result, spec) {
    const { rows, meta = {}, totals } = result;
    if (result !== this.drawn?.[0]) {
      this.page = 0;  // another answer (a filter, another order): back to its first page
    }
    this.drawn = [result, spec];
    const declared = [...(spec.dimensions || []), ...(spec.attributes || []), ...(spec.metrics || [])];
    const names = declared.length ? declared : Object.keys(rows[0]);
    const { shared, entries } = parseFormat(this.getAttribute('format'));
    const own = Object.fromEntries(entries.filter((entry) => entry.format !== null).map((entry) => [entry.column, entry.format]));
    // A column's own format, else for a measure the format of every measure, else the one the server gives
    const format_of = (name) => own[name] ?? own[displayName(name)] ?? ((shared && spec.metrics?.includes(name) ? shared : null) || meta.formats?.[name] || meta.formats?.[displayName(name)]);
    const formats = Object.fromEntries(names.map((name) => [name, format_of(name)]));
    // The scales of bars and colors are measured on every row loaded (not on a page, never on the total row)
    const picked = (cell) => pickColumns(entries.filter((entry) => entry.cell === cell).map((entry) => entry.column), names);
    const [bars, heatmap, deltas] = [picked('bar'), picked('heatmap'), picked('delta')];
    // Rules, width and sparkline of a column, by its name or its alias, whatever the case
    const entry_of = (name) => entries.find((entry) => pickColumns([entry.column], [name]).length);
    const sparklines = result.sparklines;
    const columns = names.flatMap((name) => [{
      name,
      label: meta.labels?.[name] || displayName(name),
      format: formats[name] ?? undefined,
      number: rows.some((row) => typeof row[name] === 'number'),
      bars: bars.includes(name) ? columnScale(rows, name) : null,
      heatmap: heatmap.includes(name) ? columnScale(rows, name) : null,
      delta: deltas.includes(name),
      rules: entry_of(name)?.rules || [],
      width: entry_of(name)?.width || null,
    },
    // With `compare`, the answer names the column that holds the comparison value of a measure: its
    // variation is shown next to it. The engine cannot sort on it: its header has no `data-column`.
    ...(typeof meta.comparisons?.[name] === 'string' && spec.metrics?.includes(name) ? [{ variation_of: name, label: 'Δ', number: true, delta: true }] : []),
    // A line over time: no header text, no sort, nothing to search or to export
    ...(spec.metrics?.includes(name) && entry_of(name)?.sparkline && spec.dimensions?.length ? [{ sparkline_of: name, label: '', format: formats[name] ?? undefined }] : []),
    ]);
    // link="https://shop.example.com/stores/{store}": the first column named holds the link. Only for a
    // connector that can open a page (in a sandboxed frame, a Host that accepts links)
    const template = this.getAttribute('link');
    const link_column = template && typeof this.dashboard.open === 'function' ? pickColumns(linkNames(template).slice(0, 1), names)[0] : undefined;
    const by = this.by;
    const selection = [].concat(by ? (this.dashboard.filters.get(by) ?? []) : []).map(String);
    // (the total row is another answer, with its own `meta`)
    const value = (row, column, answer = meta) => (column.variation_of ? readDelta(row, answer, column.variation_of) : column.sparkline_of ? null : row[column.name]);
    // A delta is written with its sign: +4.2%
    const signed = (number) => typeof number === 'number' && number > 0;
    const text = (row, column, answer) => {
      if (column.sparkline_of) {
        return '';
      }
      const number = value(row, column, answer);
      if (column.variation_of) {
        return number === null ? '—' : formatDelta(number);
      }
      return (column.delta && signed(number) ? '+' : '') + formatValue(number, column.format);
    };
    // Pages are made here, from the rows loaded: `limit` still bounds what is asked from the engine
    // The text of the rows is read once per answer, not at each key pressed in the search box
    const stamp = JSON.stringify([names, formats, deltas]);
    if (this.search_cache?.result !== result || this.search_cache.stamp !== stamp) {
      this.search_cache = { result, stamp, texts: new Map() };
    }
    const found = this.has_search ? searchRows(rows, columns, this.search_text, text, this.search_cache.texts) : rows;
    const page = pageOf(found, this.page, this.page_size);
    const shown = page.rows;
    this.page = page.page;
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
    const header = columns.map((column) => (column.variation_of || column.sparkline_of ? `<th class="number">${escapeHtml(column.label)}</th>` : `
      <th class="${[column.number ? 'number' : '', column.width ? 'bic-wide' : ''].filter(Boolean).join(' ')}"${width(column)} data-column="${escapeHtml(column.name)}">${escapeHtml(column.label)}${arrow(column)}</th>
    `)).join('');
    const body = shown.map((row, index) => `
      <tr data-index="${index}" ${by ? 'data-value' : ''} class="${by && selection.includes(String(row[by])) ? 'selected' : ''}">
        ${columns.map((column) => cell(row, column)).join('')}
      </tr>
    `).join('') || `<tr><td class="bic-none" colspan="${columns.length}">${escapeHtml(t('Aucune ligne ne correspond', 'No matching row'))}</td></tr>`;
    const total_cell = (column) => `<td${this.cell_look(value(totals.rows[0], column, totals.meta), column, { total: true })}>${escapeHtml(text(totals.rows[0], column, totals.meta))}</td>`;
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
    parts.note.textContent = cut ? t(`La recherche porte sur les ${formatValue(rows.length)} premières lignes`, `Search covers the first ${formatValue(rows.length)} rows`) : '';
    parts.pager.hidden = !this.page_size;
    const count = (value) => formatValue(value);
    parts.range.textContent = `${page.total ? `${count(page.from)}–${count(page.to)}` : '0'} ${t('sur', 'of')} ${count(page.total)}`;
    parts.previous.disabled = page.page === 0;
    parts.next.disabled = page.page >= page.pages - 1;
    parts.foot.hidden = !cut && !this.page_size;
  }

  // The elements around the table. They are made once and kept from one drawing to the next: the search
  // box must keep its text and the focus while the rows change under it, the buttons of the pages too.
  tools() {
    const find = (name) => this.contentElement.querySelector(`.bic-${name}`);
    if (!find('scroll')) {
      const label = (french, english) => escapeHtml(t(french, english));
      this.contentElement.innerHTML = `
        <div class="bic-tools"><input class="bic-search" type="search" placeholder="${label('Rechercher', 'Search')}" aria-label="${label('Rechercher', 'Search')}"></div>
        <div class="bic-scroll"></div>
        <div class="bic-foot">
          <span class="bic-note"></span>
          <span class="bic-pager">
            <button type="button" class="bic-previous" aria-label="${label('Page précédente', 'Previous page')}">‹</button>
            <span class="bic-range"></span>
            <button type="button" class="bic-next" aria-label="${label('Page suivante', 'Next page')}">›</button>
          </span>
        </div>
      `;
      find('search').value = this.search_text || '';
    }
    return Object.fromEntries(['tools', 'scroll', 'foot', 'note', 'pager', 'previous', 'range', 'next'].map((name) => [name, find(name)]));
  }

  // The line of a row in a cell: the values of one measure, period by period
  sparkline_svg(values, column) {
    const lines = sparklinePoints(values, SPARKLINE_WIDTH, SPARKLINE_HEIGHT);
    if (!lines.length) {
      return '';
    }
    const ends = [values.find((one) => typeof one === 'number'), values.findLast((one) => typeof one === 'number')];
    const title = escapeHtml(ends.map((one) => formatValue(one, column.format)).join(' → '));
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
    const lefts = [...table.tHead.rows[0].cells].slice(0, count).map((cell) => cell.offsetLeft);
    for (const row of table.rows) {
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
      styles.push(`background-color: color-mix(in srgb, var(--bic-primary, #00bdd6) ${Math.round(45 * shareOf(value, column.heatmap))}%, transparent)`);
    }
    const level = ruleOf(value, column.rules);
    if (level) {
      classes.push(`bic-${level}`);
    }
    else if (column.delta && typeof value === 'number' && value !== 0) {
      classes.push(value > 0 ? 'up' : 'down');
    }
    return ` class="${classes.filter(Boolean).join(' ')}"${styles.length ? ` style="${styles.join('; ')}"` : ''}`;
  }

  // The total row: "Total" in the first column, nothing under the other dimensions and attributes
  total_row(totals, columns, spec, cell) {
    if (!totals) {
      return '';
    }
    const metrics = spec.metrics || [];
    const cells = columns.map((column, index) => (
      index === 0 ? `<td>${escapeHtml(t('Total', 'Total'))}</td>` :
      metrics.includes(column.variation_of ?? column.name) ? cell(column) :
      '<td></td>'
    ));
    return `<tfoot><tr>${cells.join('')}</tr></tfoot>`;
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
customElements.define('table-chart', class extends DataTable {});  // historical name
customElements.define('table-columns', TableColumns);
customElements.define('tables-list', TablesList);
