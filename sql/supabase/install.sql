-- BI Components on Supabase (or any Postgres behind PostgREST): the components of a page ask for measures by
-- name, from the browser, and Postgres answers them with the rights of the signed-in user.
--
--   browser (the user's Supabase session) -> PostgREST, as `authenticated`, with the claims of the JWT
--     -> bi.bi_query(simple query): security invoker, builds one SELECT from names and values only
--     -> Postgres row-level security on your tables
--
-- Run this file once in the SQL editor of your project (or with psql). It creates:
-- - the schema `bi`, with the tables you fill to say what the components may ask: bi.tables, bi.dimensions,
--   bi.measures, bi.params. Only you write them: the API roles can read them, never write them;
-- - bi.bi_query(spec jsonb) and bi.bi_capabilities(), executable by `authenticated` only.
--
-- Then, in the dashboard of the project: Project Settings > Data API > Exposed schemas: add `bi`. Run it again
-- after an upgrade of BI Components: it replaces the functions and keeps your rows.
--
-- Guide: https://unytics.io/bi-components/guides/semantic-layers/#supabase . Audit: npx bi-components check-supabase.
--
-- Why it is safe to call from a browser:
-- - The browser never sends SQL. It sends names (measures, dimensions, a time grain) and values (a period,
--   filters, params). Names are looked up in the tables below and written with format('%I'); values with
--   format('%L'). The SQL of a measure is yours, read from bi.measures.
-- - The functions are `security invoker` (never `security definer`): they run as the caller, so the grants and
--   the row-level security policies of your tables apply, with the claims of the user's JWT (auth.jwt()).
-- - `stable`: read only. Postgres refuses any write from them.
-- - One jsonb value is returned, never a set of rows: PostgREST's max-rows cannot cut it silently. The rows
--   are capped here (max_rows below), and the answer says `truncated`.
-- - `set search_path = ''`: every name is written with its schema.
-- - statement_timeout: PostgREST applies the setting of the function to the transaction of the call.

create schema if not exists bi;
revoke all on schema bi from public, anon;
grant usage on schema bi to authenticated;

-- The tables (or views) the components may ask. A view must be `with (security_invoker = true)`, or it reads
-- with the rights of its owner and skips row-level security. Never a materialized view: it has no row-level
-- security.
create table if not exists bi.tables (
  name text primary key check (name ~ '^[A-Za-z_][A-Za-z0-9_]{0,62}$'),
  schema_name text not null default 'public',
  table_name text not null,
  -- The column of the period and of time series (date, timestamp or timestamptz). Null: no time.
  time_column text,
  label text,
  description text
);

-- The dimensions: columns of a table, under the name the components use (by="country").
create table if not exists bi.dimensions (
  table_name text not null references bi.tables (name) on delete cascade,
  name text not null check (name ~ '^[A-Za-z_][A-Za-z0-9_]{0,62}$' and name <> 'date'),
  column_name text not null,
  label text,
  description text,
  synonyms text[],
  primary key (table_name, name)
);

-- The measures, by name (measure="revenue"). `sql` is one aggregate on the columns of the table, written by
-- you: sum(revenue), count(*), count(distinct customer_id). `filter`: a condition on the rows it counts
-- (channel = 'Web'), for an `sql` that is one aggregate call. A ratio names two measures instead: numerator /
-- denominator, computed on the whole group.
-- `additive` says how the measure is added up again from smaller groups ('sum' for sums and counts, 'min',
-- 'max'), for comparisons by week and histograms; null when it cannot be (a distinct count, an average).
create table if not exists bi.measures (
  name text primary key check (name ~ '^[A-Za-z_][A-Za-z0-9_]{0,62}$' and name <> 'date'),
  table_name text not null references bi.tables (name) on delete cascade,
  sql text,
  filter text,
  numerator text references bi.measures (name),
  denominator text references bi.measures (name),
  additive text check (additive in ('sum', 'min', 'max')),
  format text,
  label text,
  description text,
  synonyms text[],
  check ((sql is not null) <> (numerator is not null and denominator is not null)),
  check (numerator is null or (filter is null and additive is null))
);

-- The params of a page (param-returning_only, an <option-filter>): a condition added when the param is given.
-- "{value}" in `where` is the value, written as a literal. A boolean param applies its condition when true.
create table if not exists bi.params (
  name text primary key check (name ~ '^[A-Za-z_][A-Za-z0-9_]{0,62}$'),
  table_name text not null references bi.tables (name) on delete cascade,
  type text not null check (type in ('boolean', 'string', 'number')),
  "where" text not null,
  label text,
  description text
);

-- The API roles read the definitions (the functions run as them), and never write them
revoke all on bi.tables, bi.dimensions, bi.measures, bi.params from public, anon, authenticated;
grant select on bi.tables, bi.dimensions, bi.measures, bi.params to authenticated;
-- Row-level security on them too, with a policy that lets signed-in users read every row: once `bi` is an exposed
-- schema, Supabase's Security Advisor flags a table of it without row-level security, and an event trigger of the
-- project (or a later setting) may enable it with no policy, which would hide every measure from bi.bi_query
alter table bi.tables enable row level security;
alter table bi.dimensions enable row level security;
alter table bi.measures enable row level security;
alter table bi.params enable row level security;
drop policy if exists "bi: read by signed-in users" on bi.tables;
drop policy if exists "bi: read by signed-in users" on bi.dimensions;
drop policy if exists "bi: read by signed-in users" on bi.measures;
drop policy if exists "bi: read by signed-in users" on bi.params;
create policy "bi: read by signed-in users" on bi.tables for select to authenticated using (true);
create policy "bi: read by signed-in users" on bi.dimensions for select to authenticated using (true);
create policy "bi: read by signed-in users" on bi.measures for select to authenticated using (true);
create policy "bi: read by signed-in users" on bi.params for select to authenticated using (true);


-- One simple query of the components -> { "rows": [...], "row_count": n, "truncated": false }.
--
--   select bi.bi_query('{"measures": ["revenue"], "dimensions": ["country"], "date_granularity": "month",
--                        "date_range": ["2026-01-01", "2026-03-31"], "filters": {"channel": ["Web"]},
--                        "order": [["date", "asc"]], "limit": 100}');
--
-- The fields are those of a simple query (https://unytics.io/bi-components/reference/write-a-connector/#a-simple-query):
-- measures, dimensions, date_granularity (day, week, month, quarter, year), date_range (two days, both
-- included), filters ({dimension: value | [values] | {"between": [a, b]} | {"contains": "text"}}), params,
-- order ([[column, "asc" | "desc"]]), limit. Comparisons, weeks a year before and histograms are computed in
-- the browser from several simple queries: none of that is here.
-- The time column is named "date" in the rows: the first day of its period.
create or replace function bi.bi_query(spec jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set statement_timeout = '8s'
as $function$
declare
  max_rows constant integer := 50000;
  name_pattern constant text := '^[A-Za-z_][A-Za-z0-9_]{0,62}$';
  grains constant text[] := array['day', 'week', 'month', 'quarter', 'year'];
  item text;
  value jsonb;
  measures text[] := '{}';
  dimensions text[] := '{}';
  source bi.tables;
  relation regclass;
  measure bi.measures;
  part bi.measures;
  column_name text;
  grain text;
  first_day date;
  last_day date;
  selected text[] := '{}';
  grouped integer := 0;
  conditions text[] := '{}';
  alternatives text[];
  ordering text[] := '{}';
  outer_ordering text[] := '{}';
  sortable text[] := '{}';
  direction text;
  asked_limit integer;
  fetched integer;
  param bi.params;
  expression text;
  statement_sql text;
  found_rows jsonb;
  found_count integer;
begin
  if spec is null or jsonb_typeof(spec) <> 'object' then
    raise exception using errcode = '22023', message = 'bi_query takes a simple query: {"measures": [...], "dimensions": [...], ...}';
  end if;
  for item in select jsonb_object_keys(spec) loop
    if item not in ('role', 'measures', 'dimensions', 'date_granularity', 'date_range', 'filters', 'params', 'order', 'limit') then
      raise exception using errcode = '22023', message = format('Unexpected field: %s', left(item, 100));
    end if;
  end loop;

  -- Names: lists of short names, each one looked up below
  foreach item in array array['measures', 'dimensions'] loop
    value := coalesce(spec -> item, '[]'::jsonb);
    if jsonb_typeof(value) = 'null' then
      value := '[]'::jsonb;
    end if;
    if jsonb_typeof(value) <> 'array' or jsonb_array_length(value) > 100
       or exists (select 1 from jsonb_array_elements(value) as one where jsonb_typeof(one) <> 'string' or not (one #>> '{}') ~ name_pattern) then
      raise exception using errcode = '22023', message = format('%s is a list of names', item);
    end if;
    if item = 'measures' then
      measures := array(select jsonb_array_elements_text(value));
    else
      dimensions := array(select jsonb_array_elements_text(value));
    end if;
  end loop;
  if cardinality(measures) = 0 and cardinality(dimensions) = 0 then
    raise exception using errcode = '22023', message = 'measures is required (or a dimension, for its values)';
  end if;

  -- The table: the one of the measures, else the only one with these dimensions
  foreach item in array measures loop
    select * into measure from bi.measures as m where m.name = item;
    if not found then
      raise exception using errcode = '22023', message = format('Unknown measures: %s', item);
    end if;
    if source.name is null then
      select * into source from bi.tables as t where t.name = measure.table_name;
    elsif source.name <> measure.table_name then
      raise exception using errcode = '22023', message = format('%s is a measure of %s, not of %s: one table per query', item, measure.table_name, source.name);
    end if;
  end loop;
  if source.name is null then
    if (select count(*) from bi.tables as t
        where (select count(*) from bi.dimensions as d where d.table_name = t.name and d.name = any (dimensions)) = cardinality(dimensions)) > 1 then
      raise exception using errcode = '22023', message = format('Several tables have the dimensions %s: ask with a measure', array_to_string(dimensions, ', '));
    end if;
    select * into source from bi.tables as t
    where (select count(*) from bi.dimensions as d where d.table_name = t.name and d.name = any (dimensions)) = cardinality(dimensions);
    if source.name is null then
      raise exception using errcode = '22023', message = format('Unknown dimensions: %s', array_to_string(dimensions, ', '));
    end if;
  end if;
  relation := to_regclass(format('%I.%I', source.schema_name, source.table_name));
  if relation is null then
    raise exception using errcode = '42P01', message = format('The table of %s does not exist: %I.%I', source.name, source.schema_name, source.table_name);
  end if;

  -- The time: date_trunc of the time column, named "date"
  grain := spec ->> 'date_granularity';
  if grain is not null and not grain = any (grains) then
    raise exception using errcode = '22023', message = 'date_granularity is day, week, month, quarter or year';
  end if;
  value := spec -> 'date_range';
  if value is not null and jsonb_typeof(value) <> 'null' then
    if jsonb_typeof(value) <> 'array' or jsonb_array_length(value) <> 2
       or exists (select 1 from jsonb_array_elements(value) as one where jsonb_typeof(one) <> 'string' or not (one #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$') then
      raise exception using errcode = '22023', message = 'date_range is ["YYYY-MM-DD", "YYYY-MM-DD"]';
    end if;
    first_day := (value ->> 0)::date;
    last_day := (value ->> 1)::date;
  end if;
  if (grain is not null or first_day is not null) and source.time_column is null then
    raise exception using errcode = '22023', message = format('%s has no time column: no period, no time series', source.name);
  end if;
  if grain is not null then
    selected := selected || format('date_trunc(%L, source.%I::timestamp)::date as "date"', grain, source.time_column);
    sortable := sortable || 'date'::text;
  end if;
  if first_day is not null then
    conditions := conditions || format('source.%I >= %L::date and source.%I < %L::date + 1', source.time_column, first_day, source.time_column, last_day);
  end if;

  foreach item in array dimensions loop
    select d.column_name into column_name from bi.dimensions as d where d.table_name = source.name and d.name = item;
    if column_name is null then
      raise exception using errcode = '22023', message = format('Unknown dimensions: %s', item);
    end if;
    selected := selected || format('source.%I as %I', column_name, item);
    sortable := sortable || item;
  end loop;
  grouped := cardinality(selected);

  foreach item in array measures loop
    select * into measure from bi.measures as m where m.name = item;
    if measure.sql is not null then
      expression := case when measure.filter is null then format('(%s)', measure.sql) else format('(%s filter (where %s))', measure.sql, measure.filter) end;
    else
      expression := null;
      foreach column_name in array array[measure.numerator, measure.denominator] loop
        select * into part from bi.measures as m where m.name = column_name;
        if part.sql is null or part.table_name <> measure.table_name then
          raise exception using errcode = '22023', message = format('%s: a ratio of two measures of %s, each with its sql', item, measure.table_name);
        end if;
        column_name := case when part.filter is null then format('(%s)', part.sql) else format('(%s filter (where %s))', part.sql, part.filter) end;
        expression := case when expression is null then format('(%s)::double precision', column_name) else format('%s / nullif((%s)::double precision, 0)', expression, column_name) end;
      end loop;
    end if;
    selected := selected || format('%s as %I', expression, item);
    sortable := sortable || item;
  end loop;

  -- Filters: on dimensions of the table, values written as literals
  value := spec -> 'filters';
  if value is not null and jsonb_typeof(value) <> 'null' then
    if jsonb_typeof(value) <> 'object' then
      raise exception using errcode = '22023', message = 'filters is {dimension: value}';
    end if;
    for item in select jsonb_object_keys(value) loop
      select d.column_name into column_name from bi.dimensions as d where d.table_name = source.name and d.name = item;
      if column_name is null then
        raise exception using errcode = '22023', message = format('Unknown dimension in filters: %s', left(item, 100));
      end if;
      conditions := conditions || bi._filter(format('source.%I', column_name), value -> item, item);
    end loop;
  end if;

  -- Params: your conditions, with the value as a literal
  value := spec -> 'params';
  if value is not null and jsonb_typeof(value) <> 'null' then
    if jsonb_typeof(value) <> 'object' then
      raise exception using errcode = '22023', message = 'params is {name: value}';
    end if;
    for item in select jsonb_object_keys(value) loop
      select * into param from bi.params as p where p.name = item and p.table_name = source.name;
      if not found then
        raise exception using errcode = '22023', message = format('Unknown params: %s', left(item, 100));
      end if;
      -- jsonb_typeof gives 'boolean', 'number' or 'string': the types of params
      if jsonb_typeof(value -> item) is distinct from param.type or length(value ->> item) > 256 then
        raise exception using errcode = '22023', message = format('Invalid value for param %s', item);
      end if;
      if param.type <> 'boolean' or (value -> item)::boolean then
        conditions := conditions || format('(%s)', replace(param."where", '{value}', format('%L', value ->> item)));
      end if;
    end loop;
  end if;

  -- The order: columns of the answer
  value := spec -> 'order';
  if value is not null and jsonb_typeof(value) <> 'null' then
    if jsonb_typeof(value) <> 'array' then
      raise exception using errcode = '22023', message = 'order is [[column, "asc" | "desc"]]';
    end if;
    for value in select jsonb_array_elements(spec -> 'order') loop
      item := value ->> 0;
      direction := lower(value ->> 1);
      if jsonb_typeof(value) <> 'array' or jsonb_array_length(value) <> 2 or not item = any (sortable) or direction is null or direction not in ('asc', 'desc') then
        raise exception using errcode = '22023', message = format('order: %s is not a column of the answer', left(coalesce(item, value::text), 100));
      end if;
      ordering := ordering || format('%I %s nulls last', item, direction);
      outer_ordering := outer_ordering || format('answer.%I %s nulls last', item, direction);
    end loop;
  end if;

  value := spec -> 'limit';
  if value is not null and jsonb_typeof(value) <> 'null' then
    if jsonb_typeof(value) <> 'number' or (value #>> '{}') !~ '^\d+$' or (value #>> '{}')::numeric < 1 or (value #>> '{}')::numeric > max_rows then
      raise exception using errcode = '22023', message = format('limit is a number from 1 to %s', max_rows);
    end if;
    asked_limit := (value #>> '{}')::integer;
  end if;
  -- One more row than asked, to know whether the answer was cut
  fetched := coalesce(asked_limit, max_rows) + 1;

  statement_sql := format('select %s from %s as source', array_to_string(selected, ', '), relation)
    || case when cardinality(conditions) > 0 then ' where ' || array_to_string(conditions, ' and ') else '' end
    || case when grouped > 0 then ' group by ' || (select string_agg(i::text, ', ') from generate_series(1, grouped) as i) else '' end
    || case when cardinality(ordering) > 0 then ' order by ' || array_to_string(ordering, ', ') else '' end
    || format(' limit %s', fetched);
  execute format('select coalesce(jsonb_agg(to_jsonb(answer)%s), ''[]''::jsonb), count(*)::integer from (%s) as answer',
                 case when cardinality(outer_ordering) > 0 then ' order by ' || array_to_string(outer_ordering, ', ') else '' end, statement_sql)
    into found_rows, found_count;
  if found_count = fetched then
    found_rows := found_rows - (fetched - 1);
    found_count := fetched - 1;
  end if;
  return jsonb_build_object(
    'rows', found_rows,
    'row_count', found_count,
    -- Cut by max_rows, not by the limit asked
    'truncated', asked_limit is null and found_count = max_rows
  );
end
$function$;

-- One filter of bi_query: `target` is the quoted column, `wanted` the value of the filter. Values are literals:
-- Postgres reads them as the type of the column ('abc' on a number column is an error, never SQL).
create or replace function bi._filter(target text, wanted jsonb, dimension text)
returns text
language plpgsql
immutable
security invoker
set search_path = ''
as $function$
declare
  out text[] := '{}';
  one jsonb;
  values_text text[] := '{}';
  has_null boolean := false;
begin
  if jsonb_typeof(wanted) = 'object' then
    if (select array_agg(k order by k) from jsonb_object_keys(wanted) as k) = array['between'] then
      if jsonb_typeof(wanted -> 'between') <> 'array' or jsonb_array_length(wanted -> 'between') <> 2
         or exists (select 1 from jsonb_array_elements(wanted -> 'between') as e where jsonb_typeof(e) not in ('string', 'number', 'null')) then
        raise exception using errcode = '22023', message = format('Invalid filter on %s: {"between": [from, to]}', dimension);
      end if;
      if jsonb_typeof(wanted -> 'between' -> 0) <> 'null' then
        out := out || format('%s >= %L', target, wanted -> 'between' ->> 0);
      end if;
      if jsonb_typeof(wanted -> 'between' -> 1) <> 'null' then
        out := out || format('%s <= %L', target, wanted -> 'between' ->> 1);
      end if;
      return case when cardinality(out) = 0 then 'true' else array_to_string(out, ' and ') end;
    end if;
    if (select array_agg(k) from jsonb_object_keys(wanted) as k) = array['contains'] and jsonb_typeof(wanted -> 'contains') = 'string' then
      return format('strpos(lower(%s::text), lower(%L)) > 0', target, wanted ->> 'contains');
    end if;
    raise exception using errcode = '22023', message = format('Invalid filter on %s: write a value, a list, {"between": [from, to]} or {"contains": "text"}', dimension);
  end if;
  if jsonb_typeof(wanted) <> 'array' then
    wanted := jsonb_build_array(wanted);
  end if;
  if jsonb_array_length(wanted) > 1000 then
    raise exception using errcode = '22023', message = format('Too many values in the filter on %s', dimension);
  end if;
  for one in select jsonb_array_elements(wanted) loop
    if jsonb_typeof(one) = 'null' then
      has_null := true;
    elsif jsonb_typeof(one) in ('string', 'number', 'boolean') and length(one #>> '{}') <= 1000 then
      values_text := values_text || format('%L', one #>> '{}');
    else
      raise exception using errcode = '22023', message = format('Invalid filter on %s: values are text, numbers or booleans', dimension);
    end if;
  end loop;
  if cardinality(values_text) > 0 then
    out := out || format('%s in (%s)', target, array_to_string(values_text, ', '));
  end if;
  if has_null then
    out := out || format('%s is null', target);
  end if;
  return case when cardinality(out) = 0 then 'false' else '(' || array_to_string(out, ' or ') || ')' end;
end
$function$;

-- What the components may ask, for the caller: the measures, dimensions and params of the tables it can read.
-- Comparisons are computed in the browser: the connector adds them.
create or replace function bi.bi_capabilities()
returns jsonb
language sql
stable
security invoker
set search_path = ''
set statement_timeout = '8s'
as $function$
  with readable as (
    select t.*
    from bi.tables as t
    where to_regclass(format('%I.%I', t.schema_name, t.table_name)) is not null
      and pg_catalog.has_table_privilege(to_regclass(format('%I.%I', t.schema_name, t.table_name)), 'select')
  )
  select jsonb_build_object(
    'time_column', 'date',
    'grains', jsonb_build_array('day', 'week', 'month', 'quarter', 'year'),
    'max_rows', 50000,
    'tables', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'name', r.name, 'label', r.label, 'description', r.description, 'time', r.time_column is not null)) order by r.name)
      from readable as r), '[]'::jsonb),
    'measures', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'name', m.name, 'table', m.table_name, 'label', m.label, 'format', m.format, 'description', m.description,
        'synonyms', to_jsonb(m.synonyms),
        'parts', case
          when m.additive is not null then jsonb_build_object('add', m.additive)
          when m.numerator is not null and (select n.additive from bi.measures as n where n.name = m.numerator) = 'sum'
                                       and (select d.additive from bi.measures as d where d.name = m.denominator) = 'sum'
            then jsonb_build_object('ratio', jsonb_build_array(m.numerator, m.denominator))
        end)) order by m.name)
      from bi.measures as m join readable as r on r.name = m.table_name), '[]'::jsonb),
    'dimensions', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'name', d.name, 'table', d.table_name, 'label', d.label, 'description', d.description, 'synonyms', to_jsonb(d.synonyms)))
        order by d.table_name, d.name)
      from bi.dimensions as d join readable as r on r.name = d.table_name), '[]'::jsonb),
    'params', coalesce((select jsonb_object_agg(p.name, jsonb_strip_nulls(jsonb_build_object(
        'type', p.type, 'table', p.table_name, 'label', p.label, 'description', p.description)))
      from bi.params as p join readable as r on r.name = p.table_name), '{}'::jsonb)
  )
$function$;

-- Only signed-in users call them: not anon, not PUBLIC (which every role is a member of)
revoke all on function bi.bi_query(jsonb), bi._filter(text, jsonb, text), bi.bi_capabilities() from public, anon;
grant execute on function bi.bi_query(jsonb), bi._filter(text, jsonb, text), bi.bi_capabilities() to authenticated;

comment on function bi.bi_query(jsonb) is 'BI Components: one simple query of the components (names and values, never SQL) -> {rows, row_count, truncated}. Security invoker: row-level security applies.';
comment on function bi.bi_capabilities() is 'BI Components: the measures, dimensions and params the caller may ask.';
