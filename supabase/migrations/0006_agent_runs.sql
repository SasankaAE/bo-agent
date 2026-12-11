-- Agent conversations, pending budget proposals, and agent audit rows.
-- Day 3 numbers continue after 0005. The prompt's 0003 was already used for tenant deletion.

alter table public.transactions drop constraint transactions_category_source;
alter table public.transactions
  add constraint transactions_category_source
  check (category_source is null or category_source in ('import', 'user', 'agent'));

alter table public.audit_log
  add column actor_type text not null default 'user';

alter table public.audit_log
  add constraint audit_log_actor_type check (actor_type in ('user', 'agent'));

create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  kind text not null,
  summary text not null default '',
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  created_at timestamptz not null default now(),
  constraint agent_runs_kind check (kind in ('chat', 'analyst', 'categorizer')),
  constraint agent_runs_summary_length check (char_length(summary) <= 4000),
  constraint agent_runs_tokens check (input_tokens >= 0 and output_tokens >= 0)
);

create table public.agent_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  run_id uuid not null references public.agent_runs (id) on delete cascade,
  role text not null,
  content text not null,
  created_at timestamptz not null default now(),
  constraint agent_messages_role check (role in ('user', 'assistant')),
  constraint agent_messages_content_length check (char_length(content) between 1 and 8000)
);

create table public.action_proposals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  budget_id uuid not null references public.budgets (id) on delete cascade,
  from_category text not null,
  to_category text not null,
  amount_cents bigint not null,
  from_before bigint not null,
  from_after bigint not null,
  to_before bigint not null,
  to_after bigint not null,
  reason text not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  constraint action_proposals_status check (status in ('pending', 'approved', 'rejected')),
  constraint action_proposals_amount check (amount_cents > 0),
  constraint action_proposals_non_negative check (from_after >= 0 and to_after >= 0),
  constraint action_proposals_total check (from_before + to_before = from_after + to_after),
  constraint action_proposals_reason_length check (char_length(reason) between 1 and 200)
);

create index agent_runs_tenant_idx on public.agent_runs (tenant_id, created_at desc);
create index agent_messages_run_idx on public.agent_messages (run_id, created_at);
create index action_proposals_tenant_idx on public.action_proposals (tenant_id, created_at desc);

alter table public.agent_runs enable row level security;
alter table public.agent_runs force row level security;
alter table public.agent_messages enable row level security;
alter table public.agent_messages force row level security;
alter table public.action_proposals enable row level security;
alter table public.action_proposals force row level security;

create policy agent_runs_select on public.agent_runs
for select to authenticated
using (private.is_member(tenant_id));

create policy agent_runs_insert on public.agent_runs
for insert to authenticated
with check (private.is_member(tenant_id));

create policy agent_messages_select on public.agent_messages
for select to authenticated
using (private.is_member(tenant_id));

create policy agent_messages_insert on public.agent_messages
for insert to authenticated
with check (private.is_member(tenant_id));

create policy action_proposals_select on public.action_proposals
for select to authenticated
using (private.is_member(tenant_id));

create policy action_proposals_insert on public.action_proposals
for insert to authenticated
with check (private.has_role(tenant_id, array['owner', 'admin', 'member']) and status = 'pending');

revoke all on table public.agent_runs from public, anon, authenticated;
revoke all on table public.agent_messages from public, anon, authenticated;
revoke all on table public.action_proposals from public, anon, authenticated;
grant select, insert on table public.agent_runs to authenticated;
grant select, insert on table public.agent_messages to authenticated;
grant select, insert on table public.action_proposals to authenticated;
grant all on table public.agent_runs to service_role;
grant all on table public.agent_messages to service_role;
grant all on table public.action_proposals to service_role;

create or replace function private.record_agent_audit(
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
  if (select auth.uid()) is null then
    raise exception 'not authenticated';
  end if;
  if not private.has_role(p_tenant, array['owner', 'admin', 'member']) then
    raise exception 'not allowed';
  end if;
  insert into public.audit_log (tenant_id, actor_id, actor_type, action, entity, entity_id, metadata)
  values (p_tenant, (select auth.uid()), 'agent', p_action, p_entity, p_entity_id, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

create or replace function public.record_agent_audit(
  p_tenant uuid,
  p_action text,
  p_entity text,
  p_entity_id text,
  p_metadata jsonb
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.record_agent_audit(p_tenant, p_action, p_entity, p_entity_id, p_metadata);
$$;

revoke all on function public.record_agent_audit(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_agent_audit(uuid, text, text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
