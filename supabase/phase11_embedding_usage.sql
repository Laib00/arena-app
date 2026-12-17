-- Phase 11 — Log embedding API usage for admin cost visibility (ingest + RAG queries).
-- Run once after phase10_llm_model_pricing.sql.
-- Inserts happen from /api/embeddings via service role only.

create table if not exists public.embedding_usage_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  profile_id uuid references public.profiles(id) on delete set null,
  library_id uuid references public.knowledge_libraries(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  purpose text not null check (purpose in ('ingest', 'rag_query', 'other')),
  model_id text not null,
  tokens bigint not null default 0 check (tokens >= 0),
  char_count int
);

create index if not exists idx_embedding_usage_events_created_at
  on public.embedding_usage_events (created_at desc);

create index if not exists idx_embedding_usage_events_profile
  on public.embedding_usage_events (profile_id, created_at desc);

alter table public.embedding_usage_events enable row level security;

drop policy if exists "embedding_usage admin read" on public.embedding_usage_events;
create policy "embedding_usage admin read"
  on public.embedding_usage_events for select
  to authenticated
  using (public.is_admin());

-- No insert/update/delete for authenticated clients — server uses service role.

grant select on public.embedding_usage_events to authenticated;