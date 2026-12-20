// Gift card delivery by email (BMO 2026-12-20, Kyle tg 17182 / 17185 / 17195).
//
// - The giver's own copy goes out once when the payment lands. The webhook and
//   the thanks page both see the payment, so the copy is claimed in the
//   database (buyer_copy_sent_at) before it is sent: only one of them sends.
// - "Email it for me" sends the card to the person it's for, now or at a time
//   the giver picks (Resend holds scheduled mail, up to 30 days ahead). Same
//   address + new time = move it; new address = cancel + a fresh send. Each
//   gift gets at most GIFT_DELIVERY_MAX_SENDS sends, so a gift link can't be
//   used to relay mail to any inbox.
// - A refund cancels a send that hasn't gone out yet.
//
// Everything here is off unless RESEND_API_KEY is set AND migration 035 is
// applied; without either the giver just sees the share and print options.
// Only ever reads gift rows by the Stripe session id (the giver's key) or, on a
// refund, by the payment intent Stripe names.

import { createHash } from "node:crypto";
import { createServerClient } from "@/lib/supabase";
import { logger } from "@/lib/logger";
import { SITE_URL } from "@/lib/site";
import { RESEND_MAX_SCHEDULE_MS, ResendError, resendCancel, resendEnabled, resendGet, resendReschedule, resendSend } from "@/lib/resend";
import {
  BUYER_FROM_HEADER,
  GIFT_CARD_CID,
  GIFT_SUPPORT_EMAIL,
  buyerCopyEmail,
  giftDeliveryEmail,
  giftFromHeader,
  isValidEmail,
  scheduledNoteEmail,
  validTimeZone,
} from "@/lib/gift-email";
import { giftCardFileName } from "@/lib/gift-card/fit";
import { renderGiftCardPng } from "@/lib/gift-card/render";

export const GIFT_DELIVERY_MAX_SENDS = 3;
/** A scheduled time must be at least this far out, or it's a "send now". */
const MIN_LEAD_MS = 2 * 60_000;
/** Resend's 30-day ceiling, less a margin for the clock and the request. */
const MAX_LEAD_MS = RESEND_MAX_SCHEDULE_MS - 15 * 60_000;
/**
 * The giver's copy goes out at payment, not later: gifts paid before this ships
 * (the first real one included) never get a surprise email when the page is
 * reopened after the key and migration 035 go live.
 */
export const BUYER_COPY_WINDOW_MS = 60 * 60_000;

const COLUMNS =
  "id, code, status, stripe_session_id, stripe_payment_intent, from_name, to_name, message, amount_cents, paid_at, buyer_email, buyer_copy_sent_at, recipient_email, deliver_at, deliver_tz, delivery_email_id, delivery_status, delivery_sends";

type Row = {
  id: string;
  code: string;
  status: string;
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  from_name: string | null;
  to_name: string | null;
  message: string | null;
  amount_cents: number | null;
  paid_at: string | null;
  buyer_email: string | null;
  buyer_copy_sent_at: string | null;
  recipient_email: string | null;
  deliver_at: string | null;
  deliver_tz: string | null;
  delivery_email_id: string | null;
  delivery_status: "scheduled" | "sent" | "cancelled" | null;
  delivery_sends: number | null;
};

export type GiftDeliveryView = {
  status: "none" | "scheduled" | "sent" | "cancelled";
  recipient: string | null;
  deliverAt: string | null;
  tz: string | null;
  sendsLeft: number;
};

type Lookup = { row: Row | null; available: boolean };

function missingColumns(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "42703" || error.code === "PGRST204" || /column .* does not exist/i.test(error.message ?? "");
}

async function lookup(column: "stripe_session_id" | "stripe_payment_intent", value: string): Promise<Lookup> {
  const supabase = createServerClient();
  const { data, error } = await supabase.from("gift_codes").select(COLUMNS).eq(column, value).maybeSingle();
  if (error) {
    if (missingColumns(error)) return { row: null, available: false };
    throw new Error(`gift delivery lookup failed: ${error.message}`);
  }
  return { row: (data as Row | null) ?? null, available: true };
}

