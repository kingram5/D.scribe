import { describe, it, expect } from "vitest";
import { pointsWaiting, readApproval, readSortReply, unassignedPoints } from "../point-sorting";

const chapters = [
  { id: "fw", chapter_number: 0, key_point_ids: [] },
  { id: "c1", chapter_number: 1, key_point_ids: ["old1"] },
  { id: "c2", chapter_number: 2, key_point_ids: ["old2"] },
];
const pts = ["a", "b", "c", "d"];
const everyId = (p: ReturnType<typeof readSortReply>) =>
  [...p.additions.flatMap((x) => x.key_point_ids), ...p.proposed_chapters.flatMap((x) => x.key_point_ids), ...p.unplaced].sort();

describe("readSortReply", () => {
  it("puts points in the chapters they fit and the rest in new chapters", () => {
    const p = readSortReply({
      placements: [{ point: 2, chapter: 2 }, { point: 1, chapter: 1 }],
      new_chapters: [{ title: " New ", summary: "s", key_point_ids: [3, 4], narrative_arc: "x" }],
    }, pts, chapters);
    expect(p.additions).toEqual([{ chapter_id: "c1", key_point_ids: ["a"] }, { chapter_id: "c2", key_point_ids: ["b"] }]);
    expect(p.proposed_chapters[0]).toMatchObject({ title: "New", key_point_ids: ["c", "d"] });
    expect(p.unplaced).toEqual([]);
  });

  it("gives every point exactly one place when the model repeats, skips or invents", () => {
    const p = readSortReply({
      placements: [{ point: 1, chapter: 1 }, { point: 1, chapter: 2 }, { point: 2, chapter: 99 }, { point: 77, chapter: 1 }, null],
      new_chapters: [{ title: "N", summary: "", key_point_ids: [1, 3] }, { title: "", key_point_ids: [4] }, { title: "Empty", key_point_ids: [] }],
    }, pts, chapters);
    expect(everyId(p)).toEqual(pts);
    expect(p.unplaced).toEqual(["b", "d"]);
    expect(p.proposed_chapters).toHaveLength(1);
  });

  it("never sends a point to the foreword, which is written without key points", () => {
    const p = readSortReply({ placements: [{ point: 1, chapter: 0 }, { point: 2, chapter: null }], new_chapters: [] }, ["a", "b"], chapters);
    expect(p.additions).toEqual([]);
    expect(p.unplaced).toEqual(["a", "b"]);
  });

  it("rejects a reply that is not a sort", () => {
    for (const bad of [null, [], "x", {}, { placements: "x" }]) expect(() => readSortReply(bad, pts, chapters)).toThrow();
  });
});

describe("readApproval", () => {
  it("accepts only free points, once, into this book's chapters", () => {
    const r = readApproval({
      additions: [
        { chapter_id: "c1", key_point_ids: ["a", "old2", "a"] },
        { chapter_id: "fw", key_point_ids: ["b"] },
        { chapter_id: "someone-elses", key_point_ids: ["b"] },
        { chapter_id: "c2", key_point_ids: "b" },
      ],
      chapters: [{ title: "", summary: 5, key_point_ids: ["a", "c"] }, { title: "none", key_point_ids: [] }, null],
    }, pts, chapters);
    expect(r.additions).toEqual([{ chapter_id: "c1", key_point_ids: ["a"] }]);
    expect(r.newChapters).toEqual([{ title: "Untitled chapter", summary: "", key_point_ids: ["c"] }]);
  });

  it("still takes the old page's chapters-only request", () => {
    const r = readApproval({ chapters: [{ title: "T", summary: "S", narrative_arc: "n", included: true, key_point_ids: ["a"] }] }, pts, chapters);
    expect(r).toEqual({ additions: [], newChapters: [{ title: "T", summary: "S", key_point_ids: ["a"] }] });
  });

  it("does nothing the second time", () => {
    expect(readApproval({ additions: [{ chapter_id: "c1", key_point_ids: ["a"] }] }, [], chapters)).toEqual({ additions: [], newChapters: [] });
  });
});

describe("pointsWaiting", () => {
  const points = [{ id: "old1", created_at: "2026-01-01T00:00:00Z" }, { id: "new1", created_at: "2026-03-01T00:00:00Z" }];
  const ch = [{ id: "c1", chapter_number: 1, key_point_ids: ["old1", "new1", "deleted"] }];
  const v = (version: number, created_at: string, generation_params: Record<string, unknown> | null) => ({ chapter_id: "c1", version, created_at, generation_params });

  it("counts points the draft was not written from", () => {
    expect(pointsWaiting(ch, points, [v(1, "2026-04-01T00:00:00Z", { key_point_ids: ["old1"] })])).toEqual({ c1: 1 });
    expect(pointsWaiting(ch, points, [v(1, "2026-02-01T00:00:00Z", { key_point_ids: ["old1", "new1"] })])).toEqual({});
  });
  it("uses dates for drafts from before points were recorded", () => {
    expect(pointsWaiting(ch, points, [v(1, "2026-02-01T00:00:00Z", { creative_freedom: 50 })])).toEqual({ c1: 1 });
    expect(pointsWaiting(ch, points, [v(1, "2026-04-01T00:00:00Z", { step: "draft" })])).toEqual({});
  });
  it("is not cleared by a hand edit or a smoothing pass", () => {
    expect(pointsWaiting(ch, points, [
      v(1, "2026-02-01T00:00:00Z", { key_point_ids: ["old1"] }),
      v(2, "2026-05-01T00:00:00Z", { manual_edit: true }),
      v(3, "2026-05-02T00:00:00Z", { coherence_pass: true }),
    ])).toEqual({ c1: 1 });
  });
  it("says nothing about a chapter with no draft", () => {
    expect(pointsWaiting(ch, points, [])).toEqual({});
  });
});

it("unassignedPoints leaves out points that already have a chapter", () => {
  expect(unassignedPoints([{ id: "old1" }, { id: "a" }], chapters)).toEqual([{ id: "a" }]);
});
