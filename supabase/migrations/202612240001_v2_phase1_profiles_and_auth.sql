-- Phase 1: Employee Profiles, Mobile Login, Account Enable/Disable, and Password Reset Requests

create table if not exists public.employee_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  mobile_no text not null unique check (mobile_no ~ '^[0-9]{10,15}$'),
  phone_2 text check (phone_2 is null or phone_2 = '' or phone_2 ~ '^[0-9]{10,15}$'),
  join_date date,
  dob date,
  address text check (address is null or char_length(address) <= 500),
  auth_photo_paths text[] not null default array[]::text[],
  gov_id_paths text[] not null default array[]::text[],
  is_active boolean not null default true,
  must_change_password boolean not null default true,
  role text not null default 'employee' check (role in ('admin', 'manager', 'employee')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.employee_profiles enable row level security;
revoke all on public.employee_profiles from anon, authenticated;
grant select, update (phone_2, address, dob) on public.employee_profiles to authenticated;

create policy "Users read own profile" on public.employee_profiles
  for select to authenticated using (id = (select auth.uid()));

create policy "Admins manage all profiles" on public.employee_profiles
  for all to authenticated
  using ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb)
  with check ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb);

create policy "Managers read employee profiles" on public.employee_profiles
  for select to authenticated
  using ((select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb);

create table if not exists public.password_reset_requests (
  id uuid primary key default gen_random_uuid(),
  mobile_no text not null check (mobile_no ~ '^[0-9]{10,15}$'),
  reason text check (reason is null or char_length(reason) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id)
);

alter table public.password_reset_requests enable row level security;
revoke all on public.password_reset_requests from anon, authenticated;

create policy "Admins manage password reset requests" on public.password_reset_requests
  for all to authenticated
  using ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb)
  with check ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb);

