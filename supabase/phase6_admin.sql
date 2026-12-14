-- Phase 6 — Admin portal (role, settings, model catalog, support RPCs)
-- Run once in Supabase SQL Editor after add_rag_and_coach.sql / phase0.
-- Bootstrap first admin (account must exist): see bottom of file.

-- ---------------------------------------------------------------------------
-- 1. profiles.role — add admin
-- ---------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('trainee', 'manager', 'coach', 'admin'));

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Safe runtime config for server (model ids only — no secrets)
create or replace function public.get_runtime_llm_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  provider text;
  chat_model text;
  embed_model text;
begin
  select coalesce(value->>'provider', 'gemini')
  into provider
  from public.app_settings
  where key = 'llm'
  limit 1;

  select model_id into chat_model
  from public.llm_models
  where purpose = 'chat' and is_default and active
  order by updated_at desc nulls last
  limit 1;

  select model_id into embed_model
  from public.llm_models
  where purpose = 'embedding' and is_default and active
  order by updated_at desc nulls last
  limit 1;

  return jsonb_build_object(
    'provider', coalesce(provider, 'gemini'),
    'chat_model', chat_model,
    'embedding_model', embed_model
  );
end;
$$;

grant execute on function public.get_runtime_llm_settings() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. app_settings
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.app_settings enable row level security;

drop policy if exists "app_settings admin read" on public.app_settings;
create policy "app_settings admin read"
  on public.app_settings for select
  to authenticated
  using (public.is_admin());

drop policy if exists "app_settings admin write" on public.app_settings;
create policy "app_settings admin write"
  on public.app_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

insert into public.app_settings (key, value)
values
  ('llm', '{"provider":"gemini"}'::jsonb),
  ('limits', '{"max_upload_mb":25,"max_documents_per_library":50,"max_chunks_per_library":5000}'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 4. llm_models catalog
-- ---------------------------------------------------------------------------
create table if not exists public.llm_models (
  id uuid primary key default gen_random_uuid(),
  model_id text not null,
  display_name text not null,
  provider text not null default 'gemini',
  purpose text not null check (purpose in ('chat', 'embedding', 'debrief')),
  active boolean not null default true,
  is_default boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, model_id, purpose)
);

create index if not exists idx_llm_models_purpose on public.llm_models(purpose, active);

alter table public.llm_models enable row level security;

drop policy if exists "llm_models admin read" on public.llm_models;
create policy "llm_models admin read"
  on public.llm_models for select
  to authenticated
  using (public.is_admin());

drop policy if exists "llm_models admin write" on public.llm_models;
create policy "llm_models admin write"
  on public.llm_models for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

insert into public.llm_models (model_id, display_name, provider, purpose, is_default, active)
select 'gemini-3.5-flash-lite', 'Gemini 3.5 Flash Lite (chat)', 'gemini', 'chat', true, true
where not exists (
  select 1 from public.llm_models where purpose = 'chat' and is_default and active
);
insert into public.llm_models (model_id, display_name, provider, purpose, is_default, active)
select 'gemini-embedding-001', 'Gemini Embedding 001', 'gemini', 'embedding', true, true
where not exists (
  select 1 from public.llm_models where purpose = 'embedding' and is_default and active
);

-- ---------------------------------------------------------------------------
-- 5. Conversation token totals
-- ---------------------------------------------------------------------------
alter table public.conversations
  add column if not exists llm_model text,
  add column if not exists tokens_input bigint not null default 0,
  add column if not exists tokens_output bigint not null default 0;

-- ---------------------------------------------------------------------------
-- 6. Admin RPCs
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_user_role(target_profile_id uuid, new_role text)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.profiles;
begin
  if not public.is_admin() then
    raise exception 'Admin only';
  end if;
  if new_role not in ('trainee', 'coach', 'manager', 'admin') then
    raise exception 'Invalid role';
  end if;
  perform set_config('arena.allow_profile_role_sync', '1', true);
  update public.profiles
  set role = new_role, updated_at = now()
  where id = target_profile_id
  returning * into row;
  if row.id is null then
    raise exception 'Profile not found';
  end if;
  return row;
end;
$$;

grant execute on function public.admin_set_user_role(uuid, text) to authenticated;

create or replace function public.admin_resync_profile(target_profile_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.profiles;
  uid uuid := auth.uid();
begin
  if not public.is_admin() then
    raise exception 'Admin only';
  end if;
  if target_profile_id <> uid then
    raise exception 'Resync other users via Supabase auth dashboard for now';
  end if;
  select * into row from public.ensure_own_profile();
  return row;
end;
$$;

grant execute on function public.admin_resync_profile(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Admin read: failed knowledge documents (support)
-- ---------------------------------------------------------------------------
drop policy if exists "knowledge_documents admin select" on public.knowledge_documents;
create policy "knowledge_documents admin select"
  on public.knowledge_documents for select
  to authenticated
  using (public.is_admin());

-- Admin read all conversations (usage dashboard)
drop policy if exists "conversations admin select" on public.conversations;
create policy "conversations admin select"
  on public.conversations for select
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Bootstrap — run manually after shinapawa@gmail.com has signed up once:
-- select set_config('arena.allow_profile_role_sync', '1', true);
-- update public.profiles set role = 'admin' where lower(email) = lower('shinapawa@gmail.com');