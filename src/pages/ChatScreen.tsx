import { useState, type RefObject } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Send, Award, Target, RotateCcw } from "lucide-react";
import { NAVY, GOLD, CREAM } from "../theme";
import SessionDebrief from "../SessionDebrief";
import GradeBadge from "../components/GradeBadge";
import MessageBubble from "../components/MessageBubble";
import TypingIndicator from "../components/TypingIndicator";
import AutoResizeTextarea from "../components/AutoResizeTextarea";
import NotesPanel from "../components/NotesPanel";
import PageHeader from "../components/PageHeader";
import type { GeminiCallResult } from "../api";
import type {
  AgentProfile,
  Aim,
  Challenge,
  ChatMessage,
  Persona,
  Setting,
  UserProfile,
} from "../types/domain";

type ChatScreenProps = {
  himself: AgentProfile;
  client: Persona;
  aim: Aim;
  setting: Setting;
  challenge?: Challenge | null;
  displayMessages: ChatMessage[];
  loading: boolean;
  error: string | null;
  input: string;
  setInput: (value: string) => void;
  sendMessage: () => void;
  canRetryClientReply?: boolean;
  onRetryClientReply?: () => void;
  scrollRef: RefObject<HTMLDivElement | null>;
  onEndSession: () => void;
  resetAll: () => void;
  conversationId: string | null;
  profile: UserProfile | null;
  onMenuToggle?: () => void;
  debriefOpen: boolean;
  setDebriefOpen: (open: boolean) => void;
  callGemini: (systemPrompt: string, messages: ChatMessage[]) => Promise<GeminiCallResult>;
  onSaveDebrief: (payload: unknown) => Promise<void> | void;
  /** Optional: live chat RAG for this session (from picker). */
  ragLibraryId?: string | null;
  /** Post-session coach analysis library — from enrollment, even if picker is None. */
  coachAnalysisLibraryId?: string | null;
  supabase?: SupabaseClient | null;
  traineeProfileId?: string | null;
};

export default function ChatScreen({
  himself,
  client,
  aim,
  setting,
  challenge,
  displayMessages,
  loading,
  error,
  input,
  setInput,
  sendMessage,
  canRetryClientReply = false,
  onRetryClientReply,
  scrollRef,
  onEndSession,
  resetAll,
  conversationId,
  profile,
  onMenuToggle,
  debriefOpen,
  setDebriefOpen,
  callGemini,
  onSaveDebrief,
  ragLibraryId = null,
  coachAnalysisLibraryId = null,
  supabase = null,
  traineeProfileId = null,
}: ChatScreenProps) {
  const [notesOpen, setNotesOpen] = useState(false);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <PageHeader
        brand="back"
        onHome={resetAll}
        onMenuToggle={onMenuToggle}
        title={client.name}
        subtitle={`DISC ${client.disc} · ${aim.key} · ${setting.key}`}
        actions={
          <>
            <GradeBadge grade={client.grade} />
            <button
              type="button"
              onClick={() => setNotesOpen(true)}
              className="arena-topbar-link"
            >
              Notes
            </button>
            <button
              type="button"
              onClick={onEndSession}
              disabled={displayMessages.length === 0}
              style={{
                background: GOLD, color: "#fff", border: "none", borderRadius: 8, padding: "9px 16px", fontWeight: 700, fontSize: 13,
                cursor: displayMessages.length === 0 ? "not-allowed" : "pointer",
                opacity: displayMessages.length === 0 ? 0.5 : 1,
                display: "flex", alignItems: "center", gap: 6, fontFamily: "inherit",
              }}
            >
              <Award size={16} /> End Session
            </button>
          </>
        }
      />

      {challenge?.label && (
        <div className="arena-challenge-banner">
          <Target size={15} strokeWidth={2.2} aria-hidden="true" />
          <span className="arena-challenge-banner-label">Challenge</span>
          <span className="arena-challenge-banner-name">{challenge.label}</span>
        </div>
      )}

      {/* Messages */}
      <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: "20px", background: CREAM }}>
        <div style={{ maxWidth: 640, margin: "0 auto" }}>
          {displayMessages.map((m, i) => (
            <MessageBubble key={i} role={m.role} content={m.content} clientName={client.name} agentName={himself.name} />
          ))}
          {loading && <TypingIndicator name={client.name} />}
          {(error || canRetryClientReply) && (
            <div
              style={{
                background: error ? "#FCE4E4" : "#F7F5F2",
                color: error ? "#7A2E3A" : NAVY,
                border: error ? "1px solid #e8b4b4" : "1px solid #E2DFD6",
                padding: "10px 14px",
                borderRadius: 8,
                fontSize: 13,
                marginTop: 8,
              }}
            >
              {error ? <div style={{ marginBottom: canRetryClientReply ? 10 : 0 }}>{error}</div> : null}
              {canRetryClientReply && onRetryClientReply ? (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                  {!error ? (
                    <span>Waiting for {client.name}&apos;s reply.</span>
                  ) : (
                    <span>Your message is saved — no need to send it again.</span>
                  )}
                  <button
                    type="button"
                    onClick={onRetryClientReply}
                    disabled={loading}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "8px 12px",
                      borderRadius: 8,
                      border: "none",
                      background: GOLD,
                      color: "#fff",
                      fontWeight: 700,
                      fontSize: 13,
                      cursor: loading ? "not-allowed" : "pointer",
                      fontFamily: "inherit",
                      opacity: loading ? 0.6 : 1,
                    }}
                  >
                    <RotateCcw size={15} aria-hidden />
                    Retry client reply
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Input */}
      <div style={{ borderTop: "1px solid #E2DFD6", background: "#fff", padding: "14px 20px" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", display: "flex", gap: 10, alignItems: "flex-end" }}>
          <AutoResizeTextarea
            value={input}
            onChange={setInput}
            onSend={sendMessage}
            placeholder="Type your response as the agent..."
          />
          <button
            onClick={sendMessage}
            disabled={loading || !input.trim()}
            style={{
              background: NAVY, color: "#fff", border: "none", borderRadius: 8, width: 44, height: 44,
              display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
              cursor: loading || !input.trim() ? "not-allowed" : "pointer", opacity: loading || !input.trim() ? 0.5 : 1,
            }}
          >
            <Send size={18} />
          </button>
        </div>
      </div>

      <SessionDebrief
        open={debriefOpen}
        onClose={() => setDebriefOpen(false)}
        onFinished={() => {}}
        himself={himself}
        client={client}
        aim={aim}
        setting={setting}
        displayMessages={displayMessages}
        conversationId={conversationId}
        callAI={callGemini}
        onSaveDebrief={onSaveDebrief}
        ragLibraryId={coachAnalysisLibraryId ?? ragLibraryId}
        supabase={supabase}
        traineeProfileId={traineeProfileId}
      />

      {notesOpen && (
        <NotesPanel
          onClose={() => setNotesOpen(false)}
          conversationId={conversationId}
          profile={profile}
          clientName={client.name}
        />
      )}
    </div>
  );
}
