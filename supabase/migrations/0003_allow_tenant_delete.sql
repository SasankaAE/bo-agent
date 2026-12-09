-- Deleting a workspace cascades to memberships and categories. Those triggers
-- must not block the cascade or write an audit row for a tenant that is going away.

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
    if pg_trigger_depth() > 1 then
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
