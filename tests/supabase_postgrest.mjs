// A Supabase project for the tests, without Docker or network: Postgres in WebAssembly (PGlite), with the roles
// and auth.jwt() of Supabase (tests/fixtures/supabase/supabase.sql), sql/supabase/install.sql, the sample of
// docs/examples/supabase/sample.sql and the orders of the examples. In front of it, what PostgREST does for
// POST /rest/v1/rpc/<function>: the JWT checked (HS256, a secret of the tests), then in one transaction
// `set local role <role of the JWT>`, `request.jwt.claims` set to its claims, read only for a stable function,
// and the function called with the body. Errors as PostgREST writes them: { code, message, details, hint }.
//
// Used by tests/supabase.test.mjs (the transport and fetch of the connector) and tests/e2e (an HTTP server).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const ROOT = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8');

// The JWT secret of the tests (Supabase signs its JWTs with the project's own)
export const JWT_SECRET = 'a secret of the tests of bi-components, never a real one';
const base64url = (data) => Buffer.from(data).toString('base64url');
export function sign(claims, secret = JWT_SECRET) {
  const head = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify(claims));
  return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
}

// The legacy anon key of the project: a JWT of the role anon, public
export const ANON_KEY = sign({ role: 'anon', iss: 'supabase' });
// The publishable key of the project (new-style keys): not a JWT, public
export const PUBLISHABLE_KEY = 'sb_publishable_tests_of_bi_components';

// A user's JWT as Supabase signs it: role authenticated, the claims of app_metadata
export function userToken(appMetadata = {}, { sub = '00000000-0000-0000-0000-000000000001', expiresIn = 3600 } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return sign({ sub, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + expiresIn, app_metadata: appMetadata, user_metadata: {} });
}

function verify(token) {
  const [head, body, signature] = String(token).split('.');
  if (!signature) {
    return null;
  }
  const expected = createHmac('sha256', JWT_SECRET).update(`${head}.${body}`).digest();
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  return typeof claims.exp === 'number' && claims.exp < Date.now() / 1000 ? 'expired' : claims;
}

// The orders of the examples, as rows of public.orders
function orderRows() {
  const [header, ...lines] = read('docs/examples/data/orders.csv').trim().split('\n');
  const columns = header.split(',');
  return lines.map((line) => Object.fromEntries(line.split(',').map((value, index) => [columns[index], value])));
}

// A database with everything installed. `extra`: more SQL, run as postgres after the sample.
export async function createDatabase({ extra = '' } = {}) {
  const db = await PGlite.create();
  await db.exec(read('tests/fixtures/supabase/supabase.sql'));
  await db.exec(read('sql/supabase/install.sql'));
  await db.exec(read('docs/examples/supabase/sample.sql'));
  const rows = orderRows();
  for (let start = 0; start < rows.length; start += 500) {
    const chunk = rows.slice(start, start + 500);
    const values = chunk.map((_, index) => `($${index * 7 + 1}::date, $${index * 7 + 2}, $${index * 7 + 3}, $${index * 7 + 4}, $${index * 7 + 5}, $${index * 7 + 6}::integer, $${index * 7 + 7}::numeric)`);
    await db.query(
      `insert into public.orders (date, country, category, channel, customer_type, quantity, revenue) values ${values.join(', ')}`,
      chunk.flatMap((row) => [row.date, row.country, row.category, row.channel, row.customer_type, row.quantity, row.revenue]),
    );
  }
  if (extra) {
    await db.exec(extra);
  }
  return db;
}

// The database of the live demo (docs/examples/supabase/demo.sql): the sales of the stores North and South, made
// by the SQL itself. `runs`: how many times demo.sql runs (it must add nothing the second time).
export async function createDemoDatabase({ runs = 1 } = {}) {
  const db = await PGlite.create();
  await db.exec(read('tests/fixtures/supabase/supabase.sql'));
  await db.exec(read('sql/supabase/install.sql'));
  for (let run = 0; run < runs; run += 1) {
    await db.exec(read('docs/examples/supabase/demo.sql'));
  }
  return db;
}

// PostgREST's status for an error of Postgres (the ones these tests meet)
function statusOf(code, anonymous) {
  if (code === '42501') {
    return anonymous ? 401 : 403;
  }
  if (code === '57014') {
    return 500;
  }
  if (/^(22|23|P0|42)/.test(code)) {
    return code === '42883' || code === '42P01' ? 404 : 400;
  }
  return 500;
}

