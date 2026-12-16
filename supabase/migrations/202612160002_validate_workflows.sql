create schema if not exists vs_internal;

create function vs_internal.valid_field_record(record_kind text, record_payload jsonb)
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
  if record_kind in ('attendance', 'advance') and (
    jsonb_typeof(record_payload->'worker') is distinct from 'string'
    or char_length(record_payload->>'worker') > 120
    or record_payload->>'worker' !~ '[^[:space:]]'
  ) then
    return false;
  end if;

  case record_kind
    when 'attendance' then
      location := record_payload->'location';

      if jsonb_typeof(location) is distinct from 'object'
        or jsonb_typeof(location->'latitude') is distinct from 'number'
        or jsonb_typeof(location->'longitude') is distinct from 'number'
        or jsonb_typeof(location->'accuracy') is distinct from 'number'
      then
        return false;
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
          or jsonb_typeof(site->'description') is distinct from 'string'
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
          or site->>'description' !~ '[^[:space:]]'
          or char_length(site->>'lineman') > 300
          or char_length(site->>'site') > 300
          or char_length(site->>'work') > 300
          or char_length(site->>'description') > 1000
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

revoke all on function vs_internal.valid_field_record(text, jsonb) from public;
grant usage on schema vs_internal to authenticated;
grant execute on function vs_internal.valid_field_record(text, jsonb) to authenticated, service_role;

alter table public.field_records
  add constraint valid_field_record_payload check (vs_internal.valid_field_record(kind, payload) is true);

alter policy "Managers insert own records" on public.field_records
  with check (
    manager_id = (select auth.uid()) and
    (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb and
    (kind <> 'attendance' or exists (
      select 1 from storage.objects
      where bucket_id = 'attendance-photos' and name = field_records.payload->>'photoPath'
    ))
  );
