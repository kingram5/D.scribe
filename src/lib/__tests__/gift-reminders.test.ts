/**
 * Reminders before a gifted month ends (Kyle 2026-12-16, tg 16968): emails at
 * 7 and 2 days, each once, never to someone who already added a card, Founding
 * wording only on trials that carry the Founding price.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DAY = 86_400;
const NOW = Math.floor(Date.parse("2027-01-10T15:00:00Z") / 1000);

const h = vi.hoisted(() => ({
  subs: [] as Record<string, unknown>[],
  updates: [] as unknown[][],
  retrieve: null as Record<string, unknown> | null,
  fetches: [] as { url: string; init: RequestInit }[],
  fetchStatus: 200,
}));

vi.mock("@/lib/stripe", () => ({
  stripe: {
    subscriptions: {
      search: () => ({
        async *[Symbol.asyncIterator]() {
          for (const s of h.subs) yield s;
        },
      }),
      update: (...args: unknown[]) => {
        h.updates.push(args);
        return Promise.resolve({});
      },
      retrieve: () => Promise.resolve(h.retrieve),
    },
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const customer = (over: Record<string, unknown> = {}) => ({ id: "cus_1", email: "pastor@example.com", name: "Jim Smith", invoice_settings: { default_payment_method: null }, default_source: null, ...over });
const giftSub = (daysLeft: number, over: Record<string, unknown> = {}, meta: Record<string, string> = {}) => ({
  id: "sub_g",
  status: "trialing",
  trial_end: NOW + daysLeft * DAY,
  default_payment_method: null,
  default_source: null,
  customer: customer(),
  metadata: { kind: "gift", gift_id: "gift-1", founding: "1", ...meta },
  ...over,
});

beforeEach(() => {
  h.subs = [];
  h.updates = [];
  h.retrieve = null;
  h.fetches = [];
  h.fetchStatus = 200;
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    h.fetches.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify(h.fetchStatus === 200 ? { id: "em_1" } : { message: "nope" }), { status: h.fetchStatus }));
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("which reminder is due", () => {
  it("7-day window, then 2-day window, each once; none outside, after the end, or on a non-gift", async () => {
    const { dueReminder } = await import("@/lib/gift-reminders");
    expect(dueReminder(giftSub(10) as never, NOW)).toBeNull();
    expect(dueReminder(giftSub(6.5) as never, NOW)).toBe("reminded_7");
    const end = (d: number) => String(NOW + d * DAY);
    expect(dueReminder(giftSub(6.5, {}, { reminded_7: end(6.5) }) as never, NOW)).toBeNull();
    expect(dueReminder(giftSub(1.5, {}, { reminded_7: end(1.5) }) as never, NOW)).toBe("reminded_2");
    expect(dueReminder(giftSub(1.5) as never, NOW)).toBe("reminded_2");
    expect(dueReminder(giftSub(1.5, {}, { reminded_2: end(1.5) }) as never, NOW)).toBeNull();
    // A second gift moved the trial end: the old marks no longer count, the new month gets its reminders.
    expect(dueReminder(giftSub(6.5, {}, { reminded_7: end(-23.5), reminded_2: end(-23.5) }) as never, NOW)).toBe("reminded_7");
    expect(dueReminder(giftSub(-0.1) as never, NOW)).toBeNull();
    expect(dueReminder(giftSub(3, { status: "active" }) as never, NOW)).toBeNull();
    expect(dueReminder(giftSub(3, { metadata: {} }) as never, NOW)).toBeNull();
  });
});

describe("the email", () => {
  it("Founding trial: $49 for as long as they stay, and the risk of losing it", async () => {
    const { giftReminderEmail } = await import("@/lib/gift-reminders");
    const m = giftReminderEmail({ name: "Jim", endsOn: "Wednesday, January 13", founding: true });
    expect(m.subject).toContain("$49 Founding price");
    expect(m.text).toContain("ends on Wednesday, January 13");
    expect(m.text).toContain("$49 a month for as long as you stay");
    expect(m.text).toContain("the Founding price may be gone when you come back");
    expect(m.text).toContain("https://www.d-scribe.app/settings");
    expect(m.html).toContain("Keep my Founding price");
    expect(m.text).not.toContain("$99");
  });

  it("no Founding: the plan's own price, no Founding words", async () => {
    const { giftReminderEmail } = await import("@/lib/gift-reminders");
    const m = giftReminderEmail({ name: null, endsOn: "Wednesday, January 13", founding: false });
    expect(m.text).toContain("$99 a month");
    expect(m.text).not.toContain("Founding");
    expect(m.html).toContain("Keep Premium");
  });

  it("escapes a customer name in the html", async () => {
    const { giftReminderEmail } = await import("@/lib/gift-reminders");
    expect(giftReminderEmail({ name: "<b>x</b>", endsOn: "Mon", founding: true }).html).not.toContain("<b>x</b>");
  });
});

describe("the daily run", () => {
  it("sends the due reminder once, with an idempotency key, then marks it on the subscription", async () => {
    h.subs = [giftSub(6.5)];
    const { runGiftReminders } = await import("@/lib/gift-reminders");
    const r = await runGiftReminders(NOW);
    expect(r).toMatchObject({ checked: 1, sent: 1, failed: 0, disabled: false });
    expect(h.fetches).toHaveLength(1);
    expect(h.fetches[0].url).toBe("https://api.resend.com/emails");
    const headers = h.fetches[0].init.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBe(`gift-reminder-sub_g-reminded_7-${NOW + 6.5 * DAY}`);
    expect(headers.Authorization).toBe("Bearer re_test");
    const body = JSON.parse(String(h.fetches[0].init.body));
    expect(body).toMatchObject({ from: "Kyle at D.Scribe <kyle@d-scribe.app>", to: ["pastor@example.com"] });
    expect(body.text).toContain("Hi Jim,");
    const end = String(NOW + 6.5 * DAY);
    expect(h.updates).toEqual([["sub_g", { metadata: { reminded_7: end } }, { idempotencyKey: `gift-reminder-sub_g-reminded_7-${end}-mark` }]]);
  });

  it("a late first run in the 2-day window sends one email and closes both windows", async () => {
    h.subs = [giftSub(1)];
    const { runGiftReminders } = await import("@/lib/gift-reminders");
    await runGiftReminders(NOW);
    expect(h.fetches).toHaveLength(1);
    const end = String(NOW + 1 * DAY);
    expect((h.updates[0][1] as { metadata: Record<string, string> }).metadata).toEqual({ reminded_2: end, reminded_7: end });
  });

  it("never emails someone who already added a card (on the plan or as their default)", async () => {
    h.subs = [
      giftSub(6, { default_payment_method: "pm_1" }),
      giftSub(6, { customer: customer({ invoice_settings: { default_payment_method: "pm_2" } }) }),
      giftSub(6, { customer: customer({ email: null }) }),
    ];
    const { runGiftReminders } = await import("@/lib/gift-reminders");
    const r = await runGiftReminders(NOW);
    expect(r).toMatchObject({ checked: 3, sent: 0, skipped: 3 });
    expect(h.fetches).toHaveLength(0);
    expect(h.updates).toHaveLength(0);
  });

  it("a failed send is not marked, so tomorrow's run tries again", async () => {
    h.subs = [giftSub(6.5)];
    h.fetchStatus = 500;
    const { runGiftReminders } = await import("@/lib/gift-reminders");
    const r = await runGiftReminders(NOW);
    expect(r).toMatchObject({ sent: 0, failed: 1 });
    expect(h.updates).toHaveLength(0);
  });

  it("no email key: nothing sent, nothing marked", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    h.subs = [giftSub(6.5)];
    const { runGiftReminders } = await import("@/lib/gift-reminders");
    const r = await runGiftReminders(NOW);
    expect(r.disabled).toBe(true);
    expect(h.fetches).toHaveLength(0);
    expect(h.updates).toHaveLength(0);
  });
});

describe("the in-app banner", () => {
  it("shows in the last 7 days of a gift trial with no card, with the Founding line", async () => {
    h.retrieve = giftSub(4);
    const { giftEndingFor } = await import("@/lib/gift-reminders");
    const r = await giftEndingFor("sub_g", NOW);
    expect(r).toMatchObject({ founding: true });
    expect(r!.line).toContain("$49 a month");
  });

  it("hidden: more than 7 days left, a card on file, not a gift, or no plan", async () => {
    const { giftEndingFor } = await import("@/lib/gift-reminders");
    h.retrieve = giftSub(9);
    expect(await giftEndingFor("sub_g", NOW)).toBeNull();
    h.retrieve = giftSub(4, { default_payment_method: "pm_1" });
    expect(await giftEndingFor("sub_g", NOW)).toBeNull();
    h.retrieve = giftSub(4, { metadata: {} });
    expect(await giftEndingFor("sub_g", NOW)).toBeNull();
    expect(await giftEndingFor(null, NOW)).toBeNull();
  });
});

describe("the cron route", () => {
  it("refuses without the right secret, and refuses everyone when no secret is set", async () => {
    const { GET } = await import("@/app/api/cron/gift-reminders/route");
    const req = (auth?: string) => new Request("https://x/api/cron/gift-reminders", { headers: auth ? { authorization: auth } : {} }) as never;
    expect((await GET(req("Bearer anything"))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await GET(req("Bearer wrong"))).status).toBe(401);
    expect((await GET(req())).status).toBe(401);
    const ok = await GET(req("Bearer s3cret"));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ checked: 0, sent: 0 });
  });
});
