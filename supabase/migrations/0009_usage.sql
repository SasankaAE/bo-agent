-- Token usage rows and a member-visible usage summary.
-- Authenticated users still cannot insert usage_events. The service role does.

alter table public.usage_events
  add column user_id uuid references public.profiles (id) on delete set null,
  add column kind text not null default 'event',
  add column model text not null default '',
  add column input_tokens integer not null default 0,
  add column output_tokens integer not null default 0;

alter table public.usage_events
  add constraint usage_events_kind_length check (char_length(kind) between 1 and 80),
  add constraint usage_events_model_length check (char_length(model) <= 120),
  add constraint usage_events_tokens check (input_tokens >= 0 and output_tokens >= 0);

create or replace function public.tenant_usage(_tenant uuid, _from timestamptz, _to timestamptz)
returns table (day date, kind text, input_tokens bigint, output_tokens bigint, runs bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    (e.created_at at time zone 'utc')::date,
    e.kind,
    sum(e.input_tokens)::bigint,
    sum(e.output_tokens)::bigint,
    count(*)::bigint
  from public.usage_events as e
  where e.tenant_id = _tenant
    and e.created_at >= _from
    and e.created_at < _to
    and (
      private.is_member(_tenant)
      or (select auth.role()) = 'service_role'
    )
  group by 1, 2
$$;

revoke all on function public.tenant_usage(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.tenant_usage(uuid, timestamptz, timestamptz) to authenticated, service_role;

notify pgrst, 'reload schema';
