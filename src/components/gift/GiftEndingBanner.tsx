"use client";

import { useEffect, useState } from "react";

// Last 7 days of a gifted Premium month with no card on file (Kyle 2026-12-16):
// the same message as the reminder emails (src/lib/gift-reminders.ts), with a
// button straight into Billing. Silent on any error or when there is nothing due.

type Ending = { endsOn: string; founding: boolean; line: string };

const sans = "var(--font-inter), var(--font-manrope), sans-serif";
const serif = "var(--font-playfair), var(--font-lora), serif";

export default function GiftEndingBanner() {
  const [ending, setEnding] = useState<Ending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    fetch("/api/gift/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (live && d?.ending) setEnding(d.ending as Ending);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!ending) return null;

  async function openBilling() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/stripe/portal", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || "Couldn't open billing.");
      window.location.href = data.url;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't open billing.");
      setBusy(false);
    }
  }

  return (
    <section
      role="status"
      aria-label="Your gift month is ending"
      style={{
        margin: "0 auto 20px",
        maxWidth: 1100,
        background: "#2C2419",
        color: "#F9F7F2",
        borderRadius: 14,
        padding: "18px 22px",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 16,
        justifyContent: "space-between",
      }}
    >
      <div style={{ flex: "1 1 420px", minWidth: 0 }}>
        <p style={{ fontFamily: serif, fontSize: 19, fontWeight: 700, margin: "0 0 6px" }}>
          Your gift month ends {ending.endsOn}.
        </p>
        <p style={{ fontFamily: sans, fontSize: 14, lineHeight: 1.55, margin: 0, color: "#E8E2D3" }}>{ending.line}</p>
        {error && (
          <p role="alert" style={{ fontFamily: sans, fontSize: 13, margin: "8px 0 0", color: "#F3B8A8" }}>
            {error}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={openBilling}
        disabled={busy}
        style={{
          fontFamily: sans,
          fontSize: 15,
          fontWeight: 700,
          background: "#F9F7F2",
          color: "#2C2419",
          border: "none",
          borderRadius: 10,
          padding: "12px 20px",
          cursor: busy ? "wait" : "pointer",
          whiteSpace: "nowrap",
        }}
      >
        {busy ? "Opening billing…" : ending.founding ? "Keep my Founding price" : "Keep Premium"}
      </button>
    </section>
  );
}
