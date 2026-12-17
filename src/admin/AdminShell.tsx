import React from "react";
import { Link } from "react-router-dom";
import { Activity, BookOpen, Gauge, LifeBuoy, LogOut, Settings, Users } from "lucide-react";
import { appPath } from "../routes";
import { NAVY, CREAM, GOLD } from "../theme";
import { UnreadBadge, useSupportUnread } from "../support/useSupportUnread";

export type AdminNavKey = "dashboard" | "models" | "users" | "plans" | "usage" | "libraries" | "tickets";

type Props = {
  active: AdminNavKey;
  onSignOut: () => void;
  children: React.ReactNode;
};

const navItems: { key: AdminNavKey; to: string; label: string; icon: typeof Activity }[] = [
  { key: "dashboard", to: appPath("/admin"), label: "Dashboard", icon: Activity },
  { key: "models", to: appPath("/admin/models"), label: "Models", icon: Settings },
  { key: "users", to: appPath("/admin/users"), label: "Users", icon: Users },
  { key: "plans", to: appPath("/admin/plans"), label: "Plans", icon: Settings },
  { key: "usage", to: appPath("/admin/usage"), label: "Usage", icon: Gauge },
  { key: "libraries", to: appPath("/admin/libraries"), label: "Libraries", icon: BookOpen },
  { key: "tickets", to: appPath("/admin/tickets"), label: "Tickets", icon: LifeBuoy },
];

export default function AdminShell({ active, onSignOut, children }: Props) {
  const unread = useSupportUnread();
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        background: CREAM,
        color: NAVY,
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      <aside
        style={{
          width: 240,
          flexShrink: 0,
          background: "#0A1628",
          color: "#fff",
          display: "flex",
          flexDirection: "column",
          padding: "22px 16px",
          boxSizing: "border-box",
        }}
      >
        <div style={{ fontFamily: "Georgia, serif", fontSize: 22, fontWeight: 700, marginBottom: 8 }}>Arena</div>
        <div style={{ fontSize: 11, color: GOLD, fontWeight: 700, marginBottom: 24, letterSpacing: "0.06em" }}>
          ADMIN PORTAL
        </div>
        <nav style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const on = active === item.key;
            return (
              <Link
                key={item.key}
                to={item.to}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "10px 12px",
                  borderRadius: 8,
                  textDecoration: "none",
                  color: on ? NAVY : "rgba(255,255,255,0.85)",
                  background: on ? GOLD : "transparent",
                  fontWeight: on ? 700 : 500,
                  fontSize: 14,
                }}
              >
                <Icon size={18} />
                <span style={{ position: "relative" }}>
                  {item.label}
                  {item.key === "tickets" && <UnreadBadge count={unread.count} />}
                </span>
              </Link>
            );
          })}
        </nav>
        <button
          type="button"
          onClick={onSignOut}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginTop: 16,
            padding: "10px 12px",
            border: "1px solid rgba(255,255,255,0.2)",
            borderRadius: 8,
            background: "transparent",
            color: "#fff",
            cursor: "pointer",
            fontFamily: "inherit",
            fontSize: 13,
          }}
        >
          <LogOut size={16} />
          Sign out
        </button>
      </aside>
      <main style={{ flex: 1, minWidth: 0, padding: "28px 32px", boxSizing: "border-box" }}>{children}</main>
    </div>
  );
}