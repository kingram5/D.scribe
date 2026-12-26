import type { Chapter, KeyPoint } from "@/types";

/**
 * What the board has to tell the server: only what changed since the last save.
 * Deletes are named, never guessed from what is missing, so an old tab can't
 * remove a chapter it has never seen.
 */
export interface Board {
  chapters: Chapter[];
  keyPoints: KeyPoint[];
}

type PointFields = Pick<KeyPoint, "title" | "summary" | "supporting_quotes" | "tags" | "relevance_score">;
type ChapterFields = Pick<Chapter, "title" | "summary" | "key_point_ids" | "target_word_count">;
type Edit<T> = { id: string } & Partial<T>;

export interface BoardOps {
  add_points: Edit<PointFields>[];
  edit_points: Edit<PointFields>[];
  add_chapters: Edit<ChapterFields>[];
  edit_chapters: Edit<ChapterFields>[];
  delete_chapters: string[];
  delete_points: string[];
  order: string[];
}

export const POINT_FIELDS = ["title", "summary", "supporting_quotes", "tags", "relevance_score"] as const;
export const CHAPTER_FIELDS = ["title", "summary", "key_point_ids", "target_word_count"] as const;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function compare<T extends { id: string }>(before: T[], now: T[], fields: readonly (keyof T)[]) {
  const was = new Map(before.map((x) => [x.id, x]));
  const is = new Set(now.map((x) => x.id));
  const pick = (x: T, keys: readonly (keyof T)[]) => ({ id: x.id, ...Object.fromEntries(keys.map((k) => [k, x[k]])) }) as Edit<T>;
  const add: Edit<T>[] = [];
  const edit: Edit<T>[] = [];
  for (const x of now) {
    const old = was.get(x.id);
    if (!old) { add.push(pick(x, fields)); continue; }
    const changed = old === x ? [] : fields.filter((k) => !same(old[k], x[k]));
    if (changed.length) edit.push(pick(x, changed));
  }
  return { add, edit, gone: before.filter((x) => !is.has(x.id)).map((x) => x.id) };
}

const bookOrder = (chapters: Chapter[]) => [...chapters].sort((a, b) => a.chapter_number - b.chapter_number).map((c) => c.id);

/** Null when there is nothing to save. */
export function boardChanges(before: Board, now: Board): BoardOps | null {
  const points = compare(before.keyPoints, now.keyPoints, POINT_FIELDS);
  const chapters = compare(before.chapters, now.chapters, CHAPTER_FIELDS);
  const order = bookOrder(now.chapters);
  const ops: BoardOps = {
    add_points: points.add, edit_points: points.edit,
    add_chapters: chapters.add, edit_chapters: chapters.edit,
    delete_chapters: chapters.gone, delete_points: points.gone,
    order,
  };
  const quiet = [ops.add_points, ops.edit_points, ops.add_chapters, ops.edit_chapters, ops.delete_chapters, ops.delete_points].every((l) => l.length === 0);
  return quiet && same(order, bookOrder(before.chapters)) ? null : ops;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const VALID: Record<string, (v: unknown) => boolean> = {
  title: (v) => typeof v === "string" && v.length <= 2000,
  summary: (v) => typeof v === "string" && v.length <= 50_000,
  supporting_quotes: Array.isArray,
  tags: Array.isArray,
  relevance_score: (v) => typeof v === "number" && Number.isFinite(v),
  target_word_count: (v) => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 1_000_000,
  key_point_ids: (v) => Array.isArray(v) && v.every(isId),
};

/** The request body, checked. Null when any of it isn't what the board sends. */
export function readBoardOps(body: unknown): BoardOps | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const list = (key: string) => (b[key] === undefined ? [] : b[key]);
  const ids = (key: string) => {
    const l = list(key);
    return Array.isArray(l) && l.length <= 5000 && l.every(isId) ? (l as string[]) : null;
  };
  const rows = (key: string, fields: readonly string[]) => {
    const l = list(key);
    if (!Array.isArray(l) || l.length > 5000) return null;
    const out: { id: string }[] = [];
    for (const row of l as Record<string, unknown>[]) {
      if (!row || !isId(row.id)) return null;
      const sent = fields.filter((f) => row[f] !== undefined && row[f] !== null);
      if (!sent.every((f) => VALID[f](row[f]))) return null;
      out.push({ id: row.id, ...Object.fromEntries(sent.map((f) => [f, row[f]])) });
    }
    return out;
  };
  const ops = {
    add_points: rows("add_points", POINT_FIELDS), edit_points: rows("edit_points", POINT_FIELDS),
    add_chapters: rows("add_chapters", CHAPTER_FIELDS), edit_chapters: rows("edit_chapters", CHAPTER_FIELDS),
    delete_chapters: ids("delete_chapters"), delete_points: ids("delete_points"), order: ids("order"),
  };
  return Object.values(ops).every(Boolean) ? (ops as BoardOps) : null;
}

/** What went wrong, in the author's words. */
export const SAVE_ERRORS: Record<string, { status: number; message: string }> = {
  project_not_found: { status: 404, message: "We couldn't find this book." },
  outline_changed: { status: 409, message: "This outline was changed in another window. Reload the page to see the latest, then make this change again." },
  chapter_being_written: { status: 409, message: "That chapter is being written right now. Undo the delete, or wait for it to finish and retry." },
  foreword_exists: { status: 409, message: "This book already has a foreword. Undo, delete that one, then restore the old one." },
};

/** Something the author deleted, as the Deleted list shows it. */
export interface DeletedChapter { chapter: Chapter; points: KeyPoint[]; deleted_at: string; words: number; versions: number }
export interface DeletedPoint { point: KeyPoint; chapter_id: string | null; deleted_at: string }
export interface DeletedItems { chapters: DeletedChapter[]; points: DeletedPoint[] }

type Row<T> = Omit<T, "project_id"> & { deleted_at: string; deleted_from?: string; project_id: string | null };

/** A chapter's own points are listed with it, not a second time on their own. */
export function listDeleted(
  projectId: string,
  chapters: Row<Chapter>[],
  points: (Row<KeyPoint> & { deleted_chapter: string | null })[],
  versions: { chapter_id: string; version: number; word_count: number }[]
): DeletedItems {
  const clean = <T extends Chapter | KeyPoint>(row: Row<T>) => ({ ...row, project_id: projectId }) as unknown as T;
  const inChapter = new Set<string>();
  const out: DeletedChapter[] = [];
  for (const row of [...chapters].sort((a, b) => b.deleted_at.localeCompare(a.deleted_at))) {
    const ids = row.key_point_ids ?? [];
    const own = ids.flatMap((id) => points.filter((p) => p.id === id && !inChapter.has(id)));
    own.forEach((p) => inChapter.add(p.id));
    const drafts = versions.filter((v) => v.chapter_id === row.id).sort((a, b) => b.version - a.version);
    // An empty chapter added and thrown away is not worth listing.
    if (!drafts.length && !own.length && !row.summary && (!row.title || row.title === "New Chapter")) continue;
    out.push({ chapter: clean<Chapter>(row), points: own.map((p) => clean<KeyPoint>(p)), deleted_at: row.deleted_at, words: drafts[0]?.word_count ?? 0, versions: drafts.length });
  }
  return {
    chapters: out,
    points: points
      .filter((p) => !inChapter.has(p.id) && !(p.title === "New Key Point" && !p.summary))
      .sort((a, b) => b.deleted_at.localeCompare(a.deleted_at))
      .map((p) => ({ point: clean<KeyPoint>(p), chapter_id: p.deleted_chapter, deleted_at: p.deleted_at })),
  };
}
