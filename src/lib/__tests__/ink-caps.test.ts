import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const errors = vi.fn();
vi.mock("@/lib/supabase", () => ({
  createServerClient: () => ({ rpc, auth: { admin: { getUserById: async () => ({ data: { user: null } }) } } }),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: (...a: unknown[]) => errors(...a), warn: vi.fn(), info: vi.fn() } }));

import { checkInk, reserveInk } from "@/lib/ink";
import { claimFreeAnalysis, claimFreeQuote, finishFreeAnalysis } from "@/lib/ink-caps";
import { freeLimitReached, inkDenied } from "@/lib/ink-denied";

const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
/** Answer each database function by name. */
const answer = (by: Record<string, unknown>) => rpc.mockImplementation(async (name: string) => by[name] ?? { data: null, error: { message: `unexpected ${name}` } });
const wallet = { data: [{ ink_balance: 100, tier: "premium", lifetime_used: 0, topup_ink: 0 }], error: null };
const full = (scope: string) => ({ data: [{ out_allowed: false, out_scope: scope, out_user_usd: 1, out_site_usd: 1 }], error: null });

beforeEach(() => { rpc.mockReset(); errors.mockReset(); });

describe("daily ceilings", () => {
  it.each(["user", "site"])("refuses before any vendor call when the %s ceiling is full, and logs it", async (scope) => {
    answer({ ensure_ink_balance: wallet, check_daily_spend: full(scope) });
    for (const run of [checkInk, reserveInk]) {
      expect(await run("u", "enrich")).toMatchObject({ allowed: false, code: "daily_limit" });
    }
    expect(rpc).not.toHaveBeenCalledWith("reserve_ink", expect.anything());
    expect(errors).toHaveBeenCalled();
  });

  it("stops the work when the ceiling cannot be read", async () => {
    answer({ ensure_ink_balance: wallet, check_daily_spend: { data: null, error: { message: "timeout" } } });
    await expect(checkInk("u", "enrich")).rejects.toThrow(/check_daily_spend/);
  });

  it("carries on, loudly, when the database has not had 037 yet", async () => {
    answer({ ensure_ink_balance: wallet, check_daily_spend: MISSING, claim_free_quote: MISSING, claim_free_analysis: MISSING });
    expect((await checkInk("u", "enrich")).allowed).toBe(true);
    expect(await claimFreeQuote("u")).toBe(true);
    expect(await claimFreeAnalysis("u", "p", "chunk", "t:0")).toBe("ok");
    expect(errors).toHaveBeenCalledTimes(3);
  });

  it("never shows a paying customer the upgrade pop-up for a ceiling", async () => {
    const res = inkDenied({ code: "daily_limit", reason: "Try later." });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "Try later.", code: "daily_limit" });
  });
});

describe("refusals the upgrade pop-up answers", () => {
  it("keeps the out-of-Ink shape the screens already read, and marks the free limits", async () => {
    const out = inkDenied({ reason: "This needs about 3 Ink" });
    expect(out.status).toBe(402);
    expect(await out.json()).toEqual({ error: "out_of_ink", message: "This needs about 3 Ink" });
    const free = freeLimitReached("used");
    expect(free.status).toBe(402);
    expect(await free.json()).toEqual({ error: "out_of_ink", message: "used", code: "free_limit" });
  });

  it("does not fail finished work over bookkeeping", async () => {
    answer({});
    await expect(finishFreeAnalysis("u", "chunk", "t:0", true)).resolves.toBeUndefined();
    expect(errors).toHaveBeenCalled();
  });
});
