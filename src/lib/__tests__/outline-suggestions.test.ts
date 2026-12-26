import { describe, expect, it } from "vitest";
import type { Chapter } from "@/types";
import { adoptSaved, layOutProposal, planOrder, readBoard, renumber } from "../outline-suggestions";
import { readApproval } from "../point-sorting";
import { editorReducer, type EditorState } from "@/components/outline-editor/useOutlineState";

const ch = (id: string, n: number, points: string[] = [], status = "outlined") =>
  ({ id, project_id: "p", chapter_number: n, title: id, summary: "", key_point_ids: points, target_word_count: 2000, status, sort_order: n - 1, created_at: "", updated_at: "" }) as Chapter;
const book = [ch("fw", 0), ch("a", 1, ["1"], "edited"), ch("b", 2, ["2"])];
const proposal = {
  additions: [{ chapter_id: "a", key_point_ids: ["n1"] }],
  proposed_chapters: [{ title: "New", summary: "s", narrative_arc: "", key_point_ids: ["n2"] }],
  unplaced: ["n3"],
};
const order = (c: Chapter[]) => [...c].sort((x, y) => x.chapter_number - y.chapter_number).map((x) => `${x.chapter_number}${x.id}`);

describe("suggestions on the board", () => {
  const { chapters, suggested } = layOutProposal(proposal, book, "p");

  it("lays every new point out once and leaves the real outline as it was", () => {
    expect(chapters.map((c) => c.key_point_ids)).toEqual([[], ["1", "n1"], ["2"], ["n2"], ["n3"]]);
    expect([...suggested.points].sort()).toEqual(["n1", "n2", "n3"]);
    expect(book[1].key_point_ids).toEqual(["1"]);
  });

  it("sends only new points, wherever the author dragged them", () => {
    let s: EditorState = { chapters, keyPoints: [], dirty: false };
    s = editorReducer(s, { type: "MOVE_KEY_POINT", keyPointId: "n1", fromChapterId: "a", toChapterId: "b", toIndex: 0 });
    s = editorReducer(s, { type: "MOVE_KEY_POINT", keyPointId: "1", fromChapterId: "a", toChapterId: "suggested-0" });
    expect(readBoard(s.chapters, suggested).held).toBe(1);
    s = editorReducer(s, { type: "MOVE_KEY_POINT", keyPointId: "n3", fromChapterId: "suggested-holding", toChapterId: "b" });
    const out = readBoard(s.chapters, suggested);
    expect(out.additions).toEqual([{ chapter_id: "b", key_point_ids: ["n1", "n3"] }]);
    expect(out.chapters).toEqual([{ ref: "suggested-0", title: "New", summary: "s", key_point_ids: ["n2"] }]);
    expect(out.held).toBe(0);
    expect(out.note).toBe("Added 3 key points and 1 new chapter to your outline.");
  });

  it("says when a written chapter is taking a point", () => {
    expect(readBoard(chapters, suggested).note).toContain("Chapter 1 is already written");
  });

  it("keeps the author's order and points when dotted chapters become real", () => {
    let s: EditorState = { chapters, keyPoints: [], dirty: false };
    s = editorReducer(s, { type: "REORDER_CHAPTERS", orderedIds: ["fw", "a", "suggested-holding", "suggested-0", "b"] });
    const saved = [{ ...ch("real0", 3), ref: "suggested-0" }];
    const out = adoptSaved(s.chapters, suggested, saved);
    expect(order(out)).toEqual(["0fw", "1a", "2real0", "3b"]);
    expect(out.find((c) => c.id === "real0")!.key_point_ids).toEqual(["n2"]);
    expect(out.some((c) => "ref" in c)).toBe(false);
  });

  it("keeps an approved chapter that only holds moved notes, but not a repeat", () => {
    const send = { chapters: [{ ref: "x", title: "Mine", key_point_ids: [] }, { ref: "y", title: "Again", key_point_ids: ["gone"] }] };
    expect(readApproval(send, ["n1"], book).newChapters).toEqual([{ ref: "x", title: "Mine", summary: "", key_point_ids: [] }]);
  });
});

describe("chapter order", () => {
  it("never renumbers the foreword", () => {
    expect(order(renumber([ch("fw", 0), ch("b", 2), ch("a", 1)]))).toEqual(["0fw", "1b", "2a"]);
    const s = editorReducer({ chapters: book, keyPoints: [], dirty: false }, { type: "REORDER_CHAPTERS", orderedIds: ["b", "fw", "a"] });
    expect(order(s.chapters)).toEqual(["0fw", "1b", "2a"]);
  });

  it("plans a full order from what the board sent", () => {
    const now = [{ id: "fw", chapter_number: 0 }, { id: "a", chapter_number: 1 }, { id: "b", chapter_number: 2 }, { id: "c", chapter_number: 3 }];
    const ids = (sent: unknown) => planOrder(sent, now)?.map((p) => p.id) ?? null;
    expect(ids(["fw", "b", "a", "c"])).toEqual(["b", "a", "c"]);
    expect(ids(["fw", "a", "b", "c"])).toBeNull();
    expect(ids(["c", "a", "ghost", "a"])).toEqual(["c", "b", "a"]); // b wasn't mentioned: stays second
    expect(ids("junk")).toBeNull();
    // numbers left out of place by an interrupted save heal on the next one
    expect(planOrder(["a", "b"], [{ id: "a", chapter_number: 7 }, { id: "b", chapter_number: 8 }])).toEqual([{ id: "a", chapter_number: 1 }, { id: "b", chapter_number: 2 }]);
  });
});
