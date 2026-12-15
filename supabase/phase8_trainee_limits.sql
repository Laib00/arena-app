-- Trainee monthly caps (subscription_plans.limits JSON) + usage check RPC.
-- Run once in Supabase SQL Editor after phase7_admin_plans.sql.

-- One-time seed caps by slug (Admin → Plans edits the same subscription_plans.limits rows afterward).
-- You should have three trainee rows: trainee-tier-1, trainee-tier-2, trainee-tier-3 (from phase7).
update public.subscription_plans
set limits = '{"max_conversations_per_month":15,"max_tokens_per_month":80000}'::jsonb,
    updated_at = now()
where slug = 'trainee-tier-1' and audience = 'trainee';

update public.subscription_plans
set limits = '{"max_conversations_per_month":40,"max_tokens_per_month":250000}'::jsonb,
    updated_at = now()
where slug = 'trainee-tier-2' and audience = 'trainee';

update public.subscription_plans
set limits = '{"max_conversations_per_month":120,"max_tokens_per_month":800000}'::jsonb,
    updated_at = now()
where slug = 'trainee-tier-3' and audience = 'trainee';

-- ---------------------------------------------------------------------------
-- Optional: projects that use Standard / Plus coach-style names (not tier-1/2/3).
-- Safe to run; only updates rows that exist.
-- ---------------------------------------------------------------------------
update public.subscription_plans
set limits = '{"max_conversations_per_month":40,"max_tokens_per_month":80000}'::jsonb,
    updated_at = now()
where slug = 'trainee-standard' and audience = 'trainee';

update public.subscription_plans
set limits = '{"max_conversations_per_month":120,"max_tokens_per_month":800000}'::jsonb,
    updated_at = now()
where slug = 'trainee-plus' and audience = 'trainee';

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
  -- Every trainee tier is capped. Missing JSON keys use defaults (never unlimited).
  max_conv := coalesce(nullif((lim->>'max_conversations_per_month')::int, 0), 15);
  max_tok := coalesce(nullif((lim->>'max_tokens_per_month')::bigint, 0), 80000);

  select count(*)::int,
    coalesce(sum(coalesce(tokens_input, 0) + coalesce(tokens_output, 0)), 0)::bigint
  into conv_month, tok_month
  from public.conversations
  where user_id = uid
    and started_at >= date_trunc('month', timezone('utc', now()));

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