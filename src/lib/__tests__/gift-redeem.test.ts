import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Redeeming a gift = 30 days of Premium (src/lib/gift-redeem.ts). Stripe,
 * the wallet read, the SQL claim functions and activateSubscription are
 * mocked; the SQL itself is proven in sql-034.test.ts.
 */

const h = vi.hoisted(() => ({
  wallet: null as null | { stripe_customer_id: string | null; stripe_subscription_id: string | null },
  claim: { outcome: "claimed", giftId: "gift-1", grantDays: 30, amountCents: 9900, premiumUntil: null as string | null, kind: null as string | null },
  finished: [] as unknown[],
  released: [] as unknown[],
  activated: [] as unknown[],
  calls: [] as Array<{ fn: string; args: unknown[] }>,
  sub: null as null | Record<string, unknown>,
  customer: { invoice_settings: { default_payment_method: null as string | null } } as Record<string, unknown>,
  failOn: null as null | string,
  logged: { error: [] as unknown[], warn: [] as unknown[] },
  // Founding offer (src/lib/founding.ts): null = off. Off by default so the
  // older cases keep their exact Stripe call lists.
  founding: null as null | { promoId: string; total: number; remaining: number },
  hadSubBefore: false,
  promoCoupon: "coupon_founding" as string | null,
}));

const NOW = Date.UTC(2026, 11, 12, 18, 0, 0); // 2026-12-12 18:00Z
const DAY = 86_400;

function record(fn: string) {
  return (...args: unknown[]) => {
    h.calls.push({ fn, args });
    if (h.failOn === fn) return Promise.reject(new Error(`${fn} failed`));
    if (fn === "customers.create") return Promise.resolve({ id: "cus_new" });
    if (fn === "subscriptions.create") {
      const params = args[0] as { trial_period_days: number };
      return Promise.resolve({ id: "sub_new", trial_end: NOW / 1000 + params.trial_period_days * DAY });
    }
    if (fn === "subscriptions.retrieve") return Promise.resolve(h.sub);
    if (fn === "customers.retrieve") return Promise.resolve(h.customer);
    if (fn === "customers.createBalanceTransaction") return Promise.resolve({ id: "cbtxn_1" });
    if (fn === "promotionCodes.retrieve") return Promise.resolve({ id: args[0], promotion: { type: "coupon", coupon: h.promoCoupon } });
    return Promise.resolve({});
  };
}

vi.mock("@/lib/stripe", () => ({
  stripe: {
    customers: {
      create: record("customers.create"),
      retrieve: record("customers.retrieve"),
      createBalanceTransaction: record("customers.createBalanceTransaction"),
    },
    subscriptions: {
      create: record("subscriptions.create"),
      retrieve: record("subscriptions.retrieve"),
      update: record("subscriptions.update"),
      cancel: record("subscriptions.cancel"),
    },
    promotionCodes: { retrieve: record("promotionCodes.retrieve") },
  },
  planPriceFor: () => ({ ok: true, price: "price_plan99" }),
}));

vi.mock("@/lib/supabase", () => ({
  createServerClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: h.wallet, error: null }) }) }),
    }),
  }),
}));

vi.mock("@/lib/logger", () => ({
  logger: {
    error: (...a: unknown[]) => h.logged.error.push(a),
    warn: (...a: unknown[]) => h.logged.warn.push(a),
    info: vi.fn(),
  },
}));

vi.mock("@/lib/subscription-activation", () => ({
  activateSubscription: (...args: unknown[]) => {
    h.activated.push(args);
    return h.failOn === "activate" ? Promise.reject(new Error("activate failed")) : Promise.resolve();
  },
}));

vi.mock("@/lib/founding", () => ({ foundingStatus: () => Promise.resolve(h.founding) }));

vi.mock("@/lib/partners", () => ({
  hadSubscriptionBefore: (...args: unknown[]) => {
    h.calls.push({ fn: "hadSubscriptionBefore", args });
    return Promise.resolve(h.hadSubBefore);
  },
}));

