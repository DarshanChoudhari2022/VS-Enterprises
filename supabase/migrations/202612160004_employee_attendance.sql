alter table public.field_records
  add column employee_id uuid references auth.users(id),
  drop constraint field_records_check,
  add constraint attendance_photo_owner check (kind <> 'attendance' or (
    payload ?& array['worker', 'capturedAt', 'location', 'photoPath']
    and payload->>'photoPath' is not null
    and payload->>'photoPath' = coalesce(employee_id, manager_id)::text || '/' || id::text || '.jpg'
  )),
  add constraint employee_records_attendance_only check (employee_id is null or kind = 'attendance');

grant insert (employee_id) on public.field_records to authenticated;

create index field_records_employee_activity_idx
  on public.field_records (employee_id, occurred_at desc, id desc) where employee_id is not null;

create index field_records_employee_photo_idx
  on public.field_records (manager_id, (payload->>'photoPath')) where employee_id is not null;

alter policy "Managers insert own records" on public.field_records
  with check (
    manager_id = (select auth.uid()) and employee_id is null
    and (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
    and (kind <> 'attendance' or exists (
      select 1 from storage.objects
      where bucket_id = 'attendance-photos' and name = field_records.payload->>'photoPath'
    ))
  );

create policy "Employees read own attendance" on public.field_records
  for select to authenticated using (
    employee_id = (select auth.uid())
    and jsonb_typeof((select auth.jwt())->'app_metadata'->'vs_employee') = 'object'
  );

create policy "Employees insert assigned attendance" on public.field_records
  for insert to authenticated with check (
    kind = 'attendance'
    and employee_id = (select auth.uid())
    and manager_id::text = (select auth.jwt())->'app_metadata'->'vs_employee'->>'manager_id'
    and payload->>'worker' = (select auth.jwt())->'app_metadata'->'vs_employee'->>'name'
    and exists (
      select 1 from storage.objects
      where bucket_id = 'attendance-photos' and name = field_records.payload->>'photoPath'
    )
  );

create policy "Employees upload own attendance photos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'attendance-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and jsonb_typeof((select auth.jwt())->'app_metadata'->'vs_employee') = 'object'
  );

create policy "Employees read own attendance photos" on storage.objects
  for select to authenticated using (
    bucket_id = 'attendance-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and jsonb_typeof((select auth.jwt())->'app_metadata'->'vs_employee') = 'object'
  );

create policy "Managers read assigned employee attendance photos" on storage.objects
  for select to authenticated using (
    bucket_id = 'attendance-photos'
    and (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
    and exists (
      select 1 from public.field_records
      where employee_id is not null
        and manager_id = (select auth.uid())
        and payload->>'photoPath' = objects.name
    )
  );
