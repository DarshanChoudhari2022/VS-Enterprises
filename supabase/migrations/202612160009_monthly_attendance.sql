alter table public.field_records add constraint valid_attendance_site check (
  kind <> 'attendance' or not (payload ? 'site') or (
    jsonb_typeof(payload->'site') = 'string'
    and char_length(payload->>'site') between 1 and 300
    and payload->>'site' ~ '[^[:space:]]'
  )
);

create index field_records_month_work_idx
  on public.field_records (occurred_at) where kind = 'work';

create function vs_internal.require_attendance_month(month_start date)
returns void
language plpgsql
stable
set search_path = pg_catalog
as $$
begin
  if ((select auth.jwt())->'app_metadata'->'vs_manager') is distinct from 'true'::jsonb then
    raise exception 'Manager access is required.' using errcode = '42501';
  end if;
  if month_start is null or not isfinite(month_start) or extract(day from month_start) <> 1 then
    raise exception 'Select a calendar month.' using errcode = '22023';
  end if;
end;
$$;

create function vs_internal.vs_attendance_roster()
returns table(employee uuid, employee_name text, username text)
language sql
stable
set search_path = pg_catalog
as $$
  select account.id, account.raw_app_meta_data->'vs_employee'->>'name', entry.username
  from auth.users account
  join vs_internal.account_usernames entry on entry.account_id = account.id
  where entry.account_kind = 'employee'
    and jsonb_typeof(account.raw_app_meta_data->'vs_employee') = 'object';
$$;

create function vs_internal.vs_attendance_entries(month_start date, employee_filter uuid)
returns table(employee uuid, activity_day date, record jsonb)
language sql
stable
set search_path = pg_catalog
as $$
  with roster as materialized (select * from vs_internal.vs_attendance_roster()),
  month_entries as (
    select items.* from public.field_records items
    where items.kind = 'attendance'
      and items.occurred_at >= (month_start::timestamp at time zone 'Asia/Kolkata')
      and items.occurred_at < ((month_start + interval '1 month') at time zone 'Asia/Kolkata')
      and (employee_filter is null or items.employee_id is null or items.employee_id = employee_filter)
  ),
  unique_names as (
    select lower(btrim(employee_name)) as staff_name, min(employee::text)::uuid as employee
    from roster group by lower(btrim(employee_name)) having count(*) = 1
  )
  select coalesce(items.employee_id, names.employee),
    (items.occurred_at at time zone 'Asia/Kolkata')::date,
    to_jsonb(items)
  from month_entries items
  left join unique_names names on items.employee_id is null
    and names.staff_name = lower(btrim(items.payload->>'worker'))
  where coalesce(items.employee_id, names.employee) is not null
    and (employee_filter is null or coalesce(items.employee_id, names.employee) = employee_filter);
$$;

revoke all on function vs_internal.require_attendance_month(date) from public, anon, authenticated;
revoke all on function vs_internal.vs_attendance_roster() from public, anon, authenticated;
revoke all on function vs_internal.vs_attendance_entries(date, uuid) from public, anon, authenticated;

create function public.vs_monthly_attendance(month_start date)
returns table(employee_id uuid, employee_name text, username text, present_days bigint, check_ins bigint)
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
begin
  perform vs_internal.require_attendance_month(month_start);

  return query
  select roster.employee, roster.employee_name, roster.username,
    count(distinct entries.activity_day), count(entries.activity_day)
  from vs_internal.vs_attendance_roster() roster
  left join vs_internal.vs_attendance_entries(month_start, null) entries on entries.employee = roster.employee
  group by roster.employee, roster.employee_name, roster.username
  order by roster.employee_name, roster.username;
end;
$$;

create function public.vs_monthly_employee(month_start date, target_employee uuid)
returns table(day date, check_ins jsonb, sites text[])
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
begin
  perform vs_internal.require_attendance_month(month_start);

  if not exists (select 1 from vs_internal.vs_attendance_roster() roster where roster.employee = target_employee) then
    raise exception 'Employee account was not found.' using errcode = '22023';
  end if;

  return query
  with entries as materialized (
    select * from vs_internal.vs_attendance_entries(month_start, target_employee)
  ),
  attendance_days as (
    select entries.activity_day, jsonb_agg(entries.record order by entries.record->>'occurred_at', entries.record->>'id') as photos
    from entries group by entries.activity_day
  ),
  unique_worker_name as (
    select lower(btrim(roster.employee_name)) as name
    from vs_internal.vs_attendance_roster() roster
    group by lower(btrim(roster.employee_name))
    having count(*) = 1 and bool_or(roster.employee = target_employee)
  ),
  daily_sites as (
    select entries.activity_day, btrim(entries.record->'payload'->>'site') as site
    from entries
    where nullif(btrim(entries.record->'payload'->>'site'), '') is not null
    union
    select (work.occurred_at at time zone 'Asia/Kolkata')::date, btrim(site.item->>'site')
    from public.field_records work
    cross join lateral jsonb_array_elements(work.payload->'sites') site(item)
    where work.kind = 'work'
      and work.occurred_at >= (month_start::timestamp at time zone 'Asia/Kolkata')
      and work.occurred_at < ((month_start + interval '1 month') at time zone 'Asia/Kolkata')
      and exists (
        select 1 from jsonb_array_elements_text(site.item->'workers') workers(name)
        join unique_worker_name worker on lower(btrim(workers.name)) = worker.name
      )
  ),
  site_days as (
    select activity_day, array_agg(site order by site) as names
    from daily_sites group by activity_day
  )
  select coalesce(attendance_days.activity_day, site_days.activity_day),
    coalesce(attendance_days.photos, '[]'::jsonb),
    coalesce(site_days.names, array[]::text[])
  from attendance_days
  full join site_days using (activity_day)
  order by 1;
end;
$$;

revoke all on function public.vs_monthly_attendance(date) from public, anon, authenticated;
revoke all on function public.vs_monthly_employee(date, uuid) from public, anon, authenticated;
grant execute on function public.vs_monthly_attendance(date) to authenticated;
grant execute on function public.vs_monthly_employee(date, uuid) to authenticated;