vi.mock("@/lib/gift-codes", () => ({
  claimGift: () => Promise.resolve(h.claim),
  finishGiftRedeem: (...args: unknown[]) => {
    h.finished.push(args);
    return Promise.resolve(true);
  },
  releaseGiftClaim: (...args: unknown[]) => {
    h.released.push(args);
    return Promise.resolve();
  },
}));

const USER = { id: "user-1", email: "reader@example.com" };
const call = (fn: string) => h.calls.find((c) => c.fn === fn);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  h.wallet = { stripe_customer_id: null, stripe_subscription_id: null };
  h.claim = { outcome: "claimed", giftId: "gift-1", grantDays: 30, amountCents: 9900, premiumUntil: null, kind: null };
  h.finished = [];
  h.released = [];
  h.activated = [];
  h.calls = [];
  h.sub = null;
  h.customer = { invoice_settings: { default_payment_method: null } };
  h.failOn = null;
  h.logged = { error: [], warn: [] };
  h.founding = null;
  h.hadSubBefore = false;
  h.promoCoupon = "coupon_founding";
});

describe("redeemGiftForUser", () => {
  it("no plan yet: a 30-day Premium trial with no card that cancels itself, then Premium is switched on", async () => {
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);

    const customer = call("customers.create")!;
    expect(customer.args[0]).toMatchObject({ email: USER.email, metadata: { user_id: USER.id } });
    expect(customer.args[1]).toEqual({ idempotencyKey: "gift-gift-1-customer" });

    const sub = call("subscriptions.create")!;
    expect(sub.args[0]).toMatchObject({
      customer: "cus_new",
      items: [{ price: "price_plan99" }],
      trial_period_days: 30,
      trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
      metadata: { kind: "gift", gift_id: "gift-1", user_id: USER.id, tier: "premium" },
    });
    expect(sub.args[0]).not.toHaveProperty("default_payment_method");
    expect(sub.args[1]).toEqual({ idempotencyKey: "gift-gift-1-trial" });

    expect(h.activated).toEqual([[USER.id, "premium", "sub_new", "cus_new"]]);
    const until = new Date(NOW + 30 * DAY * 1000).toISOString();
    expect(h.finished).toEqual([["gift-1", USER.id, { kind: "trial", premiumUntil: until, subscriptionId: "sub_new", balanceTxn: null, founding: false }]]);
    expect(r).toEqual({ ok: true, already: false, landing: { kind: "trial", premiumUntil: until, founding: false } });
  });

  it("reuses the Stripe customer they already have", async () => {
    h.wallet = { stripe_customer_id: "cus_old", stripe_subscription_id: null };
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    await redeemGiftForUser("7KQ2M9XHTR4C", USER);
    expect(call("customers.create")).toBeUndefined();
    expect((call("subscriptions.create")!.args[0] as { customer: string }).customer).toBe("cus_old");
  });

  it("a cancelled old plan counts as no plan: a fresh trial", async () => {
    h.wallet = { stripe_customer_id: "cus_old", stripe_subscription_id: "sub_old" };
    h.sub = { id: "sub_old", status: "canceled", customer: "cus_old" };
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);
    expect(call("subscriptions.create")).toBeDefined();
    expect(r.ok && r.landing.kind).toBe("trial");
  });

  it("already in a trial (an earlier gift): 30 more days on the same trial, nothing new created", async () => {
    const trialEnd = NOW / 1000 + 10 * DAY;
    h.wallet = { stripe_customer_id: "cus_old", stripe_subscription_id: "sub_trial" };
    h.sub = { id: "sub_trial", status: "trialing", trial_end: trialEnd, customer: "cus_old" };
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);

    const upd = call("subscriptions.update")!;
    expect(upd.args[0]).toBe("sub_trial");
    expect(upd.args[1]).toEqual({ trial_end: trialEnd + 30 * DAY, proration_behavior: "none", metadata: { "gift_gift-1": "extended" } });
    expect(upd.args[2]).toEqual({ idempotencyKey: "gift-gift-1-extend" });
    expect(call("subscriptions.create")).toBeUndefined();
    expect(h.activated).toEqual([]);
    expect(r).toEqual({ ok: true, already: false, landing: { kind: "extended", premiumUntil: new Date((trialEnd + 30 * DAY) * 1000).toISOString(), founding: false } });
  });

  it("already paying: the gift's price lands as a credit on their next bill, plan untouched", async () => {
    h.wallet = { stripe_customer_id: "cus_paid", stripe_subscription_id: "sub_paid" };
    h.sub = { id: "sub_paid", status: "active", customer: "cus_paid" };
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);

    const credit = call("customers.createBalanceTransaction")!;
    expect(credit.args[0]).toBe("cus_paid");
    expect(credit.args[1]).toMatchObject({ amount: -9900, currency: "usd", metadata: { gift_id: "gift-1" } });
    expect(credit.args[2]).toEqual({ idempotencyKey: "gift-gift-1-credit" });
    expect(call("subscriptions.create")).toBeUndefined();
    expect(call("subscriptions.update")).toBeUndefined();
    expect(h.activated).toEqual([]);
    expect(h.finished[0]).toEqual(["gift-1", USER.id, { kind: "credit", premiumUntil: null, subscriptionId: "sub_paid", balanceTxn: "cbtxn_1" }]);
    expect(r.ok && r.landing.kind).toBe("credit");
  });

  it("behind on payment, paused or mid-setup still counts as their plan: a credit, never a second subscription", async () => {
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    for (const status of ["unpaid", "incomplete", "paused", "past_due"]) {
      h.calls = [];
      h.wallet = { stripe_customer_id: "cus_x", stripe_subscription_id: "sub_x" };
      h.sub = { id: "sub_x", status, customer: "cus_x" };
      const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);
      expect(r.ok && r.landing.kind).toBe("credit");
      expect(call("subscriptions.create")).toBeUndefined();
    }
  });

  it("a retry that finds this gift's own trial finishes without extending it", async () => {
    const trialEnd = NOW / 1000 + 30 * DAY;
    h.wallet = { stripe_customer_id: "cus_new", stripe_subscription_id: "sub_new" };
    h.sub = { id: "sub_new", status: "trialing", trial_end: trialEnd, customer: "cus_new", metadata: { kind: "gift", gift_id: "gift-1" } };
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);
    expect(call("subscriptions.update")).toBeUndefined();
    expect(call("subscriptions.create")).toBeUndefined();
    expect(r).toEqual({ ok: true, already: false, landing: { kind: "trial", premiumUntil: new Date(trialEnd * 1000).toISOString(), founding: false } });
  });

  it("a retry that finds this gift's own extension does not extend again", async () => {
    const trialEnd = NOW / 1000 + 40 * DAY;
    h.wallet = { stripe_customer_id: "cus_old", stripe_subscription_id: "sub_trial" };
    h.sub = { id: "sub_trial", status: "trialing", trial_end: trialEnd, customer: "cus_old", metadata: { kind: "gift", gift_id: "gift-0", "gift_gift-1": "extended" } };
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);
    expect(call("subscriptions.update")).toBeUndefined();
    expect(r.ok && r.landing).toEqual({ kind: "extended", premiumUntil: new Date(trialEnd * 1000).toISOString(), founding: false });
  });

  it("refusals pass straight through without touching Stripe", async () => {
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    for (const outcome of ["used", "unpaid", "void", "not_found"]) {
      h.claim = { ...h.claim, outcome };
      expect(await redeemGiftForUser("7KQ2M9XHTR4C", USER)).toEqual({ ok: false, outcome });
    }
    expect(h.calls).toEqual([]);
  });

  it("already_yours repeats what the gift did, without touching Stripe", async () => {
    h.claim = { ...h.claim, outcome: "already_yours", premiumUntil: "2027-01-11T18:00:00.000Z", kind: "trial" };
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);
    expect(r).toEqual({ ok: true, already: true, landing: { kind: "trial", premiumUntil: "2027-01-11T18:00:00.000Z" } });
    expect(h.calls).toEqual([]);
  });

  it("a failure before any Stripe write hands the code back", async () => {
    h.wallet = { stripe_customer_id: "cus_old", stripe_subscription_id: "sub_old" };
    h.failOn = "subscriptions.retrieve";
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    await expect(redeemGiftForUser("7KQ2M9XHTR4C", USER)).rejects.toThrow("subscriptions.retrieve failed");
    expect(h.released).toEqual([["gift-1", USER.id]]);
    expect(h.finished).toEqual([]);
  });

  it("a failed Stripe WRITE keeps the claim (a timeout may still have landed); the same user's retry resumes", async () => {
    for (const fn of ["customers.create", "subscriptions.create"]) {
      h.released = [];
      h.failOn = fn;
      const { redeemGiftForUser } = await import("@/lib/gift-redeem");
      await expect(redeemGiftForUser("7KQ2M9XHTR4C", USER)).rejects.toThrow(`${fn} failed`);
      expect(h.released).toEqual([]);
    }
  });

  it("a failure AFTER the trial exists keeps the claim, so a retry resumes instead of a stranger taking the code", async () => {
    h.failOn = "activate";
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    await expect(redeemGiftForUser("7KQ2M9XHTR4C", USER)).rejects.toThrow("activate failed");
    expect(call("subscriptions.create")).toBeDefined();
    expect(h.released).toEqual([]);
  });
});

