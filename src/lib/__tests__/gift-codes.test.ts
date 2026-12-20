/**
 * Gift codes (Kyle 2026-12-12): code shape and parsing, the webhook ordering
 * that keeps a gift away from subscriptions and refunds away from the giver's
 * plan, the migration's lock-down, and idempotent paid-marking.
 */

import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  GIFT_INK,
  GIFT_TTS_CHARS,
  GIFT_DAYS,
  cleanGiftText,
  formatGiftCode,
  generateGiftCode,
  giftRedeemUrl,
  giftShareText,
  normalizeGiftCode,
} from "@/lib/gift-rules";

const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), "utf8");

describe("gift code shape", () => {
  it("makes 12 Crockford base32 characters", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateGiftCode()).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
    }
  });

  it("maps every byte onto the alphabet evenly (low 5 bits)", () => {
    const fixed = (b: Uint8Array) => { b.set([0, 31, 32, 255, 10, 18, 19, 21, 22, 27, 1, 2]); return b; };
    expect(generateGiftCode(fixed)).toBe("0Z0ZAJKNPV12");
  });

  it("normalizes what people type", () => {
    expect(normalizeGiftCode("abcd-1234-efgh")).toBe("ABCD1234EFGH");
    expect(normalizeGiftCode(" ABCD 1234 EFGH ")).toBe("ABCD1234EFGH");
    expect(normalizeGiftCode("DSCRIBE-ABCD-1234-EFGH")).toBe("ABCD1234EFGH");
    // O, I and L read as the digits people meant
    expect(normalizeGiftCode("OOOO-IIII-LLLL")).toBe("000011111111");
  });

  it("rejects anything that cannot be a code", () => {
    expect(normalizeGiftCode("ABCD-1234")).toBeNull();
    expect(normalizeGiftCode("ABCD-1234-EFGH-JKMN")).toBeNull();
    expect(normalizeGiftCode("ABCD-1234-EFGU")).toBeNull(); // U is not in the alphabet
    expect(normalizeGiftCode(42)).toBeNull();
    expect(normalizeGiftCode(undefined)).toBeNull();
  });

  it("formats for people and round-trips", () => {
    const code = generateGiftCode();
    expect(formatGiftCode(code)).toMatch(/^.{4}-.{4}-.{4}$/);
    expect(normalizeGiftCode(formatGiftCode(code))).toBe(code);
  });
});

describe("giver-supplied text", () => {
  it("trims, collapses spaces, strips control characters and caps", () => {
    expect(cleanGiftText("  Mom  \u0007 ", 80)).toBe("Mom");
    expect(cleanGiftText("a".repeat(100), 80)).toHaveLength(80);
    expect(cleanGiftText("   ", 80)).toBeNull();
    expect(cleanGiftText(12, 80)).toBeNull();
  });

  it("share text carries the code and the redeem link", () => {
    const text = giftShareText({ code: "ABCD1234EFGH", siteUrl: "https://www.d-scribe.app", toName: "Mom", fromName: "Kyle", message: "Write it down." });
    expect(text).toContain("ABCD-1234-EFGH");
    expect(text).toContain("https://www.d-scribe.app/redeem?code=ABCD-1234-EFGH");
    expect(text).toContain("Mom, ");
    expect(text).toContain("- Kyle");
    expect(giftRedeemUrl("https://www.d-scribe.app", "ABCD1234EFGH")).toBe("https://www.d-scribe.app/redeem?code=ABCD-1234-EFGH");
  });

  it("grants 30 days of Premium (copy shows the month's allotment)", () => {
    expect(GIFT_DAYS).toBe(30);
    expect(GIFT_INK).toBe(1500);
    expect(GIFT_TTS_CHARS).toBe(60000);
  });
});

describe("webhook keeps gifts on their own path", () => {
  const webhook = read("../../app/api/stripe/webhook/route.ts");
  const handler = webhook.slice(webhook.indexOf("async function handleStripeEvent"));

  it("handles a gift session first and returns before topups, subscriptions and partners", () => {
    const gift = handler.indexOf("session.metadata?.kind === GIFT_KIND");
    expect(gift).toBeGreaterThan(-1);
    expect(gift).toBeLessThan(handler.indexOf('kind === "topup"'));
    expect(gift).toBeLessThan(handler.indexOf("await activateSubscription("));
    expect(gift).toBeLessThan(handler.indexOf("attributeCheckout(session)"));
    const block = handler.slice(gift, handler.indexOf('kind === "topup"'));
    // 2026-12-20: the giver's copy of the card goes out right after (never throws), then return.
    expect(block).toMatch(/await markGiftPaid\(session\);\s*(?:\/\/[^\n]*\s*)?await sendGiftBuyerCopy\(session\.id\);\s*return;/);
  });

  it("a refunded gift stops before commissions, top-up clawback and plan revocation", () => {
    const claw = handler.indexOf("await clawbackGiftPayment(pi)");
    expect(claw).toBeGreaterThan(-1);
    expect(claw).toBeLessThan(handler.indexOf("voidCommissionsForPayment(pi)"));
    expect(claw).toBeLessThan(handler.indexOf("clawbackTopupPurchase(paymentIntent)"));
    expect(claw).toBeLessThan(handler.indexOf("await revokeEntitlement(customerId)"));
    const block = handler.slice(claw, handler.indexOf("voidCommissionsForPayment(pi)"));
    expect(block).toMatch(/if \(gift\.outcome !== "none"\)[\s\S]*?endRefundedGift\(gift\)[\s\S]*?return;/);
  });
});

