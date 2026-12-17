/**
 * GET /api/llm-env — non-secret LLM hints from server .env for the admin portal.
 * Never returns API keys. Used so admins can optionally "Apply" env models into the DB.
 *
 * POST /api/llm-env  { action: "clear-cache" } — drop runtime settings cache after portal edits.
 */
import { clearRuntimeLlmSettingsCache, getRuntimeLlmSettings } from "./runtimeLlmSettings.js";

function envHints(env = process.env) {
  return {
    provider: (env.LLM_PROVIDER || "gemini").toLowerCase(),
    chat_model: env.GEMINI_MODEL || null,
    embedding_model: env.GEMINI_EMBEDDING_MODEL || null,
    has_gemini_key: Boolean(env.GEMINI_API_KEY),
    has_groq_key: Boolean(env.GROQ_API_KEY),
    has_deepseek_key: Boolean(env.DEEPSEEK_API_KEY),
    has_kimi_key: Boolean(env.KIMI_API_KEY),
    max_output_tokens: (() => {
      const n = Number(env.GEMINI_MAX_OUTPUT_TOKENS);
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
    })(),
  };
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    const hints = envHints(process.env);
    let runtime = null;
    try {
      runtime = await getRuntimeLlmSettings(process.env);
    } catch {
      runtime = null;
    }
    return res.status(200).json({
      env: hints,
      runtime,
      note: "Admin portal defaults in the database are the source of truth. .env keys unlock APIs; .env model names are suggestions only until applied.",
    });
  }

  if (req.method === "POST") {
    const body = req.body || {};
    if (body.action === "clear-cache") {
      clearRuntimeLlmSettingsCache();
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: "Unknown action." });
  }

  return res.status(405).json({ error: "Method not allowed" });
}
