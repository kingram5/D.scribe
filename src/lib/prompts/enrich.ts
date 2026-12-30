import { Audience } from "@/types";
import type { EnrichmentSource } from "@/lib/enrichment-policy";

export const ENRICH_SYSTEM = `You are a research assistant. You choose which already-verified quotes and facts would deepen a chapter. You never write, retype or reword one.`;

/**
 * The model answers with source NUMBERS only. The server copies the words, the
 * name and the title from the saved source, so a pick can never fail the
 * exact-match check in enrichment-policy.ts or arrive misquoted.
 */
export function enrichPrompt(
  chapterTitle: string,
  chapterSummary: string,
  keyPoints: string[],
  audience: Audience,
  sources: EnrichmentSource[],
): string {
  return `Choose enrichment material for this chapter.

Chapter: "${chapterTitle}"
Summary: ${chapterSummary}
Key Points: ${keyPoints.join("; ")}
Audience: ${audience}

Verified sources (the only material you may choose from):
${sources.map((s, i) => `${i + 1}. "${s.text}" — ${s.attribution} (${s.source_title}; ${s.source_url})`).join("\n")}

Choose up to 10, best fit first. Choose a source when it supports, sharpens or usefully challenges something this chapter says. Leave out any that do not fit, and any too short to mean something on its own. Return [] if none fit.

For each choice, provide:
- source: its number in the list above
- source_type: what the source is. Exactly one of: book, article, scripture, speech, research
- relevance_note: one sentence on why it connects to this chapter

Return ONLY a valid JSON array, for example [{"source": 2, "source_type": "article", "relevance_note": "..."}]. No markdown fencing. Do not repeat the quote text.`;
}
