-- Day 1 foundation: tenants, memberships, profiles, audit, usage, subscriptions,
-- and a tenant-scoped categories table. Replaces the earlier organization
-- migration whose tables are gone but whose signup trigger is still attached.

drop trigger if exists on_auth_user_created on auth.users;

drop function if exists public.create_organization(text);
drop function if exists private.create_organization(text);
drop function if exists private.handle_new_user();
drop function if exists private.has_org_role(uuid, text[]);
drop function if exists private.is_org_member(uuid);
drop function if exists private.prevent_last_owner_delete();
drop function if exists private.prevent_membership_key_change();
drop function if exists private.set_org_id();

drop table if exists public.invites;
drop table if exists public.categories;
drop table if exists public.audit_log;
drop table if exists public.usage_events;
drop table if exists public.subscriptions;
drop table if exists public.memberships;
drop table if exists public.profiles;
drop table if exists public.organizations;
drop table if exists public.tenants;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to postgres, anon, authenticated, service_role;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end
$$;

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenants_name_length check (char_length(name) between 1 and 80)
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_email_length check (char_length(email) between 3 and 320),
  constraint profiles_display_name_length check (char_length(display_name) between 1 and 80)
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null,
  created_at timestamptz not null default now(),
  constraint memberships_role_check check (role in ('owner', 'admin', 'member', 'viewer')),
  constraint memberships_tenant_user_unique unique (tenant_id, user_id)
);

create index memberships_tenant_id_idx on public.memberships (tenant_id);
create index memberships_user_id_idx on public.memberships (user_id);

alter table public.tenants
  add constraint tenants_created_by_fkey
  foreign key (created_by) references public.profiles (id);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null,
  kind text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_name_length check (char_length(name) between 1 and 80),
  constraint categories_kind_check check (kind in ('income', 'expense')),
  constraint categories_tenant_kind_name_unique unique (tenant_id, kind, name)
);

create index categories_tenant_id_idx on public.categories (tenant_id);

create table public.audit_log (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint audit_log_action_length check (char_length(action) between 1 and 80),
  constraint audit_log_entity_length check (char_length(entity) between 1 and 80)
);

create index audit_log_tenant_id_idx on public.audit_log (tenant_id, created_at desc);

create table public.usage_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  name text not null,
  quantity integer not null default 1,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint usage_events_name_length check (char_length(name) between 1 and 80),
  constraint usage_events_quantity_check check (quantity > 0)
);

create index usage_events_tenant_id_idx on public.usage_events (tenant_id, created_at desc);

create table public.subscriptions (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  plan text not null default 'free',
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscriptions_plan_check check (plan in ('free', 'pro')),
  constraint subscriptions_status_check check (status in ('trialing', 'active', 'past_due', 'canceled'))
);

-- Helpers. security definer so policies can read memberships without recursion.
-- search_path is empty; every reference is schema-qualified.

