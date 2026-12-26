/**
 * Gift purchases reach the ad platforms (BMO 2026-12-12, for the Christmas gift
 * ads): checkout start from the buy form, confirmed purchase on /gift/thanks.
 * Same fake browser as ad-tracking-fix.test.ts; no real pixel loads.
 */
import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ marketing: true as boolean }));
vi.mock("@/lib/consent", () => ({
  CONSENT_EVENT: "dscribe-consent-change",
  readConsent: () => ({ analytics: true, marketing: h.marketing }),
}));

import { purchaseEventId, trackGiftPurchase } from "@/lib/ad-events";
import { GIFT_PURCHASE_WINDOW_S, giftPurchaseFor, giftPurchaseForVisit } from "@/lib/gift-ad";
import { REDIRECT_AD_BUDGET_MS, startGiftCheckoutAdEvent } from "@/lib/upgrade-ad";

type Listener = () => void;
type FakeWin = {
  listeners: Record<string, Listener[]>;
  store: Map<string, string>;
  addEventListener: (t: string, f: Listener) => void;
  removeEventListener: (t: string, f: Listener) => void;
  localStorage: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };
  ttq?: { track: ReturnType<typeof vi.fn> };
  fbq?: ReturnType<typeof vi.fn>;
};
function fakeWindow(withTags: boolean): FakeWin {
  const w: FakeWin = {
    listeners: {},
    store: new Map(),
    addEventListener(t, f) { (w.listeners[t] ||= []).push(f); },
    removeEventListener(t, f) { w.listeners[t] = (w.listeners[t] || []).filter((x) => x !== f); },
    localStorage: { getItem: (k) => w.store.get(k) ?? null, setItem: (k, v) => void w.store.set(k, v) },
  };
  if (withTags) { w.ttq = { track: vi.fn() }; w.fbq = vi.fn(); }
  return w;
}
let win: FakeWin;
function setWin(w: FakeWin) {
  win = w;
  (globalThis as unknown as { window: FakeWin }).window = w;
}
beforeEach(() => {
  vi.useFakeTimers();
  h.marketing = true;
  setWin(fakeWindow(true));
});
afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as unknown as { window?: FakeWin }).window;
});

const NOW = 1_797_120_000;
const paid = { id: "cs_live_abc123def456", payment_status: "paid", amount_total: 9900, currency: "usd", created: NOW - 60 };

describe("giftPurchaseForVisit (a link from our own email is a revisit)", () => {
  it("sends nothing for via=email, even inside the window on another device", () => {
    expect(giftPurchaseForVisit(paid, "email", NOW)).toBeNull();
  });
  it("is the confirmed purchase on the Stripe return", () => {
    expect(giftPurchaseForVisit(paid, undefined, NOW)).toEqual(giftPurchaseFor(paid, NOW));
  });
});

describe("giftPurchaseFor (what the server confirmed)", () => {
  it("a fresh paid gift session becomes a $99 purchase keyed on the session id", () => {
    expect(giftPurchaseFor(paid, NOW)).toEqual({ sessionId: paid.id, plan: "gift", value: 99, currency: "usd" });
  });

  it("nothing for an unpaid session, a missing amount or currency, or a thank-you page reopened days later", () => {
    expect(giftPurchaseFor({ ...paid, payment_status: "unpaid" }, NOW)).toBeNull();
    expect(giftPurchaseFor({ ...paid, amount_total: null }, NOW)).toBeNull();
    expect(giftPurchaseFor({ ...paid, currency: null }, NOW)).toBeNull();
    expect(giftPurchaseFor({ ...paid, created: NOW - GIFT_PURCHASE_WINDOW_S - 1 }, NOW)).toBeNull();
  });

  it("the purchase reaches Meta once, with the amount and nothing that opens the gift", async () => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "123");
    const sent: { src: string; referrerPolicy: string }[] = [];
    vi.stubGlobal("Image", class { src = ""; referrerPolicy = ""; constructor() { sent.push(this); } });
    try {
      h.marketing = false;
      const waiting = trackGiftPurchase(giftPurchaseFor(paid, NOW)!);
      await vi.advanceTimersByTimeAsync(121_000);
      await expect(waiting).resolves.toBe(false);
      expect(sent).toHaveLength(0);

      h.marketing = true;
      await expect(trackGiftPurchase(giftPurchaseFor(paid, NOW)!)).resolves.toBe(true);
      await expect(trackGiftPurchase(giftPurchaseFor(paid, NOW)!)).resolves.toBe(false);
      expect(sent).toHaveLength(1);
      const url = new URL(sent[0].src);
      expect(url.searchParams.get("cd[value]")).toBe("99");
      expect(url.searchParams.get("eid")).toBe(purchaseEventId(paid.id));
      expect(url.searchParams.get("dl")).toBe("https://www.d-scribe.app/gift/thanks");
      expect(sent[0].src).not.toContain(paid.id);
      expect(sent[0].referrerPolicy).toBe("no-referrer");
      expect(win.fbq).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});

describe("gift checkout start", () => {
  it("sends InitiateCheckout for the gift when consent is granted", async () => {
    const p = startGiftCheckoutAdEvent();
    await vi.advanceTimersByTimeAsync(0);
    await p;
    expect(win.fbq).toHaveBeenCalledWith("track", "InitiateCheckout", { content_ids: ["gift"], content_type: "product" });
  });

  it("adds no delay without consent, and never more than the budget when tags are stuck", async () => {
    h.marketing = false;
    let done = false;
    void startGiftCheckoutAdEvent().then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(win.fbq).not.toHaveBeenCalled();

    h.marketing = true;
    setWin(fakeWindow(false));
    done = false;
    void startGiftCheckoutAdEvent().then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(REDIRECT_AD_BUDGET_MS - 50);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toBe(true);
  });
});

describe("wiring", () => {
  const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");

  it("the buy form starts the event with the fetch and awaits it just before the redirect", () => {
    const s = read("src/components/gift/GiftBuyForm.tsx");
    const start = s.indexOf("const ad = startGiftCheckoutAdEvent()");
    const fetchAt = s.indexOf('fetch("/api/gift/checkout"');
    expect(start).toBeGreaterThan(-1);
    expect(start).toBeLessThan(fetchAt);
    expect(s).toMatch(/await ad;\s*window\.location\.assign\(data\.url\)/);
  });

  it("the thank-you page sends the purchase only for a ready gift with a server-confirmed purchase", () => {
    const s = read("src/app/gift/thanks/page.tsx");
    // 2026-12-20: links in our own emails carry via=email and never re-send the purchase.
    expect(s).toContain("purchase: giftPurchaseForVisit(session, via)");
    expect(s).toContain('{view.state === "ready" && view.purchase && <GiftPurchaseEvent purchase={view.purchase} />}');
  });
});
