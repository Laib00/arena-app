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

export type TraineeLimitsForm = {
  max_conversations_per_month: number;
  max_tokens_per_month: number;
};

export function traineeLimitsHaveCaps(limits: Record<string, unknown>): boolean {
  const conv = limits.max_conversations_per_month;
  const tok = limits.max_tokens_per_month;
  return (typeof conv === "number" && conv > 0) || (typeof tok === "number" && tok > 0) ||
    (typeof conv === "string" && Number(conv) > 0) ||
    (typeof tok === "string" && Number(tok) > 0);
}

export function traineeLimitsFromRecord(limits: Record<string, unknown>): TraineeLimitsForm {
  return {
    max_conversations_per_month: Number(limits.max_conversations_per_month) || 15,
    max_tokens_per_month: Number(limits.max_tokens_per_month) || 80000,
  };
}

export function traineeLimitsToRecord(form: TraineeLimitsForm): Record<string, number> {
  return {
    max_conversations_per_month: form.max_conversations_per_month,
    max_tokens_per_month: form.max_tokens_per_month,
  };
}

export function formatTraineeLimitsLine(limits: Record<string, unknown>): string {
  if (!traineeLimitsHaveCaps(limits)) {
    return "Caps not saved in database yet — enforcement uses defaults (15 sessions / 80,000 tokens per month) until you save this tier.";
  }
  const f = traineeLimitsFromRecord(limits);
  return `${f.max_conversations_per_month} sessions / month · ${f.max_tokens_per_month.toLocaleString()} AI tokens / month`;
}

export function audienceLabel(audience: string): string {
  return audience === "coach" ? "Coach" : "Trainee";
}