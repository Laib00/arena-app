import React, { useState } from "react";
import type { SubscriptionPlan } from "./AdminUserDetail";
import { GOLD, inputStyle, NAVY } from "../theme";
import { supabase } from "../supabaseClient";
import {
  audienceLabel,
  coachLimitsFromRecord,
  coachLimitsToRecord,
  traineeLimitsFromRecord,
  traineeLimitsHaveCaps,
  traineeLimitsToRecord,
  type CoachLimitsForm,
  type TraineeLimitsForm,
} from "./planLabels";

const card: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #E2DFD6",
  borderRadius: 12,
  padding: 18,
  marginBottom: 16,
};

const btnPrimary: React.CSSProperties = {
  padding: "8px 14px",
  borderRadius: 8,
  border: "none",
  background: GOLD,
  color: "#fff",
  fontWeight: 700,
  cursor: "pointer",
  fontFamily: "inherit",
  fontSize: 13,
};

type PlanRow = SubscriptionPlan & { is_default?: boolean; sort_order?: number };

function sortPlansLowestFirst(rows: PlanRow[]): PlanRow[] {
  return [...rows].sort((a, b) => {
    const sa = a.sort_order ?? 999;
    const sb = b.sort_order ?? 999;
    if (sa !== sb) return sa - sb;
    return a.display_name.localeCompare(b.display_name);
  });
}

type CoachDraft = CoachLimitsForm;

type Props = {
  plans: PlanRow[];
  onReload: () => void;
  setError: (msg: string | null) => void;
  setOk: (msg: string | null) => void;
};

function tierTitle(p: PlanRow): string {
  const aud = audienceLabel(p.audience);
  return `${aud} — ${p.display_name}`;
}

