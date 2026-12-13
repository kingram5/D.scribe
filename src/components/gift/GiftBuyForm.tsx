"use client";

import { useState } from "react";
import { GIFT_MESSAGE_MAX, GIFT_NAME_MAX } from "@/lib/gift-rules";
import { startGiftCheckoutAdEvent } from "@/lib/upgrade-ad";

const sans = "var(--font-inter), var(--font-manrope), sans-serif";

const field: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  fontFamily: sans,
  fontSize: 16,
  color: "#F9F7F2",
  background: "rgba(249,247,242,0.05)",
  border: "1px solid rgba(249,247,242,0.15)",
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

  return (
    <form onSubmit={buy}>
      <label style={label}>
        Who is it for? <span style={{ color: "#8F8677" }}>(optional)</span>
        <input style={field} value={toName} maxLength={GIFT_NAME_MAX} onChange={(e) => setToName(e.target.value)} placeholder="Mom" autoComplete="off" />
      </label>
      <label style={label}>
        From <span style={{ color: "#8F8677" }}>(optional)</span>
        <input style={field} value={fromName} maxLength={GIFT_NAME_MAX} onChange={(e) => setFromName(e.target.value)} placeholder="Your name" autoComplete="name" />
      </label>
      <label style={label}>
        A note for the card <span style={{ color: "#8F8677" }}>(optional)</span>
        <textarea
          style={{ ...field, minHeight: 96, resize: "vertical" }}
          value={message}
          maxLength={GIFT_MESSAGE_MAX}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="You've told these stories for years. Time to write them down."
        />
      </label>
      {error && (
        <p role="alert" style={{ fontFamily: sans, fontSize: 14, color: "#E8A07A", margin: "0 0 12px" }}>{error}</p>
      )}
      <button
        type="submit"
        disabled={busy}
        style={{
          fontFamily: sans,
          fontSize: 16,
          fontWeight: 600,
          color: "#2C2419",
          background: busy ? "#A8693D" : "#C17A47",
          border: "none",
          borderRadius: 999,
          padding: "14px 28px",
          cursor: busy ? "default" : "pointer",
        }}
      >
        {busy ? "Opening checkout…" : `Buy the gift: ${price}`}
      </button>
    </form>
  );
}