-- Separate media bucket for employee authentication photos and Gov IDs
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('employee-media', 'employee-media', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Admins manage employee media" on storage.objects
  for all to authenticated
  using (bucket_id = 'employee-media' and (select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb)
  with check (bucket_id = 'employee-media' and (select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb);

create policy "Users read own employee media" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'employee-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users upload own employee media" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'employee-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Resolve login by mobile number (or legacy username) and block disabled accounts
create or replace function public.resolve_vs_login(login_kind text, login_username text)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  normalized text := lower(btrim(login_username));
  digits text := regexp_replace(btrim(login_username), '[^0-9]', '', 'g');
  resolved_email text;
  active_flag boolean;
begin
  -- First try mobile number lookup in employee_profiles
  if digits ~ '^[0-9]{10,15}$' then
    select accounts.email, profiles.is_active
    into resolved_email, active_flag
    from public.employee_profiles profiles
    join auth.users accounts on accounts.id = profiles.id
    where profiles.mobile_no = digits
      and (
        login_kind = 'any'
        or vs_internal.vs_account_kind(lower(accounts.email), accounts.raw_app_meta_data) = login_kind
      )
    limit 1;

    if resolved_email is not null then
      if active_flag is false then
        raise exception 'This account has been disabled by the administrator.' using errcode = '42501';
      end if;
      return resolved_email;
    end if;
  end if;

  -- Fallback to existing username table
  select accounts.email, coalesce(profiles.is_active, true)
  into resolved_email, active_flag
  from vs_internal.account_usernames usernames
  join auth.users accounts on accounts.id = usernames.account_id
  left join public.employee_profiles profiles on profiles.id = accounts.id
  where (login_kind = 'any' or usernames.account_kind = login_kind)
    and usernames.username = normalized
    and (login_kind = 'any' or vs_internal.vs_account_kind(lower(accounts.email), accounts.raw_app_meta_data) = login_kind)
  limit 1;

  if resolved_email is not null and active_flag is false then
    raise exception 'This account has been disabled by the administrator.' using errcode = '42501';
  end if;

  return resolved_email;
end;
$$;

-- Public RPC to request a password reset (goes to admin approval queue)
create or replace function public.request_password_reset(target_mobile text, reset_reason text default '')
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  digits text := regexp_replace(coalesce(target_mobile, ''), '[^0-9]', '', 'g');
  req_id uuid;
begin
  if digits !~ '^[0-9]{10,15}$' then
    raise exception 'Enter a valid 10-digit mobile number.' using errcode = '22023';
  end if;

  insert into public.password_reset_requests (mobile_no, reason)
  values (digits, nullif(btrim(coalesce(reset_reason, '')), ''))
  returning id into req_id;

  return req_id;
end;
$$;

revoke all on function public.request_password_reset(text, text) from public;
grant execute on function public.request_password_reset(text, text) to anon, authenticated;

-- Mark password changed after forced first-login password update
create or replace function public.mark_password_changed()
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  update public.employee_profiles
  set must_change_password = false, updated_at = now()
  where id = (select auth.uid());
end;
$$;

revoke all on function public.mark_password_changed() from public;
grant execute on function public.mark_password_changed() to authenticated;

-- Admin RPCs: list/approve/reject password reset requests
create or replace function public.admin_list_reset_requests()
returns table(id uuid, mobile_no text, full_name text, reason text, status text, requested_at timestamptz, resolved_at timestamptz)
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
begin
  perform vs_internal.require_vs_admin(false);
  return query
  select r.id, r.mobile_no, p.full_name, r.reason, r.status, r.requested_at, r.resolved_at
  from public.password_reset_requests r
  left join public.employee_profiles p on p.mobile_no = r.mobile_no
  order by (r.status = 'pending') desc, r.requested_at desc
  limit 100;
end;
$$;

revoke all on function public.admin_list_reset_requests() from public;
grant execute on function public.admin_list_reset_requests() to authenticated;

create or replace function public.admin_resolve_password_reset(
  request_id uuid,
  approve boolean,
  next_password text default null
) returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  req public.password_reset_requests%rowtype;
  target_id uuid;
begin
  perform vs_internal.require_vs_admin(true);

  select * into req from public.password_reset_requests where id = request_id;
  if not found then
    raise exception 'Reset request not found.' using errcode = '22023';
  end if;
  if req.status <> 'pending' then
    raise exception 'This request has already been resolved.' using errcode = '22023';
  end if;

  if approve then
    if next_password is null or char_length(next_password) < 6 or octet_length(next_password) > 72 then
      raise exception 'Provide a temporary password of at least 6 characters.' using errcode = '22023';
    end if;

    select p.id into target_id from public.employee_profiles p where p.mobile_no = req.mobile_no;
    if target_id is null then
      select u.account_id into target_id from vs_internal.account_usernames u where u.username = req.mobile_no limit 1;
    end if;
    if target_id is null then
      raise exception 'No account found for mobile number %.', req.mobile_no using errcode = '22023';
    end if;

    update auth.users
    set encrypted_password = extensions.crypt(next_password, extensions.gen_salt('bf', 10)),
        updated_at = now()
    where id = target_id;

    update public.employee_profiles
    set must_change_password = true, updated_at = now()
    where id = target_id;
  end if;

  update public.password_reset_requests
  set status = case when approve then 'approved' else 'rejected' end,
      resolved_at = now(),
      resolved_by = (select auth.uid())
  where id = request_id;
end;
$$;

revoke all on function public.admin_resolve_password_reset(uuid, boolean, text) from public;
grant execute on function public.admin_resolve_password_reset(uuid, boolean, text) to authenticated;

-- Admin RPC: upsert full employee profile
create or replace function public.admin_upsert_employee_profile(
  target_id uuid,
  p_full_name text,
  p_mobile_no text,
  p_phone_2 text default null,
  p_join_date date default null,
  p_dob date default null,
  p_address text default null,
  p_auth_photo_paths text[] default null,
  p_gov_id_paths text[] default null,
  p_is_active boolean default true,
  p_role text default 'employee'
) returns public.employee_profiles
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  result public.employee_profiles;
begin
  perform vs_internal.require_vs_admin(false);

  insert into public.employee_profiles (
    id, full_name, mobile_no, phone_2, join_date, dob, address,
    auth_photo_paths, gov_id_paths, is_active, role
  ) values (
    target_id,
    btrim(p_full_name),
    regexp_replace(p_mobile_no, '[^0-9]', '', 'g'),
    nullif(regexp_replace(coalesce(p_phone_2, ''), '[^0-9]', '', 'g'), ''),
    p_join_date,
    p_dob,
    nullif(btrim(coalesce(p_address, '')), ''),
    coalesce(p_auth_photo_paths, array[]::text[]),
    coalesce(p_gov_id_paths, array[]::text[]),
    coalesce(p_is_active, true),
    coalesce(p_role, 'employee')
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    mobile_no = excluded.mobile_no,
    phone_2 = excluded.phone_2,
    join_date = excluded.join_date,
    dob = excluded.dob,
    address = excluded.address,
    auth_photo_paths = coalesce(p_auth_photo_paths, employee_profiles.auth_photo_paths),
    gov_id_paths = coalesce(p_gov_id_paths, employee_profiles.gov_id_paths),
    is_active = excluded.is_active,
    role = excluded.role,
    updated_at = now()
  returning * into result;

  return result;
end;
$$;

revoke all on function public.admin_upsert_employee_profile(uuid, text, text, text, date, date, text, text[], text[], boolean, text) from public;
grant execute on function public.admin_upsert_employee_profile(uuid, text, text, text, date, date, text, text[], text[], boolean, text) to authenticated;
