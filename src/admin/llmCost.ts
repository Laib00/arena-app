/** Estimate USD from token counts and admin-configured list prices (per 1M tokens). */

export type ModelPricingRow = {
  model_id: string;
  purpose?: string;
  display_name?: string;
  is_default?: boolean;
  price_usd_per_million_input?: number | null;
  price_usd_per_million_output?: number | null;
};

export function buildPricingByModelId(models: ModelPricingRow[]): Map<string, ModelPricingRow> {
  const map = new Map<string, ModelPricingRow>();
  for (const m of models) {
    map.set(m.model_id, m);
  }
  return map;
}

export function defaultChatPricing(models: ModelPricingRow[]): ModelPricingRow | null {
  const chat = models.filter((m) => m.purpose === "chat" || m.purpose === "debrief");
  return chat.find((m) => m.is_default) || chat[0] || null;
}

export function defaultEmbeddingPricing(models: ModelPricingRow[]): ModelPricingRow | null {
  const embed = models.filter((m) => m.purpose === "embedding");
  return embed.find((m) => m.is_default) || embed[0] || null;
}

export function embeddingPurposeLabel(purpose: string): string {
  if (purpose === "ingest") return "Coach indexing (upload/paste)";
  if (purpose === "rag_query") return "RAG search (practice/debrief)";
  return "Other";
}

export function estimateUsdForTokens(
  modelId: string | null | undefined,
  tokensIn: number,
  tokensOut: number,
  byId: Map<string, ModelPricingRow>,
  fallback: ModelPricingRow | null
): number | null {
  const row = (modelId && byId.get(modelId)) || fallback;
  if (!row) return null;
  const pin = Number(row.price_usd_per_million_input) || 0;
  const pout = Number(row.price_usd_per_million_output) || 0;
  if (pin === 0 && pout === 0) return null;
  return (tokensIn / 1_000_000) * pin + (tokensOut / 1_000_000) * pout;
}

/** Admin display — shows small amounts (e.g. $0.0124) instead of rounding to "<$0.01". */
export function formatUsd(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  if (n === 0) return "$0.00";
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(4)}`;
}

export function formatCostFormula(
  tokensIn: number,
  tokensOut: number,
  pin: number,
  pout: number
): string {
  const usd = (tokensIn / 1_000_000) * pin + (tokensOut / 1_000_000) * pout;
  return `${tokensIn.toLocaleString()}×$${pin}/1M + ${tokensOut.toLocaleString()}×$${pout}/1M ≈ ${formatUsd(usd)}`;
}

/** Blended $ per 1M total tokens (in+out) at list rates — rough compare across chat models. */
export function blendedUsdPerMillionTokens(row: ModelPricingRow, avgOutShare = 0.35): number | null {
  const pin = Number(row.price_usd_per_million_input) || 0;
  const pout = Number(row.price_usd_per_million_output) || 0;
  if (pin === 0 && pout === 0) return null;
  const inShare = 1 - avgOutShare;
  return pin * inShare + pout * avgOutShare;
}