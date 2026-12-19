// resolveQuery for embedDashboard, on an HTTP endpoint of yours: one request per query, so each component draws as
// soon as its own answer arrives, and a fast score card never waits for a slow table.
//
//   embedDashboard(container, { html, resolveQuery: httpResolver('/api/queries', { body: () => ({ profile }) }) });
//
// The protocol is the one of <source-api>, with one query in each request: any server that answers it
// (engine.answer in Python) answers this too.
//
//   POST <url>   { ...body, "queries": { "q": QuerySpec } }   ->   { "answers": { "q": { contract, columns, rows, meta } | { contract, error } } }
//
// The answer of the server is passed on as it is, with its contract: the Host refuses one of another contract, and
// this function one of none (a server that writes no contract is of another version).
//
// `headers` and `body` are objects, or functions called for each query (who is looking, a token that changes).
// The cookies of the page go with each request to its own origin (`credentials: 'same-origin'`).

import { CONTRACT, showContract } from '../capabilities.js';
import { msg } from '../i18n_core.js';

export function httpResolver(url, { headers = {}, body = {}, fetch: fetchFn = globalThis.fetch?.bind(globalThis) } = {}) {
  if (typeof url !== 'string' && !(url instanceof URL)) {
    throw new Error('httpResolver needs the address of your endpoint, e.g. httpResolver("/api/queries")');
  }
  const value = (option) => (typeof option === 'function' ? option() : option);
  return async function resolveQuery(spec) {
    const response = await fetchFn(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...value(headers) },
      body: JSON.stringify({ ...value(body), queries: { q: spec } }),
    });
    const reply = await response.json().catch(() => ({}));
    const answer = reply?.answers?.q;
    if (!response.ok || !answer || answer.error) {
      throw new Error(answer?.error || (typeof reply?.detail === 'string' ? reply.detail : '') || `The server answered ${response.status}`);
    }
    if (answer.contract !== CONTRACT) {
      throw new Error(msg('error.contract', { got: showContract(answer.contract), contract: CONTRACT }, globalThis.document?.documentElement));
    }
    return answer;
  };
}
