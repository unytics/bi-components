-- The live demo (https://unytics.io/bi-components/examples/supabase/): the daily sales of two stores, North and
-- South, and a policy that shows each signed-in user the rows of its store only, from the claim `store` of its
-- app_metadata. Run sql/supabase/install.sql first, then this file. It can run again: it adds the days since the
-- last run and nothing else (.github/workflows/supabase-demo.yml runs both every week).
--
-- The users get their store from you, never from themselves: app_metadata cannot be changed from the browser,
-- unlike user_metadata. The workflow sets it with the Auth admin API (scripts/supabase_demo_users.mjs):
--
--   { "app_metadata": { "store": "North" } }
--
-- This file names its measures revenue, orders, units...: the names of sample.sql. Both in one project, the last
-- one run owns them. For a project of yours, start from sample.sql.

-- A schema of its own, that the Data API does not expose: the table is read through bi.bi_query only, never as
-- /rest/v1/sales
create schema if not exists bi_demo;
revoke all on schema bi_demo from public, anon;
grant usage on schema bi_demo to authenticated;

-- One row per day, store, category and channel: about 13,000 rows for 800 days, under 2 MB
create table if not exists bi_demo.sales (
  date date not null,
  store text not null,
  category text not null,
  channel text not null,
  orders integer not null,
  units integer not null,
  revenue numeric(12, 2) not null,
  primary key (date, store, category, channel)
);
create index if not exists sales_store_date on bi_demo.sales (store, date);

-- Row-level security: the store of the claim. `(select auth.jwt())` is computed once per query, not once per row.
-- A user without the claim sees nothing.
alter table bi_demo.sales enable row level security;
drop policy if exists "sales: the store of the user" on bi_demo.sales;
create policy "sales: the store of the user" on bi_demo.sales
  for select to authenticated
  using (store = (select auth.jwt() -> 'app_metadata' ->> 'store'));
-- Read only, and only for signed-in users
revoke all on bi_demo.sales from public, anon, authenticated;
grant select on bi_demo.sales to authenticated;

-- The rows: 800 days up to today, so that the last 365 days compare with the year before. Each value comes from
-- the day, the store, the category and the channel only (hashtext, no random()): a day computed again gives the
-- same row, and `on conflict do nothing` keeps the rows already there.
with days as (
  select day::date as date from generate_series(current_date - 799, current_date, interval '1 day') as day
),
stores (store, size, growth, summer) as (
  values ('North', 1.0, 0.12, 0.5), ('South', 0.8, 0.04, 1.0)
),
categories (category, price, share, seasonal) as (
  values ('Glasses', 180.0, 0.40, 0.0), ('Sunglasses', 95.0, 0.25, 1.0), ('Lenses', 40.0, 0.25, 0.0), ('Accessories', 18.0, 0.10, 0.3)
),
channels (channel, share) as (
  values ('Store', 0.7), ('Web', 0.3)
),
grid as (
  select d.date, s.store, c.category, ch.channel, c.price,
         -- orders a day: the store, the category, the channel, a yearly growth, the weekend, the summer
         20 * s.size * c.share * ch.share
           * (1 + s.growth * ((d.date - date '2026-01-01') / 365.0))
           * case extract(isodow from d.date)
               when 6 then 1.4
               when 7 then case ch.channel when 'Store' then 0.3 else 1.3 end
               else 1 end
           * (1 + c.seasonal * s.summer * greatest(0, cos(2 * pi() * (extract(doy from d.date) - 196) / 365.0))) as expected,
         (hashtext(d.date::text || s.store || c.category || ch.channel) & 65535) / 65535.0 as noise,
         (hashtext(ch.channel || c.category || s.store || d.date::text) & 65535) / 65535.0 as basket
  from days as d cross join stores as s cross join categories as c cross join channels as ch
),
counted as (
  select *, round(expected * (0.5 + noise))::integer as orders from grid
)
insert into bi_demo.sales (date, store, category, channel, orders, units, revenue)
select date, store, category, channel, orders,
       orders + floor(orders * 0.4 * basket)::integer,
       round((orders * price * (0.85 + 0.3 * basket))::numeric, 2)
from counted
where orders > 0
on conflict (date, store, category, channel) do nothing;

-- The days that left the window
delete from bi_demo.sales where date < current_date - 799;

-- What the components may ask
insert into bi.tables (name, schema_name, table_name, time_column, label, description)
values ('sales', 'bi_demo', 'sales', 'date', 'Sales', 'Daily sales of the stores, by category and channel.')
on conflict (name) do update set schema_name = excluded.schema_name, table_name = excluded.table_name,
  time_column = excluded.time_column, label = excluded.label, description = excluded.description;

insert into bi.dimensions (table_name, name, column_name, label, description, synonyms) values
  ('sales', 'store', 'store', 'Store', 'North or South. Each demo account sees its own store only.', '{shop}'),
  ('sales', 'category', 'category', 'Category', 'Product category: Glasses, Sunglasses, Lenses or Accessories.', '{product_category}'),
  ('sales', 'channel', 'channel', 'Channel', 'Where the order was placed: Store or Web.', '{sales_channel}')
on conflict (table_name, name) do update set column_name = excluded.column_name, label = excluded.label,
  description = excluded.description, synonyms = excluded.synonyms;

-- The ratios after the measures they divide (they reference them)
insert into bi.measures (name, table_name, sql, filter, numerator, denominator, additive, format, label, description, synonyms) values
  ('revenue', 'sales', 'sum(revenue)', null, null, null, 'sum', 'eur', 'Revenue', 'Revenue of the orders.', '{sales,turnover}'),
  ('orders', 'sales', 'sum(orders)', null, null, null, 'sum', 'int', 'Orders', 'Number of orders.', '{order_count}'),
  ('units', 'sales', 'sum(units)', null, null, null, 'sum', 'int', 'Units', 'Number of items sold.', '{quantity}'),
  ('web_revenue', 'sales', 'sum(revenue)', 'channel = ''Web''', null, null, 'sum', 'eur', 'Web revenue', 'Revenue of the orders placed on the Web.', null)
on conflict (name) do update set table_name = excluded.table_name, sql = excluded.sql, filter = excluded.filter,
  numerator = excluded.numerator, denominator = excluded.denominator, additive = excluded.additive, format = excluded.format,
  label = excluded.label, description = excluded.description, synonyms = excluded.synonyms;
insert into bi.measures (name, table_name, sql, filter, numerator, denominator, additive, format, label, description, synonyms) values
  ('avg_order_value', 'sales', null, null, 'revenue', 'orders', null, 'eur', 'Average order value', 'Revenue divided by orders, computed on the whole group.', '{aov,basket}'),
  ('web_share', 'sales', null, null, 'web_revenue', 'revenue', null, 'pct', 'Web share', 'Share of the revenue made on the Web.', null)
on conflict (name) do update set table_name = excluded.table_name, sql = excluded.sql, filter = excluded.filter,
  numerator = excluded.numerator, denominator = excluded.denominator, additive = excluded.additive, format = excluded.format,
  label = excluded.label, description = excluded.description, synonyms = excluded.synonyms;
