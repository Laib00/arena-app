import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import { ACCENT, NAVY, inputStyle } from "../theme";
import TicketStatusBadge from "./TicketStatusBadge";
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
  /** Hide status row when parent already shows the badge (e.g. admin detail header). */
  hideStatusBadge?: boolean;
  closedLabel?: "Closed" | "Resolved";
};

const MAX_LEN = 2000;

export default function SupportThread({
  ticketId,
  profileId,
  status,
  onStatus,
  canClose,
  peerLabel,
  hideStatusBadge,
  closedLabel = "Resolved",
}: Props) {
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

  const showToolbar = canClose || !hideStatusBadge;

  return (
    <div>
      {showToolbar && (
        <div style={toolbar}>
          {!hideStatusBadge ? <TicketStatusBadge status={status} closedLabel={closedLabel} /> : <span />}
          {canClose &&
            (status === "open" ? (
              <button type="button" onClick={() => void setClosed("closed")} style={resolveBtn}>
                Mark resolved
              </button>
            ) : (
              <button type="button" onClick={() => void setClosed("open")} style={reopenBtn}>
                Reopen ticket
              </button>
            ))}
        </div>
      )}
      <div style={chatPane}>
        {messages.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: "#6B7280", textAlign: "center" }}>No messages yet.</p>
        ) : (
          messages.map((m) => {
            const mine = m.author_id === profileId;
            return (
              <div key={m.id} style={{ display: "flex", justifyContent: mine ? "flex-end" : "flex-start" }}>
                <div
                  style={{
                    maxWidth: "min(80%, 420px)",
                    background: mine ? NAVY : "#fff",
                    color: mine ? "#fff" : NAVY,
                    borderRadius: 14,
                    padding: "10px 14px",
                    border: mine ? "none" : "1px solid #E8E4DC",
                    boxShadow: mine ? "0 1px 2px rgba(10,22,40,0.12)" : "none",
                  }}
                >
                  <div style={{ fontSize: 11, opacity: mine ? 0.75 : 0.65, marginBottom: 6 }}>
                    {mine ? "You" : peerLabel || "Arena"} · {new Date(m.created_at).toLocaleString()}
                  </div>
                  <div style={{ fontSize: 14, lineHeight: 1.45, whiteSpace: "pre-wrap" }}>{m.body}</div>
                </div>
              </div>
            );
          })
        )}
      </div>
      {status === "closed" && (
        <p style={{ margin: "0 0 12px", fontSize: 12, color: "#6B7280" }}>
          This ticket is resolved. Reopen it to continue the conversation.
        </p>
      )}
      <form onSubmit={(e) => void send(e)} style={{ borderTop: "1px solid #EFEBE3", paddingTop: 14 }}>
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

const toolbar: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 12,
  marginBottom: 14,
  flexWrap: "wrap",
};

const chatPane: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 10,
  marginBottom: 14,
  maxHeight: "min(52vh, 420px)",
  overflowY: "auto",
  padding: 14,
  background: "#F7F5F2",
  borderRadius: 12,
  border: "1px solid #E2DFD6",
};

const actionBtnBase: React.CSSProperties = {
  padding: "8px 14px",
  borderRadius: 8,
  border: "none",
  fontWeight: 700,
  cursor: "pointer",
  fontFamily: "inherit",
  fontSize: 13,
};

const resolveBtn: React.CSSProperties = {
  ...actionBtnBase,
  background: "#B42318",
  color: "#fff",
};

const reopenBtn: React.CSSProperties = {
  ...actionBtnBase,
  background: "#2F7A4B",
  color: "#fff",
};

const sendBtnBase: React.CSSProperties = {
  ...actionBtnBase,
  background: ACCENT,
  color: "#fff",
};

function sendBtn(disabled: boolean): React.CSSProperties {
  return { ...sendBtnBase, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.55 : 1 };
}
