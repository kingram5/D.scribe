import { describe, expect, it, vi } from "vitest";

/**
 * A gifted Premium month that ended unpaid does not use up first-time offers
 * (Founding price, a creator's discount). BMO pick 2026-12-12, Kyle to confirm.
 */

const h = vi.hoisted(() => ({ subs: [] as Array<Record<string, unknown>> }));

vi.mock("@/lib/stripe", () => ({
  stripe: { subscriptions: { list: async () => ({ data: h.subs }) } },
  STRIPE_PRICES: {},
  TIER_INK: { free: 0, starter: 300, pro: 750, premium: 1500 },
}));
vi.mock("@/lib/supabase", () => ({ createServerClient: () => ({}) }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const T = 1_800_000_000;
const giftEndedAtTrialEnd = { metadata: { kind: "gift" }, status: "canceled", trial_end: T, ended_at: T };
const giftRefundedMidTrial = { metadata: { kind: "gift" }, status: "canceled", trial_end: T, ended_at: T - 86_400 * 10 };
const giftPaidThenCancelled = { metadata: { kind: "gift" }, status: "canceled", trial_end: T, ended_at: T + 86_400 * 31 };
const giftLive = { metadata: { kind: "gift" }, status: "trialing", trial_end: T, ended_at: null };
const normalCancelled = { metadata: {}, status: "canceled", trial_end: null, ended_at: T };

describe("gift months and first-time offers", () => {
  it("an unpaid gift month that ended (no card, or refunded) does not count as having subscribed", async () => {
    const { hadSubscriptionBefore, isUnpaidGiftMonth } = await import("@/lib/partners");
    expect(isUnpaidGiftMonth(giftEndedAtTrialEnd as never)).toBe(true);
    expect(isUnpaidGiftMonth(giftRefundedMidTrial as never)).toBe(true);
    h.subs = [giftEndedAtTrialEnd, giftRefundedMidTrial];
    expect(await hadSubscriptionBefore("cus_1")).toBe(false);
  });

  it("a gift that turned into a paid plan, a gift still running, or any normal plan counts", async () => {
    const { hadSubscriptionBefore, isUnpaidGiftMonth } = await import("@/lib/partners");
    for (const s of [giftPaidThenCancelled, giftLive, normalCancelled]) {
      expect(isUnpaidGiftMonth(s as never)).toBe(false);
      h.subs = [giftEndedAtTrialEnd, s];
      expect(await hadSubscriptionBefore("cus_1")).toBe(true);
    }
  });

  it("no subscriptions at all: first-timer", async () => {
    const { hadSubscriptionBefore } = await import("@/lib/partners");
    h.subs = [];
    expect(await hadSubscriptionBefore("cus_1")).toBe(false);
  });
});
