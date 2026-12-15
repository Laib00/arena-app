import type { SupabaseClient } from "@supabase/supabase-js";

type TraineeUsageRpc = {
  enforced?: boolean;
  allowed?: boolean;
  block_reason?: string | null;
  plan_display_name?: string;
};

export async function assertTraineeUsageAllowed(
  supabase: SupabaseClient,
  check: "new_session" | "message"
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc("get_trainee_usage_status", { p_check: check });
  if (error) {
    return { ok: false, error: error.message };
  }
  const row = data as TraineeUsageRpc | null;
  if (!row?.enforced) return { ok: true };
  if (row.allowed) return { ok: true };
  return {
    ok: false,
    error:
      row.block_reason ||
      `Monthly practice limit reached on ${row.plan_display_name || "your plan"}. Contact your admin.`,
  };
}