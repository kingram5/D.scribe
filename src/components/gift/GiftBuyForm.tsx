"use client";

import { useState } from "react";
import { DEFAULT_GIFT_MESSAGE, GIFT_MESSAGE_MAX, GIFT_NAME_MAX } from "@/lib/gift-rules";
import { startGiftCheckoutAdEvent } from "@/lib/upgrade-ad";

const sans = "var(--font-inter), var(--font-manrope), sans-serif";

const field: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  fontFamily: sans,
  fontSize: 16,
  color: "#F9F7F2",
  background: "rgba(249,247,242,0.05)",
  border: "1px solid rgba(249,247,242,0.45)",
  borderRadius: 10,
  padding: "12px 14px",
  marginTop: 6,
};

const label: React.CSSProperties = { fontFamily: sans, fontSize: 14, color: "#C8C0B4", display: "block", marginBottom: 16 };

export function GiftBuyForm({ price }: { price: string }) {
  const [toName, setToName] = useState("");
  const [fromName, setFromName] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function buy(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    // Checkout-start ad event, in parallel with the session fetch; awaited (capped
    // at ~1 s, zero without consent) just before the redirect so it isn't cut off.
    const ad = startGiftCheckoutAdEvent();
    try {
      const res = await fetch("/api/gift/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to_name: toName, from_name: fromName, message }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.url) {
        await ad;
        window.location.assign(data.url);
        return;
      }
      setError(typeof data.error === "string" ? data.error : "Couldn't start checkout. Please try again.");
    } catch {
      setError("Couldn't reach checkout. Check your connection and try again.");
    }
    setBusy(false);
  }

  // Same button twice: right under the price, and again after the optional fields.
  const buyButton = (
    <button
      type="submit"
      disabled={busy}
      style={{
        display: "block",
        width: "100%",
        fontFamily: sans,
        fontSize: 16,
        fontWeight: 600,
        color: "#1E1810",
        background: busy ? "#A8693D" : "#C17A47",
        border: "none",
        borderRadius: 999,
        padding: "14px 28px",
        cursor: busy ? "default" : "pointer",
      }}
    >
      {busy ? "Opening checkout…" : `Gift it for ${price}`}
    </button>
  );
  const errorLine = error && (
    <p role="alert" style={{ fontFamily: sans, fontSize: 14, color: "#E8A07A", margin: "0 0 12px" }}>{error}</p>
  );

  return (
    <form onSubmit={buy}>
      {errorLine}
      {buyButton}
      <p style={{ fontFamily: sans, fontSize: 14, lineHeight: 1.5, color: "#C8C0B4", margin: "10px 0 0", textAlign: "center" }}>
        If they haven&apos;t redeemed it, we refund your {price} in full. Secure checkout by Stripe, no account needed.
      </p>
      <details style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid rgba(249,247,242,0.1)" }}>
        <summary style={{ fontFamily: sans, fontSize: 15, lineHeight: 1.5, color: "#C17A47", cursor: "pointer", padding: "4px 0" }}>
          Add their name and a note (optional)
          <span style={{ display: "block", fontSize: 13, color: "#C8C0B4", marginTop: 4 }}>Your card is ready without typing anything.</span>
        </summary>
        <div style={{ marginTop: 18 }}>
          <label style={label}>
            Who is it for?
            <input style={field} value={toName} maxLength={GIFT_NAME_MAX} onChange={(e) => setToName(e.target.value)} placeholder="e.g. Dad, Grandma June" autoComplete="off" />
          </label>
          <label style={label}>
            From
            <input style={field} value={fromName} maxLength={GIFT_NAME_MAX} onChange={(e) => setFromName(e.target.value)} placeholder="Your name" autoComplete="name" />
          </label>
          <label style={label}>
            A note for the card
            <textarea
              style={{ ...field, minHeight: 96, resize: "vertical" }}
              value={message}
              maxLength={GIFT_MESSAGE_MAX}
              onChange={(e) => setMessage(e.target.value)}
            />
            <span style={{ display: "block", fontSize: 13, lineHeight: 1.5, color: "#8F8677", marginTop: 6 }}>
              Leave it blank and the card reads: “{DEFAULT_GIFT_MESSAGE}”
            </span>
          </label>
          {errorLine}
          {buyButton}
        </div>
      </details>
    </form>
  );
}
