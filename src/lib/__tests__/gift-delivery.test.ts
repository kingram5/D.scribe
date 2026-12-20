// Gift card delivery by email (BMO 2026-12-20). Resend is stubbed (fetch) and
// the database is a small in-memory stand-in: nothing here sends real mail.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const db = { rows: [] as Row[], columnsMissing: false };
  function builder() {
    let op: "select" | "update" = "select";
    let patch: Row = {};
    let returning = false;
    const filters: Array<(r: Row) => boolean> = [];
    const run = (single: boolean) => {
      if (db.columnsMissing && op === "select") {
        return { data: null, error: { code: "42703", message: "column gift_codes.buyer_copy_sent_at does not exist" } };
      }
      const hits = db.rows.filter((r) => filters.every((f) => f(r)));
      if (op === "select") return { data: single ? (hits[0] ?? null) : hits, error: null };
      for (const r of hits) Object.assign(r, patch);
      return { data: returning ? hits.map((r) => ({ id: r.id })) : null, error: null };
    };
    const b = {
      select() {
        if (op === "update") returning = true;
        return b;
      },
      update(p: Row) {
        op = "update";
        patch = p;
        return b;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return b;
      },
      is(col: string, val: unknown) {
        filters.push((r) => (r[col] ?? null) === val);
        return b;
      },
      maybeSingle() {
        return Promise.resolve(run(true));
      },
      then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
        return Promise.resolve(run(false)).then(res, rej);
      },
    };
    return b;
  }
  return { db, builder };
});

vi.mock("@/lib/supabase", () => ({ createServerClient: () => ({ from: () => h.builder() }) }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/gift-card/render", () => ({ renderGiftCardPng: vi.fn(async () => Buffer.from("fake-png")) }));

import {
  GIFT_DELIVERY_MAX_SENDS,
  cancelGiftDelivery,
  cancelGiftDeliveryForRefund,
  deliverGift,
  giftEmailState,
  parseDeliverAt,
  sendGiftBuyerCopy,
} from "@/lib/gift-delivery";

const SESSION = "cs_test_abcdefghij1234567890";
const NOW = Date.parse("2026-12-20T18:00:00.000Z");
const XMAS = "2026-12-25T13:00:00.000Z";

type Call = { url: string; method: string; body: Record<string, unknown> | null; headers: Record<string, string> };
let calls: Call[] = [];
let respond: (c: Call) => { status: number; json: unknown } = () => ({ status: 200, json: {} });
let sent = 0;

function row(extra: Record<string, unknown> = {}) {
  return {
    id: "g1",
    code: "7KQ2M9XHTR4C",
    status: "paid",
    stripe_session_id: SESSION,
    stripe_payment_intent: "pi_test_1",
    from_name: "Tom and Ellie",
    to_name: "Harold",
    message: null,
    amount_cents: 4900,
    paid_at: new Date().toISOString(),
    buyer_email: "buyer@example.com",
    buyer_copy_sent_at: null,
    buyer_copy_email_id: null,
    recipient_email: null,
    deliver_at: null,
    deliver_tz: null,
    delivery_email_id: null,
    delivery_status: null,
    delivery_sends: 0,
    ...extra,
  };
}

const posts = () => calls.filter((c) => c.method === "POST" && c.url.endsWith("/emails"));

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test_key";
  h.db.rows = [row()];
  h.db.columnsMissing = false;
  calls = [];
  sent = 0;
  respond = (c) => (c.method === "POST" && c.url.endsWith("/emails") ? { status: 200, json: { id: `em_${++sent}` } } : { status: 200, json: {} });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { method: string; body?: string; headers: Record<string, string> }) => {
      const c: Call = { url, method: init.method, body: init.body ? JSON.parse(init.body) : null, headers: init.headers };
      calls.push(c);
      const r = respond(c);
      return new Response(JSON.stringify(r.json), { status: r.status, headers: { "Content-Type": "application/json" } });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.RESEND_API_KEY;
});

