import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import { NAVY, GOLD, inputStyle } from "../theme";
import { audienceLabel, formatCoachLimitsLine, formatTraineeLimitsLine } from "./planLabels";

export type SubscriptionPlan = {
  id: string;
  slug: string;
  display_name: string;
  audience: string;
  limits: Record<string, unknown>;
  sort_order?: number;
};

export type UserDetailPayload = {
  profile: {
    id: string;
    email: string | null;
    full_name: string | null;
    role: string;
    industry: string | null;
    practice_pack: string | null;
    xp: number | null;
    created_at: string;
    subscription_plan_id: string | null;
  };
  plan: {
    id: string;
    slug: string;
    display_name: string;
    audience: string;
    limits: Record<string, unknown>;
  } | null;
  stats: {
    conversations: number;
    tokens_input: number;
    tokens_output: number;
    libraries: number;
    documents: number;
    chunks: number;
  };
};

type Props = {
  userId: string;
  plans: SubscriptionPlan[];
  onClose: () => void;
  onUpdated: () => void;
};

const overlay: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(10,22,40,0.45)",
  zIndex: 1000,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 24,
  boxSizing: "border-box",
};

const panel: React.CSSProperties = {
  background: "#fff",
  borderRadius: 14,
  border: "1px solid #E2DFD6",
  maxWidth: 520,
  width: "100%",
  maxHeight: "90vh",
  overflow: "auto",
  padding: 22,
  boxShadow: "0 12px 40px rgba(0,0,0,0.12)",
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

export default function AdminUserDetail({ userId, plans, onClose, onUpdated }: Props) {
  const [detail, setDetail] = useState<UserDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [planId, setPlanId] = useState<string>("");
  const [newPassword, setNewPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: e } = await supabase.rpc("admin_user_detail", { target_profile_id: userId });
    if (e) {
      setError(e.message);
      setDetail(null);
    } else {
      const payload = data as UserDetailPayload;
      setDetail(payload);
      setPlanId(payload.plan?.id || payload.profile.subscription_plan_id || "");
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const audience = detail?.profile.role === "coach" ? "coach" : "trainee";
  const planOptions = plans.filter((p) => p.audience === audience);

  async function savePlan() {
    if (!detail) return;
    setError(null);
    setOk(null);
    const { error: e } = await supabase.rpc("admin_set_user_plan", {
      target_profile_id: userId,
      new_plan_id: planId || null,
    });
    if (e) {
      setError(e.message);
      return;
    }
    setOk("Plan updated.");
    await load();
    onUpdated();
  }

  async function resetPassword() {
    if (!detail || newPassword.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    setPwBusy(true);
    setError(null);
    setOk(null);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) throw new Error("Admin session expired — log in again.");
      const res = await fetch("/api/admin/set-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ target_user_id: userId, new_password: newPassword }),
      });
      const raw = await res.text();
      let body: { error?: string } = {};
      try {
        body = raw ? (JSON.parse(raw) as { error?: string }) : {};
      } catch {
        /* ignore */
      }
      if (!res.ok) throw new Error(body.error || `Failed (${res.status})`);
      setNewPassword("");
      setOk("Password updated. Tell the user their new password securely.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Password reset failed.");
    } finally {
      setPwBusy(false);
    }
  }

  return (
    <div style={overlay} onClick={onClose} role="presentation">
      <div style={panel} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontFamily: "Georgia, serif", fontSize: 22, color: NAVY }}>User detail</h2>
          <button type="button" onClick={onClose} style={{ border: "none", background: "transparent", cursor: "pointer", fontSize: 22, color: NAVY }}>
            ×
          </button>
        </div>

        {loading && <p style={{ fontSize: 13, color: "#6B7280" }}>Loading…</p>}
        {error && (
          <div style={{ background: "#FCE4E4", color: "#7A2E3A", padding: 10, borderRadius: 8, fontSize: 13, marginBottom: 10 }}>
            {error}
          </div>
        )}
        {ok && (
          <div style={{ background: "#E2EFDA", color: "#2F5233", padding: 10, borderRadius: 8, fontSize: 13, marginBottom: 10 }}>
            {ok}
          </div>
        )}

        {detail && (
          <>
            <dl style={{ margin: "0 0 16px", fontSize: 13, lineHeight: 1.7 }}>
              <dt style={{ fontWeight: 700 }}>Email</dt>
              <dd style={{ margin: "0 0 8px" }}>{detail.profile.email}</dd>
              <dt style={{ fontWeight: 700 }}>Name</dt>
              <dd style={{ margin: "0 0 8px" }}>{detail.profile.full_name || "—"}</dd>
              <dt style={{ fontWeight: 700 }}>Role</dt>
              <dd style={{ margin: "0 0 8px" }}>{detail.profile.role}</dd>
              <dt style={{ fontWeight: 700 }}>Joined</dt>
              <dd style={{ margin: "0 0 8px" }}>{new Date(detail.profile.created_at).toLocaleString()}</dd>
              {detail.profile.role !== "coach" && (
                <>
                  <dt style={{ fontWeight: 700 }}>Industry / pack</dt>
                  <dd style={{ margin: "0 0 8px" }}>
                    {detail.profile.industry} · {detail.profile.practice_pack} · XP {detail.profile.xp ?? 0}
                  </dd>
                </>
              )}
            </dl>

            <div style={{ borderTop: "1px solid #E2DFD6", paddingTop: 14, marginBottom: 14 }}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Subscription plan</div>
              <p style={{ margin: "0 0 8px", fontSize: 13, color: "#6B7280", lineHeight: 1.5 }}>
                Current:{" "}
                <strong>
                  {detail.plan
                    ? `${audienceLabel(detail.plan.audience)} — ${detail.plan.display_name}`
                    : `Default ${audience} tier`}
                </strong>
                {detail.profile.role === "coach" ? (
                  <>
                    <br />
                    Upload / paste / YouTube limits use <strong>this</strong> tier — not the &quot;default for new coaches&quot;
                    radio on Plans.
                  </>
                ) : null}
              </p>
              <select
                value={planId}
                onChange={(e) => setPlanId(e.target.value)}
                style={{ ...inputStyle, marginBottom: 8, maxWidth: "100%" }}
              >
                <option value="">Automatic (default tier for {audience})</option>
                {planOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name}
                  </option>
                ))}
              </select>
              {detail.profile.role === "coach" && detail.plan?.limits && (
                <p style={{ fontSize: 12, color: NAVY, background: "#F7F5F2", padding: 10, borderRadius: 8, margin: "0 0 8px", lineHeight: 1.5 }}>
                  {formatCoachLimitsLine(detail.plan.limits)}
                </p>
              )}
              {detail.profile.role === "trainee" && detail.plan?.limits && (
                <p style={{ fontSize: 12, color: NAVY, background: "#F7F5F2", padding: 10, borderRadius: 8, margin: "0 0 8px", lineHeight: 1.5 }}>
                  {formatTraineeLimitsLine(detail.plan.limits)}
                </p>
              )}
              <button type="button" style={btnPrimary} onClick={() => void savePlan()}>
                Save plan
              </button>
            </div>

            <div style={{ borderTop: "1px solid #E2DFD6", paddingTop: 14, marginBottom: 14 }}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Usage</div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                <li>Practice sessions: {detail.stats.conversations}</li>
                <li>Tokens in / out: {detail.stats.tokens_input} / {detail.stats.tokens_output}</li>
                {detail.profile.role === "coach" && (
                  <>
                    <li>Libraries: {detail.stats.libraries}</li>
                    <li>Documents: {detail.stats.documents}</li>
                    <li>Chunks: {detail.stats.chunks}</li>
                  </>
                )}
              </ul>
            </div>

            <div style={{ borderTop: "1px solid #E2DFD6", paddingTop: 14 }}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Reset password</div>
              <p style={{ fontSize: 12, color: "#6B7280", marginTop: 0 }}>
                Sets a new password in Supabase Auth (forgot-password support). Requires <code>SUPABASE_SERVICE_ROLE_KEY</code> on the dev server.
              </p>
              <input
                type="password"
                placeholder="New password (min 6)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                style={{ ...inputStyle, marginBottom: 8 }}
                autoComplete="new-password"
              />
              <button type="button" style={btnPrimary} disabled={pwBusy} onClick={() => void resetPassword()}>
                {pwBusy ? "Saving…" : "Set new password"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}