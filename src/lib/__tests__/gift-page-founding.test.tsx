/**
 * /gift renewal line (Kyle 2026-12-16, tg 16965): while Founding runs the page
 * promises the Founding price, qualified to "while seats last" because the
 * code never expires and the price is decided at redeem; with Founding off it
 * shows the plan's own price. The gift itself is $49 either way.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.setConfig({ testTimeout: 30_000 });

const h = vi.hoisted(() => ({ offer: null as null | { price: number } }));

vi.mock("@/lib/founding", () => ({ foundingOfferForPage: () => Promise.resolve(h.offer) }));
vi.mock("@/components/gift/GiftBuyForm", () => ({ GiftBuyForm: ({ price }: { price: string }) => <div>buy {price}</div> }));

const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

afterEach(() => {
  h.offer = null;
  vi.resetModules();
});

describe("/gift renewal line", () => {
  it("Founding on: the $49 gift, and the Founding renewal only while seats last", async () => {
    h.offer = { price: 49 };
    const { default: GiftPage } = await import("@/app/gift/page");
    const t = text(renderToStaticMarkup(await GiftPage()));
    expect(t).toContain("$49, one time");
    expect(t).toContain("If they redeem while Founding seats last, they can keep it after that at the Founding price, $49/month for as long as they stay, or simply stop.");
    // The renewal stays Founding; the only $99 is the gift's own regular price on the holiday promo line.
    expect(t).not.toContain("$99/month");
    expect(t).toContain("Holiday special: regularly $99");
    expect(t).toContain("the gift becomes a $49 credit toward their next bill instead");
  });

  it("Founding off: the $49 gift, and the plan's own price after the month", async () => {
    const { default: GiftPage } = await import("@/app/gift/page");
    const t = text(renderToStaticMarkup(await GiftPage()));
    expect(t).toContain("$49, one time");
    expect(t).toContain("After that they can keep going at $99/month or simply stop.");
    expect(t).not.toContain("Founding");
  });
});
