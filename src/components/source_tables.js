// <source-table> declares a table to the duckdb-wasm connector, which it installs (also when the page has another
// one: a page reached without reloading, after a page with <source-api>). <source-view> gives a view to the connector
// of the page, whichever it is. In a sandboxed iframe the data lives on the Host, and these elements are not defined.
import { followDashboard, whenDashboard, watchAttributes } from './base_chart.js';
import { useDuckDB } from '../connectors/duckdb-wasm.js';


// <source-table name="stocks" url="stocks.parquet" columns="*, Close as stock_value" date-column="Date">
// Parquet, CSV and JSON urls are supported. `measures-file="measures.json"` gives the file of measures of the table:
// components without `table` then ask for its measures by name (measure="revenue"), as they would a backend.
// Without `url`, set `element.data = [records]` then call `element.load(true)` (and `element.measures = {...}`
// for a file of measures given as an object).
// Changing an attribute (another `url`, other `columns`) loads the table again and refreshes its components.
class SourceTable extends HTMLElement {

  connectedCallback() {
    useDuckDB();
    this.read_attributes();
    this.load();
    this.stop_watching?.();
    this.stop_watching = watchAttributes(this, () => {
      this.read_attributes();
      this.load(true);
    });
  }

  disconnectedCallback() {
    this.stop_watching?.();
  }

  read_attributes() {
    this.name = this.getAttribute('name');
    this.source_url = this.getAttribute('url');
    this.columns = this.getAttribute('columns');
  }

  async load(force_reload = false) {
    if (!this.data && !this.source_url) {
      return false;
    }
    const dashboard = await whenDashboard();
    await dashboard.registerSource({
      name: this.name,
      url: this.data ? undefined : this.source_url,
      data: this.data,
      columns: this.columns,
      dateColumn: this.getAttribute('date-column') || undefined,
      format: this.getAttribute('format') || undefined,
      measures: this.measures || this.getAttribute('measures-file') || undefined,
      force: force_reload,
    });
    this.dispatchEvent(new CustomEvent(`data-loaded:${this.name}`, { bubbles: true, composed: true }));
    this.dispatchEvent(new CustomEvent('data-loaded', { bubbles: true, composed: true }));
    return true;
  }

}


// <source-view name="top_companies">select company, max(stock_value) as top from stocks group by 1</source-view>
// The view can be used as `table="top_companies"` or as a named query: `window.dashboard.query('top_companies')`.
// It installs no connector: it gives its view to the one of the page, again each time another one is installed.
// DuckDB-WASM (<source-table>) makes it a view of its database; <source-api> and a Claude artifact send it with
// each query on its name, for the server to check and run (bi_components.views); Cube and Supabase have none.
class SourceView extends HTMLElement {

  connectedCallback() {
    if (this.sql === undefined) {
      this.sql = this.textContent;
      this.textContent = '';
    }
    this.stop_watching?.();
    this.stop_following?.();
    this.stop_watching = watchAttributes(this, () => this.register(window.dashboard, true));
    this.stop_following = followDashboard((dashboard) => this.register(dashboard));
  }

  disconnectedCallback() {
    this.stop_watching?.();
    this.stop_following?.();
  }

  async register(dashboard, force = false) {
    this.name = this.getAttribute('name');
    if (typeof dashboard?.registerSource !== 'function') {
      return;
    }
    try {
      await dashboard.registerSource({
        name: this.name,
        sql: this.sql,
        dateColumn: this.getAttribute('date-column') || undefined,
        force,
      });
    }
    catch (error) {
      console.error(`<source-view name="${this.name}">:`, error);
      return;
    }
    this.dispatchEvent(new CustomEvent(`data-loaded:${this.name}`, { bubbles: true, composed: true }));
  }

}

customElements.define('source-table', SourceTable);
customElements.define('source-view', SourceView);
