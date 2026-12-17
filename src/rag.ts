import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as browserSupabase } from "./supabaseClient";
import type { ChatMessage } from "./types/domain";

const MAX_RAG_CTX_CHARS = 6000;

const EMBED_MIN_INTERVAL_MS = 700;
let lastEmbedStartedAt = 0;

function isEmbedRateLimited(message: string): boolean {
  return /quota|rate.?limit|embed_content|too many requests|retry in/i.test(message);
}

function retryDelayMs(message: string): number {
  const m = message.match(/retry in\s+([\d.]+)\s*s/i);
  if (m) return Math.min(Math.ceil(parseFloat(m[1]) * 1000) + 500, 90_000);
  return 35_000;
}

export type EmbeddingLogContext = {
  purpose?: "ingest" | "rag_query";
  library_id?: string | null;
  conversation_id?: string | null;
};

/** Call local / Vercel API — returns 768 floats (default model gemini-embedding-001). */
export async function fetchEmbedding(
  text: string,
  attempt = 0,
  log?: EmbeddingLogContext
): Promise<number[]> {
  const now = Date.now();
  const wait = EMBED_MIN_INTERVAL_MS - (now - lastEmbedStartedAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastEmbedStartedAt = Date.now();

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const { data: { session } } = await browserSupabase.auth.getSession();
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

  const res = await fetch("/api/embeddings", {
    method: "POST",
    headers,
    body: JSON.stringify({
      text,
      purpose: log?.purpose,
      library_id: log?.library_id ?? undefined,
      conversation_id: log?.conversation_id ?? undefined,
    }),
  });
  const raw = await res.text();
  let data: { embedding?: number[]; error?: string } = {};
  try {
    data = raw ? (JSON.parse(raw) as typeof data) : {};
  } catch {
    throw new Error(raw.slice(0, 200) || `Embeddings API invalid JSON (${res.status})`);
  }
  const errMsg = data.error || (res.ok ? "" : `Embeddings failed (${res.status})`);
  if (!res.ok) {
    if (attempt < 2 && isEmbedRateLimited(errMsg)) {
      await new Promise((r) => setTimeout(r, retryDelayMs(errMsg)));
      return fetchEmbedding(text, attempt + 1, log);
    }
    throw new Error(errMsg);
  }
  if (!data.embedding?.length) throw new Error("Embeddings API returned no vector.");
  return data.embedding;
}

/**
 * Live-chat block: when a coach library is selected, retrieved material should
 * drive how the AI *client* behaves (e.g. goofy, pushy, joke-heavy) so the
 * trainee can practice that scenario. With no library selected, this is unused
 * and the original persona prompt runs unchanged.
 */
export function formatRagContextBlock(matches: { content: string; similarity?: number }[]): string {
  if (!matches.length) return "";
  const parts = matches.map((m, i) => {
    const tag = m.similarity != null ? `[${i + 1}] (score ${m.similarity.toFixed(3)})\n` : `[${i + 1}]\n`;
    return tag + m.content.trim();
  });
  let block = parts.join("\n\n---\n\n");
  if (block.length > MAX_RAG_CTX_CHARS) {
    block = block.slice(0, MAX_RAG_CTX_CHARS) + "\n… (truncated)";
  }
  return `COACH PRACTICE SCENARIO (selected library — this overrides generic client tone when they conflict):
You are still the client/interviewer in this roleplay (keep the assigned name, deal context, and aim/setting). Use the material below as your behavior brief for how you act and speak.
- If the material describes a goofy, joking, difficult, skeptical, or otherwise distinctive client, BE that client: match the personality, humor, quirks, pacing, and pushback.
- If the material is written as advice for the agent ("how to handle X"), invert it: act as the X client that advice is about, so the trainee can practice.
- Stay in character in natural dialogue — do not recite the playbook, coach the agent, or break role.
- Prefer this scenario behavior over a bland default client voice.

${block}

`;
}

/** Extra turn snippets when a sticky session brief is already applied. */
export function formatRagTurnSupplement(matches: { content: string; similarity?: number }[]): string {
  if (!matches.length) return "";
  const parts = matches.map((m, i) => {
    const tag = m.similarity != null ? `[${i + 1}] (score ${m.similarity.toFixed(3)})\n` : `[${i + 1}]\n`;
    return tag + m.content.trim();
  });
  let block = parts.join("\n\n---\n\n");
  const max = Math.floor(MAX_RAG_CTX_CHARS / 2);
  if (block.length > max) {
    block = block.slice(0, max) + "\n… (truncated)";
  }
  return `ADDITIONAL SCENARIO DETAIL for this turn (same rules — stay in the practice-client character):\n\n${block}\n\n`;
}

/** Retrieval query aimed at surfacing client personality / scenario behavior. */
export function buildLiveChatRagQuery(opts: {
  userText?: string | null;
  clientName?: string | null;
  clientGrade?: string | null;
  aim?: string | null;
  setting?: string | null;
  forSessionStart?: boolean;
}): string {
  const parts = [
    "Coach library practice scenario for live roleplay.",
    "Client personality, tone, humor, quirks, objections, and how they should behave and speak.",
    opts.forSessionStart
      ? "Prioritize material that defines the type of client or situation the trainee should practice against."
      : null,
    opts.clientName ? `Client name: ${opts.clientName}.` : null,
    opts.clientGrade ? `Difficulty: ${opts.clientGrade}.` : null,
    opts.aim ? `Aim: ${opts.aim}.` : null,
    opts.setting ? `Setting: ${opts.setting}.` : null,
    opts.userText?.trim() ? `Latest trainee message:\n${opts.userText.trim()}` : null,
  ].filter(Boolean);
  return parts.join("\n");
}

/** Coach playbook snippets for post-session analysis (not for in-character client speech). */
export function formatRagCoachAnalysisBlock(
  matches: { content: string; similarity?: number; documentTitle?: string | null }[]
): string {
  if (!matches.length) return "";
  const parts = matches.map((m, i) => {
    const src = m.documentTitle ? ` — from "${m.documentTitle}"` : "";
    const tag = m.similarity != null
      ? `[${i + 1}]${src} (score ${m.similarity.toFixed(3)})\n`
      : `[${i + 1}]${src}\n`;
    return tag + m.content.trim();
  });
  let block = parts.join("\n\n---\n\n");
  if (block.length > MAX_RAG_CTX_CHARS) {
    block = block.slice(0, MAX_RAG_CTX_CHARS) + "\n… (truncated)";
  }
  return `COACH PLAYBOOK (from the trainee's enrolled coach library). Ground your coaching in this material when it applies. Prefer the coach's methods over generic tips when they conflict. Do not invent policies or frameworks that are not supported by the playbook or the transcript.

${block}

`;
}

export type RetrievedRow = { id: string; content: string; similarity?: number; documentTitle?: string | null };

/** Attach source document titles to retrieved chunks (for related-topic UI). */
export async function attachDocumentTitles(
  supabase: SupabaseClient,
  matches: RetrievedRow[]
): Promise<RetrievedRow[]> {
  if (!matches.length) return matches;
  const ids = matches.map((m) => m.id);
  const { data, error } = await supabase
    .from("knowledge_chunks")
    .select("id, document_id, knowledge_documents(title)")
    .in("id", ids);
  if (error || !data?.length) {
    if (error) console.warn("attachDocumentTitles:", error.message);
    return matches;
  }
  const titleByChunk = new Map<string, string>();
  for (const row of data as {
    id: string;
    knowledge_documents?: { title?: string } | { title?: string }[] | null;
  }[]) {
    const doc = Array.isArray(row.knowledge_documents)
      ? row.knowledge_documents[0]
      : row.knowledge_documents;
    if (doc?.title) titleByChunk.set(row.id, doc.title);
  }
  return matches.map((m) => ({
    ...m,
    documentTitle: titleByChunk.get(m.id) || m.documentTitle || null,
  }));
}

export function userMessageForRagQuery(displayUserMessage: string): string {
  return `${displayUserMessage}\n\n[Retrieval query for knowledge base — consider whether reference snippets above are relevant.]`;
}

export async function retrieveRagChunks(
  supabase: SupabaseClient,
  libraryId: string,
  query: string,
  matchCount = 8,
  log?: { conversation_id?: string | null }
): Promise<RetrievedRow[]> {
  const embedding = await fetchEmbedding(query, 0, {
    purpose: "rag_query",
    library_id: libraryId,
    conversation_id: log?.conversation_id ?? null,
  });
  const vecStr = `[${embedding.join(",")}]`;
  const { data, error } = await supabase.rpc("match_knowledge_chunks", {
    p_library_id: libraryId,
    p_query_embedding: vecStr,
    p_match_count: matchCount,
  } as never);
  if (error) {
    console.warn("match_knowledge_chunks:", error.message);
    return [];
  }
  const rows = (data || []) as { id: string; content: string; similarity?: number }[];
  return rows.map((r) => ({
    id: r.id,
    content: r.content,
    similarity: r.similarity,
  }));
}

/**
 * Library to use for post-session coach analysis.
 * Enrollment is enough — the practice-session picker is optional (live chat only).
 * Prefers `preferredId` when it is still enrolled; otherwise the first enrolled library.
 */
export function resolveCoachAnalysisLibraryId(
  enrolled: { id: string }[],
  preferredId?: string | null
): string | null {
  if (!enrolled.length) return null;
  if (preferredId && enrolled.some((l) => l.id === preferredId)) return preferredId;
  return enrolled[0]?.id ?? null;
}

/**
 * True when the signed-in user has a non-expired enrollment in this library.
 * Coach analysis / playbook RAG must not run without this.
 */
export async function isEnrolledInLibrary(
  supabase: SupabaseClient,
  libraryId: string,
  profileId: string
): Promise<boolean> {
  if (!libraryId || !profileId) return false;
  const { data, error } = await supabase
    .from("library_enrollments")
    .select("library_id, expires_at")
    .eq("library_id", libraryId)
    .eq("profile_id", profileId)
    .maybeSingle();
  if (error || !data) {
    if (error) console.warn("isEnrolledInLibrary:", error.message);
    return false;
  }
  const expires = data.expires_at ? new Date(String(data.expires_at)).getTime() : null;
  if (expires != null && !Number.isNaN(expires) && expires <= Date.now()) return false;
  return true;
}

/** Retrieve + attach document titles for post-session coach analysis (enrollment required). */
export async function retrieveCoachPlaybookForDebrief(
  supabase: SupabaseClient,
  libraryId: string,
  query: string,
  matchCount = 10,
  opts?: { profileId?: string | null; conversation_id?: string | null }
): Promise<RetrievedRow[]> {
  if (opts?.profileId) {
    const ok = await isEnrolledInLibrary(supabase, libraryId, opts.profileId);
    if (!ok) {
      console.warn("retrieveCoachPlaybookForDebrief: not enrolled in library", libraryId);
      return [];
    }
  }
  const matches = await retrieveRagChunks(supabase, libraryId, query, matchCount, {
    conversation_id: opts?.conversation_id ?? null,
  });
  return attachDocumentTitles(supabase, matches);
}

export async function logConversationRetrievals(
  supabase: SupabaseClient,
  conversationId: string,
  queryText: string,
  matches: RetrievedRow[]
): Promise<void> {
  if (!matches.length) return;
  const payload = matches.map((m, rank) => ({
    conversation_id: conversationId,
    chunk_id: m.id,
    rank: rank + 1,
    score: m.similarity ?? null,
    query_text: queryText.slice(0, 2000),
  }));
  const { error } = await supabase.from("conversation_retrievals").insert(payload);
  if (error) console.warn("conversation_retrievals insert:", error.message);
}
