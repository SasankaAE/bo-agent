-- Product tables for budgets and transactions. Category names are text so the
-- finance functions stay independent of the Day 1 categories table.
-- audit_log stays append-only: writers call record_audit, they do not insert.

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null,
  period_start date not null,
  period_end date not null,
  currency text not null default 'USD',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint budgets_name_length check (char_length(name) between 1 and 80),
  constraint budgets_period check (period_end >= period_start),
  constraint budgets_currency check (currency ~ '^[A-Z]{3}$')
);

create index budgets_tenant_id_idx on public.budgets (tenant_id, period_start desc);

create table public.budget_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  budget_id uuid not null references public.budgets (id) on delete cascade,
  category text not null,
  amount_cents bigint not null,
  locked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint budget_lines_category_length check (char_length(category) between 1 and 80),
  constraint budget_lines_amount check (amount_cents >= 0 and amount_cents <= 1000000000000),
  constraint budget_lines_budget_category_unique unique (budget_id, category)
);

create index budget_lines_tenant_id_idx on public.budget_lines (tenant_id);
create index budget_lines_budget_id_idx on public.budget_lines (budget_id);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  occurred_on date not null,
  description text not null,
  amount_cents bigint not null,
  currency text not null default 'USD',
  category text,
  category_source text,
  dedupe_hash text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint transactions_description_length check (char_length(description) between 1 and 200),
  constraint transactions_amount check (amount_cents <> 0 and amount_cents between -1000000000000 and 1000000000000),
  constraint transactions_currency check (currency ~ '^[A-Z]{3}$'),
  constraint transactions_category_length check (category is null or char_length(category) between 1 and 80),
  constraint transactions_category_source check (category_source is null or category_source in ('import', 'user')),
  constraint transactions_dedupe_hash check (char_length(dedupe_hash) = 64),
  constraint transactions_tenant_dedupe_unique unique (tenant_id, dedupe_hash)
);

create index transactions_tenant_occurred_idx on public.transactions (tenant_id, occurred_on desc);

create table public.category_memory (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  description text not null,
  category text not null,
  embedding jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint category_memory_description_length check (char_length(description) between 1 and 200),
  constraint category_memory_category_length check (char_length(category) between 1 and 80),
  constraint category_memory_tenant_description_unique unique (tenant_id, description)
);

create index category_memory_tenant_id_idx on public.category_memory (tenant_id);

create trigger budgets_touch_updated_at
before update on public.budgets
for each row execute function private.touch_updated_at();

create trigger budget_lines_touch_updated_at
before update on public.budget_lines
for each row execute function private.touch_updated_at();

create trigger category_memory_touch_updated_at
before update on public.category_memory
for each row execute function private.touch_updated_at();

create or replace function private.guard_budget_line()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  parent_tenant uuid;
begin
  select tenant_id into parent_tenant from public.budgets where id = new.budget_id;
  if parent_tenant is null or parent_tenant <> new.tenant_id then
    raise exception 'budget line tenant does not match budget';
  end if;
  if tg_op = 'UPDATE' and (new.tenant_id <> old.tenant_id or new.budget_id <> old.budget_id) then
    raise exception 'budget line identity is immutable';
  end if;
  return new;
end;
$$;

create trigger budget_lines_guard
before insert or update on public.budget_lines
for each row execute function private.guard_budget_line();

create or replace function private.guard_transaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.tenant_id <> old.tenant_id or new.dedupe_hash <> old.dedupe_hash) then
    raise exception 'transaction identity is immutable';
  end if;
  new.created_by := coalesce(new.created_by, (select auth.uid()));
  return new;
end;
$$;

create trigger transactions_guard
before insert or update on public.transactions
for each row execute function private.guard_transaction();

create or replace function private.record_audit(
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
  if char_length(coalesce(p_action, '')) < 1 or char_length(p_action) > 80 then
    raise exception 'invalid audit action';
  end if;
  perform private.insert_audit(p_tenant, p_action, p_entity, p_entity_id, p_metadata);
end;
$$;

create or replace function public.record_audit(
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
  select private.record_audit(p_tenant, p_action, p_entity, p_entity_id, p_metadata);
$$;

alter table public.budgets enable row level security;
alter table public.budgets force row level security;
alter table public.budget_lines enable row level security;
alter table public.budget_lines force row level security;
alter table public.transactions enable row level security;
alter table public.transactions force row level security;
alter table public.category_memory enable row level security;
alter table public.category_memory force row level security;

create policy budgets_select on public.budgets
for select to authenticated
using (private.is_member(tenant_id));

create policy budgets_insert on public.budgets
for insert to authenticated
with check (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy budgets_update on public.budgets
for update to authenticated
using (private.has_role(tenant_id, array['owner', 'admin', 'member']))
with check (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy budgets_delete on public.budgets
for delete to authenticated
using (private.has_role(tenant_id, array['owner', 'admin']));

create policy budget_lines_select on public.budget_lines
for select to authenticated
using (private.is_member(tenant_id));

create policy budget_lines_insert on public.budget_lines
for insert to authenticated
with check (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy budget_lines_update on public.budget_lines
for update to authenticated
using (private.has_role(tenant_id, array['owner', 'admin', 'member']))
with check (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy budget_lines_delete on public.budget_lines
for delete to authenticated
using (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy transactions_select on public.transactions
for select to authenticated
using (private.is_member(tenant_id));

create policy transactions_insert on public.transactions
for insert to authenticated
with check (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy transactions_update on public.transactions
for update to authenticated
using (private.has_role(tenant_id, array['owner', 'admin', 'member']))
with check (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy transactions_delete on public.transactions
for delete to authenticated
using (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy category_memory_select on public.category_memory
for select to authenticated
using (private.is_member(tenant_id));

create policy category_memory_insert on public.category_memory
for insert to authenticated
with check (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy category_memory_update on public.category_memory
for update to authenticated
using (private.has_role(tenant_id, array['owner', 'admin', 'member']))
with check (private.has_role(tenant_id, array['owner', 'admin', 'member']));

create policy category_memory_delete on public.category_memory
for delete to authenticated
using (private.has_role(tenant_id, array['owner', 'admin', 'member']));

revoke all on table public.budgets from public, anon, authenticated;
revoke all on table public.budget_lines from public, anon, authenticated;
revoke all on table public.transactions from public, anon, authenticated;
revoke all on table public.category_memory from public, anon, authenticated;

grant select, insert, update on table public.budgets to authenticated;
grant delete on table public.budgets to authenticated;
grant select, insert, update, delete on table public.budget_lines to authenticated;
grant select, insert, update, delete on table public.transactions to authenticated;
grant select, insert, update, delete on table public.category_memory to authenticated;

grant all on table public.budgets to service_role;
grant all on table public.budget_lines to service_role;
grant all on table public.transactions to service_role;
grant all on table public.category_memory to service_role;

revoke all on function private.guard_budget_line() from public, anon, authenticated;
revoke all on function private.guard_transaction() from public, anon, authenticated;
revoke all on function private.record_audit(uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.record_audit(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function private.record_audit(uuid, text, text, text, jsonb) to authenticated;
grant execute on function public.record_audit(uuid, text, text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
