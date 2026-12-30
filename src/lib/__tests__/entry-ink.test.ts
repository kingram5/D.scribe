import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { fakeDb } from "./helpers/fake-db";

// Sorting a book of prayers costs what today's Analysis costs. The money itself is
// proven against the real SQL in sql-039-ink.test.ts; this is when a route holds,
// hands over the charge, and lets go.
const h = vi.hoisted(() => ({ db: null as unknown, ask: vi.fn(), reserve: vi.fn(), release: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAuth: async () => ({ user: { id: "u1", user_metadata: {} }, error: null }) }));
vi.mock("@/lib/supabase", () => ({ createServerClient: () => h.db }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true, retryAfterMs: 0 }) }));
vi.mock("@/lib/claude-lite", async (orig) => ({ ...(await orig<Record<string, unknown>>()), askClaudeWithUsage: h.ask }));
vi.mock("@/lib/ink", async (orig) => ({ ...(await orig<Record<string, unknown>>()), reserveInk: h.reserve, releaseInkReservation: h.release }));

const BOOK = { id: "p1", user_id: "u1", title: "Bedside", audience: "General", book_format: "collection", num_chapters: 50, target_words_per_chapter: 150 };
const tape = (text: string, cut: string | null = null) => ({ id: "t1", audio_upload_id: null, full_text: text, segments: [{ start: 0, end: 1, text, speaker: "Speaker 0" }], speaker_map: null, word_count: 9, entries_cut_at: cut });
const prayer = (id: string, theme: string | null = null) => ({ id, title: `Prayer ${id}`, theme, chapter_number: 1, kept_beside: [], source_spans: null });

function book({ transcripts = [] as object[], chapters = [] as object[], rpc = { data: 1 as unknown, error: null as unknown } } = {}) {
  const save = vi.fn(async (..._a: unknown[]) => rpc);
  h.db = { ...fakeDb({ projects: () => BOOK, transcripts: () => transcripts, chapters: () => chapters }).db, rpc: save };
  return save;
}
const post = async (step: "cut" | "ideas") => {
  const { POST } = await import(`@/app/api/entries/${step}/route`);
  return (await POST(new NextRequest(`http://x/api/entries/${step}`, { method: "POST", body: JSON.stringify({ project_id: "p1" }) }))) as Response;
};
const reply = (text: string, input_tokens = 1000, output_tokens = 200) => ({ text, usage: { input_tokens, output_tokens } });

beforeEach(() => {
  vi.stubEnv("ENTRY_BOOKS", "true");
  vi.stubEnv("INK_METER_V2", "true");
  h.ask.mockReset().mockResolvedValue(reply('{"prayers":[{"title":"x","parts":[[1,2]]}]}'));
  h.reserve.mockReset().mockResolvedValue({ allowed: true, reservationId: "hold1", balance: 50, tier: "free" });
  h.release.mockReset().mockResolvedValue(undefined);
});

