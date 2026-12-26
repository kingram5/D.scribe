"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeGiftCode, formatGiftCode, GIFT_PRICE_CENTS } from "@/lib/gift-rules";
import { FOUNDING_MONTHLY } from "@/lib/founding-offer";

const sans = "var(--font-inter), var(--font-manrope), sans-serif";
const serif = "var(--font-playfair), var(--font-lora), serif";

const primary: React.CSSProperties = {
  fontFamily: sans,
  fontSize: 16,
  fontWeight: 600,
  color: "#2C2419",
  background: "#C17A47",
  border: "none",
  borderRadius: 999,
  padding: "14px 28px",
  cursor: "pointer",
  textDecoration: "none",
  display: "inline-block",
};

type Done = { kind: "trial" | "extended" | "credit"; premiumUntil: string | null; already: boolean; founding: boolean };

const longDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : null;

/** What the gift did, in plain words (src/lib/gift-redeem.ts decides the kind). */
function doneText(done: Done): string {
  const until = longDate(done.premiumUntil);
  // Founding (Kyle 2026-12-16): the trial renews at the Founding price once a card is added.
  const keep = done.founding
    ? ` Add a card under Billing in your settings before then and you keep the Founding price: $${FOUNDING_MONTHLY} a month for as long as you stay. No card and you drop to free, and the Founding price may be gone by the time you come back.`
    : " To keep going after that, add a card under Billing in your settings before then.";
  if (done.kind === "credit") {
    return `You already have a plan, so the gift is a $${GIFT_PRICE_CENTS / 100} credit on your account, taken off your next bill.`;
  }
  if (done.kind === "extended") {
    return `Your Premium now runs until ${until ?? "30 days from your last gift"}. No card needed until then.${done.founding ? keep : ""}`;
  }
  return `You're on D.scribe Premium until ${until ?? "30 days from today"}. No card is on file, so nothing will charge you.${keep}`;
}

/**
 * autoClaim = they pressed "Open your gift", signed in, and came straight back
 * (claim=1 in the link): finish the job instead of asking for the same tap
 * twice. Claiming is idempotent on the server; any failure falls back to the button.
 */
export function RedeemForm({ initialCode, signedIn, email, autoClaim = false }: { initialCode: string; signedIn: boolean; email: string | null; autoClaim?: boolean }) {
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(autoClaim);
  const autoStarted = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const normalized = normalizeGiftCode(code);
  const back = `/redeem${normalized ? `?code=${formatGiftCode(normalized)}&claim=1` : ""}`;
  const loginHref = `/login?next=${encodeURIComponent(back)}`;

  const redeem = useCallback(async (giftCode: string, signInHref: string) => {
    try {
      const res = await fetch("/api/gift/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: giftCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        window.location.assign(signInHref);
        return;
      }
      if (data.ok) {
        const kind = data.kind === "credit" || data.kind === "extended" ? data.kind : "trial";
        setDone({
          kind,
          premiumUntil: typeof data.premium_until === "string" ? data.premium_until : null,
          already: Boolean(data.already),
          founding: data.founding === true,
        });
      } else {
        setError(typeof data.error === "string" ? data.error : "Couldn't redeem that code. Please try again.");
      }
    } catch {
      setError("Couldn't reach D.scribe. Check your connection and try again.");
    }
    setBusy(false);
  }, []);

  function claim(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!normalized) {
      setError("That doesn't look like a gift code. It's 12 letters and numbers, like ABCD-1234-EFGH.");
      return;
    }
    setBusy(true);
    setError(null);
    void redeem(normalized, loginHref);
  }

  useEffect(() => {
    if (!autoClaim || !normalized || autoStarted.current) return;
    autoStarted.current = true;
    // Drop claim=1 so a reload or a shared link never claims by itself.
    window.history.replaceState(null, "", `/redeem?code=${formatGiftCode(normalized)}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state only changes after the request comes back
    void redeem(normalized, loginHref);
  }, [autoClaim, normalized, loginHref, redeem]);

  if (done) {
    return (
      <div style={{ marginTop: 36, border: "1px solid rgba(249,247,242,0.12)", borderRadius: 14, padding: "24px 24px", background: "rgba(249,247,242,0.04)" }}>
        <p style={{ fontFamily: serif, fontSize: 24, margin: 0 }}>{done.already ? "This gift is already on your account." : "It's yours."}</p>
        <p style={{ fontFamily: sans, fontSize: 15, lineHeight: 1.6, color: "#C8C0B4", marginTop: 10 }}>
          {doneText(done)} Start a book and talk it through: D.scribe does the writing.
        </p>
        {/* Plain links on purpose (src/lib/gift-privacy.ts): a full load brings the page tags back. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/dashboard" style={{ ...primary, marginTop: 16 }}>Start my book</a>
      </div>
    );
  }

  // The cookie banner covers the lower part of a phone screen: with the code already in the link, the button comes first.
  const linkHasCode = Boolean(normalizeGiftCode(initialCode));
  const codeBox = (
    <label style={{ fontFamily: sans, fontSize: 14, color: "#C8C0B4", display: "block" }}>
        Gift code
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="ABCD-1234-EFGH"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          style={{
            width: "100%",
            boxSizing: "border-box",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            fontSize: 22,
            letterSpacing: "0.08em",
            color: "#F9F7F2",
            background: "rgba(249,247,242,0.05)",
            border: "1px solid rgba(249,247,242,0.15)",
            borderRadius: 10,
            padding: "12px 14px",
            marginTop: 6,
          }}
        />
      </label>
  );
  const action = (
    <div style={{ marginTop: linkHasCode ? 0 : 20 }}>
        {signedIn ? (
          <>
            <button type="submit" disabled={busy} style={{ ...primary, opacity: busy ? 0.7 : 1 }}>
              {busy ? "Opening your gift…" : "Open my gift"}
            </button>
            {email && <p style={{ fontFamily: sans, fontSize: 13, color: "#8F8677", marginTop: 12 }}>Signed in as {email}.</p>}
          </>
        ) : (
          <>
            <a href={loginHref} style={primary}>Open your gift</a>
            <p style={{ fontFamily: sans, fontSize: 13, lineHeight: 1.6, color: "#8F8677", marginTop: 12 }}>
              Next, type your email and we&apos;ll send you a sign-in link. No password, no card. Your gift starts once you&apos;re signed in.
            </p>
          </>
        )}
      </div>
  );

  return (
    <form onSubmit={claim} style={{ marginTop: linkHasCode ? 22 : 36 }}>
      {error && <p role="alert" style={{ fontFamily: sans, fontSize: 14, color: "#E8A07A", margin: "0 0 14px" }}>{error}</p>}
      {linkHasCode ? <>{action}<div style={{ marginTop: 28 }}>{codeBox}</div></> : <>{codeBox}{action}</>}
    </form>
  );
}
