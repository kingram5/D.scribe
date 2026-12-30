import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({
  sources: [] as Record<string, unknown>[], candidates: [] as Record<string, unknown>[], existing: [] as Record<string, unknown>[],
  inserts: [] as Record<string, unknown>[], updates: [] as Record<string, unknown>[], sourceError: false, owner: "user",
  model: vi.fn(), bill: vi.fn(), filters: [] as [string, string, unknown][],
  quotes: [] as Record<string, unknown>[], sourceRows: [] as Record<string, unknown>[], deletes: [] as string[], insertError: false,
}));
vi.mock("@/lib/auth", () => ({ requireAuth: async () => ({ user: { id: "user" } }) }));
vi.mock("@/lib/ink", () => ({ checkInk: async () => ({ allowed: true }), recordFlatInkUsage: mocks.bill }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/claude-lite", () => ({ askClaudeWithUsage: mocks.model, cleanJson: (text: string) => text }));
vi.mock("@/lib/supabase", () => ({ createServerClient: () => ({
  from(table: string) {
    let operation = "select";
    const result = () => {
      if (operation === "insert" && table === "enrichments" && mocks.insertError) return { data: null, error: { message: "offline" } };
      if (operation === "insert" && table === "research_items") return { data: mocks.sourceRows.map((_, i) => ({ id: `row${i}` })), error: null };
      if (table === "research_items") return { data: mocks.sources, error: mocks.sourceError ? { message: "offline" } : null };
      if (table === "projects") return { data: { id: "project" }, error: null };
      if (table === "chapters") return { data: [{ id: "chapter" }], error: null };
      if (table === "enrichments") return { data: operation === "insert" ? mocks.inserts : mocks.existing, error: null };
      return { data: [], error: null };
    };
    const chain = {
      select: () => chain,
      eq: (column: string, value: unknown) => { mocks.filters.push([table, column, value]); return chain; },
      in: () => chain,
      delete: () => { operation = "delete"; mocks.deletes.push(table); return chain; },
      insert: (items: Record<string, unknown>[]) => { operation = "insert"; (table === "research_items" ? mocks.sourceRows : mocks.inserts).push(...items); return chain; },
      update: (patch: Record<string, unknown>) => { operation = "update"; mocks.updates.push(patch); return chain; },
      single: async () => {
        if (table === "chapters") return { data: { id: "chapter", title: "Test", summary: "Test", key_point_ids: [], projects: { id: "project", user_id: mocks.owner, audience: "General" } } };
        if (table === "enrichments") return { data: { ...mocks.existing[0], chapters: { project_id: "project", projects: { user_id: mocks.owner } } }, error: null };
        return result();
      },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return chain;
  },
}) }));
import { GET, POST, PATCH } from "../../app/api/enrich/route";
const safe = { quote_text: "A carefully sourced observation for this chapter.", source_author: "A named researcher", source_title: "A research article", source_type: "article", relevance_note: "Relevant", id: "safe", chapter_id: "chapter", included: true };
const unsafe = { ...safe, id: "unsafe", source_author: "Adolf Hitler", source_title: "Mein Kampf" };
const source = (item = safe) => ({ text: item.quote_text, attribution: item.source_author, source_title: item.source_title, source_url: "https://example.org/research" });
const pick = (n: unknown, extra: Record<string, unknown> = {}) => ({ source: n, source_type: "article", relevance_note: "Relevant", ...extra });
const request = (method: string, body: unknown) => new NextRequest("https://local.test/api/enrich", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => {
  mocks.sources = [source(), source(unsafe)]; mocks.candidates = [pick(1), pick(2)]; mocks.existing = []; mocks.inserts = []; mocks.updates = []; mocks.sourceError = false; mocks.owner = "user"; mocks.filters = [];
  mocks.quotes = []; mocks.sourceRows = []; mocks.deletes = []; mocks.insertError = false;
  mocks.model.mockReset().mockImplementation(async () => ({ text: JSON.stringify({ verses: [], quotes: mocks.quotes, voices: [], saved: mocks.candidates }), usage: { input_tokens: 0, output_tokens: 0 } })); mocks.bill.mockReset().mockResolvedValue(undefined);
});
describe("enrichment server boundaries (mocked services)", () => {
  it("filters generated candidates before auto-selection or persistence", async () => {
    const response = await POST(request("POST", { chapter_id: "chapter" }));
    expect(response.status).toBe(200); expect(mocks.inserts).toHaveLength(1);
    expect(mocks.inserts[0]).toMatchObject({ source_author: safe.source_author, included: true });
    expect(JSON.stringify(await response.json())).not.toContain("Adolf Hitler");
    expect(mocks.model.mock.calls[0][1]).not.toContain("Mein Kampf;");
  });
  it("filters already-included cached suggestions without modifying stored rows", async () => {
    mocks.existing = [safe, unsafe];
    const response = await GET(new NextRequest("https://local.test/api/enrich?project_id=project"));
    expect(await response.json()).toEqual({ chapter: [{ ...safe, source_url: "https://example.org/research" }] }); expect(mocks.updates).toEqual([]);
    expect(mocks.filters).toContainEqual(["research_items", "user_id", "user"]);
    expect(mocks.filters).toContainEqual(["research_items", "project_id", "project"]);
  });
  it.each(["missing", "unsafe", "unknown"])("never offers a saved source, and never charges, when sources are %s", async (kind) => {
    mocks.sources = kind === "missing" ? [] : [source(kind === "unsafe" ? unsafe : { ...safe, source_author: "Unknown" })];
    const response = await POST(request("POST", { chapter_id: "chapter" }));
    expect(response.status).toBe(200); expect(await response.json()).toEqual([]);
    expect(mocks.bill).not.toHaveBeenCalled(); expect(mocks.inserts).toEqual([]); expect(mocks.sourceRows).toEqual([]);
  });
  describe("a famous quote found on the person's page", () => {
    const words = "Few things can help an individual more than to place responsibility on him, and to let him know that you trust him.";
    const content = `== Quotes ==\n=== ''Up From Slavery'' (1901) ===\n* ${words}\n** Chapter XI`;
    beforeEach(() => {
      mocks.sources = []; mocks.quotes = [{ quote: words, author: "Booker T. Washington", relevance_note: "Trust" }];
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ query: { pages: [{ title: "Booker T. Washington", revisions: [{ slots: { main: { content } } }] }] } }))));
    });
    afterEach(() => { vi.unstubAllGlobals(); });
    it("saves its source page, so it still passes the check on the next read", async () => {
      await POST(request("POST", { chapter_id: "chapter" }));
      expect(mocks.sourceRows).toHaveLength(1);
      expect(mocks.sourceRows[0]).toMatchObject({ text: words, attribution: "Booker T. Washington", source_url: "https://en.wikiquote.org/wiki/Booker_T._Washington", themes: ["quote-lookup"] });
      mocks.sources = mocks.sourceRows; mocks.existing = [{ ...mocks.inserts[0], id: "new" }];
      const back = await GET(new NextRequest("https://local.test/api/enrich?project_id=project"));
      expect((await back.json()).chapter).toHaveLength(1);
      expect(mocks.bill).toHaveBeenCalledTimes(1);
    });
    it("removes the saved source and charges nothing when the quote can't be saved", async () => {
      mocks.insertError = true;
      expect((await POST(request("POST", { chapter_id: "chapter" }))).status).toBe(500);
      expect(mocks.deletes).toEqual(["research_items"]); expect(mocks.bill).not.toHaveBeenCalled();
    });
  });
  it("returns a smaller or empty verified list without requesting replacement quotes", async () => {
    mocks.candidates = [pick(7), pick("Hitler"), { ...safe, quote_text: "An invented ungrounded substitute." }];
    const response = await POST(request("POST", { chapter_id: "chapter" }));
    expect(response.status).toBe(200); expect(await response.json()).toEqual([]); expect(mocks.model).toHaveBeenCalledTimes(1); expect(mocks.inserts).toEqual([]);
  });
  it("saves the source's own words even when the model retypes them wrong", async () => {
    // 12/29: every real answer was thrown away because the model had to retype
    // the quote, name and title exactly. Now only its number counts.
    mocks.candidates = [pick(1, { quote_text: "A carefully-sourced observation!", source_author: "Someone else", source_title: "Wrong", source_type: "made up" })];
    await POST(request("POST", { chapter_id: "chapter" }));
    expect(mocks.inserts).toHaveLength(1);
    expect(mocks.inserts[0]).toMatchObject({ quote_text: safe.quote_text, source_author: safe.source_author, source_title: safe.source_title, source_type: "article" });
    mocks.existing = [{ ...mocks.inserts[0], id: "new" }];
    const back = await GET(new NextRequest("https://local.test/api/enrich?project_id=project"));
    expect((await back.json()).chapter).toHaveLength(1);
  });
  it("charges a flat 3 Ink once, and only when there are quotes to show", async () => {
    mocks.candidates = [];
    await POST(request("POST", { chapter_id: "chapter" }));
    expect(mocks.model).toHaveBeenCalled(); expect(mocks.bill).not.toHaveBeenCalled();
    mocks.candidates = [pick(1)];
    await POST(request("POST", { chapter_id: "chapter" }));
    expect(mocks.bill.mock.calls).toEqual([["user", "project", "enrich", "sonnet", 3]]);
  });
  it("keeps only the reference of an NLT verse the writer did not keep", async () => {
    mocks.existing = [{ ...safe, id: "old", included: false, source_type: "scripture", quote_text: "Stand-in words for a verse.", source_author: "New Living Translation", source_title: "Isaiah 43:19 (NLT)" }];
    await POST(request("POST", { chapter_id: "chapter" }));
    expect(mocks.updates).toEqual([{ text: "Isaiah 43:19 (NLT)" }]);
    expect(mocks.filters).toContainEqual(["research_items", "text", "Stand-in words for a verse."]);
  });
  it("uses a repeated number once and never offers a quote already shown in this book", async () => {
    mocks.candidates = [pick(1), pick(1)];
    await POST(request("POST", { chapter_id: "chapter" })); expect(mocks.inserts).toHaveLength(1);
    mocks.inserts = []; mocks.model.mockClear(); mocks.existing = [{ ...safe, included: false }];
    const again = await POST(request("POST", { chapter_id: "chapter" }));
    expect(await again.json()).toHaveLength(1);
    expect(mocks.inserts).toEqual([]); expect(mocks.deletes).toEqual([]);
  });
  it("lists saved sources by number and asks for no scripture in a secular book", async () => {
    await POST(request("POST", { chapter_id: "chapter" }));
    const prompt = mocks.model.mock.calls[0][1] as string;
    expect(prompt).toContain(`1. "${safe.quote_text}"`);
    expect(prompt).toContain("This is not a faith book");
  });
  it("rejects unsafe inclusion even if the client bypasses the UI; still allows removing it", async () => {
    mocks.existing = [unsafe];
    expect((await PATCH(request("PATCH", { id: "unsafe", included: true }))).status).toBe(422);
    expect(mocks.updates).toEqual([]);
    expect((await PATCH(request("PATCH", { id: "unsafe", included: false }))).status).toBe(200);
    expect(mocks.updates).toEqual([{ included: false }]);
  });
  it("rejects unverifiable inclusion and accepts owned verified sources", async () => {
    mocks.existing = [safe]; mocks.sources = [];
    expect((await PATCH(request("PATCH", { id: "safe", included: true }))).status).toBe(422);
    mocks.sources = [source()]; expect((await PATCH(request("PATCH", { id: "safe", included: true }))).status).toBe(200);
    expect(mocks.updates).toEqual([{ included: true }]);
  });
  it("fails closed when verification fails and preserves ownership checks", async () => {
    mocks.existing = [safe]; mocks.sourceError = true;
    expect((await GET(new NextRequest("https://local.test/api/enrich?project_id=project"))).status).toBe(503);
    expect((await PATCH(request("PATCH", { id: "safe", included: true }))).status).toBe(503);
    expect(mocks.updates).toEqual([]); mocks.owner = "another-user";
    expect((await PATCH(request("PATCH", { id: "safe", included: true }))).status).toBe(401);
  });
});
