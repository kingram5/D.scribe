import { describe, expect, it } from "vitest";
import type { Chapter, KeyPoint } from "@/types";
import { boardChanges, listDeleted, readBoardOps, type Board } from "../outline-save";
import { editorReducer, type EditorAction, type EditorState } from "@/components/outline-editor/useOutlineState";
import { askDeleteChapter, askMergeChapters, saidChapterDeleted } from "@/components/outline-editor/boardCopy";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [FW, A, B, C, K1, K2, K3] = [1, 2, 3, 4, 5, 6, 7].map(id);
const ch = (cid: string, n: number, points: string[] = [], status = "outlined") =>
  ({ id: cid, project_id: "p", chapter_number: n, title: `T${n}`, summary: "s", key_point_ids: points, target_word_count: 2000, status, sort_order: n - 1, created_at: "", updated_at: "" }) as Chapter;
const kp = (kid: string) => ({ id: kid, project_id: "p", transcript_id: "t", title: kid, summary: "s", supporting_quotes: [], tags: [], relevance_score: 1, covered_in_chapter: null, created_at: "" }) as KeyPoint;
const saved: Board = { chapters: [ch(FW, 0), ch(A, 1, [K1], "edited"), ch(B, 2, [K2]), ch(C, 3, [K3])], keyPoints: [K1, K2, K3].map(kp) };
const after = (...actions: EditorAction[]) => actions.reduce(editorReducer, { ...saved, dirty: false } as EditorState);
const idle = { add_points: [], edit_points: [], add_chapters: [], edit_chapters: [], delete_chapters: [], delete_points: [] };

describe("what a save sends", () => {
  it("sends nothing when nothing changed, or when a change was undone", () => {
    expect(boardChanges(saved, after())).toBeNull();
    expect(boardChanges(saved, after({ type: "DELETE_CHAPTER", chapterId: A }, { type: "SHOW", ...saved }))).toBeNull();
  });

  it("names a deleted chapter and its points, and leaves the rest alone", () => {
    expect(boardChanges(saved, after({ type: "DELETE_CHAPTER", chapterId: A }))).toEqual({ ...idle, delete_chapters: [A], delete_points: [K1], order: [FW, B, C] });
  });

  it("puts a restored chapter back where it was", () => {
    const deleted = after({ type: "DELETE_CHAPTER", chapterId: A });
    const back = editorReducer(deleted, { type: "RESTORE_CHAPTER", chapter: saved.chapters[1], points: [kp(K1)] });
    const ops = boardChanges(deleted, back)!;
    expect(ops.add_chapters).toMatchObject([{ id: A, key_point_ids: [K1] }]);
    expect(ops.add_points.map((p) => p.id)).toEqual([K1]);
    expect(ops.order).toEqual([FW, A, B, C]);
  });

  it("does not put a point in two chapters when a merged chapter comes back", () => {
    const merged = after({ type: "COMBINE_CHAPTERS", targetId: A, sourceId: B });
    const ops = boardChanges(saved, merged)!;
    expect(ops).toMatchObject({ delete_chapters: [B], delete_points: [], edit_chapters: [{ id: A, key_point_ids: [K1, K2] }] });
    const back = editorReducer(merged, { type: "RESTORE_CHAPTER", chapter: saved.chapters[2], points: [] });
    expect(back.chapters.find((c) => c.id === B)!.key_point_ids).toEqual([]);
  });

  it("saves added notes, and everything a merged point picked up", () => {
    const added = after({ type: "ADD_CHAPTER" });
    const ops = boardChanges(saved, editorReducer(added, { type: "ADD_KEY_POINT", chapterId: A }))!;
    expect(ops.add_chapters).toHaveLength(1);
    expect(ops.add_points).toHaveLength(1);
    expect(readBoardOps(JSON.parse(JSON.stringify(ops)))).toEqual(ops);
    const merged = boardChanges(saved, after({ type: "MOVE_KEY_POINT", keyPointId: K2, fromChapterId: B, toChapterId: A }, { type: "COMBINE_KEY_POINTS", targetId: K1, sourceId: K2 }))!;
    expect(merged.delete_points).toEqual([K2]);
    expect(merged.edit_points[0]).toMatchObject({ id: K1, title: `${K1} & ${K2}` });
  });

  it("keeps a turned-down suggestion's points", () => {
    expect(after({ type: "DELETE_CHAPTER", chapterId: A, keepPoints: true }).keyPoints).toHaveLength(3);
  });

  it("refuses a body the board would never send", () => {
    expect(readBoardOps(null)).toBeNull();
    expect(readBoardOps({ delete_chapters: ["1 or 1=1"] })).toBeNull();
    expect(readBoardOps({ edit_chapters: [{ id: A, title: 5 }] })).toBeNull();
    expect(readBoardOps({ edit_chapters: [{ id: A, status: "edited", project_id: B }] })!.edit_chapters).toEqual([{ id: A }]);
  });
});

describe("the Deleted list", () => {
  it("lists a chapter with its points and text, and doesn't list those points twice", () => {
    const gone = <T,>(x: T, at = "2026-12-25") => ({ ...x, project_id: null, deleted_from: "p", deleted_at: at, deleted_chapter: B });
    const list = listDeleted("p", [gone(saved.chapters[1])], [gone(kp(K1)), gone(kp(K2))], [{ chapter_id: A, version: 1, word_count: 10 }, { chapter_id: A, version: 2, word_count: 20 }]);
    expect(list.chapters).toMatchObject([{ words: 20, versions: 2, points: [{ id: K1, project_id: "p" }] }]);
    expect(list.points).toMatchObject([{ point: { id: K2 }, chapter_id: B }]);
  });
});

describe("what the author is told", () => {
  it("says what goes, what is kept and how to get it back", () => {
    const text = askDeleteChapter(saved.chapters[1], 3, false)!.lines.join(" ");
    expect(text).toMatch(/comes out of your book.*move up one number/);
    expect(text).toMatch(/text, every saved version and its 1 key point are kept in Deleted.*restore it anytime/);
    expect(askDeleteChapter(saved.chapters[3], 3, false)!.lines[0]).toBe("It comes out of your book.");
    expect(saidChapterDeleted(saved.chapters[1], false)).toContain("Its text is kept in Deleted");
  });
  it("doesn't ask about an empty chapter", () => {
    expect(askDeleteChapter({ ...ch(A, 1), summary: "" }, 1, false)).toBeNull();
  });
  it("warns that a merge leaves written text behind", () => {
    expect(askMergeChapters(saved.chapters[1], saved.chapters[2]).lines.join(" ")).toMatch(/written text does not move.*kept in Deleted/);
  });
});
