/**
 * A chapter step is bought once, however many times the page asks for it.
 * Replays 1/1/2027: the editor page was left and restarted, and chapters 1 and 2
 * were each read (and billed) four times.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  passes: new Map<string, Record<string, unknown>>(),
  claims: new Map<string, number>(),
  chapterStatus: "generated",
  inkAllowed: true,
  runs: 0,
  work: null as null | (() => Promise<void>),
}));

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireAuth: async () => ({ user: { id: "u1" }, error: null }) }));
vi.mock("@/lib/ink", () => ({
  publisherReadyEnabled: () => true,
  checkInk: async () => (h.inkAllowed ? { allowed: true } : { allowed: false, reason: "Out of Ink" }),
}));
// Same rule as check_rate_limit(): first caller in the window wins.
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: async (a: string, route: string, limit: number, ms: number) => {
    if (limit !== 1) return { allowed: true, retryAfterMs: 0 };
    const key = `${a}:${route}`;
    if ((h.claims.get(key) ?? 0) > Date.now()) return { allowed: false, retryAfterMs: 1 };
    h.claims.set(key, Date.now() + ms);
    return { allowed: true, retryAfterMs: 0 };
  },
}));
vi.mock("@/lib/supabase", () => ({
  createServerClient: () => ({
    from: (table: string) => {
      const f: Record<string, string> = {};
      let op = "select";
      const run = () => {
        if (table === "pr_runs") return { data: { id: "run1", status: "editing" }, error: null };
        if (table === "chapters") return { data: { status: h.chapterStatus }, error: null };
        if (table === "pr_chapter_passes") return { data: h.passes.get(`${f.run_id}:${f.chapter_id}:${f.step}`) ?? null, error: null };
        if (op === "delete") { h.claims.delete(f.key); return { data: null, error: null }; }
        const until = h.claims.get(f.key);
        return { data: until ? { window_expires: new Date(until).toISOString() } : null, error: null };
      };
      const q = {
        select: () => q, update: () => q, delete: () => { op = "delete"; return q; },
        eq: (c: string, v: string) => { f[c] = v; return q; },
        single: async () => run(), maybeSingle: async () => run(),
        then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/publisher-ready/pipeline", () => {
  class StepError extends Error { constructor(m: string, public status = 400) { super(m); } }
  const paid = (step: string) => async (o: { runId: string; chapterId: string }) => {
    h.runs++;
    await h.work?.();
    h.passes.set(`${o.runId}:${o.chapterId}:${step}`, { version_out: 6, scores: { hook: 1, summary: "Clear.", edits_rejected: 2 } });
    return { fresh: true };
  };
  return { StepError, stepDraft: paid("draft"), stepEdit: paid("edit"), stepRevise: paid("revise"), stepFinal: paid("final") };
});

import { POST } from "@/app/api/publisher-ready/step/route";
import { CLAIM_MS } from "@/lib/publisher-ready/step-claim";

const ask = (chapter = "ch1", step = "edit") =>
  POST(new Request("http://x/api/publisher-ready/step", { method: "POST", body: JSON.stringify({ run_id: "run1", chapter_id: chapter, step }) }) as never);
const last = async (res: Response) => {
  const events = (await res.text()).split("\n").filter((l) => l.startsWith("data: {")).map((l) => JSON.parse(l.slice(6)));
  return events.filter((e) => !e.heartbeat).at(-1);
};
const takes = (ms: number) => () => new Promise<void>((r) => setTimeout(r, ms));

beforeEach(() => {
  vi.useFakeTimers();
  h.passes.clear(); h.claims.clear(); h.runs = 0; h.work = null; h.inkAllowed = true; h.chapterStatus = "generated";
});
afterEach(() => { vi.useRealTimers(); });

describe("publisher-ready step: one paid pass per chapter", () => {
  it("four starts 20 seconds apart buy one read, and all four get its result", async () => {
    h.work = takes(61_000);
    const answers: Promise<{ done: boolean }>[] = [];
    for (let i = 0; i < 4; i++) { answers.push(ask().then(last)); await vi.advanceTimersByTimeAsync(20_000); }
    await vi.advanceTimersByTimeAsync(10_000);
    const got = await Promise.all(answers);
    expect(h.runs).toBe(1);
    expect(got.every((e) => e.done === true)).toBe(true);
    expect(h.claims.size).toBe(0);
  });

  it("the first read still finishes and is kept when its page is closed", async () => {
    h.work = takes(61_000);
    await (await ask()).body!.cancel();
    const second = ask().then(last);
    await vi.advanceTimersByTimeAsync(70_000);
    expect(await second).toMatchObject({ done: true, result: { reused: true, version: 6, summary: "Clear." } });
    expect(h.runs).toBe(1);
  });

  it("different chapters and steps do not block each other", async () => {
    h.work = takes(1_000);
    const all = [ask("ch1"), ask("ch2"), ask("ch1", "final")].map((p) => p.then(last));
    await vi.advanceTimersByTimeAsync(2_000);
    await Promise.all(all);
    expect(h.runs).toBe(3);
  });

  it("a failed read tells the waiting page, and the next press runs at once", async () => {
    h.work = async () => { await takes(5_000)(); throw new Error("vendor down"); };
    const first = ask().then(last); const second = ask().then(last);
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await first).error).toBeTruthy();
    expect((await second).error).toMatch(/stopped partway/);
    h.work = null;
    expect(await last(await ask())).toMatchObject({ done: true, result: { fresh: true } });
  });

  it("a server that died mid-read holds the chapter only until the claim lapses", async () => {
    h.claims.set("run1:pr-claim:ch1:edit", Date.now() + CLAIM_MS);
    const waiting = ask().then(last);
    await vi.advanceTimersByTimeAsync(280_000);
    expect((await waiting).error).toMatch(/still being worked on/);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(await last(await ask())).toMatchObject({ done: true, result: { fresh: true } });
  });

  it("out of Ink leaves nothing locked, and a finished read is still returned", async () => {
    h.inkAllowed = false;
    expect((await ask()).status).toBe(402);
    expect(h.claims.size).toBe(0);
    h.passes.set("run1:ch1:edit", { version_out: 6, scores: null });
    expect(await last(await ask())).toMatchObject({ done: true, result: { reused: true } });
    expect(h.runs).toBe(0);
  });

  it("a chapter sent back to its outline is drafted again", async () => {
    h.passes.set("run1:ch1:draft", { version_out: 2, scores: null });
    h.chapterStatus = "outlined";
    await last(await ask("ch1", "draft"));
    expect(h.runs).toBe(1);
    h.chapterStatus = "generated";
    expect((await last(await ask("ch1", "draft"))).result.reused).toBe(true);
    expect(h.runs).toBe(1);
  });
});
