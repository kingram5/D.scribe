"use client";

import Link from "next/link";
import { ENTRY_WRITING_MESSAGE } from "@/lib/entry-writing-message";
import type { Chapter } from "@/types";
import { body, heading, plural, quiet, sans, serif, sheet } from "./styles";

const written = (c: Pick<Chapter, "status">) => c.status === "generated" || c.status === "edited";

/** Stands where T.H.E.O. would write, on a devotional or collection: says it can't yet, and gives the author the way to do it. */
export default function WriteByHand({ projectId, chapters = [] }: { projectId: string; chapters?: Chapter[] }) {
  const waiting = chapters.filter((c) => !written(c));
  const link = { ...quiet, boxSizing: "border-box", display: "inline-flex", alignItems: "center", textDecoration: "none" } as const;
  return (
    <section data-testid="write-by-hand" style={{ width: "100%", maxWidth: 720, margin: "0 auto", padding: "0 clamp(16px, 4vw, 40px) 40px", boxSizing: "border-box" }}>
      <h1 style={heading}>Your entries</h1>
      <p style={{ ...body, margin: "12px 0 18px", maxWidth: "60ch", color: "var(--text-primary)" }}>{ENTRY_WRITING_MESSAGE}</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 28 }}>
        <Link href={`/project/${projectId}/writing`} className="nodum-btn" style={{ minHeight: 44, boxSizing: "border-box" }}>Add my writing</Link>
        {chapters.some(written) && <Link href={`/project/${projectId}/editor`} style={link}>Open your final draft</Link>}
      </div>
      {waiting.length > 0 && (
        <>
          <h2 style={{ margin: "0 0 10px", fontFamily: sans, fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>{plural(waiting.length, "entry", "entries")} not written yet</h2>
          <ul style={{ ...sheet, listStyle: "none", margin: 0, padding: 0, overflow: "hidden" }}>
            {waiting.map((c, i) => (
              <li key={c.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 8px 8px 16px", borderTop: i ? "1px solid var(--ds-divider)" : undefined }}>
                <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", fontFamily: serif, fontSize: 17, lineHeight: 1.35, color: "var(--text-primary)" }}>{c.title || "Untitled"}</span>
                <Link href={`/project/${projectId}/editor?chapter=${c.id}`} aria-label={`Write ${c.title || "Untitled"}`} style={{ ...link, flexShrink: 0 }}>Write it</Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
