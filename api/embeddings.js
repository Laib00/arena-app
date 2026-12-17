/**
 * POST /api/embeddings — single text → embedding vector (Gemini, 768 dims).
 * Body: { text, purpose?: "ingest"|"rag_query", library_id?, conversation_id? }
 * Logs usage to embedding_usage_events when SUPABASE_SERVICE_ROLE_KEY is set.
 */
import { getRuntimeLlmSettings } from "./runtimeLlmSettings.js";
import { outboundFetch } from "./outboundFetch.js";
import {
  embeddingTokensFromGemini,
  logEmbeddingUsageEvent,
  resolveUserIdFromBearer,
} from "./logEmbeddingUsage.js";

function normalizePurpose(raw) {
  if (raw === "ingest" || raw === "rag_query") return raw;
  return "other";
}

function shouldSkipUsageLog(text, purpose) {
  const t = String(text || "").trim().toLowerCase();
  if (t === "ping" || t === "health") return true;
  if (purpose === "other" && t.length < 8) return true;
  return false;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "Server is missing GEMINI_API_KEY." });
  }

  const body = req.body || {};
  const text = typeof body.text === "string" ? body.text : "";
  if (!text.trim()) {
    return res.status(400).json({ error: "Request must include non-empty 'text'." });
  }

  const purpose = normalizePurpose(body.purpose);
  const libraryId = typeof body.library_id === "string" ? body.library_id : null;
  const conversationId = typeof body.conversation_id === "string" ? body.conversation_id : null;
  const authHeader = req.headers?.authorization || req.headers?.Authorization;

  const runtime = await getRuntimeLlmSettings(process.env);
  const model =
    runtime.embedding_model || process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent`;
  const textForApi = text.slice(0, 20000);

  try {
    const r = await outboundFetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        content: { parts: [{ text: textForApi }] },
        outputDimensionality: 768,
      }),
    });

    const data = await r.json();
    if (!r.ok) {
      const msg = data?.error?.message || `Embedding API error (${r.status})`;
      return res.status(r.status >= 400 && r.status < 600 ? r.status : 500).json({ error: msg });
    }

    const values = data?.embedding?.values;
    if (!Array.isArray(values) || values.length === 0) {
      return res.status(500).json({ error: "No embedding values in response." });
    }

    const tokens = embeddingTokensFromGemini(data, textForApi);
    if (!shouldSkipUsageLog(text, purpose)) {
      const profileId = await resolveUserIdFromBearer(authHeader, process.env);
      void logEmbeddingUsageEvent(
        {
          profile_id: profileId,
          library_id: libraryId,
          conversation_id: conversationId,
          purpose,
          model_id: model,
          tokens,
          char_count: textForApi.length,
        },
        process.env
      );
    }

    return res.status(200).json({
      embedding: values,
      dimensions: values.length,
      usage: { input_tokens: tokens },
      model,
    });
  } catch (e) {
    return res.status(500).json({ error: e.message || "Embedding request failed" });
  }
}