<script>
  import { onMount } from 'svelte';
  import { loadComponents } from '#lib/library.js';
  // The sample orders and their file of measures, shared by every example (docs/examples/data)
  import ordersUrl from '../../../data/orders.csv?url';
  import measuresUrl from '../../../data/measures.json?url';

  const MEASURES = { revenue: 'Revenue', orders: 'Orders', units: 'Units' };

  // State of the app, written into the attributes of the tags: they ask again when it changes
  let measure = $state('revenue');
  // State of the dashboard, given to the app: what the viewer selected
  let filters = $state({});
  let rows = $state(null);

  const selection = $derived(Object.keys(filters).length
    ? Object.entries(filters).map(([dimension, values]) => `${dimension}: ${[].concat(values).join(', ')}`).join(' · ')
    : 'No filter: click a bar to filter the other components');

  // The tags are in the HTML written at build time; the browser defines them here. onMount never runs on the
  // server, so the library is never imported there.
  // --8<-- [start:load] (a part shown by docs/examples/assemble.md)
  onMount(() => {
    loadComponents();
  });
  // --8<-- [end:load]

  // window.dashboard: the components of the page share it. It is created by <source-table>, which says so with
  // "dashboard-ready" on the document; the app then follows its filters.
  let unsubscribe = () => {};
  function follow() {
    const dashboard = window.dashboard;
    unsubscribe();
    unsubscribe = dashboard.subscribe(() => {
      filters = dashboard.filters.getAll();
    });
  }
  onMount(() => () => unsubscribe());

  // An event of a tag, as any DOM event: the table is in DuckDB-WASM, which the app may ask too
  async function loaded() {
    const [{ count }] = await window.dashboard.sql('select count(*)::integer as count from orders');
    rows = count;
  }
</script>

<svelte:document ondashboard-ready={follow} />

<!-- DuckDB-WASM loads the CSV file in the browser; components name measures of the file of measures -->
<source-table name="orders" url={ordersUrl} measures-file={measuresUrl} date-column="date" ondata-loaded={loaded}></source-table>

<bi-dashboard>
  <period-filter max="2026-11-29" presets="30d,90d,365d,ytd,all" default="2026-06-01, 2026-11-29"></period-filter>
  <value-filter dimension="channel" type="segmented" label="Channel"></value-filter>
  <value-filter dimension="country" type="select" label="Country"></value-filter>

  <score-card title="Revenue" measure="revenue" compare="year"></score-card>
  <score-card title="Orders" measure="orders" compare="year"></score-card>
  <score-card title="Average order" measure="avg_order_value" compare="year"></score-card>
  <score-card title="Units" measure="units" compare="year"></score-card>

  <bi-row>
    <bar-chart title="Revenue by country" measure="revenue" by="country" sort-by="revenue desc" height="300px"></bar-chart>
    <line-chart title="Revenue by week" measure="revenue" time="week" height="300px"></line-chart>
  </bi-row>
  <bi-row>
    <bar-chart title="Revenue by month and channel" measure="revenue" time="month" breakdown-by="channel" stacked height="300px"></bar-chart>
    <pie-chart title="Orders by category" measure="orders" by="category" height="300px"></pie-chart>
  </bi-row>
  <data-table title="Detail by category" by="category" measure="revenue, orders, units, avg_order_value" sort-by="revenue desc"></data-table>
</bi-dashboard>

<!-- After the reference dashboard (docs/examples/data/dashboard.html), what this example adds: the state of the app
     written into an attribute, and the selection of the dashboard read by the app -->
<section class="extra">
  <div class="toolbar">
    <label>
      Measure of the charts
      <select bind:value={measure}>
        {#each Object.entries(MEASURES) as [id, label] (id)}
          <option value={id}>{label}</option>
        {/each}
      </select>
    </label>
    <output class="selection" data-testid="selection">{selection}</output>
    <span class="note" data-testid="rows">{rows === null ? 'Loading orders.csv' : `${rows.toLocaleString('en')} orders in DuckDB-WASM`}</span>
  </div>
  <bar-chart title="{MEASURES[measure]} by country" {measure} by="country" sort-by="{measure} desc" height="300px"></bar-chart>
</section>
