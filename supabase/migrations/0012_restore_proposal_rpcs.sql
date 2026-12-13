-- Some Supabase projects missed 0008 RPCs. Reallocate + reject flows need them.
-- apply_create_budget also verifies the proposal row actually updated.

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

create or replace function public.apply_create_budget(_proposal_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  proposal public.action_proposals%rowtype;
  plan jsonb;
  line jsonb;
  created_budget uuid;
  category text;
  amount bigint;
  locked_line boolean;
  seen text[] := '{}';
  budget_name text;
  budget_currency text;
  period_start date;
  period_end date;
  savings bigint;
  updated_rows integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated';
  end if;

  select * into proposal
  from public.action_proposals
  where id = _proposal_id
  for update;

  if not found then
    raise exception 'not_found';
  end if;

  if not private.has_role(proposal.tenant_id, array['owner', 'admin']) then
    raise exception 'not_allowed';
  end if;

  if proposal.status = 'applied' then
    return proposal.budget_id;
  end if;

  if proposal.status <> 'pending' then
    raise exception 'not_pending';
  end if;

  if proposal.kind <> 'create_budget' or proposal.after is null then
    raise exception 'stale';
  end if;

  plan := proposal.after;
  if jsonb_typeof(plan) <> 'object' or jsonb_typeof(plan->'lines') <> 'array' then
    raise exception 'stale';
  end if;

  budget_name := plan->>'name';
  budget_currency := plan->>'currency';
  begin
    period_start := (plan->>'periodStart')::date;
    period_end := (plan->>'periodEnd')::date;
    savings := coalesce((plan->>'savingsGoal')::bigint, 0);
  exception when others then
    raise exception 'stale';
  end;

  if budget_name is null or char_length(budget_name) < 1 or char_length(budget_name) > 80
     or budget_currency is null or budget_currency !~ '^[A-Z]{3}$'
     or period_start is null or period_end is null or period_end < period_start
     or savings < 0 or savings > 1000000000000 then
    raise exception 'stale';
  end if;

  insert into public.budgets (tenant_id, name, period_start, period_end, currency, created_by, savings_goal_cents)
  values (proposal.tenant_id, budget_name, period_start, period_end, budget_currency, (select auth.uid()), savings)
  returning id into created_budget;

  for line in select value from jsonb_array_elements(plan->'lines')
  loop
    begin
      category := line->>'category';
      amount := (line->>'amount')::bigint;
      locked_line := coalesce((line->>'locked')::boolean, false);
    exception when others then
      raise exception 'stale';
    end;
    if category is null or char_length(category) < 1 or char_length(category) > 80
       or amount is null or amount < 0 or amount > 1000000000000
       or category = any (seen) then
      raise exception 'stale';
    end if;
    seen := array_append(seen, category);
    insert into public.budget_lines (tenant_id, budget_id, category, amount_cents, locked, rationale)
    values (
      proposal.tenant_id,
      created_budget,
      category,
      amount,
      locked_line,
      left(nullif(line->>'rationale', ''), 240)
    );
  end loop;

  perform set_config('bo.applying_proposal', 'on', true);

  update public.action_proposals
  set status = 'applied',
      budget_id = created_budget,
      decided_by = (select auth.uid()),
      decided_at = now()
  where id = proposal.id
    and tenant_id = proposal.tenant_id
    and status = 'pending';

  get diagnostics updated_rows = row_count;
  if updated_rows <> 1 then
    raise exception 'not_pending';
  end if;

  perform public.record_audit(
    proposal.tenant_id,
    'apply_create_budget',
    'budgets',
    created_budget::text,
    jsonb_build_object('proposal_id', proposal.id)
  );

  return created_budget;
end;
$$;

revoke all on function public.apply_proposal(uuid) from public, anon;
revoke all on function public.reject_proposal(uuid) from public, anon;
revoke all on function public.expire_old_proposals(uuid) from public, anon, authenticated;
grant execute on function public.apply_proposal(uuid) to authenticated;
grant execute on function public.reject_proposal(uuid) to authenticated;
grant execute on function public.expire_old_proposals(uuid) to service_role;

notify pgrst, 'reload schema';