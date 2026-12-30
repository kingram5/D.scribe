import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { bookCount } from "@/lib/book-format";
import { DOCUMENT_SPEAKER_MAP } from "@/lib/speakers";
import { fakeDb, type TableHandler } from "./helpers/fake-db";

// The doors around a book of prayers: what is closed while the switch is off, what
// the chapter steps refuse, and that a chapters book gets exactly what it got before.
const h = vi.hoisted(() => ({ db: null as unknown, askClaude: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAuth: async () => ({ user: { id: "u1", user_metadata: {} }, error: null }) }));
vi.mock("@/lib/supabase", () => ({ createServerClient: () => h.db }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true, retryAfterMs: 0 }) }));
vi.mock("@/lib/ink", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  checkInk: async () => ({ allowed: true }), recordInkUsage: async () => {},
  reserveInk: async () => ({ allowed: false, reason: "test stop" }), releaseInkReservation: async () => {}, settleInkReservation: async () => {},
}));
vi.mock("@/lib/claude-lite", async (orig) => ({ ...(await orig<Record<string, unknown>>()), askClaude: h.askClaude, askClaudeLite: h.askClaude, askClaudeWithUsage: h.askClaude }));

const use = (project: Record<string, unknown> | null, more: Record<string, TableHandler> = {}) => {
  const f = fakeDb({ projects: (q) => (q.op === "insert" ? { id: "p1", ...(q.payload as object) } : project), ...more });
  h.db = f.db;
  return f.writes;
};
const req = (path: string, body: unknown, method = "POST") => new NextRequest(`http://x${path}`, { method, body: JSON.stringify(body) });
const PRAYERS = { id: "p1", user_id: "u1", title: "Bedside", audience: "General", book_format: "collection", num_chapters: 50, target_words_per_chapter: 150 };
const CHAPTERS = { ...PRAYERS, book_format: "chapters" };
const OLD = { id: "p1", user_id: "u1", title: "Old", audience: "General", num_chapters: 8, target_words_per_chapter: 2500 };

beforeEach(() => { vi.unstubAllEnvs(); h.askClaude.mockReset(); });

describe("switch off", () => {
  it.each(["cut", "ideas"])("%s reaches no model", async (step) => {
    use(PRAYERS);
    const { POST } = await import(`@/app/api/entries/${step}/route`);
    expect((await POST(req(`/api/entries/${step}`, { project_id: "p1" }))).status).toBe(503);
    expect(h.askClaude).not.toHaveBeenCalled();
  });
  it("no book of prayers can be made", async () => {
    const writes = use(null);
    const { POST } = await import("@/app/api/project/route");
    expect((await POST(req("/api/project", { title: "x", book_format: "collection" }))).status).toBe(400);
    expect(writes).toHaveLength(0);
  });
});

describe("making a book", () => {
  it("a chapters book is saved with the same columns as before", async () => {
    vi.stubEnv("ENTRY_BOOKS", "true");
    const { POST } = await import("@/app/api/project/route");
    for (const body of [{ title: "x" }, { title: "x", book_format: "chapters" }]) {
      const writes = use(null);
      expect((await POST(req("/api/project", body))).status).toBe(201);
      expect(Object.keys(writes[0].payload as object).sort()).toEqual(["audience", "description", "scripture_translation", "title", "user_id"]);
    }
  });
  it("a collection starts at 50 prayers of about 150 words", async () => {
    vi.stubEnv("ENTRY_BOOKS", "true");
    const writes = use(null);
    const { POST } = await import("@/app/api/project/route");
    expect((await POST(req("/api/project", { title: "x", book_format: "collection" }))).status).toBe(201);
    expect(writes[0].payload).toMatchObject({ book_format: "collection", num_chapters: 50, target_words_per_chapter: 150 });
  });
  it.each(["story", "workbook", "poem", null, 7])("%s is not offered", async (book_format) => {
    vi.stubEnv("ENTRY_BOOKS", "true");
    use(null);
    const { POST } = await import("@/app/api/project/route");
    expect((await POST(req("/api/project", { title: "x", book_format }))).status).toBe(400);
  });
});