async function patchRow(id: string, patch: Record<string, unknown>): Promise<void> {
  const supabase = createServerClient();
  const { error } = await supabase.from("gift_codes").update(patch).eq("id", id);
  if (error) throw new Error(`gift delivery update failed: ${error.message}`);
}

function giftPageUrl(row: Row): string {
  return `${SITE_URL}/gift/thanks?session_id=${encodeURIComponent(row.stripe_session_id ?? "")}&via=email`;
}

function printUrl(row: Row): string {
  return `${SITE_URL}/gift/print?session_id=${encodeURIComponent(row.stripe_session_id ?? "")}`;
}

function viewOf(row: Row, nowMs: number = Date.now()): GiftDeliveryView {
  let status: GiftDeliveryView["status"] = row.delivery_status ?? "none";
  // Resend sends on time without telling us; a scheduled time in the past has gone out.
  if (status === "scheduled" && row.deliver_at && Date.parse(row.deliver_at) <= nowMs) status = "sent";
  return {
    status,
    recipient: row.recipient_email,
    deliverAt: row.deliver_at,
    tz: row.deliver_tz,
    sendsLeft: Math.max(0, GIFT_DELIVERY_MAX_SENDS - (row.delivery_sends ?? 0)),
  };
}

async function cardAttachment(row: Row) {
  const png = await renderGiftCardPng({ code: row.code, toName: row.to_name, fromName: row.from_name, message: row.message, siteUrl: SITE_URL });
  return { filename: giftCardFileName(row.to_name), content: png.toString("base64"), content_id: GIFT_CARD_CID, content_type: "image/png" };
}

/** What the thanks page needs: whether to offer "Email it for me", and any send already set up. */
export async function giftEmailState(
  sessionId: string,
): Promise<{ enabled: boolean; delivery: GiftDeliveryView | null; buyerEmail: string | null; copyComing: boolean }> {
  const off = { enabled: false, delivery: null, buyerEmail: null, copyComing: false };
  if (!resendEnabled()) return off;
  try {
    const { row, available } = await lookup("stripe_session_id", sessionId);
    if (!available || !row) return off;
    const paidMs = row.paid_at ? Date.parse(row.paid_at) : NaN;
    const copyComing = Boolean(row.buyer_copy_sent_at) || (isValidEmail(row.buyer_email) && Number.isFinite(paidMs) && Date.now() - paidMs <= BUYER_COPY_WINDOW_MS);
    return { enabled: true, delivery: viewOf(row), buyerEmail: row.buyer_email, copyComing };
  } catch (err) {
    logger.error("Gift email state failed", { route: "gift-delivery", error: err });
    return off;
  }
}

/**
 * The giver's copy of the card, sent once per gift. Called by the webhook and
 * the thanks page; never throws (a failed send must not fail either of them).
 */
