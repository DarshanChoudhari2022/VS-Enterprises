alter table public.field_records add column manager_name text;

create function vs_internal.set_attendance_manager_name()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if new.kind = 'attendance' then
    select coalesce(nullif(btrim(accounts.raw_user_meta_data->>'name'), ''), usernames.username)
    into new.manager_name
    from auth.users accounts
    left join vs_internal.account_usernames usernames on usernames.account_id = accounts.id
    where accounts.id = new.manager_id;
  end if;
  return new;
end;
$$;

revoke all on function vs_internal.set_attendance_manager_name() from public, anon, authenticated;

create trigger set_attendance_manager_name before insert on public.field_records
  for each row execute function vs_internal.set_attendance_manager_name();

update public.field_records records
set manager_name = coalesce(nullif(btrim(accounts.raw_user_meta_data->>'name'), ''), usernames.username)
from auth.users accounts
left join vs_internal.account_usernames usernames on usernames.account_id = accounts.id
where records.kind = 'attendance' and accounts.id = records.manager_id;

create index field_records_shared_attendance_idx
  on public.field_records (occurred_at desc, id desc, manager_id desc) where kind = 'attendance';

create index field_records_attendance_photo_idx
  on public.field_records ((payload->>'photoPath')) where kind = 'attendance';

alter policy "Managers read own records" on public.field_records
  using (
    (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
    and (kind = 'attendance' or manager_id = (select auth.uid()))
  );

alter policy "Managers read own records" on public.field_records rename to "Managers read attendance and own records";

create function vs_internal.manager_can_read_attendance_photo(photo_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
    and exists (
      select 1 from public.field_records
      where kind = 'attendance' and payload->>'photoPath' = photo_path
    );
$$;

revoke all on function vs_internal.manager_can_read_attendance_photo(text) from public, anon, authenticated;
grant execute on function vs_internal.manager_can_read_attendance_photo(text) to authenticated;

alter policy "Managers read assigned employee attendance photos" on storage.objects
  using (bucket_id = 'attendance-photos' and vs_internal.manager_can_read_attendance_photo(name));

drop function vs_internal.manager_can_read_employee_photo(text);
drop index public.field_records_employee_photo_idx;

create or replace function public.field_dashboard_counts()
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
    on (records.kind = 'attendance' or records.manager_id = (select auth.uid()))
    and records.occurred_at >= (local_day.day::timestamp at time zone 'Asia/Kolkata')
    and records.occurred_at < ((local_day.day + 1)::timestamp at time zone 'Asia/Kolkata')
  group by local_day.day;
$$;
