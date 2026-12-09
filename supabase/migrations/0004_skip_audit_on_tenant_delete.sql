-- Category deletes that happen while a workspace row is already gone must not
-- insert an audit row. Postgres can cascade those deletes after the tenant row
-- is no longer visible.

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
