// httpResolver: resolveQuery for embedDashboard on an endpoint of the Host, one request per query
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { httpResolver } from '../src/connectors/http-resolver.js';

function fakeFetch(reply, status = 200) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, ...init, body: JSON.parse(init.body) });
    return { ok: status >= 200 && status < 300, status, json: async () => (typeof reply === 'function' ? reply(JSON.parse(init.body)) : reply) };
  };
  return { fetch, calls };
}

test('one POST per query, in the protocol of <source-api>, with the body and headers of the moment', async () => {
  const { fetch, calls } = fakeFetch((body) => ({ answers: { q: { contract: 1, rows: [{ n: body.queries.q.measures.length }], meta: { from: body.profile } } } }));
  let profile = 'global_hq';
  const resolve = httpResolver('/api/queries', { body: () => ({ profile }), headers: { 'x-team': 'sales' }, fetch });
  const spec = { contract: 1, mode: 'semantic', measures: ['revenue'] };
  const [first, second] = await Promise.all([resolve(spec), resolve({ ...spec, measures: ['revenue', 'orders'] })]);
  assert.deepEqual(first, { contract: 1, rows: [{ n: 1 }], meta: { from: 'global_hq' } });  // passed on with its contract
  assert.deepEqual(second.rows, [{ n: 2 }]);
  assert.equal(calls.length, 2);   // never gathered: each component gets its answer as soon as it comes
  assert.deepEqual(calls[0].body, { profile: 'global_hq', queries: { q: spec } });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].credentials, 'same-origin');
  assert.deepEqual(calls[0].headers, { 'content-type': 'application/json', 'x-team': 'sales' });
  profile = 'western_europe';
  await resolve(spec);
  assert.equal(calls[2].body.profile, 'western_europe');
});

test('a refusal, an HTTP error or a reply without the answer is an error of that query', async () => {
  await assert.rejects(httpResolver('/q', fakeFetch({ answers: { q: { error: 'Access denied: no access to any region' } } }))({}), /Access denied: no access to any region/);
  await assert.rejects(httpResolver('/q', fakeFetch({ detail: 'Too many queries' }, 422))({}), /Too many queries/);
  await assert.rejects(httpResolver('/q', fakeFetch({}, 500))({}), /The server answered 500/);
  await assert.rejects(httpResolver('/q', fakeFetch({ answers: {} }))({}), /The server answered 200/);
  assert.throws(() => httpResolver(), /address of your endpoint/);
});

test('an answer of another contract, or of none, is an error of that query', async () => {
  const message = (got) => `The engine answered contract ${got}, this page reads contract 1: update the engine or the version of BI Components on the page.`;
  await assert.rejects(httpResolver('/q', fakeFetch({ answers: { q: { contract: 2, rows: [] } } }))({}), { message: message('2') });
  await assert.rejects(httpResolver('/q', fakeFetch({ answers: { q: { rows: [] } } }))({}), { message: message('none') });
});
