// bi-components check-supabase --db-url postgres://...: the audit of a Supabase project that answers the
// components with sql/supabase/install.sql. It runs sql/supabase/audit.sql (the catalog only, no write) and prints
// one line per check. Exit code: 0 when no check fails, 1 when one does, 2 for a wrong usage.
//
// The Postgres driver is not a dependency of the package: `npm install pg` next to it, or run
// sql/supabase/audit.sql in the SQL editor of the project, which gives the same rows.
import { readFileSync } from 'node:fs';

export const USAGE = `Usage: bi-components check-supabase --db-url <postgres url> [--json]

Audits a Supabase (or Postgres) database that answers BI Components with sql/supabase/install.sql: row-level
security on every table bi.bi_query can read, views with security_invoker, no materialized view readable by the
API roles, the functions security invoker, stable, not executable by anon, with a statement_timeout, and the
definitions (bi.measures...) not writable by anon or authenticated. It only reads the catalog.

Options:
  --db-url <url>    The connection string of the database (Project Settings > Database > Connection string),
                    or the environment variable DATABASE_URL. Connect as postgres, or a role that reads the catalog.
  --json            Print { ok, checks } as JSON

It needs the Postgres driver: npm install pg. Without it, run sql/supabase/audit.sql in the SQL editor.
Exit code: 0 when no check fails, 1 when one does, 2 for a wrong usage.
`;

export class UsageError extends Error {}

export const AUDIT_SQL = new URL('../sql/supabase/audit.sql', import.meta.url);

function parse(args, env) {
  const options = { json: false, dbUrl: env.DATABASE_URL || null };
  for (let index = 0; index < args.length; index += 1) {
    const [name, inline] = args[index].startsWith('--') ? args[index].split(/=(.*)/s) : [args[index]];
    if (name === '--json') {
      options.json = true;
    }
    else if (name === '--db-url') {
      options.dbUrl = inline ?? args[index += 1];
      if (!options.dbUrl) {
        throw new UsageError('--db-url needs a value');
      }
    }
    else {
      throw new UsageError(`Unknown option: ${args[index]}`);
    }
  }
  if (!options.dbUrl) {
    throw new UsageError('Which database? Give --db-url postgres://... (or DATABASE_URL)');
  }
  if (!/^postgres(ql)?:\/\//.test(options.dbUrl)) {
    throw new UsageError('--db-url is a connection string: postgresql://postgres:...@db.<project>.supabase.co:5432/postgres');
  }
  return options;
}

// A client of the `pg` package, when it is installed: { query(sql) -> { rows }, end() }
async function pgClient(url) {
  let pg;
  try {
    pg = await import('pg');
  }
  catch {
    throw new UsageError('check-supabase needs the Postgres driver: npm install pg. Or run sql/supabase/audit.sql in the SQL editor of the project');
  }
  const Client = pg.default?.Client || pg.Client;
  // As psql does by default (sslmode=prefer): TLS first, without checking the certificate, then without TLS if the
  // server has none. Supabase's pooler refused the password over a connection without TLS ("password
  // authentication failed") that it accepted over TLS. An sslmode in the URL is applied as written.
  const attempts = /[?&](sslmode|ssl)=/i.test(url) ? [{}] : [{ ssl: { rejectUnauthorized: false } }, {}];
  for (const [index, extra] of attempts.entries()) {
    const client = new Client({ connectionString: url, ...extra });
    try {
      await client.connect();
      return client;
    }
    catch (error) {
      if (index === attempts.length - 1 || !/does not support SSL/i.test(error?.message || '')) {
        throw error;
      }
    }
  }
  throw new Error('unreachable');
}

// The rows of audit.sql, on a client that has `query(sql) -> { rows }`
export async function runAudit(client) {
  const { rows } = await client.query(readFileSync(AUDIT_SQL, 'utf8'));
  return rows.map(({ status, check, object, detail }) => ({ status, check, object, detail }));
}

const MARKS = { ok: 'ok  ', warn: 'warn', fail: 'FAIL' };

// The command. `connect(url)`: another way to reach the database (tests).
export async function checkSupabaseCommand(args, { connect = pgClient, env = process.env, log = console.log } = {}) {
  const { json, dbUrl } = parse(args, env);
  const client = await connect(dbUrl);
  let checks;
  try {
    checks = await runAudit(client);
  }
  finally {
    await client.end?.();
  }
  const ok = !checks.some((item) => item.status === 'fail');
  if (json) {
    log(JSON.stringify({ ok, checks }, null, 2));
  }
  else {
    const width = Math.max(0, ...checks.map((item) => item.check.length));
    for (const item of checks) {
      log(`${MARKS[item.status] || item.status}  ${item.check.padEnd(width)}  ${item.object}: ${item.detail}`);
    }
    const count = (status) => checks.filter((item) => item.status === status).length;
    log(`${count('fail')} failed, ${count('warn')} to look at, ${count('ok')} ok`);
  }
  return ok ? 0 : 1;
}
