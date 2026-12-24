-- Phases 2, 3, 4: Shift Settings, Geofences, Attendance Logs & Change Requests, Inventory, Salary Management

create table if not exists public.shift_settings (
  id int primary key default 1 check (id = 1),
  shift_start time not null default '09:00',
  shift_end time not null default '18:00',
  grace_minutes int not null default 15 check (grace_minutes between 0 and 120),
  early_minutes int not null default 5 check (early_minutes between 0 and 120),
  half_day_hours numeric(4,2) not null default 4.5 check (half_day_hours between 1 and 12),
  ot_threshold_minutes int not null default 30 check (ot_threshold_minutes between 0 and 180),
  updated_at timestamptz not null default now()
);

insert into public.shift_settings (id) values (1) on conflict (id) do nothing;

alter table public.shift_settings enable row level security;
revoke all on public.shift_settings from anon, authenticated;
grant select on public.shift_settings to authenticated;

create policy "Authenticated read shift settings" on public.shift_settings
  for select to authenticated using (true);

create policy "Admins update shift settings" on public.shift_settings
  for all to authenticated
  using ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb)
  with check ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb);

create table if not exists public.geofences (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  radius_meters int not null default 200 check (radius_meters between 20 and 50000),
  strict_mode boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.geofences enable row level security;
revoke all on public.geofences from anon, authenticated;
grant select on public.geofences to authenticated;

create policy "Authenticated read geofences" on public.geofences
  for select to authenticated using (true);

create policy "Admins manage geofences" on public.geofences
  for all to authenticated
  using ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb)
  with check ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb);

create table if not exists public.attendance_change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  employee_name text not null,
  target_date date not null,
  requested_in time,
  requested_out time,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id)
);

alter table public.attendance_change_requests enable row level security;
revoke all on public.attendance_change_requests from anon, authenticated;
grant select, insert on public.attendance_change_requests to authenticated;

create policy "Users read own change requests" on public.attendance_change_requests
  for select to authenticated using (user_id = (select auth.uid()));

create policy "Users create own change requests" on public.attendance_change_requests
  for insert to authenticated with check (user_id = (select auth.uid()));

create policy "Admins manage change requests" on public.attendance_change_requests
  for all to authenticated
  using ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb)
  with check ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb);

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 150),
  category text not null default 'General',
  quantity numeric(10,2) not null default 0 check (quantity >= 0),
  unit text not null default 'pcs',
  min_stock numeric(10,2) not null default 0 check (min_stock >= 0),
  assigned_to text,
  notes text,
  updated_at timestamptz not null default now()
);

alter table public.inventory_items enable row level security;
revoke all on public.inventory_items from anon, authenticated;

create policy "Admins manage inventory" on public.inventory_items
  for all to authenticated
  using ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb)
  with check ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb);

create table if not exists public.salary_configs (
  employee_id uuid primary key references auth.users(id) on delete cascade,
  monthly_salary_paise bigint not null default 0 check (monthly_salary_paise >= 0),
  ot_hourly_paise bigint not null default 0 check (ot_hourly_paise >= 0),
  updated_at timestamptz not null default now()
);

alter table public.salary_configs enable row level security;
revoke all on public.salary_configs from anon, authenticated;

create policy "Admins manage salary configs" on public.salary_configs
  for all to authenticated
  using ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb)
  with check ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb);

-- Allow Admins to read all field_records and attendance photos for Data Access
create policy "Admins read all field records" on public.field_records
  for select to authenticated
  using ((select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb);

create policy "Admins read all attendance photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'attendance-photos' and (select auth.jwt())->'app_metadata'->'vs_admin' = 'true'::jsonb);
