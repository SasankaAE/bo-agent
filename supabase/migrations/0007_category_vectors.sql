-- Category memory uses a 1536-dimension vector so similar corrections can be retrieved.
-- The match function is security invoker: RLS still hides other tenants.

create extension if not exists vector with schema extensions;

alter table public.category_memory drop column embedding;
alter table public.category_memory add column embedding extensions.vector(1536);

create index category_memory_embedding_idx
  on public.category_memory
  using hnsw (embedding extensions.vector_cosine_ops);

create or replace function public.match_category_memory(
  _tenant uuid,
  _embedding extensions.vector(1536),
  _limit int
)
returns table (description text, category text, distance double precision)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select m.description, m.category, (m.embedding <=> _embedding) as distance
  from public.category_memory as m
  where m.tenant_id = _tenant
    and m.embedding is not null
  order by m.embedding <=> _embedding
  limit least(greatest(coalesce(_limit, 1), 1), 5);
$$;

revoke all on function public.match_category_memory(uuid, extensions.vector, int) from public, anon, authenticated;
grant execute on function public.match_category_memory(uuid, extensions.vector, int) to authenticated, service_role;

notify pgrst, 'reload schema';
