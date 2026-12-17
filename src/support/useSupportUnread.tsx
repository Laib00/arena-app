import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabaseClient";

const EVENT = "arena-support-unread";

export function refreshSupportUnread() {
  window.dispatchEvent(new Event(EVENT));
}

type TicketRead = {
  id: string;
  user_id: string;
  status: string;
  user_last_read_at: string | null;
  admin_last_read_at: string | null;
};

type MessageStamp = {
  ticket_id: string;
  author_id: string;
  created_at: string;
};

export function unreadByTicket(
  tickets: TicketRead[],
  messages: MessageStamp[],
  viewerId: string,
  viewerIsAdmin: boolean
): Record<string, number> {
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const counts: Record<string, number> = {};
  for (const message of messages) {
    const ticket = byId.get(message.ticket_id);
    if (!ticket || ticket.status !== "open") continue;
    const adminView = viewerIsAdmin && viewerId !== ticket.user_id;
    const fromTheOtherPerson = adminView
      ? message.author_id === ticket.user_id
      : message.author_id !== viewerId;
    if (!fromTheOtherPerson) continue;
    const readAt = adminView ? ticket.admin_last_read_at : ticket.user_last_read_at;
    if (readAt && new Date(message.created_at).getTime() <= new Date(readAt).getTime()) continue;
    counts[ticket.id] = (counts[ticket.id] || 0) + 1;
  }
  return counts;
}

export type UnreadChat = { id: string; label: string; count: number };

export function useSupportUnread(): { count: number; chats: UnreadChat[] } {
  const [state, setState] = useState<{ count: number; chats: UnreadChat[] }>({ count: 0, chats: [] });

  const load = useCallback(async () => {
    const { data: sessionData } = await supabase.auth.getSession();
    const viewerId = sessionData.session?.user?.id;
    if (!viewerId) {
      setState({ count: 0, chats: [] });
      return;
    }
    const { data: me } = await supabase.from("profiles").select("role").eq("id", viewerId).maybeSingle();
    const isAdmin = me?.role === "admin";
    let ticketQuery = supabase
      .from("support_tickets")
      .select("id, user_id, message, status, user_last_read_at, admin_last_read_at")
      .eq("status", "open");
    if (!isAdmin) ticketQuery = ticketQuery.eq("user_id", viewerId);
    const { data: tickets, error } = await ticketQuery;
    if (error || !tickets) return;
    const rows = tickets as (TicketRead & { message?: string })[];
    if (rows.length === 0) {
      setState({ count: 0, chats: [] });
      return;
    }
    const { data: messages, error: messageError } = await supabase
      .from("support_ticket_messages")
      .select("ticket_id, author_id, created_at")
      .in("ticket_id", rows.map((t) => t.id));
    if (messageError || !messages) return;
    const counts = unreadByTicket(rows, messages as MessageStamp[], viewerId, isAdmin);
    const chats = rows
      .filter((t) => counts[t.id])
      .map((t) => ({ id: t.id, label: t.message || "Help chat", count: counts[t.id] }));
    setState({
      count: chats.reduce((sum, chat) => sum + chat.count, 0),
      chats,
    });
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    const onRefresh = () => void load();
    window.addEventListener(EVENT, onRefresh);
    window.addEventListener("focus", onRefresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(EVENT, onRefresh);
      window.removeEventListener("focus", onRefresh);
    };
  }, [load]);

  return state;
}

export function UnreadBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span
      aria-label={`${count} new`}
      style={{
        marginLeft: 6,
        minWidth: 16,
        height: 16,
        padding: "0 4px",
        borderRadius: 999,
        background: "#E24B4B",
        color: "#fff",
        fontSize: 10,
        fontWeight: 800,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        lineHeight: 1,
        verticalAlign: "middle",
      }}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}
