/**
 * Ad tracking fixes (BMO 2026-12-01): sign-up gate marked after the send, quick
 * pre-redirect path, upgrade-page sign-up, and Founding price hidden from
 * existing subscribers. Minimal fake browser, no real pixel loads.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";

const h = vi.hoisted(() => ({ marketing: false as boolean }));
vi.mock("@/lib/consent", () => ({
  CONSENT_EVENT: "dscribe-consent-change",
  readConsent: () => ({ analytics: true, marketing: h.marketing }),
}));

import { QUICK_TAG_WAIT_MS, trackAdCheckoutStartQuick, trackAdSignupOnce } from "@/lib/ad-events";
import { REDIRECT_AD_BUDGET_MS, startUpgradeAdEvents } from "@/lib/upgrade-ad";
import { showFoundingFor } from "@/lib/founding-offer";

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

const now = new Date().toISOString();
const newUser = (id = "u1") => ({ id, created_at: now, last_sign_in_at: now }) as unknown as User;
const oldUser = { id: "u2", created_at: "2026-01-01T00:00:00Z", last_sign_in_at: now } as unknown as User;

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

describe("trackAdSignupOnce", () => {
  it("marks its key only after a successful send, and never sends twice", async () => {
    const p = trackAdSignupOnce(newUser());
    await vi.advanceTimersByTimeAsync(0);
    await expect(p).resolves.toBe(true);
    expect(win.ttq!.track).toHaveBeenCalledWith("CompleteRegistration", {}, { event_id: expect.stringMatching(/^su_[0-9a-f]{8}$/) });
    // the event id is a hash, never the raw user id
    expect(JSON.stringify(win.ttq!.track.mock.calls)).not.toContain("u1");
    expect(win.store.get("dscribe_ad_signup_sent")).toBe("u1");
    await expect(trackAdSignupOnce(newUser())).resolves.toBe(false);
    expect(win.ttq!.track).toHaveBeenCalledTimes(1);
  });

  it("does NOT mark the key when the send drops (no tags), so it retries later", async () => {
    setWin(fakeWindow(false));
    const p = trackAdSignupOnce(newUser());
    await vi.advanceTimersByTimeAsync(11_000);
    await expect(p).resolves.toBe(false);
    expect(win.store.has("dscribe_ad_signup_sent")).toBe(false);
    // tags show up on a later page load: the same user now sends and is marked
    win.ttq = { track: vi.fn() };
    win.fbq = vi.fn();
    const again = trackAdSignupOnce(newUser());
    await vi.advanceTimersByTimeAsync(300);
    await expect(again).resolves.toBe(true);
    expect(win.store.get("dscribe_ad_signup_sent")).toBe("u1");
  });

  it("does NOT mark the key when consent never comes", async () => {
    h.marketing = false;
    const p = trackAdSignupOnce(newUser());
    await vi.advanceTimersByTimeAsync(121_000);
    await expect(p).resolves.toBe(false);
    expect(win.store.size).toBe(0);
  });

  it("in-flight guard: a second call during the first does not double-fire", async () => {
    setWin(fakeWindow(false));
    const first = trackAdSignupOnce(newUser());
    const second = trackAdSignupOnce(newUser());
    await expect(second).resolves.toBe(false);
    win.ttq = { track: vi.fn() };
    await vi.advanceTimersByTimeAsync(300);
    await expect(first).resolves.toBe(true);
    expect(win.ttq.track).toHaveBeenCalledTimes(1);
  });

  it("ignores an account that is not in its first confirmed session", async () => {
    await expect(trackAdSignupOnce(oldUser)).resolves.toBe(false);
    expect(win.ttq!.track).not.toHaveBeenCalled();
  });
});

describe("quick path", () => {
  it("sends nothing and returns at once without consent", async () => {
    h.marketing = false;
    await expect(trackAdCheckoutStartQuick("premium")).resolves.toBe(false);
    expect(win.ttq!.track).not.toHaveBeenCalled();
    await expect(trackAdSignupOnce(newUser(), { quick: true })).resolves.toBe(false);
    expect(win.store.size).toBe(0);
  });

  it("sends InitiateCheckout when consent is already granted", async () => {
    const p = trackAdCheckoutStartQuick("premium");
    await vi.advanceTimersByTimeAsync(0);
    await expect(p).resolves.toBe(true);
    expect(win.ttq!.track).toHaveBeenCalledWith("InitiateCheckout", { content_id: "premium", content_type: "product" });
  });

  it("gives up waiting for tags by ~1 s", async () => {
    setWin(fakeWindow(false));
    let done = false;
    const p = trackAdCheckoutStartQuick("premium").then((r) => { done = true; return r; });
    await vi.advanceTimersByTimeAsync(QUICK_TAG_WAIT_MS - 100);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(400);
    expect(done).toBe(true);
    await expect(p).resolves.toBe(false);
  });
});

describe("upgrade page ad events", () => {
  it("fires the sign-up and checkout start for a signed-in new user, WITHOUT marking the gate", async () => {
    const p = startUpgradeAdEvents("premium", async () => newUser("u9"));
    await vi.advanceTimersByTimeAsync(300);
    await p;
    expect(win.ttq!.track).toHaveBeenCalledWith("CompleteRegistration", {}, expect.objectContaining({ event_id: expect.any(String) }));
    expect(win.ttq!.track).toHaveBeenCalledWith("InitiateCheckout", expect.anything());
    // the redirect can cut this send off, so the dashboard must still be free to send
    expect(win.store.has("dscribe_ad_signup_sent")).toBe(false);
  });

  it("buyer returns to the dashboard: it re-sends with the SAME event id, then marks", async () => {
    const p = startUpgradeAdEvents("premium", async () => newUser("u9"));
    await vi.advanceTimersByTimeAsync(300);
    await p;
    const upgradeId = win.ttq!.track.mock.calls.find((c) => c[0] === "CompleteRegistration")![2].event_id;
    const back = trackAdSignupOnce(newUser("u9"));
    await vi.advanceTimersByTimeAsync(0);
    await expect(back).resolves.toBe(true);
    const ids = win.ttq!.track.mock.calls.filter((c) => c[0] === "CompleteRegistration").map((c) => c[2].event_id);
    expect(ids).toEqual([upgradeId, upgradeId]);
    expect(win.store.get("dscribe_ad_signup_sent")).toBe("u9");
  });

  it("shares the dashboard gate: an already-counted user is not sent again", async () => {
    win.store.set("dscribe_ad_signup_sent", "u9");
    const p = startUpgradeAdEvents("premium", async () => newUser("u9"));
    await vi.advanceTimersByTimeAsync(300);
    await p;
    const calls = win.ttq!.track.mock.calls.map((c) => c[0]);
    expect(calls).not.toContain("CompleteRegistration");
    expect(calls).toContain("InitiateCheckout");
  });

  it("adds no delay without consent, and never more than the budget with stuck tags", async () => {
    h.marketing = false;
    let done = false;
    void startUpgradeAdEvents("premium", async () => newUser()).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);

    h.marketing = true;
    setWin(fakeWindow(false));
    done = false;
    void startUpgradeAdEvents("premium", async () => newUser("u3")).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(REDIRECT_AD_BUDGET_MS - 50);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toBe(true);
  });

  it("never rejects when the session lookup throws", async () => {
    const p = startUpgradeAdEvents("premium", async () => { throw new Error("boom"); });
    await vi.advanceTimersByTimeAsync(1_100);
    await expect(p).resolves.toBeUndefined();
  });
});

describe("showFoundingFor", () => {
  it("shows Founding to logged-out, free and not-yet-loaded visitors", () => {
    expect(showFoundingFor("free", true)).toBe(true);
    expect(showFoundingFor(undefined, true)).toBe(true);
    expect(showFoundingFor("premium", false)).toBe(true);
  });
  it("shows the normal $99 price (no Founding) to Starter and Pro subscribers, who would be switched at $99", () => {
    for (const t of ["starter", "pro", "Pro "]) expect(showFoundingFor(t, true)).toBe(false);
  });
  it("keeps the Founding copy for premium (Founding members are premium and pay $49)", () => {
    expect(showFoundingFor("premium", true)).toBe(true);
  });
});
