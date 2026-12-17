type Props = {
  status: "open" | "closed";
  /** Trainee/coach inbox uses friendlier "Resolved" label when closed. */
  closedLabel?: "Closed" | "Resolved";
};

export default function TicketStatusBadge({ status, closedLabel = "Closed" }: Props) {
  const open = status === "open";
  return (
    <span
      style={{
        display: "inline-block",
        padding: "4px 11px",
        borderRadius: 8,
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: "0.04em",
        textTransform: "uppercase",
        color: "#fff",
        background: open ? "#2F7A4B" : "#B42318",
        lineHeight: 1.3,
      }}
    >
      {open ? "Open" : closedLabel}
    </span>
  );
}