export default function AdminPlansPanel({ plans, onReload, setError, setOk }: Props) {
  const [coachDrafts, setCoachDrafts] = useState<Record<string, CoachDraft>>({});
  const [traineeDrafts, setTraineeDrafts] = useState<Record<string, TraineeLimitsForm>>({});
  const [traineeDefault, setTraineeDefault] = useState<string | null>(null);

  function coachDraftFor(p: PlanRow): CoachDraft {
    if (coachDrafts[p.id]) return coachDrafts[p.id];
    return coachLimitsFromRecord(p.limits);
  }

  async function setCoachDefaultPlan(planId: string, plan: PlanRow) {
    setError(null);
    setOk(null);
    await supabase.from("subscription_plans").update({ is_default: false }).eq("audience", "coach");
    const { error: e } = await supabase
      .from("subscription_plans")
      .update({ is_default: true, updated_at: new Date().toISOString() })
      .eq("id", planId);
    if (e) {
      setError(e.message);
      return;
    }
    setOk(`${tierTitle(plan)} is now the default for new coaches (with no plan set on Users).`);
    onReload();
  }

  async function saveCoachPlan(p: PlanRow) {
    setError(null);
    setOk(null);
    const d = coachDraftFor(p);
    const { error: e } = await supabase
      .from("subscription_plans")
      .update({
        limits: coachLimitsToRecord(d),
        updated_at: new Date().toISOString(),
      })
      .eq("id", p.id);
    if (e) {
      setError(e.message);
      return;
    }
    setCoachDrafts((prev) => {
      const next = { ...prev };
      delete next[p.id];
      return next;
    });
    setOk(`Saved limits for ${tierTitle(p)}. Existing coaches on this tier get the new numbers immediately.`);
    onReload();
  }

  function traineeDraftFor(p: PlanRow): TraineeLimitsForm {
    if (traineeDrafts[p.id]) return traineeDrafts[p.id];
    return traineeLimitsFromRecord(p.limits);
  }

  async function saveTraineePlan(p: PlanRow) {
    setError(null);
    setOk(null);
    const d = traineeDraftFor(p);
    const { error: e } = await supabase
      .from("subscription_plans")
      .update({
        limits: traineeLimitsToRecord(d),
        updated_at: new Date().toISOString(),
      })
      .eq("id", p.id);
    if (e) {
      setError(e.message);
      return;
    }
    setTraineeDrafts((prev) => {
      const next = { ...prev };
      delete next[p.id];
      return next;
    });
    setOk(`Saved trainee limits for ${tierTitle(p)}.`);
    onReload();
  }

  async function setTraineeDefaultPlan(planId: string, displayName: string) {
    setError(null);
    setOk(null);
    await supabase.from("subscription_plans").update({ is_default: false }).eq("audience", "trainee");
    const { error: e } = await supabase.from("subscription_plans").update({ is_default: true }).eq("id", planId);
    if (e) {
      setError(e.message);
      return;
    }
    setTraineeDefault(planId);
    setOk(`${displayName} is now the default for new trainees.`);
    onReload();
  }

  const trainee = sortPlansLowestFirst(plans.filter((p) => p.audience === "trainee"));
  const coach = sortPlansLowestFirst(plans.filter((p) => p.audience === "coach"));
  const currentTraineeDefault = trainee.find((p) => p.is_default)?.id ?? traineeDefault;

  return (
    <div>
      <div style={{ ...card, background: "#F7F5F2", borderStyle: "dashed" }}>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: NAVY }}>
          <strong>Coach upload limits live here only</strong> (Tier 1 / 2 / 3) — file upload, YouTube import, and paste text all use
          these numbers. Assign a coach&apos;s tier under <strong>Users</strong> → click row → <strong>Subscription plan</strong>.
        </p>
        <p style={{ margin: "10px 0 0", fontSize: 13, color: "#6B7280", lineHeight: 1.55 }}>
          <strong>Tier limits</strong> (this page): cap numbers for each subscription tier.
          <br />
          <strong>Who gets which tier?</strong> Open <strong>Users</strong> → click the coach → <strong>Subscription plan</strong>.
          The radio below only chooses the default for <em>new</em> coaches; it does not change limits for coaches already assigned
          to another tier (most accounts were assigned at signup).
          <br />
          <strong>Platform</strong> (Models / Dashboard) is unrelated — shared API models, not upload quotas.
        </p>
      </div>

      <h3 style={{ fontFamily: "Georgia, serif", color: NAVY, fontSize: 18 }}>Coach plans</h3>
      <p style={{ fontSize: 13, color: "#6B7280", marginTop: 0 }}>
        Multiple tiers exist so you can upgrade individual coaches later. Limits apply per tier; assign the tier on the user, not via
        this radio alone.
      </p>
      {coach.map((p) => {
        const d = coachDraftFor(p);
        return (
          <div key={p.id} style={card}>
            <PlanCardHeader plan={p} isDefault={p.is_default} />
            <CoachLimitField
              label="How many libraries can they create?"
              hint="Each library is a separate coach guide / knowledge base."
              value={d.max_libraries}
              onChange={(n) =>
                setCoachDrafts((prev) => ({
                  ...prev,
                  [p.id]: { ...coachDraftFor(p), max_libraries: n },
                }))
              }
            />
            <CoachLimitField
              label="Max file size per upload (megabytes)"
              hint="PDF, Word, or text file size limit."
              value={d.max_upload_mb}
              onChange={(n) =>
                setCoachDrafts((prev) => ({
                  ...prev,
                  [p.id]: { ...coachDraftFor(p), max_upload_mb: n },
                }))
              }
            />
            <CoachLimitField
              label="Max documents per library"
              hint="Includes uploads and YouTube imports."
              value={d.max_documents_per_library}
              onChange={(n) =>
                setCoachDrafts((prev) => ({
                  ...prev,
                  [p.id]: { ...coachDraftFor(p), max_documents_per_library: n },
                }))
              }
            />
            <CoachLimitField
              label="Max search chunks per library"
              hint="Internal search pieces — usually leave as default unless support asks."
              value={d.max_chunks_per_library}
              onChange={(n) =>
                setCoachDrafts((prev) => ({
                  ...prev,
                  [p.id]: { ...coachDraftFor(p), max_chunks_per_library: n },
                }))
              }
            />
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, margin: "12px 0" }}>
              <input
                type="radio"
                name="coach-default"
                checked={Boolean(p.is_default)}
                onChange={() => void setCoachDefaultPlan(p.id, p)}
              />
              Default tier for new coaches (saves immediately)
            </label>
            <button type="button" style={btnPrimary} onClick={() => void saveCoachPlan(p)}>
              Save this coach tier
            </button>
          </div>
        );
      })}

      <h3 style={{ fontFamily: "Georgia, serif", color: NAVY, fontSize: 18, marginTop: 28 }}>Trainee plans</h3>
      <p style={{ fontSize: 13, color: "#6B7280", marginTop: 0 }}>
        Monthly practice caps reset on the <strong>1st of each month (UTC)</strong>, not a rolling 30 days. Session starts are
        counted even if open chats are deleted. Assign tier on{" "}
        <strong>Users</strong>.
      </p>
      {trainee.map((p) => {
        const d = traineeDraftFor(p);
        return (
          <div key={p.id} style={card}>
            <PlanCardHeader plan={p} isDefault={p.is_default} />
            {!traineeLimitsHaveCaps(p.limits) ? (
              <p style={{ margin: "0 0 12px", fontSize: 12, color: "#7A2E3A", background: "#FCE4E4", padding: 10, borderRadius: 8 }}>
                This plan has no numeric caps saved yet (placeholder JSON). Until you click <strong>Save this trainee tier</strong>,
                the system uses the <strong>default cap</strong> (15 sessions / 80,000 tokens per month), not unlimited.
              </p>
            ) : null}
            <CoachLimitField
              label="Max practice sessions per month"
              hint="Each time they start a new roleplay (including replay). Deleting open chats does not give sessions back."
              value={d.max_conversations_per_month}
              onChange={(n) =>
                setTraineeDrafts((prev) => ({
                  ...prev,
                  [p.id]: { ...traineeDraftFor(p), max_conversations_per_month: n },
                }))
              }
            />
            <CoachLimitField
              label="Max AI tokens per month"
              hint="Sum of input + output tokens on all sessions this month."
              value={d.max_tokens_per_month}
              onChange={(n) =>
                setTraineeDrafts((prev) => ({
                  ...prev,
                  [p.id]: { ...traineeDraftFor(p), max_tokens_per_month: n },
                }))
              }
            />
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, margin: "12px 0" }}>
              <input
                type="radio"
                name="trainee-default"
                checked={(currentTraineeDefault || trainee.find((t) => t.is_default)?.id) === p.id}
                onChange={() => void setTraineeDefaultPlan(p.id, p.display_name)}
              />
              Default tier for new trainees (saves immediately)
            </label>
            <button type="button" style={btnPrimary} onClick={() => void saveTraineePlan(p)}>
              Save this trainee tier
            </button>
          </div>
        );
      })}
    </div>
  );
}

