begin;

create table public.planning_workspace (
  id integer primary key check (id = 1),
  payload jsonb not null,
  version bigint not null default 0
);
alter table public.planning_workspace enable row level security;
revoke all on public.planning_workspace from public, anon, authenticated;
grant select, insert, update on public.planning_workspace to service_role;
insert into public.planning_workspace (id, payload) values (1, '{
  "materials": [],
  "suppliers": [],
  "supplierMaterials": [],
  "entries": [],
  "shipments": [],
  "receipts": [],
  "conversions": [],
  "profiles": [],
  "holidays": [],
  "pdfMaterialGroups": [],
  "supplierDetails": {},
  "history": [],
  "notifications": [],
  "credentials": {}
}'::jsonb);

create table public.planning_login_attempts (
  email text primary key,
  started_at timestamptz not null,
  attempts integer not null
);
alter table public.planning_login_attempts enable row level security;
revoke all on public.planning_login_attempts from public, anon, authenticated;

create function public.planning_allow_login(account text)
returns boolean language sql security definer set search_path = '' as $$
  insert into public.planning_login_attempts as limit_row (email, started_at, attempts)
  values (account, now(), 1)
  on conflict (email) do update set
    attempts = case when limit_row.started_at <= now() - interval '5 minutes' then 1 else least(limit_row.attempts + 1, 11) end,
    started_at = case when limit_row.started_at <= now() - interval '5 minutes' then now() else limit_row.started_at end
  returning attempts <= 10;
$$;
revoke all on function public.planning_allow_login(text) from public, anon, authenticated;
grant execute on function public.planning_allow_login(text) to service_role;

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- O Cron do Supabase usa UTC por padrão. 06h UTC corresponde a 03h em Brasília.
select cron.schedule('planning-expire-notifications', '0 6 15 * *', $job$
  update public.planning_workspace as workspace
  set payload = jsonb_set(workspace.payload, '{notifications}', (
        select coalesce(jsonb_agg(item.notification order by item.position), '[]'::jsonb)
        from jsonb_array_elements(workspace.payload->'notifications') with ordinality as item(notification, position)
        where ((item.notification->>'createdAt')::timestamptz < now() - interval '1440 hours') is not true
      )),
      version = workspace.version + 1
  where workspace.id = 1
    and exists (
      select 1
      from jsonb_array_elements(workspace.payload->'notifications') as item(notification)
      where (item.notification->>'createdAt')::timestamptz < now() - interval '1440 hours'
    );
$job$);

commit;
