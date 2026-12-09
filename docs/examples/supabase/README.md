# Supabase from the browser

**Live demo: <https://unytics.io/bi-components/examples/supabase/>**

Two accounts, Store North and Store South, and one dashboard. Switch accounts and the numbers change: Postgres filters the rows by the claim `app_metadata.store` of the user's JWT. The page calls the Supabase project directly. No server of ours.

```
index.html ── POST /auth/v1/token?grant_type=password ──> Supabase Auth: a JWT, app_metadata.store = "North"
           ── POST /rest/v1/rpc/bi_query, Authorization: Bearer <JWT> ──> PostgREST, as authenticated
                                                                      ──> bi.bi_query (security invoker)
                                                                      ──> bi_demo.sales, row-level security
```

- `index.html`: the demo. A switch between the two accounts, a sign-in with `fetch`, the access token given to `<source-supabase>`, a small dashboard.
- `demo.sql`: the daily sales of the two stores (800 days up to today, made by the SQL itself), the policy on `app_metadata.store`, and the measures in `bi.measures`. It can run again: it only adds the new days.
- `accounts.js`: the two accounts and their public passwords. They can only read the sales of their store; the project allows no sign-up.
- `config.js`: the URL and the publishable key of the project. Empty here: `publish-docs.yml` writes it from the repository secrets. Empty, the page says "demo not configured".
- [`../supabase-sandbox`](../supabase-sandbox): the sandbox source. The same sign-in and the same dashboard (its `dashboard.html` is the marked part of `index.html`), in a frame with no network: the page answers each query of the frame by calling `bi.bi_query` with the JWT of the user. It keeps copies of `accounts.js` and of an empty `config.js`, to stand alone; the site does not run it.
- `sample.sql`: to start a project of yours. The orders of the other examples as `public.orders`, a policy on the countries of `app_metadata`, and the measures of the other examples. It uses the same measure names as `demo.sql`: run one or the other in a project.

The workflow `.github/workflows/supabase-demo.yml` installs `install.sql` and `demo.sql`, creates the accounts, runs the audit and a live check every week. See the [guide](https://unytics.io/bi-components/guides/supabase/#the-live-demo).

## Run it on your project

1. In the SQL editor of your project (or with `psql`): `sql/supabase/install.sql`, then `demo.sql`.
2. Project Settings > Data API > Exposed schemas: add `bi`.
3. Create the two accounts, with their store in `app_metadata`: `SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=sb_secret_... node scripts/supabase_demo_users.mjs`. The secret key stays on your machine.
4. Authentication > Sign In / Providers: turn off "Allow new users to sign up".
5. Put the URL and the publishable key (`sb_publishable_...`) of the project in `config.js`. Then, from the root of the repository: `npm ci && npm run build && npm run serve`, and open <http://localhost:8000/docs/examples/supabase/>.

Check the setup: `psql "$DATABASE_URL" -f sql/supabase/audit.sql`, or `npm install pg && npx bi-components check-supabase --db-url "$DATABASE_URL"`.

Guide: [Supabase](https://unytics.io/bi-components/guides/supabase/).
