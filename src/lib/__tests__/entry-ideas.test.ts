import { describe, expect, it } from "vitest";
import { ideasNeeded, ideasOnShow, ideasPrompt, isOpen, OTHER_THEME, readIdeas, themeRange, type EntryForThemes, type EntryIdea } from "@/lib/entries/ideas";

const e = (id: string, title: string, theme: string | null = null): EntryForThemes => ({ id, title, theme, opening: "" });
const three = [e("a", "For the drive home"), e("b", "For my mom", "Family"), e("c", "For a hard boss")];
const reply = (themes: unknown[]) => JSON.stringify({ themes });

describe("themes and ideas", () => {
  it("asks for themes to suit the size of the book", () => {
    expect([10, 50, 120, 200].map(themeRange)).toEqual([[2, 4], [5, 8], [8, 13], [10, 16]]);
    const many = Array.from({ length: 120 }, (_, i) => e(String(i), `For ${i}`));
    expect(ideasPrompt({ title: "T", audience: "" }, many, 0, [])).toContain("Themes for the whole book of 120: about 8 to 13.");
    expect(ideasPrompt({ title: "T", audience: "" }, many.slice(0, 32), 18, [])).toContain("whole book of 50: about 5 to 8.");
  });
  it("puts open ideas away once there are enough prayers, but never one the author picked", () => {
    const idea = (id: string, pick: EntryIdea["pick"] = null) => ({ id, pick, skipped: false, chapter_id: null, transcript_id: null, theme: "x", title: id }) as unknown as EntryIdea;
    const list = [idea("open"), idea("picked", "write")];
    expect(ideasOnShow(50, 49, list).map((i) => i.id)).toEqual(["open", "picked"]);
    expect(ideasOnShow(50, 50, list).map((i) => i.id)).toEqual(["picked"]);
    expect(ideasOnShow(50, 120, list).map((i) => i.id)).toEqual(["picked"]);
  });
  it("themes every prayer once, and never moves one the author already placed", () => {
    const { themeOf } = readIdeas(reply([{ name: "Work", prayers: [1, 2, 3], ideas: [] }, { name: "Rest", prayers: [1] }]), three, 0, []);
    expect(Object.fromEntries(themeOf)).toEqual({ a: "Work", b: "Family", c: "Work" });
  });
  it("puts a forgotten prayer under a theme of its own rather than losing it", () => {
    const { themeOf } = readIdeas(reply([{ name: "Work", prayers: [3, 99, "1", null] }]), three, 0, []);
    expect(themeOf.get("a")).toBe(OTHER_THEME);
  });
  it("uses the author's spelling of a theme that exists", () => {
    const { ideas } = readIdeas(reply([{ name: " family ", ideas: ["For a new baby"] }]), three, 5, []);
    expect(ideas).toEqual([{ theme: "Family", title: "For a new baby" }]);
  });
  it("offers only what is missing, evenly, and nothing twice", () => {
    const { ideas } = readIdeas(reply([
      { name: "Work", ideas: ["For Monday", "for monday!", "For the drive home", "For layoffs", "For a raise", "For quitting"] },
      { name: "Grief", ideas: ["For the empty chair", "Skipped one", 7, ""] },
    ]), three, 3, ["Skipped one"]);
    expect(ideas).toEqual([{ theme: "Work", title: "For Monday" }, { theme: "Work", title: "For layoffs" }, { theme: "Grief", title: "For the empty chair" }]);
  });
  it("asks for the number missing, and says what was already offered", () => {
    const p = ideasPrompt({ title: "Bedside", audience: "General" }, three, 47, ["For rain"]);
    expect(p).toContain("New prayers to suggest: 47");
    expect(p).toContain("2. For my mom (theme: Family)");
    expect(p).toContain("- For rain");
  });
  it("counts open ideas toward the target, not skipped ones or ones that became a prayer", () => {
    const i = (x: Partial<EntryIdea>): EntryIdea => ({ id: "i", theme: "t", title: "x", pick: null, skipped: false, transcript_id: null, chapter_id: null, sort_order: 0, ...x });
    const list = [i({}), i({ pick: "talk" }), i({ skipped: true }), i({ pick: "write", chapter_id: "c" }), i({ transcript_id: "t" })];
    expect(list.filter(isOpen)).toHaveLength(2);
    expect(ideasNeeded(50, 32, list)).toBe(15);
    expect(ideasNeeded(10, 32, [])).toBe(0);
  });
});