describe("off until the key and migration 035 are both there", () => {
  it("without RESEND_API_KEY nothing is read or sent", async () => {
    delete process.env.RESEND_API_KEY;
    expect(await giftEmailState(SESSION)).toEqual({ enabled: false, delivery: null, buyerEmail: null, copyComing: false });
    expect(await sendGiftBuyerCopy(SESSION)).toBe("skipped");
    expect(await deliverGift(SESSION, { email: "harold@example.com", at: null, tz: null }, NOW)).toMatchObject({ ok: false, status: 404 });
    expect(calls).toHaveLength(0);
  });

  it("with the key but without the 035 columns, the page just hides email (no error, no send)", async () => {
    h.db.columnsMissing = true;
    expect(await giftEmailState(SESSION)).toEqual({ enabled: false, delivery: null, buyerEmail: null, copyComing: false });
    expect(await sendGiftBuyerCopy(SESSION)).toBe("skipped");
    expect(calls).toHaveLength(0);
  });
});

describe("the giver's copy", () => {
  it("goes once even when the webhook and the thanks page race", async () => {
    const results = await Promise.all([sendGiftBuyerCopy(SESSION), sendGiftBuyerCopy(SESSION)]);
    expect(results.sort()).toEqual(["sent", "skipped"]);
    expect(posts()).toHaveLength(1);
    const c = posts()[0];
    expect(c.body?.to).toEqual(["buyer@example.com"]);
    expect(c.body?.from).toBe("D.scribe <gifts@d-scribe.app>");
    expect(c.headers["Idempotency-Key"]).toBe("gift-buyer-copy:g1");
    expect(c.headers.Authorization).toBe("Bearer re_test_key");
    expect((c.body?.attachments as Array<{ content_id: string }>)[0].content_id).toBe("gift-card");
    expect(String(c.body?.html)).toContain("via=email");
    expect(h.db.rows[0].buyer_copy_email_id).toBe("em_1");
    expect(await sendGiftBuyerCopy(SESSION)).toBe("skipped");
  });

  it("a failed send hands the claim back so a retry can send it", async () => {
    respond = () => ({ status: 500, json: { message: "boom" } });
    expect(await sendGiftBuyerCopy(SESSION)).toBe("failed");
    expect(h.db.rows[0].buyer_copy_sent_at).toBeNull();
    respond = () => ({ status: 200, json: { id: "em_9" } });
    expect(await sendGiftBuyerCopy(SESSION)).toBe("sent");
  });

  it("never goes to gifts paid before it shipped (only right after payment)", async () => {
    h.db.rows = [row({ paid_at: new Date(Date.now() - 2 * 60 * 60_000).toISOString() })];
    expect(await sendGiftBuyerCopy(SESSION)).toBe("skipped");
    expect(calls).toHaveLength(0);
    expect(h.db.rows[0].buyer_copy_sent_at).toBeNull();
  });

  it("skips unpaid gifts", async () => {
    h.db.rows = [row({ status: "pending" })];
    expect(await sendGiftBuyerCopy(SESSION)).toBe("skipped");
    expect(calls).toHaveLength(0);
  });
});

