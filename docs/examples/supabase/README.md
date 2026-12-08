# A dashboard answered by Supabase, from the browser

The dashboard of the [Cube example](../cube/static.html), answered by a Supabase project: `<source-supabase>` calls `bi.bi_query` (`sql/supabase/install.sql`) with the session of the signed-in user, and the row-level security of `public.orders` decides the rows. No server of yours.

```
index.html ── POST /rest/v1/rpc/bi_query, Authorization: Bearer <user JWT> ──> PostgREST, as authenticated
                                                                              ──> bi.bi_query (security invoker)
                                                                              ──> public.orders, row-level security
```

- `sample.sql`: the orders of the examples as `public.orders`, its policy (the claim `countries` of `app_metadata`), and the measures of the other examples in `bi.measures`.
- `index.html`: the page, with a sign-in form (supabase-js).

## Run it

1. In the SQL editor of your project: `sql/supabase/install.sql`, then `sample.sql`.
2. Project Settings > Data API > Exposed schemas: add `bi`.
3. Load the rows: `psql "$DATABASE_URL" -c "\copy public.orders (date, country, category, channel, customer_type, quantity, revenue) from 'docs/examples/data/orders.csv' with (format csv, header)"`.
4. Create a user (Authentication > Users), and give them countries: `update auth.users set raw_app_meta_data = raw_app_meta_data || '{"countries": ["*"]}' where email = '...';`
5. Put the URL and the anon key of the project in the `<source-supabase>` of `index.html`, then from the root of the repository: `npm ci && npm run build && npm run serve`, and open <http://localhost:8000/docs/examples/supabase/>.

Check the setup: `npm install pg && npx bi-components check-supabase --db-url "$DATABASE_URL"`.

Guide: [Supabase](https://unytics.io/bi-components/guides/supabase/).
