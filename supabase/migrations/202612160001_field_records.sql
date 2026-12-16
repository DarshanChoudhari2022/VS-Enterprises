create table public.field_records (
  manager_id uuid not null default auth.uid() references auth.users(id),
  id uuid not null,
  kind text not null check (kind in ('attendance', 'work', 'advance')),
  recorded_at timestamptz not null default now(),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  primary key (manager_id, id),
  check (kind <> 'attendance' or (
    payload ?& array['worker', 'capturedAt', 'location', 'photoPath']
    and payload->>'photoPath' is not null
    and payload->>'photoPath' = manager_id::text || '/' || id::text || '.jpg'
  ))
);

create index field_records_manager_time_idx on public.field_records (manager_id, recorded_at desc);

alter table public.field_records enable row level security;
revoke all on public.field_records from anon, authenticated;
grant select on public.field_records to authenticated;
grant insert (manager_id, id, kind, payload) on public.field_records to authenticated;

create policy "Managers read own records" on public.field_records
  for select to authenticated using (
    manager_id = (select auth.uid()) and
    (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
  );

create policy "Managers insert own records" on public.field_records
  for insert to authenticated with check (
    manager_id = (select auth.uid()) and
    (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attendance-photos', 'attendance-photos', false, 5242880, array['image/jpeg']);

create policy "Managers upload own photos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'attendance-photos' and
    (storage.foldername(name))[1] = (select auth.uid())::text and
    (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
  );

create policy "Managers read own photos" on storage.objects
  for select to authenticated using (
    bucket_id = 'attendance-photos' and
    (storage.foldername(name))[1] = (select auth.uid())::text and
    (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
  );
