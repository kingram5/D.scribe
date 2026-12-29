import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** Who pays, at the four routes the free first chapter covers (migration 038). */

const m = vi.hoisted(() => ({
  claim: vi.fn(), finish: vi.fn(), cover: vi.fn(), status: vi.fn(), checkInk: vi.fn(), dailyRefusal: vi.fn(), charge: vi.fn(), flat: vi.fn(), model: vi.fn(), audio: vi.fn(),
  updates: [] as unknown[],
}));
vi.mock("@/lib/auth", () => ({ requireAuth: async () => ({ user: { id: "user" }, error: null }) }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true, retryAfterMs: 0 }) }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/ink", () => ({ checkInk: m.checkInk, dailyRefusal: m.dailyRefusal, recordInkUsage: m.charge, recordFlatInkUsage: m.flat, inkPerAudioMinute: () => 0.44 }));
vi.mock("@/lib/free-chapter", async () => {
  const { NextResponse } = await import("next/server");
  return {
    claimFreeStep: m.claim, finishFreeStep: m.finish, coverFreeAudio: m.cover, freeChapterStatus: m.status,
    alreadyRunning: (message: string) => NextResponse.json({ error: message }, { status: 409 }),
  };
});
vi.mock("@/lib/analysis-moments-server", () => ({ loadAnalysisGuidance: async () => "" }));
vi.mock("@/lib/style-memory", async (orig) => ({ ...(await orig<object>()), loadStyleMemory: async () => null }));
vi.mock("@/lib/voice-dials-store", () => ({ loadVoiceDialsBlock: async () => "" }));
vi.mock("@/lib/r2", () => ({ getDownloadUrl: async () => "https://r2.test/a" }));
vi.mock("@/lib/deepgram", () => ({ transcribeAudio: m.audio }));
vi.mock("@/lib/claude-lite", async (orig) => ({ ...(await orig<object>()), askClaudeWithUsage: m.model }));
vi.mock("@/lib/supabase", () => ({
  createServerClient: () => ({
    rpc: async () => ({ data: [{ id: "c1" }], error: null }),
    from(table: string) {
      const row = table === "chapters" ? { id: "c1", project_id: "p", chapter_number: 1, title: "One", summary: "s", key_point_ids: [], target_word_count: 1000, status: "outlined" }
        : table === "audio_uploads" ? { id: "u", project_id: "p", file_path: "p/a.mp3", file_name: "a.mp3" }
        : { id: "p", title: "Book", audience: "General", voice_profile: null };
      const rows = table === "key_points" ? [{ id: "k", title: "t", summary: "s" }] : [];
      const chain: Record<string, unknown> = {
        single: async () => ({ data: row, error: null }), maybeSingle: async () => ({ data: null, error: null }),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok),
      };
      for (const f of ["select", "eq", "in", "lt", "order", "limit", "delete", "insert"]) chain[f] = () => chain;
      chain.update = (v: unknown) => (m.updates.push(v), chain);
      return chain;
    },
  }),
}));
import { POST as generate } from "../../app/api/generate/route";
import { POST as outline } from "../../app/api/outline/route";
import { POST as transcribe } from "../../app/api/transcribe/route";

const req = (body: object) => new NextRequest("https://local.test/x", { method: "POST", body: JSON.stringify(body) });
const EMPTY = { allowed: false, reason: "short", balance: 1, tier: "free" };
const events = (list: object[]) => new Response(list.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), { status: 200 });
const text = { type: "content_block_delta", delta: { type: "text_delta", text: "A finished chapter." } };
const start = { type: "message_start", message: { usage: { input_tokens: 700 } } };
const end = { type: "message_delta", usage: { output_tokens: 900 } };

beforeEach(() => {
  for (const f of [m.finish, m.charge, m.flat]) f.mockReset().mockResolvedValue(0);
  m.claim.mockReset().mockResolvedValue("yes");
  m.checkInk.mockReset().mockResolvedValue(EMPTY);
  m.dailyRefusal.mockReset().mockResolvedValue(null);
  m.cover.mockReset().mockResolvedValue(0);
  m.status.mockReset().mockResolvedValue({ on: false, minutesLeft: 0, chapterLeft: false });
  m.model.mockReset().mockResolvedValue({ text: JSON.stringify([{ title: "One", summary: "s", key_point_ids: [1] }]), usage: { input_tokens: 5, output_tokens: 6 } });
  m.audio.mockReset().mockResolvedValue({ full_text: "x", segments: [], word_count: 1, speaker_count: 1, duration_seconds: 45 * 60 });
  m.updates = [];
  vi.stubGlobal("fetch", vi.fn(async () => events([start, text, end])));
});

