import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** The analysis routes against the free account's one-analysis rule (migration 037). */

const mocks = vi.hoisted(() => ({
  claim: vi.fn(), finish: vi.fn(), unbilled: vi.fn(), release: vi.fn(), settle: vi.fn(), model: vi.fn(), inserts: [] as unknown[],
}));
vi.mock("@/lib/auth", () => ({ requireAuth: async () => ({ user: { id: "user" }, error: null }) }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true, retryAfterMs: 0 }) }));
vi.mock("@/lib/ink", () => ({
  reserveInk: async () => ({ allowed: true, reservationId: "r" }), releaseInkReservation: mocks.release, settleInkReservation: mocks.settle,
}));
vi.mock("@/lib/ink-caps", () => ({ claimFreeAnalysis: mocks.claim, finishFreeAnalysis: mocks.finish, logUnbilledInk: mocks.unbilled }));
vi.mock("@/lib/claude-lite", () => ({ askClaudeWithUsage: mocks.model, cleanJsonLite: (t: string) => t }));
vi.mock("@/lib/supabase", () => ({
  createServerClient: () => ({
    from(table: string) {
      const chain = {
        select: () => chain, eq: () => chain, order: () => chain, update: () => chain,
        insert: async (rows: unknown[]) => (mocks.inserts.push(...rows), { error: null }),
        single: async () => ({
          data: table === "projects" ? { id: "p", voice_profile: { tone: "plain" } }
            : { id: "t", full_text: "I tell this story every Easter.", segments: [], speaker_map: null, created_at: "2026-12-01T00:00:00Z" },
          error: null,
        }),
      };
      return chain;
    },
  }),
}));
import { POST as keyPoints } from "../../app/api/analyze/key-points/route";
import { POST as voice } from "../../app/api/analyze/voice-profile/route";

const call = (route: typeof keyPoints, extra = {}) =>
  route(new NextRequest("https://local.test/x", { method: "POST", body: JSON.stringify({ project_id: "p", transcript_id: "t", chunk_index: 0, ...extra }) }));

beforeEach(() => {
  for (const m of [mocks.finish, mocks.unbilled, mocks.release, mocks.settle]) m.mockReset().mockResolvedValue(undefined);
  mocks.claim.mockReset().mockResolvedValue("ok");
  mocks.model.mockReset().mockResolvedValue({ text: "[]", usage: { input_tokens: 5, output_tokens: 5 } });
  mocks.inserts = [];
});

describe("a free account's one analysis, at the routes", () => {
  it.each([["key points", keyPoints], ["voice", voice]])("%s: a second analysis gets the upgrade pop-up, no model call, and its hold back", async (_n, route) => {
    mocks.claim.mockResolvedValue("limit");
    const res = await call(route);
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ error: "out_of_ink", code: "free_limit" });
    expect(mocks.model).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledWith("r");
  });

  it("a part already read lets the page move on for free", async () => {
    mocks.claim.mockResolvedValue("skip");
    const res = await call(keyPoints);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ key_points: [], done: true });
    expect(mocks.model).not.toHaveBeenCalled();
    expect(await (await call(voice)).json()).toEqual({ voice_profile: { tone: "plain" } });
  });

  it("marks a read part done, and names it by recording and part", async () => {
    await call(keyPoints);
    expect(mocks.claim).toHaveBeenCalledWith("user", "p", "chunk", "t:0", "2026-12-01T00:00:00Z");
    expect(mocks.finish).toHaveBeenCalledWith("user", "chunk", "t:0", true);
  });

  it("hands the try back when the call never happened", async () => {
    mocks.model.mockRejectedValue(new Error("vendor down"));
    expect((await call(keyPoints)).status).toBe(500);
    expect(mocks.finish).toHaveBeenCalledWith("user", "chunk", "t:0", false);
  });

  it("an unreadable reply is not charged, but its cost is logged", async () => {
    mocks.model.mockResolvedValue({ text: "not json", usage: { input_tokens: 5, output_tokens: 5 } });
    expect(await (await call(keyPoints)).json()).toMatchObject({ parse_failed: true });
    expect(mocks.settle).not.toHaveBeenCalled();
    expect(mocks.finish).not.toHaveBeenCalled();
    expect(mocks.unbilled).toHaveBeenCalledTimes(1);
  });

  it("refuses a made-up part number", async () => {
    for (const chunk_index of [0.5, -1, "0"]) expect((await call(keyPoints, { chunk_index })).status).toBe(400);
    expect(mocks.model).not.toHaveBeenCalled();
  });
});
