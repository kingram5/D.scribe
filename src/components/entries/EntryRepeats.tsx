"use client";

import { useState } from "react";
import { ENTRY } from "@/lib/book-format";
import type { EntryBookView } from "@/lib/entries/server";
import { sourceName } from "@/lib/entries/sources";

type Entry = EntryBookView["entries"][number];
export type Keep = "first" | "second" | "both";

const btn: React.CSSProperties = { minHeight: 44, padding: "8px 14px", fontSize: 14, fontWeight: 600, borderRadius: 8, cursor: "pointer", background: "#fff", border: "1px solid rgba(0,0,0,0.14)", color: "#4d463c", fontFamily: "var(--font-manrope), sans-serif" };

/** Two prayers that look like the same one, next to each other, one pair at a time. */
export default function EntryRepeats({ repeats, entries, busy, onKeep }: { repeats: EntryBookView["repeats"]; entries: Entry[]; busy: boolean; onKeep: (pair: [Entry, Entry], keep: Keep) => void }) {
  const [at, setAt] = useState(0);
  const i = at % repeats.length;
  const pair = [repeats[i].first, repeats[i].second].map((id) => entries.find((e) => e.id === id)) as [Entry, Entry];
  if (!pair[0] || !pair[1]) return null;
  return (
    <section data-testid="repeats" aria-label={`${ENTRY.Many} that look the same`} style={{ marginBottom: 20, padding: 16, borderRadius: 12, background: "rgba(217,119,6,0.08)", border: "1px solid rgba(217,119,6,0.25)", color: "#2C2419" }}>
      <style>{`
        .ds-repeat-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 12px 0; }
        .ds-repeats button:disabled { opacity: 0.45; cursor: default; }
        @media (max-width: 640px) { .ds-repeat-pair { grid-template-columns: 1fr; } }
      `}</style>
      <div className="ds-repeats">
        <p style={{ fontSize: 15, fontWeight: 700 }}>{repeats.length === 1 ? `Two of your ${ENTRY.many} look the same` : `${repeats.length} pairs of ${ENTRY.many} look the same`}</p>
        <p style={{ fontSize: 14, lineHeight: 1.5, color: "#6B644F", marginTop: 2 }}>Keep one or both. The words you don&apos;t keep go to your leftover words, so nothing is lost.</p>
        <div className="ds-repeat-pair">
          {pair.map((e, n) => (
            <div key={e.id} data-repeat={e.id} style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, padding: 12, borderRadius: 10, background: "#fffdf8", border: "1px solid rgba(44,36,25,0.12)" }}>
              {e.from && <p style={{ fontSize: 12, fontWeight: 600, color: "#A05526", overflowWrap: "anywhere" }}>From {sourceName(e.from)}</p>}
              <p style={{ fontSize: 15, fontWeight: 700, overflowWrap: "anywhere" }}>{e.title}</p>
              <p tabIndex={0} role="group" aria-label={`Words of the ${n ? "second" : "first"} one`} style={{ flex: 1, maxHeight: 260, overflowY: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: "var(--font-lora), serif", fontSize: 15, lineHeight: 1.6 }}>{e.words}</p>
              <button type="button" style={btn} disabled={busy} onClick={() => onKeep(pair, n ? "second" : "first")}>Keep the {n ? "second" : "first"}</button>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          <button type="button" style={btn} disabled={busy} onClick={() => onKeep(pair, "both")}>Keep both</button>
          {repeats.length > 1 && (
            <>
              <button type="button" style={btn} onClick={() => setAt(i + 1)}>Show the next pair</button>
              <span style={{ fontSize: 13, color: "#6B644F" }}>{i + 1} of {repeats.length}</span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
