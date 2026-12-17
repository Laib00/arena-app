/**
 * Persist embedding billing units from /api/embeddings (service role insert).
 */
import { createClient } from "@supabase/supabase-js";

export function embeddingTokensFromGemini(data, text) {
  const meta = data?.usageMetadata || {};
  const prompt = Number(meta.promptTokenCount);
  if (prompt > 0) return prompt;
  const billable = Number(meta.billableCharacterCount);
  if (billable > 0) return Math.max(1, Math.ceil(billable / 4));
  const len = String(text || "").length;
  return Math.max(1, Math.ceil(len / 4));
}

export async function resolveUserIdFromBearer(authHeader, env = process.env) {
  const h = typeof authHeader === "string" ? authHeader : authHeader?.authorization;
  if (!h?.startsWith("Bearer ")) return null;
  const jwt = h.slice(7).trim();
  if (!jwt) return null;
  const url = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
  const anon = env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  try {
    const supabase = createClient(url, anon);
    const { data: { user }, error } = await supabase.auth.getUser(jwt);
    if (error || !user) return null;
    return user.id;
  } catch {
    return null;
  }
}

export async function logEmbeddingUsageEvent(opts, env = process.env) {
  const url = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return;

  const {
    profile_id,
    library_id,
    conversation_id,
    purpose,
    model_id,
    tokens,
    char_count,
  } = opts;

  if (!model_id || !tokens || tokens <= 0) return;

  try {
    const supabase = createClient(url, serviceKey);
    await supabase.from("embedding_usage_events").insert({
      profile_id: profile_id || null,
      library_id: library_id || null,
      conversation_id: conversation_id || null,
      purpose: purpose || "other",
      model_id,
      tokens,
      char_count: char_count ?? null,
    });
  } catch {
    /* non-fatal */
  }
}