describe("the chapter steps", () => {
  const chapter = { id: "c1", project_id: "p1", chapter_number: 1, title: "t", key_point_ids: [], summary: "", project: PRAYERS, projects: PRAYERS };
  const steps: [string, string, unknown][] = [
    ["key points", "@/app/api/analyze/key-points/route", { project_id: "p1", transcript_id: "t1", chunk_index: 0 }],
    ["outline", "@/app/api/outline/route", { project_id: "p1" }],
    ["outline expand", "@/app/api/outline/expand/route", { project_id: "p1" }],
    ["chapter writing", "@/app/api/generate/route", { chapter_id: "c1", project_id: "p1" }],
    ["quote search (switch off)", "@/app/api/enrich/route", { chapter_id: "c1" }],
    ["smoothing pass", "@/app/api/coherence/route", { project_id: "p1" }],
    ["old one-shot analysis", "@/app/api/analyze/route", { project_id: "p1", transcript_id: "t1" }],
    ["foreword (switch off)", "@/app/api/generate/route", { project_id: "p1", type: "foreword", chapter_id: "c1" }],
  ];
  it.each(steps)("%s refuses a book of prayers and touches nothing", async (_n, path, body) => {
    const writes = use(PRAYERS, { transcripts: () => ({ id: "t1", project_id: "p1", full_text: "words", segments: [] }), chapters: (q) => (q.single ? chapter : [chapter]) });
    const { POST } = await import(path);
    const res = await POST(req("/x", body));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("isn't ready for a book of prayers");
    expect(writes).toHaveLength(0);
    expect(h.askClaude).not.toHaveBeenCalled();
  });
  it.each(steps)("%s still lets a chapters book through, before and after migration 039", async (_n, path, body) => {
    for (const project of [CHAPTERS, OLD]) {
      use(project, { chapters: (q) => (q.single ? { ...chapter, project, projects: project } : [{ ...chapter, project, projects: project }]) });
      const { POST } = await import(path);
      const res = await POST(req("/x", body)).catch(() => null);
      const text = res ? await res.text().catch(() => "") : "";
      expect(text).not.toContain("book of prayers");
    }
  });
  it("no verse is looked for on a prayer kept as is, whether the book or the prayer says so", async () => {
    vi.stubEnv("ENTRY_BOOKS", "true");
    const { POST } = await import("@/app/api/enrich/route");
    for (const [mode, own] of [["keep", null], ["improve", "keep"]]) {
      const writes = use(PRAYERS, { chapters: () => ({ ...chapter, source_spans: [], entry_mode: own, projects: { ...PRAYERS, entry_mode: mode } }) });
      const res = await POST(req("/x", { chapter_id: "c1" }));
      expect(res.status).toBe(409);
      expect((await res.json()).error).toContain("kept exactly as is");
      expect(writes).toHaveLength(0);
    }
    expect(h.askClaude).not.toHaveBeenCalled();
  });
  it("a prayer that is written gets verses only: no famous names are asked for or looked up", async () => {
    vi.stubEnv("ENTRY_BOOKS", "true");
    use(PRAYERS, { chapters: (q) => (q.single ? { ...chapter, source_spans: null, theme: "Grief", projects: { ...PRAYERS, entry_mode: "keep" } } : [chapter]) });
    h.askClaude.mockResolvedValue({ text: JSON.stringify({ verses: [], quotes: [{ quote: "Be brave and be kind.", author: "Ann Lee" }], voices: ["Ann Lee"], saved: [] }), usage: { input_tokens: 1, output_tokens: 1 } });
    const net = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network"));
    const { POST } = await import("@/app/api/enrich/route");
    const res = await POST(req("/x", { chapter_id: "c1" }));
    expect([res.status, await res.json()]).toEqual([200, []]);
    expect(net).not.toHaveBeenCalled();
    expect(h.askClaude.mock.calls[0][1]).toContain("Only scripture goes in this book");
    expect(h.askClaude.mock.calls[0][1]).not.toContain("8 well-known quotes");
    net.mockRestore();
  });
  it("the prayers routes refuse a chapters book", async () => {
    vi.stubEnv("ENTRY_BOOKS", "true");
    use(CHAPTERS);
    const { PATCH } = await import("@/app/api/entries/route");
    const { POST } = await import("@/app/api/entries/cut/route");
    expect((await PATCH(req("/api/entries", { project_id: "p1", action: "skip" }, "PATCH"))).status).toBe(409);
    expect((await POST(req("/api/entries/cut", { project_id: "p1" }))).status).toBe(409);
  });
  it("someone else's book is not found", async () => {
    use(null, { projects: (q) => { expect(q.filters).toContainEqual(["eq", "user_id", "u1"]); return null; } });
    const { PATCH } = await import("@/app/api/entries/route");
    expect((await PATCH(req("/api/entries", { project_id: "p1", action: "skip" }, "PATCH"))).status).toBe(404);
  });
});

