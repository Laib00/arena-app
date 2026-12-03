-- Phase 7 — Subscription plans (trainee + coach), admin user detail, ingest limits
-- Run once after phase6_admin.sql

-- ---------------------------------------------------------------------------
-- 1. Plan catalog (names/limit tiers — admin-editable)
-- ---------------------------------------------------------------------------
create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  display_name text not null,
  audience text not null check (audience in ('trainee', 'coach')),
  limits jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  is_default boolean not null default false,
  sort_order int not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_subscription_plans_audience on public.subscription_plans(audience, active, sort_order);

alter table public.subscription_plans enable row level security;

drop policy if exists "subscription_plans read authenticated" on public.subscription_plans;
create policy "subscription_plans read authenticated"
  on public.subscription_plans for select
  to authenticated
  using (active = true or public.is_admin());

drop policy if exists "subscription_plans admin write" on public.subscription_plans;
create policy "subscription_plans admin write"
  on public.subscription_plans for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Tier 1 / 2 / 3 — customer-facing names can be renamed later in Supabase Table Editor (display_name)
insert into public.subscription_plans (slug, display_name, audience, limits, is_default, sort_order, notes)
select 'trainee-tier-1', 'Tier 1', 'trainee', '{}'::jsonb, true, 1,
  'Default trainee tier.'
where not exists (select 1 from public.subscription_plans where slug = 'trainee-tier-1');

insert into public.subscription_plans (slug, display_name, audience, limits, is_default, sort_order, notes)
select 'trainee-tier-2', 'Tier 2', 'trainee', '{}'::jsonb, false, 2, null
where not exists (select 1 from public.subscription_plans where slug = 'trainee-tier-2');

insert into public.subscription_plans (slug, display_name, audience, limits, is_default, sort_order, notes)
select 'trainee-tier-3', 'Tier 3', 'trainee', '{}'::jsonb, false, 3, null
where not exists (select 1 from public.subscription_plans where slug = 'trainee-tier-3');

insert into public.subscription_plans (slug, display_name, audience, limits, is_default, sort_order, notes)
select 'coach-tier-1', 'Tier 1', 'coach',
  '{"max_libraries":3,"max_upload_mb":10,"max_documents_per_library":10,"max_chunks_per_library":2000}'::jsonb,
  true, 1, 'Default coach tier.'
where not exists (select 1 from public.subscription_plans where slug = 'coach-tier-1');

insert into public.subscription_plans (slug, display_name, audience, limits, is_default, sort_order, notes)
select 'coach-tier-2', 'Tier 2', 'coach',
  '{"max_libraries":10,"max_upload_mb":25,"max_documents_per_library":50,"max_chunks_per_library":8000}'::jsonb,
  false, 2, null
where not exists (select 1 from public.subscription_plans where slug = 'coach-tier-2');

insert into public.subscription_plans (slug, display_name, audience, limits, is_default, sort_order, notes)
select 'coach-tier-3', 'Tier 3', 'coach',
  '{"max_libraries":25,"max_upload_mb":50,"max_documents_per_library":200,"max_chunks_per_library":20000}'::jsonb,
  false, 3, null
where not exists (select 1 from public.subscription_plans where slug = 'coach-tier-3');

-- ---------------------------------------------------------------------------
-- 2. profiles.subscription_plan_id
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists subscription_plan_id uuid references public.subscription_plans(id) on delete set null;

create index if not exists idx_profiles_subscription_plan on public.profiles(subscription_plan_id);

-- Backfill: assign default plan per role
update public.profiles p
set subscription_plan_id = sp.id
from public.subscription_plans sp
where p.subscription_plan_id is null
  and (
    (p.role = 'coach' and sp.audience = 'coach' and sp.is_default)
    or (p.role in ('trainee', 'manager', 'admin') and sp.audience = 'trainee' and sp.is_default)
  );

-- ---------------------------------------------------------------------------
-- 3. Resolve effective plan for a profile
-- ---------------------------------------------------------------------------
create or replace function public.effective_subscription_plan(pid uuid)
returns public.subscription_plans
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  prof public.profiles;
  plan public.subscription_plans;
  aud text;
begin
  select * into prof from public.profiles where id = pid;
  if prof.id is null then
    return null;
  end if;

  aud := case when prof.role = 'coach' then 'coach' else 'trainee' end;

  if prof.subscription_plan_id is not null then
    select * into plan from public.subscription_plans
    where id = prof.subscription_plan_id and active = true;
    if plan.id is not null and plan.audience = aud then
      return plan;
    end if;
  end if;

  select * into plan from public.subscription_plans
  where audience = aud and is_default and active
  order by sort_order
  limit 1;

  return plan;
end;
$$;

revoke all on function public.effective_subscription_plan(uuid) from public;
grant execute on function public.effective_subscription_plan(uuid) to authenticated, service_role;

