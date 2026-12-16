// The React and Vue wrappers in a real application, bundled by tests/e2e/run.mjs with esbuild (as Vite would)
// into tests/e2e/.vendor/wrappers_app.js. wrappers.html?app=react | react-sandbox | vue | vue-sandbox.
//
// What the test drives is put on `window.app`: functions that change the props, and what the callbacks got.
import { createElement as h, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createApp, h as vh, ref } from 'vue';
import * as R from '../../../../packages/react/index.js';
import * as V from '../../../../packages/vue/index.js';

const app = { changes: [], events: [], ready: 0, states: [], frameReady: 0 };
window.app = app;
const which = new URLSearchParams(location.search).get('app');
const root = document.getElementById('root');

const DASHBOARD = '<bar-chart id="sandboxed" measure="revenue" by="country" breakdown-by="channel"></bar-chart>';
const OTHER = '<score-card id="other" title="Revenue" measure="revenue" format="int"></score-card>';
// The engine of a Host: revenue by the dimensions asked
function resolveQuery(spec) {
  const values = { country: ['France', 'Spain'], channel: ['Web', 'Store'] };
  const dimensions = [...(spec.dimensions || []), ...(spec.breakdown ? [spec.breakdown] : [])];
  let rows = [{}];
  for (const dimension of dimensions) {
    rows = rows.flatMap((row) => (values[dimension] || ['A', 'B']).map((value) => ({ ...row, [dimension]: value })));
  }
  const columns = [...dimensions, 'revenue'].map((name) => ({ name }));
  return { columns, rows: rows.map((row) => ({ ...row, revenue: 100 })), meta: {} };
}
const components = new URL('/dist/bi-components.js', location.href).href;
const resources = [new URL('/tests/e2e/pages/theme_brand.css', location.href).href];

function ReactPage() {
  const [measure, setMeasure] = useState('revenue');
  const [token, setToken] = useState('one');
  const [teams, setTeams] = useState(null);
  Object.assign(app, { setMeasure, setToken, setTeams });
  return h(R.Dashboard, {
    onChange: (state, change) => app.changes.push([change.type, state.filters]),
    onEvent: (event) => app.events.push(event.type),
    onReady: () => { app.ready += 1; },
  },
  h(R.SourceApi, { url: '/fake-api/queries', body: { profile: 'hq' }, headers: () => ({ authorization: `Bearer ${token}` }) }),
  h(R.ValueFilter, { dimension: 'country', type: 'segmented' }),
  h(R.ScoreCard, { id: 'card', title: 'Revenue', measure, format: 'int' }),
  h(R.BarChart, { id: 'chart', measure: 'revenue', by: 'country', labels: true, className: 'wide', horizontal: false }),
  teams ? h('p', { id: 'teams' }, teams.length) : null);
}

function ReactSandbox() {
  const [html, setHtml] = useState(DASHBOARD);
  const [theme, setTheme] = useState('light');
  Object.assign(app, { setHtml, setTheme });
  return h(R.SandboxedDashboard, {
    ref: (dashboard) => { app.handle = dashboard; },
    html, theme, resolveQuery, components, resources,
    onStateChange: (state) => app.states.push(state.filters),
    onReady: (dashboard) => { app.frameReady += 1; app.readyGot = Boolean(dashboard?.setState); },
    onEvent: (event) => app.events.push(event.type),
    style: { height: 400 },
  });
}

if (which === 'react') {
  createRoot(root).render(h(ReactPage));
}
else if (which === 'react-sandbox') {
  createRoot(root).render(h(ReactSandbox));
}
else if (which === 'vue') {
  const token = ref('one');
  const measure = ref('revenue');
  Object.assign(app, { setToken: (value) => { token.value = value; }, setMeasure: (value) => { measure.value = value; } });
  createApp({
    render: () => vh(V.Dashboard, {
      onChange: (state, change) => app.changes.push([change.type, state.filters]),
      onEvent: (event) => app.events.push(event.type),
      onReady: () => { app.ready += 1; },
    }, () => [
      vh(V.SourceApi, { url: '/fake-api/queries', body: { profile: 'hq' }, headers: () => ({ authorization: `Bearer ${token.value}` }) }),
      vh(V.ValueFilter, { dimension: 'country', type: 'segmented' }),
      vh(V.ScoreCard, { id: 'card', title: 'Revenue', measure: measure.value, format: 'int' }),
      vh(V.BarChart, { id: 'chart', measure: 'revenue', by: 'country', labels: true, class: 'wide' }),
    ]),
  }).mount(root);
}
else if (which === 'vue-sandbox') {
  const html = ref(DASHBOARD);
  const theme = ref('light');
  Object.assign(app, { setHtml: (value) => { html.value = value; }, setTheme: (value) => { theme.value = value; } });
  createApp({
    render: () => vh(V.SandboxedDashboard, {
      ref: (component) => { app.component = component; },
      html: html.value, theme: theme.value, resolveQuery, components, resources,
      onStateChange: (state) => app.states.push(state.filters),
      onReady: (dashboard) => { app.frameReady += 1; app.readyGot = Boolean(dashboard?.setState); },
      onEvent: (event) => app.events.push(event.type),
    }),
  }).mount(root);
}
