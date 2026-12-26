// Pages whose address opens someone's gift (BMO 2026-12-26, Kyle "Fix leak").
//
// /gift/thanks and /gift/print carry the Stripe Checkout session id, which is
// the only key to the code; /redeem carries the code itself, and so does /login
// when it leads back there. Ad tags and analytics read the page address by
// themselves, so on these pages they must never load at all.
//
// Decided once per document load: a tag that did not load stays off until the
// next full page load, and a tag that did load cannot be unloaded. So links INTO
// these pages must be plain <a> (full load), never next/link. next.config.ts
// sends "strict-origin" as their Referrer-Policy so the page after them does not
// see the address either.

const GIFT_PATHS = ["/gift/thanks", "/gift/print", "/redeem"];

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export function holdsGiftLink(href: string): boolean {
  let url: URL;
  try {
    url = new URL(href, "https://www.d-scribe.app");
  } catch {
    return true; // unreadable address: keep the trackers off
  }
  if (GIFT_PATHS.some((p) => under(url.pathname, p))) return true;
  return url.pathname === "/login" && /^\/redeem(?:[/?#]|$)/.test(url.searchParams.get("next") ?? "");
}

let blocked: boolean | null = null;

/** True when this document was opened on a gift page: load no third-party tags. */
export function trackersBlocked(): boolean {
  if (typeof window === "undefined") return true;
  if (blocked === null) blocked = holdsGiftLink(window.location.href);
  return blocked;
}
