/** Plain-language coach limits for admin UI (no JSON). */
export type CoachLimitsForm = {
  max_libraries: number;
  max_upload_mb: number;
  max_documents_per_library: number;
  max_chunks_per_library: number;
};

export function coachLimitsFromRecord(limits: Record<string, unknown>): CoachLimitsForm {
  return {
    max_libraries: Number(limits.max_libraries) || 3,
    max_upload_mb: Number(limits.max_upload_mb) || 10,
    max_documents_per_library: Number(limits.max_documents_per_library) || 10,
    max_chunks_per_library: Number(limits.max_chunks_per_library) || 2000,
  };
}

export function coachLimitsToRecord(form: CoachLimitsForm): Record<string, number> {
  return {
    max_libraries: form.max_libraries,
    max_upload_mb: form.max_upload_mb,
    max_documents_per_library: form.max_documents_per_library,
    max_chunks_per_library: form.max_chunks_per_library,
  };
}

export function formatCoachLimitsLine(limits: Record<string, unknown>): string {
  const f = coachLimitsFromRecord(limits);
  return [
    `Up to ${f.max_libraries} libraries`,
    `${f.max_upload_mb} MB per file`,
    `${f.max_documents_per_library} documents per library`,
    `${f.max_chunks_per_library} search chunks per library`,
  ].join(" · ");
}

export function audienceLabel(audience: string): string {
  return audience === "coach" ? "Coach" : "Trainee";
}