describe("endRefundedGift", () => {
  const refund = { outcome: "refunded_used" as const, userId: USER.id, kind: "trial" as const, subscriptionId: "sub_new" };

  it("ends an unpaid gifted trial", async () => {
    h.sub = { id: "sub_new", status: "trialing", default_payment_method: null, customer: "cus_new" };
    const { endRefundedGift } = await import("@/lib/gift-redeem");
    await endRefundedGift(refund);
    expect(call("subscriptions.cancel")!.args[0]).toBe("sub_new");
    expect(h.logged.error).toEqual([]);
  });

  it("a card added under Billing (on the customer, not the subscription) means they chose to pay: never cancelled", async () => {
    h.sub = { id: "sub_new", status: "trialing", default_payment_method: null, customer: "cus_new" };
    h.customer = { invoice_settings: { default_payment_method: "pm_portal" } };
    const { endRefundedGift } = await import("@/lib/gift-redeem");
    await endRefundedGift(refund);
    expect(call("subscriptions.cancel")).toBeUndefined();
    expect(h.logged.error).toHaveLength(1);
  });

  it("leaves a trial with a card on it, a credit, or an extension for a person to look at", async () => {
    const { endRefundedGift } = await import("@/lib/gift-redeem");
    h.sub = { id: "sub_new", status: "trialing", default_payment_method: "pm_1" };
    await endRefundedGift(refund);
    await endRefundedGift({ ...refund, kind: "credit" });
    await endRefundedGift({ ...refund, kind: "extended" });
    expect(call("subscriptions.cancel")).toBeUndefined();
    expect(h.logged.error).toHaveLength(3);
  });

  it("never throws, even when Stripe does", async () => {
    h.failOn = "subscriptions.retrieve";
    const { endRefundedGift } = await import("@/lib/gift-redeem");
    await expect(endRefundedGift(refund)).resolves.toBeUndefined();
    expect(h.logged.error).toHaveLength(1);
  });
});