describe("chapter", () => {
  it("writes the first one with an empty wallet and charges nothing", async () => {
    const res = await generate(req({ chapter_id: "c1" }));
    expect(await res.text()).toContain('"done":true');
    expect(m.claim).toHaveBeenCalledWith("user", "chapter", "c1", expect.any(String));
    expect(m.finish).toHaveBeenCalledTimes(1);
    expect(m.finish.mock.calls[0].slice(0, 4)).toEqual(["user", "chapter", "c1", "done"]);
    expect(m.finish.mock.calls[0][4].usage).toEqual({ input_tokens: 700, output_tokens: 900 });
    expect(m.checkInk).not.toHaveBeenCalled();
    expect(m.charge).not.toHaveBeenCalled();
  });

  it("not covered: short wallet gets the pop-up and no vendor call; a full one is charged", async () => {
    m.claim.mockResolvedValue("no");
    expect((await generate(req({ chapter_id: "c1" }))).status).toBe(402);
    expect(fetch).not.toHaveBeenCalled();
    expect(m.updates).toEqual([]);
    m.checkInk.mockResolvedValue({ allowed: true, balance: 10, tier: "free" });
    await (await generate(req({ chapter_id: "c1" }))).text();
    expect(m.charge).toHaveBeenCalledTimes(1);
    expect(m.finish).not.toHaveBeenCalled();
  });

  it("a second tab is told so, and nothing is charged", async () => {
    m.claim.mockResolvedValue("busy");
    const res = await generate(req({ chapter_id: "c1" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/another tab/);
    expect(fetch).not.toHaveBeenCalled();
    expect(m.charge).not.toHaveBeenCalled();
  });

  it("gives the try back when the vendor refuses, and keeps it used when the text breaks off", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("busy", { status: 529 })));
    await generate(req({ chapter_id: "c1" }));
    expect(m.finish.mock.calls[0][3]).toBe("unused");
    m.finish.mockClear();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no network"); }));
    await expect(generate(req({ chapter_id: "c1" }))).rejects.toThrow();
    expect(m.finish.mock.calls[0][3]).toBe("unused");
    m.finish.mockClear();
    vi.stubGlobal("fetch", vi.fn(async () => events([start, text, { type: "error", error: { type: "overloaded_error" } }])));
    await (await generate(req({ chapter_id: "c1" }))).text();
    expect(m.finish).toHaveBeenCalledTimes(1);
    expect(m.finish.mock.calls[0][3]).toBe("failed");
    expect(m.finish.mock.calls[0][4].usage.output_tokens).toBeGreaterThan(0); // counted from the text we got
  });

  it("the foreword is never covered", async () => {
    expect((await generate(req({ type: "foreword", project_id: "p" }))).status).toBe(402);
    expect(m.claim).not.toHaveBeenCalled();
  });
});

describe("outline", () => {
  it("builds the first one with an empty wallet, both calls on us", async () => {
    const res = await outline(req({ project_id: "p", num_chapters: 1 }));
    expect(res.status).toBe(200);
    expect(m.finish.mock.calls[0].slice(0, 4)).toEqual(["user", "outline", "p", "done"]);
    expect(m.charge).not.toHaveBeenCalled();
  });
  it("closes the try on failure, given back only if nothing was reached", async () => {
    m.model.mockResolvedValue({ text: "not json", usage: { input_tokens: 5, output_tokens: 6 } });
    expect((await outline(req({ project_id: "p" }))).status).toBe(500);
    expect(m.finish.mock.calls[0][3]).toBe("failed");
    m.model.mockRejectedValue(new Error("down"));
    await outline(req({ project_id: "p" }));
    expect(m.finish.mock.calls[1][3]).toBe("unused");
    expect(m.charge).not.toHaveBeenCalled();
  });
  it("not covered: the wallet decides", async () => {
    m.claim.mockResolvedValue("no");
    expect((await outline(req({ project_id: "p" }))).status).toBe(402);
    expect(m.model).not.toHaveBeenCalled();
  });
});

describe("recording", () => {
  it("covers 30 of 45 minutes and charges the other 15", async () => {
    m.checkInk.mockResolvedValue({ allowed: true, balance: 10, tier: "free" });
    m.cover.mockResolvedValue(30);
    expect((await transcribe(req({ audio_upload_id: "u" }))).status).toBe(201);
    expect(m.cover).toHaveBeenCalledWith("user", "u", "p", 45, 0.44);
    expect(m.flat.mock.calls[0][4]).toBeCloseTo(6.6, 5);
  });
  it("charges nothing when all of it is covered", async () => {
    m.checkInk.mockResolvedValue({ allowed: true, balance: 10, tier: "free" });
    m.cover.mockResolvedValue(45);
    await transcribe(req({ audio_upload_id: "u" }));
    expect(m.flat).not.toHaveBeenCalled();
  });
  it("runs on an empty wallet only while free minutes are left and no ceiling is full", async () => {
    expect((await transcribe(req({ audio_upload_id: "u" }))).status).toBe(402);
    m.status.mockResolvedValue({ on: true, minutesLeft: 12, chapterLeft: true });
    expect((await transcribe(req({ audio_upload_id: "u" }))).status).toBe(201);
    m.dailyRefusal.mockResolvedValue({ allowed: false, code: "daily_limit", reason: "later", balance: 0, tier: "" });
    expect((await transcribe(req({ audio_upload_id: "u" }))).status).toBe(503);
    expect(m.audio).toHaveBeenCalledTimes(1);
  });
});