export async function sendGiftBuyerCopy(sessionId: string): Promise<"sent" | "skipped" | "failed"> {
  if (!resendEnabled()) return "skipped";
  let claimedId: string | null = null;
  try {
    const { row } = await lookup("stripe_session_id", sessionId);
    if (!row || (row.status !== "paid" && row.status !== "redeemed")) return "skipped";
    if (row.buyer_copy_sent_at || !isValidEmail(row.buyer_email)) return "skipped";
    const paidMs = row.paid_at ? Date.parse(row.paid_at) : NaN;
    if (!Number.isFinite(paidMs) || Date.now() - paidMs > BUYER_COPY_WINDOW_MS) return "skipped";

    // Claim first: whichever of the webhook and the thanks page gets here second finds it taken.
    const supabase = createServerClient();
    const { data: claimed, error } = await supabase
      .from("gift_codes")
      .update({ buyer_copy_sent_at: new Date().toISOString() })
      .eq("id", row.id)
      .is("buyer_copy_sent_at", null)
      .select("id");
    if (error) throw new Error(`buyer copy claim failed: ${error.message}`);
    if (!Array.isArray(claimed) || claimed.length === 0) return "skipped";
    claimedId = row.id;

    const mail = buyerCopyEmail({
      code: row.code,
      toName: row.to_name,
      fromName: row.from_name,
      amountCents: row.amount_cents,
      giftPageUrl: giftPageUrl(row),
      printUrl: printUrl(row),
    });
    const id = await resendSend(
      {
        from: BUYER_FROM_HEADER,
        to: [row.buyer_email],
        reply_to: [GIFT_SUPPORT_EMAIL],
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        attachments: [await cardAttachment(row)],
        tags: [{ name: "kind", value: "gift_buyer_copy" }],
      },
      `gift-buyer-copy:${row.id}`,
    );
    await patchRow(row.id, { buyer_copy_email_id: id });
    return "sent";
  } catch (err) {
    logger.error("Gift buyer copy failed", { route: "gift-delivery", error: err });
    if (claimedId) {
      // Hand the claim back so the other path (or a webhook retry) can try again.
      try {
        const supabase = createServerClient();
        await supabase.from("gift_codes").update({ buyer_copy_sent_at: null }).eq("id", claimedId).is("buyer_copy_email_id", null);
      } catch {
        /* logged above */
      }
    }
    return "failed";
  }
}

export type DeliveryResult =
  | { ok: true; delivery: GiftDeliveryView }
  | { ok: false; status: number; error: string; /** what the page should now show, when a failure changed it */ delivery?: GiftDeliveryView };

function fail(status: number, error: string): DeliveryResult {
  return { ok: false, status, error };
}

/** Parse the giver's pick: null = now; otherwise an ISO time 2 minutes to 30 days out. */
export function parseDeliverAt(at: unknown, nowMs: number = Date.now()): { ok: true; at: string | null } | { ok: false; error: string } {
  if (at === null || at === undefined || at === "" || at === "now") return { ok: true, at: null };
  if (typeof at !== "string") return { ok: false, error: "Pick a day and time." };
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return { ok: false, error: "Pick a day and time." };
  if (ms < nowMs + MIN_LEAD_MS) return { ok: false, error: "That time has passed. Pick a later one, or send it now." };
  if (ms > nowMs + MAX_LEAD_MS) return { ok: false, error: "We can schedule up to 30 days ahead. Pick an earlier day." };
  return { ok: true, at: new Date(ms).toISOString() };
}