function PlanCardHeader({ plan, isDefault }: { plan: PlanRow; isDefault?: boolean }) {
  return (
    <div style={{ marginBottom: 14, paddingBottom: 12, borderBottom: "1px solid #EFEBE3" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontWeight: 700, fontSize: 18, color: NAVY, fontFamily: "Georgia, serif", lineHeight: 1.2 }}>
          {plan.display_name}
        </span>
        {isDefault ? (
          <span style={{ fontSize: 11, fontWeight: 700, background: "#E2EFDA", color: "#2F5233", padding: "3px 8px", borderRadius: 6 }}>
            DEFAULT
          </span>
        ) : null}
      </div>
      <p style={{ margin: "6px 0 0", fontSize: 12, color: "#6B7280" }}>
        {audienceLabel(plan.audience)} plan
        <span style={{ color: "#9CA3AF" }}> · </span>
        <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 11, color: "#9CA3AF" }}>{plan.slug}</span>
      </p>
    </div>
  );
}

function CoachLimitField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: NAVY, marginBottom: 2 }}>{label}</label>
      <span style={{ display: "block", fontSize: 12, color: "#6B7280", marginBottom: 6 }}>{hint}</span>
      <input
        type="number"
        min={1}
        style={{ ...inputStyle, maxWidth: 120 }}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
      />
    </div>
  );
}