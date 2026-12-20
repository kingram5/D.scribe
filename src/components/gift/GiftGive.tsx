"use client";

// How the giver passes the gift on (BMO 2026-12-20, Kyle tg 17182-17195, mockups
// in projects/dscribe-gift/card-mockups/delivery):
//  1. Email it for me: D.scribe emails the card now or at a day and time they
//     pick (only when email is switched on server-side).
//  2. Send it yourself: phones get the share sheet with the card picture and the
//     message; computers get their own email opened with the message and the
//     picture saved to Downloads.
//  3. Print it: a fold-in-half card on one letter page.
// Plus copy code, copy link, save picture.

import { useEffect, useRef, useState } from "react";
import type { GiftDeliveryView } from "@/lib/gift-delivery";

const serif = "var(--font-playfair), var(--font-lora), serif";
const sans = "var(--font-manrope), var(--font-inter), sans-serif";
const INK = "#2C2419";
const SOFT = "#5C5345";
const COPPER = "#C17A47";
const LINE = "#E6DFD2";

type Props = {
  /** null = the preview-only sample: nothing is sent or saved. */
  sessionId: string | null;
  code: string;
  link: string;
  share: string;
  cardSrc: string;
  printHref: string;
  fileName: string;
  toName: string | null;
  fromName: string | null;
  emailEnabled: boolean;
  buyerEmail: string | null;
  initialDelivery: GiftDeliveryView | null;
};

type Mode = "choose" | "email";

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function ymd(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Christmas morning if it's still ahead, else tomorrow at 9. */
function defaultWhen(now: Date): { day: string; time: string } {
  const xmas = new Date(now.getFullYear(), 11, 25, 7, 0);
  if (xmas.getTime() - now.getTime() > 10 * 60_000) return { day: ymd(xmas), time: "07:00" };
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0);
  return { day: ymd(t), time: "09:00" };
}

function zoneLabel(): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZoneName: "longGeneric" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName");
    if (part?.value) return part.value.replace(/ Time$/, "");
  } catch {
    /* older browsers */
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function whenText(iso: string, tz: string | null): string {
  const opts = (o: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions => (tz ? { ...o, timeZone: tz } : o);
  try {
    const d = new Date(iso);
    const day = new Intl.DateTimeFormat("en-US", opts({ weekday: "short", month: "short", day: "numeric" })).format(d);
    const time = new Intl.DateTimeFormat("en-US", opts({ hour: "numeric", minute: "2-digit" })).format(d);
    return `${day} at ${time}`;
  } catch {
    return new Date(iso).toLocaleString();
  }
}

function scheduleLabel(day: string, time: string): string {
  const d = new Date(`${day}T${time}`);
  if (Number.isNaN(d.getTime())) return "Schedule it";
  if (d.getMonth() === 11 && d.getDate() === 25) return d.getHours() < 12 ? "Schedule for Christmas morning" : "Schedule for Christmas Day";
  return `Schedule for ${new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" }).format(d)}`;
}

const pill: React.CSSProperties = {
  fontFamily: sans,
  fontSize: 15,
  fontWeight: 600,
  color: INK,
  background: "#fff",
  border: `1.5px solid ${LINE}`,
  borderRadius: 14,
  padding: "14px 16px",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  textDecoration: "none",
};

const linkButton: React.CSSProperties = {
  fontFamily: sans,
  fontSize: 16,
  fontWeight: 600,
  color: "#A4612F",
  background: "none",
  border: "none",
  padding: "6px 4px",
  cursor: "pointer",
  textDecoration: "none",
};

function Icon({ kind }: { kind: "mail" | "share" | "print" }) {
  const common = { width: 26, height: 26, viewBox: "0 0 24 24", fill: "none", stroke: COPPER, strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <span aria-hidden style={{ width: 52, height: 52, borderRadius: 14, background: "#F3ECE1", display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "0 0 auto" }}>
      {kind === "mail" && (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="2.5" />
          <path d="m4 7 8 6 8-6" />
        </svg>
      )}
      {kind === "share" && (
        <svg {...common}>
          <path d="M12 3v12" />
          <path d="m7.5 7.5 4.5-4.5 4.5 4.5" />
          <path d="M5 12v6.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V12" />
        </svg>
      )}
      {kind === "print" && (
        <svg {...common}>
          <path d="M7 9V3h10v6" />
          <rect x="3" y="9" width="18" height="8" rx="2" />
          <path d="M7 14h10v7H7z" />
        </svg>
      )}
    </span>
  );
}

function Option({ kind, title, body, onClick, primary }: { kind: "mail" | "share" | "print"; title: string; body: string; onClick: () => void; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: "flex",
        gap: 16,
        alignItems: "flex-start",
        width: "100%",
        textAlign: "left",
        background: "#fff",
        border: `1.5px solid ${primary ? COPPER : LINE}`,
        boxShadow: primary ? "0 0 0 4px rgba(193,122,71,0.12)" : "none",
        borderRadius: 18,
        padding: "18px 18px",
        cursor: "pointer",
        color: INK,
      }}
    >
      <Icon kind={kind} />
      <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ fontFamily: sans, fontSize: 18, fontWeight: 700 }}>{title}</span>
        <span style={{ fontFamily: sans, fontSize: 15, lineHeight: 1.5, color: SOFT }}>{body}</span>
      </span>
    </button>
  );
}

