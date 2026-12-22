// Gift emails (BMO 2026-12-20, Kyle tg 17182-17195). Pure: builds subject,
// HTML and plain text, sends nothing. The sends live in src/lib/gift-delivery.ts.
//
// Three emails:
//  - giftDeliveryEmail: to the person the gift is for, "<giver> via D.scribe".
//    Replies go to the giver (Kyle tg 17185 "That's fine").
//  - buyerCopyEmail: to the giver once the payment lands: their card, the code,
//    and the way back to their gift page.
//  - scheduledNoteEmail: to the giver when they schedule (or move) the send.
//
// Every buyer-typed field is escaped in the HTML, and names that reach an email
// header are stripped of anything that could break out of it.

import { GIFT_BOOKS, GIFT_DAYS, formatGiftCode, giftRedeemUrl } from "@/lib/gift-rules";
import { cleanMessage, cleanName } from "@/lib/gift-card/fit";

export const GIFT_EMAIL_ADDRESS = "gifts@d-scribe.app";
export const GIFT_SUPPORT_EMAIL = "kyle@d-scribe.app";
export const GIFT_CARD_CID = "gift-card";

const INK = "#2C2419";
const SOFT = "#5C5345";
const COPPER = "#C17A47";
const CREAM = "#F9F7F2";
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** A name safe inside a quoted email display name: no quotes, brackets, separators or line breaks. */
export function headerSafeName(name: string | null | undefined): string {
  return Array.from(cleanName(name).replace(/["<>()[\]\\,;:@\r\n]/g, " ").replace(/\s+/g, " ").trim())
    .slice(0, 60)
    .join("")
    .trim();
}

/** "Devon and Rex via D.scribe" <gifts@d-scribe.app>, or plain D.scribe when there's no usable name. */
export function giftFromHeader(fromName: string | null | undefined): string {
  const name = headerSafeName(fromName);
  return name ? `"${name} via D.scribe" <${GIFT_EMAIL_ADDRESS}>` : `D.scribe <${GIFT_EMAIL_ADDRESS}>`;
}

export const BUYER_FROM_HEADER = `D.scribe <${GIFT_EMAIL_ADDRESS}>`;

/** Loose shape check; Resend has the final word. */
export function isValidEmail(email: unknown): email is string {
  return typeof email === "string" && email.length <= 320 && /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[A-Za-z]{2,}$/.test(email);
}

export function validTimeZone(tz: unknown): string | null {
  if (typeof tz !== "string" || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

/** "Fri, Dec 25" / "7:00 AM" / "CST", in the giver's own time zone. */
export function formatDeliverAt(iso: string, tz: string | null | undefined): { day: string; time: string; zone: string } {
  const timeZone = validTimeZone(tz) ?? "America/Chicago";
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(d);
  const zone =
    new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? "";
  return { day, time, zone };
}

function shell(inner: string, preheader: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:${CREAM}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 0 20px;font-family:${SERIF};font-style:italic;font-size:22px;color:${INK}"><span style="color:${COPPER}">D.</span> scribe</td></tr>
${inner}
<tr><td style="padding:28px 0 0;font-family:${SANS};font-size:12px;line-height:1.6;color:#8A8174">D.scribe turns the way you talk into a finished book. <a href="https://www.d-scribe.app" style="color:#8A8174">d-scribe.app</a></td></tr>
</table></td></tr></table></body></html>`;
}

const p = (html: string, extra = "") =>
  `<tr><td style="padding:0 0 14px;font-family:${SANS};font-size:16px;line-height:1.6;color:${INK};${extra}">${html}</td></tr>`;

const button = (href: string, label: string) =>
  `<tr><td style="padding:8px 0 18px"><a href="${escapeHtml(href)}" style="display:inline-block;background:${COPPER};color:#ffffff;font-family:${SANS};font-size:16px;font-weight:600;text-decoration:none;padding:14px 28px;border-radius:999px">${escapeHtml(label)}</a></td></tr>`;

const cardImage = (alt: string) =>
  `<tr><td style="padding:0 0 22px"><img src="cid:${GIFT_CARD_CID}" width="520" alt="${escapeHtml(alt)}" style="display:block;width:100%;max-width:520px;height:auto;border-radius:14px"></td></tr>`;

function quoteHtml(message: string): string {
  return escapeHtml(message).replace(/\n/g, "<br>");
}

export type GiftEmailInput = { code: string; toName?: string | null; fromName?: string | null; message?: string | null; siteUrl: string };

export function giftDeliveryEmail(input: GiftEmailInput): { subject: string; html: string; text: string } {
  const to = cleanName(input.toName);
  const from = cleanName(input.fromName);
  const message = cleanMessage(input.message);
  const code = formatGiftCode(input.code);
  const link = giftRedeemUrl(input.siteUrl, input.code);
  const host = input.siteUrl.replace(/^https?:\/\/(www\.)?/, "");

  const subject = from ? `${from} sent you a gift \u{1F381}` : "You've been sent a gift \u{1F381}";
  const giver = from || "Someone";
  const lead = to ? `${to}, ${giver} gave you something to start your book.` : `${giver} gave you something to start your book.`;
  const about = `For ${GIFT_DAYS} days, tell your stories out loud. T.H.E.O., our interviewer, asks the questions and D.scribe writes the chapters. Enough for ${GIFT_BOOKS}.`;
  const how = `Or enter ${code} at ${host}/redeem. The ${GIFT_DAYS} days start when you sign in and open it. No password, no card.`;

  const html = shell(
    [
      cardImage(to ? `A gift card for ${to}` : "Your D.scribe gift card"),
      p(escapeHtml(lead), `font-family:${SERIF};font-size:20px;line-height:1.45`),
      message ? p(`&ldquo;${quoteHtml(message)}&rdquo;`, `font-family:${SERIF};font-style:italic;color:${SOFT}`) : "",
      p(escapeHtml(about)),
      button(link, "Open your gift"),
      p(escapeHtml(how), `font-size:14px;color:${SOFT}`),
    ].join("\n"),
    lead,
  );

  const text = [
    lead,
    message ? `\n"${message}"` : "",
    `\n${about}`,
    `\nOpen your gift: ${link}`,
    `\nYour gift code: ${code}`,
    how,
  ]
    .filter(Boolean)
    .join("\n");

  return { subject, html, text };
}

export type BuyerCopyInput = {
  code: string;
  toName?: string | null;
  fromName?: string | null;
  amountCents?: number | null;
  /** The giver's gift page, marked so a revisit never counts as a new sale. */
  giftPageUrl: string;
  printUrl: string;
};

export function buyerCopyEmail(input: BuyerCopyInput): { subject: string; html: string; text: string } {
  const to = cleanName(input.toName);
  const from = cleanName(input.fromName);
  const code = formatGiftCode(input.code);
  const paid = typeof input.amountCents === "number" && input.amountCents > 0 ? `$${(input.amountCents / 100).toFixed(2)}` : null;

  const subject = to ? `Your gift for ${to} is ready` : "Your D.scribe gift is ready";
  const lead = `${from ? `Thanks, ${from}.` : "Thank you."} Here's ${to ? `${to}'s` : "your"} card.`;
  const codeLine = `Code: ${code}${paid ? ` \u00B7 Paid ${paid}` : ""}`;
  const keep = "Every option stays open from there. Keep this email: it's your way back to the gift.";
  const emailLabel = to ? `Email it to ${to}` : "Email it for me";

  const links = [
    `<a href="${escapeHtml(input.giftPageUrl)}#give" style="color:${COPPER}">${escapeHtml(emailLabel)}</a>`,
    `<a href="${escapeHtml(input.giftPageUrl)}#give" style="color:${COPPER}">Send it yourself</a>`,
    `<a href="${escapeHtml(input.printUrl)}" style="color:${COPPER}">Print it</a>`,
  ].join(" &nbsp;&middot;&nbsp; ");

  const html = shell(
    [
      p(escapeHtml(lead), `font-family:${SERIF};font-size:20px;line-height:1.45`),
      cardImage(to ? `The gift card for ${to}` : "Your D.scribe gift card"),
      p(escapeHtml(codeLine), "font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:15px"),
      p(links, "font-size:15px"),
      button(input.giftPageUrl, "Open your gift page"),
      p(escapeHtml(keep), `font-size:14px;color:${SOFT}`),
    ].join("\n"),
    `${codeLine}. ${keep}`,
  );

  const text = [lead, `\n${codeLine}`, `\nOpen your gift page: ${input.giftPageUrl}`, `Print it: ${input.printUrl}`, `\n${keep}`].join("\n");
  return { subject, html, text };
}

export type ScheduledNoteInput = {
  toName?: string | null;
  recipient: string;
  deliverAt: string;
  tz: string | null;
  giftPageUrl: string;
};

export function scheduledNoteEmail(input: ScheduledNoteInput): { subject: string; html: string; text: string } {
  const to = cleanName(input.toName);
  const when = formatDeliverAt(input.deliverAt, input.tz);
  const who = to || "Your giftee";
  const subject = `Scheduled: ${to ? `${to}'s` : "your"} gift arrives ${when.day} at ${when.time}`;
  const lead = `${who} gets the card ${when.day} at ${when.time} (${when.zone}, your time) at ${input.recipient}.`;
  const more = "You'll get a copy when it goes out. You can change the time or cancel until then.";

  const html = shell(
    [
      p(escapeHtml(lead), `font-family:${SERIF};font-size:20px;line-height:1.45`),
      p(escapeHtml(more)),
      button(`${input.giftPageUrl}#give`, "Change or cancel"),
    ].join("\n"),
    lead,
  );
  const text = [lead, more, `\nChange or cancel: ${input.giftPageUrl}#give`].join("\n");
  return { subject, html, text };
}
