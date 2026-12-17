import React, { useEffect, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { logLoginEvent } from "../auth/logLoginEvent";
import { supabase } from "../supabaseClient";
import { appPath } from "../routes";
import { NAVY, ACCENT as GOLD, CREAM } from "../theme";

const LOGIN_TIMEOUT_MS = 20_000;

function withTimeout<T>(promise: PromiseLike<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(
        new Error(
          `${label} timed out after ${Math.round(ms / 1000)}s. Check your connection to Supabase and try again.`
        )
      );
    }, ms);
    Promise.resolve(promise).then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function profileIsAdmin(userId: string): Promise<boolean> {
  const { data, error } = await withTimeout(
    supabase.from("profiles").select("role").eq("id", userId).maybeSingle(),
    LOGIN_TIMEOUT_MS,
    "Admin role check"
  );
  if (error || !data) return false;
  return data.role === "admin";
}

export default function AdminAuth() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(async ({ data }) => {
      const session = data.session;
      if (cancelled || !session?.user?.id) return;
      try {
        if (await profileIsAdmin(session.user.id)) {
          if (!cancelled) navigate(appPath("/admin"), { replace: true });
        }
      } catch {
        /* ignore auto-redirect failures; user can log in manually */
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      // Don't block the login button on background role checks.
      if (!session?.user?.id) return;
      void profileIsAdmin(session.user.id)
        .then((ok) => {
          if (!cancelled && ok) navigate(appPath("/admin"), { replace: true });
        })
        .catch(() => {
          /* ignore */
        });
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [navigate]);

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { data, error: signErr } = await withTimeout(
        supabase.auth.signInWithPassword({ email, password }),
        LOGIN_TIMEOUT_MS,
        "Login"
      );
      if (signErr) throw signErr;
      const uid = data.user?.id;
      if (!uid) throw new Error("Login succeeded but no user id.");
      const ok = await profileIsAdmin(uid);
      if (!ok) {
        await supabase.auth.signOut();
        throw new Error("This account does not have admin access. Use the main app login for trainee or coach.");
      }
      void logLoginEvent(supabase, { source: "admin" });
      navigate(appPath("/admin"), { replace: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unable to log in.";
      setError(
        /failed to fetch|networkerror|timed out/i.test(msg)
          ? `${msg} Your browser reached Supabase earlier, but auth/profile is slow or blocked — retry, disable VPN/extensions, or confirm the project is Active.`
          : msg
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: CREAM,
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      <div style={{ width: "100%", maxWidth: 400, padding: 32 }}>
        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <img
            src="/arena-logo-128.png"
            alt=""
            width={48}
            height={48}
            decoding="async"
            style={{ display: "block", margin: "0 auto 12px" }}
          />
          <h1 style={{ fontFamily: "Georgia, serif", fontSize: 26, margin: 0, color: NAVY }}>Arena Admin</h1>
          <p style={{ color: "#6B7280", fontSize: 13, marginTop: 8 }}>
            Platform operators only — no public sign-up here.
          </p>
        </div>

        <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <input
            type="email"
            placeholder="Admin email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="username"
            style={inputStyle}
          />
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
            autoComplete="current-password"
            style={inputStyle}
          />
          {error && (
            <div style={{ background: "#FCE4E4", color: "#7A2E3A", padding: "9px 12px", borderRadius: 7, fontSize: 13 }}>
              {error}
            </div>
          )}
          <button type="submit" disabled={loading} style={primaryBtn(loading)}>
            {loading ? "Please wait…" : "Log in to admin"}
          </button>
        </form>

        <p style={{ textAlign: "center", fontSize: 13, color: "#6B7280", marginTop: 22 }}>
          <Link to="/" style={{ color: NAVY, fontWeight: 600 }}>
            Back to Arena
          </Link>
          {" · "}
          <Link to={appPath()} style={{ color: NAVY, fontWeight: 600 }}>
            Trainee / coach app
          </Link>
        </p>
      </div>
    </div>
  );
}

const inputStyle: CSSProperties = {
  padding: "11px 12px",
  borderRadius: 8,
  border: "1px solid #E2DFD6",
  fontSize: 14,
  fontFamily: "inherit",
  boxSizing: "border-box",
  width: "100%",
};

function primaryBtn(loading: boolean): CSSProperties {
  return {
    width: "100%",
    padding: "12px",
    borderRadius: 8,
    border: "none",
    background: GOLD,
    color: NAVY,
    fontWeight: 700,
    fontSize: 14,
    cursor: loading ? "not-allowed" : "pointer",
    opacity: loading ? 0.6 : 1,
  };
}