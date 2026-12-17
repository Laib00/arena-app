-- Phase 14 — Coach signup approval + login history for admin
-- Run once after phase13_support_chat.sql.

-- ---------------------------------------------------------------------------
-- 1. Coach approval on profiles
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists coach_approval_status text
    check (
      coach_approval_status is null
      or coach_approval_status in ('pending', 'approved', 'rejected')
    ),
  add column if not exists coach_approved_at timestamptz,
  add column if not exists coach_approved_by uuid references public.profiles(id) on delete set null;

comment on column public.profiles.coach_approval_status is
  'Coaches only: pending until admin approves; trainees leave null.';

-- Existing coaches stay approved (no lockout after migration).
update public.profiles
set coach_approval_status = 'approved',
    coach_approved_at = coalesce(coach_approved_at, now())
where role = 'coach'
  and coach_approval_status is null;

-- ---------------------------------------------------------------------------
-- 2. Login events (app-recorded sign-ins)
-- ---------------------------------------------------------------------------
create table if not exists public.login_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  logged_in_at timestamptz not null default now(),
  source text not null default 'app' check (source in ('app', 'admin')),
  user_agent text
);

create index if not exists idx_login_events_user_time
  on public.login_events (user_id, logged_in_at desc);

alter table public.login_events enable row level security;

drop policy if exists "login_events insert own" on public.login_events;
create policy "login_events insert own"
  on public.login_events for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "login_events admin read" on public.login_events;
create policy "login_events admin read"
  on public.login_events for select
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- 3. New coach signups → pending (update auth trigger helpers)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger as $$
declare
  user_role text;
  pack text;
  approval text;
begin
  user_role := case
    when lower(trim(coalesce(new.raw_user_meta_data->>'account_type', ''))) = 'coach' then 'coach'
    else 'trainee'
  end;

  pack := case
    when user_role = 'coach' then 'property'
    when coalesce(new.raw_user_meta_data->>'practice_pack', 'property') = 'education' then 'education'
    else 'property'
  end;

  approval := case when user_role = 'coach' then 'pending' else null end;

  insert into public.profiles (
    id, email, full_name, role, industry, practice_pack, agent_profile, coach_approval_status
  )
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    user_role,
    coalesce(new.raw_user_meta_data->>'industry', 'Property'),
    pack,
    new.raw_user_meta_data->'agent_profile',
    approval
  );
  return new;
end;
$$ language plpgsql security definer;

create or replace function public.ensure_own_profile()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  meta jsonb;
  row public.profiles;
  user_role text;
  pack text;
  approval text;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select coalesce(raw_user_meta_data, '{}'::jsonb) into meta from auth.users where id = uid;

  user_role := case
    when lower(trim(coalesce(meta->>'account_type', ''))) = 'coach' then 'coach'
    else 'trainee'
  end;

  pack := case
    when user_role = 'coach' then 'property'
    when coalesce(meta->>'practice_pack', 'property') = 'education' then 'education'
    when meta->'agent_profile'->>'studentGrade' is not null then 'education'
    else 'property'
  end;

  approval := case when user_role = 'coach' then 'pending' else null end;

  perform set_config('arena.allow_profile_role_sync', '1', true);

  insert into public.profiles (
    id, email, full_name, role, industry, practice_pack, agent_profile, coach_approval_status
  )
  values (
    uid,
    (select email from auth.users where id = uid),
    coalesce(meta->>'full_name', meta->>'name', (select email from auth.users where id = uid)),
    user_role,
    coalesce(meta->>'industry', 'Property'),
    pack,
    meta->'agent_profile',
    approval
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(public.profiles.full_name, excluded.full_name),
        role = excluded.role,
        practice_pack = case
          when excluded.role = 'coach' then 'property'
          else excluded.practice_pack
        end,
        coach_approval_status = case
          when excluded.role = 'coach'
            and public.profiles.role is distinct from 'coach'
            then 'pending'
          when excluded.role = 'coach'
            then coalesce(public.profiles.coach_approval_status, 'pending')
          else null
        end
  returning * into row;

  return row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. RPCs
-- ---------------------------------------------------------------------------
create or replace function public.log_login_event(p_user_agent text default null, p_source text default 'app')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  src text := lower(trim(coalesce(p_source, 'app')));
begin
  if uid is null then
    return;
  end if;
  if src not in ('app', 'admin') then
    src := 'app';
  end if;
  insert into public.login_events (user_id, user_agent, source)
  values (uid, left(nullif(trim(p_user_agent), ''), 500), src);
end;
$$;

grant execute on function public.log_login_event(text, text) to authenticated;

create or replace function public.admin_set_coach_approval(
  target_profile_id uuid,
  new_status text
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  prof public.profiles;
  st text := lower(trim(new_status));
begin
  if not public.is_admin() then
    raise exception 'Admin only';
  end if;
  if st not in ('pending', 'approved', 'rejected') then
    raise exception 'Invalid status';
  end if;

  select * into prof from public.profiles where id = target_profile_id;
  if prof.id is null then
    raise exception 'Profile not found';
  end if;
  if prof.role <> 'coach' then
    raise exception 'User is not a coach';
  end if;

  update public.profiles
  set
    coach_approval_status = st,
    coach_approved_at = case when st = 'approved' then now() else null end,
    coach_approved_by = case when st = 'approved' then auth.uid() else null end
  where id = target_profile_id
  returning * into prof;

  return prof;
end;
$$;

grant execute on function public.admin_set_coach_approval(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Admin user detail (extended)
-- ---------------------------------------------------------------------------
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
  auth_last timestamptz;
  app_last timestamptz;
  logins jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin only';
  end if;

  select * into prof from public.profiles where id = target_profile_id;
  if prof.id is null then
    raise exception 'Profile not found';
  end if;

  select u.last_sign_in_at into auth_last
  from auth.users u
  where u.id = target_profile_id;

  select max(logged_in_at) into app_last
  from public.login_events
  where user_id = target_profile_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'logged_in_at', e.logged_in_at,
        'source', e.source,
        'user_agent', e.user_agent
      )
      order by e.logged_in_at desc
    ),
    '[]'::jsonb
  )
  into logins
  from (
    select logged_in_at, source, user_agent
    from public.login_events
    where user_id = target_profile_id
    order by logged_in_at desc
    limit 25
  ) e;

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
      'subscription_plan_id', prof.subscription_plan_id,
      'coach_approval_status', prof.coach_approval_status,
      'coach_approved_at', prof.coach_approved_at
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
    ),
    'auth', jsonb_build_object(
      'last_sign_in_at', auth_last,
      'last_app_login_at', app_last
    ),
    'login_history', logins
  );
end;
$$;

grant execute on function public.admin_user_detail(uuid) to authenticated;