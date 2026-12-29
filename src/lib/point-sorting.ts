/**
 * Sorting new key points into an outline that already exists.
 *
 * Points from a recording added after the outline used to become new chapters
 * at the end of the book, even when an existing chapter was about the same
 * thing. Now each point goes to the chapter it fits, and only the leftovers
 * become new chapters. The author reviews every placement before it is saved.
 *
 * Pure functions: the model proposes, these decide what is allowed.
 */

export interface SortChapter {
  id: string;
  chapter_number: number;
  key_point_ids?: string[] | null;
  kept?: boolean;
}

export interface NewChapterProposal {
  title: string;
  summary: string;
  narrative_arc: string;
  key_point_ids: string[];
}

export interface SortProposal {
  additions: { chapter_id: string; key_point_ids: string[] }[];
  proposed_chapters: NewChapterProposal[];
  /** Points the model placed nowhere (or somewhere that doesn't exist). The author picks. */
  unplaced: string[];
}

/** The foreword (chapter 0) is written without key points, so a point sent there would be lost. */
export const canTakePoints = (c: Pick<SortChapter, "chapter_number">) => c.chapter_number > 0;

/** Kept entries (migration 039) are never rewritten, so a point sent there would be lost too. */
export const canBeWritten = (c: Pick<SortChapter, "chapter_number" | "kept">) => canTakePoints(c) && !c.kept;

export function unassignedPoints<P extends { id: string }>(points: P[], chapters: Pick<SortChapter, "key_point_ids">[]): P[] {
  const assigned = new Set(chapters.flatMap((c) => c.key_point_ids ?? []));
  return points.filter((p) => !assigned.has(p.id));
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Turn the model's reply into a proposal where every point appears exactly once. */
export function readSortReply(reply: unknown, pointIds: string[], chapters: SortChapter[]): SortProposal {
  if (!reply || typeof reply !== "object" || Array.isArray(reply)) throw new Error("The sorting reply was not usable");
  const { placements, new_chapters } = reply as { placements?: unknown; new_chapters?: unknown };
  if (!Array.isArray(placements) && !Array.isArray(new_chapters)) throw new Error("The sorting reply was not usable");

  const byNumber = new Map(chapters.filter(canBeWritten).map((c) => [c.chapter_number, c.id]));
  const left = new Set(pointIds);
  const take = (n: unknown): string | null => {
    const id = pointIds[Number(n) - 1];
    return id && left.delete(id) ? id : null;
  };

  const added = new Map<string, string[]>();
  for (const p of (Array.isArray(placements) ? placements : []) as { point?: unknown; chapter?: unknown }[]) {
    const chapterId = p && p.chapter != null ? byNumber.get(Number(p.chapter)) : undefined;
    if (!chapterId) continue;
    const id = take(p.point);
    if (id) added.set(chapterId, [...(added.get(chapterId) ?? []), id]);
  }

  const proposed: NewChapterProposal[] = [];
  for (const c of (Array.isArray(new_chapters) ? new_chapters : []) as Record<string, unknown>[]) {
    if (!c || !text(c.title)) continue;
    const ids = (Array.isArray(c.key_point_ids) ? c.key_point_ids : []).map(take).filter((id): id is string => !!id);
    if (ids.length === 0) continue;
    proposed.push({ title: text(c.title), summary: text(c.summary), narrative_arc: text(c.narrative_arc), key_point_ids: ids });
  }

  return {
    // Book order, not the order the model happened to answer in.
    additions: chapters.filter((c) => added.has(c.id)).map((c) => ({ chapter_id: c.id, key_point_ids: added.get(c.id)! })),
    proposed_chapters: proposed,
    unplaced: pointIds.filter((id) => left.has(id)),
  };
}

/**
 * What the author approved, checked against the book as it is right now. A
 * point that already has a home (a double tap, a second tab) is dropped, so it
 * can never end up in two chapters.
 */
export function readApproval(
  body: { additions?: unknown; chapters?: unknown },
  freePointIds: string[],
  chapters: SortChapter[]
): Pick<SortProposal, "additions"> & { newChapters: { ref?: string; title: string; summary: string; key_point_ids: string[] }[] } {
  const free = new Set(freePointIds);
  const allowed = new Set(chapters.filter(canBeWritten).map((c) => c.id));
  const take = (ids: unknown) => (Array.isArray(ids) ? ids : []).filter((id): id is string => typeof id === "string" && free.delete(id));

  const additions = new Map<string, string[]>();
  for (const a of (Array.isArray(body.additions) ? body.additions : []) as Record<string, unknown>[]) {
    if (!a || typeof a.chapter_id !== "string" || !allowed.has(a.chapter_id)) continue;
    const ids = take(a.key_point_ids);
    if (ids.length) additions.set(a.chapter_id, [...(additions.get(a.chapter_id) ?? []), ...ids]);
  }
  const newChapters: { ref?: string; title: string; summary: string; key_point_ids: string[] }[] = [];
  for (const c of (Array.isArray(body.chapters) ? body.chapters : []) as Record<string, unknown>[]) {
    if (!c) continue;
    const ids = take(c.key_point_ids);
    // A chapter approved on the board may hold only notes the author dragged in
    // from elsewhere. One whose new points were all taken already is a repeat.
    const onlyMoved = typeof c.ref === "string" && Array.isArray(c.key_point_ids) && c.key_point_ids.length === 0;
    if (ids.length || onlyMoved) newChapters.push({ ...(typeof c.ref === "string" ? { ref: c.ref } : {}), title: text(c.title) || "Untitled chapter", summary: text(c.summary), key_point_ids: ids });
  }
  return { additions: [...additions].map(([chapter_id, key_point_ids]) => ({ chapter_id, key_point_ids })), newChapters };
}

export interface ContentVersion {
  chapter_id: string;
  version: number;
  created_at: string;
  generation_params: Record<string, unknown> | null;
}

/**
 * Written chapters holding points their draft has never seen: chapter id to
 * count. Drafts record the points they were written from; an older draft has no
 * record, so there a point counts when it is newer than that draft.
 */
export function pointsWaiting(
  chapters: SortChapter[],
  points: { id: string; created_at: string }[],
  versions: ContentVersion[]
): Record<string, number> {
  const createdAt = new Map(points.map((p) => [p.id, Date.parse(p.created_at)]));
  const out: Record<string, number> = {};
  for (const ch of chapters.filter(canTakePoints)) {
    // Hand edits, rewrites, restores and smoothing passes don't bring points in.
    const draft = versions
      .filter((v) => v.chapter_id === ch.id)
      .sort((a, b) => b.version - a.version)
      .find((v) => {
        const p = v.generation_params ?? {};
        return Array.isArray(p.key_point_ids) || p.step === "draft" || "creative_freedom" in p;
      });
    if (!draft) continue;
    const used = draft.generation_params?.key_point_ids;
    const n = (ch.key_point_ids ?? []).filter((id) => {
      const at = createdAt.get(id);
      if (at === undefined) return false;
      return Array.isArray(used) ? !used.includes(id) : at > Date.parse(draft.created_at);
    }).length;
    if (n > 0) out[ch.id] = n;
  }
  return out;
}
