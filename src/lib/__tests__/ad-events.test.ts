/**
 * Ad-platform conversion events (src/lib/ad-events.ts): consent gating, waiting
 * for the tag stubs, payload shape (no personal data), once-per-session purchase.
 * The browser is a minimal fake; nothing loads a real pixel.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ marketing: false as boolean }));
vi.mock("@/lib/consent", () => ({
  CONSENT_EVENT: "dscribe-consent-change",
  readConsent: () => ({ analytics: true, marketing: h.marketing }),
}));

import { CONSENT_WAIT_MS, STUB_WAIT_MS, trackAdCheckoutStart, trackAdPurchase, trackAdSignup } from "@/lib/ad-events";

type Listener = () => void;
type FakeWin = {
  listeners: Record<string, Listener[]>;
  store: Map<string, string>;
  addEventListener: (t: string, f: Listener) => void;
  removeEventListener: (t: string, f: Listener) => void;
  localStorage: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };
  ttq?: { track: ReturnType<typeof vi.fn> };
  fbq?: ReturnType<typeof vi.fn>;
  lintrk?: ReturnType<typeof vi.fn>;
};

function fakeWindow(withTags: boolean): FakeWin {
  const w: FakeWin = {
    listeners: {},
    store: new Map(),
    addEventListener(t, f) { (w.listeners[t] ||= []).push(f); },
    removeEventListener(t, f) { w.listeners[t] = (w.listeners[t] || []).filter((x) => x !== f); },
    localStorage: { getItem: (k) => w.store.get(k) ?? null, setItem: (k, v) => void w.store.set(k, v) },
  };
  if (withTags) addTags(w);
  return w;
}
function addTags(w: FakeWin) {
  w.ttq = { track: vi.fn() };
  w.fbq = vi.fn();
  w.lintrk = vi.fn();
}

let win: FakeWin;
beforeEach(() => {
  vi.useFakeTimers();
  h.marketing = true;
  win = fakeWindow(true);
  (globalThis as unknown as { window: FakeWin }).window = win;
  delete process.env.NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID;
  delete process.env.NEXT_PUBLIC_LINKEDIN_PURCHASE_CONVERSION_ID;
  delete process.env.NEXT_PUBLIC_LINKEDIN_CHECKOUT_CONVERSION_ID;
});
afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as unknown as { window?: FakeWin }).window;
});

describe("trackAdSignup", () => {
  it("sends CompleteRegistration to TikTok and Meta when consent and tags are present", async () => {
    await expect(trackAdSignup()).resolves.toBe(true);
    expect(win.ttq!.track).toHaveBeenCalledWith("CompleteRegistration");
    expect(win.fbq).toHaveBeenCalledWith("track", "CompleteRegistration");
  });

  it("skips LinkedIn until a conversion id is configured, then sends it", async () => {
    await trackAdSignup();
    expect(win.lintrk).not.toHaveBeenCalled();
    process.env.NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID = "1234567";
    await trackAdSignup();
    expect(win.lintrk).toHaveBeenCalledWith("track", { conversion_id: 1234567 });
  });

  it("drops silently when marketing consent never comes", async () => {
    h.marketing = false;
    const p = trackAdSignup();
    await vi.advanceTimersByTimeAsync(CONSENT_WAIT_MS + 10);
    await expect(p).resolves.toBe(false);
    expect(win.ttq!.track).not.toHaveBeenCalled();
    expect(win.fbq).not.toHaveBeenCalled();
  });

  it("sends once consent is granted later in the session", async () => {
    h.marketing = false;
    const p = trackAdSignup();
    await vi.advanceTimersByTimeAsync(5_000);
    h.marketing = true;
    for (const f of win.listeners["dscribe-consent-change"] || []) f();
    await expect(p).resolves.toBe(true);
    expect(win.ttq!.track).toHaveBeenCalledWith("CompleteRegistration");
  });

  it("waits for the tags to mount, and gives up after the stub window", async () => {
    win = fakeWindow(false);
    (globalThis as unknown as { window: FakeWin }).window = win;
    const late = trackAdSignup();
    await vi.advanceTimersByTimeAsync(1_000);
    addTags(win);
    await vi.advanceTimersByTimeAsync(500);
    await expect(late).resolves.toBe(true);

    win = fakeWindow(false);
    (globalThis as unknown as { window: FakeWin }).window = win;
    const never = trackAdSignup();
    await vi.advanceTimersByTimeAsync(STUB_WAIT_MS + 500);
    await expect(never).resolves.toBe(false);
  });

  it("one platform throwing does not stop the others", async () => {
    win.ttq!.track.mockImplementation(() => { throw new Error("boom"); });
    await expect(trackAdSignup()).resolves.toBe(true);
    expect(win.fbq).toHaveBeenCalledWith("track", "CompleteRegistration");
  });
});

describe("trackAdCheckoutStart", () => {
  it("sends InitiateCheckout with the plan only", async () => {
    await trackAdCheckoutStart("premium");
    expect(win.ttq!.track).toHaveBeenCalledWith("InitiateCheckout", { content_id: "premium", content_type: "product" });
    expect(win.fbq).toHaveBeenCalledWith("track", "InitiateCheckout", { content_ids: ["premium"], content_type: "product" });
  });
});

describe("trackAdPurchase", () => {
  const purchase = { sessionId: "cs_test_abc123456", plan: "premium", value: 49, currency: "usd" };

  it("sends Purchase with the confirmed value, upper-case currency and a hash, never the session id, as event id", async () => {
    await expect(trackAdPurchase(purchase)).resolves.toBe(true);
    expect(win.ttq!.track).toHaveBeenCalledWith(
      "Purchase",
      { value: 49, currency: "USD", content_id: "premium", content_type: "product" },
      { event_id: "pu_512ec054" },
    );
    expect(win.fbq).toHaveBeenCalledWith(
      "track", "Purchase",
      { value: 49, currency: "USD", content_ids: ["premium"], content_type: "product" },
      { eventID: "pu_512ec054" },
    );
  });

  it("sends once per Stripe session, never twice", async () => {
    await trackAdPurchase(purchase);
    await expect(trackAdPurchase(purchase)).resolves.toBe(false);
    expect(win.fbq).toHaveBeenCalledTimes(1);
  });

  it("refuses a bad value or a missing session id", async () => {
    await expect(trackAdPurchase({ ...purchase, value: Number.NaN })).resolves.toBe(false);
    await expect(trackAdPurchase({ ...purchase, value: -1 })).resolves.toBe(false);
    await expect(trackAdPurchase({ ...purchase, sessionId: "" })).resolves.toBe(false);
    expect(win.fbq).not.toHaveBeenCalled();
  });

  it("carries no personal data in any payload", async () => {
    await trackAdSignup();
    await trackAdCheckoutStart("premium");
    await trackAdPurchase(purchase);
    const all = JSON.stringify([win.ttq!.track.mock.calls, win.fbq!.mock.calls]);
    expect(all).not.toMatch(/@|email|user_?id/i);
  });
});
