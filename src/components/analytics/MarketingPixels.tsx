"use client";

import Script from "next/script";
import { useEffect, useState } from "react";
import { readConsent, CONSENT_EVENT } from "@/lib/consent";
import { trackersBlocked } from "@/lib/gift-privacy";

/**
 * Marketing pixels for paid attribution (TikTok Pixel + LinkedIn Insight Tag + Meta Pixel).
 * Conversion events (sign-up, checkout, purchase) go through src/lib/ad-events.ts.
 *
 * Loads ONLY after the visitor grants marketing consent via the ConsentBanner,
 * and only when the pixel IDs are configured. Reacts to consent changes live
 * (CONSENT_EVENT) so it lights up the moment the user clicks "Accept" — no reload.
 *
 * Pixel IDs are public (they name the ad account, not credentials) — shipped via
 * NEXT_PUBLIC_* env vars, available client-side.
 *
 * Never loads on a page whose address opens a gift (src/lib/gift-privacy.ts).
 *
 * Wired into src/app/layout.tsx via <MarketingPixels />.
 */
export function MarketingPixels() {
  const tiktokPixelId = process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID;
  const linkedinPartnerId = process.env.NEXT_PUBLIC_LINKEDIN_PARTNER_ID;
  const metaPixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;
  const [marketingOk, setMarketingOk] = useState(false);

  useEffect(() => {
    const sync = () => setMarketingOk(readConsent()?.marketing === true && !trackersBlocked());
    sync();
    window.addEventListener(CONSENT_EVENT, sync);
    return () => window.removeEventListener(CONSENT_EVENT, sync);
  }, []);

  // Dormant until marketing consent is granted (SSR + first client render both
  // produce null → no hydration mismatch).
  if (!marketingOk) return null;
  if (!tiktokPixelId && !linkedinPartnerId && !metaPixelId) return null;

  return (
    <>
      {tiktokPixelId && (
        <Script id="tiktok-pixel" strategy="afterInteractive">
          {`!function (w, d, t) {
  w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=document.createElement("script");n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=document.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)};
  ttq.load('${tiktokPixelId}');
  ttq.page();
}(window, document, 'ttq');`}
        </Script>
      )}

      {linkedinPartnerId && (
        <>
          <Script id="linkedin-pixel-init" strategy="afterInteractive">
            {`_linkedin_partner_id = "${linkedinPartnerId}";
window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];
window._linkedin_data_partner_ids.push(_linkedin_partner_id);`}
          </Script>
          <Script id="linkedin-pixel-loader" strategy="afterInteractive">
            {`(function(l) {
if (!l){window.lintrk = function(a,b){window.lintrk.q.push([a,b])};window.lintrk.q=[]}
var s = document.getElementsByTagName("script")[0];
var b = document.createElement("script");
b.type = "text/javascript";b.async = true;
b.src = "https://snap.licdn.com/li.lms-analytics/insight.min.js";
s.parentNode.insertBefore(b, s);})(window.lintrk);`}
          </Script>
          <noscript>
            <img
              height="1"
              width="1"
              style={{ display: "none" }}
              alt=""
              src={`https://px.ads.linkedin.com/collect/?pid=${linkedinPartnerId}&fmt=gif`}
            />
          </noscript>
        </>
      )}

      {metaPixelId && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${metaPixelId}');
fbq('track', 'PageView');`}
        </Script>
      )}
    </>
  );
}
