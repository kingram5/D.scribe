import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { draftEntry, edgesOf, nextUp, pickFirst, readFeel, readStamp, takeBatch, toWrite, trimSpans, type DraftEntry, type DraftRow, type EntryVersion } from "@/lib/entries/draft";
import { expectedInk } from "@/lib/entries/price";
import { copySpans, leftovers, readLines, spansText, unitsOf, type SourceSpan } from "@/lib/entries/spans";
import { readWritten, writePrompt, writeSystem } from "@/lib/entries/write";
import { recording } from "./helpers/prayers-120";
import { fakeDb, type FakeQuery } from "./helpers/fake-db";

const h = vi.hoisted(() => ({ db: null as unknown, ask: vi.fn(), reserve: vi.fn(), release: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAuth: async () => ({ user: { id: "u1", user_metadata: {} }, error: null }) }));
vi.mock("@/lib/supabase", () => ({ createServerClient: () => h.db }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true, retryAfterMs: 0 }) }));
vi.mock("@/lib/style-memory", async (o) => ({ ...(await o<object>()), loadStyleMemory: async () => null }));
vi.mock("@/lib/voice-dials-store", () => ({ loadVoiceDialsBlock: async () => "" }));
vi.mock("@/lib/ink", async (o) => ({ ...(await o<object>()), reserveInk: h.reserve, releaseInkReservation: h.release }));
vi.mock("@/lib/claude-lite", async (o) => ({ ...(await o<object>()), askClaudeWithUsage: h.ask }));

const span = (text: string, extra: Partial<SourceSpan> = {}): SourceSpan => ({ transcript_id: "t1", seg: 0, start: 0, end: text.length, text, ...extra });
const row = (id: string, words: string | null, extra: Partial<DraftRow> = {}): DraftRow => ({ id, title: `Title ${id}`, theme: "Work", status: "outlined", entry_mode: null, source_spans: words === null ? null : [span(words)], ...extra });
const v = (version: number, content: string, stamp: EntryVersion["stamp"] = null): EntryVersion => ({ version, content, stamp });

describe("which text a prayer should have", () => {
  const words = "Lord, um,  keep   it. ‘Exactly’ — like this!";
  it("as is: the author's own characters, free, and done once they are in the book", () => {
    const fresh = draftEntry(row("a", words), "keep", []);
    expect(fresh).toMatchObject({ how: "as_is", ready: words, done: false, version: 0 });
    expect(draftEntry(row("a", words), "keep", [v(1, words, { how: "as_is", source: words })])).toMatchObject({ done: true, ready: null });
    // One changed character is not "exactly as is".
    expect(draftEntry(row("a", words), "keep", [v(1, words + " ", { how: "as_is", source: words })])).toMatchObject({ done: false, ready: words });
  });
  it("follows the book unless this prayer has its own choice, and nothing said is always written", () => {
    expect(draftEntry(row("a", words), "improve", []).how).toBe("improved");
    expect(draftEntry(row("a", words, { entry_mode: "keep" }), "improve", []).how).toBe("as_is");
    expect(draftEntry(row("a", null, { entry_mode: "keep" }), "keep", [])).toMatchObject({ how: "written", mode: null, ready: null, done: false });
  });
  it("never replaces an edit by hand on its own, whatever the book's choice", () => {
    for (const mode of ["keep", "improve"] as const)
      expect(draftEntry(row("a", words, { status: "edited" }), mode, [v(2, "mine"), v(1, words, { how: "as_is", source: words })])).toMatchObject({ done: true, edited: true, text: "mine", ready: null });
    // They asked for that one prayer (the switch clears "edited"): then it is theirs to redo.
    expect(draftEntry(row("a", words), "keep", [v(2, "mine")])).toMatchObject({ done: false, ready: words });
  });
  it("switching back to improve brings back the rewrite they already paid for, but not after the words changed", () => {
    const history = [v(3, words, { how: "as_is", source: words }), v(2, "better", { how: "improved", source: words })];
    expect(draftEntry(row("a", words), "improve", history)).toMatchObject({ done: false, ready: "better" });
    expect(draftEntry(row("a", "Lord, new words."), "improve", history)).toMatchObject({ done: false, ready: null });
  });
  it("reads anything odd in the database as the author's own, and an empty feel", () => {
    expect([readStamp(null), readStamp({ manual_edit: true }), readStamp({ entry: { how: "x" } })]).toEqual([null, null, null]);
    expect(readFeel("x")).toEqual({ tones: [], notes: [], agreed: false, samples: [] });
  });
});

