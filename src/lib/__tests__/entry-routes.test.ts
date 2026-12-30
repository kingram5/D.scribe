import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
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
    ["quote search", "@/app/api/enrich/route", { chapter_id: "c1" }],
    ["smoothing pass", "@/app/api/coherence/route", { project_id: "p1" }],
    ["old one-shot analysis", "@/app/api/analyze/route", { project_id: "p1", transcript_id: "t1" }],
    ["foreword", "@/app/api/generate/route", { project_id: "p1", type: "foreword", chapter_id: "c1" }],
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