describe("a book with more prayers than the author planned", () => {
  const WORDS = "Lord, the corn is curling and the sky keeps promising. We would take a slow soaker overnight.";
  const row = (i: number, words: string, extra = {}) => ({ id: `c${i}`, title: `Prayer ${i}`, theme: "All", chapter_number: i, kept_beside: [], source_spans: [{ transcript_id: "t1", seg: 0, start: 0, end: 1, text: words }], ...extra });
  const alike = (i: number) => `Father, bless ${["Ann", "Bo", "Cy", "Di"][i % 4]}${i} and the ${["roof", "goat", "cello"][i % 3]}${i * 7} on road ${i * 13}.`;
  const open = (id: string, pick: string | null = null) => ({ id, project_id: "p1", theme: "All", title: `Idea ${id}`, pick, skipped: false, chapter_id: null, transcript_id: null, sort_order: 0 });
  const book = (chapters: object[], ideas: object[] = [], transcripts: object[] = []) => {
    vi.stubEnv("ENTRY_BOOKS", "true");
    const f = fakeDb({ projects: () => PRAYERS, chapters: () => chapters, entry_ideas: () => ideas, transcripts: () => transcripts, audio_uploads: () => [{ id: "u1", file_name: "my prayers.docx" }] });
    const rpc = vi.fn(async (..._a: unknown[]) => ({ data: true as unknown, error: null }));
    h.db = { ...f.db, rpc };
    return { rpc, writes: f.writes };
  };
  const view = async () => {
    const { GET } = await import("@/app/api/entries/route");
    return (await GET(new NextRequest("http://x/api/entries?project_id=p1"))).json();
  };
  const patch = async (body: object) => {
    const { PATCH } = await import("@/app/api/entries/route");
    return PATCH(req("/api/entries", { project_id: "p1", ...body }, "PATCH"));
  };
  const many = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1, alike(i + 1)));

  it("grows the count and settles back, and leaves the author's own number alone", async () => {
    expect([bookCount(50, 32), bookCount(50, 50), bookCount(50, 120)]).toEqual([50, 50, 120]);
    const { writes } = book(many(120), [open("a"), open("b", "write")]);
    const full = await view();
    expect([full.set, full.target, full.entries.length, full.ideas.map((i: { id: string }) => i.id)]).toEqual([50, 120, 120, ["b"]]);
    book(many(40), [open("a"), open("b", "write")]);
    const fewer = await view();
    expect([fewer.set, fewer.target, fewer.ideas.length]).toEqual([50, 50, 2]);
    expect(writes).toHaveLength(0);
  });

  it("skipping the rest leaves ideas alone that aren't on the screen", async () => {
    const { writes } = book(many(60), [open("hidden")]);
    await patch({ action: "skip" });
    expect(writes.filter((w) => w.table === "entry_ideas" && w.filters.some(([, , v]) => Array.isArray(v) && v.includes("hidden")))).toHaveLength(0);
  });

  it("says what is still waiting by its own name, and where a prayer came from", async () => {
    const said = { id: "t1", audio_upload_id: null, full_text: WORDS, segments: [{ start: 0, end: 1, text: WORDS, speaker: "Speaker 0" }], speaker_map: null, word_count: 17, entries_cut_at: "x" };
    const doc = { id: "t2", audio_upload_id: "u1", full_text: WORDS, segments: [{ start: 0, end: 0, text: WORDS, speaker: Object.keys(DOCUMENT_SPEAKER_MAP)[0] }], speaker_map: DOCUMENT_SPEAKER_MAP, word_count: 17, entries_cut_at: null };
    book([row(1, WORDS)], [], [said, doc]);
    const v = await view();
    expect(v.waiting).toEqual([{ kind: "document", file: "my prayers.docx" }]);
    expect(v.entries[0].from).toEqual({ kind: "recording", file: null });
  });

  it("asks about two that look the same, and does only what the author taps", async () => {
    const two = [row(1, WORDS), row(2, WORDS.replace("Lord,", "Lord, um,")), row(3, alike(3))];
    const { rpc } = book(two);
    expect((await view()).repeats).toEqual([{ first: "c1", second: "c2" }]);
    expect(rpc).not.toHaveBeenCalled();
    for (const [keep, drop] of [["first", "c2"], ["second", "c1"], ["both", null]]) {
      expect((await patch({ action: "repeat", first: "c1", second: "c2", keep })).status).toBe(200);
      expect(rpc).toHaveBeenLastCalledWith("settle_repeat", { p_project_id: "p1", p_user_id: "u1", p_first: "c1", p_second: "c2", p_drop: drop });
    }
    rpc.mockClear();
    expect((await patch({ action: "repeat", first: "c1", second: "c2", keep: "neither" })).status).toBe(400);
    expect((await patch({ action: "repeat", first: "c1", second: "gone", keep: "first" })).status).toBe(409);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: false, error: null });
    expect((await patch({ action: "repeat", first: "c1", second: "c2", keep: "first" })).status).toBe(409);
    book([row(1, WORDS, { kept_beside: ["c2"] }), two[1]]);
    expect((await view()).repeats).toEqual([]);
  });
});

