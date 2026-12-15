-- LangGraph PostgresSaver tables in a schema the Data API does not expose.
-- Versions 0-5 match @langchain/langgraph-checkpoint-postgres 1.2.0 getMigrations(),
-- so a later setup() call is a no-op. Do not add `langgraph` to exposed schemas.

create schema if not exists langgraph;

comment on schema langgraph is 'LangGraph checkpoints. Not exposed on the Data API.';

revoke all on schema langgraph from public, anon, authenticated;

create table if not exists langgraph.checkpoint_migrations (
  v integer primary key
);

create table if not exists langgraph.checkpoints (
  thread_id text not null,
  checkpoint_ns text not null default '',
  checkpoint_id text not null,
  parent_checkpoint_id text,
  type text,
  checkpoint jsonb not null,
  metadata jsonb not null default '{}',
  primary key (thread_id, checkpoint_ns, checkpoint_id)
);

create table if not exists langgraph.checkpoint_blobs (
  thread_id text not null,
  checkpoint_ns text not null default '',
  channel text not null,
  version text not null,
  type text not null,
  blob bytea,
  primary key (thread_id, checkpoint_ns, channel, version)
);

create table if not exists langgraph.checkpoint_writes (
  thread_id text not null,
  checkpoint_ns text not null default '',
  checkpoint_id text not null,
  task_id text not null,
  idx integer not null,
  channel text not null,
  type text,
  blob bytea not null,
  task_path text not null default '',
  primary key (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
);

insert into langgraph.checkpoint_migrations (v)
values (0), (1), (2), (3), (4), (5)
on conflict (v) do nothing;

revoke all on all tables in schema langgraph from public, anon, authenticated;

alter table langgraph.checkpoint_migrations enable row level security;
alter table langgraph.checkpoint_migrations force row level security;
alter table langgraph.checkpoints enable row level security;
alter table langgraph.checkpoints force row level security;
alter table langgraph.checkpoint_blobs enable row level security;
alter table langgraph.checkpoint_blobs force row level security;
alter table langgraph.checkpoint_writes enable row level security;
alter table langgraph.checkpoint_writes force row level security;

alter table public.agent_runs drop constraint if exists agent_runs_status;
alter table public.agent_runs
  add constraint agent_runs_status
  check (status in ('running', 'completed', 'failed', 'aborted', 'awaiting_input', 'awaiting_approval'));

alter table public.action_proposals
  add column if not exists thread_id uuid references public.chat_threads (id) on delete set null,
  add column if not exists run_id uuid references public.agent_runs (id) on delete set null,
  add column if not exists idempotency_key text,
  add column if not exists supersedes_id uuid references public.action_proposals (id) on delete set null;

create unique index if not exists action_proposals_idempotency_idx
  on public.action_proposals (tenant_id, idempotency_key)
  where idempotency_key is not null;
