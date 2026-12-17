create function vs_internal.require_vs_admin(confirm_password boolean)
returns void
language plpgsql
stable
set search_path = pg_catalog
as $$
begin
  if ((select auth.jwt())->'app_metadata'->'vs_admin') is distinct from 'true'::jsonb then
    raise exception 'Super Admin access is required.' using errcode = '42501';
  end if;
  if confirm_password and not exists (
    select 1 from jsonb_array_elements(coalesce((select auth.jwt())->'amr', '[]'::jsonb)) as methods(method)
    where method->>'method' = 'password'
      and (method->>'timestamp')::bigint >= extract(epoch from now() - interval '5 minutes')
  ) then
    raise exception 'Confirm your Super Admin password.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function vs_internal.require_vs_admin(boolean) from public, anon, authenticated;

create function public.admin_vs_accounts(search_text text default '')
returns table(account_id uuid, account_kind text, username text, account_name text, assigned_manager text)
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
begin
  perform vs_internal.require_vs_admin(false);

  return query
  select entry.account_id, entry.account_kind, entry.username,
    coalesce(accounts.raw_app_meta_data->'vs_employee'->>'name', accounts.raw_user_meta_data->>'name', entry.username),
    supervisor.username
  from vs_internal.account_usernames entry
  join auth.users accounts on accounts.id = entry.account_id
  left join vs_internal.account_usernames supervisor
    on supervisor.account_id::text = accounts.raw_app_meta_data->'vs_employee'->>'manager_id'
  where accounts.raw_app_meta_data->'vs_admin' is distinct from 'true'::jsonb
    and vs_internal.vs_account_kind(lower(accounts.email), accounts.raw_app_meta_data) = entry.account_kind
    and (strpos(entry.username, lower(btrim(coalesce(search_text, '')))) > 0
      or coalesce(btrim(search_text), '') = ''
      or strpos(lower(coalesce(accounts.raw_user_meta_data->>'name', '')), lower(btrim(search_text))) > 0)
  order by entry.account_kind, entry.username
  limit 50;
end;
$$;

create function public.admin_create_vs_account(
  new_kind text, new_name text, new_username text, new_password text, manager_username text default null
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  normalized text := lower(btrim(new_username));
  full_name text := btrim(new_name);
  supervisor uuid;
  new_id uuid := gen_random_uuid();
  email_alias text;
  app_metadata jsonb := '{"provider":"email","providers":["email"]}'::jsonb;
begin
  perform vs_internal.require_vs_admin(true);

  if new_kind is null or new_kind not in ('manager', 'employee')
    or normalized is null or normalized !~ '^[a-z0-9][a-z0-9._-]{1,39}$'
    or full_name is null or char_length(full_name) not between 1 and 120
    or new_password is null or char_length(new_password) < 10 or octet_length(new_password) > 72
  then
    raise exception 'Provide a valid role, name, username and password of at least 10 characters.' using errcode = '22023';
  end if;

  if new_kind = 'employee' then
    select entry.account_id into supervisor
    from vs_internal.account_usernames entry
    join auth.users accounts on accounts.id = entry.account_id
    where entry.account_kind = 'manager'
      and entry.username = lower(btrim(manager_username))
      and accounts.raw_app_meta_data->'vs_manager' = 'true'::jsonb;

    if not found then
      raise exception 'Enter an existing manager username for this employee.' using errcode = '22023';
    end if;
    email_alias := normalized || '@employees.vsenterprises.invalid';
    app_metadata := app_metadata || jsonb_build_object('vs_employee', jsonb_build_object('name', full_name, 'manager_id', supervisor));
  else
    email_alias := normalized || '@managers.vsenterprises.invalid';
    app_metadata := app_metadata || '{"vs_manager":true}'::jsonb;
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    confirmation_token, recovery_token, email_change, email_change_token_new,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    '00000000-0000-0000-0000-000000000000', new_id, 'authenticated', 'authenticated', email_alias,
    extensions.crypt(new_password, extensions.gen_salt('bf', 10)), now(),
    '', '', '', '', app_metadata, jsonb_build_object('name', full_name, 'email_verified', true), now(), now()
  );

  insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
  values (new_id::text, new_id, jsonb_build_object('sub', new_id, 'email', email_alias, 'email_verified', true, 'phone_verified', false), 'email', now(), now());

  return new_id;
end;
$$;

create function public.admin_update_vs_account(
  target_account uuid, next_username text default null, next_password text default null
) returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  normalized text := lower(btrim(next_username));
begin
  perform vs_internal.require_vs_admin(true);

  if (next_username is null and next_password is null)
    or (next_username is not null and normalized !~ '^[a-z0-9][a-z0-9._-]{1,39}$')
    or (next_password is not null and (char_length(next_password) < 10 or octet_length(next_password) > 72))
  then
    raise exception 'Enter a valid new username or a password of at least 10 characters.' using errcode = '22023';
  end if;

  if not exists (
    select 1 from vs_internal.account_usernames entry
    join auth.users accounts on accounts.id = entry.account_id
    where entry.account_id = target_account
      and accounts.raw_app_meta_data->'vs_admin' is distinct from 'true'::jsonb
      and vs_internal.vs_account_kind(lower(accounts.email), accounts.raw_app_meta_data) = entry.account_kind
  ) then
    raise exception 'Select a manager or employee account.' using errcode = '22023';
  end if;

  if next_username is not null then
    update vs_internal.account_usernames set username = normalized where account_id = target_account;
  end if;
  if next_password is not null then
    update auth.users
    set encrypted_password = extensions.crypt(next_password, extensions.gen_salt('bf', 10)),
      recovery_token = '', updated_at = now()
    where id = target_account;
    delete from auth.refresh_tokens where user_id = target_account::text;
    delete from auth.sessions where user_id = target_account;
  end if;
end;
$$;

revoke all on function public.admin_vs_accounts(text) from public, anon, authenticated;
revoke all on function public.admin_create_vs_account(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_update_vs_account(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_vs_accounts(text) to authenticated;
grant execute on function public.admin_create_vs_account(text, text, text, text, text) to authenticated;
grant execute on function public.admin_update_vs_account(uuid, text, text) to authenticated;
