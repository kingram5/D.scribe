"use client";

import { useEffect, useState } from "react";
import { TIER_LABELS, INK_LIMITS, TIER_COLORS } from "@/lib/tiers";
import AddMoreButton from "@/components/ui/AddMoreButton";
import { useFreeChapter } from "@/hooks/useFreeChapter";

interface InkData {
  balance: number;
  lifetime_used: number;
  tier: string;
  topup_ink?: number;
}

interface TtsData {
  tts_chars_used: number;
  tts_limit: number;
  tts_period_start: string;
  tier: string;
  topup_tts_chars?: number;
}

export default function UsageWidget() {
  const [ink, setInk] = useState<InkData | null>(null);
  const [tts, setTts] = useState<TtsData | null>(null);

  useEffect(() => {
    fetch("/api/ink?history=false")
      .then(r => r.json())
      .then(setInk)
      .catch(() => null);

    fetch("/api/ink/usage")
      .then(r => r.json())
      .then(setTts)
      .catch(() => null);
  }, []);

  const { free } = useFreeChapter();
  const tier = ink?.tier ?? "free";
  // A new account is here to make its free chapter, not to buy: nothing is sold
  // until it exists. No free chapter on offer (or unknown) shows the buttons, as before.
  const selling = tier !== "free" || (free !== null && !(free.chapterLeft && !free.hasChapter));
  const tierLabel = TIER_LABELS[tier] ?? tier;
  const tierColor = TIER_COLORS[tier] ?? "#7A7358";

  const ttsUsed = tts?.tts_chars_used ?? 0;
  const ttsLimit = tts?.tts_limit ?? 0;
  const ttsExtra = Number(tts?.topup_tts_chars ?? 0);
  const ttsPct = ttsLimit > 0 ? Math.min(100, (ttsUsed / ttsLimit) * 100) : 0;
  const inkExtra = Number(ink?.topup_ink ?? 0);

  const inkLimit = INK_LIMITS[tier] ?? 10;
  // Ink is reported as REMAINING everywhere, matching the header meter. Showing consumed
  // here while the meter showed the balance put two different numbers under one "Ink" label
  // on the same screen.
  const inkLeft = ink ? Math.max(0, ink.balance) : 0;
  const inkPct = inkLimit > 0 ? Math.min(100, (inkLeft / inkLimit) * 100) : 0;
  // The bar now fills with what's left, so low is the alarming end.
  const inkBarColor = inkPct < 15 ? "#ef4444" : "#3b82f6";

  return (
    <div
      style={{
        background: "rgba(255,255,255,0.95)",
        border: "1px solid rgba(44,36,25,0.08)",
        borderRadius: 16,
        padding: "20px 20px 16px",
        fontFamily: "var(--font-manrope), sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: "#2C2419", letterSpacing: "0.01em" }}>
          Usage
        </span>
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: tierColor,
            background: `${tierColor}18`,
            padding: "3px 10px",
            borderRadius: 20,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
          }}
        >
          {tierLabel}
        </span>
      </div>

      <div style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
          <span style={{ fontSize: 12, color: "#7A7358", fontWeight: 500 }}>Ink left</span>
          <span style={{ fontSize: 12, color: "#7A7358", fontFamily: "var(--font-geist-mono), monospace" }}>
            {ink
              ? (inkLeft >= 100 ? Math.round(inkLeft) : Math.round(inkLeft * 10) / 10).toLocaleString()
              : "—"} / {inkLimit.toLocaleString()}
            {inkExtra > 0 && (
              <span style={{ color: "#C17A47", marginLeft: 6 }}>+ {inkExtra.toLocaleString()} extra</span>
            )}
          </span>
        </div>
        <div style={{ height: 5, background: "rgba(44,36,25,0.08)", borderRadius: 999, overflow: "hidden" }}>
          <div style={{
            height: "100%",
            width: `${inkPct}%`,
            background: inkBarColor,
            borderRadius: 999,
            transition: "width 0.4s ease",
          }} />
        </div>
        {selling && (
          <div style={{ marginTop: 6 }}>
            <AddMoreButton sku="ink_pack" />
          </div>
        )}
        {free?.chapterLeft && (
          <p style={{ margin: "10px 0 0", fontSize: 12.5, lineHeight: 1.5, color: "#2C2419" }}>
            Your first chapter is free{free.minutesLeft > 0 ? `, with ${Math.floor(free.minutesLeft)} minutes of recordings` : ""}. It doesn&rsquo;t use your Ink.
          </p>
        )}
        {selling && ink && inkPct < 15 && (
          <a
            href="/pricing"
            style={{ display: "inline-flex", alignItems: "center", minHeight: 32, fontSize: 12, fontWeight: 600, color: "#A05526", textDecoration: "none" }}
          >
            Running low. Compare plans &rarr;
          </a>
        )}
      </div>

      {tier !== "free" && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
            <span style={{ fontSize: 12, color: "#7A7358", fontWeight: 500 }}>Voice</span>
            <span style={{ fontSize: 12, color: "#7A7358", fontFamily: "var(--font-geist-mono), monospace" }}>
              {ttsUsed.toLocaleString()} / {ttsLimit.toLocaleString()} chars
              {ttsExtra > 0 && (
                <span style={{ color: "#C17A47", marginLeft: 6 }}>+ {ttsExtra.toLocaleString()} extra</span>
              )}
            </span>
          </div>
          <div
            style={{
              height: 5,
              background: "rgba(44,36,25,0.08)",
              borderRadius: 999,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${ttsPct}%`,
                background: ttsPct > 85 ? "#ef4444" : "#B87333",
                borderRadius: 999,
                transition: "width 0.4s ease",
              }}
            />
          </div>
          <div style={{ marginTop: 6 }}>
            <AddMoreButton sku="voice_pack" />
          </div>
        </div>
      )}

      {tier !== "free" ? (
        /* Goes to the plans page, not straight into Stripe: from there you can
           upgrade, switch down, or cancel. Stripe still owns card details. */
        <a
          href="/pricing"
          className="ds-usage-btn"
          style={{
            display: "block",
            width: "100%",
            padding: "8px 0",
            borderRadius: 8,
            border: "1px solid rgba(44,36,25,0.12)",
            background: "transparent",
            fontSize: 12,
            fontWeight: 600,
            color: "#2C2419",
            cursor: "pointer",
            fontFamily: "var(--font-manrope), sans-serif",
            textDecoration: "none",
            textAlign: "center",
          }}
        >
          Manage Plan
        </a>
      ) : null}
      {tier === "free" && selling ? (
        <a
          href="/pricing"
          className="ds-usage-btn"
          style={{
            display: "block",
            width: "100%",
            padding: "8px 0",
            borderRadius: 8,
            border: "none",
            background: "#C17A47",
            fontSize: 12,
            fontWeight: 600,
            color: "#fff",
            cursor: "pointer",
            fontFamily: "var(--font-manrope), sans-serif",
            textDecoration: "none",
            textAlign: "center",
          }}
        >
          Upgrade Plan
        </a>
      ) : null}
    </div>
  );
}
