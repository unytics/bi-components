// Creates or updates the two accounts of the live demo (docs/examples/supabase/accounts.js) with the Auth admin
// API of the project: confirmed email, the public password of the demo, and the store in app_metadata (which only
// this API can set: a user cannot change it from the browser, unlike user_metadata). Run by
// .github/workflows/supabase-demo.yml, never in a page:
//
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=sb_secret_... node scripts/supabase_demo_users.mjs
//
// The secret key goes in the `apikey` header only: it is not a JWT, and the Auth admin API reads it there (in
// Authorization it is accepted only when it is the apikey itself). It also deletes the address the live check
// tries to sign up with, should a sign-up have been accepted. Prints no key, no token.
import { ACCOUNTS } from '../docs/examples/supabase/accounts.js';

export const SIGNUP_PROBE = 'signup-probe@demo.example.com';

function settings(env) {
  const url = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!/^https:\/\/\S+$/.test(url)) {
    throw new Error('SUPABASE_URL is not set (https://<ref>.supabase.co)');
  }
  if (!key) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not set (the secret key, sb_secret_...)');
  }
  if (key.startsWith('sb_publishable_')) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is the publishable key: the Auth admin API needs the secret key (sb_secret_...)');
  }
  return { url, key };
}

// One call of the Auth admin API: the JSON it answers, or an Error with its status and message (never the key)
async function admin({ url, key }, method, path, body, fetchFn) {
  const response = await fetchFn(`${url}/auth/v1/admin/${path}`, {
    method,
    headers: { apikey: key, 'content-type': 'application/json', accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let answer = null;
  try {
    answer = JSON.parse(text);
  }
  catch {
    // not JSON
  }
  if (!response.ok) {
    const message = answer?.msg || answer?.message || answer?.error_description || answer?.error || text.slice(0, 200);
    throw new Error(`${method} /auth/v1/admin/${path.split('?')[0]}: ${response.status} ${answer?.error_code || answer?.code || ''} ${message}`.trim());
  }
  return answer;
}

// Every user of the project, page after page (a demo project has a handful)
async function allUsers(project, fetchFn) {
  const users = [];
  for (let page = 1; page <= 20; page += 1) {
    const answer = await admin(project, 'GET', `users?page=${page}&per_page=200`, null, fetchFn);
    const found = Array.isArray(answer) ? answer : answer?.users || [];
    users.push(...found);
    if (found.length < 200) {
      break;
    }
  }
  return users;
}

export async function syncDemoUsers({ env = process.env, fetch: fetchFn = globalThis.fetch, log = console.log } = {}) {
  const project = settings(env);
  const users = await allUsers(project, fetchFn);
  const byEmail = new Map(users.map((user) => [String(user.email || '').toLowerCase(), user]));
  for (const account of ACCOUNTS) {
    // user_metadata emptied: never a place for rights (the user can write it)
    const wanted = { email: account.email, password: account.password, email_confirm: true, app_metadata: { store: account.store }, user_metadata: {} };
    const existing = byEmail.get(account.email);
    if (existing) {
      await admin(project, 'PUT', `users/${existing.id}`, wanted, fetchFn);
      log(`updated ${account.email}: app_metadata.store = ${account.store}`);
    }
    else {
      await admin(project, 'POST', 'users', wanted, fetchFn);
      log(`created ${account.email}: app_metadata.store = ${account.store}`);
    }
  }
  const probe = byEmail.get(SIGNUP_PROBE);
  if (probe) {
    await admin(project, 'DELETE', `users/${probe.id}`, null, fetchFn);
    log(`deleted ${SIGNUP_PROBE}: a sign-up was accepted before. Turn sign-ups off (Authentication > Sign In / Providers)`);
  }
  const others = users.filter((user) => ![...ACCOUNTS.map((account) => account.email), SIGNUP_PROBE].includes(String(user.email || '').toLowerCase()));
  if (others.length) {
    log(`::warning::${others.length} other user(s) in the project: they get the role authenticated, and see no sales (no store in app_metadata)`);
  }
  return users.length;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  syncDemoUsers().catch((error) => {
    console.error(`::error::${error.message}`);
    process.exit(1);
  });
}
