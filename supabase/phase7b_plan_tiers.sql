-- Phase 7b — Standardize plan names to Tier 1 / 2 / 3 (run if you already ran phase7 with old names)
-- Safe to re-run: uses slug checks.

-- Deactivate legacy slugs (keep rows for FK history)
update public.subscription_plans
set active = false, updated_at = now()
where slug in ('trainee-standard', 'trainee-plus', 'coach-starter', 'coach-growth');

-- Trainee tiers
insert into public.subscription_plans (slug, display_name, audience, limits, is_default, sort_order, notes)
select 'trainee-tier-1', 'Tier 1', 'trainee', '{}'::jsonb, true, 1,
  'Default trainee tier — rename display_name in Table Editor when product names are final.'
where not exists (select 1 from public.subscription_plans where slug = 'trainee-tier-1');

insert into public.subscription_plans (slug, display_name, audience, limits, is_default, sort_order, notes)
select 'trainee-tier-2', 'Tier 2', 'trainee', '{}'::jsonb, false, 2, null
where not exists (select 1 from public.subscription_plans where slug = 'trainee-tier-2');

insert into public.subscription_plans (slug, display_name, audience, limits, is_default, sort_order, notes)
select 'trainee-tier-3', 'Tier 3', 'trainee', '{}'::jsonb, false, 3, null
where not exists (select 1 from public.subscription_plans where slug = 'trainee-tier-3');

-- Coach tiers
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

-- One default per audience
update public.subscription_plans set is_default = false, updated_at = now()
where audience = 'trainee' and slug like 'trainee-tier-%' and slug <> 'trainee-tier-1';

update public.subscription_plans set is_default = true, updated_at = now()
where slug = 'trainee-tier-1';

update public.subscription_plans set is_default = false, updated_at = now()
where audience = 'coach' and slug like 'coach-tier-%' and slug <> 'coach-tier-1';

update public.subscription_plans set is_default = true, updated_at = now()
where slug = 'coach-tier-1';

-- Move users off inactive plans → tier 1 for their role
update public.profiles p
set subscription_plan_id = sp_new.id
from public.subscription_plans sp_old,
     public.subscription_plans sp_new
where p.subscription_plan_id = sp_old.id
  and sp_old.active = false
  and sp_new.slug = case when p.role = 'coach' then 'coach-tier-1' else 'trainee-tier-1' end;

update public.profiles p
set subscription_plan_id = sp.id
from public.subscription_plans sp
where p.subscription_plan_id is null
  and (
    (p.role = 'coach' and sp.slug = 'coach-tier-1')
    or (p.role <> 'coach' and sp.slug = 'trainee-tier-1')
  );