// POST /rpc/<name> of PostgREST over `db`. Resolves to { status, body } (body: the JSON text).
export function postgrest(db) {
  let queue = Promise.resolve();
  const error = (status, code, message) => ({ status, body: JSON.stringify({ code, message, details: null, hint: null }) });
  async function call(name, body, headers) {
    const lower = Object.fromEntries(Object.entries(headers || {}).map(([key, value]) => [key.toLowerCase(), value]));
    if (!lower.apikey) {
      return error(401, 'PGRST000', 'No API key found in request');  // what Supabase's gateway answers
    }
    const bearer = String(lower.authorization || '').replace(/^Bearer\s+/i, '');
    // A publishable key (sb_publishable_...) is not a JWT: Supabase's gateway gives it the role anon. In
    // Authorization, it is accepted only when it is the apikey itself (what Supabase answers otherwise: 401)
    const publishable = String(lower.apikey).startsWith('sb_publishable_');
    if (bearer && !bearer.includes('.') && bearer !== lower.apikey) {
      return error(401, 'PGRST301', 'Invalid JWT');
    }
    const claims = (!bearer || bearer === lower.apikey) && publishable ? { role: 'anon' } : verify(bearer || lower.apikey);
    if (claims === 'expired') {
      return error(401, 'PGRST303', 'JWT expired');
    }
    if (!claims) {
      return error(401, 'PGRST301', 'JWSError JWSInvalidSignature');
    }
    if ((lower['content-profile'] || 'public') !== 'bi') {
      return error(406, 'PGRST106', 'The schema must be one of the following: public, bi');
    }
    if (!['bi_query', 'bi_capabilities'].includes(name)) {
      return error(404, 'PGRST202', `Could not find the function bi.${name} in the schema cache`);
    }
    const role = claims.role === 'authenticated' ? 'authenticated' : 'anon';
    const args = name === 'bi_query' ? ['select bi.bi_query($1::jsonb) as result', [JSON.stringify(body?.spec ?? null)]] : ['select bi.bi_capabilities() as result', []];
    try {
      const result = await db.transaction(async (tx) => {
        // What PostgREST runs before the call: the role, the claims, read only for a stable function
        await tx.exec('set transaction read only');
        await tx.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [role, JSON.stringify(claims)]);
        return tx.query(...args);
      });
      return { status: 200, body: JSON.stringify(result.rows[0].result) };
    }
    catch (failure) {
      const code = failure.code || 'XX000';
      return error(statusOf(code, role === 'anon'), code, failure.message);
    }
  }
  // One connection: one call at a time, as a pool of one
  return (name, body, headers) => {
    const next = queue.then(() => call(name, body, headers));
    queue = next.catch(() => {});
    return next;
  };
}

// The same, as the `transport` of createSupabaseEngine
export function postgrestTransport(db) {
  const rpc = postgrest(db);
  return async (name, body, headers) => {
    const { status, body: text } = await rpc(name, body, headers);
    const answer = JSON.parse(text);
    return status === 200 ? { result: answer } : { error: answer, status };
  };
}

// The same, as a `fetch` for https://<project>.supabase.co/rest/v1/rpc/<name>
export function postgrestFetch(db) {
  const rpc = postgrest(db);
  return async (url, init = {}) => {
    const name = new URL(url).pathname.split('/rpc/')[1];
    const { status, body } = await rpc(name, JSON.parse(init.body || '{}'), init.headers);
    return new Response(body, { status, headers: { 'content-type': 'application/json' } });
  };
}

// The same, as an HTTP server on 127.0.0.1 (a port of its own): POST /rest/v1/rpc/<name>, with the CORS headers
// Supabase answers, for a page in a browser. Resolves to { server, url }.
export async function startPostgrestServer(db) {
  const http = await import('node:http');
  const rpc = postgrest(db);
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'apikey, authorization, content-type, content-profile, accept-profile, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
  };
  const server = http.createServer((request, response) => {
    const name = new URL(request.url, 'http://localhost').pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1];
    if (request.method === 'OPTIONS') {
      response.writeHead(204, cors).end();
      return;
    }
    if (request.method !== 'POST' || !name) {
      response.writeHead(404, cors).end();
      return;
    }
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', async () => {
      let body = null;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      }
      catch {
        response.writeHead(400, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify({ code: 'PGRST102', message: 'Empty or invalid json' }));
        return;
      }
      const { status, body: text } = await rpc(name, body, request.headers);
      response.writeHead(status, { ...cors, 'content-type': 'application/json' }).end(text);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}
