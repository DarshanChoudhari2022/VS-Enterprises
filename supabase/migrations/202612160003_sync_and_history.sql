alter table public.field_records add column occurred_at timestamptz;

update public.field_records set occurred_at =
  case when kind = 'attendance' then (payload->>'capturedAt')::timestamptz else recorded_at end;

alter table public.field_records
  alter column occurred_at set default now(),
  alter column occurred_at set not null;

grant insert (occurred_at) on public.field_records to authenticated;

create index field_records_manager_activity_idx
  on public.field_records (manager_id, occurred_at desc, id desc);

create function public.field_dashboard_counts()
returns table(day date, attendance bigint, work bigint, advance bigint)
language sql
stable
security invoker
set search_path = pg_catalog
as $$
  with local_day as (
    select (now() at time zone 'Asia/Kolkata')::date as day
  )
  select local_day.day,
    count(*) filter (where records.kind = 'attendance'),
    count(*) filter (where records.kind = 'work'),
    count(*) filter (where records.kind = 'advance')
  from local_day
  left join public.field_records records
    on records.manager_id = (select auth.uid())
    and records.occurred_at >= (local_day.day::timestamp at time zone 'Asia/Kolkata')
    and records.occurred_at < ((local_day.day + 1)::timestamp at time zone 'Asia/Kolkata')
  group by local_day.day;
$$;

revoke all on function public.field_dashboard_counts() from public, anon;
grant execute on function public.field_dashboard_counts() to authenticated;
