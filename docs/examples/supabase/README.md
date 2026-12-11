# Supabase · static

Two accounts, Store North and Store South, and one dashboard. Switch accounts and the numbers change: Postgres filters the rows by the claim `app_metadata.store` of the user's JWT. The page calls the Supabase project directly. No server of ours.

[Open live](https://unytics.io/bi-components/examples/supabase/). Source: [static](https://github.com/unytics/bi-components/tree/main/docs/examples/supabase) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/supabase-sandbox) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

Row-level security without a backend: the database already knows who is signed in, so the page can query it from the browser. The guide: [Supabase](https://unytics.io/bi-components/guides/semantic-layers/#supabase).

## How it works

![The page signs in to Supabase and calls one Postgres function with the token; row-level security returns only the rows of the account](https://unytics.io/bi-components/assets/diagrams/supabase.svg)

1. The page signs in with `fetch` (`POST /auth/v1/token`) and gets a JWT whose `app_metadata.store` is `North` or `South`.
2. `<source-supabase>` sends each query, with that token, to `bi.bi_query` through PostgREST. The function is `security invoker`: it runs as the user.
3. The policy on `bi_demo.sales` reads the store from the token. The measures live in `bi.measures`.

## Run it locally

On a Supabase project of yours, run `sql/supabase/install.sql` then `demo.sql`, add `bi` to the exposed schemas (Project Settings > Data API), turn off sign-ups, and put the URL and publishable key in `config.js`. Then:

```bash
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=sb_secret_... node scripts/supabase_demo_users.mjs
npm ci && npm run build && npm run serve      # http://localhost:8000/docs/examples/supabase/
```

The first line creates the two accounts; the secret key stays on your machine. Check the setup with `psql "$DATABASE_URL" -f sql/supabase/audit.sql`.

## Key files

| File | Role |
|---|---|
| `index.html` | The demo: the account switch, the sign-in, `<source-supabase>`, the dashboard |
| `demo.sql` | The daily sales of the two stores, the policy on `app_metadata.store`, the measures. It can run again |
| `accounts.js` | The two accounts and their public passwords: they can only read their store |
| `config.js` | The URL and publishable key. Empty here: `publish-docs.yml` writes it from the repository secrets |
| `sample.sql` | To start a project of yours: the orders of the other examples, a policy on countries, the same measure names |

`.github/workflows/supabase-demo.yml` installs the demo, creates the accounts, and runs the audit and a live check every week.

## Swap a piece

- **Sandbox**: [`supabase-sandbox`](https://unytics.io/bi-components/examples/code/supabase-sandbox/) shows the same dashboard in a frame with no network; the page answers each query with the JWT of the user.
- **Your data**: start from `sample.sql` instead of `demo.sql`.
