import Link from "next/link";
import { FOUNDING_BAR_HEIGHT, seatsLeftText, type FoundingOffer } from "@/lib/founding-offer";

// Founding 100 top bar on the public marketing pages (home, /pricing, /about,
// /vs, /blog). Never inside the signed-in app. Each page reads the offer on the
// server (foundingOfferForPage in src/lib/founding.ts) and passes it in, so the
// bar is in the first paint, never pops in, and renders nothing at all while
// the offer is off, sold out or unreadable.
//
// Desktop and phone copy are both in the markup; CSS in globals.css ("Founding
// 100 bar") shows one, so there is no width check in JS and no flash.
//
// fixed: the home page's nav is fixed over the hero, so the bar is fixed too
// and the nav moves down by FOUNDING_BAR_HEIGHT. Elsewhere the bar sits in the
// normal flow above the page's own (sticky or static) header and scrolls away.

export default function FoundingBar({ offer, fixed = false }: { offer: FoundingOffer | null | undefined; fixed?: boolean }) {
  if (!offer || !(offer.remaining > 0) || !(offer.total > 0)) return null;
  return (
    <Link
      href="/pricing"
      className={fixed ? "ds-founding-bar ds-founding-bar--fixed" : "ds-founding-bar"}
      style={{ height: FOUNDING_BAR_HEIGHT }}
    >
      <span className="ds-founding-bar__line ds-founding-bar__wide">
        <span className="ds-founding-bar__tag">Founding 100</span>
        <span className="ds-founding-bar__offer">
          The first {offer.total} authors pay ${offer.price}/mo for life
        </span>
        <span className="ds-founding-bar__seats">· {seatsLeftText(offer.remaining)}</span>
        <span className="ds-founding-bar__cta">
          Claim yours <span aria-hidden="true">→</span>
        </span>
      </span>
      <span className="ds-founding-bar__line ds-founding-bar__narrow">
        <span className="ds-founding-bar__tag">Founding 100</span>
        <span className="ds-founding-bar__offer">${offer.price}/mo for life</span>
        <span className="ds-founding-bar__seats">· {offer.remaining} left</span>
        <span className="ds-founding-bar__cta" aria-hidden="true">→</span>
      </span>
    </Link>
  );
}