describe("gift checkout route", () => {
  const route = read("../../app/api/gift/checkout/route.ts");

  it("is a guest one-time payment with no promo codes and no customer", () => {
    expect(route).toMatch(/mode: "payment"/);
    expect(route).not.toMatch(/allow_promotion_codes|discounts:/);
    expect(route).not.toMatch(/customer:/);
    expect(route).not.toMatch(/requireAuth/);
    expect(route).toMatch(/metadata: \{ kind: GIFT_KIND, gift_id: gift\.id \}/);
  });

  it("is rate limited per IP", () => {
    expect(route).toMatch(/checkRateLimit\(`ip:\$\{clientIp\(req\)\}`, "gift-checkout"/);
  });
});

describe("migration 034", () => {
  const sql = read("../../../supabase/migrations/034_gift_codes.sql");

  it("locks the table and every function to the service role", () => {
    expect(sql).toMatch(/alter table public\.gift_codes enable row level security;/);
    expect(sql).not.toMatch(/create policy/i);
    for (const fn of [
      "claim_gift_code\\(text, uuid\\)",
      "finish_gift_redeem\\(uuid, uuid, text, text, text, timestamptz\\)",
      "release_gift_claim\\(uuid, uuid\\)",
      "clawback_gift_payment\\(text\\)",
    ]) {
      expect(sql).toMatch(new RegExp(`revoke execute on function public\\.${fn} from public, anon, authenticated;`));
      expect(sql).toMatch(new RegExp(`grant  execute on function public\\.${fn} to service_role;`));
    }
  });

  it("never writes the wallet: Premium comes from a Stripe subscription, not SQL", () => {
    expect(sql).not.toMatch(/update public\.ink_balances/i);
    expect(sql).not.toMatch(/insert into public\.ink_balances/i);
  });

  it("claims only a paid code, under a row lock", () => {
    expect(sql).toMatch(/where g\.code = p_code for update/);
    expect(sql).toMatch(/if v_gift\.status <> 'paid' then/);
  });
});

// ── markGiftPaid: idempotent, paid sessions only ──────────────────────────────

const updates: Array<{ patch: Record<string, unknown>; filters: Array<[string, unknown]> }> = [];
let rowsMatched = 1;

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase", () => ({
  createServerClient: () => ({
    from() {
      return {
        update(patch: Record<string, unknown>) {
          const entry = { patch, filters: [] as Array<[string, unknown]> };
          updates.push(entry);
          const chain = {
            eq(col: string, val: unknown) {
              entry.filters.push([col, val]);
              return chain;
            },
            select: async () => ({ data: Array.from({ length: rowsMatched }, (_, i) => ({ id: `g${i}` })), error: null }),
          };
          return chain;
        },
      };
    },
  }),
}));

describe("markGiftPaid", () => {
  beforeEach(() => {
    updates.length = 0;
    rowsMatched = 1;
  });

  const session = (over: Record<string, unknown> = {}) => ({
    id: "cs_test_abc",
    payment_status: "paid",
    payment_intent: "pi_1",
    amount_total: 9900,
    customer_details: { email: "giver@example.com" },
    metadata: { kind: "gift", gift_id: "gift-1" },
    ...over,
  }) as never;

  it("flips only a pending row to paid", async () => {
    const { markGiftPaid } = await import("@/lib/gift-codes");
    expect(await markGiftPaid(session())).toBe(true);
    expect(updates).toHaveLength(1);
    expect(updates[0].filters).toEqual([["id", "gift-1"], ["status", "pending"]]);
    expect(updates[0].patch).toMatchObject({ status: "paid", stripe_payment_intent: "pi_1", amount_cents: 9900, buyer_email: "giver@example.com" });
  });

  it("reports no flip on a replay (row no longer pending)", async () => {
    rowsMatched = 0;
    const { markGiftPaid } = await import("@/lib/gift-codes");
    expect(await markGiftPaid(session())).toBe(false);
  });

  it("never activates an unpaid session or a non-gift session", async () => {
    const { markGiftPaid } = await import("@/lib/gift-codes");
    expect(await markGiftPaid(session({ payment_status: "unpaid" }))).toBe(false);
    expect(await markGiftPaid(session({ metadata: { kind: "topup", gift_id: "gift-1" } }))).toBe(false);
    expect(await markGiftPaid(session({ metadata: { kind: "gift" } }))).toBe(false);
    expect(updates).toHaveLength(0);
  });
});

describe("gift link survives sign-up", () => {
  it("a redeem path with its code query round-trips through the magic link and Google sign-in", async () => {
    const { magicLinkRedirectUrl, oauthCallbackUrl, safeNextPath } = await import("@/lib/auth-redirect");
    const next = "/redeem?code=7KQ2-M9XH-TR4C";
    const request = { headers: new Headers({ host: "www.d-scribe.app", "x-forwarded-proto": "https" }), nextUrl: new URL("https://www.d-scribe.app/api/auth/magic-link") };

    const magic = new URL(magicLinkRedirectUrl(request, next));
    expect(magic.pathname).toBe("/auth/confirm");
    expect(safeNextPath(magic.searchParams.get("next"))).toBe(next);

    const oauth = new URL(oauthCallbackUrl("https://www.d-scribe.app", next));
    expect(oauth.pathname).toBe("/auth/callback");
    expect(safeNextPath(oauth.searchParams.get("next"))).toBe(next);

    // Where the confirm step finally sends them: same host, code intact.
    const landed = new URL(safeNextPath(magic.searchParams.get("next")), "https://www.d-scribe.app");
    expect(landed.pathname).toBe("/redeem");
    expect(landed.searchParams.get("code")).toBe("7KQ2-M9XH-TR4C");
  });

  it("the redeem form's login link encodes the code so it isn't split off", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../components/gift/RedeemForm.tsx"), "utf8");
    expect(src).toMatch(/\/login\?next=\$\{encodeURIComponent\(/);
  });
});
