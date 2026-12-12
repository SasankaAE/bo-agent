-- Human approval for agent proposals.
-- Day 4 asked for migration 0005. That number is already the budget tables, so this is 0008.

alter table public.action_proposals
  add column decided_by uuid references public.profiles (id) on delete set null,
  add column decided_at timestamptz;

alter table public.action_proposals drop constraint action_proposals_status;
alter table public.action_proposals
  add constraint action_proposals_status
  check (status in ('pending', 'approved', 'rejected', 'applied', 'expired'));

alter table public.audit_log drop constraint audit_log_actor_type;
alter table public.audit_log
  add constraint audit_log_actor_type check (actor_type in ('user', 'agent', 'system'));

create policy action_proposals_update on public.action_proposals
for update to authenticated
using (private.has_role(tenant_id, array['owner', 'admin']))
with check (private.has_role(tenant_id, array['owner', 'admin']));

grant update on table public.action_proposals to authenticated;

-- Direct updates cannot mark a proposal applied or expired.
-- apply_proposal and expire_old_proposals set a transaction-local flag first.
create or replace function private.guard_proposal_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tenant_id is distinct from old.tenant_id
     or new.budget_id is distinct from old.budget_id
     or new.amount_cents is distinct from old.amount_cents
     or new.from_category is distinct from old.from_category
     or new.to_category is distinct from old.to_category
     or new.from_before is distinct from old.from_before
     or new.from_after is distinct from old.from_after
     or new.to_before is distinct from old.to_before
     or new.to_after is distinct from old.to_after
     or new.reason is distinct from old.reason
     or new.created_at is distinct from old.created_at then
    raise exception 'proposal amounts are immutable';
  end if;
  if new.status = old.status then
    return new;
  end if;
  if old.status = 'pending' and new.status = 'rejected' and current_setting('bo.rejecting_proposal', true) = 'on' then
    return new;
  end if;
  if old.status = 'pending' and new.status = 'applied' and current_setting('bo.applying_proposal', true) = 'on' then
    return new;
  end if;
  if old.status = 'pending' and new.status = 'expired' and current_setting('bo.expiring_proposal', true) = 'on' then
    return new;
  end if;
  raise exception 'not_pending';
end;
$$;

create trigger action_proposals_guard_status
before update on public.action_proposals
for each row execute function private.guard_proposal_status();

create or replace function public.apply_proposal(_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  proposal public.action_proposals%rowtype;
  from_line public.budget_lines%rowtype;
  to_line public.budget_lines%rowtype;
  updated_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated';
  end if;

  select * into proposal
  from public.action_proposals
  where id = _id
  for update;

  if not found then
    raise exception 'not_found';
  end if;

  if not private.has_role(proposal.tenant_id, array['owner', 'admin']) then
    raise exception 'not_allowed';
  end if;

  if proposal.status = 'applied' then
    return 'applied';
  end if;

  if proposal.status <> 'pending' then
    raise exception 'not_pending';
  end if;

  select * into from_line
  from public.budget_lines
  where tenant_id = proposal.tenant_id
    and budget_id = proposal.budget_id
    and category = proposal.from_category
  for update;

  if not found then
    raise exception 'stale';
  end if;

  select * into to_line
  from public.budget_lines
  where tenant_id = proposal.tenant_id
    and budget_id = proposal.budget_id
    and category = proposal.to_category
  for update;

  if not found
     or from_line.amount_cents is distinct from proposal.from_before
     or to_line.amount_cents is distinct from proposal.to_before
     or from_line.locked
     or to_line.locked then
    raise exception 'stale';
  end if;

  perform set_config('bo.applying_proposal', 'on', true);

  update public.budget_lines
  set amount_cents = proposal.from_after
  where id = from_line.id
    and tenant_id = proposal.tenant_id;

  update public.budget_lines
  set amount_cents = proposal.to_after
  where id = to_line.id
    and tenant_id = proposal.tenant_id;

  update public.action_proposals
  set status = 'applied',
      decided_by = (select auth.uid()),
      decided_at = now()
  where id = proposal.id
    and tenant_id = proposal.tenant_id
    and status = 'pending'
  returning id into updated_id;

  if updated_id is null then
    return 'applied';
  end if;

  perform public.record_audit(
    proposal.tenant_id,
    'apply_proposal',
    'action_proposals',
    proposal.id::text,
    jsonb_build_object(
      'from_before', proposal.from_before,
      'from_after', proposal.from_after,
      'to_before', proposal.to_before,
      'to_after', proposal.to_after
    )
  );

  return 'applied';
end;
$$;

create or replace function public.reject_proposal(_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  proposal public.action_proposals%rowtype;
  updated_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated';
  end if;

  select * into proposal
  from public.action_proposals
  where id = _id
  for update;

  if not found then
    raise exception 'not_found';
  end if;

  if not private.has_role(proposal.tenant_id, array['owner', 'admin']) then
    raise exception 'not_allowed';
  end if;

  if proposal.status = 'rejected' then
    return 'rejected';
  end if;

  if proposal.status <> 'pending' then
    raise exception 'not_pending';
  end if;

  perform set_config('bo.rejecting_proposal', 'on', true);

  update public.action_proposals
  set status = 'rejected',
      decided_by = (select auth.uid()),
      decided_at = now()
  where id = proposal.id
    and tenant_id = proposal.tenant_id
    and status = 'pending'
  returning id into updated_id;

  if updated_id is null then
    return 'rejected';
  end if;

  perform public.record_audit(
    proposal.tenant_id,
    'reject_proposal',
    'action_proposals',
    proposal.id::text,
    '{}'::jsonb
  );

  return 'rejected';
end;
$$;

create or replace function public.expire_old_proposals(_tenant uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated integer;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'not_allowed';
  end if;
  if _tenant is null then
    raise exception 'tenant required';
  end if;
  perform set_config('bo.expiring_proposal', 'on', true);
  update public.action_proposals
  set status = 'expired'
  where tenant_id = _tenant
    and status = 'pending'
    and created_at < now() - interval '14 days';
  get diagnostics updated = row_count;
  return updated;
end;
$$;

revoke all on function public.apply_proposal(uuid) from public, anon;
revoke all on function public.reject_proposal(uuid) from public, anon;
revoke all on function public.expire_old_proposals(uuid) from public, anon, authenticated;
grant execute on function public.apply_proposal(uuid) to authenticated;
grant execute on function public.reject_proposal(uuid) to authenticated;
grant execute on function public.expire_old_proposals(uuid) to service_role;

notify pgrst, 'reload schema';
