import type { SupabaseClient } from "@supabase/supabase-js";

type IngestLimitsRpc = {
  plan_display_name?: string;
  limits?: {
    max_upload_mb?: number;
    max_documents_per_library?: number;
    max_chunks_per_library?: number;
  };
  usage?: {
    library_documents?: number;
    library_chunks?: number;
  };
};

/** Same rules as server coach ingest — coach plan tier (not the old Platform limits UI). */
export async function checkCoachIngestAllowed(
  supabase: SupabaseClient,
  libraryId: string,
  opts: { fileBytes?: number; newChunkCount: number }
): Promise<{ ok: true; planName?: string } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc("get_coach_ingest_limits", { p_library_id: libraryId });
  if (error) return { ok: false, error: error.message };

  const row = data as IngestLimitsRpc | null;
  const lim = row?.limits || {};
  const usage = row?.usage || {};
  const planName = row?.plan_display_name || "coach plan";

  const maxMb = Number(lim.max_upload_mb) || 25;
  const maxDocs = Number(lim.max_documents_per_library) || 50;
  const maxChunks = Number(lim.max_chunks_per_library) || 5000;

  const fileBytes = opts.fileBytes ?? 0;
  if (fileBytes > 0 && fileBytes > maxMb * 1024 * 1024) {
    return {
      ok: false,
      error: `File exceeds your ${planName} limit (${maxMb} MB per file). Upgrade the coach's plan in Admin → Users.`,
    };
  }

  const docCount = Number(usage.library_documents) || 0;
  if (docCount >= maxDocs) {
    return {
      ok: false,
      error: `This library already has ${docCount} document(s). Your ${planName} allows ${maxDocs}. Upgrade in Admin → Users.`,
    };
  }

  const chunkCount = Number(usage.library_chunks) || 0;
  if (chunkCount + opts.newChunkCount > maxChunks) {
    return {
      ok: false,
      error: `This would exceed the chunk limit (${maxChunks}) for this library on ${planName}.`,
    };
  }

  return { ok: true, planName };
}