describe("a talk about one idea", () => {
  const talk = [{ role: "assistant", content: "Who comes to mind?" }, { role: "user", content: "Lord, hold my dad." }, { role: "user", content: "Amen." }];
  const summarize = async (project: Record<string, unknown>, body: object) => {
    h.askClaude.mockResolvedValue({ text: JSON.stringify({ topic: "Losing my dad" }), usage: { input_tokens: 1, output_tokens: 1 } });
    const row = (id: string): TableHandler => (q) => (q.op === "insert" ? { id } : null);
    const writes = use(project, { audio_uploads: row("up1"), transcripts: row("t1") });
    const { POST } = await import("@/app/api/brainstorm/summarize/route");
    expect((await POST(req("/x", { messages: talk, project_id: "p1", ...body }))).status).toBe(201);
    return writes;
  };
  it("ties the recording to the idea of this book only", async () => {
    const w = (await summarize(PRAYERS, { idea_id: "i1" })).find((x) => x.table === "entry_ideas");
    expect(w?.payload).toEqual({ transcript_id: "t1", pick: "talk" });
    expect(w?.filters).toEqual(expect.arrayContaining([["eq", "id", "i1"], ["eq", "project_id", "p1"]]));
  });
  it("an ordinary talk never touches the ideas table", async () => {
    expect((await summarize(CHAPTERS, {})).some((x) => x.table === "entry_ideas")).toBe(false);
  });
});
