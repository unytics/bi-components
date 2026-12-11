import { useState } from 'react';
// --8<-- [start:import] (a part shown by docs/examples/assemble.md)
import {
  Dashboard, BiDashboard, BiRow, SourceTable, PeriodFilter, ValueFilter, ScoreCard, BarChart, LineChart, PieChart, DataTable,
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
      <p className="about">The components in the app, through bi-components/react. The browser answers: DuckDB-WASM on a CSV file and a file of measures. No server. <a href="https://github.com/unytics/bi-components/tree/main/docs/examples/react-static#how-it-works">How it works</a> · <a href="https://unytics.io/bi-components/examples/">All examples</a></p>
      <Dashboard onChange={(state) => setFilters(state.filters)}>
        {/* DuckDB-WASM loads the CSV file in the browser; components name measures of the file of measures */}
        <SourceTable name="orders" url={ordersUrl} measuresFile={measuresUrl} dateColumn="date" />


        <BiDashboard>
          <PeriodFilter max="2026-11-29" presets="30d,90d,365d,ytd,all" default="2026-06-01, 2026-11-29" />
          <ValueFilter dimension="channel" type="segmented" label="Channel" />
          <ValueFilter dimension="country" type="select" label="Country" />

          {/* --8<-- [start:cards] */}
          <ScoreCard title="Revenue" measure="revenue" compare="year" />
          <ScoreCard title="Orders" measure="orders" compare="year" />
          <ScoreCard title="Average order" measure="avg_order_value" compare="year" />
          {/* --8<-- [end:cards] */}
          <ScoreCard title="Units" measure="units" compare="year" />

          <BiRow>
            <BarChart title="Revenue by country" measure="revenue" by="country" sortBy="revenue desc" height="300px" />
            <LineChart title="Revenue by week" measure="revenue" time="week" height="300px" />
          </BiRow>
          <BiRow>
            <BarChart title="Revenue by month and channel" measure="revenue" time="month" breakdownBy="channel" stacked height="300px" />
            <PieChart title="Orders by category" measure="orders" by="category" height="300px" />
          </BiRow>
          <DataTable title="Detail by category" by="category" measure="revenue, orders, units, avg_order_value" sortBy="revenue desc" />
        </BiDashboard>

        {/* After the reference dashboard (docs/examples/data/dashboard.html), what this example adds: the state of the
            app given to a component as a prop, and the selection of the dashboard read by the app */}
        <section className="extra">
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
          <BarChart title={`${MEASURES[measure]} by country`} measure={measure} by="country" sortBy={`${measure} desc`} height="300px" />
        </section>
      </Dashboard>
    </main>
  );
}
