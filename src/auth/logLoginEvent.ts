import type { SupabaseClient } from "@supabase/supabase-js";

/** Record a sign-in for admin login history (non-fatal). */
export async function logLoginEvent(
  supabase: SupabaseClient,
  opts?: { source?: "app" | "admin"; userAgent?: string }
) {
  try {
    const ua =
      opts?.userAgent ??
      (typeof navigator !== "undefined" ? navigator.userAgent : undefined);
    await supabase.rpc("log_login_event", {
      p_user_agent: ua ? ua.slice(0, 500) : null,
      p_source: opts?.source ?? "app",
    });
  } catch {
    /* RPC missing until phase14 — ignore */
  }
}