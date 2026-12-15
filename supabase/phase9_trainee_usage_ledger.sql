-- Trainee monthly caps: count session *starts* and tokens in a ledger (deleting a chat does not refund quota).
-- Run once in Supabase SQL Editor after phase8_trainee_limits.sql.

create table if not exists public.trainee_plan_usage_monthly (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  usage_month date not null,
  sessions_started int not null default 0,
  tokens_in_out bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (profile_id, usage_month)
);

create index if not exists idx_trainee_plan_usage_month on public.trainee_plan_usage_monthly(usage_month);

alter table public.trainee_plan_usage_monthly enable row level security;

drop policy if exists "trainee read own usage ledger" on public.trainee_plan_usage_monthly;
create policy "trainee read own usage ledger"
  on public.trainee_plan_usage_monthly for select
  to authenticated
  using (profile_id = auth.uid());

drop policy if exists "admin read usage ledger" on public.trainee_plan_usage_monthly;
create policy "admin read usage ledger"
  on public.trainee_plan_usage_monthly for select
  to authenticated
  using (public.is_admin());

-- Backfill current month from existing conversations (one-time).
insert into public.trainee_plan_usage_monthly (profile_id, usage_month, sessions_started, tokens_in_out)
select
  c.user_id,
  (date_trunc('month', c.started_at at time zone 'utc'))::date,
  count(*)::int,
  coalesce(sum(coalesce(c.tokens_input, 0) + coalesce(c.tokens_output, 0)), 0)::bigint
from public.conversations c
join public.profiles p on p.id = c.user_id and p.role = 'trainee'
where c.started_at >= date_trunc('month', timezone('utc', now()))
group by c.user_id, (date_trunc('month', c.started_at at time zone 'utc'))::date
on conflict (profile_id, usage_month) do update
set
  -- Never lower totals on re-run (e.g. after trainees deleted open chats).
  sessions_started = greatest(trainee_plan_usage_monthly.sessions_started, excluded.sessions_started),
  tokens_in_out = greatest(trainee_plan_usage_monthly.tokens_in_out, excluded.tokens_in_out),
  updated_at = now();

create or replace function public.trainee_usage_month_key(ts timestamptz default now())
returns date
language sql
immutable
as $$
  select (date_trunc('month', ts at time zone 'utc'))::date;
$$;

create or replace function public.trainee_usage_bump_session()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  prof_role text;
  m date;
begin
  select role into prof_role from public.profiles where id = new.user_id;
  if prof_role is distinct from 'trainee' then
    return new;
  end if;
  m := public.trainee_usage_month_key(coalesce(new.started_at, now()));
  insert into public.trainee_plan_usage_monthly (profile_id, usage_month, sessions_started)
  values (new.user_id, m, 1)
  on conflict (profile_id, usage_month) do update
  set sessions_started = trainee_plan_usage_monthly.sessions_started + 1,
      updated_at = now();
  return new;
end;
$$;

create or replace function public.trainee_usage_bump_tokens()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  prof_role text;
  m date;
  delta bigint;
begin
  if coalesce(old.tokens_input, 0) = coalesce(new.tokens_input, 0)
     and coalesce(old.tokens_output, 0) = coalesce(new.tokens_output, 0) then
    return new;
  end if;
  select role into prof_role from public.profiles where id = new.user_id;
  if prof_role is distinct from 'trainee' then
    return new;
  end if;
  delta :=
    (coalesce(new.tokens_input, 0) - coalesce(old.tokens_input, 0))
    + (coalesce(new.tokens_output, 0) - coalesce(old.tokens_output, 0));
  if delta <= 0 then
    return new;
  end if;
  m := public.trainee_usage_month_key(coalesce(new.started_at, now()));
  insert into public.trainee_plan_usage_monthly (profile_id, usage_month, tokens_in_out)
  values (new.user_id, m, delta)
  on conflict (profile_id, usage_month) do update
  set tokens_in_out = trainee_plan_usage_monthly.tokens_in_out + delta,
      updated_at = now();
  return new;
end;
$$;

drop trigger if exists trainee_usage_session_start on public.conversations;
create trigger trainee_usage_session_start
  after insert on public.conversations
  for each row
  execute function public.trainee_usage_bump_session();

drop trigger if exists trainee_usage_tokens_delta on public.conversations;
create trigger trainee_usage_tokens_delta
  after update of tokens_input, tokens_output on public.conversations
  for each row
  execute function public.trainee_usage_bump_tokens();

-- Use ledger in cap checks (not live conversation row count).
create or replace function public.get_trainee_usage_status(p_check text default 'message')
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
  max_conv int;
  max_tok bigint;
  conv_month int := 0;
  tok_month bigint := 0;
  m date;
  allowed boolean := true;
  reason text := null;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into prof from public.profiles where id = uid;
  if prof.id is null then
    raise exception 'Profile not found';
  end if;

  if prof.role in ('coach', 'admin', 'manager') then
    return jsonb_build_object(
      'enforced', false,
      'allowed', true,
      'plan_display_name', null,
      'limits', '{}'::jsonb,
      'usage', jsonb_build_object('conversations_this_month', 0, 'tokens_this_month', 0)
    );
  end if;

  plan := public.effective_subscription_plan(uid);
  lim := coalesce(plan.limits, '{}'::jsonb);
  max_conv := coalesce(nullif((lim->>'max_conversations_per_month')::int, 0), 15);
  max_tok := coalesce(nullif((lim->>'max_tokens_per_month')::bigint, 0), 80000);

  m := public.trainee_usage_month_key(now());

  select coalesce(sessions_started, 0), coalesce(tokens_in_out, 0)
  into conv_month, tok_month
  from public.trainee_plan_usage_monthly
  where profile_id = uid and usage_month = m;

  conv_month := coalesce(conv_month, 0);
  tok_month := coalesce(tok_month, 0);

  if p_check = 'new_session' and conv_month >= max_conv then
    allowed := false;
    reason := format(
      'You have started %s practice session(s) this month. Your %s plan allows %s. Contact your admin to upgrade.',
      conv_month, coalesce(plan.display_name, 'trainee'), max_conv
    );
  elsif p_check in ('message', 'new_session') and tok_month >= max_tok then
    allowed := false;
    reason := format(
      'You have used about %s AI tokens this month. Your %s plan allows %s. Contact your admin to upgrade.',
      tok_month, coalesce(plan.display_name, 'trainee'), max_tok
    );
  end if;

  return jsonb_build_object(
    'enforced', true,
    'allowed', allowed,
    'block_reason', reason,
    'plan_id', plan.id,
    'plan_display_name', plan.display_name,
    'limits', jsonb_build_object(
      'max_conversations_per_month', max_conv,
      'max_tokens_per_month', max_tok
    ),
    'usage', jsonb_build_object(
      'conversations_this_month', conv_month,
      'tokens_this_month', tok_month
    )
  );
end;
$$;

revoke all on function public.get_trainee_usage_status(text) from public;
grant execute on function public.get_trainee_usage_status(text) to authenticated, service_role;