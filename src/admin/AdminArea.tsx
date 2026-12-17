import React, { useCallback, useEffect, useState } from "react";
import { Link, matchPath, Navigate, useLocation } from "react-router-dom";
import { supabase } from "../supabaseClient";
import { appPath } from "../routes";
import { NAVY, GOLD, inputStyle } from "../theme";
import AdminShell, { type AdminNavKey } from "./AdminShell";
import AdminUserDetail, { type SubscriptionPlan } from "./AdminUserDetail";
import AdminPlansPanel from "./AdminPlansPanel";
import AdminTickets from "./AdminTickets";
import {
  blendedUsdPerMillionTokens,
  buildPricingByModelId,
  defaultChatPricing,
  defaultEmbeddingPricing,
  embeddingPurposeLabel,
  estimateUsdForTokens,
  formatUsd,
  formatCostFormula,
} from "./llmCost";

type LlmModelRow = {
  id: string;
  model_id: string;
  display_name: string;
  provider: string;
  purpose: string;
  active: boolean;
  is_default: boolean;
  notes: string | null;
  price_usd_per_million_input?: number | null;
  price_usd_per_million_output?: number | null;
};

type ProfileRow = {
  id: string;
  email: string | null;
  full_name: string | null;
  role: string;
  created_at: string;
  subscription_plan_id: string | null;
  coach_approval_status?: string | null;
};

