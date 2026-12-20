// The gift emails (BMO 2026-12-20): everything the giver typed is escaped, the
// From name can't break the header, and every email carries the written-out
// code and a plain-text part.
import { describe, expect, it } from "vitest";
import {
  BUYER_FROM_HEADER,
  buyerCopyEmail,
  escapeHtml,
  giftDeliveryEmail,
  giftFromHeader,
  headerSafeName,
  isValidEmail,
  scheduledNoteEmail,
  validTimeZone,
} from "@/lib/gift-email";
import { giftRedeemUrl } from "@/lib/gift-rules";

const SITE = "https://www.d-scribe.app";
const nasty = `<script>alert("x")</script> & "quotes"`;

describe("gift emails", () => {
  it("escapes HTML", () => {
    expect(escapeHtml(`<a href="x">&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
  });

  it("the From name can't inject a header or an address", () => {
    const evil = `Tom" <evil@x.com>\r\nBcc: victim@y.com`;
    const header = giftFromHeader(evil);
    expect(header).not.toMatch(/[\r\n]/);
    expect(header.match(/</g)).toHaveLength(1);
    expect(header.endsWith(" via D.scribe\" <gifts@d-scribe.app>")).toBe(true);
    expect(headerSafeName(evil)).not.toMatch(/["<>@\r\n]/);
    expect(giftFromHeader("")).toBe("D.scribe <gifts@d-scribe.app>");
    expect(giftFromHeader("Tom and Ellie")).toBe('"Tom and Ellie via D.scribe" <gifts@d-scribe.app>');
    expect(BUYER_FROM_HEADER).toBe("D.scribe <gifts@d-scribe.app>");
  });

  it("the recipient's email escapes every typed field and carries the code in both parts", () => {
    const m = giftDeliveryEmail({ code: "7KQ2M9XHTR4C", toName: nasty, fromName: nasty, message: `${nasty}\nline two`, siteUrl: SITE });
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.html).toContain("cid:gift-card");
    expect(m.html).toContain("7KQ2-M9XH-TR4C");
    expect(m.text).toContain("7KQ2-M9XH-TR4C");
    expect(m.text).toContain(giftRedeemUrl(SITE, "7KQ2M9XHTR4C"));
    expect(m.subject).not.toMatch(/[\r\n]/);
  });

  it("the recipient's email never links to the giver's private gift page", () => {
    const m = giftDeliveryEmail({ code: "7KQ2M9XHTR4C", toName: "Harold", fromName: "Tom and Ellie", message: null, siteUrl: SITE });
    expect(m.html).not.toContain("session_id");
    expect(m.html).not.toContain("/gift/thanks");
    expect(m.subject).toBe("Tom and Ellie sent you a gift \u{1F381}");
  });

  it("the giver's copy links back with via=email and shows what they paid", () => {
    const page = `${SITE}/gift/thanks?session_id=cs_test_abcdefghij&via=email`;
    const m = buyerCopyEmail({ code: "7KQ2M9XHTR4C", toName: "Harold", fromName: "Tom", amountCents: 4900, giftPageUrl: page, printUrl: `${SITE}/gift/print?session_id=cs_test_abcdefghij` });
    expect(m.subject).toBe("Your gift for Harold is ready");
    expect(m.html).toContain("via=email");
    expect(m.html).toContain("Paid $49.00");
    expect(m.text).toContain("7KQ2-M9XH-TR4C");
    expect(m.html).toContain("via=email#give");
  });

  it("the scheduled note names the day, time and address", () => {
    const m = scheduledNoteEmail({ toName: "Harold", recipient: "harold@example.com", deliverAt: "2026-12-25T13:00:00.000Z", tz: "America/Chicago", giftPageUrl: `${SITE}/gift/thanks?session_id=cs_test_abcdefghij&via=email` });
    expect(m.subject).toContain("Fri, Dec 25");
    expect(m.subject).toContain("7:00");
    expect(m.text).toContain("harold@example.com");
  });

  it("validates addresses and time zones", () => {
    expect(isValidEmail("a@b.co")).toBe(true);
    expect(isValidEmail("a@b")).toBe(false);
    expect(isValidEmail("a b@c.com")).toBe(false);
    expect(isValidEmail(`a@b.com\r\nBcc: x@y.com`)).toBe(false);
    expect(validTimeZone("America/Chicago")).toBe("America/Chicago");
    expect(validTimeZone("Not/AZone")).toBeNull();
  });
});
