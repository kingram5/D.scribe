"use client";

import { useEffect, useState } from "react";
import QuoteHeart from "@/components/ui/QuoteHeart";
import { QuoteSource, ScriptureCredits } from "@/components/ui/QuoteNotes";
import { ENTRY } from "@/lib/book-format";
import { QUOTE_SEARCH_INK } from "@/lib/quote-notes";
import type { Enrichment } from "@/types";

/** Verses for one prayer T.H.E.O. improves or writes. Never shown for one kept as is. */
export default function EntryVerses({ entryId, projectId, busy, onOutOfInk }: { entryId: string; projectId: string; busy: boolean; onOutOfInk: () => void }) {
  const [verses, setVerses] = useState<Enrichment[]>([]);
  const [finding, setFinding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    let here = true;
    fetch(`/api/enrich?project_id=${projectId}`).then((r) => (r.ok ? r.json() : {})).then((all: Record<string, Enrichment[]>) => { if (here) setVerses(all[entryId] ?? []); }).catch(() => {});
    return () => { here = false; };
  }, [entryId, projectId]);

  async function find() {
    setFinding(true);
    setMessage(null);
    try {
      const res = await fetch("/api/enrich", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chapter_id: entryId }) });
      const json = await res.json().catch(() => null);
      if (res.status === 402) { setMessage(json?.message ?? "You're out of Ink."); onOutOfInk(); }
      else if (!res.ok || !Array.isArray(json)) setMessage(json?.error ?? "Couldn't look for verses. Nothing was charged, please try again.");
      else {
        if (!json.some((v: Enrichment) => !verses.some((old) => old.id === v.id))) setMessage("No new verses were found. Nothing was charged.");
        setVerses(json);
      }
    } catch {
      setMessage("Couldn't reach the server. Check your connection and try again.");
    }
    setFinding(false);
  }
  async function toggle(id: string, included: boolean) {
    const res = await fetch("/api/enrich", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, included }) }).catch(() => null);
    if (!res?.ok) { setMessage((await res?.json().catch(() => null))?.error ?? "That didn't save. Try again."); return; }
    setVerses((all) => all.map((v) => (v.id === id ? { ...v, included } : v)));
  }

  return (
    <div data-testid="verses" data-tut="generate-quotes" style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid rgba(44,36,25,0.1)" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <span style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)" }}>Enrichment Quotes <span style={{ fontWeight: 400, color: "#6B644F" }}>Scripture only</span></span>
        <button type="button" disabled={busy || finding} onClick={() => void find()} style={{ minHeight: 40, padding: "8px 16px", borderRadius: 999, border: "1px solid rgba(160,85,38,0.5)", background: "rgba(193,122,71,0.1)", color: "#A05526", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>{finding ? "Looking..." : `${verses.length ? "New verses" : "Find verses"} (${QUOTE_SEARCH_INK} Ink, free if none)`}</button>
      </div>
      {message && <p role="status" style={{ fontSize: 13, color: "#7A3A0B", marginTop: 8 }}>{message}</p>}
      {verses.map((v) => (
        <label key={v.id} style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 12, marginTop: 8, borderRadius: 10, background: v.included ? "rgba(193,122,71,0.07)" : "rgba(44,36,25,0.03)", cursor: "pointer" }}>
          <QuoteHeart checked={v.included} onChange={(on) => void toggle(v.id, on)} />
          <span style={{ fontSize: 13, color: "var(--text-secondary)" }}><em>&ldquo;{v.quote_text}&rdquo;</em> {v.source_title}<QuoteSource quote={v} color="#6B644F" /></span>
        </label>
      ))}
      {verses.length > 0 && <p style={{ fontSize: 12, color: "#6B644F", marginTop: 8 }}>The ones with a heart go in when this {ENTRY.one} is written.</p>}
      <ScriptureCredits text={verses.map((v) => v.source_title).join("\n")} color="#6B644F" />
    </div>
  );
}
