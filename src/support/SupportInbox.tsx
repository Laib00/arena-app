import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import { CREAM, GOLD, NAVY, inputStyle } from "../theme";
import SupportThread from "./SupportThread";
import { refreshSupportUnread, unreadByTicket } from "./useSupportUnread";

type Ticket = {
  id: string;
  message: string;
  status: "open" | "closed";
  created_at: string;
  user_id: string;
  user_last_read_at: string | null;
  admin_last_read_at: string | null;
};

type Props = {
  profileId: string;
  onBack?: () => void;
};

const MAX_LEN = 2000;

function friendlyTicketError(e: unknown): string {
  const msg = e instanceof Error ? e.message : "Couldn't load your messages.";
  if (/support_ticket_messages|support_send_message|schema cache|does not exist/i.test(msg)) {
    return "Chat replies aren't turned on yet. In Supabase, run supabase/phase13_support_chat.sql, then refresh.";
  }
  if (/support_tickets/i.test(msg)) {
    return "Help isn't turned on in the database yet. Run supabase/phase12_support_tickets.sql, then phase13_support_chat.sql.";
  }
  return msg;
}

export default function SupportInbox({ profileId, onBack }: Props) {
  const [message, setMessage] = useState("");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [latest, setLatest] = useState<Record<string, { body: string; fromOther: boolean }>>({});

  const load = useCallback(async () => {
    const { data, error: e } = await supabase
      .from("support_tickets")
      .select("id, user_id, message, status, created_at, user_last_read_at, admin_last_read_at")
      .eq("user_id", profileId)
      .order("created_at", { ascending: false })
      .limit(30);
    if (e) throw new Error(e.message);
    const rows = (data || []) as Ticket[];
    setTickets(rows);
    if (rows.length) {
      const { data: messages } = await supabase
        .from("support_ticket_messages")
        .select("ticket_id, author_id, created_at, body")
        .in("ticket_id", rows.map((t) => t.id));
      const rowsMessages = (messages || []) as { ticket_id: string; author_id: string; created_at: string; body: string }[];
      setUnread(unreadByTicket(rows, rowsMessages, profileId, false));
      const last: Record<string, { body: string; fromOther: boolean; at: number }> = {};
      for (const m of rowsMessages) {
        const at = new Date(m.created_at).getTime();
        if (!last[m.ticket_id] || at >= last[m.ticket_id].at) {
          last[m.ticket_id] = { body: m.body, fromOther: m.author_id !== profileId, at };
        }
      }
      setLatest(Object.fromEntries(Object.entries(last).map(([id, v]) => [id, { body: v.body, fromOther: v.fromOther }])));
    } else {
      setUnread({});
      setLatest({});
    }
  }, [profileId]);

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
    void load().catch((e: unknown) => setError(friendlyTicketError(e)));
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const text = message.trim();
    if (!text) return;
    setSending(true);
    setError(null);
    const { data, error: insErr } = await supabase
      .from("support_tickets")
      .insert({ user_id: profileId, message: text, status: "open", user_last_read_at: new Date().toISOString() })
      .select("id")
      .single();
    if (insErr || !data) {
      setSending(false);
      setError(friendlyTicketError(insErr || new Error("Couldn't start the chat.")));
      return;
    }
    const { error: msgErr } = await supabase.from("support_ticket_messages").insert({
      ticket_id: data.id,
      author_id: profileId,
      body: text,
    });
    setSending(false);
    if (msgErr) {
      setError(friendlyTicketError(msgErr));
      return;
    }
    setMessage("");
    refreshSupportUnread();
    setOpenId(data.id);
    try {
      await load();
    } catch {
      /* thread still opens */
    }
  }

  const open = tickets.find((t) => t.id === openId) || null;
  const unreadChats = [...tickets]
    .filter((t) => unread[t.id])
    .sort((a, b) => (unread[b.id] || 0) - (unread[a.id] || 0));

  return (
    <div style={{ background: CREAM, color: NAVY, minHeight: onBack ? "100vh" : undefined, padding: onBack ? 28 : 0 }}>
      <div style={{ maxWidth: 680 }}>
        {onBack && (
          <button type="button" onClick={onBack} style={backBtn}>
            ← Back
          </button>
        )}
        <h1 style={{ fontFamily: "Georgia, serif", fontSize: 26, margin: "0 0 8px" }}>Help</h1>
        {!open && unreadChats.length > 0 && (
          <div style={{ ...card, borderColor: "#E7B4B4", background: "#FFF6F6" }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>New replies</div>
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {unreadChats.map((t) => (
                <li key={t.id} style={{ borderTop: "1px solid #F0D5D5" }}>
                  <button type="button" onClick={() => setOpenId(t.id)} style={rowBtn}>
                    <span style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
                      {t.message}
                      <span style={{ background: "#E24B4B", color: "#fff", borderRadius: 999, padding: "2px 7px", fontSize: 11, fontWeight: 800 }}>
                        {unread[t.id]} new
                      </span>
                    </span>
                    <span style={{ fontSize: 12, color: "#7A2E3A" }}>
                      {latest[t.id]?.fromOther ? `Reply: ${snippet(latest[t.id].body)}` : "Open this chat to read the reply"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p style={{ margin: "0 0 16px", fontSize: 14, color: "#6B7280", lineHeight: 1.5 }}>
          Send a note and keep chatting here until it’s resolved.
        </p>
        {error && <div style={{ ...card, borderColor: "#e8b4b4", color: "#7A2E3A" }}>{error}</div>}

        {open ? (
          <div style={card}>
            <button type="button" onClick={() => setOpenId(null)} style={{ ...backBtn, marginBottom: 12 }}>
              ← All messages
            </button>
            <div style={{ fontWeight: 700, marginBottom: 12 }}>{open.message}</div>
            <SupportThread
              ticketId={open.id}
              profileId={profileId}
              status={open.status}
              onStatus={(status) =>
                setTickets((rows) => rows.map((t) => (t.id === open.id ? { ...t, status } : t)))
              }
            />
          </div>
        ) : (
          <>
            <form onSubmit={(e) => void submit(e)} style={card}>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value.slice(0, MAX_LEN))}
                required
                rows={4}
                placeholder="What do you need help with?"
                style={{ ...inputStyle, resize: "vertical", minHeight: 100 }}
              />
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}>
                <button type="submit" disabled={sending || !message.trim()} style={btn(sending || !message.trim())}>
                  {sending ? "Sending…" : "Start chat"}
                </button>
              </div>
            </form>
            <div style={card}>
              <div style={{ fontWeight: 700, marginBottom: 10 }}>Your chats</div>
              {tickets.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "#6B7280" }}>None yet.</p>
              ) : (
                <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                  {[...tickets].sort((a, b) => (unread[b.id] || 0) - (unread[a.id] || 0)).map((t) => {
                    const fresh = unread[t.id] || 0;
                    return (
                    <li key={t.id} style={{ borderTop: "1px solid #EFEBE3", background: fresh ? "#FFF1F1" : "transparent" }}>
                      <button
                        type="button"
                        onClick={() => setOpenId(t.id)}
                        style={rowBtn}
                      >
                        <span style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
                          {t.message}
                          {fresh > 0 && (
                            <span style={{ background: "#E24B4B", color: "#fff", borderRadius: 999, padding: "2px 7px", fontSize: 11, fontWeight: 800 }}>
                              {fresh} new
                            </span>
                          )}
                        </span>
                        {latest[t.id] && (
                          <span style={{ fontSize: 13, color: latest[t.id].fromOther ? "#7A2E3A" : "#6B7280", fontWeight: latest[t.id].fromOther ? 700 : 500 }}>
                            {latest[t.id].fromOther ? "Reply: " : "You: "}
                            {snippet(latest[t.id].body)}
                          </span>
                        )}
                        <span style={{ fontSize: 12, color: "#6B7280" }}>
                          {new Date(t.created_at).toLocaleString()} · {t.status === "open" ? "Open" : "Resolved"}
                        </span>
                      </button>
                    </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const card: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #E2DFD6",
  borderRadius: 12,
  padding: 16,
  marginBottom: 14,
};

const backBtn: React.CSSProperties = {
  background: "none",
  border: "none",
  color: NAVY,
  fontWeight: 700,
  cursor: "pointer",
  padding: 0,
  marginBottom: 16,
  fontFamily: "inherit",
};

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

function snippet(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 90 ? `${clean.slice(0, 90)}…` : clean;
}

function btn(disabled: boolean): React.CSSProperties {
  return {
    padding: "8px 16px",
    borderRadius: 8,
    border: "none",
    background: GOLD,
    color: "#fff",
    fontWeight: 700,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.6 : 1,
    fontFamily: "inherit",
    fontSize: 13,
  };
}
