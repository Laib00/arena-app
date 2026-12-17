import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import { GOLD, NAVY, inputStyle } from "../theme";
import { refreshSupportUnread } from "./useSupportUnread";

export type TicketMessage = {
  id: string;
  author_id: string;
  body: string;
  created_at: string;
};

type Props = {
  ticketId: string;
  profileId: string;
  status: "open" | "closed";
  onStatus: (status: "open" | "closed") => void;
  canClose?: boolean;
  peerLabel?: string;
};

const MAX_LEN = 2000;

export default function SupportThread({ ticketId, profileId, status, onStatus, canClose, peerLabel }: Props) {
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase
      .from("support_ticket_messages")
      .select("id, author_id, body, created_at")
      .eq("ticket_id", ticketId)
      .order("created_at", { ascending: true });
    if (e) throw new Error(e.message);
    setMessages((data || []) as TicketMessage[]);
  }, [ticketId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await supabase.rpc("support_mark_read", { p_ticket_id: ticketId });
        refreshSupportUnread();
        await load();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Couldn't open this chat.");
      }
    })();
    const timer = window.setInterval(() => {
      void load().catch(() => {});
    }, 8000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [load, ticketId]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setSending(true);
    setError(null);
    const { error: rpcErr } = await supabase.rpc("support_send_message", {
      p_ticket_id: ticketId,
      p_body: text,
    });
    setSending(false);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setDraft("");
    onStatus("open");
    refreshSupportUnread();
    try {
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sent, but the chat didn't refresh.");
    }
  }

  async function setClosed(next: "open" | "closed") {
    setError(null);
    const { error: e } = await supabase
      .from("support_tickets")
      .update({
        status: next,
        closed_at: next === "closed" ? new Date().toISOString() : null,
        closed_by: next === "closed" ? profileId : null,
      })
      .eq("id", ticketId);
    if (e) {
      setError(e.message);
      return;
    }
    onStatus(next);
    refreshSupportUnread();
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div style={{ fontSize: 12, color: "#6B7280", fontWeight: 700 }}>
          {status === "open" ? "Open" : "Resolved"}
        </div>
        {canClose && (
          status === "open" ? (
            <button type="button" onClick={() => void setClosed("closed")} style={smallBtn}>
              Mark resolved
            </button>
          ) : (
            <button type="button" onClick={() => void setClosed("open")} style={smallBtn}>
              Reopen
            </button>
          )
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
        {messages.map((m) => {
          const mine = m.author_id === profileId;
          return (
            <div key={m.id} style={{ display: "flex", justifyContent: mine ? "flex-end" : "flex-start" }}>
              <div
                style={{
                  maxWidth: "80%",
                  background: mine ? NAVY : "#F3F0EA",
                  color: mine ? "#fff" : NAVY,
                  borderRadius: 12,
                  padding: "8px 12px",
                }}
              >
                <div style={{ fontSize: 11, opacity: 0.7, marginBottom: 4 }}>
                  {mine ? "You" : peerLabel || "Arena"} · {new Date(m.created_at).toLocaleString()}
                </div>
                <div style={{ fontSize: 14, whiteSpace: "pre-wrap" }}>{m.body}</div>
              </div>
            </div>
          );
        })}
      </div>
      <form onSubmit={(e) => void send(e)}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value.slice(0, MAX_LEN))}
          rows={3}
          placeholder="Write a reply"
          style={{ ...inputStyle, resize: "vertical" }}
        />
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
          <button type="submit" disabled={sending || !draft.trim()} style={sendBtn(sending || !draft.trim())}>
            {sending ? "Sending…" : "Reply"}
          </button>
        </div>
      </form>
      {error && <p style={{ color: "#7A2E3A", fontSize: 13 }}>{error}</p>}
    </div>
  );
}

const smallBtn: React.CSSProperties = {
  padding: "6px 12px",
  borderRadius: 8,
  border: "none",
  background: GOLD,
  color: NAVY,
  fontWeight: 700,
  cursor: "pointer",
  fontFamily: "inherit",
  fontSize: 12,
};

function sendBtn(disabled: boolean): React.CSSProperties {
  return { ...smallBtn, color: "#fff", cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.6 : 1 };
}
