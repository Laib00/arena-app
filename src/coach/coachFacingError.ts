/** Coach UI — never show raw provider errors (quota URLs, metric names, etc.). */
export function coachFacingEmbedError(raw: string): string {
  const s = raw.toLowerCase();

  if (/quota|rate.?limit|embed_content|too many requests|\b429\b|resource_exhausted/.test(s)) {
    return (
      "Indexing is temporarily busy on the AI provider (too many requests per minute). " +
      "Wait about a minute, then click Prepare materials again. Smaller files finish faster."
    );
  }

  if (/missing.*gemini|gemini_api_key|embeddings api/.test(s)) {
    return "Material indexing isn’t set up on this server. Contact your platform administrator.";
  }

  if (/network|fetch failed|failed to fetch|unreachable|invalid response/.test(s)) {
    return "Couldn’t reach the server. Check your connection and try again.";
  }

  const stripped = raw
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\*|\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (stripped.length > 100) {
    return "We couldn’t finish indexing these materials. Try again in a few minutes, or upload a smaller file.";
  }

  return stripped || "We couldn’t finish indexing these materials. Try again later.";
}