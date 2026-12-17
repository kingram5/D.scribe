// Reminders before a gifted Premium month ends (Kyle 2026-12-16, tg 16968:
// "set up some kind of notification and communication to the user when their
// subscription is about to end that gives them that info about the founding
// price renewal so they resubscribe").
//
// Two emails, 7 days and 2 days before the gift trial ends, sent by the daily
// cron route (src/app/api/cron/gift-reminders/route.ts), plus the same message
// as a banner in the app (giftEndingFor below, read by /api/gift/status).
//
// Rules:
// - Only gift trials (metadata.kind "gift") that are still trialing.
// - Nobody who already added a card: they renew on their own, nothing to nudge.
// - Founding wording only when the trial carries the Founding price
//   (metadata.founding "1", set in src/lib/gift-redeem.ts); otherwise the plan's
//   own price.
// - Each reminder once per gift month: the subscription's metadata records it
//   after the send, stamped with the trial end it was for, and the email carries
//   an idempotency key with that trial end, so a rerun or a retry never sends
//   twice. A second gift moves the trial end, so the new month gets its own two.
// - No RESEND_API_KEY: nothing is sent and nothing is marked, so the reminders
//   start on their own the day the key is added.

import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { logger } from "@/lib/logger";
import { SITE_URL } from "@/lib/site";
import { FOUNDING_MONTHLY } from "@/lib/founding-offer";
import { PLAN_99 } from "@/lib/tiers";

const DAY = 86_400;

/** The two reminders, latest first so a late run sends only the one that fits. */
export const GIFT_REMINDERS = [
  { key: "reminded_2", days: 2 },
  { key: "reminded_7", days: 7 },
] as const;
export type GiftReminderKey = (typeof GIFT_REMINDERS)[number]["key"];

export const GIFT_REMINDER_FROM = "Kyle at D.Scribe <kyle@d-scribe.app>";

/** Has this customer (or this subscription) got a card that will pay at the end? */
export function hasCardOnFile(sub: Stripe.Subscription, customer: Stripe.Customer | Stripe.DeletedCustomer | null): boolean {
  if (sub.default_payment_method || sub.default_source) return true;
  if (!customer || customer.deleted) return false;
  return Boolean(customer.invoice_settings?.default_payment_method || customer.default_source);
}

/** Which reminder is due now, if any. Sending the 2-day one also retires the 7-day one. */
export function dueReminder(sub: Stripe.Subscription, nowSec: number): GiftReminderKey | null {
  if (sub.status !== "trialing" || sub.metadata?.kind !== "gift" || !sub.trial_end) return null;
  const left = sub.trial_end - nowSec;
  if (left <= 0) return null;
  for (const r of GIFT_REMINDERS) {
    if (left <= r.days * DAY) {
      if (sub.metadata?.[r.key] === String(sub.trial_end)) return null; // already sent for this trial end
      return r.key;
    }
  }
  return null;
}

export function giftEndDate(trialEndSec: number): string {
  return new Date(trialEndSec * 1000).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "America/Chicago",
  });
}

/** The words, shared by the email and the in-app banner. */
export function giftEndingLine(founding: boolean): string {
  return founding
    ? `Add a card before then and you keep the Founding price: $${FOUNDING_MONTHLY} a month for as long as you stay. Skip it and nothing charges you; you drop to the free plan, and the Founding price may be gone when you come back.`
    : `Add a card before then to keep Premium at $${PLAN_99.price} a month. Skip it and nothing charges you; you drop to the free plan and your books stay where they are.`;
}

export function giftReminderEmail(input: { name: string | null; endsOn: string; founding: boolean }) {
  const hi = input.name ? `Hi ${input.name},` : "Hi,";
  const subject = input.founding
    ? `Your D.Scribe gift month ends ${input.endsOn}: keep the $${FOUNDING_MONTHLY} Founding price`
    : `Your D.Scribe gift month ends ${input.endsOn}`;
  const url = `${SITE_URL}/settings`;
  const button = input.founding ? "Keep my Founding price" : "Keep Premium";
  const text = [
    hi,
    "",
    `Your gifted month of D.Scribe Premium ends on ${input.endsOn}.`,
    "",
    giftEndingLine(input.founding),
    "",
    `${button}: ${url}`,
    "(Sign in, then Billing, then add a card.)",
    "",
    "Your books and chapters stay yours either way.",
    "",
    "Kyle",
    "D.Scribe",
  ].join("\n");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `<!doctype html><html><body style="margin:0;background:#F9F7F2;font-family:Georgia,serif;color:#2C2419">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<p style="font-size:16px;line-height:1.6">${esc(hi)}</p>
<p style="font-size:16px;line-height:1.6">Your gifted month of D.Scribe Premium ends on <strong>${esc(input.endsOn)}</strong>.</p>
<p style="font-size:16px;line-height:1.6">${esc(giftEndingLine(input.founding))}</p>
<p style="margin:28px 0"><a href="${url}" style="display:inline-block;background:#2C2419;color:#F9F7F2;text-decoration:none;font-family:Arial,sans-serif;font-size:15px;font-weight:700;padding:14px 22px;border-radius:10px">${esc(button)}</a></p>
<p style="font-size:14px;line-height:1.6;color:#7A7358">Sign in, then Billing, then add a card. Your books and chapters stay yours either way.</p>
<p style="font-size:16px;line-height:1.6">Kyle<br>D.Scribe</p>
</div></body></html>`;
  return { subject, text, html };
}