describe("Email it for me", () => {
  it("sends now from the giver's name, replies to the giver, never leaks the giver's link", async () => {
    const r = await deliverGift(SESSION, { email: "harold@example.com", at: null, tz: "America/Chicago" }, NOW);
    expect(r).toMatchObject({ ok: true, delivery: { status: "sent", recipient: "harold@example.com", sendsLeft: GIFT_DELIVERY_MAX_SENDS - 1 } });
    expect(posts()).toHaveLength(1);
    const c = posts()[0];
    expect(c.body?.from).toBe('"Tom and Ellie via D.scribe" <gifts@d-scribe.app>');
    expect(c.body?.to).toEqual(["harold@example.com"]);
    expect(c.body?.reply_to).toEqual(["buyer@example.com"]);
    expect(c.body?.bcc).toEqual(["buyer@example.com"]);
    expect(c.body?.scheduled_at).toBeUndefined();
    expect(JSON.stringify(c.body)).not.toContain(SESSION);
    expect(c.headers["Idempotency-Key"]).toMatch(/^gift-deliver:g1:1:[0-9a-f]{12}$/);
  });

  it("schedules for Christmas morning and tells the giver", async () => {
    const r = await deliverGift(SESSION, { email: "harold@example.com", at: XMAS, tz: "America/Chicago" }, NOW);
    expect(r).toMatchObject({ ok: true, delivery: { status: "scheduled", deliverAt: XMAS } });
    expect(posts()).toHaveLength(2);
    expect(posts()[0].body?.scheduled_at).toBe(XMAS);
    expect(posts()[1].body?.to).toEqual(["buyer@example.com"]);
    expect(String(posts()[1].body?.subject)).toContain("Scheduled");
    expect(h.db.rows[0]).toMatchObject({ delivery_status: "scheduled", delivery_email_id: "em_1", deliver_tz: "America/Chicago", delivery_sends: 1 });
  });

  it("same address, new time: moves it without using a send", async () => {
    h.db.rows = [row({ recipient_email: "harold@example.com", deliver_at: XMAS, delivery_email_id: "em_old", delivery_status: "scheduled", delivery_sends: 1 })];
    const later = "2026-12-25T15:00:00.000Z";
    const r = await deliverGift(SESSION, { email: "Harold@Example.com", at: later, tz: "America/Chicago" }, NOW);
    expect(r).toMatchObject({ ok: true, delivery: { status: "scheduled", deliverAt: later } });
    const patch = calls.find((c) => c.method === "PATCH");
    expect(patch?.url).toMatch(/\/emails\/em_old$/);
    expect(patch?.body).toEqual({ scheduled_at: later });
    expect(h.db.rows[0].delivery_sends).toBe(1);
  });

  it("new address: cancels the old email and sends a fresh one", async () => {
    h.db.rows = [row({ recipient_email: "harold@example.com", deliver_at: XMAS, delivery_email_id: "em_old", delivery_status: "scheduled", delivery_sends: 1 })];
    const r = await deliverGift(SESSION, { email: "harold.new@example.com", at: XMAS, tz: "America/Chicago" }, NOW);
    expect(r.ok).toBe(true);
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/emails/em_old/cancel"))).toBe(true);
    expect(posts()[0].body?.to).toEqual(["harold.new@example.com"]);
    expect(h.db.rows[0]).toMatchObject({ recipient_email: "harold.new@example.com", delivery_sends: 2, delivery_email_id: "em_1" });
  });

  it("new address that fails after the old one was cancelled: nothing reads as scheduled", async () => {
    h.db.rows = [row({ recipient_email: "harold@example.com", deliver_at: XMAS, delivery_email_id: "em_old", delivery_status: "scheduled", delivery_sends: 1 })];
    respond = (c) =>
      c.url.endsWith("/emails")
        ? { status: 422, json: { name: "validation_error", message: "Invalid `to` field. The email address needs to follow the `email@example.com` format." } }
        : { status: 200, json: {} };
    const r = await deliverGift(SESSION, { email: "harold.typo@example.con", at: XMAS, tz: "America/Chicago" }, NOW);
    expect(r).toMatchObject({ ok: false, status: 400, delivery: { status: "cancelled" } });
    if (!r.ok) expect(r.error).toContain("earlier scheduled email was cancelled");
    expect(h.db.rows[0].delivery_status).toBe("cancelled");
    expect(h.db.rows[0].delivery_sends).toBe(1);
  });

  it("only blames the address when Resend's refusal is about the recipient", async () => {
    respond = (c) => (c.url.endsWith("/emails") ? { status: 422, json: { name: "validation_error", message: "Unable to process the attachment" } } : { status: 200, json: {} });
    expect(await deliverGift(SESSION, { email: "harold@example.com", at: null, tz: null }, NOW)).toMatchObject({ ok: false, status: 502 });
  });

  it("a failed send doesn't use up one of the 3 sends", async () => {
    respond = () => ({ status: 500, json: { message: "down" } });
    expect(await deliverGift(SESSION, { email: "harold@example.com", at: null, tz: null }, NOW)).toMatchObject({ ok: false, status: 502 });
    expect(h.db.rows[0].delivery_sends).toBe(0);
    expect(h.db.rows[0].delivery_status).toBeNull();
  });

  it("stops at the send cap", async () => {
    h.db.rows = [row({ delivery_sends: GIFT_DELIVERY_MAX_SENDS, delivery_status: "sent", recipient_email: "a@example.com", deliver_at: "2026-12-19T00:00:00.000Z" })];
    const r = await deliverGift(SESSION, { email: "b@example.com", at: null, tz: null }, NOW);
    expect(r).toMatchObject({ ok: false, status: 429 });
    expect(calls).toHaveLength(0);
  });

  it("won't send a redeemed gift, or to a bad address", async () => {
    expect(await deliverGift(SESSION, { email: "nope", at: null, tz: null }, NOW)).toMatchObject({ ok: false, status: 400 });
    h.db.rows = [row({ status: "redeemed" })];
    expect(await deliverGift(SESSION, { email: "harold@example.com", at: null, tz: null }, NOW)).toMatchObject({ ok: false, status: 409 });
    expect(calls).toHaveLength(0);
  });

  it("only takes times between now and 30 days out", () => {
    expect(parseDeliverAt(null, NOW)).toEqual({ ok: true, at: null });
    expect(parseDeliverAt("now", NOW)).toEqual({ ok: true, at: null });
    expect(parseDeliverAt(XMAS, NOW)).toEqual({ ok: true, at: XMAS });
    expect(parseDeliverAt("2026-12-20T17:00:00.000Z", NOW).ok).toBe(false);
    expect(parseDeliverAt("2027-01-25T18:00:00.000Z", NOW).ok).toBe(false);
    expect(parseDeliverAt("garbage", NOW).ok).toBe(false);
  });
});