function navFromPath(pathname: string): AdminNavKey {
  if (matchPath({ path: appPath("/admin/models"), end: true }, pathname)) return "models";
  if (matchPath({ path: appPath("/admin/users"), end: true }, pathname)) return "users";
  if (matchPath({ path: appPath("/admin/plans"), end: true }, pathname)) return "plans";
  if (matchPath({ path: appPath("/admin/usage"), end: true }, pathname)) return "usage";
  if (matchPath({ path: appPath("/admin/libraries"), end: true }, pathname)) return "libraries";
  if (matchPath({ path: appPath("/admin/tickets"), end: true }, pathname)) return "tickets";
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
  const [llmProvider, setLlmProvider] = useState("gemini");
  const [maxOutputTokens, setMaxOutputTokens] = useState(1000);
  const [usageRows, setUsageRows] = useState<
    {
      id: string;
      user_id: string;
      user_email: string | null;
      user_name: string | null;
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
  const [embeddingRows, setEmbeddingRows] = useState<
    {
      id: string;
      created_at: string;
      profile_id: string | null;
      user_email: string | null;
      library_id: string | null;
      conversation_id: string | null;
      purpose: string;
      model_id: string;
      tokens: number;
    }[]
  >([]);
  const [health, setHealth] = useState<{ embeddings?: string; gemini?: string; supabase?: string }>({});

  const [priceDraft, setPriceDraft] = useState<Record<string, { in: string; out: string }>>({});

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
    max_output_tokens?: number | null;
  } | null>(null);
  const [runtimeHint, setRuntimeHint] = useState<{
    provider?: string;
    chat_model?: string | null;
    embedding_model?: string | null;
    max_output_tokens?: number | null;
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

  type LlmAppSettings = { provider?: string; max_output_tokens?: number };

  async function readLlmSettings(): Promise<LlmAppSettings> {
    const { data, error: e } = await supabase.from("app_settings").select("value").eq("key", "llm").maybeSingle();
    if (e) throw new Error(e.message);
    if (data?.value && typeof data.value === "object") return data.value as LlmAppSettings;
    return {};
  }

  async function upsertLlmSettings(patch: LlmAppSettings) {
    const prev = await readLlmSettings();
    const value = { ...prev, ...patch };
    const { error: e } = await supabase
      .from("app_settings")
      .upsert({ key: "llm", value, updated_by: profileId }, { onConflict: "key" });
    if (e) throw new Error(e.message);
  }

  const loadModels = useCallback(async () => {
    const { data, error: e } = await supabase.from("llm_models").select("*").order("purpose").order("display_name");
    if (e) throw new Error(e.message);
    setModels((data || []) as LlmModelRow[]);
  }, []);

  const loadSettings = useCallback(async () => {
    const { data, error: e } = await supabase.from("app_settings").select("key, value").eq("key", "llm");
    if (e) throw new Error(e.message);
    for (const row of data || []) {
      if (row.key === "llm" && row.value && typeof row.value === "object") {
        const v = row.value as LlmAppSettings;
        if (v.provider) setLlmProvider(v.provider);
        const mot = Number(v.max_output_tokens);
        if (Number.isFinite(mot) && mot > 0) setMaxOutputTokens(Math.min(8192, Math.floor(mot)));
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
          max_output_tokens?: number | null;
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
      .select("id, slug, display_name, audience, limits, is_default, active, sort_order")
      .eq("active", true)
      .order("audience")
      .order("sort_order");
    if (e) throw new Error(e.message);
    setSubscriptionPlans((data || []) as (SubscriptionPlan & { is_default?: boolean })[]);
  }, []);

  const loadUsers = useCallback(async () => {
    const { data, error: e } = await supabase
      .from("profiles")
      .select("id, email, full_name, role, created_at, subscription_plan_id, coach_approval_status")
      .order("created_at", { ascending: false })
      .limit(200);
    if (e) throw new Error(e.message);
    setUsers((data || []) as ProfileRow[]);
  }, []);

  const loadUsage = useCallback(async () => {
    const { data: convs, error: e } = await supabase
      .from("conversations")
      .select("id, user_id, client_name, tokens_input, tokens_output, llm_model, started_at")
      .order("started_at", { ascending: false })
      .limit(100);
    if (e) throw new Error(e.message);
    const rows = convs || [];
    const userIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
    const profileById = new Map<string, { email: string | null; full_name: string | null }>();
    if (userIds.length) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, email, full_name")
        .in("id", userIds);
      for (const p of profiles || []) {
        profileById.set(p.id, { email: p.email, full_name: p.full_name });
      }
    }
    setUsageRows(
      rows.map((r) => {
        const prof = profileById.get(r.user_id as string);
        return {
          ...r,
          user_email: prof?.email ?? null,
          user_name: prof?.full_name ?? null,
        };
      }) as typeof usageRows
    );
  }, []);

  const loadEmbeddingUsage = useCallback(async () => {
    const { data: events, error: e } = await supabase
      .from("embedding_usage_events")
      .select("id, created_at, profile_id, library_id, conversation_id, purpose, model_id, tokens")
      .order("created_at", { ascending: false })
      .limit(500);
    if (e) throw new Error(e.message);
    const rows = events || [];
    const profileIds = [...new Set(rows.map((r) => r.profile_id).filter(Boolean))] as string[];
    const profileById = new Map<string, string | null>();
    if (profileIds.length) {
      const { data: profiles } = await supabase.from("profiles").select("id, email").in("id", profileIds);
      for (const p of profiles || []) {
        profileById.set(p.id, p.email);
      }
    }
    setEmbeddingRows(
      rows.map((r) => ({
        ...r,
        tokens: Number(r.tokens) || 0,
        user_email: r.profile_id ? profileById.get(r.profile_id) ?? null : null,
      }))
    );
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
        if (active === "usage") {
          await Promise.all([loadUsage(), loadEmbeddingUsage(), loadModels()]);
        }
        if (active === "libraries") await loadFailedDocs();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Load failed");
      }
    };
    void run();
  }, [
    active,
    loadModels,
    loadSettings,
    loadEnvHint,
    loadPlans,
    loadUsers,
    loadUsage,
    loadEmbeddingUsage,
    loadFailedDocs,
    runHealthChecks,
  ]);

  async function saveProvider() {
    setError(null);
    setOk(null);
    try {
      await upsertLlmSettings({ provider: llmProvider });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save provider.");
      return;
    }
    await clearRuntimeCache();
    await loadEnvHint();
    setOk("Provider saved. This stays set across server restarts.");
  }

  async function saveGenerationDefaults() {
    setError(null);
    setOk(null);
    const n = Math.floor(Number(maxOutputTokens));
    if (!Number.isFinite(n) || n < 1 || n > 8192) {
      setError("Max output tokens must be between 1 and 8192.");
      return;
    }
    try {
      await upsertLlmSettings({ max_output_tokens: n });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save generation defaults.");
      return;
    }
    await clearRuntimeCache();
    await loadEnvHint();
    setOk("Generation defaults saved. Applies to the next chat reply on the server.");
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
      await upsertLlmSettings({ provider });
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

  const filteredUsers = users.filter((u) => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return true;
    return (u.email || "").toLowerCase().includes(q) || (u.full_name || "").toLowerCase().includes(q);
  });

  const pricingByModelId = React.useMemo(() => buildPricingByModelId(models), [models]);
  const chatPricingFallback = React.useMemo(() => defaultChatPricing(models), [models]);
  const embedPricingFallback = React.useMemo(() => defaultEmbeddingPricing(models), [models]);

  const embeddingTotals = React.useMemo(() => {
    return embeddingRows.reduce(
      (acc, r) => {
        acc.calls += 1;
        acc.tokens += r.tokens;
        acc.usd +=
          estimateUsdForTokens(r.model_id, r.tokens, 0, pricingByModelId, embedPricingFallback) ?? 0;
        return acc;
      },
      { calls: 0, tokens: 0, usd: 0 }
    );
  }, [embeddingRows, pricingByModelId, embedPricingFallback]);

  const embeddingByPurpose = React.useMemo(() => {
    const map = new Map<string, { purpose: string; calls: number; tokens: number; usd: number }>();
    for (const r of embeddingRows) {
      const key = r.purpose || "other";
      const cur = map.get(key) || { purpose: key, calls: 0, tokens: 0, usd: 0 };
      cur.calls += 1;
      cur.tokens += r.tokens;
      cur.usd += estimateUsdForTokens(r.model_id, r.tokens, 0, pricingByModelId, embedPricingFallback) ?? 0;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.tokens - a.tokens);
  }, [embeddingRows, pricingByModelId, embedPricingFallback]);

  const embeddingByProfile = React.useMemo(() => {
    const map = new Map<string, { email: string; calls: number; tokens: number; usd: number }>();
    for (const r of embeddingRows) {
      const key = r.profile_id || "unknown";
      const label = r.user_email || (r.profile_id ? r.profile_id.slice(0, 8) : "Unknown");
      const cur = map.get(key) || { email: label, calls: 0, tokens: 0, usd: 0 };
      cur.calls += 1;
      cur.tokens += r.tokens;
      cur.usd += estimateUsdForTokens(r.model_id, r.tokens, 0, pricingByModelId, embedPricingFallback) ?? 0;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.usd - a.usd || b.tokens - a.tokens);
  }, [embeddingRows, pricingByModelId, embedPricingFallback]);

  const usageTotals = usageRows.reduce(
    (acc, r) => {
      acc.in += Number(r.tokens_input) || 0;
      acc.out += Number(r.tokens_output) || 0;
      const c =
        estimateUsdForTokens(
          r.llm_model,
          Number(r.tokens_input) || 0,
          Number(r.tokens_output) || 0,
          pricingByModelId,
          chatPricingFallback
        ) ?? 0;
      acc.usd += c;
      return acc;
    },
    { in: 0, out: 0, usd: 0 }
  );

  const usageByModel = React.useMemo(() => {
    const map = new Map<
      string,
      { model: string; sessions: number; tokens_in: number; tokens_out: number; usd: number }
    >();
    for (const r of usageRows) {
      const key = r.llm_model || "(unknown)";
      const cur = map.get(key) || { model: key, sessions: 0, tokens_in: 0, tokens_out: 0, usd: 0 };
      cur.sessions += 1;
      cur.tokens_in += Number(r.tokens_input) || 0;
      cur.tokens_out += Number(r.tokens_output) || 0;
      const est =
        estimateUsdForTokens(
          r.llm_model,
          Number(r.tokens_input) || 0,
          Number(r.tokens_output) || 0,
          pricingByModelId,
          chatPricingFallback
        ) ?? 0;
      cur.usd += est;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => a.usd - b.usd);
  }, [usageRows, pricingByModelId, chatPricingFallback]);

  const chatModelsByListPrice = React.useMemo(() => {
    return models
      .filter((m) => m.purpose === "chat" || m.purpose === "debrief")
      .map((m) => ({
        ...m,
        blended: blendedUsdPerMillionTokens(m),
      }))
      .filter((m) => m.blended != null)
      .sort((a, b) => (a.blended ?? 0) - (b.blended ?? 0));
  }, [models]);

  const usageByUser = React.useMemo(() => {
    const map = new Map<
      string,
      {
        user_id: string;
        email: string;
        name: string | null;
        sessions: number;
        tokens_in: number;
        tokens_out: number;
        usd: number;
      }
    >();
    for (const r of usageRows) {
      const key = r.user_id;
      const label = r.user_email || r.user_id.slice(0, 8);
      const cur = map.get(key) || {
        user_id: key,
        email: label,
        name: r.user_name,
        sessions: 0,
        tokens_in: 0,
        tokens_out: 0,
        usd: 0,
      };
      cur.sessions += 1;
      cur.tokens_in += Number(r.tokens_input) || 0;
      cur.tokens_out += Number(r.tokens_output) || 0;
      cur.usd +=
        estimateUsdForTokens(
          r.llm_model,
          Number(r.tokens_input) || 0,
          Number(r.tokens_output) || 0,
          pricingByModelId,
          chatPricingFallback
        ) ?? 0;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.usd - a.usd || b.tokens_in + b.tokens_out - (a.tokens_in + a.tokens_out));
  }, [usageRows, pricingByModelId, chatPricingFallback]);

  function priceDraftFor(m: LlmModelRow): { in: string; out: string } {
    if (priceDraft[m.id]) return priceDraft[m.id];
    return {
      in: m.price_usd_per_million_input != null ? String(m.price_usd_per_million_input) : "",
      out: m.price_usd_per_million_output != null ? String(m.price_usd_per_million_output) : "",
    };
  }

  async function saveModelPricing(m: LlmModelRow) {
    const d = priceDraftFor(m);
    setError(null);
    setOk(null);
    const { error: e } = await supabase
      .from("llm_models")
      .update({
        price_usd_per_million_input: d.in === "" ? null : Number(d.in),
        price_usd_per_million_output: d.out === "" ? null : Number(d.out),
        updated_at: new Date().toISOString(),
      })
      .eq("id", m.id);
    if (e) {
      setError(e.message);
      return;
    }
    setOk(`Saved list prices for ${m.display_name}.`);
    await loadModels();
  }

  if (matchPath({ path: appPath("/admin/limits"), end: true }, location.pathname)) {
    return <Navigate to={appPath("/admin/plans")} replace />;
  }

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
          {active === "tickets" && "Tickets"}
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
                  {runtimeHint.chat_model || "—"} · embedding: {runtimeHint.embedding_model || "—"} · max out:{" "}
                  {runtimeHint.max_output_tokens ?? "—"} tokens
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
            <div style={card}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Generation defaults</div>
              <p style={{ fontSize: 13, color: "#6B7280", marginTop: 0, lineHeight: 1.55 }}>
                Caps how long each <strong>chat</strong> reply can be (Gemini, Groq, DeepSeek, Kimi). Trainee monthly
                token limits on Plans are separate. Stored in the portal; overrides <code>GEMINI_MAX_OUTPUT_TOKENS</code>{" "}
                in <code>.env</code> when set here.
              </p>
              <label style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                Max output tokens per reply (1–8192)
              </label>
              <input
                type="number"
                min={1}
                max={8192}
                step={1}
                value={maxOutputTokens}
                onChange={(e) => setMaxOutputTokens(Number(e.target.value))}
                style={{ ...inputStyle, maxWidth: 160, marginBottom: 12 }}
              />
              <button type="button" onClick={() => void saveGenerationDefaults()} style={btnPrimary}>
                Save generation defaults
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
                  <li>
                    <code>GEMINI_MAX_OUTPUT_TOKENS</code> in .env:{" "}
                    <code>{envHint.max_output_tokens ?? "(not set — portal default used)"}</code>
                  </li>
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
              <p style={{ fontSize: 13, color: "#6B7280", marginTop: 0, lineHeight: 1.55 }}>
                Set one default per purpose. Enter <strong>list price USD per 1M tokens</strong> (from your provider pricing page) —
                Usage uses these for cost estimates. API keys stay in <code>.env</code>.
              </p>
              <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #E2DFD6" }}>
                    <th style={{ padding: 8 }}>Name</th>
                    <th style={{ padding: 8 }}>Model ID</th>
                    <th style={{ padding: 8 }}>Purpose</th>
                    <th style={{ padding: 8 }}>$ / 1M in</th>
                    <th style={{ padding: 8 }}>$ / 1M out</th>
                    <th style={{ padding: 8 }} />
                  </tr>
                </thead>
                <tbody>
                  {models.map((m) => {
                    const pd = priceDraftFor(m);
                    return (
                      <tr key={m.id} style={{ borderBottom: "1px solid #EFEBE3" }}>
                        <td style={{ padding: 8 }}>{m.display_name}</td>
                        <td style={{ padding: 8, fontFamily: "monospace", fontSize: 12 }}>{m.model_id}</td>
                        <td style={{ padding: 8 }}>{m.purpose}</td>
                        <td style={{ padding: 8 }}>
                          <input
                            type="number"
                            step="0.001"
                            min={0}
                            style={{ ...inputStyle, width: 88, padding: "6px 8px", fontSize: 12 }}
                            value={pd.in}
                            onChange={(e) =>
                              setPriceDraft((prev) => ({
                                ...prev,
                                [m.id]: { ...priceDraftFor(m), in: e.target.value },
                              }))
                            }
                          />
                        </td>
                        <td style={{ padding: 8 }}>
                          <input
                            type="number"
                            step="0.001"
                            min={0}
                            style={{ ...inputStyle, width: 88, padding: "6px 8px", fontSize: 12 }}
                            value={pd.out}
                            onChange={(e) =>
                              setPriceDraft((prev) => ({
                                ...prev,
                                [m.id]: { ...priceDraftFor(m), out: e.target.value },
                              }))
                            }
                          />
                        </td>
                        <td style={{ padding: 8, whiteSpace: "nowrap" }}>
                          <button
                            type="button"
                            style={{ ...btnPrimary, marginRight: 6, marginBottom: 4 }}
                            onClick={() => void saveModelPricing(m)}
                          >
                            Save $ rates
                          </button>
                          {m.is_default ? (
                            <span style={{ color: "#2F5233", fontWeight: 700 }}>Default</span>
                          ) : (
                            <button type="button" style={btnPrimary} onClick={() => void setDefaultModel(m.id, m.purpose)}>
                              Make default
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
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
                    <th style={{ padding: 8 }}>Coach status</th>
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
                        {u.role === "coach"
                          ? u.coach_approval_status || "approved"
                          : "—"}
                      </td>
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
          <>
            <div style={card}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Embedding usage (RAG indexing + search)</div>
              <p style={{ margin: "0 0 12px", fontSize: 13, color: "#6B7280", lineHeight: 1.5 }}>
                Each call to <code>/api/embeddings</code> (coach <strong>Prepare materials</strong>, trainee RAG search,
                debrief playbook). Priced from embedding model <strong>$/1M input</strong> on Models. Requires{" "}
                <code>phase11_embedding_usage.sql</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code> on the API server. Last{" "}
                {embeddingRows.length || 0} events (max 500).
              </p>
              {embeddingRows.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "#6B7280" }}>
                  No embedding events yet — prepare a coach library or run a RAG practice session after phase11 is applied.
                </p>
              ) : (
                <>
                  <p style={{ margin: "0 0 12px", fontSize: 13, color: NAVY }}>
                    Sample total: <strong>{embeddingTotals.calls}</strong> API calls ·{" "}
                    <strong>{embeddingTotals.tokens.toLocaleString()}</strong> tokens (est.) · est.{" "}
                    <strong>{formatUsd(embeddingTotals.usd)}</strong>
                  </p>
                  <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse", marginBottom: 14 }}>
                    <thead>
                      <tr style={{ textAlign: "left", borderBottom: "1px solid #E2DFD6" }}>
                        <th style={{ padding: 6 }}>Purpose</th>
                        <th style={{ padding: 6 }}>Calls</th>
                        <th style={{ padding: 6 }}>Tokens (est.)</th>
                        <th style={{ padding: 6 }}>Est. cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {embeddingByPurpose.map((row) => (
                        <tr key={row.purpose} style={{ borderBottom: "1px solid #EFEBE3" }}>
                          <td style={{ padding: 6 }}>{embeddingPurposeLabel(row.purpose)}</td>
                          <td style={{ padding: 6 }}>{row.calls}</td>
                          <td style={{ padding: 6 }}>{row.tokens.toLocaleString()}</td>
                          <td style={{ padding: 6 }}>{formatUsd(row.usd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ fontWeight: 600, marginBottom: 6, fontSize: 13 }}>By account (this sample)</div>
                  <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse", marginBottom: 14 }}>
                    <thead>
                      <tr style={{ textAlign: "left", borderBottom: "1px solid #E2DFD6" }}>
                        <th style={{ padding: 6 }}>User</th>
                        <th style={{ padding: 6 }}>Calls</th>
                        <th style={{ padding: 6 }}>Tokens</th>
                        <th style={{ padding: 6 }}>Est.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {embeddingByProfile.slice(0, 12).map((row) => (
                        <tr key={row.email} style={{ borderBottom: "1px solid #EFEBE3" }}>
                          <td style={{ padding: 6 }}>{row.email}</td>
                          <td style={{ padding: 6 }}>{row.calls}</td>
                          <td style={{ padding: 6 }}>{row.tokens.toLocaleString()}</td>
                          <td style={{ padding: 6 }}>{formatUsd(row.usd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ fontWeight: 600, marginBottom: 6, fontSize: 13 }}>Recent embedding calls</div>
                  <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ textAlign: "left", borderBottom: "1px solid #E2DFD6" }}>
                        <th style={{ padding: 6 }}>When</th>
                        <th style={{ padding: 6 }}>User</th>
                        <th style={{ padding: 6 }}>Purpose</th>
                        <th style={{ padding: 6 }}>Tokens</th>
                        <th style={{ padding: 6 }}>Model</th>
                        <th style={{ padding: 6 }}>Est.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {embeddingRows.slice(0, 25).map((r) => (
                        <tr key={r.id} style={{ borderBottom: "1px solid #EFEBE3" }}>
                          <td style={{ padding: 6, whiteSpace: "nowrap" }}>
                            {new Date(r.created_at).toLocaleString()}
                          </td>
                          <td style={{ padding: 6, fontSize: 11 }}>{r.user_email || "—"}</td>
                          <td style={{ padding: 6 }}>{embeddingPurposeLabel(r.purpose)}</td>
                          <td style={{ padding: 6 }}>{r.tokens}</td>
                          <td style={{ padding: 6, fontFamily: "monospace", fontSize: 10 }}>{r.model_id}</td>
                          <td style={{ padding: 6 }}>
                            {formatUsd(
                              estimateUsdForTokens(
                                r.model_id,
                                r.tokens,
                                0,
                                pricingByModelId,
                                embedPricingFallback
                              )
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
            <div style={card}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Cost by chat model (list price)</div>
              <p style={{ margin: "0 0 12px", fontSize: 13, color: "#6B7280", lineHeight: 1.5 }}>
                Estimated USD from token counts × rates on <strong>Models</strong> (practice chat + debrief). Last 100
                sessions only.
              </p>
              {chatModelsByListPrice.length > 0 ? (
                <p style={{ margin: "0 0 10px", fontSize: 13, color: NAVY }}>
                  Cheapest chat list price (blended ~65% in / 35% out):{" "}
                  <strong>{chatModelsByListPrice[0]?.display_name}</strong> (
                  {formatUsd(chatModelsByListPrice[0]?.blended ?? null)} / 1M tokens at list rates)
                </p>
              ) : (
                <p style={{ margin: "0 0 10px", fontSize: 12, color: "#7A2E3A" }}>
                  Run <code>phase10_llm_model_pricing.sql</code> and set $/1M rates on Models.
                </p>
              )}
              <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse", marginBottom: 8 }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #E2DFD6" }}>
                    <th style={{ padding: 6 }}>Model used (sessions)</th>
                    <th style={{ padding: 6 }}>Sessions</th>
                    <th style={{ padding: 6 }}>Tokens in / out</th>
                    <th style={{ padding: 6 }}>Est. cost</th>
                  </tr>
                </thead>
                <tbody>
                  {usageByModel.length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ padding: 6, color: "#6B7280" }}>
                        No usage yet.
                      </td>
                    </tr>
                  ) : (
                    usageByModel.map((row) => (
                      <tr key={row.model} style={{ borderBottom: "1px solid #EFEBE3" }}>
                        <td style={{ padding: 6, fontFamily: "monospace", fontSize: 11 }}>{row.model}</td>
                        <td style={{ padding: 6 }}>{row.sessions}</td>
                        <td style={{ padding: 6 }}>
                          {row.tokens_in} / {row.tokens_out}
                        </td>
                        <td style={{ padding: 6, fontWeight: 600 }}>{formatUsd(row.usd)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div style={card}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Totals by trainee (this sample)</div>
              <p style={{ margin: "0 0 12px", fontSize: 13, color: "#6B7280", lineHeight: 1.5 }}>
                <strong>Trainee tier</strong> caps compare to token totals. Rows are grouped by <strong>trainee account</strong>{" "}
                (email). Est. cost uses each session&apos;s <code>llm_model</code> and your Models price table.
              </p>
              {usageByUser.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "#6B7280" }}>No conversations yet.</p>
              ) : (
                <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid #E2DFD6" }}>
                      <th style={{ padding: 6 }}>Trainee</th>
                      <th style={{ padding: 6 }}>Sessions</th>
                      <th style={{ padding: 6 }}>Tokens in</th>
                      <th style={{ padding: 6 }}>Tokens out</th>
                      <th style={{ padding: 6 }}>Est. cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usageByUser.map((u) => (
                      <tr key={u.user_id} style={{ borderBottom: "1px solid #EFEBE3" }}>
                        <td style={{ padding: 6 }}>
                          {u.email}
                          {u.name && u.name !== u.email ? (
                            <span style={{ color: "#6B7280" }}> · {u.name}</span>
                          ) : null}
                        </td>
                        <td style={{ padding: 6 }}>{u.sessions}</td>
                        <td style={{ padding: 6 }}>{u.tokens_in}</td>
                        <td style={{ padding: 6 }}>{u.tokens_out}</td>
                        <td style={{ padding: 6 }}>{formatUsd(u.usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p style={{ margin: "12px 0 0", fontSize: 12, color: "#6B7280" }}>
                Sample total (last 100 sessions): {usageTotals.in} in / {usageTotals.out} out · est.{" "}
                <strong>{formatUsd(usageTotals.usd)}</strong>
              </p>
            </div>
            <div style={card}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Recent sessions (detail)</div>
              <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #E2DFD6" }}>
                    <th style={{ padding: 6 }}>Trainee</th>
                    <th style={{ padding: 6 }}>AI client</th>
                    <th style={{ padding: 6 }}>In</th>
                    <th style={{ padding: 6 }}>Out</th>
                    <th style={{ padding: 6 }}>Model</th>
                    <th style={{ padding: 6 }}>Est.</th>
                    <th style={{ padding: 6 }}>Started</th>
                  </tr>
                </thead>
                <tbody>
                  {usageRows.map((r) => (
                    <tr key={r.id} style={{ borderBottom: "1px solid #EFEBE3" }}>
                      <td style={{ padding: 6 }}>{r.user_email || r.user_id.slice(0, 8)}</td>
                      <td style={{ padding: 6 }}>{r.client_name || "—"}</td>
                      <td style={{ padding: 6 }}>{r.tokens_input}</td>
                      <td style={{ padding: 6 }}>{r.tokens_output}</td>
                      <td style={{ padding: 6 }}>{r.llm_model || "—"}</td>
                      <td style={{ padding: 6 }}>
                        {formatUsd(
                          estimateUsdForTokens(
                            r.llm_model,
                            Number(r.tokens_input) || 0,
                            Number(r.tokens_output) || 0,
                            pricingByModelId,
                            chatPricingFallback
                          )
                        )}
                      </td>
                      <td style={{ padding: 6, whiteSpace: "nowrap" }}>
                        {r.started_at ? new Date(r.started_at).toLocaleDateString() : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {active === "tickets" && <AdminTickets profileId={profileId} />}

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

      </div>
    </AdminShell>
  );
}