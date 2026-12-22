/**
 * Founding 100 guide-in UI (Kyle 2026-11-29 mockups): the top bar on the
 * public pages, the home hero's price link, and the $99 card on /pricing.
 *
 * The hard rule: with the offer off (no FOUNDING_OFFER, no promotion code, a
 * Stripe error, sold out, or the $99 plan off) every surface renders exactly
 * what it rendered before this was built. The pricing page's byte-for-byte
 * recordings (plan-99-flag-off-baseline + plan-99 flag-on fixtures) cover the
 * whole page; the checkout note is covered in plan-99-routes.test.ts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Link from "next/link";

// These tests import whole pages (the landing is ~1,800 lines) after a module
// reset; under full-suite load a cold import can pass the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

const h = vi.hoisted(() => ({
  list: vi.fn(),
  cacheCalls: 0,
}));

// Next's data cache needs the Next runtime; here it is a pass-through that
// counts calls, so the tests can prove "off" never reaches it.
vi.mock("next/cache", () => ({
  unstable_cache:
    <A extends unknown[], R>(fn: (...a: A) => Promise<R>) =>
    (...a: A) => {
      h.cacheCalls += 1;
      return fn(...a);
    },
}));
vi.mock("@/lib/stripe", async () => {
  const actual = await vi.importActual<typeof import("@/lib/stripe")>("@/lib/stripe");
  return { ...actual, stripe: { promotionCodes: { list: (...a: unknown[]) => h.list(...a) } } };
});
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

type Promo = { id: string; active: boolean; max_redemptions: number | null; times_redeemed: number };
const promo = (over: Partial<Promo> = {}): Promo => ({
  id: "promo_founding",
  active: true,
  max_redemptions: 100,
  times_redeemed: 27,
  ...over,
});

function env(
  opts: {
    plan99?: boolean;
    offer?: string;
    code?: string;
    promo?: Promo | null | "error";
    countdownStart?: string;
  } = {},
) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_PLAN_99", opts.plan99 === false ? "" : "true");
  vi.stubEnv("NEXT_PUBLIC_PLANS_V2", "");
  vi.stubEnv("STRIPE_PRICE_PLAN_99", "price_test_plan_99");
  vi.stubEnv("FOUNDING_OFFER", opts.offer ?? "true");
  vi.stubEnv("STRIPE_FOUNDING_PROMO_CODE", opts.code ?? "FOUNDING100");
  vi.stubEnv("FOUNDING_COUNTDOWN_START", opts.countdownStart ?? "off");
  h.list.mockReset();
  h.cacheCalls = 0;
  if (opts.promo === "error") h.list.mockRejectedValue(new Error("stripe down"));
  else h.list.mockResolvedValue({ data: opts.promo === null ? [] : [opts.promo ?? promo()] });
}

const ON = { price: 49, regular: 99, total: 100, remaining: 73 };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

// Every way the offer can be off. Each must look exactly like "never built".
const OFF_CASES: [string, Parameters<typeof env>[0]][] = [
  ["FOUNDING_OFFER unset", { offer: "" }],
  ["FOUNDING_OFFER not exactly true", { offer: "yes" }],
  ["no promotion code", { code: "  " }],
  ["$99 plan off", { plan99: false }],
  ["Stripe error", { promo: "error" }],
  ["code not found", { promo: null }],
  ["code inactive", { promo: promo({ active: false }) }],
  ["sold out", { promo: promo({ times_redeemed: 100 }) }],
];

describe("foundingOfferForPage", () => {
  it("on with seats left: the public numbers, read through the 60 s page cache", async () => {
    env();
    const { foundingOfferForPage, FOUNDING_PAGE_REVALIDATE } = await import("@/lib/founding");
    const offer = await foundingOfferForPage();
    expect(offer).toEqual(ON);
    expect(Object.keys(offer ?? {})).not.toContain("promoId");
    expect(JSON.stringify(offer)).not.toContain("promo_founding");
    expect(h.cacheCalls).toBe(1);
    expect(h.list).toHaveBeenCalledWith({ code: "FOUNDING100", active: true, limit: 1 });
    expect(FOUNDING_PAGE_REVALIDATE).toBe(60);
  });

  it.each(OFF_CASES)("%s: null", async (_label, opts) => {
    env(opts);
    const { foundingOfferForPage } = await import("@/lib/founding");
    expect(await foundingOfferForPage()).toBeNull();
  });

  it.each([
    ["FOUNDING_OFFER unset", { offer: "" }],
    ["no promotion code", { code: "" }],
    ["$99 plan off", { plan99: false }],
  ] as [string, Parameters<typeof env>[0]][])(
    "%s: never touches the cache or Stripe, so the page keeps its own schedule",
    async (_label, opts) => {
      env(opts);
      const { foundingOfferForPage } = await import("@/lib/founding");
      await foundingOfferForPage();
      expect(h.cacheCalls).toBe(0);
      expect(h.list).not.toHaveBeenCalled();
    },
  );

  it("the seat count is never hard-coded: it follows Stripe", async () => {
    env({ promo: promo({ max_redemptions: 100, times_redeemed: 99 }) });
    const { foundingOfferForPage } = await import("@/lib/founding");
    expect(await foundingOfferForPage()).toEqual({ ...ON, remaining: 1 });
  });

  it("adjusts seats left down by 3 at midnight CST from the 2026-11-30 default start and hides the offer at 0", async () => {
    env({ promo: promo({ max_redemptions: 100, times_redeemed: 27 }), countdownStart: "" });
    const { foundingOfferForPage } = await import("@/lib/founding");

    expect(await foundingOfferForPage(Date.parse("2026-12-01T05:59:59Z"))).toEqual({ ...ON, remaining: 73 });
    expect(await foundingOfferForPage(Date.parse("2026-12-01T06:00:00Z"))).toEqual({ ...ON, remaining: 70 });
    expect(await foundingOfferForPage(Date.parse("2026-12-02T06:00:00Z"))).toEqual({ ...ON, remaining: 67 });
    // 25 nights * 3 = 75 dropped + 27 redeemed = 102 -> 0 remaining -> offer hidden
    expect(await foundingOfferForPage(Date.parse("2026-12-25T06:00:00Z"))).toBeNull();
  });
});

describe("top bar", () => {
  it("off: renders nothing", async () => {
    const { default: FoundingBar } = await import("@/components/founding/FoundingBar");
    expect(renderToStaticMarkup(<FoundingBar offer={null} />)).toBe("");
    expect(renderToStaticMarkup(<FoundingBar offer={undefined} fixed />)).toBe("");
    expect(renderToStaticMarkup(<FoundingBar offer={{ ...ON, remaining: 0 }} />)).toBe("");
  });

  it("on: the approved desktop line and phone line, the whole bar links to /pricing", async () => {
    const { default: FoundingBar } = await import("@/components/founding/FoundingBar");
    const html = renderToStaticMarkup(<FoundingBar offer={ON} />);
    expect(html).toMatch(/^<a class="ds-founding-bar" style="height:40px" href="\/pricing">/);
    const text = html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "|");
    // desktop
    expect(text).toContain("|Founding 100|");
    expect(text).toContain("|The first 100 authors pay $49/mo for life|");
    expect(text).toContain("|· 73 seats left|");
    expect(text).toContain("|Claim yours |→|");
    // phone (<600px, shown by CSS)
    expect(text).toContain("|$49/mo for life|");
    expect(text).toContain("|· 73 left|");
    expect(html).toContain('class="ds-founding-bar__line ds-founding-bar__wide"');
    expect(html).toContain('class="ds-founding-bar__line ds-founding-bar__narrow"');
  });

  it("on: one seat reads naturally; the home variant is fixed", async () => {
    const { default: FoundingBar } = await import("@/components/founding/FoundingBar");
    const html = renderToStaticMarkup(<FoundingBar offer={{ ...ON, remaining: 1 }} fixed />);
    expect(html).toContain('class="ds-founding-bar ds-founding-bar--fixed"');
    expect(html.replace(/<!-- -->/g, "")).toContain("· 1 seat left");
  });
});

describe("home hero price link", () => {
  const OLD = renderToStaticMarkup(
    <Link href="/pricing" className="lv2-price-link lv2-hero-price">See pricing &rarr;</Link>,
  );

  it("off: exactly the old See pricing link", async () => {
    const { default: HeroPriceLink } = await import("@/components/landing/HeroPriceLink");
    expect(renderToStaticMarkup(<HeroPriceLink founding={null} />)).toBe(OLD);
    expect(renderToStaticMarkup(<HeroPriceLink />)).toBe(OLD);
  });

  it("on: Founding price, with the price in cream bold", async () => {
    const { default: HeroPriceLink } = await import("@/components/landing/HeroPriceLink");
    const html = renderToStaticMarkup(<HeroPriceLink founding={ON} />).replace(/<!-- -->/g, "");
    expect(html).toBe(
      '<a class="lv2-price-link lv2-hero-price" href="/pricing">Founding price: <b style="color:#F9F7F2">$49/mo for life</b> →</a>',
    );
  });
});

describe("home page (landing)", () => {
  async function renderLanding(founding?: typeof ON | null) {
    const { LandingDataProvider } = await import("@/components/landing/LandingDataContext");
    const { default: LandingV2 } = await import("@/app/landing-v2/page");
    const value = founding === undefined ? { booksGenerated: null } : { booksGenerated: null, founding };
    return renderToStaticMarkup(
      <LandingDataProvider value={value}>
        <LandingV2 />
      </LandingDataProvider>,
    );
  }

  it("off: the old nav position, class, anchor offset and See pricing link", async () => {
    const off = await renderLanding();
    expect(off).toContain('<div class="landing-v2" style="background:#2C2419');
    expect(off).toContain('<nav style="position:fixed;top:0;left:0;right:0;z-index:100');
    expect(off).toContain("scroll-margin-top:80px");
    expect(off).toContain('<a class="lv2-price-link lv2-hero-price" href="/pricing">See pricing →</a>');
    expect(off).not.toMatch(/founding/i);
    // null and absent are the same page
    expect(await renderLanding(null)).toBe(off);
  });

  it("on: the nav moves under the bar and the hero link names the founding price", async () => {
    const on = await renderLanding(ON);
    expect(on).toContain('<div class="landing-v2 lv2-founding-on" style="background:#2C2419');
    expect(on).toContain('<nav style="position:fixed;top:40px;left:0;right:0;z-index:100');
    expect(on).toContain("scroll-margin-top:120px");
    expect(on.replace(/<!-- -->/g, "")).toContain('Founding price: <b style="color:#F9F7F2">$49/mo for life</b> →</a>');
    expect(on).toContain("No card needed. $49 a month if you subscribe.");
    expect(on).not.toContain('lv2-hero-price" href="/pricing">See pricing');
    // the second, lower "See pricing" link (pricing teaser section) is not part of the offer UI
    expect(on.split(">See pricing →</a>").length - 1).toBe(1);
  });
});

describe("about page key facts", () => {
  it("names both prices while the offer is on, and only the regular one when it is off", async () => {
    env();
    const { keyFacts, KEY_FACTS } = await import("@/lib/about-content");
    const pricing = (rows: readonly [string, string][]) => rows.find(([t]) => t === "Pricing")![1];
    expect(pricing(keyFacts(ON))).toContain("$49/mo for the first 100 authors, regularly $99/mo");
    expect(keyFacts(null)).toBe(KEY_FACTS);
    expect(pricing(keyFacts(null))).not.toContain("$49");
    expect(JSON.stringify(KEY_FACTS)).not.toMatch(/rolls over|roll over;.*unused/);
  });
});

describe("pricing page", () => {
  async function renderPricing() {
    const { default: PricingPage } = await import("@/app/pricing/page");
    return renderToStaticMarkup(await PricingPage());
  }
  const clean = (html: string) => html.replace(/<!-- -->/g, "");

  it("on: bar, offer box, struck-through $99, $49, FOUNDING PRICE pill, Claim founding price", async () => {
    env();
    const html = clean(await renderPricing());
    expect(html).toContain('class="ds-founding-bar"');
    expect(html).toContain("The first 100 authors pay $49/mo for life");
    expect(html).toContain("Founding 100 · 73 seats left of 100");
    expect(html).toContain("The first 100 authors pay $49 a month for life, instead of $99.");
    expect(html).toMatch(/Premium<span style="[^"]*background:rgba\(193,122,71,0\.18\)[^"]*color:#E8A06A[^"]*">FOUNDING PRICE<\/span>/);
    expect(html).toMatch(/<span style="font-size:0\.42em;color:#A89F94;text-decoration:line-through;margin-right:10px;vertical-align:middle"><span class="sr-only">Regular price <\/span>\$99<\/span><span class="sr-only">Founding price <\/span>\$49<span/);
    expect(html).toContain(">Claim founding price</button>");
    expect(html).not.toContain(">Get Started</button>");
    // 2026-12-22: the first screen and the ghostwriter line say what a new subscriber pays today
    expect(html).toContain("Write your book.<br/>$49 a month.");
    expect(html).toContain("It stays $49 for as long as you stay subscribed.");
    expect(html).toContain("D.scribe is $49/month and delivers");
    expect(html).toContain("Partial months are not refunded, and the $49 price ends.");
    expect(html.split(">Claim founding price</button>").length - 1).toBe(2);
    expect(html).not.toContain("Priority generation");
  });

  // showFoundingFor: Starter and Pro would be switched at $99, so nothing on the page may say $49 to them.
  async function renderFor(tier: string) {
    env();
    vi.doMock("@/components/pricing/PlanButton", async () => {
      const React = await import("react");
      const paying = tier !== "free";
      return {
        default: () => React.createElement("button", null, "PLAN BUTTON"),
        PlanFooter: () => null,
        NotPaying: ({ children }: { children: React.ReactNode }) => (paying ? null : children),
        usePlanTier: () => ({ tier, loaded: true }),
      };
    });
    try { return clean(await renderPricing()); } finally { vi.doUnmock("@/components/pricing/PlanButton"); }
  }

  it.each(["starter", "pro"])("%s subscriber: $99 wording only, no founding price, one plan button", async (tier) => {
    const html = await renderFor(tier);
    expect(html).toContain("Write your book.<br/>$99 a month.");
    expect(html).toContain("D.scribe is $99/month and delivers");
    expect(html).toContain("One plan with 1,500 Ink a month");
    expect(html).toContain("Partial months are not refunded.</p>");
    expect(html).not.toMatch(/founding price/i);
    expect(html.split("PLAN BUTTON").length - 1).toBe(1);
    expect(html).not.toContain("Start free, no card");
  });

  it("premium subscriber: keeps the founding wording, but no top plan button and no free start", async () => {
    const html = await renderFor("premium");
    expect(html).toContain("Write your book.<br/>$49 a month.");
    expect(html.split("PLAN BUTTON").length - 1).toBe(1);
    expect(html).not.toContain("Start free, no card");
  });

  it("the real NotPaying shows its children until a paid plan is known", async () => {
    const { NotPaying } = await import("@/components/pricing/PlanButton");
    expect(renderToStaticMarkup(<NotPaying><i>x</i></NotPaying>)).toBe("<i>x</i>");
  });

  it.each(OFF_CASES.filter(([label]) => label !== "$99 plan off"))(
    "%s: the $99 page exactly as before",
    async (_label, opts) => {
      env({ offer: "" });
      const before = await renderPricing();
      env(opts);
      const html = await renderPricing();
      expect(html).toBe(before);
      expect(html).not.toMatch(/founding/i);
      expect(html).toContain(">Get Started</button>");
      expect(clean(html)).toContain(">$99<span");
      expect(clean(html)).toContain("Write your book.<br/>$99 a month.");
      expect(clean(html)).not.toMatch(/\$49 (a month\.|price|for as long)/);
    },
  );
});
