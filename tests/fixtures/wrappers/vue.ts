// Compiled by tests/wrappers.test.mjs (tsc --noEmit): what an application writes with bi-components/vue.
import { defineComponent, h } from 'vue';
import { BarChart, Dashboard, SandboxedDashboard, ScoreCard, SourceApi } from 'bi-components/vue';
import type { DashboardState } from 'bi-components/vue';

export default defineComponent({
  setup() {
    return () => h(Dashboard, { onChange: (state: DashboardState) => console.log(state.filters) }, () => [
      h(SourceApi, { url: '/api/queries', headers: () => ({ authorization: 'Bearer x' }) }),
      h(ScoreCard, { measure: 'revenue', compare: 'year' }),
      h(BarChart, { measure: 'revenue', by: 'country', breakdownBy: 'channel', horizontal: true }),
      h(SandboxedDashboard, { html: '<bar-chart></bar-chart>', resolveQuery: () => ({ rows: [] }), theme: 'dark', onStateChange: (state: DashboardState) => console.log(state) }),
    ]);
  },
});
