-- Dodo Payments subscription mapping.
-- Day 1 subscriptions never had stripe columns, so these dodo columns are added rather than renamed.

alter table public.subscriptions
  add column dodo_customer_id text,
  add column dodo_subscription_id text,
  add column current_period_end timestamptz,
  add column grace_until timestamptz;

alter table public.subscriptions drop constraint subscriptions_status_check;
alter table public.subscriptions
  add constraint subscriptions_status_check
  check (status in ('trialing', 'active', 'past_due', 'canceled', 'on_hold', 'failed', 'expired'));

create unique index subscriptions_dodo_subscription_idx
  on public.subscriptions (dodo_subscription_id)
  where dodo_subscription_id is not null;

create table public.processed_webhooks (
  webhook_id text primary key,
  type text not null,
  received_at timestamptz not null default now(),
  constraint processed_webhooks_type_length check (char_length(type) between 1 and 80)
);

alter table public.processed_webhooks enable row level security;
alter table public.processed_webhooks force row level security;

revoke all on table public.processed_webhooks from public, anon, authenticated;
grant all on table public.processed_webhooks to service_role;

create or replace function private.record_system_audit(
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
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'not_allowed';
  end if;
  insert into public.audit_log (tenant_id, actor_id, actor_type, action, entity, entity_id, metadata)
  values (p_tenant, null, 'system', p_action, p_entity, p_entity_id, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

create or replace function public.record_system_audit(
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
  select private.record_system_audit(p_tenant, p_action, p_entity, p_entity_id, p_metadata);
$$;

revoke all on function public.record_system_audit(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_system_audit(uuid, text, text, text, jsonb) to service_role;

notify pgrst, 'reload schema';