create or replace function private.is_member(target_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships as m
    where m.tenant_id = target_tenant
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.has_role(target_tenant uuid, allowed text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships as m
    where m.tenant_id = target_tenant
      and m.user_id = (select auth.uid())
      and m.role = any (allowed)
  );
$$;

create or replace function private.insert_audit(
  p_tenant uuid,
  p_action text,
  p_entity text,
  p_entity_id text,
  p_metadata jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (tenant_id, actor_id, action, entity, entity_id, metadata)
  values (
    p_tenant,
    (select auth.uid()),
    p_action,
    p_entity,
    p_entity_id,
    coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger tenants_touch_updated_at
before update on public.tenants
for each row execute function private.touch_updated_at();

create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function private.touch_updated_at();

create trigger categories_touch_updated_at
before update on public.categories
for each row execute function private.touch_updated_at();

create trigger subscriptions_touch_updated_at
before update on public.subscriptions
for each row execute function private.touch_updated_at();

create or replace function private.guard_category_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := (select auth.uid());
    return new;
  end if;
  if new.tenant_id <> old.tenant_id or new.created_by is distinct from old.created_by then
    raise exception 'category identity is immutable';
  end if;
  return new;
end;
$$;

create trigger categories_guard_write
before insert or update on public.categories
for each row execute function private.guard_category_write();

create or replace function private.audit_category_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_id uuid;
  tenant uuid;
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 or not exists (
      select 1 from public.tenants where id = old.tenant_id
    ) then
      return old;
    end if;
    row_id := old.id;
    tenant := old.tenant_id;
  else
    row_id := new.id;
    tenant := new.tenant_id;
  end if;
  perform private.insert_audit(tenant, lower(tg_op), 'categories', row_id::text, '{}'::jsonb);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger categories_audit
after insert or update or delete on public.categories
for each row execute function private.audit_category_change();

create or replace function private.guard_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_count integer;
begin
  if tg_op = 'UPDATE' then
    if new.tenant_id <> old.tenant_id or new.user_id <> old.user_id then
      raise exception 'membership identity is immutable';
    end if;
    if old.role = 'owner' and new.role <> 'owner' then
      select count(*) into owner_count
      from public.memberships
      where tenant_id = old.tenant_id
        and role = 'owner';
      if owner_count < 2 then
        raise exception 'workspace must keep an owner';
      end if;
    end if;
    return new;
  end if;

  if pg_trigger_depth() > 1 then
    return old;
  end if;

  if old.role = 'owner' then
    select count(*) into owner_count
    from public.memberships
    where tenant_id = old.tenant_id
      and role = 'owner'
      and id <> old.id;
    if owner_count < 1 then
      raise exception 'workspace must keep an owner';
    end if;
  end if;
  return old;
end;
$$;

create trigger memberships_guard
before update or delete on public.memberships
for each row execute function private.guard_membership();

create or replace function private.protect_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id <> old.id then
    raise exception 'profile identity is immutable';
  end if;
  -- Auth admin and the email-sync trigger update email. End users cannot.
  if new.email is distinct from old.email
     and current_user not in ('postgres', 'supabase_auth_admin', 'service_role') then
    raise exception 'profile email is immutable';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_email
before update on public.profiles
for each row execute function private.protect_profile_email();

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  label text;
begin
  label := nullif(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');
  if label is null then
    label := nullif(split_part(coalesce(new.email, ''), '@', 1), '');
  end if;
  if label is null then
    label := 'Member';
  end if;
  if char_length(label) > 80 then
    label := left(label, 80);
  end if;

  insert into public.profiles (id, email, display_name)
  values (new.id, lower(coalesce(new.email, '')), label);
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.handle_new_user();

insert into public.profiles (id, email, display_name)
select
  users.id,
  lower(users.email),
  left(coalesce(nullif(split_part(users.email, '@', 1), ''), 'Member'), 80)
from auth.users as users
where users.email is not null
on conflict (id) do nothing;

create or replace function private.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set email = lower(coalesce(new.email, old.email))
  where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
after update of email on auth.users
for each row
when (new.email is distinct from old.email)
execute function private.sync_profile_email();

create or replace function private.create_tenant(tenant_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  new_id uuid := gen_random_uuid();
  cleaned text := trim(coalesce(tenant_name, ''));
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if char_length(cleaned) < 1 or char_length(cleaned) > 80 then
    raise exception 'workspace name must be 1-80 characters';
  end if;
  if not exists (select 1 from public.profiles where id = uid) then
    raise exception 'profile missing';
  end if;

  insert into public.tenants (id, name, created_by)
  values (new_id, cleaned, uid);

  insert into public.memberships (tenant_id, user_id, role)
  values (new_id, uid, 'owner');

  insert into public.subscriptions (tenant_id, plan, status)
  values (new_id, 'free', 'active');

  perform private.insert_audit(new_id, 'create', 'tenants', new_id::text, jsonb_build_object('name', cleaned));
  return new_id;
end;
$$;

create or replace function public.create_tenant(tenant_name text)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.create_tenant(tenant_name);
$$;

alter table public.tenants enable row level security;
alter table public.tenants force row level security;
alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.memberships enable row level security;
alter table public.memberships force row level security;
alter table public.categories enable row level security;
alter table public.categories force row level security;
alter table public.audit_log enable row level security;
alter table public.audit_log force row level security;
alter table public.usage_events enable row level security;
alter table public.usage_events force row level security;
alter table public.subscriptions enable row level security;
alter table public.subscriptions force row level security;

create policy tenants_select on public.tenants
for select to authenticated
using (private.is_member(id));

create policy tenants_update on public.tenants
for update to authenticated
using (private.has_role(id, array['owner', 'admin']))
with check (private.has_role(id, array['owner', 'admin']));

create policy profiles_select on public.profiles
for select to authenticated
using (
  id = (select auth.uid())
  or exists (
    select 1
    from public.memberships as mine
    join public.memberships as theirs on theirs.tenant_id = mine.tenant_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = profiles.id
  )
);

create policy profiles_update on public.profiles
for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

create policy memberships_select on public.memberships
for select to authenticated
using (private.is_member(tenant_id));

create policy memberships_update on public.memberships
for update to authenticated
using (private.has_role(tenant_id, array['owner']))
with check (private.has_role(tenant_id, array['owner']));

create policy memberships_delete on public.memberships
for delete to authenticated
using (
  user_id = (select auth.uid())
  or private.has_role(tenant_id, array['owner'])
);

create policy categories_select on public.categories
for select to authenticated
using (private.is_member(tenant_id));

create policy categories_insert on public.categories
for insert to authenticated
with check (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy categories_update on public.categories
for update to authenticated
using (private.has_role(tenant_id, array['owner', 'admin', 'member']))
with check (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy categories_delete on public.categories
for delete to authenticated
using (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy audit_log_select on public.audit_log
for select to authenticated
using (private.is_member(tenant_id));

create policy usage_events_select on public.usage_events
for select to authenticated
using (private.is_member(tenant_id));

create policy subscriptions_select on public.subscriptions
for select to authenticated
using (private.is_member(tenant_id));

revoke all on table public.tenants from public, anon, authenticated;
revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.memberships from public, anon, authenticated;
revoke all on table public.categories from public, anon, authenticated;
revoke all on table public.audit_log from public, anon, authenticated;
revoke all on table public.usage_events from public, anon, authenticated;
revoke all on table public.subscriptions from public, anon, authenticated;

grant select, update on table public.tenants to authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;
grant select, update, delete on table public.memberships to authenticated;
grant select, insert, update, delete on table public.categories to authenticated;
grant select on table public.audit_log to authenticated;
grant select on table public.usage_events to authenticated;
grant select on table public.subscriptions to authenticated;

grant all on table public.tenants to service_role;
grant all on table public.profiles to service_role;
grant all on table public.memberships to service_role;
grant all on table public.categories to service_role;
grant all on table public.audit_log to service_role;
grant all on table public.usage_events to service_role;
grant all on table public.subscriptions to service_role;
grant usage, select on all sequences in schema public to service_role;

revoke all on function private.is_member(uuid) from public, anon, authenticated;
revoke all on function private.has_role(uuid, text[]) from public, anon, authenticated;
revoke all on function private.insert_audit(uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function private.touch_updated_at() from public, anon, authenticated;
revoke all on function private.guard_category_write() from public, anon, authenticated;
revoke all on function private.audit_category_change() from public, anon, authenticated;
revoke all on function private.guard_membership() from public, anon, authenticated;
revoke all on function private.protect_profile_email() from public, anon, authenticated;
revoke all on function private.handle_new_user() from public, anon, authenticated;
revoke all on function private.sync_profile_email() from public, anon, authenticated;
revoke all on function private.create_tenant(text) from public, anon, authenticated;
revoke all on function public.create_tenant(text) from public, anon, authenticated;

grant execute on function private.is_member(uuid) to anon, authenticated;
grant execute on function private.has_role(uuid, text[]) to anon, authenticated;
grant execute on function private.create_tenant(text) to authenticated;
grant execute on function public.create_tenant(text) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema private to supabase_auth_admin;
    grant execute on function private.handle_new_user() to supabase_auth_admin;
    grant execute on function private.sync_profile_email() to supabase_auth_admin;
  end if;
end
$$;

notify pgrst, 'reload schema';
