// Ad-platform conversion events: TikTok, LinkedIn, Meta (BMO 2026-11-30, Kyle "build tracking for all 3").
//
// Client-only and consent-gated by construction: MarketingPixels loads the three
// tags only after the visitor accepts marketing cookies, so without consent the
// globals below never exist and every call here drops silently.
//
// Timing: a conversion can happen before the tags finish mounting (the sign-up
// event fires on the first dashboard render; the consent banner may still be up).
// Each event therefore waits for marketing consent for up to CONSENT_WAIT_MS and
// for the tag stubs for up to STUB_WAIT_MS, then sends or drops. Nothing here
// throws: analytics must never break sign-in or checkout.
//
// No personal data rides along: no email, name or user id. Purchase carries the
// amount the server confirmed and the Stripe session id as the event id, so a
// later server-side feed can be de-duplicated against it.
//
// Event names (checked 11/30 against each platform's docs): TikTok
// CompleteRegistration / InitiateCheckout / Purchase; Meta the same three;
// LinkedIn uses conversion ids created in Campaign Manager, so its calls are
// no-ops until NEXT_PUBLIC_LINKEDIN_*_CONVERSION_ID are set.

import { CONSENT_EVENT, readConsent } from "@/lib/consent";

type TtqLike = { track: (event: string, props?: Record<string, unknown>, opts?: Record<string, unknown>) => void };
type FbqLike = (...args: unknown[]) => void;
type LintrkLike = (action: "track", payload: { conversion_id: number; event_id?: string }) => void;
type AdWindow = Window & { ttq?: TtqLike; fbq?: FbqLike; lintrk?: LintrkLike };

export const CONSENT_WAIT_MS = 120_000;
export const STUB_WAIT_MS = 10_000;
const POLL_MS = 250;

const PURCHASE_SENT_PREFIX = "dscribe_ad_purchase_";

function linkedinId(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const LINKEDIN_SIGNUP = () => linkedinId(process.env.NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID);
const LINKEDIN_CHECKOUT = () => linkedinId(process.env.NEXT_PUBLIC_LINKEDIN_CHECKOUT_CONVERSION_ID);
const LINKEDIN_PURCHASE = () => linkedinId(process.env.NEXT_PUBLIC_LINKEDIN_PURCHASE_CONVERSION_ID);

function marketingConsent(): boolean {
  try {
    return readConsent()?.marketing === true;
  } catch {
    return false;
  }
}

function anyTag(w: AdWindow): boolean {
  return typeof w.ttq?.track === "function" || typeof w.fbq === "function" || typeof w.lintrk === "function";
}

/** Resolve true once marketing consent is granted (now or within CONSENT_WAIT_MS). */
function waitForConsent(): Promise<boolean> {
  if (marketingConsent()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      window.removeEventListener(CONSENT_EVENT, onChange);
      clearTimeout(timer);
      resolve(ok);
    };
    const onChange = () => {
      if (marketingConsent()) finish(true);
    };
    window.addEventListener(CONSENT_EVENT, onChange);
    const timer = setTimeout(() => finish(false), CONSENT_WAIT_MS);
  });
}

/** Resolve the window once at least one tag stub exists (within STUB_WAIT_MS), else null. */
function waitForTags(): Promise<AdWindow | null> {
  const w = window as AdWindow;
  if (anyTag(w)) return Promise.resolve(w);
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (anyTag(w)) return resolve(w);
      if (Date.now() - started >= STUB_WAIT_MS) return resolve(null);
      setTimeout(tick, POLL_MS);
    };
    setTimeout(tick, POLL_MS);
  });
}

async function whenReady(send: (w: AdWindow) => void): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    if (!(await waitForConsent())) return false;
    const w = await waitForTags();
    if (!w) return false;
    send(w);
    return true;
  } catch {
    return false;
  }
}

function safe(fn: () => void): void {
  try {
    fn();
  } catch {
    /* one platform failing must not stop the others */
  }
}

/** A new account's first confirmed session. Callers gate it to once per account. */
export function trackAdSignup(): Promise<boolean> {
  return whenReady((w) => {
    safe(() => w.ttq?.track("CompleteRegistration"));
    safe(() => w.fbq?.("track", "CompleteRegistration"));
    const li = LINKEDIN_SIGNUP();
    if (li) safe(() => w.lintrk?.("track", { conversion_id: li }));
  });
}

/** The visitor is being sent to Stripe Checkout for a plan. */
export function trackAdCheckoutStart(plan: string): Promise<boolean> {
  return whenReady((w) => {
    safe(() => w.ttq?.track("InitiateCheckout", { content_id: plan, content_type: "product" }));
    safe(() => w.fbq?.("track", "InitiateCheckout", { content_ids: [plan], content_type: "product" }));
    const li = LINKEDIN_CHECKOUT();
    if (li) safe(() => w.lintrk?.("track", { conversion_id: li }));
  });
}

export type ConfirmedPurchase = {
  /** Stripe Checkout session id: the event id for de-duplication, and the once-only key. */
  sessionId: string;
  plan: string;
  /** Amount actually paid, in major units, as confirmed by the server. */
  value: number;
  currency: string;
};

function alreadySent(sessionId: string): boolean {
  try {
    return window.localStorage.getItem(PURCHASE_SENT_PREFIX + sessionId) === "1";
  } catch {
    return false;
  }
}

function markSent(sessionId: string): void {
  try {
    window.localStorage.setItem(PURCHASE_SENT_PREFIX + sessionId, "1");
  } catch {
    /* storage disabled: the URL strip in CheckoutOutcome still prevents a replay on reload */
  }
}

/** A paid subscription, confirmed server-side. Sends once per Stripe session. */
export async function trackAdPurchase(p: ConfirmedPurchase): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!p.sessionId || !Number.isFinite(p.value) || p.value < 0) return false;
  if (alreadySent(p.sessionId)) return false;
  const currency = p.currency.toUpperCase();
  const sent = await whenReady((w) => {
    safe(() => w.ttq?.track("Purchase", { value: p.value, currency, content_id: p.plan, content_type: "product" }, { event_id: p.sessionId }));
    safe(() => w.fbq?.("track", "Purchase", { value: p.value, currency, content_ids: [p.plan], content_type: "product" }, { eventID: p.sessionId }));
    const li = LINKEDIN_PURCHASE();
    if (li) safe(() => w.lintrk?.("track", { conversion_id: li, event_id: p.sessionId }));
  });
  if (sent) markSent(p.sessionId);
  return sent;
}
