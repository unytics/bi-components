// resolveQuery for the sandboxed dashboard: the queries of one render leave together, in one POST to the
// server, with who is looking. The server checks each query again and applies the rights of the viewer.
//
//   POST url   { profile, queries: { id: query } }  ->  { answers: { id: { rows, meta } | { error } } }
export function createResolveQuery(url, body, waitMs = 10) {
  let pending = [];
  async function send() {
    const batch = pending;
    pending = [];
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body(), queries: Object.fromEntries(batch.map((item, index) => [index, item.spec])) }),
      });
      const { answers, detail } = await response.json();
      batch.forEach((item, index) => {
        const answer = answers?.[index];
        if (answer && !answer.error) {
          item.resolve(answer);
        } else {
          item.reject(new Error(answer?.error || detail || `The server answered ${response.status}`));
        }
      });
    } catch (error) {
      batch.forEach((item) => item.reject(error));
    }
  }
  return (spec) => new Promise((resolve, reject) => {
    pending.push({ spec, resolve, reject });
    if (pending.length === 1) {
      setTimeout(send, waitMs);
    }
  });
}

// The folder of bi-components.js, echarts.js and ssf.js, named once in index.html
export const LIBRARY = new URL(document.querySelector('meta[name="bi-components-libraries"]').content, location.href);

// The viewers of the server (docs/examples/playground/core/playground.py): their rights are applied there
export const PROFILES = {
  global_hq: 'Global HQ: every country',
  western_europe: 'Western Europe: France, Germany, Spain',
  unprovisioned: 'Unprovisioned: no country, refused',
};