/** Send one email through Resend. Throws on any non-2xx so the caller does not mark it sent. */
export async function sendViaResend(input: { to: string; subject: string; text: string; html: string; idempotencyKey: string }): Promise<string> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "Idempotency-Key": input.idempotencyKey,
    },
    body: JSON.stringify({ from: GIFT_REMINDER_FROM, to: [input.to], subject: input.subject, text: input.text, html: input.html }),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok) throw new Error(`Resend ${res.status}: ${body.message ?? "send failed"}`);
  return body.id ?? "";
}

export type GiftReminderRun = { checked: number; sent: number; skipped: number; failed: number; disabled: boolean };

/** The daily pass: every gift trial, at most one email each, each reminder once. */
export async function runGiftReminders(nowSec: number = Math.floor(Date.now() / 1000)): Promise<GiftReminderRun> {
  const out: GiftReminderRun = { checked: 0, sent: 0, skipped: 0, failed: 0, disabled: !process.env.RESEND_API_KEY };
  if (out.disabled) {
    logger.warn("Gift reminders skipped: RESEND_API_KEY is not set", { route: "gift-reminders" });
    return out;
  }
  const search = stripe.subscriptions.search({
    query: "status:'trialing' AND metadata['kind']:'gift'",
    limit: 100,
    expand: ["data.customer"],
  });
  for await (const sub of search) {
    out.checked += 1;
    const due = dueReminder(sub, nowSec);
    const customer = typeof sub.customer === "string" ? null : sub.customer;
    if (!due || hasCardOnFile(sub, customer) || !customer || customer.deleted || !customer.email) {
      out.skipped += 1;
      continue;
    }
    try {
      const mail = giftReminderEmail({
        name: customer.name?.split(" ")[0] ?? null,
        endsOn: giftEndDate(sub.trial_end!),
        founding: sub.metadata?.founding === "1",
      });
      await sendViaResend({ to: customer.email, ...mail, idempotencyKey: `gift-reminder-${sub.id}-${due}-${sub.trial_end}` });
      // The 2-day reminder also closes the 7-day window, so a late first run never sends both.
      // Marked with the trial end it was for (a later gift moves it and re-arms both).
      const end = String(sub.trial_end);
      const marks: Record<string, string> = { [due]: end };
      if (due === "reminded_2") marks.reminded_7 = end;
      await stripe.subscriptions.update(sub.id, { metadata: marks }, { idempotencyKey: `gift-reminder-${sub.id}-${due}-${end}-mark` });
      out.sent += 1;
    } catch (err) {
      out.failed += 1;
      logger.error("Gift reminder failed", { route: "gift-reminders", meta: { subscription_id: sub.id, reminder: due }, error: err });
    }
  }
  logger.info("Gift reminders run", { route: "gift-reminders", meta: out });
  return out;
}

/** The in-app banner's facts for one user's subscription, or null when there is nothing to show. */
export async function giftEndingFor(subscriptionId: string | null, nowSec: number = Math.floor(Date.now() / 1000)) {
  if (!subscriptionId) return null;
  const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["customer"] });
  if (sub.status !== "trialing" || sub.metadata?.kind !== "gift" || !sub.trial_end) return null;
  const left = sub.trial_end - nowSec;
  if (left <= 0 || left > 7 * DAY) return null;
  const customer = typeof sub.customer === "string" ? null : sub.customer;
  if (hasCardOnFile(sub, customer)) return null;
  const founding = sub.metadata?.founding === "1";
  return { endsAt: new Date(sub.trial_end * 1000).toISOString(), endsOn: giftEndDate(sub.trial_end), founding, line: giftEndingLine(founding) };
}
