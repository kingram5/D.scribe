import { describe, expect, it } from "vitest";
import { cleanTheme, groupByTheme, isEntryBook, isOfferedFormat } from "@/lib/book-format";
import { getActiveStep, getActiveStepV2, isStepNavigableV2 } from "@/lib/pipeline-step";

const none = { audio_uploads: [], transcripts: [], key_points: [], chapters: [] as { status?: string; kept?: boolean }[] };
const K = { status: "edited", kept: true }, U = { status: "outlined" }, G = { status: "generated" }, E = { status: "edited" };

describe("where a book with kept entries stands", () => {
  it.each([
    ["only finished writing", { chapters: [K, K] }, 6, 7],
    ["finished writing beside an unwritten entry", { chapters: [K, U] }, 4, 4],
    ["one of the others written, one not", { chapters: [K, G, U] }, 4, 4],
    ["one of the others edited, one not", { chapters: [K, E, U] }, 4, 4],
    ["everything written", { chapters: [K, G] }, 5, 5],
    ["everything edited", { chapters: [K, E] }, 6, 7],
    ["finished writing, a recording not transcribed", { chapters: [K], audio_uploads: [1] }, 1, 1],
    ["finished writing, a transcript not read", { chapters: [K], audio_uploads: [1], transcripts: [1] }, 2, 2],
    ["finished writing, points not outlined", { chapters: [K], transcripts: [1], key_points: [1] }, 3, 3],
  ])("%s", (_n, p, v1, v2) => {
    expect([getActiveStep({ ...none, ...p }), getActiveStepV2({ ...none, ...p })]).toEqual([v1, v2]);
  });
  it("the editor and export stay open for the finished pieces", () => {
    expect([7, 8].every((i) => isStepNavigableV2(i, getActiveStepV2({ ...none, chapters: [K, U] }), true))).toBe(true);
  });
  it("a book without them is placed as before", () => {
    expect(getActiveStep({ ...none, chapters: [E, U], transcripts: [1] })).toBe(6);
    expect(getActiveStepV2({ ...none, chapters: [E, U], transcripts: [1] })).toBe(7);
  });
});

describe("themes and formats", () => {
  const e = (chapter_number: number, theme: string | null) => ({ chapter_number, theme });
  it("puts entries without a theme first, each theme once, foreword leading", () => {
    const g = groupByTheme([e(4, "Hope"), e(1, "Hope"), e(2, "Rest"), e(3, " "), e(0, "Hope"), e(5, null)]);
    expect(g.map((x) => [x.theme, x.entries.map((y) => y.chapter_number)])).toEqual([[null, [0, 3, 5]], ["Hope", [1, 4]], ["Rest", [2]]]);
    expect(groupByTheme([])).toEqual([]);
  });
  it("only devotional and collection are books of entries", () => {
    expect(["chapters", "devotional", "collection", "story", undefined].map((f) => isEntryBook({ book_format: f }))).toEqual([false, true, true, false, false]);
    expect(["chapters", "devotional", "collection", "story", "workbook", null].map(isOfferedFormat)).toEqual([true, true, true, false, false, false]);
    expect([cleanTheme(" a\n b "), cleanTheme(""), cleanTheme(3)]).toEqual(["a b", null, undefined]);
  });
});
