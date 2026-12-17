import React, { useState } from "react";
import SupportInbox from "../support/SupportInbox";
import { CREAM, GOLD, NAVY } from "../theme";

type Props = {
  status: "pending" | "rejected";
  profileId: string;
  email?: string | null;
  onSignOut: () => void;
  onRefresh: () => void;
};

export default function CoachPendingApproval({
  status,
  profileId,
  email,
  onSignOut,
  onRefresh,
}: Props) {
  const [showSupport, setShowSupport] = useState(false);
  const isPending = status === "pending";

  return (
    <div
      style={{
        minHeight: "100vh",
        background: CREAM,
        padding: "24px 16px 48px",
        fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
      }}
    >
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <div
          style={{
            background: "#fff",
            border: "1px solid #E2DFD6",
            borderRadius: 14,
            padding: 28,
            boxShadow: "0 8px 28px rgba(10,22,40,0.08)",
            marginBottom: showSupport ? 20 : 0,
          }}
        >
          <h1 style={{ margin: "0 0 10px", fontFamily: "Georgia, serif", fontSize: 24, color: NAVY }}>
            {isPending ? "Coach account pending approval" : "Coach access not approved"}
          </h1>
          <p style={{ margin: "0 0 16px", fontSize: 14, color: "#4B5563", lineHeight: 1.55 }}>
            {isPending ? (
              <>
                Thanks for signing up{email ? ` as ${email}` : ""}. An Arena admin will review your coach
                account before you can use libraries and students. You&apos;re signed in — use{" "}
                <strong>Contact support</strong> below if you need to reach us while you wait.
              </>
            ) : (
              <>
                Your coach signup was not approved, so the coach dashboard isn&apos;t available. If you think
                this is a mistake, send us a message below — you don&apos;t need access to the rest of the app.
              </>
            )}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {isPending ? (
              <button
                type="button"
                onClick={onRefresh}
                style={{
                  padding: "10px 16px",
                  borderRadius: 8,
                  border: "none",
                  background: GOLD,
                  color: "#fff",
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                Check again
              </button>
            ) : (
              <button
                type="button"
                onClick={onRefresh}
                style={{
                  padding: "10px 16px",
                  borderRadius: 8,
                  border: "1px solid #E2DFD6",
                  background: "#fff",
                  color: NAVY,
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                Check again
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSupport((v) => !v)}
              style={{
                padding: "10px 16px",
                borderRadius: 8,
                border: "none",
                background: showSupport ? "#E8E4DA" : NAVY,
                color: showSupport ? NAVY : "#fff",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              {showSupport ? "Hide support" : "Contact support"}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              style={{
                padding: "10px 16px",
                borderRadius: 8,
                border: "1px solid #E2DFD6",
                background: "#fff",
                color: NAVY,
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              Sign out
            </button>
          </div>
        </div>

        {showSupport ? (
          <div
            style={{
              background: "#fff",
              border: "1px solid #E2DFD6",
              borderRadius: 14,
              padding: 20,
            }}
          >
            <SupportInbox profileId={profileId} />
          </div>
        ) : null}
      </div>
    </div>
  );
}