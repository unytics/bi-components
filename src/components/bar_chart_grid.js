// <bar-chart-grid table="release_notes" measure="count(*)" by="release_note_type, product_name" time="month" limit="15" horizontal>
// One small bar chart per dimension (and one line chart per grain of `time`), all cross-filtering each other.
// Without `by` (table mode only), every text column of the table gets its chart.
//
// Its declaration (src/definitions/bar_chart_grid.js) and its drawing, at the level element: it asks the text columns
// of its table first, and writes <bar-chart> and <line-chart> in its shadow root (requires of its declaration: the page
// defines them).
import declaration, { FORWARDED } from '../definitions/bar_chart_grid.js';
import { ChartElement, escapeHtml } from './base_chart.js';
import { splitList } from '../query_spec.js';
import { drawBuiltin, missingParts } from '../registry.js';

class BarChartGrid extends ChartElement {

  constructor() {
    super();
    // "Select" tool of a chart: break every other chart down by the dimension of that chart
    this.addEventListener('custom-select', (event) => {
      this.breakdown_by = this.breakdown_by === event.detail ? undefined : event.detail;
      this.shadowRoot.querySelectorAll('bar-chart, line-chart').forEach((chart) => {
        const breakdown = chart.getAttribute('by') !== this.breakdown_by ? this.breakdown_by : undefined;
        chart.toggleAttribute('breakdown-by', Boolean(breakdown));
        if (breakdown) {
          chart.setAttribute('breakdown-by', breakdown);
        }
        chart.toggleAttribute('stacked', Boolean(breakdown) && chart.localName === 'bar-chart');
        // (each chart follows its attributes: no render to call)
      });
    });
  }

  get rerender_when_filter_changes() {
    return false;
  }

  // The charts of the grid come from its attributes (`by`, `measure`...), not from its query: build them again
  on_attributes_change() {
    this.render({ force: true });
  }

  get css() {
    return `
      .container {
        display: grid;
        grid-gap: var(--bic-gap, 1rem);
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
        margin: 1em 0;
      }
      line-chart, bar-chart {
        border: 1px solid var(--bic-border, color-mix(in srgb, currentColor 12%, transparent));
        border-radius: var(--bic-radius, .25rem);
        padding: .75rem;
        transition: border-color .15s;
        min-width: 0;
      }
      line-chart:hover, bar-chart:hover { border-color: color-mix(in srgb, var(--bic-fg, currentColor) 40%, transparent); }
      @media (prefers-reduced-motion: reduce) { line-chart, bar-chart { transition: none; } }
    `;
  }

  build_spec() {
    return { mode: 'describe', table: this.getAttribute('table') };
  }

  // In a page a Host prints: the copy of each chart of the grid
  print_body() {
    return `<div class="bic-print-grid">${Array.from(this.shadowRoot.querySelectorAll('bar-chart, line-chart')).map((chart) => chart.print_html()).join('')}</div>`;
  }

  // The data of the grid is its list of dimensions
  async get_data(spec) {
    const by = splitList(this.attr('by'));
    if (by.length || !this.is_table_mode) {
      return { rows: by.map((dimension) => ({ dimension })) };
    }
    const { rows } = await this.dashboard.query(spec);
    return { rows: rows.filter((row) => row.column_type === 'VARCHAR').map((row) => ({ dimension: row.column_name })) };
  }

  is_empty() {
    return false;
  }

  generate_html({ rows }) {
    const missing = missingParts(declaration);
    if (missing.length) {
      throw new Error(`<bar-chart-grid> draws ${missing.map((tag) => `<${tag}>`).join(' and ')}, which this page does not define: load bi-components.js, or their modules (src/components/index.js lists them).`);
    }
    // Attributes forwarded as-is to every chart of the grid
    const forwarded = Array.from(this.attributes).map((attribute) => attribute.name)
      .filter((name) => FORWARDED.includes(name) || name.startsWith('param-'))
      .map((name) => `${name}="${escapeHtml(this.getAttribute(name))}"`)
      .join(' ');
    // One line chart per grain: time="month" (with table, on the date column of the table)
    const line_charts = splitList(this.attr('time')).map((grain) => `<line-chart ${forwarded} time="${escapeHtml(grain)}"></line-chart>`).join('');
    const sort_by = this.attr('sort-by');
    const bar_charts = rows.map(({ dimension }) => `
      <bar-chart
        ${forwarded}
        by="${escapeHtml(dimension)}"
        ${sort_by ? `sort-by="${escapeHtml(sort_by)}"` : ''}
        ${this.hasAttribute('limit') ? `limit="${escapeHtml(this.getAttribute('limit'))}"` : ''}
        ${this.hasAttribute('horizontal') && this.getAttribute('horizontal') !== 'false' ? 'horizontal' : ''}
        ${this.is_table_mode ? 'normalized' : ''}
        select_tool="${escapeHtml(dimension)}">
      </bar-chart>
    `).join('');
    this.contentElement.innerHTML = `
      ${line_charts ? `<div class="container">${line_charts}</div>` : ''}
      ${bar_charts ? `<div class="container">${bar_charts}</div>` : ''}
    `;
  }

}

drawBuiltin(declaration, { tag: 'bar-chart-grid', element: BarChartGrid });
