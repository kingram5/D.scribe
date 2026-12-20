// Resend, the one email sender for D.scribe's own mail (BMO 2026-12-20).
// Plain fetch against the REST API, no SDK. d-scribe.app is a verified Resend
// domain; the key lives in Vercel as RESEND_API_KEY. With no key set nothing is
// ever sent and every caller treats email as switched off.
//
// Notes from Resend's docs (2026-12-20):
// - scheduled_at may be at most 30 days ahead.
// - A scheduled email's time can be changed (PATCH); its recipients can't, so a
//   new address means cancel + a fresh send. A cancelled email can't be revived.
// - Idempotency-Key only dedupes for 24 hours: callers keep their own record.

const API = "https://api.resend.com";
const TIMEOUT_MS = 15_000;

export const RESEND_MAX_SCHEDULE_MS = 30 * 86_400_000;

export function resendEnabled(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export class ResendError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
    this.name = "ResendError";
  }
}

export type ResendAttachment = {
  filename: string;
  /** Base64. */
  content: string;
  /** Set to show the file inline: <img src="cid:..."> in the HTML. */
  content_id?: string;
  content_type?: string;
};

export type ResendEmail = {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
  reply_to?: string[];
  bcc?: string[];
  /** ISO 8601, at most 30 days ahead. */
  scheduled_at?: string;
  attachments?: ResendAttachment[];
  tags?: Array<{ name: string; value: string }>;
};

async function call<T>(path: string, init: { method: string; body?: unknown; idempotencyKey?: string }): Promise<T> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) throw new ResendError("RESEND_API_KEY is not set", 0, "no_key");
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey.slice(0, 256);
  const res = await fetch(`${API}${path}`, {
    method: init.method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = typeof data.message === "string" ? data.message : `HTTP ${res.status}`;
    const code = typeof data.name === "string" ? data.name : null;
    throw new ResendError(`Resend ${init.method} ${path} failed: ${msg}`, res.status, code);
  }
  return data as T;
}

/** Send (or schedule) one email. Returns Resend's email id. */
export async function resendSend(email: ResendEmail, idempotencyKey?: string): Promise<string> {
  const data = await call<{ id?: string }>("/emails", { method: "POST", body: email, idempotencyKey });
  if (!data.id) throw new ResendError("Resend returned no email id", 200, null);
  return data.id;
}

/** Move a scheduled email to a new time. */
export async function resendReschedule(id: string, scheduledAt: string): Promise<void> {
  await call(`/emails/${encodeURIComponent(id)}`, { method: "PATCH", body: { scheduled_at: scheduledAt } });
}

/** Cancel a scheduled email (it can't be rescheduled afterwards). */
export async function resendCancel(id: string): Promise<void> {
  await call(`/emails/${encodeURIComponent(id)}/cancel`, { method: "POST" });
}

/** An email's latest state, e.g. last_event "scheduled", "sent", "delivered", "canceled". */
export async function resendGet(id: string): Promise<{ last_event: string | null; scheduled_at: string | null }> {
  const data = await call<{ last_event?: string; scheduled_at?: string | null }>(`/emails/${encodeURIComponent(id)}`, { method: "GET" });
  return { last_event: data.last_event ?? null, scheduled_at: data.scheduled_at ?? null };
}
