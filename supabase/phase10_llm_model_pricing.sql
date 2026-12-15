-- Editable USD rates per 1M tokens (admin → Models). Used for Usage cost estimates.
-- Run once in Supabase SQL Editor.

alter table public.llm_models
  add column if not exists price_usd_per_million_input numeric,
  add column if not exists price_usd_per_million_output numeric;

comment on column public.llm_models.price_usd_per_million_input is 'USD per 1M input tokens (list price; edit in admin).';
comment on column public.llm_models.price_usd_per_million_output is 'USD per 1M output tokens; 0 for embedding-only billing.';

-- Example defaults — replace with your provider list prices.
update public.llm_models
set
  price_usd_per_million_input = 0.10,
  price_usd_per_million_output = 0.40,
  updated_at = now()
where purpose in ('chat', 'debrief')
  and price_usd_per_million_input is null;

update public.llm_models
set
  price_usd_per_million_input = 0.025,
  price_usd_per_million_output = 0,
  updated_at = now()
where purpose = 'embedding'
  and price_usd_per_million_input is null;