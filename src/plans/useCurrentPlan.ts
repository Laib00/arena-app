import { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";

function audienceForRole(role: string | null | undefined): "coach" | "trainee" {
  return role === "coach" ? "coach" : "trainee";
}

/** Same rule as effective_subscription_plan: assigned plan, otherwise the default for that role. */
export async function fetchCurrentPlanName(
  profileId: string,
  role: string | null | undefined
): Promise<string | null> {
  const audience = audienceForRole(role);
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("subscription_plan_id")
    .eq("id", profileId)
    .maybeSingle();
  if (profileError) return null;

  const assignedId = (profile?.subscription_plan_id as string | null | undefined) || null;
  if (assignedId) {
    const { data: plan } = await supabase
      .from("subscription_plans")
      .select("display_name, audience, active")
      .eq("id", assignedId)
      .maybeSingle();
    if (plan?.active && plan.audience === audience && plan.display_name) {
      return String(plan.display_name);
    }
  }

  const { data: fallback } = await supabase
    .from("subscription_plans")
    .select("display_name")
    .eq("audience", audience)
    .eq("is_default", true)
    .eq("active", true)
    .order("sort_order", { ascending: true })
    .limit(1)
    .maybeSingle();
  return fallback?.display_name ? String(fallback.display_name) : null;
}

export function useCurrentPlan(
  profileId: string | null | undefined,
  role: string | null | undefined
): string | null {
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    if (!profileId) {
      setName(null);
      return;
    }
    let cancelled = false;
    void fetchCurrentPlanName(profileId, role).then((next) => {
      if (!cancelled) setName(next);
    });
    return () => {
      cancelled = true;
    };
  }, [profileId, role]);

  return name;
}