describe("Founding price on a gift trial (Kyle 2026-12-16, tg 16965/16968)", () => {
  const FOUNDING = { promoId: "promo_founding", total: 100, remaining: 60 };
  const foundingUpdates = () =>
    h.calls.filter((c) => c.fn === "subscriptions.update" && (c.args[1] as { discounts?: unknown }).discounts);

  it("Founding on, first-timer: the trial gets the Founding coupon directly (not the capped code), reported back", async () => {
    h.founding = FOUNDING;
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);

    // The trial itself is created with the same parameters as before (retry-safe).
    expect(call("subscriptions.create")!.args[0]).not.toHaveProperty("discounts");
    expect(call("hadSubscriptionBefore")!.args).toEqual(["cus_new", { except: "sub_new" }]);
    expect(call("promotionCodes.retrieve")!.args[0]).toBe("promo_founding");
    const upd = foundingUpdates();
    expect(upd).toHaveLength(1);
    expect(upd[0].args[0]).toBe("sub_new");
    expect(upd[0].args[1]).toEqual({ discounts: [{ coupon: "coupon_founding" }], metadata: { founding: "1" } });
    expect(upd[0].args[2]).toEqual({ idempotencyKey: "gift-gift-1-founding" });
    expect(r.ok && r.landing.founding).toBe(true);
    expect((h.finished[0] as unknown[])[2]).toMatchObject({ kind: "trial", founding: true });
  });

  it("Founding off, full, or they paid for a plan before: plain trial at the plan price", async () => {
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    for (const setup of [
      () => { h.founding = null; },
      () => { h.founding = { ...FOUNDING, remaining: 0 }; },
      () => { h.founding = FOUNDING; h.hadSubBefore = true; },
    ]) {
      h.calls = [];
      h.founding = null;
      h.hadSubBefore = false;
      setup();
      const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);
      expect(foundingUpdates()).toHaveLength(0);
      expect(r.ok && r.landing.founding).toBe(false);
      expect(call("subscriptions.create")).toBeDefined();
    }
  });

  it("a failed lookup never blocks the gift: trial still starts, logged as an error", async () => {
    h.founding = FOUNDING;
    h.failOn = "promotionCodes.retrieve";
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);
    expect(r.ok && r.landing.kind).toBe("trial");
    expect(r.ok && r.landing.founding).toBe(false);
    expect(h.activated).toHaveLength(1);
    expect(h.logged.error.length).toBeGreaterThan(0);
  });

  it("a promotion code with no coupon: no discount, logged", async () => {
    h.founding = FOUNDING;
    h.promoCoupon = null;
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);
    expect(foundingUpdates()).toHaveLength(0);
    expect(r.ok && r.landing.founding).toBe(false);
    expect(h.logged.error.length).toBeGreaterThan(0);
  });

  it("a retry on a trial that already has the Founding price does not touch it again", async () => {
    h.founding = FOUNDING;
    const trialEnd = NOW / 1000 + 30 * DAY;
    h.wallet = { stripe_customer_id: "cus_old", stripe_subscription_id: "sub_gift" };
    h.sub = { id: "sub_gift", status: "trialing", trial_end: trialEnd, customer: "cus_old", metadata: { kind: "gift", gift_id: "gift-1", founding: "1" } };
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);
    expect(call("subscriptions.update")).toBeUndefined();
    expect(call("promotionCodes.retrieve")).toBeUndefined();
    expect(r.ok && r.landing).toEqual({ kind: "trial", premiumUntil: new Date(trialEnd * 1000).toISOString(), founding: true });
  });

  it("a gift on top of a gift trial: extended, and the trial gets the Founding price if it lacked it", async () => {
    h.founding = FOUNDING;
    const trialEnd = NOW / 1000 + 10 * DAY;
    h.wallet = { stripe_customer_id: "cus_old", stripe_subscription_id: "sub_gift" };
    h.sub = { id: "sub_gift", status: "trialing", trial_end: trialEnd, customer: "cus_old", metadata: { kind: "gift", gift_id: "gift-0" } };
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);
    expect(r.ok && r.landing.kind).toBe("extended");
    expect(r.ok && r.landing.founding).toBe(true);
    expect(call("hadSubscriptionBefore")!.args).toEqual(["cus_old", { except: "sub_gift" }]);
    expect(foundingUpdates()).toHaveLength(1);
  });

  it("a trial that is not a gift, or already carries another discount, is never given the Founding coupon", async () => {
    h.founding = FOUNDING;
    const { redeemGiftForUser } = await import("@/lib/gift-redeem");
    const trialEnd = NOW / 1000 + 10 * DAY;
    for (const sub of [
      { id: "sub_t", status: "trialing", trial_end: trialEnd, customer: "cus_old", metadata: {} },
      { id: "sub_t", status: "trialing", trial_end: trialEnd, customer: "cus_old", metadata: { kind: "gift", gift_id: "gift-0" }, discounts: ["di_creator"] },
    ]) {
      h.calls = [];
      h.wallet = { stripe_customer_id: "cus_old", stripe_subscription_id: "sub_t" };
      h.sub = sub;
      const r = await redeemGiftForUser("7KQ2M9XHTR4C", USER);
      expect(r.ok && r.landing.kind).toBe("extended");
      expect(r.ok && r.landing.founding).toBe(false);
      expect(foundingUpdates()).toHaveLength(0);
    }
  });
});
