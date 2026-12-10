// The Host of the page of a saved artifact (PUBLIC_URL/artifacts/{id}, written by server.py): the HTML the model
// wrote, shown in the sandboxed frame of embedDashboard, as a Claude artifact is. Its scripts run there, with no
// access to this origin, its cookies or its API; the frame has no network, and its queries come here.
//
// This page answers them through /api/queries, with the session of whoever opens it (its cookies go with each
// request): the same function, engine and rights as the tool run_queries. The SQL of a source-view stays here
// (embedDashboard never sends it to the frame), and goes with each query on its name; the server checks it again
// at each run (check_view).
import { embedDashboard, extractViews } from './static/bi-components-host.js';

const data = JSON.parse(document.getElementById('artifact-data').textContent);
const views = Object.fromEntries(extractViews(data.html).views.map(({ name, sql, date_column: column }) => [name, { sql, ...(column ? { date_column: column } : {}) }]));
const computed = document.getElementById('computed');

// The queries of one render leave together, in one POST: { queries: { id: query } } -> { answers: { id: { rows, meta } | { error } } }
let pending = [];
async function send() {
  const batch = pending;
  pending = [];
  try {
    const response = await fetch(data.queries, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ queries: Object.fromEntries(batch.map((item, index) => [index, item.spec])) }),
    });
    const { answers, detail } = await response.json();
    batch.forEach((item, index) => {
      const answer = answers?.[index];
      if (answer && !answer.error) {
        if (answer.meta?.computed_at) {
          computed.textContent = ` · figures computed ${answer.meta.computed_at}`;
        }
        item.resolve(answer);
      }
      else {
        item.reject(new Error(answer?.error || detail || `The server answered ${response.status}`));
      }
    });
  }
  catch (error) {
    batch.forEach((item) => item.reject(error));
  }
}

function resolveQuery(spec) {
  // A query on a view of the artifact: its definition, read in the saved HTML by this page, never by the frame
  const view = spec.mode === 'table' && Object.hasOwn(views, spec.table) ? views[spec.table] : null;
  return new Promise((resolve, reject) => {
    pending.push({ spec: view ? { ...spec, view } : spec, resolve, reject });
    if (pending.length === 1) {
      setTimeout(send, 10);
    }
  });
}

// The frame loads bi-components.js, layout.css and Inter next to the file imported above, as the frames of the
// playground do; embedDashboard leaves out the lines of the artifact that load them (written for jsDelivr) and its
// source-view elements. It fills the panel, and scrolls in it, as in the panel of the playground.
embedDashboard(document.getElementById('artifact'), {
  html: data.html,
  title: data.title,
  resolveQuery,
});
