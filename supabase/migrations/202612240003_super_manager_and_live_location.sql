-- Live employee location tracking (active from Log In until Log Out) + on-demand location request + Super Manager employee management

create table if not exists public.employee_live_locations (
  employee_id uuid primary key references auth.users(id) on delete cascade,
  employee_name text not null,
  manager_id uuid references auth.users(id),
  latitude double precision,
  longitude double precision,
  accuracy double precision,
  is_tracking boolean not null default false,
  logged_in_at timestamptz,
  logged_out_at timestamptz,
  updated_at timestamptz not null default now(),
  location_requested_at timestamptz
);

alter table public.employee_live_locations enable row level security;
revoke all on public.employee_live_locations from anon, authenticated;
grant select, insert, update on public.employee_live_locations to authenticated;

drop policy if exists "Employees manage own live location" on public.employee_live_locations;
create policy "Employees manage own live location" on public.employee_live_locations
  for all to authenticated
  using (employee_id = (select auth.uid()))
  with check (employee_id = (select auth.uid()));

drop policy if exists "Managers and admins read live locations" on public.employee_live_locations;
create policy "Managers and admins read live locations" on public.employee_live_locations
  for select to authenticated
  using (
    (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
    or (select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb
  );

drop policy if exists "Managers and admins request live location" on public.employee_live_locations;
create policy "Managers and admins request live location" on public.employee_live_locations
  for update to authenticated
  using (
    (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
    or (select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb
  )
  with check (
    (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
    or (select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb
  );

-- Allow Super Manager (vs_admin) OR Manager (vs_manager) to add employee accounts
create or replace function public.manager_add_employee(
  new_name text,
  new_mobile text,
  new_password text,
  phone_2 text default null,
  join_date date default null,
  dob date default null,
  address text default null
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  digits text := regexp_replace(coalesce(new_mobile, ''), '[^0-9]', '', 'g');
  full_name text := btrim(coalesce(new_name, ''));
  caller_id uuid := (select auth.uid());
  is_mgr boolean := ((select auth.jwt())->'app_metadata'->'vs_manager') = 'true'::jsonb;
  is_adm boolean := ((select auth.jwt())->'app_metadata'->'vs_admin') = 'true'::jsonb;
  supervisor uuid;
  new_id uuid := gen_random_uuid();
  email_alias text;
  app_metadata jsonb;
begin
  if not (is_mgr or is_adm) then
    raise exception 'Manager or Super Manager access is required.' using errcode = '42501';
  end if;

  if digits !~ '^[0-9]{10,15}$' or full_name = '' or char_length(full_name) > 120
    or new_password is null or char_length(new_password) < 6 or octet_length(new_password) > 72
  then
    raise exception 'Provide a valid name, 10-digit mobile number, and password (min 6 chars).' using errcode = '22023';
  end if;

  if is_mgr then
    supervisor := caller_id;
  else
    select id into supervisor from auth.users
    where raw_app_meta_data->'vs_manager' = 'true'::jsonb
    order by created_at limit 1;
    if supervisor is null then
      supervisor := caller_id;
    end if;
  end if;

  email_alias := digits || '@employees.vsenterprises.invalid';
  app_metadata := jsonb_build_object(
    'provider', 'email',
    'providers', array['email'],
    'vs_employee', jsonb_build_object('name', full_name, 'manager_id', supervisor)
  );

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    confirmation_token, recovery_token, email_change, email_change_token_new,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    '00000000-0000-0000-0000-000000000000', new_id, 'authenticated', 'authenticated', email_alias,
    extensions.crypt(new_password, extensions.gen_salt('bf', 10)), now(),
    '', '', '', '',
    app_metadata, jsonb_build_object('name', full_name), now(), now()
  );

  insert into public.employee_profiles (
    id, full_name, mobile_no, phone_2, join_date, dob, address, is_active, must_change_password, role
  ) values (
    new_id, full_name, digits,
    nullif(regexp_replace(coalesce(phone_2, ''), '[^0-9]', '', 'g'), ''),
    join_date, dob, nullif(btrim(coalesce(address, '')), ''),
    true, true, 'employee'
  );

  return new_id;
end;
$$;

revoke all on function public.manager_add_employee(text, text, text, text, date, date, text) from public;
grant execute on function public.manager_add_employee(text, text, text, text, date, date, text) to authenticated;
