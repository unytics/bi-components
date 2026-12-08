# Supabase

Your data is in a [Supabase](https://supabase.com) project, and your users sign in with Supabase Auth. A static page shows them a dashboard, answered by Postgres with the rights of each user. No backend of yours:

``` html
<source-supabase url="https://abcdefgh.supabase.co" anon-key="eyJ..."></source-supabase>

<score-card measure="revenue" compare="year"></score-card>
<bar-chart measure="revenue" by="country"></bar-chart>

<script src="https://cdn.jsdelivr.net/npm/bi-components/dist/bi-components.js" defer></script>
```

The page sends names (`revenue`, `country`, a grain, a period, filters). A Postgres function, `bi.bi_query`, finds the measures in a table you write, builds the SQL, and runs it as the signed-in user: the row-level security policies of your tables decide which rows each user sees.

## When to use it

- Your app already uses Supabase Auth, and its tables have row-level security (or you will add it).
- You want dashboards in that app without writing an API for them.
- Your measures fit in one aggregate each: `sum(revenue)`, `count(*)`, `count(distinct customer_id)`, and ratios of two of them.

Use [your backend](backend.md) instead when the rights of a user are not in Postgres, or when the measures need joins and logic that belong in a [semantic layer](query-engine.md).

## Who sees what

```
browser                          Supabase (PostgREST)                  Postgres
supabase-js session
  |-- POST /rest/v1/rpc/bi_query ----->|                                   |
  |   apikey: <anon key>               | checks the JWT, then              |
  |   Authorization: Bearer <user JWT> | set role authenticated;           |
  |   {"spec": {"metrics": [...]}}     | request.jwt.claims = its claims   |
  |                                    |-- bi.bi_query(spec) ------------->|
  |                                    |   security invoker: as the user   |
  |                                    |   names -> bi.measures (yours)    |
  |                                    |   values -> literals              |
  |                                    |   row-level security of the table |
  |<-- {"rows": [...]} ----------------|<----------------------------------|
```

1. **The browser** holds the user's Supabase session (supabase-js keeps it). Each query of the components goes to PostgREST with the anon key and the user's JWT. It never contains SQL.
2. **PostgREST** checks the JWT, switches to the role `authenticated`, and puts the claims of the JWT where `auth.jwt()` reads them. It calls a `stable` function in a read-only transaction.
3. **`bi.bi_query`** is `security invoker`: it runs as the user, never as its owner. It looks each name up in `bi.measures`, `bi.dimensions` and `bi.tables`, writes identifiers with `format('%I')` and values with `format('%L')`. The SQL of a measure is yours, read from `bi.measures`, which the API roles can read but never write.
4. **Postgres row-level security** applies to the table, with the claims of the user. The policy of the example reads the countries of the user's `app_metadata`.

What a user can do with the anon key and their own JWT, they could already do with supabase-js: read the rows the policies give them. `bi.bi_query` adds aggregates of those rows, nothing more. Without a JWT, the call is made as `anon`, which `bi.bi_query` refuses: the components say "Sign in to see this dashboard".

## Install in 5 steps

1. **Install the functions.** In the SQL editor of your project, run [`sql/supabase/install.sql`](https://github.com/unytics/bi-components/blob/main/sql/supabase/install.sql) (also in the npm package, `node_modules/bi-components/sql/supabase/install.sql`). It creates the schema `bi`, its four tables, `bi.bi_query` and `bi.bi_capabilities`, executable by `authenticated` only.
2. **Expose the schema.** Project Settings > Data API > Exposed schemas: add `bi`. (`install.sql` already grants `usage on schema bi` to `authenticated`.) Since 30 October 2026, new projects do not expose new tables to the API by default: only the two functions need to be reachable.
3. **Say what the components may ask.** Insert your tables, dimensions and measures (below). To try with the orders of the examples, run [`docs/examples/supabase/sample.sql`](https://github.com/unytics/bi-components/blob/main/docs/examples/supabase/sample.sql), then load the rows:
   ``` bash
   psql "$DATABASE_URL" -c "\copy public.orders (date, country, category, channel, customer_type, quantity, revenue) from 'docs/examples/data/orders.csv' with (format csv, header)"
   ```
4. **Give your users their rights.** Row-level security on each table, with a policy for `authenticated`. In the example, an admin sets the countries of a user, and the policy reads them:
   ``` sql
   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"countries": ["France", "Spain"]}' where email = 'someone@example.com';
   ```
   Use `app_metadata`, never `user_metadata`: a user can change their own `user_metadata` from the browser.
5. **Add the tag** to a page of your app, with the URL and the anon key of the project (Project Settings > API), and check the setup with the [audit](#the-audit).

The page signs in with supabase-js as usual. Give the client to the tag, so that a sign-in or a sign-out makes the components ask again:

``` html
<source-supabase url="https://abcdefgh.supabase.co" anon-key="eyJ..."></source-supabase>
<script type="module">
  import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
  const supabase = createClient('https://abcdefgh.supabase.co', 'eyJ...');
  document.querySelector('source-supabase').client = supabase;
</script>
```

Without `client`, the tag reads the session supabase-js keeps in `localStorage` (`sb-<project>-auth-token`; another key with `storage-key`). An app that gets its JWT another way gives `token-url`, an address of your backend that answers `{"token": "..."}`. With React or Vue: `<SourceSupabase url="..." anonKey="..." client={supabase} />`.

## What the components may ask

Four tables of the schema `bi`, written by you (the API roles only read them):

``` sql
insert into bi.tables (name, schema_name, table_name, time_column) values ('orders', 'public', 'orders', 'date');

insert into bi.dimensions (table_name, name, column_name, label) values
  ('orders', 'country', 'country', 'Country'),
  ('orders', 'order_amount', 'revenue', 'Order amount');

insert into bi.measures (name, table_name, sql, filter, additive, format, label) values
  ('revenue', 'orders', 'sum(revenue)', null, 'sum', 'eur', 'Revenue'),
  ('orders', 'orders', 'count(*)', null, 'sum', 'int', 'Orders'),
  ('customers', 'orders', 'count(distinct customer_id)', null, null, 'int', 'Customers'),
  ('web_revenue', 'orders', 'sum(revenue)', 'channel = ''Web''', 'sum', 'eur', 'Web revenue');
insert into bi.measures (name, table_name, numerator, denominator, format, label) values
  ('avg_order_value', 'orders', 'revenue', 'orders', 'eur', 'Average order value');

insert into bi.params (name, table_name, type, "where", label) values
  ('returning_only', 'orders', 'boolean', 'customer_type = ''Returning''', 'Returning customers only');
```

| Table | |
|---|---|
| `bi.tables` | A table or a view the components may read, and its time column (`date`, `timestamp` or `timestamptz`; null for none). A view must be `with (security_invoker = true)`. |
| `bi.dimensions` | A column of a table, under the name the components use: `by="country"`. |
| `bi.measures` | `sql`: one aggregate on the columns of the table. `filter`: a condition on the rows it counts, for an `sql` that is one aggregate call. `numerator` and `denominator`: a ratio of two measures, computed on the whole group. `additive`: `sum` for sums and counts, `min`, `max`, null otherwise; it says how the browser adds a measure up again for a week a year before or a histogram. `format`, `label`, `description`, `synonyms`. |
| `bi.params` | A [`param-*`](query-engine.md#your-own-parameters) or an `<option-filter>` of the page: `where` is added when it is given. `{value}` in it is the value, written as a literal. |

The time column is named `date` in the answers. The measures of [the sample](https://github.com/unytics/bi-components/blob/main/docs/examples/supabase/sample.sql) have the names of the other examples: their dashboards work unchanged.

## What it answers

- Measures and dimensions by name, totals, the values of a dimension (`<value-filter>`).
- Time series by day, week (Monday), month, quarter or year: `date_trunc` of the time column. A period, both days included.
- Filters: values and lists (`in`, `is null`), `{"between": [a, b]}`, `{"contains": "text"}` (case-insensitive). Params, and options of the page named in `bi.params`.
- Comparisons (`yoy`, `mom`, `prev_period`, `yoy_364`), weeks a year before, histograms, the order and the limit: computed in the browser by [the layer of the engines](engines.md), from one `bi.bi_query` call per simple query. A comparison by week, or a histogram, of a measure that is not `additive` (a distinct count) is refused; so is a ratio of measures that are not.

On the orders of the examples, the answers are those of Cube and of the measures engine on the same queries: [`tests/supabase.test.mjs`](https://github.com/unytics/bi-components/blob/main/tests/supabase.test.mjs) runs the cases of [`cube_cases.json`](https://github.com/unytics/bi-components/blob/main/tests/fixtures/cube_cases.json) on Postgres in WebAssembly (PGlite), and CI runs them again through a real PostgREST 13 and Postgres 17. The conformance suite passes.

## `bi.bi_query`, directly

The function takes one simple query (the [definition](engines.md#a-simple-query)) and returns one `jsonb` value:

``` sql
select bi.bi_query('{"metrics": ["revenue"], "dimensions": ["country"], "date_granularity": "month",
                     "date_range": ["2026-01-01", "2026-03-31"], "order": [["date", "asc"]], "limit": 100}');
-- {"rows": [{"date": "2026-01-01", "country": "Belgium", "revenue": 3755.71}, ...], "row_count": 15, "truncated": false}
```

- One value, never a set of rows: PostgREST's `max-rows` (1,000 on Supabase) cannot cut the answer without a word. The function returns 50,000 rows at most, and `truncated: true` beyond; the tag then refuses the query ("More than 50000 rows") instead of showing part of it.
- `bi.bi_capabilities()` gives the measures, dimensions and params of the tables the caller can read.
- Errors are Postgres errors (`22023` for a query it refuses, with the reason), which PostgREST returns as `{code, message}`. The tag shows the message.

## The audit

``` bash
npm install pg
npx bi-components check-supabase --db-url "postgresql://postgres:...@db.abcdefgh.supabase.co:5432/postgres"
```

It reads the catalog ([`sql/supabase/audit.sql`](https://github.com/unytics/bi-components/blob/main/sql/supabase/audit.sql), which you can also run in the SQL editor) and fails when:

- a table of `bi.tables` has no row-level security, or a view is not `security_invoker`, or a table a view reads has none;
- a materialized view is readable by `anon` or `authenticated`, anywhere: it has no row-level security;
- a function of `bi` is `security definer`, or `anon` can execute it, or `bi.bi_query` is not `stable`;
- `bi.bi_query` has no `statement_timeout`, nor the role `authenticated`;
- `anon` or `authenticated` can write `bi.measures`, `bi.dimensions`, `bi.tables` or `bi.params`.

It warns when a table has row-level security but no policy (no user sees a row), or when `anon` can read it. Exit code 1 when a check fails.

## Limits

- **Named measures only.** A page cannot write `measure="sum(revenue)"` or `table="orders"`: the browser is not trusted, and an expression written in a page could read any column the user can read, in any way, or cost a lot. Measures are SQL you write once in `bi.measures`. A page that needs a new measure asks you for it.
- **One table per query.** The measures and dimensions of one query come from one table or view. Join in a view (`security_invoker = true`) when you need columns of several tables.
- **Time.** `statement_timeout` is 8 seconds on the function (Supabase gives the same to `authenticated`): PostgREST applies the setting of a function to its call, and the tag shows "The query took too long" (error `57014`). Called from SQL directly, the timeout of the role applies. To cap the cost of a query before it runs, Supabase offers the `pg_plan_filter` extension.
- **Indexes.** Policies run on every query: index the columns they read (`country` in the example), and write `(select auth.jwt())` so that it is computed once per query.
- **No PostgREST aggregates.** PostgREST can compute `sum()` itself, but Supabase turns that off by default, and turning it on applies to every table of the API; it has no time grain, no order by an aggregate, no named measure. A function keeps the measures in one place, and its cost under your control.
- **Never a materialized view as a source.** It has no row-level security: every user would read every row. The audit flags it.
- Postgres 15 or later (`security_invoker` views). A Postgres with PostgREST but without Supabase works the same: set `rest-path=""` when PostgREST is served at `url` itself, and give a JWT with `role: authenticated`.

No live Supabase project ran these tests: they run on PGlite with the roles and `auth.jwt()` of Supabase, and in CI on PostgREST 13 and Postgres 17. The sign-in with supabase-js and the Data API settings of a project are not tested.

## In a sandboxed frame

A dashboard written by a model runs in a frame with no network ([Sandbox](sandbox.md)). Your page asks Supabase for it, with the user's session:

``` js
import { embedDashboard } from 'bi-components';
import { createSupabaseEngine } from 'bi-components/supabase';

const supabase = createSupabaseEngine({ url: 'https://abcdefgh.supabase.co', anonKey: 'eyJ...', client });
const dashboard = embedDashboard(container, {
  html,  // written by the model: no <source-supabase>
  resolveQuery: (spec) => supabase.query(spec, { options: dashboard.state.options }),
});
```

`supabase.capabilities()` gives the measures and dimensions to the model, as for [Cube](cube.md#in-a-sandboxed-frame).

## The example

[`docs/examples/supabase`](https://github.com/unytics/bi-components/tree/main/docs/examples/supabase): `sample.sql` and `index.html`, the dashboard of the [Cube example](../examples/cube.md) with `<source-supabase>` and a sign-in form. Put the URL and the anon key of your project in its `<source-supabase>`, and serve the repository (`npm run serve`, then `http://localhost:8000/docs/examples/supabase/`).
