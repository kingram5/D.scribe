import { labelledTranslations, needsWordingNote, scriptureCredits, WORDING_NOTE } from "@/lib/quote-notes";
import type { Enrichment } from "@/types";

/** The source link under a quote, and the reminder to check its wording. */
export function QuoteSource({ quote, color }: { quote: Enrichment; color: string }) {
  const check = needsWordingNote(quote);
  if (!quote.source_url && !check) return null;
  return (
    <span style={{ display: "block", fontSize: 11, color, marginTop: 3 }}>
      {quote.source_url && (
        <a href={quote.source_url} target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "underline" }}>
          See the source
        </a>
      )}
      {quote.source_url && check && " · "}
      {check && WORDING_NOTE}
    </span>
  );
}

/** Publisher credits for any verses in this text; with `note`, the wording reminder too. */
export function ScriptureCredits({ text, color, note = false }: { text: string; color: string; note?: boolean }) {
  const credits = scriptureCredits(text);
  if (!credits.length) return null;
  const check = note && labelledTranslations(text).some((t) => t === "NLT" || t === "NIV");
  return (
    <p style={{ fontSize: 10, lineHeight: 1.5, color, margin: "10px 0 0" }}>
      {check && <>{WORDING_NOTE}. </>}
      {credits.join(" ")}
    </p>
  );
}
