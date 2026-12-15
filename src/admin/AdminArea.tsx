import React, { useCallback, useEffect, useState } from "react";
import { Link, matchPath, useLocation } from "react-router-dom";
import { supabase } from "../supabaseClient";
import { appPath } from "../routes";
import { NAVY, GOLD, inputStyle } from "../theme";
import AdminShell, { type AdminNavKey } from "./AdminShell";
import AdminUserDetail, { type SubscriptionPlan } from "./AdminUserDetail";
import AdminPlansPanel from "./AdminPlansPanel";

type LlmModelRow = {
  id: string;
  model_id: string;
  display_name: string;
  provider: string;
  purpose: string;
  active: boolean;
  is_default: boolean;
  notes: string | null;
};

type ProfileRow = {
  id: string;
  email: string | null;
  full_name: string | null;
  role: string;
  created_at: string;
  subscription_plan_id: string | null;
};

type LimitsValue = {
  max_upload_mb?: number;
  max_documents_per_library?: number;
  max_chunks_per_library?: number;
};

function navFromPath(pathname: string): AdminNavKey {
  if (matchPath({ path: appPath("/admin/models"), end: true }, pathname)) return "models";
  if (matchPath({ path: appPath("/admin/users"), end: true }, pathname)) return "users";
  if (matchPath({ path: appPath("/admin/plans"), end: true }, pathname)) return "plans";
  if (matchPath({ path: appPath("/admin/usage"), end: true }, pathname)) return "usage";
  if (matchPath({ path: appPath("/admin/libraries"), end: true }, pathname)) return "libraries";
  if (matchPath({ path: appPath("/admin/limits"), end: true }, pathname)) return "limits";
  return "dashboard";
}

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

type Props = {
  profileId: string;
  email: string | null;
  onSignOut: () => void;
};

