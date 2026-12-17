import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import { NAVY } from "../theme";
import SupportThread from "../support/SupportThread";
import TicketStatusBadge from "../support/TicketStatusBadge";
import { unreadByTicket } from "../support/useSupportUnread";

type Ticket = {
  id: string;
  user_id: string;
  message: string;
  status: "open" | "closed";
  created_at: string;
  user_last_read_at: string | null;
  admin_last_read_at: string | null;
};

type Person = {
  id: string;
  email: string | null;
  full_name: string | null;
  role: string;
};

type Props = {
  profileId: string;
};

export default function AdminTickets({ profileId }: Props) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [filter, setFilter] = useState<"open" | "all">("open");
  const [openId, setOpenId] = useState<string | null>(null);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    let query = supabase
      .from("support_tickets")
      .select("id, user_id, message, status, created_at, user_last_read_at, admin_last_read_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (filter === "open") query = query.eq("status", "open");
    const { data, error: e } = await query;
    if (e) throw new Error(e.message);
    const rows = (data || []) as Ticket[];
    setTickets(rows);
    const ticketIds = rows.map((t) => t.id);
    if (ticketIds.length) {
      const { data: messages } = await supabase
        .from("support_ticket_messages")
        .select("ticket_id, author_id, created_at")
        .in("ticket_id", ticketIds);
      setUnread(unreadByTicket(rows, messages || [], profileId, true));
    } else {
      setUnread({});
    }
    const ids = [...new Set(rows.map((t) => t.user_id))];
    if (ids.length === 0) {
      setPeople({});
      return;
    }
    const { data: profiles, error: pErr } = await supabase
      .from("profiles")
      .select("id, email, full_name, role")
      .in("id", ids);
    if (pErr) throw new Error(pErr.message);
    const map: Record<string, Person> = {};
    for (const p of (profiles || []) as Person[]) map[p.id] = p;
    setPeople(map);
  }, [filter, profileId]);

  useEffect(() => {
    const refresh = () => void load().catch(() => {});
    window.addEventListener("arena-support-unread", refresh);
    const timer = window.setInterval(refresh, 8000);
    return () => {
      window.removeEventListener("arena-support-unread", refresh);
      window.clearInterval(timer);
    };
  }, [load]);

  useEffect(() => {
    void load().catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : "Couldn't load tickets.";
      setError(
        /support_ticket_messages|support_send_message|schema cache|does not exist/i.test(msg)
          ? "Run supabase/phase13_support_chat.sql in the Supabase SQL editor, then refresh."
          : msg
      );
    });
  }, [load]);

  const open = tickets.find((t) => t.id === openId) || null;
  const person = open ? people[open.user_id] : undefined;
  const who = person?.full_name || person?.email || "User";

  return (
    <div style={card}>
      {open ? (
        <>
          <button type="button" onClick={() => setOpenId(null)} style={backBtn}>
            ← All tickets
          </button>
          <header style={threadHeader}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.25, marginBottom: 4 }}>{who}</div>
              <div style={{ fontSize: 13, color: "#6B7280" }}>
                {person?.role || "user"}
                {person?.email ? ` · ${person.email}` : ""}
              </div>
            </div>
            <TicketStatusBadge status={open.status} />
          </header>
          <SupportThread
            ticketId={open.id}
            profileId={profileId}
            status={open.status}
            canClose
            hideStatusBadge
            closedLabel="Closed"
            peerLabel={who}
            onStatus={(status) =>
              setTickets((rows) => rows.map((t) => (t.id === open.id ? { ...t, status } : t)))
            }
          />
        </>
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", marginBottom: 12 }}>
            <div style={{ fontWeight: 700 }}>Chats with coaches and trainees</div>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value === "all" ? "all" : "open")}
              style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid #E2DFD6", fontFamily: "inherit" }}
            >
              <option value="open">Open</option>
              <option value="all">All</option>
            </select>
          </div>
          {error && <p style={{ color: "#7A2E3A", fontSize: 13 }}>{error}</p>}
          {tickets.length === 0 && !error ? (
            <p style={{ margin: 0, fontSize: 13, color: "#6B7280" }}>No {filter === "open" ? "open " : ""}tickets.</p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {[...tickets].sort((a, b) => (unread[b.id] || 0) - (unread[a.id] || 0)).map((t) => {
                const p = people[t.user_id];
                const name = p?.full_name || p?.email || t.user_id;
                const fresh = unread[t.id] || 0;
                return (
                  <li key={t.id} style={{ borderTop: "1px solid #EFEBE3", background: fresh ? "#FFF1F1" : "transparent" }}>
                    <button type="button" onClick={() => setOpenId(t.id)} style={rowBtn}>
                      <span style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
                        {name}
                        {fresh > 0 && <NewPill count={fresh} />}
                      </span>
                      <span style={{ fontSize: 14 }}>{t.message}</span>
                      <span
                        style={{
                          fontSize: 12,
                          color: "#6B7280",
                          display: "flex",
                          flexWrap: "wrap",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <span>
                          {p?.role || "user"} · {new Date(t.created_at).toLocaleString()}
                        </span>
                        <TicketStatusBadge status={t.status} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

const card: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #E2DFD6",
  borderRadius: 12,
  padding: 18,
};

const backBtn: React.CSSProperties = {
  background: "none",
  border: "none",
  color: NAVY,
  fontWeight: 700,
  cursor: "pointer",
  padding: 0,
  fontFamily: "inherit",
  marginBottom: 10,
};

const threadHeader: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: 12,
  marginBottom: 16,
  paddingBottom: 16,
  borderBottom: "1px solid #EFEBE3",
};

function NewPill({ count }: { count: number }) {
  return (
    <span style={{ background: "#E24B4B", color: "#fff", borderRadius: 999, padding: "2px 7px", fontSize: 11, fontWeight: 800 }}>
      {count} new
    </span>
  );
}

const rowBtn: React.CSSProperties = {
  width: "100%",
  textAlign: "left",
  background: "none",
  border: "none",
  padding: "12px 0",
  cursor: "pointer",
  fontFamily: "inherit",
  color: NAVY,
  display: "flex",
  flexDirection: "column",
  gap: 4,
};
