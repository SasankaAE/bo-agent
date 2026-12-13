-- Conversational budget builder. Migration numbers continue after billing (0010).
-- action_proposals already stores reallocations. create_budget rows keep the
-- plan in before/after jsonb and leave the reallocation columns null.

create table public.intake_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  status text not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint intake_profiles_status check (status in ('draft', 'complete')),
  constraint intake_profiles_user_unique unique (tenant_id, user_id)
);

create index intake_profiles_tenant_idx on public.intake_profiles (tenant_id);

create table public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chat_threads_title_length check (char_length(title) <= 80)
);

create index chat_threads_tenant_idx on public.chat_threads (tenant_id, updated_at desc);

create trigger intake_profiles_touch_updated_at
before update on public.intake_profiles
for each row execute function private.touch_updated_at();

create trigger chat_threads_touch_updated_at
before update on public.chat_threads
for each row execute function private.touch_updated_at();

alter table public.budgets
  add column savings_goal_cents bigint not null default 0;

alter table public.budgets
  add constraint budgets_savings_goal check (savings_goal_cents >= 0 and savings_goal_cents <= 1000000000000);

alter table public.budget_lines
  add column rationale text;

alter table public.budget_lines
  add constraint budget_lines_rationale_length check (rationale is null or char_length(rationale) <= 240);

alter table public.agent_runs drop constraint agent_runs_kind;
alter table public.agent_runs
  add constraint agent_runs_kind
  check (kind in ('chat', 'analyst', 'categorizer', 'intake', 'planner', 'reviewer', 'supervisor'));

alter table public.agent_runs
  add column status text not null default 'completed',
  add column error text,
  add column thread_id uuid references public.chat_threads (id) on delete cascade;

alter table public.agent_runs
  add constraint agent_runs_status check (status in ('running', 'completed', 'failed', 'aborted'));

alter table public.agent_runs
  add constraint agent_runs_error_length check (error is null or char_length(error) <= 500);

alter table public.agent_messages
  add column thread_id uuid references public.chat_threads (id) on delete cascade,
  add column parts jsonb;

alter table public.action_proposals
  add column kind text not null default 'reallocate',
  add column before jsonb,
  add column after jsonb,
  add column reasoning text;

alter table public.action_proposals
  add constraint action_proposals_kind check (kind in ('reallocate', 'create_budget', 'update_budget_plan'));

alter table public.action_proposals
  add constraint action_proposals_reasoning_length check (reasoning is null or char_length(reasoning) <= 2000);

alter table public.action_proposals alter column budget_id drop not null;
alter table public.action_proposals alter column from_category drop not null;
alter table public.action_proposals alter column to_category drop not null;
alter table public.action_proposals alter column amount_cents drop not null;
alter table public.action_proposals alter column from_before drop not null;
alter table public.action_proposals alter column from_after drop not null;
alter table public.action_proposals alter column to_before drop not null;
alter table public.action_proposals alter column to_after drop not null;

alter table public.action_proposals drop constraint action_proposals_amount;
alter table public.action_proposals drop constraint action_proposals_non_negative;
alter table public.action_proposals drop constraint action_proposals_total;

alter table public.action_proposals
  add constraint action_proposals_reallocate_shape check (
    kind <> 'reallocate'
    or (
      budget_id is not null
      and from_category is not null
      and to_category is not null
      and amount_cents > 0
      and from_before is not null
      and from_after is not null
      and to_before is not null
      and to_after is not null
      and from_after >= 0
      and to_after >= 0
      and from_before + to_before = from_after + to_after
    )
  );

alter table public.action_proposals
  add constraint action_proposals_plan_shape check (
    kind not in ('create_budget', 'update_budget_plan')
    or (
      after is not null
      and amount_cents is null
      and (status = 'applied' or budget_id is null)
    )
  );

-- A create_budget approval fills budget_id. Every other column stays put.
create or replace function private.guard_proposal_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tenant_id is distinct from old.tenant_id
     or new.kind is distinct from old.kind
     or new.before is distinct from old.before
     or new.after is distinct from old.after
     or new.reasoning is distinct from old.reasoning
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
  if new.budget_id is distinct from old.budget_id then
    if not (
      old.budget_id is null
      and new.budget_id is not null
      and old.kind = 'create_budget'
      and current_setting('bo.applying_proposal', true) = 'on'
    ) then
      raise exception 'proposal amounts are immutable';
    end if;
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

revoke all on function public.apply_create_budget(uuid) from public, anon, authenticated;
grant execute on function public.apply_create_budget(uuid) to authenticated;

alter table public.intake_profiles enable row level security;
alter table public.intake_profiles force row level security;
alter table public.chat_threads enable row level security;
alter table public.chat_threads force row level security;

create policy intake_profiles_select on public.intake_profiles
for select to authenticated
using (private.is_member(tenant_id));

create policy intake_profiles_insert on public.intake_profiles
for insert to authenticated
with check (
  private.has_role(tenant_id, array['owner', 'admin', 'member'])
  and user_id = (select auth.uid())
);

create policy intake_profiles_update on public.intake_profiles
for update to authenticated
using (
  private.has_role(tenant_id, array['owner', 'admin', 'member'])
  and user_id = (select auth.uid())
)
with check (
  private.has_role(tenant_id, array['owner', 'admin', 'member'])
  and user_id = (select auth.uid())
);

create policy chat_threads_select on public.chat_threads
for select to authenticated
using (private.is_member(tenant_id));

create policy chat_threads_insert on public.chat_threads
for insert to authenticated
with check (
  private.is_member(tenant_id)
  and user_id = (select auth.uid())
);

create policy chat_threads_update on public.chat_threads
for update to authenticated
using (private.is_member(tenant_id) and user_id = (select auth.uid()))
with check (private.is_member(tenant_id) and user_id = (select auth.uid()));

create policy agent_runs_update on public.agent_runs
for update to authenticated
using (private.is_member(tenant_id) and user_id = (select auth.uid()))
with check (private.is_member(tenant_id) and user_id = (select auth.uid()));

revoke all on table public.intake_profiles from public, anon, authenticated;
revoke all on table public.chat_threads from public, anon, authenticated;
grant select, insert, update on table public.intake_profiles to authenticated;
grant select, insert, update on table public.chat_threads to authenticated;
grant update on table public.agent_runs to authenticated;
grant all on table public.intake_profiles to service_role;
grant all on table public.chat_threads to service_role;

notify pgrst, 'reload schema';
