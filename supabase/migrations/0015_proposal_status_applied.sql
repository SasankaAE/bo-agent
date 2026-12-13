-- 0008 widened status to include applied and expired, but that migration was never
-- applied on this project. apply_create_budget then failed with 23514.

alter table public.action_proposals drop constraint if exists action_proposals_status;
alter table public.action_proposals
  add constraint action_proposals_status
  check (status in ('pending', 'approved', 'rejected', 'applied', 'expired'));

drop policy if exists action_proposals_update on public.action_proposals;
create policy action_proposals_update on public.action_proposals
for update to authenticated
using (private.has_role(tenant_id, array['owner', 'admin']))
with check (private.has_role(tenant_id, array['owner', 'admin']));

grant update on table public.action_proposals to authenticated;

notify pgrst, 'reload schema';