-- Generation defaults editable in Admin → Models (stored on app_settings.key = 'llm').

update public.app_settings
set value = value || jsonb_build_object('max_output_tokens', 1000),
    updated_at = now()
where key = 'llm'
  and not (coalesce(value, '{}'::jsonb) ? 'max_output_tokens');

create or replace function public.get_runtime_llm_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  llm_cfg jsonb;
  provider text;
  chat_model text;
  embed_model text;
  max_out int;
begin
  select coalesce(value, '{}'::jsonb)
  into llm_cfg
  from public.app_settings
  where key = 'llm'
  limit 1;

  provider := coalesce(llm_cfg->>'provider', 'gemini');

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

  begin
    max_out := (llm_cfg->>'max_output_tokens')::int;
  exception
    when others then
      max_out := null;
  end;

  if max_out is null or max_out < 1 then
    max_out := 1000;
  elsif max_out > 8192 then
    max_out := 8192;
  end if;

  return jsonb_build_object(
    'provider', provider,
    'chat_model', chat_model,
    'embedding_model', embed_model,
    'max_output_tokens', max_out
  );
end;
$$;

grant execute on function public.get_runtime_llm_settings() to anon, authenticated, service_role;