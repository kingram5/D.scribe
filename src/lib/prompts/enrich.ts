import type { EnrichmentSource } from "@/lib/enrichment-policy";

export const ENRICH_SYSTEM = `You are a research assistant with a librarian's care for sources. You suggest scripture, well-known quotes and saved findings that would deepen a chapter. Your suggestions are looked up before anyone sees them, and anything that cannot be confirmed is thrown away.`;

/**
 * The model only SUGGESTS. It gives a number for a saved source, a reference
 * for a verse, and a person plus remembered words for a famous quote. The words
 * the writer sees are copied from the saved source, the stored Bible text or
 * the page where the quote was found (see lib/quote-lookup).
 */
export function enrichPrompt(o: {
  title: string;
  summary: string;
  keyPoints: string[];
  audience: string;
  faith: boolean;
  saved: EnrichmentSource[];
  shown: { quote_text: string; source_title?: string | null }[];
}): string {
  const shown = o.shown.slice(-60).map((s) => `- ${s.source_title ?? ""}: ${s.quote_text.slice(0, 80)}`).join("\n");
  return `Suggest enrichment material for this chapter.

Chapter: "${o.title}"
Summary: ${o.summary}
Key Points: ${o.keyPoints.join("; ")}
Audience: ${o.audience}
${o.saved.length ? `\nSaved sources for this book:\n${o.saved.map((s, i) => `${i + 1}. "${s.text}" (${s.attribution}, ${s.source_title})`).join("\n")}\n` : ""}${shown ? `\nAlready shown in this book, so do not suggest these again:\n${shown}\n` : ""}
Give:
${o.faith ? `- verses: 6 Bible passages that speak to what this chapter actually says. Reference only, 1 to 3 verses, for example "Isaiah 43:19". Do not write out the words. Check that the passage, read in its own context, really means what the chapter needs.
` : `- verses: []. This is not a faith book.
`}- quotes: 14 well-known quotes from at least 10 different notable people (writers, thinkers, leaders, ${o.faith ? "pastors, theologians, " : ""}scientists) whose words fit this chapter. Choose lines from a specific published book, essay, letter or speech that you can name. Give the exact words of one to three full sentences. Leave out anything often misattributed, anything known only from quote websites, song lyrics, and Bible verses.
- saved: up to 3 saved sources, by number, that support or sharpen something this chapter says. Use [] when none fit.

Best fit first in each list. relevance_note is one plain sentence on why it connects to this chapter.

Return ONLY a valid JSON object in this form, with no markdown fencing:
{"verses":[{"reference":"Isaiah 43:19","relevance_note":"..."}],"quotes":[{"quote":"...","author":"full name","work":"...","relevance_note":"..."}],"saved":[{"source":2,"source_type":"article","relevance_note":"..."}]}
Inside a string value use curly quotes, never a raw double quote.`;
}
