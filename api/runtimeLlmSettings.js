/**
 * Load chat/embedding model ids from Supabase (admin portal = source of truth).
 * .env is used only when the DB/RPC is unavailable or a field is missing.
 * Never writes back to the DB — restarting the server does not overwrite admin choices.
 */
import { createClient } from "@supabase/supabase-js";

let cache = { at: 0, data: null };
const CACHE_MS = 30_000;

export async function getRuntimeLlmSettings(env = process.env) {
  const now = Date.now();
  if (cache.data && now - cache.at < CACHE_MS) return cache.data;

  const fallback = {
    provider: (env.LLM_PROVIDER || "gemini").toLowerCase(),
    chat_model: env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    embedding_model: env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001",
  };

  const url = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    cache = { at: now, data: fallback };
    return fallback;
  }

  try {
    const supabase = createClient(url, key);
    const { data, error } = await supabase.rpc("get_runtime_llm_settings");
    if (error || !data) {
      cache = { at: now, data: fallback };
      return fallback;
    }
    const row = typeof data === "object" ? data : {};
    const merged = {
      provider: row.provider || fallback.provider,
      chat_model: row.chat_model || fallback.chat_model,
      embedding_model: row.embedding_model || fallback.embedding_model,
    };
    cache = { at: now, data: merged };
    return merged;
  } catch {
    cache = { at: now, data: fallback };
    return fallback;
  }
}

export function clearRuntimeLlmSettingsCache() {
  cache = { at: 0, data: null };
}