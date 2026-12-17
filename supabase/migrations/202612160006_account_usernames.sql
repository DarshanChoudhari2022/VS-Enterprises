create table vs_internal.account_usernames (
  account_id uuid primary key references auth.users(id) on delete cascade,
  account_kind text not null check (account_kind in ('manager', 'employee')),
  username text not null check (username ~ '^[a-z0-9][a-z0-9._-]{1,39}$'),
  unique (account_kind, username)
);

alter table vs_internal.account_usernames enable row level security;
revoke all on vs_internal.account_usernames from public, anon, authenticated;

create function vs_internal.vs_account_kind(account_email text, account_metadata jsonb)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select case
    when account_email ~ '^[a-z0-9][a-z0-9._-]{1,39}@managers[.]vsenterprises[.]invalid$'
      and (account_metadata->'vs_manager' = 'true'::jsonb
        or account_metadata->'vs_admin' = 'true'::jsonb) then 'manager'
    when account_email ~ '^[a-z0-9][a-z0-9._-]{1,39}@employees[.]vsenterprises[.]invalid$'
      and jsonb_typeof(account_metadata->'vs_employee') = 'object' then 'employee'
  end;
$$;

revoke all on function vs_internal.vs_account_kind(text, jsonb) from public, anon, authenticated;

insert into vs_internal.account_usernames (account_id, account_kind, username)
select id, kind, split_part(email, '@', 1)
from (
  select id, lower(email) as email,
    vs_internal.vs_account_kind(lower(email), raw_app_meta_data) as kind
  from auth.users
) accounts
where kind is not null;

create function vs_internal.register_vs_username()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  kind text := vs_internal.vs_account_kind(lower(new.email), new.raw_app_meta_data);
begin
  if kind is not null then
    insert into vs_internal.account_usernames (account_id, account_kind, username)
    values (new.id, kind, split_part(lower(new.email), '@', 1));
  end if;
  return new;
end;
$$;

revoke all on function vs_internal.register_vs_username() from public, anon, authenticated;

create trigger register_vs_username after insert on auth.users
  for each row execute function vs_internal.register_vs_username();

create function public.resolve_vs_login(login_kind text, login_username text)
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select accounts.email
  from vs_internal.account_usernames usernames
  join auth.users accounts on accounts.id = usernames.account_id
  where usernames.account_kind = login_kind
    and usernames.username = lower(btrim(login_username))
    and vs_internal.vs_account_kind(lower(accounts.email), accounts.raw_app_meta_data) = login_kind;
$$;

create function public.my_vs_username()
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select username from vs_internal.account_usernames where account_id = (select auth.uid());
$$;

create function public.change_vs_username(next_username text)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  normalized text := lower(btrim(next_username));
  changed text;
begin
  if normalized is null or normalized !~ '^[a-z0-9][a-z0-9._-]{1,39}$' then
    raise exception 'Use 2–40 letters, numbers, dots, underscores or hyphens, starting with a letter or number.' using errcode = '22023';
  end if;

  if not exists (
    select 1 from jsonb_array_elements(coalesce((select auth.jwt())->'amr', '[]'::jsonb)) as methods(method)
    where method->>'method' = 'password'
      and (method->>'timestamp')::bigint >= extract(epoch from now() - interval '5 minutes')
  ) then
    raise exception 'Confirm your password before changing your username.' using errcode = '42501';
  end if;

  update vs_internal.account_usernames
  set username = normalized
  where account_id = (select auth.uid())
  returning username into changed;

  if not found then
    raise exception 'This account has no editable username.' using errcode = '42501';
  end if;
  return changed;
end;
$$;

revoke all on function public.resolve_vs_login(text, text) from public, anon, authenticated;
revoke all on function public.my_vs_username() from public, anon, authenticated;
revoke all on function public.change_vs_username(text) from public, anon, authenticated;
grant execute on function public.resolve_vs_login(text, text) to anon, authenticated, service_role;
grant execute on function public.my_vs_username() to authenticated;
grant execute on function public.change_vs_username(text) to authenticated;
