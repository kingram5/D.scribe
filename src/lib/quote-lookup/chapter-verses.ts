/**
 * Puts the writer's chosen verses into a finished chapter, word for word.
 *
 * Asked to copy a supplied verse, the chapter model wrote the wording it
 * remembered from another translation and kept the supplied label (real run,
 * 12/29). So it writes a marker instead, and the words go in here.
 */
import { isEnrichmentCandidate } from "@/lib/enrichment-policy";
import type { Enrichment } from "@/types";

/** The quotes a chapter may use, in the order the prompt numbers them. */
export const includedQuotes = (enrichments: Enrichment[]): Enrichment[] => enrichments.filter((e) => e.included && isEnrichmentCandidate(e));

export const verseMarker = (n: number): string => `[[VERSE ${n}]]`;

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const plain = (text: string): string => text.replace(/[\u201c\u201d"]/g, "").replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();

export function placeVerses(content: string, enrichments: Enrichment[]): string {
  let out = content;
  includedQuotes(enrichments).forEach((e, i) => {
    const title = e.source_type === "scripture" ? e.source_title.match(/^(.*\d)\s*\(([A-Z]+)\)$/) : null;
    if (!title) return;
    const label = `(${title[1]}, ${title[2]})`;
    const labelPattern = `\\(${escaped(title[1])},?\\s*${title[2]}\\)`;
    // The model typed a verse out anyway. A true piece of it may stay.
    out = out.replace(new RegExp(`["\u201c]([^"\u201c\u201d]+)["\u201d]([.,]?\\s*)${labelPattern}`, "g"), (all, typed: string) =>
      plain(e.quote_text).includes(plain(typed).replace(/[.,;]$/, "")) ? all : `"${e.quote_text}" ${label}`);
    const marker = new RegExp(`["\u201c]?${escaped(verseMarker(i + 1))}["\u201d]?(?:\\s*${labelPattern})?`, "g");
    out = out.replace(marker, () => `"${e.quote_text}" ${label}`);
  });
  // A marker for a quote that isn't there must never reach the page.
  return out.replace(/ ?\[\[VERSE \d+\]\]/g, "");
}
