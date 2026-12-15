import { supabase } from "./supabaseClient";
import type { GeminiCallResult } from "./api";

/** Add this Gemini response to the conversation row (admin Usage totals). */
export async function recordLlmUsage(convId: string | null, result: GeminiCallResult) {
  const u = result.usage;
  if (!convId || !u) return;
  try {
    const { data } = await supabase
      .from("conversations")
      .select("tokens_input, tokens_output")
      .eq("id", convId)
      .maybeSingle();
    const prevIn = Number(data?.tokens_input) || 0;
    const prevOut = Number(data?.tokens_output) || 0;
    await supabase
      .from("conversations")
      .update({
        tokens_input: prevIn + (u.input_tokens || 0),
        tokens_output: prevOut + (u.output_tokens || 0),
        ...(result.model ? { llm_model: result.model } : {}),
      })
      .eq("id", convId);
  } catch {
    /* non-fatal */
  }
}