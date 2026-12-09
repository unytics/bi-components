import { useState } from 'react';
// --8<-- [start:import] (a part shown by docs/examples/assemble.md)
import {
  Dashboard, SourceTable, PeriodFilter, ValueFilter, ScoreCard, BarChart, LineChart, PieChart, DataTable,
} from 'bi-components/react';
// --8<-- [end:import]
// The sample orders and their file of measures, shared by every example (docs/examples/data)
import ordersUrl from '../../data/orders.csv?url';
import measuresUrl from '../../data/measures.json?url';

const MEASURES = { revenue: 'Revenue', orders: 'Orders', units: 'Units' };

export default function App() {
  // State of the app, given to the components as props: they ask again when it changes
  const [measure, setMeasure] = useState('revenue');
  // State of the dashboard, given to the app: what the viewer selected
  const [filters, setFilters] = useState({});

  return (
    <main className="app">
      <h1>BI Components in a React app</h1>
      <p className="about">The components in the app, through bi-components/react. The browser answers: DuckDB-WASM on a CSV file and a file of measures. No server.</p>
      <Dashboard onChange={(state) => setFilters(state.filters)}>
        {/* DuckDB-WASM loads the CSV file in the browser; components name measures of the file of measures */}
        <SourceTable name="orders" url={ordersUrl} measuresFile={measuresUrl} dateColumn="date" />

        <div className="toolbar">
          <label>
            Measure of the charts
            <select value={measure} onChange={(event) => setMeasure(event.target.value)}>
              {Object.entries(MEASURES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <output className="selection" data-testid="selection">
            {Object.keys(filters).length
              ? Object.entries(filters).map(([dimension, values]) => `${dimension}: ${[].concat(values).join(', ')}`).join(' · ')
              : 'No filter: click a bar to filter the other components'}
          </output>
        </div>

        <div className="bic-dashboard">
          <PeriodFilter max="2026-11-29" presets="30d,90d,365d,ytd,all" default="2026-06-01, 2026-11-29" />
          <ValueFilter dimension="channel" type="segmented" label="Channel" />
          <ValueFilter dimension="country" type="select" label="Country" />

          {/* --8<-- [start:cards] */}
          <ScoreCard title="Revenue" measure="revenue" compare="year" />
          <ScoreCard title="Orders" measure="orders" compare="year" />
          <ScoreCard title="Average order" measure="avg_order_value" compare="year" />
          {/* --8<-- [end:cards] */}
          <ScoreCard title="Web share" measure="web_share" compare="year" />

          <div className="bic-row">
            <BarChart title={`${MEASURES[measure]} by country`} measure={measure} by="country" sortBy={`${measure} desc`} height="300px" />
            <LineChart title={`${MEASURES[measure]} by week`} measure={measure} time="week" height="300px" />
          </div>
          <div className="bic-row">
            <BarChart title={`${MEASURES[measure]} by month and channel`} measure={measure} time="month" breakdownBy="channel" stacked height="300px" />
            <PieChart title="Orders by category" measure="orders" by="category" height="300px" />
          </div>
          <DataTable title="Detail by category" by="category" measure="revenue, orders, units, avg_order_value" sortBy="revenue desc" />
        </div>
      </Dashboard>
    </main>
  );
}
