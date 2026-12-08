// resolveQuery for embedDashboard: the queries of one render leave together, in one POST to the engine, as
// <source-api> sends them. Each gets its answer, or its error.
export function resolveQuery(url, { fetch: fetchFn = globalThis.fetch.bind(globalThis), waitMs = 10 } = {}) {
  let pending = [];
  async function send() {
    const batch = pending;
    pending = [];
    try {
      const response = await fetchFn(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ queries: Object.fromEntries(batch.map((item, index) => [String(index), item.spec])) }),
      });
      const { answers, detail } = await response.json();
      batch.forEach((item, index) => {
        const answer = answers?.[String(index)];
        if (answer && !answer.error) {
          item.resolve(answer);
        }
        else {
          item.reject(new Error(answer?.error || detail || `The engine answered ${response.status}`));
        }
      });
    }
    catch (error) {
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
