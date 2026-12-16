create function vs_internal.manager_can_read_employee_photo(photo_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select (select auth.jwt())->'app_metadata'->'vs_manager' = 'true'::jsonb
    and exists (
      select 1 from public.field_records
      where employee_id is not null
        and manager_id = (select auth.uid())
        and payload->>'photoPath' = photo_path
    );
$$;

revoke all on function vs_internal.manager_can_read_employee_photo(text) from public;
grant execute on function vs_internal.manager_can_read_employee_photo(text) to authenticated;

alter policy "Managers read assigned employee attendance photos" on storage.objects
  using (
    bucket_id = 'attendance-photos'
    and vs_internal.manager_can_read_employee_photo(name)
  );
