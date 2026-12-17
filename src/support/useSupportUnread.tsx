import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabaseClient";

const EVENT = "arena-support-unread";

export function refreshSupportUnread() {
  window.dispatchEvent(new Event(EVENT));
}

export function useSupportUnread(): number {
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("support_unread_count");
    if (error) return;
    setCount(Number(data) || 0);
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

  return count;
}

export function UnreadBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span
      aria-label={`${count} new`}
      style={{
        position: "absolute",
        top: -7,
        right: -10,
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
      }}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}
