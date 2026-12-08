-- The orders of the examples in your Supabase project, with row-level security and the measures of the other
-- examples (same names: their dashboards work unchanged). Run sql/supabase/install.sql first, then this file,
-- then load the rows:
--
--   psql "$DATABASE_URL" -c "\copy public.orders (date, country, category, channel, customer_type, quantity, revenue) from 'docs/examples/data/orders.csv' with (format csv, header)"
--
-- (or the Table Editor: public.orders > Insert > Import data from CSV).
--
-- Who sees what: the claim `countries` of the user's app_metadata, set by you (never by the user: unlike
-- user_metadata, app_metadata cannot be changed from the browser):
--
--   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"countries": ["France", "Spain"]}' where email = 'someone@example.com';
--   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"countries": ["*"]}' where email = 'hq@example.com';
--
-- A user without the claim sees no order. The claim is read from the JWT: it applies at the next sign-in or
-- token refresh.

create table if not exists public.orders (
  id bigint generated always as identity primary key,
  date date not null,
  country text not null,
  category text not null,
  channel text not null,
  customer_type text not null,
  quantity integer not null,
  revenue numeric(18, 2) not null,
  -- The discount the other examples derive (docs/examples/metricflow/models/orders.sql)
  discount numeric(18, 2) generated always as (round(revenue * case
    when channel = 'Marketplace' then 0.05
    when channel = 'Web' and customer_type = 'Returning' then 0.10
    else 0 end, 2)) stored,
  has_discount boolean generated always as (round(revenue * case
    when channel = 'Marketplace' then 0.05
    when channel = 'Web' and customer_type = 'Returning' then 0.10
    else 0 end, 2) <> 0) stored
);
create index if not exists orders_country on public.orders (country);
create index if not exists orders_date on public.orders (date);

-- Row-level security: the countries of the claim, or every country with "*". `(select auth.jwt())` is computed
-- once per query, not once per row.
alter table public.orders enable row level security;
drop policy if exists "orders: the countries of the user" on public.orders;
create policy "orders: the countries of the user" on public.orders
  for select to authenticated
  using (
    (select case when jsonb_typeof(auth.jwt() -> 'app_metadata' -> 'countries') = 'array'
                 then array(select jsonb_array_elements_text(auth.jwt() -> 'app_metadata' -> 'countries'))
                 else '{}'::text[] end)
    && array[country, '*']
  );
-- Read only, and only for signed-in users
revoke all on public.orders from anon, authenticated;
grant select on public.orders to authenticated;

-- What the components may ask
insert into bi.tables (name, schema_name, table_name, time_column, label, description)
values ('orders', 'public', 'orders', 'date', 'Orders', 'One row per order.')
on conflict (name) do update set schema_name = excluded.schema_name, table_name = excluded.table_name,
  time_column = excluded.time_column, label = excluded.label, description = excluded.description;

insert into bi.dimensions (table_name, name, column_name, label, description, synonyms) values
  ('orders', 'country', 'country', 'Country', 'Country of the customer: Belgium, France, Germany, Italy or Spain.', '{market}'),
  ('orders', 'channel', 'channel', 'Channel', 'Where the order was placed: Web, Store or Marketplace.', '{sales_channel}'),
  ('orders', 'category', 'category', 'Category', 'Product category: Glasses, Sunglasses, Lenses or Accessories.', '{product_category}'),
  ('orders', 'customer_type', 'customer_type', 'Customer type', 'New or Returning.', null),
  ('orders', 'order_amount', 'revenue', 'Order amount', 'The revenue of one order, a number: for a histogram, with bin-width.', null),
  ('orders', 'has_discount', 'has_discount', 'Has a discount', 'Whether the order got a discount (true or false).', null)
on conflict (table_name, name) do update set column_name = excluded.column_name, label = excluded.label,
  description = excluded.description, synonyms = excluded.synonyms;

-- The ratios after the measures they divide (they reference them)
insert into bi.measures (name, table_name, sql, filter, numerator, denominator, additive, format, label, description, synonyms) values
  ('revenue', 'orders', 'sum(revenue)', null, null, null, 'sum', 'eur', 'Revenue', 'Revenue of the orders, before discounts.', '{sales,turnover}'),
  ('net_revenue', 'orders', 'sum(revenue - discount)', null, null, null, 'sum', 'eur', 'Net revenue', 'Revenue minus discounts.', null),
  ('discounts', 'orders', 'sum(discount)', null, null, null, 'sum', 'eur', 'Discounts', 'Discounts given on the orders.', null),
  ('orders', 'orders', 'count(*)', null, null, null, 'sum', 'int', 'Orders', 'Number of orders.', '{order_count}'),
  ('units', 'orders', 'sum(quantity)', null, null, null, 'sum', 'int', 'Units', 'Number of items sold.', '{quantity}'),
  ('countries', 'orders', 'count(distinct country)', null, null, null, null, 'int', 'Countries', 'Number of countries with an order.', null),
  ('web_revenue', 'orders', 'sum(revenue)', 'channel = ''Web''', null, null, 'sum', 'eur', 'Web revenue', 'Revenue of the orders placed on the Web.', null)
on conflict (name) do update set table_name = excluded.table_name, sql = excluded.sql, filter = excluded.filter,
  numerator = excluded.numerator, denominator = excluded.denominator, additive = excluded.additive, format = excluded.format,
  label = excluded.label, description = excluded.description, synonyms = excluded.synonyms;
insert into bi.measures (name, table_name, sql, filter, numerator, denominator, additive, format, label, description, synonyms) values
  ('avg_order_value', 'orders', null, null, 'revenue', 'orders', null, 'eur', 'Average order value', 'Revenue divided by orders, computed on the whole group.', '{aov,basket}'),
  ('discount_rate', 'orders', null, null, 'discounts', 'revenue', null, 'pct', 'Discount rate', 'Discounts as a share of revenue.', null),
  ('web_share', 'orders', null, null, 'web_revenue', 'revenue', null, 'pct', 'Web share', 'Share of the revenue made on the Web.', null)
on conflict (name) do update set table_name = excluded.table_name, sql = excluded.sql, filter = excluded.filter,
  numerator = excluded.numerator, denominator = excluded.denominator, additive = excluded.additive, format = excluded.format,
  label = excluded.label, description = excluded.description, synonyms = excluded.synonyms;

insert into bi.params (name, table_name, type, "where", label, description) values
  ('exclude_discounts', 'orders', 'boolean', 'not has_discount', 'Without discounts', 'Leaves out the orders with a discount.'),
  ('returning_only', 'orders', 'boolean', 'customer_type = ''Returning''', 'Returning customers only', 'The same as a filter on customer_type = Returning: use one or the other.')
on conflict (name) do update set table_name = excluded.table_name, type = excluded.type, "where" = excluded."where",
  label = excluded.label, description = excluded.description;
