"use client";

import { useState } from "react";
import type { Chapter, KeyPoint } from "@/types";
import { canTakePoints, type SortProposal } from "@/lib/point-sorting";

export interface SortApproval {
  additions: { chapter_id: string; key_point_ids: string[] }[];
  chapters: { title: string; summary: string; key_point_ids: string[] }[];
  /** What to tell the author once it is saved. */
  note: string;
}

interface Props {
  proposal: SortProposal;
  chapters: Chapter[];
  keyPoints: KeyPoint[];
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (approved: SortApproval) => void;
}

const isWritten = (c: Chapter) => c.status === "generated" || c.status === "edited";
const field = { width: "100%", fontSize: 16, fontFamily: "inherit", color: "#191816", background: "#fff", border: "1px solid rgba(0,0,0,0.14)", borderRadius: 8, padding: "9px 10px" } as const;
const section = { padding: "16px 20px", borderBottom: "1px solid rgba(0,0,0,0.06)" } as const;

/** One row per new point with the chapter it is headed for. Nothing is saved until the author says so. */
export default function SortReview({ proposal, chapters, keyPoints, saving, error, onCancel, onConfirm }: Props) {
  // A home is a chapter id, "new:<index>" for a chapter being added, or "" for left out.
  const [home, setHome] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(proposal.unplaced.map((id) => [id, ""])),
    ...Object.fromEntries(proposal.additions.flatMap((a) => a.key_point_ids.map((id) => [id, a.chapter_id]))),
    ...Object.fromEntries(proposal.proposed_chapters.flatMap((c, i) => c.key_point_ids.map((id) => [id, `new:${i}`]))),
  }));
  const [added, setAdded] = useState(() => proposal.proposed_chapters.map(({ title, summary }) => ({ title, summary })));

  const targets = chapters.filter(canTakePoints);
  const points = keyPoints.filter((kp) => kp.id in home);
  const idsIn = (target: string) => points.filter((kp) => home[kp.id] === target).map((kp) => kp.id);
  const placed = points.filter((kp) => home[kp.id] !== "").length;
  const written = targets.filter((c) => isWritten(c) && idsIn(c.id).length > 0);

  function choose(pointId: string, value: string) {
    if (value === "new") {
      setHome((h) => ({ ...h, [pointId]: `new:${added.length}` }));
      setAdded((a) => [...a, { title: keyPoints.find((kp) => kp.id === pointId)?.title ?? "", summary: "" }]);
    } else {
      setHome((h) => ({ ...h, [pointId]: value }));
    }
  }

  function confirm() {
    const numbers = written.map((c) => c.chapter_number);
    onConfirm({
      additions: targets.map((c) => ({ chapter_id: c.id, key_point_ids: idsIn(c.id) })).filter((a) => a.key_point_ids.length > 0),
      chapters: added.map((c, i) => ({ ...c, key_point_ids: idsIn(`new:${i}`) })).filter((c) => c.key_point_ids.length > 0),
      note: `Added ${placed} key point${placed === 1 ? "" : "s"} to your outline.` +
        (numbers.length ? ` Chapter${numbers.length === 1 ? "" : "s"} ${numbers.join(", ")} ${numbers.length === 1 ? "is" : "are"} already written: regenerate on the Draft step to bring the new points in.` : ""),
    });
  }

  return (
    <div data-testid="sort-review" style={{ maxWidth: 1000, margin: "0 auto 20px", background: "rgba(255,255,255,0.7)", border: "1px solid rgba(0,0,0,0.08)", borderRadius: 14, overflow: "hidden" }}>
      <div style={section}>
        <h2 style={{ fontSize: 16, fontWeight: 700, color: "#191816" }}>Where should these go?</h2>
        <p style={{ fontSize: 13, color: "#6b6459", marginTop: 2 }}>We picked a chapter for each point. Change any you like.</p>
      </div>

      {points.map((kp) => {
        const chapter = targets.find((c) => c.id === home[kp.id]);
        return (
          <div key={kp.id} style={{ ...section, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 28px" }}>
            {/* Side by side when there is room, stacked on a phone. */}
            <div style={{ flex: "1.4 1 340px", minWidth: 0 }}>
            <p style={{ fontSize: 15, fontWeight: 600, color: "#191816", overflowWrap: "anywhere" }}>{kp.title}</p>
            <p style={{ fontSize: 13, color: "#6b6459", marginTop: 2, lineHeight: 1.5 }}>{kp.summary}</p>
            </div>
            <div style={{ flex: "1 1 260px", minWidth: 0 }}>
            <select aria-label={`Chapter for ${kp.title}`} value={home[kp.id]} disabled={saving} onChange={(e) => choose(kp.id, e.target.value)} style={{ ...field, minHeight: 44 }}>
              {targets.map((c) => <option key={c.id} value={c.id}>{`Chapter ${c.chapter_number}: ${c.title}`}</option>)}
              {added.map((c, i) => <option key={i} value={`new:${i}`}>{`New chapter: ${c.title || "Untitled"}`}</option>)}
              <option value="new">Start another new chapter</option>
              <option value="">Leave out for now</option>
            </select>
            {chapter && isWritten(chapter) && (
              <p style={{ fontSize: 12, color: "#92400e", marginTop: 6 }}>Already written. Its text won&apos;t change until you regenerate it.</p>
            )}
            </div>
          </div>
        );
      })}

      {added.map((c, i) => idsIn(`new:${i}`).length > 0 && (
        <div key={i} data-testid="new-chapter" style={{ ...section, background: "rgba(193,122,71,0.06)" }}>
          <p style={{ fontSize: 12, fontWeight: 600, color: "#92400e", marginBottom: 6 }}>
            New chapter at the end, {idsIn(`new:${i}`).length} point{idsIn(`new:${i}`).length === 1 ? "" : "s"}
          </p>
          <input aria-label="New chapter title" value={c.title} disabled={saving} placeholder="Chapter title"
            onChange={(e) => setAdded((a) => a.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} style={{ ...field, fontWeight: 600, marginBottom: 8 }} />
          <textarea aria-label="New chapter summary" value={c.summary} disabled={saving} rows={3} placeholder="What this chapter gives the reader"
            onChange={(e) => setAdded((a) => a.map((x, j) => (j === i ? { ...x, summary: e.target.value } : x)))} style={{ ...field, lineHeight: 1.5, resize: "vertical" }} />
        </div>
      ))}

      {error && <p role="alert" style={{ padding: "10px 20px", fontSize: 13, color: "#B3352C" }}>{error}</p>}
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 10, padding: "14px 20px" }}>
        <button onClick={onCancel} disabled={saving} style={{ minHeight: 44, padding: "8px 16px", fontSize: 14, fontWeight: 600, background: "transparent", border: "1px solid rgba(0,0,0,0.14)", borderRadius: 8, cursor: "pointer", color: "#6b6459" }}>
          Cancel
        </button>
        <button onClick={confirm} disabled={saving || placed === 0} style={{ minHeight: 44, padding: "8px 18px", fontSize: 14, fontWeight: 600, background: "#191816", color: "#fff", border: "none", borderRadius: 8, cursor: saving ? "wait" : "pointer", opacity: placed === 0 ? 0.4 : 1 }}>
          {saving ? "Saving..." : `Add ${placed} point${placed === 1 ? "" : "s"} to my outline`}
        </button>
      </div>
    </div>
  );
}
