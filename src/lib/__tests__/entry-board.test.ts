import { describe, expect, it } from "vitest";
import { boardThemes, moveEntry, moveTheme, renameTheme, type BoardEntry } from "@/lib/entries/board";
import type { EntryIdea } from "@/lib/entries/ideas";

const e = (id: string, theme: string | null): BoardEntry => ({ id, title: id, theme, words: "x" });
const i = (id: string, theme: string): EntryIdea => ({ id, theme, title: id, pick: null, skipped: false, transcript_id: null, chapter_id: null, sort_order: 0 });
const themes = boardThemes([e("a", "Grief"), e("b", "Grief"), e("c", "Work"), e("d", "Rest")], [i("x", "Work"), i("y", "New")]);
const flat = (o: { id: string; theme: string | null }[] | null) => o?.map((r) => `${r.id}:${r.theme}`).join(" ");

describe("the board of prayers", () => {
  it("keeps the book's order, with ideas under their theme and an ideas-only theme last", () => {
    expect(themes.map((t) => [t.name, t.entries.length, t.ideas.length])).toEqual([["Grief", 2, 0], ["Work", 1, 1], ["Rest", 1, 0], ["New", 0, 1]]);
  });
  it("moves a theme with all its prayers, and never past the end", () => {
    expect(flat(moveTheme(themes, 1, 0))).toBe("c:Work a:Grief b:Grief d:Rest");
    expect(moveTheme(themes, 0, -1)).toBeNull();
    expect(moveTheme(themes, 2, 3)).toBeNull();
  });
  it("moves a prayer inside its theme or to another, and every prayer is in every order", () => {
    expect(flat(moveEntry(themes, "b", { by: -1 }))).toBe("b:Grief a:Grief c:Work d:Rest");
    expect(flat(moveEntry(themes, "a", { theme: "Rest" }))).toBe("b:Grief c:Work d:Rest a:Rest");
    expect(moveEntry(themes, "a", { by: -1 })).toBeNull();
    expect(moveEntry(themes, "a", { theme: "nope" })).toBeNull();
    expect(themes[0].entries.map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("renames a theme for all of its prayers", () => {
    expect(flat(renameTheme(themes, "Grief", "Loss"))).toBe("a:Loss b:Loss c:Work d:Rest");
  });
});
