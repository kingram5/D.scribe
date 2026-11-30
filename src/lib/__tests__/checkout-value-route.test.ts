/**
 * GET /api/stripe/checkout-value: answers the paid amount only for the signed-in
 * user's own paid subscription session; everything else is a bare 404.
 * Stripe is a fake; nothing talks to a real service.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ session: null as Record<string, unknown> | null, throws: false, retrieved: [] as string[] }));

vi.mock("@/lib/auth", () => ({
  requireAuth: async () => ({ user: { id: "user_1", email: "a@example.com" }, error: null }),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/stripe", () => ({
  stripe: {
    checkout: {
      sessions: {
        retrieve: async (id: string) => {
          h.retrieved.push(id);
          if (h.throws) throw new Error("stripe down");
          return h.session;
        },
      },
    },
  },
}));

import { GET } from "@/app/api/stripe/checkout-value/route";

function get(sessionId: string) {
  return GET(new NextRequest(`http://localhost/api/stripe/checkout-value?session_id=${encodeURIComponent(sessionId)}`));
}
const ownPaid = { metadata: { user_id: "user_1", tier: "premium" }, mode: "subscription", payment_status: "paid", amount_total: 4900, currency: "usd" };

beforeEach(() => {
  h.session = { ...ownPaid };
  h.throws = false;
  h.retrieved = [];
});

describe("checkout-value", () => {
  it("returns the amount actually charged and the currency for the user's own paid session", async () => {
    const res = await get("cs_test_abcdefgh123");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ value: 49, currency: "USD" });
  });

  it("treats a fully discounted session as value 0", async () => {
    h.session = { ...ownPaid, payment_status: "no_payment_required", amount_total: 0 };
    const res = await get("cs_test_abcdefgh123");
    expect(await res.json()).toEqual({ value: 0, currency: "USD" });
  });

  it("rejects a malformed id without calling Stripe", async () => {
    for (const bad of ["", "pi_123456789", "cs_", "cs_<script>", "cs_" + "a".repeat(300)]) {
      const res = await get(bad);
      expect(res.status).toBe(404);
    }
    expect(h.retrieved).toEqual([]);
  });

  it("404s another user's session, an unpaid one, a one-off payment, or a Stripe failure", async () => {
    h.session = { ...ownPaid, metadata: { user_id: "someone_else" } };
    expect((await get("cs_test_abcdefgh123")).status).toBe(404);
    h.session = { ...ownPaid, payment_status: "unpaid" };
    expect((await get("cs_test_abcdefgh123")).status).toBe(404);
    h.session = { ...ownPaid, mode: "payment" };
    expect((await get("cs_test_abcdefgh123")).status).toBe(404);
    h.throws = true;
    expect((await get("cs_test_abcdefgh123")).status).toBe(404);
  });

  it("never returns anything personal", async () => {
    const body = await (await get("cs_test_abcdefgh123")).json();
    expect(Object.keys(body).sort()).toEqual(["currency", "value"]);
  });
});
