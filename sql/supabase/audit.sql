-- The audit of a project that answers BI Components with sql/supabase/install.sql: one row per check, `fail`
-- for what lets a user read more than the policies allow, `warn` for what deserves a look, `ok` otherwise.
-- Run it in the SQL editor, or with `npx bi-components check-supabase --db-url postgres://...`, which runs this
-- file and exits with 1 when a check fails. It reads the catalog only.
with
bi_functions as (
  select p.oid, p.proname, p.prosecdef, p.provolatile, coalesce(p.proconfig, '{}') as config,
         pg_catalog.pg_get_function_identity_arguments(p.oid) as arguments
  from pg_catalog.pg_proc as p join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'bi'
),
-- What bi.bi_query reads: the relations of bi.tables (when the table exists)
sources as (
  select t.name, format('%I.%I', t.schema_name, t.table_name) as qualified,
         to_regclass(format('%I.%I', t.schema_name, t.table_name)) as relation
  from bi.tables as t
),
source_relations as (
  select s.name, s.qualified, c.oid, c.relkind, c.relrowsecurity, coalesce(c.reloptions, '{}') as options
  from sources as s join pg_catalog.pg_class as c on c.oid = s.relation
),
-- The tables a view of bi.tables reads (its rewrite rule depends on them)
view_tables as (
  select distinct v.name, v.qualified as view_name, c.oid,
         format('%I.%I', ns.nspname, c.relname) as qualified, c.relkind, c.relrowsecurity
  from source_relations as v
  join pg_catalog.pg_rewrite as r on r.ev_class = v.oid
  join pg_catalog.pg_depend as d on d.objid = r.oid and d.classid = 'pg_catalog.pg_rewrite'::regclass
  join pg_catalog.pg_class as c on c.oid = d.refobjid and c.oid <> v.oid
  join pg_catalog.pg_namespace as ns on ns.oid = c.relnamespace
  where v.relkind = 'v' and c.relkind in ('r', 'p', 'm', 'v', 'f')
),
checks(status, "check", object, detail) as (
  -- The functions of install.sql are there
  select case when count(*) filter (where proname in ('bi_query', 'bi_capabilities')) = 2 then 'ok' else 'fail' end,
         'functions installed', 'bi.bi_query, bi.bi_capabilities',
         case when count(*) filter (where proname in ('bi_query', 'bi_capabilities')) = 2 then 'both are there'
              else 'run sql/supabase/install.sql' end
  from bi_functions
  union all
  -- No function of bi runs with the rights of its owner
  select case when prosecdef then 'fail' else 'ok' end, 'security invoker', format('bi.%I(%s)', proname, arguments),
         case when prosecdef then 'security definer: it runs as its owner and can skip row-level security. Recreate it security invoker'
              else 'runs as the caller: grants and policies apply' end
  from bi_functions
  union all
  -- Signed-in users only
  select case when pg_catalog.has_function_privilege('anon', oid, 'execute') then 'fail' else 'ok' end,
         'not executable by anon', format('bi.%I(%s)', proname, arguments),
         case when pg_catalog.has_function_privilege('anon', oid, 'execute')
              then format('revoke execute on function bi.%I(%s) from public, anon', proname, arguments)
              else 'anon cannot call it' end
  from bi_functions
  union all
  select case when pg_catalog.has_function_privilege('authenticated', oid, 'execute') then 'ok' else 'fail' end,
         'executable by authenticated', format('bi.%I(%s)', proname, arguments),
         case when pg_catalog.has_function_privilege('authenticated', oid, 'execute') then 'signed-in users can call it'
              else format('grant execute on function bi.%I(%s) to authenticated', proname, arguments) end
  from bi_functions where proname in ('bi_query', 'bi_capabilities')
  union all
  select case when provolatile = 'v' then 'fail' else 'ok' end, 'read only', format('bi.%I(%s)', proname, arguments),
         case when provolatile = 'v' then 'volatile: declare it stable, so that Postgres refuses any write from it'
              else 'stable: no write' end
  from bi_functions where proname in ('bi_query', 'bi_capabilities')
  union all
  select case when exists (select 1 from unnest(config) as setting where setting like 'search_path=%') then 'ok' else 'warn' end,
         'search_path set', format('bi.%I(%s)', proname, arguments),
         case when exists (select 1 from unnest(config) as setting where setting like 'search_path=%') then 'set search_path = '''''
              else format('alter function bi.%I(%s) set search_path = ''''', proname, arguments) end
  from bi_functions
  union all
  -- A statement_timeout: on the function (PostgREST applies it to the call), or on the role
  select case when exists (select 1 from unnest(f.config) as setting where setting like 'statement_timeout=%')
                or exists (select 1 from pg_catalog.pg_db_role_setting as s join pg_catalog.pg_roles as r on r.oid = s.setrole
                           where r.rolname = 'authenticated' and exists (select 1 from unnest(s.setconfig) as setting where setting like 'statement_timeout=%'))
              then 'ok' else 'fail' end,
         'statement_timeout', format('bi.%I(%s)', f.proname, f.arguments),
         coalesce((select setting from unnest(f.config) as setting where setting like 'statement_timeout=%'),
                  (select setting from pg_catalog.pg_db_role_setting as s join pg_catalog.pg_roles as r on r.oid = s.setrole,
                          unnest(s.setconfig) as setting
                   where r.rolname = 'authenticated' and setting like 'statement_timeout=%' limit 1) || ' (role authenticated)',
                  'none: a query could run for ever. alter function ... set statement_timeout = ''8s''')
  from bi_functions as f where f.proname = 'bi_query'
  union all
  -- The definitions: only you write them
  select case when pg_catalog.has_table_privilege(role_name, format('bi.%I', table_name), 'insert, update, delete, truncate') then 'fail' else 'ok' end,
         'definitions read only', format('bi.%I for %s', table_name, role_name),
         case when pg_catalog.has_table_privilege(role_name, format('bi.%I', table_name), 'insert, update, delete, truncate')
              then format('%s can change what the measures compute: revoke insert, update, delete, truncate on bi.%I from %s', role_name, table_name, role_name)
              else 'cannot be changed through the API' end
  from unnest(array['tables', 'dimensions', 'measures', 'params']) as table_name, unnest(array['anon', 'authenticated']) as role_name
  where to_regclass(format('bi.%I', table_name)) is not null
  union all
  -- What bi.bi_query reads exists
  select 'fail', 'table exists', s.qualified, format('bi.tables names %s (%s), which does not exist', s.qualified, s.name)
  from sources as s where s.relation is null
  union all
  -- Row-level security on every table it reads
  select case when relrowsecurity then 'ok' else 'fail' end, 'row-level security', qualified,
         case when relrowsecurity then 'enabled' else format('alter table %s enable row level security; then a policy for authenticated', qualified) end
  from source_relations where relkind in ('r', 'p')
  union all
  select case when (select count(*) from pg_catalog.pg_policy as p where p.polrelid = sr.oid) > 0 then 'ok' else 'warn' end,
         'policies', sr.qualified,
         case when (select count(*) from pg_catalog.pg_policy as p where p.polrelid = sr.oid) > 0
              then (select string_agg(p.polname, ', ' order by p.polname) from pg_catalog.pg_policy as p where p.polrelid = sr.oid)
              else 'row-level security without a policy: no user sees a row' end
  from source_relations as sr where sr.relkind in ('r', 'p') and sr.relrowsecurity
  -- A view reads with the rights of the caller only with security_invoker (Postgres 15+)
  union all
  select case when 'security_invoker=true' = any (options) or 'security_invoker=on' = any (options) then 'ok' else 'fail' end,
         'view security_invoker', qualified,
         case when 'security_invoker=true' = any (options) or 'security_invoker=on' = any (options) then 'reads as the caller'
              else format('reads as its owner, without the policies of its tables: alter view %s set (security_invoker = true)', qualified) end
  from source_relations where relkind = 'v'
  union all
  select case when relkind in ('r', 'p') and not relrowsecurity then 'fail' when relkind = 'm' then 'fail' else 'ok' end,
         'row-level security (read by a view)', format('%s (in %s)', qualified, view_name),
         case when relkind = 'm' then 'a materialized view has no row-level security'
              when relkind in ('r', 'p') and not relrowsecurity then format('alter table %s enable row level security', qualified)
              else 'enabled' end
  from view_tables
  union all
  select 'fail', 'not a materialized view', qualified, 'a materialized view has no row-level security: every user reads every row. Use a table with policies, or a view with security_invoker'
  from source_relations where relkind = 'm'
  union all
  -- anon reads none of it: the API serves these tables to anyone with the anon key when anon has select
  select 'warn', 'not readable by anon', qualified, format('anon can read it through the Data API: revoke select on %s from anon', qualified)
  from source_relations where pg_catalog.has_table_privilege('anon', oid, 'select')
  union all
  -- Materialized views readable by the API roles, in any schema: no row-level security
  select 'fail', 'materialized view readable by the API', format('%I.%I', n.nspname, c.relname),
         format('%s can read every row (no row-level security on a materialized view): revoke select on %I.%I from anon, authenticated',
                case when pg_catalog.has_table_privilege('anon', c.oid, 'select') then 'anon' else 'authenticated' end, n.nspname, c.relname)
  from pg_catalog.pg_class as c join pg_catalog.pg_namespace as n on n.oid = c.relnamespace
  where c.relkind = 'm' and n.nspname not in ('pg_catalog', 'information_schema')
    and (pg_catalog.has_table_privilege('anon', c.oid, 'select') or pg_catalog.has_table_privilege('authenticated', c.oid, 'select'))
)
select status, "check", object, detail
from checks
order by case status when 'fail' then 0 when 'warn' then 1 else 2 end, "check", object;
