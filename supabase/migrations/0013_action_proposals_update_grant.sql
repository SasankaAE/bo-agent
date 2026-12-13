-- apply_create_budget and apply_proposal lock proposal rows with FOR UPDATE.
-- Migration 0008 granted UPDATE but some projects only have SELECT, INSERT (relacl: ar).
grant update on table public.action_proposals to authenticated;

notify pgrst, 'reload schema';