const todo = (id: string, how: "improved" | "written" | "as_is", extra: Partial<DraftEntry> = {}): DraftEntry =>
  ({ id, title: id, theme: null, mode: how === "written" ? null : how === "as_is" ? "keep" : "improve", how, own: how === "written" ? null : "Lord, some words here.", text: null, done: false, edited: false, version: 0, ready: null, ...extra });
const NONE = readFeel(null);

describe("the first 3, then the rest", () => {
  const book = [...["a", "b", "c", "d"].map((i) => todo(i, "improved")), todo("k", "as_is", { ready: "x" }), todo("w1", "written"), todo("w2", "written")];
  it("mixes improved and written, in reading order, and never an as-is one", () => {
    expect(pickFirst(toWrite(book), 3).map((e) => e.id)).toEqual(["a", "w1", "w2"]);
    expect(pickFirst(toWrite(book).filter((e) => e.how === "improved"), 3).map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(nextUp(book.filter((e) => e.how === "as_is"), NONE)).toEqual([]);
    expect(nextUp(book.slice(0, 2), NONE)).toHaveLength(2);
  });
  it("waits at 3 until they feel right, and tops up when one is switched away", () => {
    const wrote = book.map((e) => (["a", "w1", "w2"].includes(e.id) ? { ...e, done: true } : e));
    const feel = { ...NONE, samples: ["a", "w1", "w2"] };
    expect(nextUp(wrote, feel)).toEqual([]);
    expect(nextUp(wrote, { ...feel, agreed: true }).map((e) => e.id)).toEqual(["b", "c", "d"]);
    expect(nextUp(wrote.map((e) => (e.id === "a" ? { ...e, how: "as_is" as const } : e)), feel)).toHaveLength(1);
  });
  it("batches by number and by length, and a very long one goes alone", () => {
    expect(takeBatch(Array.from({ length: 20 }, (_, i) => todo(`${i}`, "written")), 150)).toHaveLength(8);
    expect(takeBatch(Array.from({ length: 20 }, (_, i) => todo(`${i}`, "written")), 1000)).toHaveLength(2);
    expect(takeBatch([todo("x", "improved", { own: "w ".repeat(5000) }), todo("y", "written")], 150)).toHaveLength(1);
  });
  it("shows a cost that grows with the batches, and nothing when there is nothing to write", () => {
    const three = expectedInk([Array(3).fill({ words: 150, own: 0 })], true);
    expect(three.low).toBeGreaterThanOrEqual(1);
    expect(three.high).toBeLessThan(6);
    expect(expectedInk([], true)).toEqual({ low: 0, high: 0 });
  });
});

describe("taking a sentence off", () => {
  const said = "Okay here is one. Lord, bless the van. Keep it running. Amen. Did that record?";
  const t = { id: "t1", full_text: said, segments: [{ start: 0, end: 9, text: said, speaker: 0 }], speaker_map: null, entries_cut_at: "x" } as never as Parameters<typeof leftovers>[0][number];
  const all = unitsOf(readLines(t));
  it("goes back to the leftover words, and the rest stays exact", () => {
    let spans = copySpans(t, all, all.map((_, i) => i));
    expect(leftovers([t], spans)).toEqual([]);
    spans = trimSpans([t], spans, "first")!;
    spans = trimSpans([t], spans, "last")!;
    expect(spansText(spans)).toBe("Lord, bless the van. Keep it running. Amen.");
    expect(said).toContain(spansText(spans));
    expect(leftovers([t], spans).map(spansText)).toEqual(["Okay here is one.", "Did that record?"]);
  });
  it("never takes the last sentence, nor the heading that gave the title", () => {
    expect(trimSpans([t], [span("Amen.")], "last")).toBeNull();
    const head = span("For the van", { head: true, seg: 5 });
    expect(trimSpans([], [head, span("Lord, bless it.")], "first")).toBeNull();
    expect(trimSpans([], [head, span("One."), span("Two.", { seg: 1, br: true })], "first")).toEqual([head, span("Two.", { seg: 1 })]);
    expect(edgesOf([], [span("One. Two.")])).toEqual({ first: "One.", last: "Two." });
    expect(edgesOf([], [span("One.")])).toBeNull();
  });
  it("takes the whole sentence when the recording breaks it over breaths, for all 66 recorded prayers", () => {
    const tape = { id: "t1", full_text: "", segments: recording().map((s) => ({ ...s, speaker: 0 })), speaker_map: null, entries_cut_at: "x" } as never as Parameters<typeof leftovers>[0][number];
    tape.full_text = tape.segments!.map((s) => s.text).join(" ");
    const units = unitsOf(readLines(tape));
    const whole = copySpans(tape, units, units.map((_, i) => i));
    const edges = edgesOf([tape], whole)!;
    expect(edges).toEqual({ first: "Okay, is this thing on?", last: "That's all I have for today." });
    let left = whole;
    for (let i = 0; i < 6; i++) left = trimSpans([tape], left, "first")!;
    expect(tape.full_text.endsWith(spansText(left).replace(/\n\n/g, " "))).toBe(true);
    const back = leftovers([tape], left).flat();
    expect([...back, ...left].map((s) => s.text.length).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(tape.full_text.length - back.length - left.length - 6);
  });
  it("still works when the recording is gone", () => {
    expect(spansText(trimSpans([], [span("One. Two. Three.")], "last")!)).toBe("One. Two.");
  });
});

describe("what the model is asked and what is accepted", () => {
  const jobs = [{ entry: todo("a", "improved", { own: "Lord, keep Ana safe on nights.", theme: "Work" }), verses: [] }, { entry: todo("b", "written", { title: "Before surgery" }), verses: [] }];
  it("gives an unsaid prayer no words, and forbids making anything up", () => {
    const p = writePrompt({ title: "Bedside", audience: "General", target: 150, freedom: 50, feel: { ...NONE, tones: ["Plainer"], notes: ["less church"] }, jobs, examples: [], again: false });
    expect(p).toContain("Lord, keep Ana safe on nights.");
    expect(p).toContain('plainer; "less church"');
    expect(p.split('<prayer n="2">')[1]).not.toContain("author's words");
    expect(writeSystem(null, "")).toContain("Never invent anything about the author");
  });
  it("keeps the good ones and leaves out one that is missing, empty, doubled or far too long", () => {
    const reply = JSON.stringify({ prayers: [{ n: 1, text: "Lord, keep Ana safe tonight." }, { n: 1, text: "again" }, { n: 2, text: "word ".repeat(900) }, { n: 9, text: "x" }] });
    expect([...readWritten(reply, jobs, 150)]).toEqual([[0, "Lord, keep Ana safe tonight."]]);
    expect(() => readWritten("sorry", jobs, 150)).toThrow();
  });
});

describe("the routes", () => {
  const project = { id: "p1", user_id: "u1", title: "Bedside", audience: "General", book_format: "collection", num_chapters: 5, target_words_per_chapter: 150, entry_mode: "keep", entry_feel: null as unknown, creative_freedom: 50 };
  const chapters = [row("a", "Lord, one. Amen."), row("b", "Lord, two. Amen.", { entry_mode: "improve" }), row("c", null)].map((r, i) => ({ ...r, chapter_number: i + 1, kept_beside: [] }));
  let rpc: { name: string; args: Record<string, unknown> }[];
  let writes: FakeQuery[];
  const use = (p: object = {}, saved = 2) => {
    rpc = [];
    const f = fakeDb({ projects: () => ({ ...project, ...p }), chapters: () => chapters });
    writes = f.writes;
    h.db = { ...f.db, rpc: async (name: string, args: Record<string, unknown>) => { rpc.push({ name, args }); return { data: name === "save_entry_texts" ? saved : true, error: null }; } };
  };
  const call = async (path: "write" | "draft", body: object) => {
    const m = path === "write" ? (await import("@/app/api/entries/write/route")).POST : (await import("@/app/api/entries/draft/route")).PATCH;
    return m(new NextRequest("http://x/", { method: path === "write" ? "POST" : "PATCH", body: JSON.stringify({ project_id: "p1", ...body }) }));
  };
  const texts = () => rpc.find((r) => r.name === "save_entry_texts")!.args as { p_texts: { id: string; how: string; content: string }[]; p_charge: Record<string, unknown> | null };
  beforeEach(() => {
    vi.unstubAllEnvs(); vi.stubEnv("ENTRY_BOOKS", "true"); h.ask.mockReset(); h.release.mockReset().mockResolvedValue(undefined);
    h.reserve.mockReset().mockResolvedValue({ allowed: true, reservationId: "r1" });
  });

  it("as is: copied, no model, no hold, no charge", async () => {
    use();
    expect((await call("draft", { action: "settle" })).status).toBe(200);
    expect(texts().p_texts).toEqual([expect.objectContaining({ id: "a", how: "as_is", content: "Lord, one. Amen.", version: 0 })]);
    expect(texts().p_charge).toBeNull();
    expect(h.ask).not.toHaveBeenCalled();
    expect(h.reserve).not.toHaveBeenCalled();
  });
  it("writes the two that need it in one call with one hold and one charge, and remembers them as the first ones", async () => {
    use();
    h.ask.mockResolvedValue({ text: JSON.stringify({ prayers: [{ n: 1, text: "Lord, two, better. Amen." }, { n: 2, text: "Lord, new. Amen." }] }), usage: { input_tokens: 10, output_tokens: 20 } });
    expect((await call("write", {})).status).toBe(200);
    expect(h.ask).toHaveBeenCalledTimes(1);
    expect(h.ask.mock.calls[0][1]).not.toContain("Lord, one.");
    expect(h.reserve).toHaveBeenCalledTimes(1);
    expect(texts().p_texts.map((t) => [t.id, t.how])).toEqual([["b", "improved"], ["c", "written"]]);
    expect(texts().p_charge).toMatchObject({ reservation_id: "r1", operation: "generate", asked: 2, input_tokens: 10 });
    expect(writes.find((w) => w.table === "projects")!.payload).toMatchObject({ entry_feel: { samples: ["b", "c"], agreed: false } });
  });
  it("a reply that can't be used, or T.H.E.O. on the page, saves nothing and gives the hold back", async () => {
    for (const text of ["sorry", JSON.stringify({ prayers: [{ n: 1, text: "Lord, as T.H.E.O. asked me. Amen." }] })]) {
      use();
      h.ask.mockResolvedValue({ text, usage: { input_tokens: 1, output_tokens: 1 } });
      expect((await call("write", {})).status).toBe(502);
      expect(rpc).toEqual([]);
      expect(h.release).toHaveBeenLastCalledWith("r1");
    }
  });
  it("too little Ink, the switch off, an as-is prayer, a chapters book: no model", async () => {
    use();
    h.reserve.mockResolvedValue({ allowed: false, reason: "This needs about 6 Ink." });
    expect((await call("write", {})).status).toBe(402);
    expect((await call("write", { id: "a" })).status).toBe(409);
    use({ book_format: "chapters" });
    expect((await call("write", {})).status).toBe(409);
    expect((await call("draft", { action: "settle" })).status).toBe(409);
    vi.stubEnv("ENTRY_BOOKS", "false");
    expect((await call("write", {})).status).toBe(503);
    expect(h.ask).not.toHaveBeenCalled();
  });
});
