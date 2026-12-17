import React, { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { X, ArrowRight, Sparkles, BookOpen } from "lucide-react";
import { DISC } from "./constants";
import { buildEvalPrompt } from "./prompts";
import {
  formatRagCoachAnalysisBlock,
  retrieveCoachPlaybookForDebrief,
} from "./rag";
import { NAVY, ACCENT as GOLD } from "./theme";
import { formatAiText } from "./formatAiText";
import type { GeminiCallResult } from "./api";
import { recordLlmUsage } from "./recordLlmUsage";
import { assertTraineeUsageAllowed } from "./trainee/checkTraineeUsage";
import type { AgentProfile, Aim, ChatMessage, Persona, Setting } from "./types/domain";

type EvalSections = Record<string, string>;

type ReflectionItem = {
  question: string;
  answer: string;
};

type ReflectionPayload = {
  version: number;
  items: ReflectionItem[];
};

type DebriefStep = "reflection" | "feedback" | "reflection_update" | "facts" | "suggestions" | "done";

/** Parse OVERALL / STRENGTHS / … blocks from AI suggestions text. */
export function parseEvalSections(text: string | null | undefined): EvalSections | null {
  if (!text || !String(text).trim()) return null;
  const labels = [
    { key: "overall", re: /^OVERALL\s*$/i },
    { key: "strengths", re: /^STRENGTHS\s*$/i },
    { key: "areas_to_improve", re: /^AREAS TO IMPROVE\s*$/i },
    { key: "client_fit", re: /^(CLIENT FIT|INTERVIEWER FIT)\s*$/i },
    { key: "key_recommendation", re: /^KEY RECOMMENDATION\s*$/i },
    { key: "related_topics", re: /^RELATED TOPICS\s*$/i },
  ];
  const lines = String(text).replace(/\r\n/g, "\n").split("\n");
  const sections: EvalSections = {};
  let current: string | null = null;
  let buf: string[] = [];
  const flush = () => {
    if (current) sections[current] = buf.join("\n").trim();
    buf = [];
  };
  for (const line of lines) {
    const matched = labels.find((l) => l.re.test(line.trim()));
    if (matched) {
      flush();
      current = matched.key;
      continue;
    }
    if (current) buf.push(line);
  }
  flush();
  if (!Object.values(sections).some(Boolean)) {
    return { overall: String(text).trim() };
  }
  return sections;
}



export function buildClientFeedbackPrompt(
  himself: AgentProfile,
  client: Persona,
  aim: Aim,
  setting: Setting
): string {
  if (client.industry === "Education") {
    return `You are roleplaying as the interviewer "${client.name}" from an interview practice session — not as a coach or trainer.

You are: ${client.name}, age ${client.age}, ${client.occupation}, DISC ${client.disc} (${DISC[client.disc].name}). Hiring urgency: ${client.needLevel}. Past experience: ${client.badExpReason}.
${client.notes ? `Your built-in interviewer behaviour: ${client.notes}` : ""}
Interview focus: ${aim.key}. Setting: ${setting.key}.
The candidate was: ${himself.name} (grade band: ${himself.studentGrade || "student"}, target: ${himself.targetPath || "n/a"}).

Speak entirely in first person as ${client.name}. Review the transcript and pick 3–5 specific moments that mattered to your impression of the candidate. For each moment:
- Quote or paraphrase what the candidate said/did
- Say how you felt / what you thought as the interviewer (e.g. unclear, impressive, vague, prepared, nervous)

Do NOT coach the candidate. Do NOT say what they should do next. Do NOT use section labels like STRENGTHS or OVERALL. Plain conversational language only. Under 250 words. Do not use markdown or asterisks for bold/italic (no ** or *).`;
  }

  return `You are roleplaying as the client "${client.name}" from a sales practice session — not as a coach or trainer.

You are: ${client.name}, age ${client.age}, ${client.occupation}, DISC ${client.disc} (${DISC[client.disc].name}). Need level: ${client.needLevel}. Past experience: ${client.badExpReason}.
${client.notes ? `Your built-in challenge: ${client.notes}` : ""}
Scenario aim: ${aim.key}. Setting: ${setting.key}.
The trainee agent was: ${himself.name} (${himself.salesStyle} style).

Speak entirely in first person as ${client.name}. Review the transcript and pick 3–5 specific moments that mattered to you emotionally (not every line). For each moment:
- Quote or paraphrase what the agent said/did
- Say how you felt and why (e.g. pressured, respected, confused, trusted, dismissed)

Do NOT coach the agent. Do NOT say what they should do next. Do NOT use section labels like STRENGTHS or OVERALL. Plain conversational language only. Under 250 words. Do not use markdown or asterisks for bold/italic (no ** or *).`;
}

export function buildFactsPrompt(
  himself: AgentProfile,
  client: Persona,
  aim: Aim,
  setting: Setting
): string {
  const trainee = client.industry === "Education" ? "Candidate" : "Agent";
  const other = client.industry === "Education" ? "Interviewer" : "Client";
  return `You are a neutral session observer for practice. You report FACTS and measurements only — never coaching advice, never "you should", never judgment about whether something was good or bad.

Trainee: ${himself.name}. ${other} persona: ${client.name} (grade ${client.grade}, DISC ${client.disc}). Aim: ${aim.key}. Setting: ${setting.key}.

From the transcript, produce plain-text observations with approximate numbers where possible. Use these exact labels on their own lines:
TALK RATIO
KEY BEHAVIOURS OBSERVED

Rules:
- Facts and counts only (e.g. "${trainee} spoke in roughly 65% of turns", "${trainee} asked 4 questions").
- Do not report interruptions — text chat cannot measure cut-ins reliably.
- No recommendations. No praise. No criticism framed as coaching.
- Do not report tone, vocal energy, pitch, volume, speaking rate, or pace — those cannot be measured from a text transcript.
- Put all countable transcript observations under KEY BEHAVIOURS OBSERVED; do not add a third section.
- Under 200 words. No markdown.`;
}

/** First reflection — before seeing counterparty feedback (uncontaminated). */
export const REFLECTION_PROMPTS = [
  "Overall, how do you think this conversation went for the other person?",
  "What was the hardest moment for you, and why?",
  "What do you believe they felt toward you in this meeting (trust, pressure, interest, confusion, etc.)?",
  "What did you try to achieve in this conversation?",
  "If you met them again tomorrow, what would you do differently?",
];

/** After reading counterparty feedback — second learning layer. */
export const REFLECTION_UPDATE_PROMPTS = [
  "Where did your first reflection match what they said they felt?",
  "Where were you wrong or surprised? What does that tell you?",
  "Which feeling do you think you caused most — and what did you say or do that led to it?",
  "Looking at your first reflection, what would you keep, and what would you change?",
  "What is one specific behaviour you'll practice next time in a similar situation?",
];

export const REFLECTION_PROMPTS_INTERVIEW = [
  "Overall, how do you think this interview went from the interviewer's point of view?",
  "What was the hardest question or moment for you, and why?",
  "What do you believe the interviewer thought of you (prepared, unclear, confident, nervous, etc.)?",
  "What were you trying to show or achieve in this interview?",
  "If you had this interview again tomorrow, what would you do differently?",
];

export const REFLECTION_UPDATE_PROMPTS_INTERVIEW = [
  "Where did your first reflection match what the interviewer said?",
  "Where were you wrong or surprised? What does that tell you?",
  "Which interviewer impression do you think you caused most — and what did you say that led to it?",
  "Looking at your first reflection, what would you keep, and what would you change?",
  "What is one specific behaviour you'll practice in your next interview?",
];

const STEP_ORDER: DebriefStep[] = ["reflection", "feedback", "reflection_update", "facts", "suggestions"];

function emptyAnswers(prompts: string[]): string[] {
  return prompts.map(() => "");
}

/** Serialize Q&A for DB (JSON string). Returns null if all blank. */
export function serializeReflectionAnswers(
  prompts: string[],
  answers: string[]
): string | null {
  const items = prompts.map((question, i) => ({
    question,
    answer: (answers[i] || "").trim(),
  }));
  if (items.every((item) => !item.answer)) return null;
  return JSON.stringify({ version: 1, items });
}

/** Pretty text for facts prompt / raw_text. */
export function formatReflectionForPrompt(serialized: string | ReflectionPayload | null | undefined): string {
  if (!serialized) return "(none)";
  try {
    const data = typeof serialized === "string" ? JSON.parse(serialized) : serialized;
    if (!data?.items?.length) return "(none)";
    return data.items
      .map((item: ReflectionItem, i: number) => `Q${i + 1}. ${item.question}\nA: ${item.answer || "(blank)"}`)
      .join("\n\n");
  } catch {
    return String(serialized);
  }
}

/** Render saved reflection (JSON or legacy plain text) in History. */
export function ReflectionAnswersView({ value }: { value: string | ReflectionPayload | null | undefined }) {
  if (!value) {
    return <div style={{ fontSize: 13, color: "#9CA3AF", marginBottom: 24 }}>No answers saved.</div>;
  }

  let items: ReflectionItem[] | null = null;
  try {
    const data = typeof value === "string" ? JSON.parse(value) : value;
    if (Array.isArray(data?.items)) items = data.items as ReflectionItem[];
  } catch {
    /* legacy plain string */
  }

  if (!items) {
    return (
      <div style={{ background: "#fff", border: "1px solid #E2DFD6", borderRadius: 10, padding: 16, marginBottom: 24, whiteSpace: "pre-wrap", fontSize: 13.5 }}>
        {typeof value === "string" ? value : JSON.stringify(value)}
      </div>
    );
  }

  return (
    <div style={{ marginBottom: 24 }}>
      {items.map((item, i) => (
        <div
          key={i}
          style={{ background: "#fff", border: "1px solid #E2DFD6", borderRadius: 10, padding: 14, marginBottom: 10 }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: "#6B7280", marginBottom: 6 }}>
            {i + 1}. {item.question}
          </div>
          <div style={{ fontSize: 13.5, color: NAVY, whiteSpace: "pre-wrap", lineHeight: 1.55 }}>
            {item.answer || <span style={{ color: "#9CA3AF" }}>(no answer)</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

function QuestionAnswerList({
  prompts,
  answers,
  onChange,
  placeholder,
}: {
  prompts: string[];
  answers: string[];
  onChange: (answers: string[]) => void;
  placeholder?: string;
}) {
  return (
    <div style={{ marginBottom: 14 }}>
      {prompts.map((q, i) => (
        <div key={q} style={{ marginBottom: 14 }}>
          <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: NAVY, marginBottom: 6, lineHeight: 1.4 }}>
            {i + 1}. {q}
          </label>
          <textarea
            value={answers[i] || ""}
            onChange={(e) => {
              const next = [...answers];
              next[i] = e.target.value;
              onChange(next);
            }}
            placeholder={placeholder}
            rows={3}
            style={{
              width: "100%", boxSizing: "border-box", padding: 12, borderRadius: 8,
              border: "1px solid #E2DFD6", fontSize: 14, fontFamily: "inherit", color: NAVY,
              resize: "vertical",
            }}
          />
        </div>
      ))}
    </div>
  );
}

function StepDots({ step }: { step: DebriefStep }) {
  const idx = STEP_ORDER.indexOf(step);
  return (
    <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
      {STEP_ORDER.map((s, i) => (
        <div
          key={s}
          style={{
            height: 4, flex: 1, borderRadius: 999,
            background: i <= idx ? GOLD : "#E2DFD6",
          }}
        />
      ))}
    </div>
  );
}

/**
 * Post-session flow:
 * Experience → Reflection → Client feedback → Reflection update → Facts → AI suggestions (optional)
 * (AI suggestions later replaced by a real coach.)
 */
export default function SessionDebrief({
  open,
  onClose,
  onFinished,
  himself,
  client,
  aim,
  setting,
  displayMessages,
  conversationId,
  callAI,
  onSaveDebrief,
  ragLibraryId = null,
  supabase = null,
  traineeProfileId = null,
}: {
  open: boolean;
  onClose: () => void;
  onFinished?: () => void;
  himself: AgentProfile;
  client: Persona;
  aim: Aim;
  setting: Setting;
  displayMessages: ChatMessage[];
  conversationId: string | null;
  callAI: (systemPrompt: string, messages: ChatMessage[]) => Promise<GeminiCallResult>;
  onSaveDebrief: (payload: Record<string, unknown>) => Promise<void> | void;
  /** Coach library for post-session analysis (from enrollment; picker optional). */
  ragLibraryId?: string | null;
  supabase?: SupabaseClient | null;
  /** Profile id used to verify library enrollment before coach analysis. */
  traineeProfileId?: string | null;
}) {
  const isInterview = client.industry === "Education";
  const reflectionPrompts = isInterview ? REFLECTION_PROMPTS_INTERVIEW : REFLECTION_PROMPTS;
  const updatePrompts = isInterview ? REFLECTION_UPDATE_PROMPTS_INTERVIEW : REFLECTION_UPDATE_PROMPTS;
  const feedbackTitle = isInterview ? "Interviewer reaction" : "Client feedback";
  const otherLabel = isInterview ? "interviewer" : "client";

  const [step, setStep] = useState<DebriefStep>("reflection");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clientFeedback, setClientFeedback] = useState("");
  const [reflectionAnswers, setReflectionAnswers] = useState(() => emptyAnswers(reflectionPrompts));
  const [updateAnswers, setUpdateAnswers] = useState(() => emptyAnswers(updatePrompts));
  const [facts, setFacts] = useState("");
  const [suggestions, setSuggestions] = useState("");
  const [suggestionsSections, setSuggestionsSections] = useState<EvalSections | null>(null);
  const [playbookSources, setPlaybookSources] = useState<string[]>([]);
  const [usedCoachPlaybook, setUsedCoachPlaybook] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReflectionAnswers(emptyAnswers(reflectionPrompts));
    setUpdateAnswers(emptyAnswers(updatePrompts));
  }, [open, isInterview]);

  function transcriptText() {
    const traineeTag = isInterview ? "candidate" : "agent";
    const otherTag = isInterview ? "interviewer" : "client";
    return displayMessages
      .map((m) => `${m.role === "user" ? himself.name.toUpperCase() + ` (${traineeTag})` : client.name.toUpperCase() + ` (${otherTag})`}: ${m.content}`)
      .join("\n\n");
  }

  async function invokeDebriefAI(systemPrompt: string, messages: ChatMessage[]) {
    if (supabase) {
      const gate = await assertTraineeUsageAllowed(supabase, "message");
      if (!gate.ok) throw new Error(gate.error);
    }
    const result = await callAI(systemPrompt, messages);
    void recordLlmUsage(conversationId, result);
    return result.text;
  }

  async function generateFeedback() {
    setLoading(true);
    setError(null);
    try {
      const prompt = buildClientFeedbackPrompt(himself, client, aim, setting);
      const text = await invokeDebriefAI(prompt, [{ role: "user", content: `Transcript:\n\n${transcriptText()}` }]);
      setClientFeedback(text);
    } catch (e) {
      setError("Couldn't generate client feedback. " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setLoading(false);
    }
  }

  async function generateFacts() {
    setLoading(true);
    setError(null);
    try {
      const reflectionJson = serializeReflectionAnswers(reflectionPrompts, reflectionAnswers);
      const updateJson = serializeReflectionAnswers(updatePrompts, updateAnswers);
      const prompt = buildFactsPrompt(himself, client, aim, setting);
      const text = await invokeDebriefAI(prompt, [{
        role: "user",
        content: `Transcript:\n\n${transcriptText()}\n\nTrainee reflection before client feedback (context only — do not coach):\n${formatReflectionForPrompt(reflectionJson)}\n\nTrainee reflection update after client feedback (context only — do not coach):\n${formatReflectionForPrompt(updateJson)}`,
      }]);
      setFacts(text);
    } catch (e) {
      setError("Couldn't generate facts. " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setLoading(false);
    }
  }

  async function generateSuggestions() {
    setLoading(true);
    setError(null);
    setPlaybookSources([]);
    setUsedCoachPlaybook(false);
    try {
      const reflectionJson = serializeReflectionAnswers(reflectionPrompts, reflectionAnswers);
      const updateJson = serializeReflectionAnswers(updatePrompts, updateAnswers);
      const reflectionText = formatReflectionForPrompt(reflectionJson);
      const updateText = formatReflectionForPrompt(updateJson);

      let coachPlaybookBlock = "";
      // Coach playbook analysis is enrollment-only (registered with that coach's library).
      if (ragLibraryId && supabase && traineeProfileId) {
        try {
          const retrievalQuery = [
            `Aim: ${aim.key}. Setting: ${setting.key}. Client/interviewer: ${client.name} (${client.grade}).`,
            `Gaps / hard moments from trainee reflection:\n${reflectionText}`,
            `Reflection update:\n${updateText}`,
            `Session facts:\n${facts || "(none)"}`,
            `Recent transcript excerpt:\n${transcriptText().slice(-3500)}`,
          ].join("\n\n");
          const matches = await retrieveCoachPlaybookForDebrief(
            supabase,
            ragLibraryId,
            retrievalQuery,
            10,
            { profileId: traineeProfileId, conversation_id: conversationId }
          );
          coachPlaybookBlock = formatRagCoachAnalysisBlock(matches);
          if (matches.length) {
            setUsedCoachPlaybook(true);
            const titles = [
              ...new Set(
                matches
                  .map((m) => m.documentTitle)
                  .filter((t): t is string => Boolean(t && t.trim()))
              ),
            ];
            setPlaybookSources(titles);
          }
        } catch (ragErr) {
          console.warn("Debrief coach RAG skipped:", ragErr);
        }
      }

      const prompt = buildEvalPrompt(himself, client, aim, setting, coachPlaybookBlock);
      const text = await invokeDebriefAI(prompt, [{
        role: "user",
        content: `Transcript:\n\n${transcriptText()}\n\nSession facts (context):\n${facts || "(none)"}\n\nTrainee reflection before client feedback:\n${reflectionText}\n\nClient feedback:\n${clientFeedback || "(none)"}\n\nTrainee reflection update:\n${updateText}`,
      }]);
      setSuggestions(text);
      setSuggestionsSections(parseEvalSections(text));
    } catch (e) {
      setError("Couldn't generate AI suggestions. " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    setStep("reflection");
    setClientFeedback("");
    setReflectionAnswers(emptyAnswers(reflectionPrompts));
    setUpdateAnswers(emptyAnswers(updatePrompts));
    setFacts("");
    setSuggestions("");
    setSuggestionsSections(null);
    setPlaybookSources([]);
    setUsedCoachPlaybook(false);
    setError(null);
    setLoading(false);
  }, [open]);

  function goToFeedback() {
    setStep("feedback");
    setClientFeedback("");
    generateFeedback();
  }

  function goToFacts() {
    setStep("facts");
    setFacts("");
    generateFacts();
  }

  function goToSuggestions() {
    setStep("suggestions");
    setSuggestions("");
    setSuggestionsSections(null);
    generateSuggestions();
  }

  async function finish({ includeSuggestions = false } = {}) {
    setSaving(true);
    setError(null);
    try {
      if (onSaveDebrief) {
        await onSaveDebrief({
          clientFeedback,
          reflection: serializeReflectionAnswers(reflectionPrompts, reflectionAnswers),
          reflectionUpdate: serializeReflectionAnswers(updatePrompts, updateAnswers),
          facts,
          suggestions: includeSuggestions ? suggestions : null,
          suggestionsSections: includeSuggestions ? suggestionsSections : null,
          conversationId,
        });
      }
      setStep("done");
      if (onFinished) onFinished();
    } catch (e) {
      setError("Couldn't save this session debrief. " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const titles = {
    reflection: "Your reflection",
    feedback: feedbackTitle,
    reflection_update: "Update your reflection",
    facts: "Session facts",
    suggestions: "AI suggestions",
    done: "Session complete",
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(10,22,40,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 50 }}>
      <div style={{ background: "#fff", borderRadius: 14, maxWidth: 560, width: "100%", maxHeight: "90vh", overflowY: "auto", padding: 24, position: "relative" }}>
        <button onClick={onClose} style={{ position: "absolute", top: 16, right: 16, background: "none", border: "none", cursor: "pointer", color: "#9CA3AF" }}>
          <X size={20} />
        </button>

        {step !== "done" && <StepDots step={step} />}

        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <Sparkles size={18} color={GOLD} />
          <h2 style={{ fontFamily: "Georgia, serif", fontSize: 20, margin: 0 }}>{titles[step]}</h2>
        </div>
        <p style={{ fontSize: 13, color: "#6B7280", marginTop: 4, marginBottom: 18 }}>
          Session with {client.name}
          {step === "reflection" && ` — your view first, before seeing how the ${otherLabel} felt`}
          {step === "feedback" && ` — how the ${otherLabel} felt`}
          {step === "reflection_update" && ` — compare your first reflection with the ${otherLabel}'s feedback`}
          {step === "facts" && " — observations"}
          {step === "suggestions" && " — coaching tips based on this session"}
        </p>

        {error && <div style={{ background: "#FCE4E4", color: "#7A2E3A", padding: "10px 14px", borderRadius: 8, fontSize: 13, marginBottom: 14 }}>{error}</div>}

        {step === "reflection" && (
          <>
            <QuestionAnswerList
              prompts={reflectionPrompts}
              answers={reflectionAnswers}
              onChange={setReflectionAnswers}
              placeholder="Your answer..."
            />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button onClick={goToFeedback} style={primaryBtnStyle(false)}>
                Continue to {feedbackTitle.toLowerCase()} <ArrowRight size={16} />
              </button>
              <button onClick={goToFeedback} style={secondaryBtnStyle}>
                Skip for now
              </button>
            </div>
          </>
        )}

        {step === "feedback" && (
          <>
            {loading ? (
              <div style={{ padding: "28px 0", textAlign: "center", color: "#6B7280", fontSize: 14 }}>
                {client.name} is sharing how they felt...
              </div>
            ) : (
              <div style={{ background: "#F7F4EE", borderRadius: 10, padding: 16, fontSize: 14, lineHeight: 1.65, color: NAVY, whiteSpace: "pre-wrap", marginBottom: 18 }}>
                {formatAiText(clientFeedback)}
              </div>
            )}
            <button
              disabled={loading || !clientFeedback}
              onClick={() => setStep("reflection_update")}
              style={primaryBtnStyle(loading || !clientFeedback)}
            >
              Continue <ArrowRight size={16} />
            </button>
          </>
        )}

        {step === "reflection_update" && (
          <>
            <QuestionAnswerList
              prompts={updatePrompts}
              answers={updateAnswers}
              onChange={setUpdateAnswers}
              placeholder="Your answer after reading the client's feedback..."
            />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button onClick={goToFacts} style={primaryBtnStyle(false)}>
                Continue to facts <ArrowRight size={16} />
              </button>
              <button onClick={goToFacts} style={secondaryBtnStyle}>
                Skip for now
              </button>
            </div>
          </>
        )}

        {step === "facts" && (
          <>
            {loading ? (
              <div style={{ padding: "28px 0", textAlign: "center", color: "#6B7280", fontSize: 14 }}>
                Gathering session observations...
              </div>
            ) : (
              <div style={{ background: "#F7F4EE", borderRadius: 10, padding: 16, fontSize: 14, lineHeight: 1.65, color: NAVY, whiteSpace: "pre-wrap", marginBottom: 18 }}>
                {formatAiText(facts)}
              </div>
            )}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                disabled={loading || !facts || saving}
                onClick={goToSuggestions}
                style={primaryBtnStyle(loading || !facts || saving)}
              >
                Get AI suggestions <ArrowRight size={16} />
              </button>
              <button
                disabled={loading || !facts || saving}
                onClick={() => finish({ includeSuggestions: false })}
                style={secondaryBtnStyle}
              >
                {saving ? "Saving..." : "Finish without suggestions"}
              </button>
            </div>
          </>
        )}

        {step === "suggestions" && (
          <>
            {loading ? (
              <div style={{ padding: "28px 0", textAlign: "center", color: "#6B7280", fontSize: 14 }}>
                {ragLibraryId
                  ? "Analysing with your coach's playbook..."
                  : "Preparing coaching suggestions..."}
              </div>
            ) : (
              <>
                {usedCoachPlaybook && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 8,
                      marginBottom: 12,
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "#EEF4F8",
                      color: NAVY,
                      fontSize: 12.5,
                      lineHeight: 1.45,
                    }}
                  >
                    <BookOpen size={15} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden />
                    <span>
                      Grounded in your coach&apos;s library
                      {playbookSources.length
                        ? `: ${playbookSources.slice(0, 4).join(", ")}${playbookSources.length > 4 ? "…" : ""}`
                        : "."}
                    </span>
                  </div>
                )}
                <div style={{ background: "#F7F4EE", borderRadius: 10, padding: 16, fontSize: 14, lineHeight: 1.65, color: NAVY, whiteSpace: "pre-wrap", marginBottom: 18 }}>
                  {formatAiText(
                    suggestionsSections?.related_topics
                      ? suggestions.replace(/\n*RELATED TOPICS\s*\n[\s\S]*$/i, "").trim()
                      : suggestions
                  )}
                </div>
                {suggestionsSections?.related_topics && (
                  <div
                    style={{
                      border: "1px solid #E2DFD6",
                      borderRadius: 10,
                      padding: 16,
                      marginBottom: 18,
                      background: "#fff",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 10,
                        fontSize: 12,
                        fontWeight: 700,
                        letterSpacing: "0.04em",
                        textTransform: "uppercase",
                        color: GOLD,
                      }}
                    >
                      <BookOpen size={14} aria-hidden />
                      Related coach topics
                    </div>
                    <div style={{ fontSize: 14, lineHeight: 1.65, color: NAVY, whiteSpace: "pre-wrap" }}>
                      {formatAiText(suggestionsSections.related_topics)}
                    </div>
                  </div>
                )}
              </>
            )}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                disabled={loading || !suggestions || saving}
                onClick={() => finish({ includeSuggestions: true })}
                style={primaryBtnStyle(loading || !suggestions || saving)}
              >
                {saving ? "Saving..." : "Finish session"}
              </button>
              {!loading && !suggestions && (
                <button onClick={generateSuggestions} style={secondaryBtnStyle}>
                  Retry
                </button>
              )}
            </div>
          </>
        )}

        {step === "done" && (
          <>
            <p style={{ fontSize: 14, color: NAVY, lineHeight: 1.6, marginBottom: 18 }}>
              Your reflection, client feedback, update, facts{suggestions ? ", and AI suggestions" : ""} are saved. You can review them anytime in My History.
            </p>
            <button onClick={onClose} style={primaryBtnStyle(false)}>
              Done
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function primaryBtnStyle(disabled: boolean): CSSProperties {
  return {
    display: "inline-flex", alignItems: "center", gap: 6,
    padding: "11px 18px", borderRadius: 8, border: "none",
    background: GOLD, color: NAVY, fontWeight: 700, fontSize: 13,
    cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.55 : 1,
  };
}

const secondaryBtnStyle = {
  padding: "11px 14px", borderRadius: 8, border: "1px solid #E2DFD6",
  background: "#fff", color: NAVY, fontWeight: 600, fontSize: 13, cursor: "pointer",
};