-- Coach upload limits + current usage (ingest enforcement)
create or replace function public.get_coach_ingest_limits(p_library_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  prof public.profiles;
  plan public.subscription_plans;
  lim jsonb;
  fallback jsonb;
  doc_count int := 0;
  chunk_count int := 0;
  lib_count int := 0;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into prof from public.profiles where id = uid;
  if prof.role <> 'coach' then
    raise exception 'Coach only';
  end if;

  plan := public.effective_subscription_plan(uid);
  lim := coalesce(plan.limits, '{}'::jsonb);

  select coalesce(value, '{}'::jsonb) into fallback
  from public.app_settings where key = 'limits' limit 1;

  lim := lim
    || jsonb_build_object(
      'max_upload_mb', coalesce((lim->>'max_upload_mb')::int, (fallback->>'max_upload_mb')::int, 25),
      'max_documents_per_library', coalesce((lim->>'max_documents_per_library')::int, (fallback->>'max_documents_per_library')::int, 50),
      'max_chunks_per_library', coalesce((lim->>'max_chunks_per_library')::int, (fallback->>'max_chunks_per_library')::int, 5000),
      'max_libraries', coalesce((lim->>'max_libraries')::int, 999)
    );

  select count(*)::int into lib_count from public.knowledge_libraries where owner_id = uid;

  if p_library_id is not null then
    select count(*)::int into doc_count
    from public.knowledge_documents where library_id = p_library_id;
    select count(*)::int into chunk_count
    from public.knowledge_chunks where library_id = p_library_id;
  end if;

  return jsonb_build_object(
    'plan_id', plan.id,
    'plan_slug', plan.slug,
    'plan_display_name', plan.display_name,
    'limits', lim,
    'usage', jsonb_build_object(
      'libraries', lib_count,
      'library_documents', doc_count,
      'library_chunks', chunk_count
    )
  );
end;
$$;

grant execute on function public.get_coach_ingest_limits(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Admin RPCs
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_user_plan(target_profile_id uuid, new_plan_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  prof public.profiles;
  plan public.subscription_plans;
  aud text;
begin
  if not public.is_admin() then
    raise exception 'Admin only';
  end if;

  select * into prof from public.profiles where id = target_profile_id;
  if prof.id is null then
    raise exception 'Profile not found';
  end if;

  aud := case when prof.role = 'coach' then 'coach' else 'trainee' end;

  if new_plan_id is null then
    update public.profiles set subscription_plan_id = null where id = target_profile_id
    returning * into prof;
    return prof;
  end if;

  select * into plan from public.subscription_plans where id = new_plan_id and active = true;
  if plan.id is null then
    raise exception 'Plan not found';
  end if;
  if plan.audience <> aud then
    raise exception 'Plan audience does not match user role (use coach plans for coaches)';
  end if;

  update public.profiles set subscription_plan_id = new_plan_id where id = target_profile_id
  returning * into prof;
  return prof;
end;
$$;

grant execute on function public.admin_set_user_plan(uuid, uuid) to authenticated;

create or replace function public.admin_user_detail(target_profile_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  prof public.profiles;
  plan public.subscription_plans;
  conv_count int := 0;
  tok_in bigint := 0;
  tok_out bigint := 0;
  lib_count int := 0;
  doc_count int := 0;
  chunk_count int := 0;
begin
  if not public.is_admin() then
    raise exception 'Admin only';
  end if;

  select * into prof from public.profiles where id = target_profile_id;
  if prof.id is null then
    raise exception 'Profile not found';
  end if;

  plan := public.effective_subscription_plan(target_profile_id);

  select count(*)::int,
    coalesce(sum(tokens_input), 0),
    coalesce(sum(tokens_output), 0)
  into conv_count, tok_in, tok_out
  from public.conversations where user_id = target_profile_id;

  if prof.role = 'coach' then
    select count(*)::int into lib_count from public.knowledge_libraries where owner_id = target_profile_id;
    select count(*)::int into doc_count
    from public.knowledge_documents d
    join public.knowledge_libraries l on l.id = d.library_id
    where l.owner_id = target_profile_id;
    select count(*)::int into chunk_count
    from public.knowledge_chunks c
    join public.knowledge_libraries l on l.id = c.library_id
    where l.owner_id = target_profile_id;
  end if;

  return jsonb_build_object(
    'profile', jsonb_build_object(
      'id', prof.id,
      'email', prof.email,
      'full_name', prof.full_name,
      'role', prof.role,
      'industry', prof.industry,
      'practice_pack', prof.practice_pack,
      'xp', prof.xp,
      'created_at', prof.created_at,
      'subscription_plan_id', prof.subscription_plan_id
    ),
    'plan', case when plan.id is null then null else jsonb_build_object(
      'id', plan.id,
      'slug', plan.slug,
      'display_name', plan.display_name,
      'audience', plan.audience,
      'limits', plan.limits
    ) end,
    'stats', jsonb_build_object(
      'conversations', conv_count,
      'tokens_input', tok_in,
      'tokens_output', tok_out,
      'libraries', lib_count,
      'documents', doc_count,
      'chunks', chunk_count
    )
  );
end;
$$;

grant execute on function public.admin_user_detail(uuid) to authenticated;