export function GiftGive(props: Props) {
  const { sessionId, code, link, share, cardSrc, printHref, fileName, toName, fromName, emailEnabled, buyerEmail } = props;
  const sample = sessionId === null;
  const [mode, setMode] = useState<Mode>("choose");
  const [delivery, setDelivery] = useState<GiftDeliveryView | null>(props.initialDelivery);
  const [toast, setToast] = useState<string | null>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const fileRef = useRef<File | null>(null);
  // Times with no saved zone are shown in the browser's own zone, so only after the page loads.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const when = (iso: string, tz: string | null) => (tz || mounted ? whenText(iso, tz) : "");

  // Fetch the card picture as soon as the page opens: a share started inside the
  // tap must not wait on the network, or iPhones refuse it.
  useEffect(() => {
    let live = true;
    fetch(cardSrc)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (live && b) fileRef.current = new File([b], fileName, { type: "image/png" });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [cardSrc, fileName]);

  // Opening the email form from lower down the page: bring its top into view.
  useEffect(() => {
    if (mode === "email") document.getElementById("give")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [mode]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  const downloadHref = `${cardSrc}&download=1`;
  const name = toName || "them";
  const subject = "A gift for you: D.scribe";

  function savePicture() {
    const a = document.createElement("a");
    a.href = downloadHref;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function emailYourself() {
    savePicture();
    setTimeout(() => {
      window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(share)}`;
    }, 400);
    setToast("Your email opened with the message. The card picture is in Downloads: drag it in.");
  }

  async function sendYourself() {
    const phone = window.matchMedia("(pointer: coarse)").matches;
    if (phone) {
      const file = fileRef.current;
      try {
        if (file && navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], text: share, title: subject });
          return;
        }
        if (navigator.share) {
          await navigator.share({ text: share, title: subject });
          return;
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return; // they closed the share sheet
      }
    }
    emailYourself();
  }

  function printIt() {
    window.open(printHref, "_blank", "noopener");
  }

  async function copy(what: "code" | "link") {
    try {
      await navigator.clipboard.writeText(what === "code" ? code : link);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setToast(what === "code" ? `Your code: ${code}` : link);
    }
  }

  async function cancelSend() {
    if (sample) {
      setDelivery((d) => (d ? { ...d, status: "cancelled" } : d));
      setToast("Sample only: nothing was scheduled.");
      return;
    }
    const res = await fetch("/api/gift/deliver", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: sessionId, action: "cancel" }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => ({}))) as { delivery?: GiftDeliveryView; error?: string } | undefined;
    if (res?.ok && data?.delivery) {
      setDelivery(data.delivery);
      setToast("Cancelled. Nothing will be sent.");
    } else {
      setToast(data?.error ?? "We couldn't cancel it. Try again in a minute.");
      if (res?.status === 409) setDelivery((d) => (d ? { ...d, status: "sent" } : d));
    }
  }

  const card = (
    // eslint-disable-next-line @next/next/no-img-element -- a private, per-gift picture; next/image would cache it publicly
    <img
      src={cardSrc}
      alt={toName ? `The gift card for ${toName}` : "Your gift card"}
      width={1200}
      height={1500}
      style={{ display: "block", width: "100%", maxWidth: 400, height: "auto", margin: "0 auto", borderRadius: 16, boxShadow: "0 18px 50px rgba(44,36,25,0.28)", background: "#2e2013" }}
    />
  );

  const links = (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 18, marginTop: 22 }}>
      <button type="button" style={linkButton} onClick={() => copy("code")}>{copied === "code" ? "Copied" : "Copy code"}</button>
      <button type="button" style={linkButton} onClick={() => copy("link")}>{copied === "link" ? "Copied" : "Copy link"}</button>
      <a style={linkButton} href={downloadHref} download={fileName}>Save picture</a>
    </div>
  );

  const toastEl = toast && (
    <div
      role="status"
      style={{ position: "fixed", left: 16, right: 16, bottom: 20, margin: "0 auto", maxWidth: 520, background: INK, color: "#F9F7F2", fontFamily: sans, fontSize: 15, lineHeight: 1.5, padding: "14px 18px", borderRadius: 14, boxShadow: "0 10px 30px rgba(0,0,0,0.3)", zIndex: 50 }}
    >
      {toast}
    </div>
  );

  if (mode === "email") {
    return (
      <>
        <EmailForm
          sessionId={sessionId}
          code={code}
          cardSrc={cardSrc}
          toName={toName}
          fromName={fromName}
          buyerEmail={buyerEmail}
          current={delivery}
          onBack={() => setMode("choose")}
          onState={setDelivery}
          onDone={(d, note) => {
            setDelivery(d);
            setMode("choose");
            if (note) setToast(note);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
        {toastEl}
      </>
    );
  }

  const active = delivery && (delivery.status === "scheduled" || delivery.status === "sent");

  return (
    <div id="give">
      {active && delivery && (
        <div style={{ margin: "24px 0 0", background: "#EAF3EA", border: "1.5px solid #A9CBA9", borderRadius: 18, padding: "18px 20px", fontFamily: sans, color: INK }}>
          <div style={{ fontSize: 18, fontWeight: 700, color: "#2E6B45" }}>✓ {delivery.status === "scheduled" ? "Scheduled" : "Sent"}</div>
          <div style={{ fontSize: 16, lineHeight: 1.55, marginTop: 6 }}>
            {delivery.status === "scheduled" && delivery.deliverAt ? (
              <>
                {toName || "They"} {toName ? "gets" : "get"} it <strong>{when(delivery.deliverAt, delivery.tz)}</strong> (your time) at {delivery.recipient}
              </>
            ) : (
              <>Emailed to {delivery.recipient}{delivery.deliverAt ? ` on ${when(delivery.deliverAt, delivery.tz)}` : ""}.</>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "center" }}>
            {delivery.status === "scheduled" ? (
              <>
                <button type="button" style={{ ...linkButton, paddingLeft: 0 }} onClick={() => setMode("email")}>Change</button>
                <span style={{ color: SOFT }}>·</span>
                <button type="button" style={linkButton} onClick={cancelSend}>Cancel</button>
              </>
            ) : (
              delivery.sendsLeft > 0 && (
                <button type="button" style={{ ...linkButton, paddingLeft: 0 }} onClick={() => setMode("email")}>Send it to another address</button>
              )
            )}
          </div>
        </div>
      )}

      <div style={{ marginTop: 28 }}>{card}</div>

      {active ? (
        <>
          <h2 style={{ fontFamily: serif, fontWeight: 400, fontSize: 26, margin: "32px 0 14px" }}>Want to give it another way too?</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <button type="button" style={pill} onClick={sendYourself}>Send it yourself</button>
            <button type="button" style={pill} onClick={printIt}>Print it</button>
          </div>
        </>
      ) : (
        <>
          <h2 style={{ fontFamily: serif, fontWeight: 400, fontSize: 28, margin: "36px 0 16px" }}>How do you want to give it?</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {emailEnabled && (
              <Option
                kind="mail"
                primary
                title="Email it for me"
                body={`We email ${name} the card and a Redeem button. Send now, or pick a day and time, like Christmas morning.`}
                onClick={() => setMode("email")}
              />
            )}
            <Option kind="share" title="Send it yourself" body="Text, WhatsApp, or your own email. The card picture and redeem link go with it." onClick={sendYourself} />
            <Option kind="print" title="Print it" body="A fold-in-half card to put under the tree." onClick={printIt} />
          </div>
        </>
      )}

      {links}
      {toastEl}
    </div>
  );
}

function EmailForm(props: {
  sessionId: string | null;
  code: string;
  cardSrc: string;
  toName: string | null;
  fromName: string | null;
  buyerEmail: string | null;
  current: GiftDeliveryView | null;
  onBack: () => void;
  /** A failed change can still change what's set up (the old schedule cancelled): keep the page honest. */
  onState: (d: GiftDeliveryView) => void;
  onDone: (d: GiftDeliveryView, note: string | null) => void;
}) {
  const { sessionId, code, cardSrc, toName, fromName, buyerEmail, current, onBack, onState, onDone } = props;
  const [email, setEmail] = useState(current?.status === "scheduled" ? current.recipient ?? "" : "");
  const [later, setLater] = useState(true);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [limits, setLimits] = useState<{ min: string; max: string }>({ min: "", max: "" });
  const [zone, setZone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Dates depend on the giver's clock and time zone, so they're set after the page loads.
  useEffect(() => {
    const now = new Date();
    const pick = current?.status === "scheduled" && current.deliverAt ? new Date(current.deliverAt) : null;
    const d = pick ? { day: ymd(pick), time: `${pad(pick.getHours())}:${pad(pick.getMinutes())}` } : defaultWhen(now);
    setDay(d.day);
    setTime(d.time);
    setLimits({ min: ymd(now), max: ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 29)) });
    setZone(zoneLabel());
    // Set once when the form opens: a later state change must not wipe what the giver typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label = later ? scheduleLabel(day, time) : `Send it to ${toName || "them"} now`;
  const field: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    fontFamily: sans,
    fontSize: 17,
    color: INK,
    background: "#fff",
    border: `1.5px solid ${LINE}`,
    borderRadius: 14,
    padding: "14px 16px",
  };
  const labelStyle: React.CSSProperties = { fontFamily: sans, fontSize: 15, fontWeight: 700, color: INK, display: "block", margin: "22px 0 8px" };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    let at: string | null = null;
    if (later) {
      const d = new Date(`${day}T${time}`);
      if (!day || !time || Number.isNaN(d.getTime())) return setError("Pick a day and time.");
      if (d.getTime() < Date.now() + 2 * 60_000) return setError("That time has passed. Pick a later one, or send it now.");
      at = d.toISOString();
    }
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

    if (sessionId === null) {
      onDone(
        { status: at ? "scheduled" : "sent", recipient: email, deliverAt: at ?? new Date().toISOString(), tz, sendsLeft: 2 },
        "Sample only: nothing was sent.",
      );
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/gift/deliver", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: sessionId, action: "send", email: email.trim(), at, tz }),
      });
      const data = (await res.json().catch(() => ({}))) as { delivery?: GiftDeliveryView | null; error?: string };
      if (!res.ok || !data.delivery) {
        if (data.delivery) onState(data.delivery);
        setError(data.error ?? "Something went wrong. Try again in a minute.");
        return;
      }
      onDone(data.delivery, at ? null : `Sent to ${email.trim()}.`);
    } catch {
      setError("We couldn't reach D.scribe. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const toggle = (on: boolean): React.CSSProperties => ({
    flex: 1,
    fontFamily: sans,
    fontSize: 16,
    fontWeight: 600,
    padding: "14px 10px",
    border: "none",
    cursor: "pointer",
    background: on ? INK : "#fff",
    color: on ? "#F9F7F2" : SOFT,
  });

  return (
    <form id="give" onSubmit={submit} style={{ marginTop: 20 }}>
      <button type="button" onClick={onBack} style={{ ...linkButton, paddingLeft: 0 }}>‹ Back</button>
      <h2 style={{ fontFamily: serif, fontWeight: 400, fontSize: 32, margin: "10px 0 18px" }}>{toName ? `Email it to ${toName}` : "Email the card"}</h2>

      <div style={{ display: "flex", gap: 14, alignItems: "center", background: "#F3EEE6", borderRadius: 16, padding: 14 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- same private picture as above */}
        <img src={cardSrc} alt="" width={64} height={80} style={{ width: 64, height: 80, objectFit: "cover", borderRadius: 8 }} />
        <div style={{ fontFamily: sans, fontSize: 15, lineHeight: 1.5, color: SOFT }}>
          <div style={{ color: INK, fontWeight: 700 }}>{toName ? `The Stories of ${toName}` : "The Stories of You"}</div>
          {fromName && <div>From {fromName}</div>}
          <div>Code {code}</div>
        </div>
      </div>

      <label htmlFor="gift-to-email" style={labelStyle}>{toName ? `${toName}\u2019s email` : "Their email"}</label>
      <input
        id="gift-to-email"
        type="email"
        required
        autoComplete="off"
        inputMode="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        maxLength={320}
        style={field}
        placeholder="name@example.com"
      />

      <span style={labelStyle}>When should it arrive?</span>
      <div role="radiogroup" style={{ display: "flex", border: `1.5px solid ${LINE}`, borderRadius: 14, overflow: "hidden" }}>
        <button type="button" role="radio" aria-checked={!later} style={toggle(!later)} onClick={() => setLater(false)}>Right now</button>
        <button type="button" role="radio" aria-checked={later} style={toggle(later)} onClick={() => setLater(true)}>Pick a day and time</button>
      </div>

      {later && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: 12, marginTop: 12 }}>
            <label style={{ ...field, padding: "10px 14px" }}>
              <span style={{ display: "block", fontSize: 12, letterSpacing: "0.1em", color: SOFT }}>DAY</span>
              <input type="date" required value={day} min={limits.min} max={limits.max} onChange={(e) => setDay(e.target.value)} style={{ border: "none", fontFamily: sans, fontSize: 17, color: INK, width: "100%", background: "transparent", padding: 0 }} />
            </label>
            <label style={{ ...field, padding: "10px 14px" }}>
              <span style={{ display: "block", fontSize: 12, letterSpacing: "0.1em", color: SOFT }}>TIME</span>
              <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} style={{ border: "none", fontFamily: sans, fontSize: 17, color: INK, width: "100%", background: "transparent", padding: 0 }} />
            </label>
          </div>
          <p style={{ fontFamily: sans, fontSize: 14, color: SOFT, margin: "8px 0 0" }}>Your time{zone ? ` (${zone})` : ""}. Up to 30 days ahead.</p>
        </>
      )}

      {error && (
        <p role="alert" style={{ fontFamily: sans, fontSize: 15, color: "#A33A2B", margin: "16px 0 0" }}>{error}</p>
      )}

      <button
        type="submit"
        disabled={busy}
        style={{ marginTop: 26, width: "100%", fontFamily: sans, fontSize: 18, fontWeight: 700, color: "#fff", background: COPPER, border: "none", borderRadius: 999, padding: "17px 20px", cursor: busy ? "wait" : "pointer", opacity: busy ? 0.7 : 1 }}
      >
        {busy ? "One moment\u2026" : label}
      </button>
      <p style={{ fontFamily: sans, fontSize: 14, lineHeight: 1.55, color: SOFT, textAlign: "center", margin: "14px 0 0" }}>
        {buyerEmail ? "We\u2019ll email you a copy when it goes out. " : ""}
        {later ? "You can change or cancel it until then." : ""}
      </p>
    </form>
  );
}
