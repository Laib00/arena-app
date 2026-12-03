/** Enforce coach plan limits before ingest (server-side). */

export async function assertCoachIngestAllowed(supabase, { libraryId, fileBytes, newChunkCount }) {
  const { data, error } = await supabase.rpc("get_coach_ingest_limits", { p_library_id: libraryId });
  if (error) {
    return { ok: false, error: error.message };
  }
  const lim = data?.limits || {};
  const usage = data?.usage || {};
  const maxMb = Number(lim.max_upload_mb) || 25;
  const maxDocs = Number(lim.max_documents_per_library) || 50;
  const maxChunks = Number(lim.max_chunks_per_library) || 5000;

  if (fileBytes > 0 && fileBytes > maxMb * 1024 * 1024) {
    return {
      ok: false,
      error: `File exceeds your plan limit (${maxMb} MB). Ask admin to upgrade your coach plan.`,
      plan: data?.plan_display_name,
    };
  }

  const docCount = Number(usage.library_documents) || 0;
  if (docCount >= maxDocs) {
    return {
      ok: false,
      error: `This library has reached the document limit (${maxDocs}) for your plan (${data?.plan_display_name || "coach"}).`,
    };
  }

  const chunkCount = Number(usage.library_chunks) || 0;
  if (chunkCount + newChunkCount > maxChunks) {
    return {
      ok: false,
      error: `This upload would exceed the chunk limit (${maxChunks}) for this library on your current plan.`,
    };
  }

  return { ok: true, plan: data?.plan_display_name, limits: lim };
}

/** YouTube / paste path: check doc + chunk counts before insert (no file size). */
export async function assertCoachIngestMetaAllowed(supabase, { libraryId, newChunkCount }) {
  return assertCoachIngestAllowed(supabase, { libraryId, fileBytes: 0, newChunkCount });
}