export default function AdminArea({ profileId, email, onSignOut }: Props) {
  const location = useLocation();
  const active = navFromPath(location.pathname);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [models, setModels] = useState<LlmModelRow[]>([]);
  const [users, setUsers] = useState<ProfileRow[]>([]);
  const [userQuery, setUserQuery] = useState("");
  const [limits, setLimits] = useState<LimitsValue>({});
  const [llmProvider, setLlmProvider] = useState("gemini");
  const [usageRows, setUsageRows] = useState<
    {
      id: string;
      user_id: string;
      client_name: string | null;
      tokens_input: number;
      tokens_output: number;
      llm_model: string | null;
      started_at: string;
    }[]
  >([]);
  const [failedDocs, setFailedDocs] = useState<
    { id: string; title: string; error_message: string | null; library_id: string; created_at: string }[]
  >([]);
  const [health, setHealth] = useState<{ embeddings?: string; gemini?: string; supabase?: string }>({});

  const [newModel, setNewModel] = useState({
    model_id: "",
    display_name: "",
    provider: "gemini",
    purpose: "chat",
  });
  const [envHint, setEnvHint] = useState<{
    provider: string;
    chat_model: string | null;
    embedding_model: string | null;
    has_gemini_key: boolean;
  } | null>(null);
  const [runtimeHint, setRuntimeHint] = useState<{
    provider?: string;
    chat_model?: string | null;
    embedding_model?: string | null;
  } | null>(null);
  const [subscriptionPlans, setSubscriptionPlans] = useState<(SubscriptionPlan & { is_default?: boolean })[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const planNameById = new Map(subscriptionPlans.map((p) => [p.id, p.display_name]));

  async function clearRuntimeCache() {
    try {
      await fetch("/api/llm-env", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear-cache" }),
      });
    } catch {
      /* non-fatal */
    }
  }

  const loadModels = useCallback(async () => {
    const { data, error: e } = await supabase.from("llm_models").select("*").order("purpose").order("display_name");
    if (e) throw new Error(e.message);
    setModels((data || []) as LlmModelRow[]);
  }, []);

  const loadSettings = useCallback(async () => {
    const { data, error: e } = await supabase.from("app_settings").select("key, value").in("key", ["llm", "limits"]);
    if (e) throw new Error(e.message);
    for (const row of data || []) {
      if (row.key === "llm" && row.value && typeof row.value === "object") {
        const v = row.value as { provider?: string };
        if (v.provider) setLlmProvider(v.provider);
      }
      if (row.key === "limits" && row.value && typeof row.value === "object") {
        setLimits(row.value as LimitsValue);
      }
    }
  }, []);

  const loadEnvHint = useCallback(async () => {
    try {
      const r = await fetch("/api/llm-env");
      if (!r.ok) return;
      const data = (await r.json()) as {
        env?: {
          provider: string;
          chat_model: string | null;
          embedding_model: string | null;
          has_gemini_key: boolean;
        };
        runtime?: {
          provider?: string;
          chat_model?: string | null;
          embedding_model?: string | null;
        };
      };
      if (data.env) setEnvHint(data.env);
      if (data.runtime) setRuntimeHint(data.runtime);
    } catch {
      /* optional */
    }
  }, []);

  const loadPlans = useCallback(async () => {
    const { data, error: e } = await supabase
      .from("subscription_plans")
      .select("id, slug, display_name, audience, limits, is_default, active")
      .eq("active", true)
      .order("audience")
      .order("sort_order");
    if (e) throw new Error(e.message);
    setSubscriptionPlans((data || []) as (SubscriptionPlan & { is_default?: boolean })[]);
  }, []);

  const loadUsers = useCallback(async () => {
    const { data, error: e } = await supabase
      .from("profiles")
      .select("id, email, full_name, role, created_at, subscription_plan_id")
      .order("created_at", { ascending: false })
      .limit(200);
    if (e) throw new Error(e.message);
    setUsers((data || []) as ProfileRow[]);
  }, []);

  const loadUsage = useCallback(async () => {
    const { data, error: e } = await supabase
      .from("conversations")
      .select("id, user_id, client_name, tokens_input, tokens_output, llm_model, started_at")
      .order("started_at", { ascending: false })
      .limit(100);
    if (e) throw new Error(e.message);
    setUsageRows((data || []) as typeof usageRows);
  }, []);

  const loadFailedDocs = useCallback(async () => {
    const { data, error: e } = await supabase
      .from("knowledge_documents")
      .select("id, title, error_message, library_id, created_at, processing_status")
      .eq("processing_status", "failed")
      .order("created_at", { ascending: false })
      .limit(50);
    if (e) throw new Error(e.message);
    setFailedDocs((data || []) as typeof failedDocs);
  }, []);

  const runHealthChecks = useCallback(async () => {
    const next: typeof health = {};
    try {
      await supabase.from("profiles").select("id").eq("id", profileId).limit(1);
      next.supabase = "OK";
    } catch {
      next.supabase = "Failed";
    }
    try {
      const r = await fetch("/api/embeddings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "ping" }),
      });
      next.embeddings = r.ok ? "OK" : `Error ${r.status}`;
    } catch {
      next.embeddings = "Unreachable";
    }
    try {
      const r = await fetch("/api/gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemPrompt: "Reply with one word: ok",
          contents: [{ role: "user", parts: [{ text: "ping" }] }],
        }),
      });
      next.gemini = r.ok ? "OK" : `Error ${r.status}`;
    } catch {
      next.gemini = "Unreachable";
    }
    setHealth(next);
  }, [profileId]);

  useEffect(() => {
    setError(null);
    const run = async () => {
      try {
        if (active === "dashboard") await runHealthChecks();
        if (active === "models") {
          await loadModels();
          await loadSettings();
          await loadEnvHint();
        }
        if (active === "users") {
          await loadPlans();
          await loadUsers();
        }
        if (active === "plans") await loadPlans();
        if (active === "usage") await loadUsage();
        if (active === "libraries") await loadFailedDocs();
        if (active === "limits") await loadSettings();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Load failed");
      }
    };
    void run();
  }, [active, loadModels, loadSettings, loadEnvHint, loadPlans, loadUsers, loadUsage, loadFailedDocs, runHealthChecks]);

  async function saveProvider() {
    setError(null);
    setOk(null);
    const { error: e } = await supabase
      .from("app_settings")
      .upsert({ key: "llm", value: { provider: llmProvider }, updated_by: profileId }, { onConflict: "key" });
    if (e) {
      setError(e.message);
      return;
    }
    await clearRuntimeCache();
    await loadEnvHint();
    setOk("Provider saved. This stays set across server restarts.");
  }

  async function setDefaultModel(id: string, purpose: string) {
    setError(null);
    await supabase.from("llm_models").update({ is_default: false }).eq("purpose", purpose);
    const { error: e } = await supabase.from("llm_models").update({ is_default: true, updated_at: new Date().toISOString() }).eq("id", id);
    if (e) {
      setError(e.message);
      return;
    }
    await clearRuntimeCache();
    await loadModels();
    await loadEnvHint();
    setOk("Default model updated. Portal choice is the source of truth (survives restarts).");
  }

  async function ensureModelDefault(opts: {
    model_id: string;
    display_name: string;
    provider: string;
    purpose: string;
  }) {
    const { model_id, display_name, provider, purpose } = opts;
    const { data: existing, error: findErr } = await supabase
      .from("llm_models")
      .select("id")
      .eq("provider", provider)
      .eq("model_id", model_id)
      .eq("purpose", purpose)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);

    let id = existing?.id as string | undefined;
    if (!id) {
      const { data: inserted, error: insErr } = await supabase
        .from("llm_models")
        .insert({
          model_id,
          display_name,
          provider,
          purpose,
          active: true,
          is_default: false,
        })
        .select("id")
        .single();
      if (insErr) throw new Error(insErr.message);
      id = inserted.id;
    }

    await supabase.from("llm_models").update({ is_default: false }).eq("purpose", purpose);
    const { error: defErr } = await supabase
      .from("llm_models")
      .update({ is_default: true, active: true, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (defErr) throw new Error(defErr.message);
  }

  async function applyEnvModels() {
    if (!envHint) return;
    setError(null);
    setOk(null);
    try {
      const provider = envHint.provider || "gemini";
      const { error: provErr } = await supabase
        .from("app_settings")
        .upsert({ key: "llm", value: { provider }, updated_by: profileId }, { onConflict: "key" });
      if (provErr) throw new Error(provErr.message);
      setLlmProvider(provider);

      if (envHint.chat_model) {
        await ensureModelDefault({
          model_id: envHint.chat_model,
          display_name: `${envHint.chat_model} (from .env)`,
          provider: provider === "gemini" ? "gemini" : provider,
          purpose: "chat",
        });
      }
      if (envHint.embedding_model) {
        await ensureModelDefault({
          model_id: envHint.embedding_model,
          display_name: `${envHint.embedding_model} (from .env)`,
          provider: "gemini",
          purpose: "embedding",
        });
      }

      await clearRuntimeCache();
      await loadModels();
      await loadSettings();
      await loadEnvHint();
      setOk("Applied .env models into the catalog as defaults. Future restarts will not undo this.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to apply .env models");
    }
  }

  async function addModel(e: React.FormEvent) {
    e.preventDefault();
    if (!newModel.model_id.trim() || !newModel.display_name.trim()) return;
    const { error: err } = await supabase.from("llm_models").insert({
      model_id: newModel.model_id.trim(),
      display_name: newModel.display_name.trim(),
      provider: newModel.provider.trim() || "gemini",
      purpose: newModel.purpose,
      active: true,
      is_default: false,
    });
    if (err) {
      setError(err.message);
      return;
    }
    setNewModel({ model_id: "", display_name: "", provider: "gemini", purpose: "chat" });
    await loadModels();
    setOk("Model added. Click Make default to use it.");
  }

  async function changeUserRole(targetId: string, role: string) {
    if (targetId === profileId && role !== "admin") {
      if (!window.confirm("Remove your own admin access?")) return;
    }
    setError(null);
    const { error: e } = await supabase.rpc("admin_set_user_role", {
      target_profile_id: targetId,
      new_role: role,
    });
    if (e) {
      setError(e.message);
      return;
    }
    await loadUsers();
    setOk("Role updated.");
  }

  async function saveLimits(e: React.FormEvent) {
    e.preventDefault();
    const { error: err } = await supabase
      .from("app_settings")
      .upsert({ key: "limits", value: limits, updated_by: profileId }, { onConflict: "key" });
    if (err) {
      setError(err.message);
      return;
    }
    setOk("Limits saved (enforce on server in a follow-up if not yet wired).");
  }

  const filteredUsers = users.filter((u) => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return true;
    return (u.email || "").toLowerCase().includes(q) || (u.full_name || "").toLowerCase().includes(q);
  });

  const usageTotals = usageRows.reduce(
    (acc, r) => {
      acc.in += Number(r.tokens_input) || 0;
      acc.out += Number(r.tokens_output) || 0;
      return acc;
    },
    { in: 0, out: 0 }
  );

  return (
    <AdminShell active={active} onSignOut={onSignOut}>
      <div style={{ maxWidth: 900 }}>
        <h1 style={{ fontFamily: "Georgia, serif", fontSize: 26, margin: "0 0 4px", color: NAVY }}>
          {active === "dashboard" && "Platform health"}
          {active === "models" && "LLM models"}
          {active === "users" && "Users"}
          {active === "plans" && "Plans (Tier 1–3)"}
          {active === "usage" && "Token usage"}
          {active === "libraries" && "Library support"}
          {active === "limits" && "Platform limits"}
        </h1>
        <p style={{ margin: "0 0 20px", fontSize: 13, color: "#6B7280" }}>
          Signed in as {email || profileId}
          {active === "dashboard" && (
            <>
              {" "}
              · <Link to="/login/admin">Admin login URL</Link>
            </>
          )}
        </p>

        {error && <div style={{ ...card, borderColor: "#e8b4b4", color: "#7A2E3A" }}>{error}</div>}
        {ok && <div style={{ ...card, borderColor: "#b4dcc4", color: "#2F5233" }}>{ok}</div>}

        {active === "dashboard" && (
          <div style={card}>
            <div style={{ fontWeight: 700, marginBottom: 12 }}>Quick checks</div>
            <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
              <li>Supabase: {health.supabase || "…"}</li>
              <li>/api/embeddings: {health.embeddings || "…"}</li>
              <li>/api/gemini: {health.gemini || "…"}</li>
            </ul>
            <button type="button" style={{ ...btnPrimary, marginTop: 14 }} onClick={() => void runHealthChecks()}>
              Re-run checks
            </button>
          </div>
        )}

        {active === "models" && (
          <>
            <div style={card}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>How this works</div>
              <p style={{ fontSize: 13, color: "#6B7280", margin: 0, lineHeight: 1.55 }}>
                This page chooses the live models. Server <code>.env</code> holds API keys only.
                Changing defaults here survives restarts. Applying from .env is optional and only
                runs when you click the button.
              </p>
              {runtimeHint && (
                <p style={{ fontSize: 12, color: "#4B5563", margin: "10px 0 0", fontFamily: "monospace" }}>
                  Server currently using → provider: {runtimeHint.provider || "—"} · chat:{" "}
                  {runtimeHint.chat_model || "—"} · embedding: {runtimeHint.embedding_model || "—"}
                </p>
              )}
            </div>
            <div style={card}>
              <div style={{ fontWeight: 700, marginBottom: 10 }}>Chat provider</div>
              <select
                value={llmProvider}
                onChange={(e) => setLlmProvider(e.target.value)}
                style={{ ...inputStyle, maxWidth: 280, marginBottom: 10 }}
              >
                <option value="gemini">gemini</option>
                <option value="groq">groq</option>
                <option value="deepseek">deepseek</option>
                <option value="kimi">kimi</option>
              </select>
              <button type="button" onClick={() => void saveProvider()} style={btnPrimary}>
                Save provider
              </button>
            </div>
            {envHint && (
              <div style={card}>
                <div style={{ fontWeight: 700, marginBottom: 8 }}>Server .env (suggestion)</div>
                <p style={{ fontSize: 13, color: "#6B7280", marginTop: 0, lineHeight: 1.55 }}>
                  Read-only view of model names in <code>.env</code>. Does not change anything until
                  you apply. Keys are never shown.
                </p>
                <ul style={{ margin: "0 0 12px", paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
                  <li>
                    Provider: <code>{envHint.provider}</code>
                  </li>
                  <li>
                    Chat model: <code>{envHint.chat_model || "(not set)"}</code>
                  </li>
                  <li>
                    Embedding model: <code>{envHint.embedding_model || "(not set)"}</code>
                  </li>
                  <li>Gemini key present: {envHint.has_gemini_key ? "yes" : "no"}</li>
                </ul>
                <button
                  type="button"
                  style={btnPrimary}
                  disabled={!envHint.chat_model && !envHint.embedding_model}
                  onClick={() => void applyEnvModels()}
                >
                  Apply .env models as defaults
                </button>
              </div>
            )}
            <div style={card}>
              <div style={{ fontWeight: 700, marginBottom: 12 }}>Model catalog</div>
              <p style={{ fontSize: 13, color: "#6B7280", marginTop: 0 }}>
                Set one default per purpose. API keys stay in server <code>.env</code>.
              </p>
              <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #E2DFD6" }}>
                    <th style={{ padding: 8 }}>Name</th>
                    <th style={{ padding: 8 }}>Model ID</th>
                    <th style={{ padding: 8 }}>Purpose</th>
                    <th style={{ padding: 8 }} />
                  </tr>
                </thead>
                <tbody>
                  {models.map((m) => (
                    <tr key={m.id} style={{ borderBottom: "1px solid #EFEBE3" }}>
                      <td style={{ padding: 8 }}>{m.display_name}</td>
                      <td style={{ padding: 8, fontFamily: "monospace", fontSize: 12 }}>{m.model_id}</td>
                      <td style={{ padding: 8 }}>{m.purpose}</td>
                      <td style={{ padding: 8 }}>
                        {m.is_default ? (
                          <span style={{ color: "#2F5233", fontWeight: 700 }}>Default</span>
                        ) : (
                          <button type="button" style={btnPrimary} onClick={() => void setDefaultModel(m.id, m.purpose)}>
                            Make default
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <form style={card} onSubmit={addModel}>
              <div style={{ fontWeight: 700, marginBottom: 12 }}>Add model</div>
              <input
                style={{ ...inputStyle, marginBottom: 8, display: "block", width: "100%", maxWidth: 420 }}
                placeholder="Display name"
                value={newModel.display_name}
                onChange={(e) => setNewModel((p) => ({ ...p, display_name: e.target.value }))}
              />
              <input
                style={{ ...inputStyle, marginBottom: 8, display: "block", width: "100%", maxWidth: 420 }}
                placeholder="Model ID (e.g. gemini-3.6-flash)"
                value={newModel.model_id}
                onChange={(e) => setNewModel((p) => ({ ...p, model_id: e.target.value }))}
              />
              <select
                style={{ ...inputStyle, marginBottom: 12, maxWidth: 200 }}
                value={newModel.purpose}
                onChange={(e) => setNewModel((p) => ({ ...p, purpose: e.target.value }))}
              >
                <option value="chat">chat</option>
                <option value="embedding">embedding</option>
                <option value="debrief">debrief</option>
              </select>
              <button type="submit" style={btnPrimary}>
                Add
              </button>
            </form>
          </>
        )}

        {active === "users" && (
          <div style={card}>
            <p style={{ margin: "0 0 12px", fontSize: 13, color: "#6B7280" }}>
              Click a row for full detail, plan assignment, and password reset.
            </p>
            <input
              style={{ ...inputStyle, marginBottom: 14, maxWidth: 360 }}
              placeholder="Search email or name"
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
            />
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #E2DFD6", textAlign: "left" }}>
                    <th style={{ padding: 8 }}>Email</th>
                    <th style={{ padding: 8 }}>Name</th>
                    <th style={{ padding: 8 }}>Role</th>
                    <th style={{ padding: 8 }}>Plan</th>
                    <th style={{ padding: 8 }}>Change role</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => (
                    <tr
                      key={u.id}
                      style={{ borderBottom: "1px solid #EFEBE3", cursor: "pointer" }}
                      onClick={() => setSelectedUserId(u.id)}
                    >
                      <td style={{ padding: 8 }}>{u.email}</td>
                      <td style={{ padding: 8 }}>{u.full_name}</td>
                      <td style={{ padding: 8 }}>{u.role}</td>
                      <td style={{ padding: 8, fontSize: 12 }}>
                        {u.subscription_plan_id
                          ? planNameById.get(u.subscription_plan_id) || "Custom"
                          : "Default"}
                      </td>
                      <td style={{ padding: 8 }} onClick={(e) => e.stopPropagation()}>
                        <select
                          value={u.role}
                          onChange={(e) => void changeUserRole(u.id, e.target.value)}
                          style={{ ...inputStyle, padding: "6px 8px", fontSize: 12 }}
                        >
                          <option value="trainee">trainee</option>
                          <option value="coach">coach</option>
                          <option value="admin">admin</option>
                          <option value="manager">manager</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {active === "plans" && (
          <AdminPlansPanel
            plans={subscriptionPlans}
            onReload={() => void loadPlans()}
            setError={setError}
            setOk={setOk}
          />
        )}

        {selectedUserId && (
          <AdminUserDetail
            userId={selectedUserId}
            plans={subscriptionPlans}
            onClose={() => setSelectedUserId(null)}
            onUpdated={() => void loadUsers()}
          />
        )}

        {active === "usage" && (
          <div style={card}>
            <p style={{ marginTop: 0, fontSize: 13, color: "#6B7280" }}>
              Last 100 conversations · totals (sample): {usageTotals.in} in / {usageTotals.out} out tokens
            </p>
            <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #E2DFD6" }}>
                  <th style={{ padding: 6 }}>Client</th>
                  <th style={{ padding: 6 }}>In</th>
                  <th style={{ padding: 6 }}>Out</th>
                  <th style={{ padding: 6 }}>Model</th>
                </tr>
              </thead>
              <tbody>
                {usageRows.map((r) => (
                  <tr key={r.id} style={{ borderBottom: "1px solid #EFEBE3" }}>
                    <td style={{ padding: 6 }}>{r.client_name || r.id.slice(0, 8)}</td>
                    <td style={{ padding: 6 }}>{r.tokens_input}</td>
                    <td style={{ padding: 6 }}>{r.tokens_output}</td>
                    <td style={{ padding: 6 }}>{r.llm_model || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {active === "libraries" && (
          <div style={card}>
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Failed ingests</div>
            {failedDocs.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: "#6B7280" }}>No failed documents.</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {failedDocs.map((d) => (
                  <li key={d.id} style={{ marginBottom: 8 }}>
                    <strong>{d.title}</strong> — {d.error_message || "Unknown error"}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {active === "limits" && (
          <form style={card} onSubmit={saveLimits}>
            <div style={{ fontWeight: 700, marginBottom: 12 }}>Global fallbacks (coach)</div>
            <p style={{ fontSize: 12, color: "#6B7280", marginTop: 0 }}>
              Used when a coach plan JSON omits a field. Per-coach caps are set under Plans.
            </p>
            <label style={{ display: "block", fontSize: 12, marginBottom: 6 }}>Max upload MB</label>
            <input
              type="number"
              style={{ ...inputStyle, marginBottom: 12, maxWidth: 120 }}
              value={limits.max_upload_mb ?? 25}
              onChange={(e) => setLimits((p) => ({ ...p, max_upload_mb: Number(e.target.value) }))}
            />
            <label style={{ display: "block", fontSize: 12, marginBottom: 6 }}>Max documents per library</label>
            <input
              type="number"
              style={{ ...inputStyle, marginBottom: 12, maxWidth: 120 }}
              value={limits.max_documents_per_library ?? 50}
              onChange={(e) => setLimits((p) => ({ ...p, max_documents_per_library: Number(e.target.value) }))}
            />
            <label style={{ display: "block", fontSize: 12, marginBottom: 6 }}>Max chunks per library</label>
            <input
              type="number"
              style={{ ...inputStyle, marginBottom: 16, maxWidth: 120 }}
              value={limits.max_chunks_per_library ?? 5000}
              onChange={(e) => setLimits((p) => ({ ...p, max_chunks_per_library: Number(e.target.value) }))}
            />
            <button type="submit" style={btnPrimary}>
              Save limits
            </button>
          </form>
        )}
      </div>
    </AdminShell>
  );
}