describe("the Ink for sorting", () => {
  it("is held like Analysis, and charged by the save itself, on what was used", async () => {
    const save = book({ transcripts: [tape("Lord, stay. Amen.")] });
    expect((await post("cut")).status).toBe(200);
    expect(h.reserve.mock.calls).toEqual([["u1", "analyze"]]);
    expect(save).toHaveBeenCalledWith("save_entry_cut", expect.objectContaining({
      p_charge: { reservation_id: "hold1", operation: "analyze", model: "sonnet", input_tokens: 1000, output_tokens: 200, cache_read_tokens: 0, cache_write_tokens: 0, v2: true },
    }));
    expect(h.release).toHaveBeenCalledWith("hold1");
  });

  it("a long recording read in parts is one hold and one charge", async () => {
    h.ask.mockResolvedValue(reply('{"prayers":[]}'));
    const save = book({ transcripts: [tape("Lord, I said this one out loud today. ".repeat(1200))] });
    expect((await post("cut")).status).toBe(200);
    expect(h.ask.mock.calls.length).toBeGreaterThan(1);
    expect(h.reserve).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
    const n = h.ask.mock.calls.length;
    expect((save.mock.calls[0][1] as { p_charge: object }).p_charge).toMatchObject({ input_tokens: 1000 * n, output_tokens: 200 * n });
  });

  it.each([
    ["the model fails", () => h.ask.mockRejectedValue(new Error("overloaded")), 0],
    ["the answer can't be read", () => h.ask.mockResolvedValue(reply('{"prayers":[{"title":"cut o')), 0],
  ])("nothing is saved or charged when %s, and the hold goes back", async (_n, breakIt, saves) => {
    breakIt();
    const save = book({ transcripts: [tape("Lord, stay. Amen.")] });
    expect((await post("cut")).status).toBe(502);
    expect(save).toHaveBeenCalledTimes(saves);
    expect(h.release).toHaveBeenCalledWith("hold1");
  });

  it("the hold goes back when the save fails", async () => {
    book({ transcripts: [tape("Lord, stay. Amen.")], rpc: { data: null, error: { message: "connection lost" } } });
    expect((await post("cut")).status).toBe(502);
    expect(h.release).toHaveBeenCalledWith("hold1");
  });

  it("short on Ink before the call: no model, and it says so plainly", async () => {
    h.reserve.mockResolvedValue({ allowed: false, reason: "This needs about 3 Ink and you have 1.2. Top up to continue.", balance: 1.2, tier: "free" });
    const save = book({ transcripts: [tape("Lord, stay. Amen.")], chapters: [prayer("a", "Work")] });
    const res = await post("cut");
    expect(res.status).toBe(402);
    expect(await res.json()).toEqual({ error: "out_of_ink", message: "This needs about 3 Ink and you have 1.2. Top up to continue. What's already sorted is saved, and this part wasn't charged." });
    expect(h.ask).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("short on Ink after the call: not saved, not charged, and it says that", async () => {
    book({ transcripts: [tape("Lord, stay. Amen.")], rpc: { data: null, error: { message: "Insufficient Ink balance" } } });
    const res = await post("cut");
    expect(res.status).toBe(402);
    expect((await res.json()).message).toBe("This part needs more Ink than you have left. Top up to continue. This part wasn't charged.");
    expect(h.release).toHaveBeenCalledWith("hold1");
  });

  it("grouping is charged the same way", async () => {
    h.ask.mockResolvedValue(reply('{"themes":[{"name":"Work","prayers":[1],"ideas":["For Monday"]}]}', 700, 90));
    const save = book({ chapters: [prayer("a")] });
    expect((await post("ideas")).status).toBe(200);
    expect(save).toHaveBeenCalledWith("save_entry_ideas", expect.objectContaining({
      p_target: 50, p_themes: [{ id: "a", theme: "Work" }], p_ideas: [{ theme: "Work", title: "For Monday" }],
      p_charge: expect.objectContaining({ operation: "analyze", model: "sonnet", input_tokens: 700, output_tokens: 90 }),
    }));
  });

  it("opening the page again, choosing between two alike, or having nothing to sort holds nothing", async () => {
    const words = [{ transcript_id: "t1", seg: 0, start: 0, end: 1, text: "Lord, the corn is curling and the sky keeps promising rain tomorrow." }];
    book({ transcripts: [tape("Lord, stay. Amen.", "2026-12-29")], chapters: Array.from({ length: 50 }, (_, i) => ({ ...prayer(`c${i}`, "All"), source_spans: i < 2 ? words : null })) });
    const { GET, PATCH } = await import("@/app/api/entries/route");
    const view = await (await GET(new NextRequest("http://x/api/entries?project_id=p1"))).json();
    expect(view.repeats).toHaveLength(1);
    await PATCH(new NextRequest("http://x/api/entries", { method: "PATCH", body: JSON.stringify({ project_id: "p1", action: "repeat", first: "c0", second: "c1", keep: "both" }) }));
    expect((await post("cut")).status).toBe(200);
    expect((await post("ideas")).status).toBe(200);
    expect(h.reserve).not.toHaveBeenCalled();
    expect(h.ask).not.toHaveBeenCalled();
  });
});