/** "Email it for me": send now, schedule, move the time, or switch the address. */
export async function deliverGift(sessionId: string, input: { email: unknown; at: unknown; tz: unknown }, nowMs: number = Date.now()): Promise<DeliveryResult> {
  if (!resendEnabled()) return fail(404, "Not found");
  const email = typeof input.email === "string" ? input.email.trim() : "";
  if (!isValidEmail(email)) return fail(400, "That email address doesn't look right.");
  const when = parseDeliverAt(input.at, nowMs);
  if (!when.ok) return fail(400, when.error);
  const tz = validTimeZone(input.tz);

  const { row, available } = await lookup("stripe_session_id", sessionId);
  if (!available || !row) return fail(404, "Not found");
  if (row.status === "redeemed") return fail(409, "This gift has already been opened, so there's nothing left to send.");
  if (row.status !== "paid") return fail(409, "This gift can't be sent right now.");

  const stamp = new Date(nowMs).toISOString();
  const current = viewOf(row, nowMs);
  const pending = current.status === "scheduled" && row.delivery_email_id ? row.delivery_email_id : null;

  // Same address, new time: move the scheduled email. Doesn't use up a send.
  if (pending && when.at && row.recipient_email?.toLowerCase() === email.toLowerCase()) {
    try {
      await resendReschedule(pending, when.at);
    } catch (err) {
      logger.error("Gift delivery reschedule failed", { route: "gift-delivery", error: err });
      return fail(502, "We couldn't move it. Try again in a minute.");
    }
    await patchRow(row.id, { deliver_at: when.at, deliver_tz: tz, delivery_updated_at: stamp });
    await scheduledNote({ ...row, recipient_email: email }, when.at, tz);
    return { ok: true, delivery: viewOf({ ...row, deliver_at: when.at, deliver_tz: tz }, nowMs) };
  }

  const used = row.delivery_sends ?? 0;
  if (used >= GIFT_DELIVERY_MAX_SENDS) {
    return fail(429, "This gift has been emailed as many times as we allow. You can still send it yourself or print it.");
  }

  // A different address (or "send now" instead of the scheduled time): the old email can't be redirected, so cancel it.
  // Once the old one is cancelled the row must say so at once: if the new send then
  // fails, the page must not keep showing a schedule that will never go out.
  let earlier: Row["delivery_status"] = null;
  if (pending) {
    const cancelled = await cancelInResend(pending);
    if (cancelled === "error") return fail(502, "We couldn't change it. Try again in a minute.");
    earlier = cancelled === "already_sent" ? "sent" : "cancelled";
    await patchRow(row.id, { delivery_status: earlier, delivery_updated_at: stamp });
  }
  const failAfterCancel = (status: number, error: string): DeliveryResult => {
    if (!earlier) return fail(status, error);
    const note = earlier === "cancelled" ? " Your earlier scheduled email was cancelled, so nothing is scheduled now." : " Your earlier email had already gone out.";
    return { ok: false, status, error: error + note, delivery: viewOf({ ...row, delivery_status: earlier }, nowMs) };
  };

  // Take a send slot before calling Resend, so two quick taps can't both slip under the cap.
  const supabase = createServerClient();
  const { data: slot, error: slotError } = await supabase
    .from("gift_codes")
    .update({ delivery_sends: used + 1, delivery_updated_at: stamp })
    .eq("id", row.id)
    .eq("delivery_sends", used)
    .select("id");
  if (slotError) throw new Error(`gift delivery slot failed: ${slotError.message}`);
  if (!Array.isArray(slot) || slot.length === 0) return failAfterCancel(409, "Another change is going through. Refresh and try again.");

  let emailId: string;
  try {
    const mail = giftDeliveryEmail({ code: row.code, toName: row.to_name, fromName: row.from_name, message: row.message, siteUrl: SITE_URL });
    const buyer = isValidEmail(row.buyer_email) ? row.buyer_email : null;
    emailId = await resendSend(
      {
        from: giftFromHeader(row.from_name),
        to: [email],
        // Replies reach the giver (Kyle tg 17185); the giver also gets a copy when it goes out.
        reply_to: buyer ? [buyer] : [GIFT_SUPPORT_EMAIL],
        bcc: buyer && buyer.toLowerCase() !== email.toLowerCase() ? [buyer] : undefined,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        scheduled_at: when.at ?? undefined,
        attachments: [await cardAttachment(row)],
        tags: [{ name: "kind", value: "gift_delivery" }],
      },
      // Same try, same key (a timed-out send isn't sent twice); a different address or time gets its own key.
      `gift-deliver:${row.id}:${used + 1}:${createHash("sha256").update(`${email.toLowerCase()}|${when.at ?? "now"}`).digest("hex").slice(0, 12)}`,
    );
  } catch (err) {
    logger.error("Gift delivery send failed", { route: "gift-delivery", error: err });
    // Give the send slot back: a failed send shouldn't count against the giver. A retry
    // reuses the same Idempotency-Key, so if Resend did take the first one it isn't sent twice.
    try {
      await supabase.from("gift_codes").update({ delivery_sends: used }).eq("id", row.id).eq("delivery_sends", used + 1);
    } catch {
      /* logged above */
    }
    // Only blame the address when Resend's refusal is about the recipient.
    const bad = err instanceof ResendError && err.status === 422 && /`to`|\bto\s+field|recipient|email address/i.test(err.message);
    return failAfterCancel(bad ? 400 : 502, bad ? "That email address was turned down. Check it and try again." : "We couldn't send it. Try again in a minute.");
  }

  const next: Partial<Row> & { delivery_updated_at: string } = {
    recipient_email: email,
    deliver_at: when.at ?? stamp,
    deliver_tz: tz,
    delivery_email_id: emailId,
    delivery_status: when.at ? "scheduled" : "sent",
    delivery_updated_at: stamp,
  };
  await patchRow(row.id, next);
  if (when.at) await scheduledNote({ ...row, recipient_email: email }, when.at, tz);
  return { ok: true, delivery: viewOf({ ...row, ...next, delivery_sends: used + 1 }, nowMs) };
}