describe("cancel", () => {
  it("cancels a scheduled email", async () => {
    h.db.rows = [row({ recipient_email: "harold@example.com", deliver_at: XMAS, delivery_email_id: "em_old", delivery_status: "scheduled", delivery_sends: 1 })];
    const r = await cancelGiftDelivery(SESSION, NOW);
    expect(r).toMatchObject({ ok: true, delivery: { status: "cancelled" } });
    expect(h.db.rows[0].delivery_status).toBe("cancelled");
  });

  it("says so when it has already gone out", async () => {
    h.db.rows = [row({ recipient_email: "harold@example.com", deliver_at: XMAS, delivery_email_id: "em_old", delivery_status: "scheduled", delivery_sends: 1 })];
    respond = (c) => (c.method === "GET" ? { status: 200, json: { last_event: "delivered" } } : { status: 422, json: { message: "Email already sent" } });
    const r = await cancelGiftDelivery(SESSION, NOW);
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect(h.db.rows[0].delivery_status).toBe("sent");
  });

  it("a refund stops a scheduled email and never throws", async () => {
    h.db.rows = [row({ recipient_email: "harold@example.com", deliver_at: XMAS, delivery_email_id: "em_old", delivery_status: "scheduled", delivery_sends: 1 })];
    await cancelGiftDeliveryForRefund("pi_test_1");
    expect(calls.some((c) => c.url.endsWith("/emails/em_old/cancel"))).toBe(true);
    expect(h.db.rows[0].delivery_status).toBe("cancelled");

    respond = () => ({ status: 500, json: {} });
    h.db.rows[0].delivery_status = "scheduled";
    await expect(cancelGiftDeliveryForRefund("pi_test_1")).resolves.toBeUndefined();
  });
});
