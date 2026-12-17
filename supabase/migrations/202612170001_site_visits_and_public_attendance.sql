alter table public.field_records
  drop constraint if exists field_records_kind_check,
  add constraint field_records_kind_check check (kind in ('attendance', 'site_visit', 'work', 'advance')),
  drop constraint if exists attendance_photo_owner,
  add constraint attendance_photo_owner check (
    kind not in ('attendance', 'site_visit') or (
      payload ?& array['worker', 'capturedAt', 'location', 'photoPath']
      and payload->>'photoPath' is not null
      and (
        payload->>'photoPath' = coalesce(employee_id, manager_id)::text || '/' || id::text || '.jpg'
        or (employee_id is null and payload->>'photoPath' = 'public/' || id::text || '.jpg')
      )
    )
  ),
  drop constraint if exists employee_records_attendance_only,
  add constraint employee_records_attendance_only check (employee_id is null or kind in ('attendance', 'site_visit'));

create or replace function vs_internal.valid_field_record(record_kind text, record_payload jsonb)
returns boolean
language plpgsql
stable
set search_path = pg_catalog
as $$
declare
  site jsonb;
  location jsonb;
  amount numeric;
begin
  if record_kind in ('attendance', 'site_visit', 'advance') and (
    jsonb_typeof(record_payload->'worker') is distinct from 'string'
    or char_length(record_payload->>'worker') > 120
    or record_payload->>'worker' !~ '[^[:space:]]'
  ) then
    return false;
  end if;

  case record_kind
    when 'attendance', 'site_visit' then
      location := record_payload->'location';

      if jsonb_typeof(location) is distinct from 'object'
        or jsonb_typeof(location->'latitude') is distinct from 'number'
        or jsonb_typeof(location->'longitude') is distinct from 'number'
        or jsonb_typeof(location->'accuracy') is distinct from 'number'
      then
        return false;
      end if;

      if record_kind = 'site_visit' then
        if jsonb_typeof(record_payload->'site') is distinct from 'string'
          or char_length(record_payload->>'site') not between 1 and 300
          or record_payload->>'site' !~ '[^[:space:]]'
        then
          return false;
        end if;
        if (record_payload ? 'notes') and (
          jsonb_typeof(record_payload->'notes') is distinct from 'string'
          or char_length(record_payload->>'notes') > 1000
        ) then
          return false;
        end if;
      end if;

      return (location->>'latitude')::numeric between -90 and 90
        and (location->>'longitude')::numeric between -180 and 180
        and (location->>'accuracy')::numeric >= 0
        and coalesce(record_payload->>'capturedAt' ~ '^\d{4}-\d{2}-\d{2}T.*Z$', false)
        and pg_input_is_valid(record_payload->>'capturedAt', 'timestamp with time zone')
        and coalesce(location->>'measuredAt' ~ '^\d{4}-\d{2}-\d{2}T.*Z$', false)
        and pg_input_is_valid(location->>'measuredAt', 'timestamp with time zone');

    when 'work' then
      if jsonb_typeof(record_payload->'sites') is distinct from 'array' then
        return false;
      end if;
      if jsonb_array_length(record_payload->'sites') not between 1 and 3 then
        return false;
      end if;

      for site in select value from jsonb_array_elements(record_payload->'sites') loop
        if jsonb_typeof(site) is distinct from 'object'
          or jsonb_typeof(site->'workers') is distinct from 'array'
          or jsonb_typeof(site->'lineman') is distinct from 'string'
          or jsonb_typeof(site->'site') is distinct from 'string'
          or jsonb_typeof(site->'work') is distinct from 'string'
          or (site ? 'description' and jsonb_typeof(site->'description') is distinct from 'string')
        then
          return false;
        end if;

        if jsonb_array_length(site->'workers') = 0
          or exists (
            select 1 from jsonb_array_elements(site->'workers') as names(name)
            where jsonb_typeof(name) <> 'string'
              or name #>> '{}' !~ '[^[:space:]]'
              or char_length(name #>> '{}') > 300
          )
          or site->>'lineman' !~ '[^[:space:]]'
          or site->>'site' !~ '[^[:space:]]'
          or site->>'work' !~ '[^[:space:]]'
          or char_length(site->>'lineman') > 300
          or char_length(site->>'site') > 300
          or char_length(site->>'work') > 300
          or (site ? 'description' and char_length(site->>'description') > 1000)
        then
          return false;
        end if;
      end loop;

      return true;

    when 'advance' then
      if jsonb_typeof(record_payload->'amountPaise') is distinct from 'number' then
        return false;
      end if;
      amount := (record_payload->>'amountPaise')::numeric;
      return amount between 1 and 9999999999
        and amount = trunc(amount)
        and (
          not (record_payload ? 'notes')
          or (jsonb_typeof(record_payload->'notes') = 'string' and char_length(record_payload->>'notes') <= 1000)
        );

    else
      return false;
  end case;
end;
$$;

create or replace function vs_internal.set_attendance_manager_name()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if new.kind in ('attendance', 'site_visit') then
    if new.employee_id is null and new.payload->>'photoPath' like 'public/%' then
      new.manager_name := 'Self check-in';
    else
      select coalesce(nullif(btrim(accounts.raw_user_meta_data->>'name'), ''), usernames.username)
      into new.manager_name
      from auth.users accounts
      left join vs_internal.account_usernames usernames on usernames.account_id = accounts.id
      where accounts.id = new.manager_id;
    end if;
  end if;
  return new;
end;
$$;

alter policy "Managers read attendance and own records" on public.field_records
  using (
    (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
    and (kind in ('attendance', 'site_visit') or manager_id = (select auth.uid()))
  );

alter policy "Managers insert own records" on public.field_records
  with check (
    manager_id = (select auth.uid()) and employee_id is null
    and (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
    and (kind not in ('attendance', 'site_visit') or exists (
      select 1 from storage.objects
      where bucket_id = 'attendance-photos' and name = field_records.payload->>'photoPath'
    ))
  );

alter policy "Employees insert assigned attendance" on public.field_records
  with check (
    kind in ('attendance', 'site_visit')
    and employee_id = (select auth.uid())
    and manager_id::text = (select auth.jwt())->'app_metadata'->'vs_employee'->>'manager_id'
    and payload->>'worker' = (select auth.jwt())->'app_metadata'->'vs_employee'->>'name'
    and exists (
      select 1 from storage.objects
      where bucket_id = 'attendance-photos' and name = field_records.payload->>'photoPath'
    )
  );

create or replace function vs_internal.manager_can_read_attendance_photo(photo_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
    and exists (
      select 1 from public.field_records
      where kind in ('attendance', 'site_visit') and payload->>'photoPath' = photo_path
    );
$$;

create policy "Public upload attendance photos" on storage.objects
  for insert to anon, authenticated with check (
    bucket_id = 'attendance-photos'
    and (storage.foldername(name))[1] = 'public'
  );

create or replace function public.submit_public_field_record(
  record_id uuid,
  record_kind text,
  record_occurred_at timestamptz,
  record_payload jsonb
) returns table(id uuid, kind text, recorded_at timestamptz, occurred_at timestamptz, payload jsonb, employee_id uuid, manager_id uuid, manager_name text)
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  default_manager uuid;
begin
  if record_kind not in ('attendance', 'site_visit') then
    raise exception 'Only attendance and site visit records are allowed without sign-in.' using errcode = '22023';
  end if;

  if record_payload->>'photoPath' is distinct from ('public/' || record_id::text || '.jpg') then
    raise exception 'Invalid photo path.' using errcode = '22023';
  end if;

  if not exists (
    select 1 from storage.objects
    where bucket_id = 'attendance-photos' and name = record_payload->>'photoPath'
  ) then
    raise exception 'Upload the photo before saving.' using errcode = '22023';
  end if;

  select accounts.id into default_manager
  from auth.users accounts
  where accounts.raw_app_meta_data->'vs_manager' = 'true'::jsonb
  order by accounts.created_at
  limit 1;

  if default_manager is null then
    raise exception 'No manager account is configured yet.' using errcode = '22023';
  end if;

  insert into public.field_records (id, kind, occurred_at, payload, manager_id, employee_id)
  values (record_id, record_kind, record_occurred_at, record_payload, default_manager, null)
  on conflict (manager_id, id) do nothing;

  return query
  select records.id, records.kind, records.recorded_at, records.occurred_at, records.payload,
    records.employee_id, records.manager_id, records.manager_name
  from public.field_records records
  where records.manager_id = default_manager and records.id = record_id;
end;
$$;

revoke all on function public.submit_public_field_record(uuid, text, timestamptz, jsonb) from public;
grant execute on function public.submit_public_field_record(uuid, text, timestamptz, jsonb) to anon, authenticated;

drop function if exists public.field_dashboard_counts();
create function public.field_dashboard_counts()
returns table(day date, attendance bigint, site_visit bigint, work bigint, advance bigint)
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
    count(*) filter (where records.kind = 'site_visit'),
    count(*) filter (where records.kind = 'work'),
    count(*) filter (where records.kind = 'advance')
  from local_day
  left join public.field_records records
    on (records.kind in ('attendance', 'site_visit') or records.manager_id = (select auth.uid()))
    and records.occurred_at >= (local_day.day::timestamp at time zone 'Asia/Kolkata')
    and records.occurred_at < ((local_day.day + 1)::timestamp at time zone 'Asia/Kolkata')
  group by local_day.day;
$$;

grant execute on function public.field_dashboard_counts() to authenticated;