/** Cancel a scheduled send. Already gone out = say so. */
export async function cancelGiftDelivery(sessionId: string, nowMs: number = Date.now()): Promise<DeliveryResult> {
  if (!resendEnabled()) return fail(404, "Not found");
  const { row, available } = await lookup("stripe_session_id", sessionId);
  if (!available || !row) return fail(404, "Not found");
  const current = viewOf(row, nowMs);
  if (current.status === "sent") return fail(409, "It has already gone out.");
  if (current.status !== "scheduled" || !row.delivery_email_id) return { ok: true, delivery: current };

  const stamp = new Date(nowMs).toISOString();
  const result = await cancelInResend(row.delivery_email_id);
  if (result === "error") return fail(502, "We couldn't cancel it. Try again in a minute.");
  if (result === "already_sent") {
    await patchRow(row.id, { delivery_status: "sent", delivery_updated_at: stamp });
    return fail(409, "It has already gone out.");
  }
  await patchRow(row.id, { delivery_status: "cancelled", delivery_updated_at: stamp });
  return { ok: true, delivery: viewOf({ ...row, delivery_status: "cancelled" }, nowMs) };
}

/** Refund or dispute on a gift: stop a send that hasn't gone out. Never throws. */
export async function cancelGiftDeliveryForRefund(paymentIntent: string): Promise<void> {
  if (!resendEnabled()) return;
  try {
    const { row } = await lookup("stripe_payment_intent", paymentIntent);
    if (!row || row.delivery_status !== "scheduled" || !row.delivery_email_id) return;
    const result = await cancelInResend(row.delivery_email_id);
    const stamp = new Date().toISOString();
    if (result === "cancelled") await patchRow(row.id, { delivery_status: "cancelled", delivery_updated_at: stamp });
    else if (result === "already_sent") await patchRow(row.id, { delivery_status: "sent", delivery_updated_at: stamp });
    else logger.error("Refunded gift: scheduled email NOT cancelled", { route: "gift-delivery", meta: { payment_intent: paymentIntent } });
  } catch (err) {
    logger.error("Refunded gift: cancelling the scheduled email failed", { route: "gift-delivery", meta: { payment_intent: paymentIntent }, error: err });
  }
}

const GONE_OUT = new Set(["sent", "delivered", "delivery_delayed", "opened", "clicked", "bounced", "complained"]);

async function cancelInResend(id: string): Promise<"cancelled" | "already_sent" | "error"> {
  try {
    await resendCancel(id);
    return "cancelled";
  } catch (err) {
    try {
      const state = await resendGet(id);
      if (state.last_event === "canceled" || state.last_event === "cancelled") return "cancelled";
      if (state.last_event && GONE_OUT.has(state.last_event)) return "already_sent";
    } catch {
      /* fall through */
    }
    logger.error("Resend cancel failed", { route: "gift-delivery", error: err });
    return "error";
  }
}

async function scheduledNote(row: Row, at: string, tz: string | null): Promise<void> {
  if (!isValidEmail(row.buyer_email) || !row.recipient_email) return;
  try {
    const mail = scheduledNoteEmail({ toName: row.to_name, recipient: row.recipient_email, deliverAt: at, tz, giftPageUrl: giftPageUrl(row) });
    await resendSend({
      from: BUYER_FROM_HEADER,
      to: [row.buyer_email],
      reply_to: [GIFT_SUPPORT_EMAIL],
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      tags: [{ name: "kind", value: "gift_scheduled_note" }],
    });
  } catch (err) {
    logger.warn("Gift scheduled note failed", { route: "gift-delivery", error: err });
  }
}
