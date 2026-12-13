-- 0008 added decided_by and decided_at. That migration was not applied on dev,
-- so apply_create_budget failed with 42703.

alter table public.action_proposals
  add column if not exists decided_by uuid references public.profiles (id) on delete set null,
  add column if not exists decided_at timestamptz;

notify pgrst, 'reload schema';