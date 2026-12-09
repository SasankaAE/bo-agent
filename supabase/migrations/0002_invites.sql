-- Pending workspace invites. Accepting an invite creates the membership.
-- Clients can insert invites only through RLS (owner/admin). Membership insert
-- stays inside private.accept_invite so authenticated users cannot write
-- memberships directly.

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  email text not null,
  role text not null,
  status text not null default 'pending',
  invited_by uuid not null references public.profiles (id),
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  constraint invites_email_length check (char_length(email) between 3 and 320),
  constraint invites_role_check check (role in ('admin', 'member', 'viewer')),
  constraint invites_status_check check (status in ('pending', 'accepted', 'revoked', 'expired'))
);

create unique index invites_pending_tenant_email_idx
  on public.invites (tenant_id, email)
  where status = 'pending';

create index invites_email_status_idx on public.invites (email, status);

create or replace function private.guard_invite_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  inviter_email text;
begin
  new.email := lower(trim(new.email));
  new.invited_by := (select auth.uid());
  new.status := 'pending';
  new.accepted_at := null;
  if new.expires_at is null or new.expires_at < now() then
    new.expires_at := now() + interval '7 days';
  end if;

  select email into inviter_email
  from public.profiles
  where id = new.invited_by;

  if inviter_email is not null and new.email = inviter_email then
    raise exception 'you cannot invite yourself';
  end if;

  perform private.insert_audit(
    new.tenant_id,
    'invite',
    'invites',
    new.id::text,
    jsonb_build_object('email', new.email, 'role', new.role)
  );
  return new;
end;
$$;

create trigger invites_guard_insert
before insert on public.invites
for each row execute function private.guard_invite_insert();

create or replace function private.accept_invite(invite_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  user_email text;
  inv public.invites%rowtype;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  select email into user_email
  from public.profiles
  where id = uid;

  select * into inv
  from public.invites
  where id = invite_id
  for update;

  if not found then
    raise exception 'invite not found';
  end if;
  if inv.status <> 'pending' then
    raise exception 'invite is not pending';
  end if;
  if inv.expires_at <= now() then
    update public.invites set status = 'expired' where id = inv.id;
    raise exception 'invite has expired';
  end if;
  if user_email is null or user_email <> inv.email then
    raise exception 'invite email does not match this account';
  end if;

  insert into public.memberships (tenant_id, user_id, role)
  values (inv.tenant_id, uid, inv.role)
  on conflict (tenant_id, user_id) do nothing;

  update public.invites
  set status = 'accepted',
      accepted_at = now()
  where id = inv.id;

  perform private.insert_audit(
    inv.tenant_id,
    'accept',
    'invites',
    inv.id::text,
    jsonb_build_object('role', inv.role)
  );

  return inv.tenant_id;
end;
$$;

create or replace function public.accept_invite(invite_id uuid)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.accept_invite(invite_id);
$$;

create or replace function private.revoke_invite(invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  inv public.invites%rowtype;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  select * into inv
  from public.invites
  where id = invite_id
  for update;

  if not found then
    raise exception 'invite not found';
  end if;
  if not private.has_role(inv.tenant_id, array['owner', 'admin']) then
    raise exception 'not allowed';
  end if;
  if inv.status <> 'pending' then
    raise exception 'invite is not pending';
  end if;

  update public.invites
  set status = 'revoked'
  where id = inv.id;

  perform private.insert_audit(inv.tenant_id, 'revoke', 'invites', inv.id::text, '{}'::jsonb);
end;
$$;

create or replace function public.revoke_invite(invite_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.revoke_invite(invite_id);
$$;

alter table public.invites enable row level security;
alter table public.invites force row level security;

create policy invites_select on public.invites
for select to authenticated
using (
  private.has_role(tenant_id, array['owner', 'admin'])
  or email = (
    select p.email from public.profiles as p where p.id = (select auth.uid())
  )
);

create policy invites_insert on public.invites
for insert to authenticated
with check (
  private.has_role(tenant_id, array['owner', 'admin'])
  and role in ('admin', 'member', 'viewer')
);

revoke all on table public.invites from public, anon, authenticated;
grant select, insert on table public.invites to authenticated;
grant all on table public.invites to service_role;

revoke all on function private.guard_invite_insert() from public, anon, authenticated;
revoke all on function private.accept_invite(uuid) from public, anon, authenticated;
revoke all on function private.revoke_invite(uuid) from public, anon, authenticated;
revoke all on function public.accept_invite(uuid) from public, anon, authenticated;
revoke all on function public.revoke_invite(uuid) from public, anon, authenticated;

grant execute on function private.accept_invite(uuid) to authenticated;
grant execute on function private.revoke_invite(uuid) to authenticated;
grant execute on function public.accept_invite(uuid) to authenticated;
grant execute on function public.revoke_invite(uuid) to authenticated;

notify pgrst, 'reload schema';
