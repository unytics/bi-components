// Compiled by tests/wrappers.test.mjs (tsc --noEmit): what an application writes with bi-components/react.
import { useRef } from 'react';
import { BarChart, Dashboard, DataTable, SandboxedDashboard, ScoreCard, SourceApi, SourceCube, SourceTable, ValueFilter } from 'bi-components/react';
import type { DashboardState, EmbeddedDashboard } from 'bi-components/react';

export function Sales({ token, teams }: { token: () => string; teams: { team: string; points: number }[] }) {
  const chart = useRef<HTMLElement>(null);
  return (
    <Dashboard onChange={(state: DashboardState, change) => console.log(state.filters, change.type)} onEvent={(event) => console.log(event.type)} onReady={(dashboard) => dashboard.filters.set('country', 'France')}>
      <SourceApi url="/api/queries" body={{ workspace: 'emea' }} headers={() => ({ authorization: `Bearer ${token()}` })} />
      <SourceCube url="https://cube.example.com/cubejs-api/v1" tokenUrl="/cube-token" />
      <SourceTable name="teams" data={teams} />
      <ValueFilter dimension="channel" type="segmented" />
      <ScoreCard measure="revenue" compare="year" format="eur" />
      <ScoreCard measure="revenue" compare />
      <BarChart ref={chart} measure="revenue" by="country" breakdownBy="channel" horizontal stacked="percent" limit={10} className="wide" style={{ height: 300 }} data-id="chart" onClick={() => {}} />
      <DataTable by="store" measure="revenue, orders" search pageSize={20} download />
      {/* @ts-expect-error: no such attribute */}
      <BarChart mesure="revenue" by="country" />
      {/* @ts-expect-error: horizontal is a flag */}
      <BarChart measure="revenue" horizontal={{}} />
    </Dashboard>
  );
}

export function Generated({ html }: { html: string }) {
  const dashboard = useRef<EmbeddedDashboard | null>(null);
  return (
    <SandboxedDashboard
      ref={dashboard}
      html={html}
      resolveQuery={async (spec) => ({ rows: [], spec })}
      components="https://cdn.jsdelivr.net/npm/bi-components@1.11.0/dist/bi-components.js"
      resources={['/brand/bi-components-theme.css']}
      theme="dark"
      autoHeight
      onStateChange={(state) => console.log(state.filters)}
      onReady={(shown) => shown.setState({ theme: { mode: 'light' } })}
      style={{ height: 500 }}
    />
  );
}
