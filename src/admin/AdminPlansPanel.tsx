import React, { useState } from "react";
import type { SubscriptionPlan } from "./AdminUserDetail";
import { GOLD, inputStyle, NAVY } from "../theme";
import { supabase } from "../supabaseClient";
import {
  audienceLabel,
  coachLimitsFromRecord,
  coachLimitsToRecord,
  type CoachLimitsForm,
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

type PlanRow = SubscriptionPlan & { is_default?: boolean };

type CoachDraft = CoachLimitsForm & { is_default: boolean };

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
  const [traineeDefault, setTraineeDefault] = useState<string | null>(null);

  function coachDraftFor(p: PlanRow): CoachDraft {
    if (coachDrafts[p.id]) return coachDrafts[p.id];
    const lim = coachLimitsFromRecord(p.limits);
    return { ...lim, is_default: Boolean(p.is_default) };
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
    if (d.is_default) {
      await supabase.from("subscription_plans").update({ is_default: false }).eq("audience", "coach").neq("id", p.id);
      await supabase.from("subscription_plans").update({ is_default: true }).eq("id", p.id);
    }
    setOk(`Saved ${tierTitle(p)}.`);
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

  const trainee = plans.filter((p) => p.audience === "trainee").sort((a, b) => a.display_name.localeCompare(b.display_name));
  const coach = plans.filter((p) => p.audience === "coach").sort((a, b) => a.display_name.localeCompare(b.display_name));
  const currentTraineeDefault = trainee.find((p) => p.is_default)?.id ?? traineeDefault;

  return (
    <div>
      <div style={{ ...card, background: "#F7F5F2", borderStyle: "dashed" }}>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: NAVY }}>
          Plans are labeled <strong>Tier 1</strong>, <strong>Tier 2</strong>, <strong>Tier 3</strong> until marketing picks final names.
          To rename a plan (e.g. “Premium”), ask your tech lead to edit <strong>display_name</strong> in Supabase → Table Editor →{" "}
          <code>subscription_plans</code>.
        </p>
        <p style={{ margin: "10px 0 0", fontSize: 13, color: "#6B7280" }}>
          Assign a tier to someone under <strong>Users</strong> → click their row → <strong>Subscription plan</strong>.
        </p>
      </div>

      <h3 style={{ fontFamily: "Georgia, serif", color: NAVY, fontSize: 18 }}>Coach plans</h3>
      <p style={{ fontSize: 13, color: "#6B7280", marginTop: 0 }}>
        These numbers control how many libraries and uploads a coach can add. Higher tier = more room.
      </p>
      {coach.map((p) => {
        const d = coachDraftFor(p);
        return (
          <div key={p.id} style={card}>
            <motionHeader title={tierTitle(p)} isDefault={p.is_default} />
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
                checked={d.is_default}
                onChange={() =>
                  setCoachDrafts((prev) => {
                    const next = { ...prev };
                    for (const c of coach) {
                      const cur = coachDraftFor(c);
                      next[c.id] = { ...cur, is_default: c.id === p.id };
                    }
                    return next;
                  })
                }
              />
              New coaches start on this tier
            </label>
            <button type="button" style={btnPrimary} onClick={() => void saveCoachPlan(p)}>
              Save this coach tier
            </button>
          </div>
        );
      })}

      <h3 style={{ fontFamily: "Georgia, serif", color: NAVY, fontSize: 18, marginTop: 28 }}>Trainee plans</h3>
      <p style={{ fontSize: 13, color: "#6B7280", marginTop: 0 }}>
        Trainee tiers are placeholders for now (practice session limits can be added later). Pick which tier new trainees get by default.
      </p>
      {trainee.map((p) => (
        <div key={p.id} style={{ ...card, padding: 14 }}>
          <motionHeader title={tierTitle(p)} isDefault={p.is_default} />
          <p style={{ fontSize: 13, color: "#6B7280", margin: "0 0 12px" }}>
            No extra limits yet — assign tiers from the Users page when you sell upgrades.
          </p>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <input
              type="radio"
              name="trainee-default"
              checked={(currentTraineeDefault || trainee.find((t) => t.is_default)?.id) === p.id}
              onChange={() => void setTraineeDefaultPlan(p.id, p.display_name)}
            />
            New trainees start on this tier
          </label>
        </div>
      ))}
    </div>
  );
}

function motionHeader({ title, isDefault }: { title: string; isDefault?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
      <span style={{ fontWeight: 700, fontSize: 16, color: NAVY }}>{title}</span>
      {isDefault ? (
        <span style={{ fontSize: 11, fontWeight: 700, background: "#E2EFDA", color: "#2F5233", padding: "3px 8px", borderRadius: 6 }}>
          DEFAULT
        </span>
      ) : null}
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