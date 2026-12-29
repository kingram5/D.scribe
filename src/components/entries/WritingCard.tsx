"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { isEntryBook } from "@/lib/book-format";
import { ENTRY_WRITING_MESSAGE } from "@/lib/entry-writing-message";
import { body, plural, sans, sheet } from "./styles";

/** On the upload step of a devotional or collection: the way in for finished writing. */
export default function WritingCard({ projectId }: { projectId: string }) {
  const [kept, setKept] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/project/${projectId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => { if (alive && isEntryBook(p)) setKept((p.chapters ?? []).filter((c: { kept?: boolean }) => c.kept).length); })
      .catch(() => {});
    return () => { alive = false; };
  }, [projectId]);
  if (kept === null) return null;
  return (
    <section data-testid="writing-card" style={{ ...sheet, display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "14px 28px", padding: "18px 22px", margin: "0 0 18px" }}>
      <div style={{ flex: "1 1 280px" }}>
        <h2 style={{ margin: "0 0 4px", fontFamily: sans, fontSize: 17, fontWeight: 700, color: "var(--ds-ink)" }}>Some of it already written?</h2>
        <p style={{ ...body, maxWidth: "60ch" }}>
          {kept > 0 ? `${plural(kept, "piece")} of yours ${kept === 1 ? "is" : "are"} in the book, word for word. Add more anytime.` : "Paste it in or add text files. It goes into the book word for word, and we never rewrite it."}
        </p>
        <p style={{ ...body, maxWidth: "60ch", marginTop: 4 }}>{ENTRY_WRITING_MESSAGE}</p>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {kept > 0 && <Link href={`/project/${projectId}/analysis`} style={{ alignSelf: "center", padding: "10px 6px", fontFamily: sans, fontSize: 14, fontWeight: 600, color: "var(--ds-error)" }}>See your entries</Link>}
        <Link href={`/project/${projectId}/writing`} className="nodum-btn" style={{ minHeight: 44, boxSizing: "border-box" }}>{kept > 0 ? "Add more writing" : "Add my writing"}</Link>
      </div>
    </section>
  );
}
