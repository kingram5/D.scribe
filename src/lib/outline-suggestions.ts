import type { Chapter, KeyPoint } from "@/types";
import { canTakePoints, type SortProposal } from "@/lib/point-sorting";

/**
 * Suggestions drawn on the outline board: new points and new chapters sit among
 * the real notes, dotted, until the author approves them. These functions decide
 * what goes on the board, what gets sent on approval, and what the board looks
 * like once the server has answered. Nothing here saves anything.
 */
export interface Suggested {
  points: ReadonlySet<string>;
  chapters: ReadonlySet<string>;
}

const PREFIX = "suggested-";
/** Holds points nobody could place. It never becomes a chapter: the author empties it first. */
const HOLDING = `${PREFIX}holding`;

/** Chapter numbers in board order. The foreword is chapter 0 and always stays there. */
export function renumber(chapters: Chapter[]): Chapter[] {
  let n = 0;
  return chapters.map((ch) => {
    const number = canTakePoints(ch) ? ++n : 0;
    return ch.chapter_number === number && ch.sort_order === number - 1 ? ch : { ...ch, chapter_number: number, sort_order: number - 1 };
  });
}

/** The author's outline with the proposal laid on top of it. */
export function layOutProposal(proposal: SortProposal, chapters: Chapter[], projectId: string): { chapters: Chapter[]; suggested: Suggested } {
  const extra = new Map(proposal.additions.map((a) => [a.chapter_id, a.key_point_ids]));
  const last = Math.max(0, ...chapters.map((c) => c.chapter_number));
  const now = new Date().toISOString();
  const added = [
    ...proposal.proposed_chapters.map((c, i) => ({ ...c, id: `${PREFIX}${i}` })),
    // Points nobody could place still have to be somewhere the author can grab them.
    ...(proposal.unplaced.length ? [{ id: HOLDING, title: "Points to place", summary: "", key_point_ids: proposal.unplaced }] : []),
  ].map((c, i): Chapter => ({
    id: c.id,
    project_id: projectId,
    chapter_number: last + i + 1,
    title: c.title,
    summary: c.summary,
    key_point_ids: c.key_point_ids,
    target_word_count: chapters.at(-1)?.target_word_count ?? 2500,
    status: "outlined",
    sort_order: last + i,
    created_at: now,
    updated_at: now,
  }));
  return {
    chapters: [...chapters.map((c) => (extra.has(c.id) ? { ...c, key_point_ids: [...(c.key_point_ids ?? []), ...extra.get(c.id)!] } : c)), ...added],
    suggested: {
      points: new Set([...proposal.additions.flatMap((a) => a.key_point_ids), ...added.flatMap((c) => c.key_point_ids)]),
      chapters: new Set(added.map((c) => c.id)),
    },
  };
}

export interface Approval {
  additions: { chapter_id: string; key_point_ids: string[] }[];
  chapters: { ref: string; title: string; summary: string; key_point_ids: string[] }[];
  points: number;
  /** Notes still in the holding chapter. Adding waits until it is empty. */
  held: number;
  note: string;
}

const isWritten = (c: Chapter) => c.status === "generated" || c.status === "edited";
const list = (n: number[]) => `Chapter${n.length === 1 ? "" : "s"} ${n.join(", ")} ${n.length === 1 ? "is" : "are"} already written`;

/** Written chapters that would take a new point: their text stays as it is until regenerated. */
export function writtenTakingPoints(chapters: Chapter[], s: Suggested): string {
  const n = chapters.filter((c) => isWritten(c) && c.key_point_ids.some((id) => s.points.has(id))).map((c) => c.chapter_number).sort((a, b) => a - b);
  return n.length ? list(n) : "";
}

/** What the board says now, as the approval to send. */
export function readBoard(chapters: Chapter[], s: Suggested): Approval {
  const fresh = (c: Chapter) => c.key_point_ids.filter((id) => s.points.has(id));
  const inOrder = [...chapters].sort((a, b) => a.chapter_number - b.chapter_number);
  const additions = inOrder.filter((c) => !s.chapters.has(c.id) && canTakePoints(c)).map((c) => ({ chapter_id: c.id, key_point_ids: fresh(c) })).filter((a) => a.key_point_ids.length > 0);
  const added = inOrder.filter((c) => s.chapters.has(c.id) && c.id !== HOLDING).map((c) => ({ ref: c.id, title: c.title, summary: c.summary, key_point_ids: fresh(c) }));
  const points = [...additions, ...added].reduce((n, c) => n + c.key_point_ids.length, 0);
  const written = writtenTakingPoints(chapters, s);
  return {
    additions,
    chapters: added,
    points,
    held: chapters.find((c) => c.id === HOLDING)?.key_point_ids.length ?? 0,
    note: `Added ${points} key point${points === 1 ? "" : "s"}${added.length ? ` and ${added.length} new chapter${added.length === 1 ? "" : "s"}` : ""} to your outline.` +
      (written ? ` ${written}: regenerate on the Draft step to bring the new points in.` : ""),
  };
}

/** Swap the dotted chapters for the saved ones, keeping the author's arrangement. */
export function adoptSaved(chapters: Chapter[], s: Suggested, saved: (Chapter & { ref?: string })[]): Chapter[] {
  const byRef = new Map(saved.map(({ ref, ...row }) => [ref, row]));
  const solid = [...chapters].sort((x, y) => x.chapter_number - y.chapter_number).flatMap((c) => {
    if (!s.chapters.has(c.id)) return [c];
    const row = byRef.get(c.id);
    return row ? [{ ...row, key_point_ids: c.key_point_ids, chapter_number: c.chapter_number, sort_order: c.sort_order } as Chapter] : [];
  });
  return renumber(solid);
}

/**
 * The order to save, given the order the board sent. Chapters the board didn't
 * mention keep their place, ids that aren't in the book are ignored, and the
 * foreword stays chapter 0. Returns null when nothing has to move.
 */
export function planOrder(sent: unknown, current: { id: string; chapter_number: number }[]): { id: string; chapter_number: number }[] | null {
  if (!Array.isArray(sent)) return null;
  const now = current.filter(canTakePoints).sort((a, b) => a.chapter_number - b.chapter_number);
  const known = new Set(now.map((c) => c.id));
  const order = [...new Set(sent)].filter((id): id is string => typeof id === "string" && known.has(id));
  const named = new Set(order);
  now.forEach((c, i) => { if (!named.has(c.id)) order.splice(Math.min(i, order.length), 0, c.id); });
  const plan = order.map((id, i) => ({ id, chapter_number: i + 1 }));
  return plan.every((p, i) => now[i].id === p.id && now[i].chapter_number === p.chapter_number) ? null : plan;
}
