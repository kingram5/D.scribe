import { describe, expect, it } from "vitest";
import { boardThemes, themeNamed, moveEntry, moveTheme, renameTheme, type BoardEntry } from "@/lib/entries/board";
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
    expect(themes[0].entries.map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("makes a theme that isn't there yet, last, and as many as wanted", () => {
    expect(flat(moveEntry(themes, "a", { theme: "  My  mother " }))).toBe("b:Grief c:Work d:Rest a:My mother");
    let list = [e("a", "Old"), e("b", "Old")];
    for (let n = 0; n < 60; n++) {
      const order = moveEntry(boardThemes(list, []), n % 2 ? "a" : "b", { theme: `Theme ${n}` })!;
      list = order.map((o) => e(o.id, o.theme));
    }
    expect(list.map((x) => x.theme)).toEqual(["Theme 58", "Theme 59"]);
  });
  it("uses the theme that has that name already, whatever the capitals and spaces", () => {
    for (const typed of ["rest", " REST ", "r e s t"]) expect(flat(moveEntry(themes, "a", { theme: typed }))).toBe("b:Grief c:Work d:Rest a:Rest");
    // One that only has ideas counts, and gets its first prayer.
    expect(flat(moveEntry(themes, "a", { theme: "new" }))).toBe("b:Grief c:Work d:Rest a:New");
    expect(moveEntry(themes, "a", { theme: "grief" })).toBeNull();
    expect(moveEntry(themes, "a", { theme: "   " })).toBeNull();
    expect(themeNamed(themes, "work")?.name).toBe("Work");
    expect(themeNamed(boardThemes([e("a", null)], []), "x")).toBeUndefined();
  });
  it("renames a theme for all of its prayers", () => {
    expect(flat(renameTheme(themes, "Grief", "Loss"))).toBe("a:Loss b:Loss c:Work d:Rest");
  });
});
