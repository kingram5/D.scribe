"use client";

import { useEffect, useRef, useState } from "react";
import { startTopupCheckout } from "@/lib/start-topup-checkout";
import type { TopupSku } from "@/lib/topups";
import { PLANS, PLAN_99, PLAN_99_TIER, plan99 } from "@/lib/tiers";
import { trackAdCheckoutStart } from "@/lib/ad-events";
import { usePlanPrice, type PlanPrice } from "@/hooks/usePlanPrice";

/** free_limit: a free account has used its one analysis or two quote searches. */
export type InkWallReason = "ink" | "tts" | "tts_locked" | "free_limit";

interface InkUpgradeModalProps {
  onClose: () => void;
  reason?: InkWallReason;
}

// NEXT_PUBLIC_PLAN_99: the only plan on offer is the $99 one.
const ONE = plan99();

const TIERS: { name: string; price: number; ink: number; ttsChars: string; badge?: string; highlight: boolean }[] = ONE ? [
  { name: PLAN_99.name, price: PLAN_99.price, ink: PLAN_99.ink, ttsChars: "60K", highlight: true },
] : [
  { name: "Starter", price: PLANS.starter.price, ink: PLANS.starter.ink, ttsChars: "8K", highlight: false },
  { name: "Pro", price: PLANS.pro.price, ink: PLANS.pro.ink, ttsChars: "20K", badge: "Most Popular", highlight: true },
  { name: "Premium", price: PLANS.premium.price, ink: PLANS.premium.ink, ttsChars: "60K", highlight: false },
];

function getHeader(reason: InkWallReason) {
  if (reason === "tts") return "Monthly voice limit reached";
  if (reason === "tts_locked") return "Voice is a paid feature";
  if (reason === "free_limit") return "You’ve reached the end of the free account";
  // Not "you've run out": the wall also shows with some Ink left, when a step needs more than that.
  return "This step needs more Ink";
}

/** The $99 plan's price: blank for a moment while the live offer loads, never the wrong number. */
function Price({ at }: { at: PlanPrice | null }) {
  if (!at) return <span style={{ visibility: "hidden" }}>{`$${PLAN_99.price}`}</span>;
  return <>{at.regular && <s style={{ fontSize: "0.65em", fontWeight: 500, color: "#78705F", marginRight: 6 }}><span className="sr-only">Regularly </span>{`$${at.regular}`}</s>}{`$${at.price}`}</>;
}

function getSubtitle(reason: InkWallReason) {
  if (reason === "free_limit") return "The free account includes one analysis and two quote searches. A one-time Ink refill or the paid plan opens up the rest. Everything you’ve made is saved.";
  if (ONE) {
    if (reason === "tts") return `Add a one-time voice refill, or move to the ${PLAN_99.name} plan for ${PLAN_99.voiceMinutes} of voice every month.`;
    if (reason === "tts_locked") return `T.H.E.O reading his replies aloud comes with the ${PLAN_99.name} plan. Speaking your own answers always works.`;
    return "Add a one-time Ink refill, or upgrade your plan to keep building.";
  }
  if (reason === "tts") return "Add a one-time voice refill, or move to Premium for more every month.";
  if (reason === "tts_locked") return "T.H.E.O reading his replies aloud is on Pro and Premium. Speaking your own answers works on every plan.";
  return "Add a one-time Ink refill, or upgrade your plan to keep building.";
}

export default function InkUpgradeModal({ onClose, reason = "ink" }: InkUpgradeModalProps) {
  const [loadingTier, setLoadingTier] = useState<string | null>(null);
  const planPrice = usePlanPrice();
  const [topupError, setTopupError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const showTopupWall = reason === "ink" || reason === "tts" || reason === "free_limit";

  // Dialog semantics: focus moves in on open, Escape closes
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);

  // Plan 99: this modal opens for people who may already pay (a Starter or Pro
  // subscriber who ran out). Sending them to checkout would open a SECOND
  // subscription, so switch the one they have and only fall back to checkout
  // when Stripe says there is nothing to switch. Errors are shown, not dropped.
  async function handleChoosePlan99() {
    setLoadingTier(PLAN_99.name);
    setTopupError(null);
    try {
      const body = JSON.stringify({ tier: PLAN_99_TIER });
      const headers = { "Content-Type": "application/json" };
      const sub = await fetch("/api/stripe/subscription", { method: "POST", headers, body });
      const subData = await sub.json().catch(() => ({}));
      if (sub.ok && subData.switched) {
        window.location.reload();
        return;
      }
      if (!subData.needsCheckout) {
        setTopupError(typeof subData.error === "string" ? subData.error : "Could not change plan.");
        setLoadingTier(null);
        return;
      }
      void trackAdCheckoutStart(PLAN_99_TIER);
      const res = await fetch("/api/stripe/checkout", { method: "POST", headers, body });
      const data = await res.json().catch(() => ({}));
      if (data.url) {
        window.location.assign(data.url);
        return;
      }
      setTopupError(typeof data.error === "string" ? data.error : "Couldn't start checkout.");
      setLoadingTier(null);
    } catch {
      setTopupError("Couldn't start checkout.");
      setLoadingTier(null);
    }
  }

  async function handleChoose(tierName: string) {
    if (ONE) return handleChoosePlan99();
    setLoadingTier(tierName);
    setTopupError(null);
    try {
      void trackAdCheckoutStart(tierName.toLowerCase());
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier: tierName.toLowerCase() }),
      });
      const data = await res.json();
      if (data.url) {
        window.location.assign(data.url);
      } else {
        setLoadingTier(null);
      }
    } catch {
      setLoadingTier(null);
    }
  }

  async function handleTopup(sku: TopupSku) {
    setLoadingTier(sku);
    setTopupError(null);
    try {
      await startTopupCheckout(sku);
    } catch (err) {
      setTopupError(err instanceof Error ? err.message : "Couldn't start checkout.");
      setLoadingTier(null);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: "var(--z-modal)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.5)",
        backdropFilter: "blur(4px)",
      }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ink-upgrade-title"
        tabIndex={-1}
        style={{
          background: "#fff",
          borderRadius: 20,
          padding: "32px 28px",
          maxWidth: 580,
          width: "90%",
          boxShadow: "0 24px 80px rgba(0,0,0,0.2)",
          outline: "none",
        }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <div style={{
            width: 48,
            height: 48,
            borderRadius: 12,
            background: "rgba(239,68,68,0.1)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 12,
          }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 9v4" />
              <path d="M12 17h.01" />
              <circle cx="12" cy="12" r="10" />
            </svg>
          </div>
          <h2 id="ink-upgrade-title" style={{
            fontSize: 20,
            fontWeight: 700,
            color: "#191816",
            fontFamily: "var(--font-manrope), sans-serif",
            marginBottom: 6,
          }}>
            {getHeader(reason)}
          </h2>
          <p style={{
            fontSize: 14,
            color: "#7a7369",
            fontFamily: "var(--font-manrope), sans-serif",
            lineHeight: 1.5,
          }}>
            {getSubtitle(reason)}
          </p>
        </div>

        {showTopupWall && (
          <div style={{ display: "flex", gap: 12, marginBottom: 16 }}>
            <button
              type="button"
              disabled={!!loadingTier}
              onClick={() => handleTopup(reason === "tts" ? "voice_pack" : "ink_pack")}
              style={{
                flex: 1,
                border: "2px solid var(--ds-accent-500, #C17A47)",
                borderRadius: 14,
                padding: "20px 16px",
                textAlign: "left",
                background: "rgba(193,122,71,0.06)",
                cursor: loadingTier ? "not-allowed" : "pointer",
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 700, color: "#191816", marginBottom: 6 }}>
                {reason === "tts" ? "Add 30 more minutes" : "Add 200 Ink"}
              </div>
              <div style={{ fontSize: 22, fontWeight: 800, color: "#191816", marginBottom: 6 }}>$20</div>
              <div style={{ fontSize: 12, color: "#7a7369" }}>
                {reason === "tts" ? "One-time voice refill. It never expires." : "One-time Ink refill. It never expires."}
              </div>
              <div style={{ marginTop: 12, fontSize: 13, fontWeight: 600, color: "var(--ds-accent-500, #C17A47)" }}>
                {loadingTier === (reason === "tts" ? "voice_pack" : "ink_pack") ? "Loading..." : "Continue →"}
              </div>
            </button>
            <button
              type="button"
              disabled={!!loadingTier}
              onClick={() => handleChoose(reason === "tts" ? "Premium" : "Pro")}
              style={{
                flex: 1,
                border: "1px solid rgba(0,0,0,0.1)",
                borderRadius: 14,
                padding: "20px 16px",
                textAlign: "left",
                background: "#fff",
                cursor: loadingTier ? "not-allowed" : "pointer",
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 700, color: "#191816", marginBottom: 6 }}>
                {ONE ? `Move to ${PLAN_99.name}` : reason === "tts" ? "Upgrade to Premium" : "Upgrade your plan"}
              </div>
              <div style={{ fontSize: 22, fontWeight: 800, color: "#191816", marginBottom: 6 }}>
                {ONE ? <Price at={planPrice} /> : reason === "tts" ? `$${PLANS.premium.price}` : `$${PLANS.pro.price}`}
                <span style={{ fontSize: 13, fontWeight: 500, color: "#78705F" }}>/mo</span>
              </div>
              <div style={{ fontSize: 12, color: "#7a7369" }}>
                {ONE
                  ? (reason === "tts" ? "80 min of voice every month." : `${PLAN_99.ink.toLocaleString()} Ink every month.`)
                  : reason === "tts" ? "80 min of voice every month." : `${PLANS.pro.ink.toLocaleString()} Ink every month on Pro.`}
              </div>
              <div style={{ marginTop: 12, fontSize: 13, fontWeight: 600, color: "#191816" }}>
                {loadingTier === (ONE ? PLAN_99.name : reason === "tts" ? "premium" : "pro") ? "Loading..." : "Choose plan →"}
              </div>
            </button>
          </div>
        )}
        {topupError && (
          <p style={{ fontSize: 12, color: "#b3462e", margin: "0 0 12px", textAlign: "center" }}>{topupError}</p>
        )}

        <div style={{ display: showTopupWall ? "none" : "flex", gap: 12, marginBottom: 24 }}>
          {TIERS.map(tier => (
            <div
              key={tier.name}
              style={{
                flex: 1,
                border: tier.highlight ? "2px solid var(--ds-accent-500, #C17A47)" : "1px solid rgba(0,0,0,0.1)",
                borderRadius: 14,
                padding: "20px 16px",
                textAlign: "center",
                position: "relative",
                background: tier.highlight ? "rgba(193,122,71,0.03)" : "#fff",
              }}
            >
              {tier.badge && (
                <div style={{
                  position: "absolute",
                  top: -10,
                  left: "50%",
                  transform: "translateX(-50%)",
                  background: "var(--ds-accent-500, #C17A47)",
                  color: "#fff",
                  fontSize: 10,
                  fontWeight: 700,
                  padding: "2px 10px",
                  borderRadius: 20,
                  fontFamily: "var(--font-manrope), sans-serif",
                  letterSpacing: "0.03em",
                  whiteSpace: "nowrap",
                }}>
                  {tier.badge}
                </div>
              )}
              <div style={{
                fontSize: 14,
                fontWeight: 700,
                color: "#191816",
                fontFamily: "var(--font-manrope), sans-serif",
                marginBottom: 4,
              }}>
                {tier.name}
              </div>
              <div style={{
                fontSize: 28,
                fontWeight: 800,
                color: "#191816",
                fontFamily: "var(--font-manrope), sans-serif",
                lineHeight: 1,
                marginBottom: 4,
              }}>
                {ONE ? <Price at={planPrice} /> : `$${tier.price}`}
                <span style={{ fontSize: 13, fontWeight: 500, color: "#78705F" }}>/mo</span>
              </div>
              <div style={{
                fontSize: 12,
                color: "#7a7369",
                fontFamily: "var(--font-geist-mono), monospace",
                marginBottom: 4,
              }}>
                {tier.ink.toLocaleString()} Ink
              </div>
              <div style={{
                fontSize: 11,
                color: "#78705F",
                fontFamily: "var(--font-geist-mono), monospace",
                marginBottom: 16,
              }}>
                {tier.ttsChars} voice chars
              </div>
              <button
                style={{
                  width: "100%",
                  padding: "10px 0",
                  borderRadius: 10,
                  border: "none",
                  background: tier.highlight ? "var(--ds-accent-500, #C17A47)" : "rgba(0,0,0,0.06)",
                  color: tier.highlight ? "#fff" : "#191816",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: loadingTier ? "not-allowed" : "pointer",
                  fontFamily: "var(--font-manrope), sans-serif",
                  transition: "opacity 0.15s",
                  opacity: loadingTier && loadingTier !== tier.name ? 0.5 : 1,
                }}
                disabled={!!loadingTier}
                onClick={() => handleChoose(tier.name)}
              >
                {loadingTier === tier.name ? "Loading..." : `Choose ${tier.name}`}
              </button>
            </div>
          ))}
        </div>

        <a
          href="/pricing"
          style={{
            display: "flex", alignItems: "center", justifyContent: "center", minHeight: 44,
            fontSize: 13, fontWeight: 600, color: "var(--ds-accent-500, #C17A47)", textDecoration: "none",
            fontFamily: "var(--font-manrope), sans-serif",
          }}
        >
          {ONE ? <>See the plan on the pricing page &rarr;</> : <>Compare all plans on the pricing page &rarr;</>}
        </a>
        <button
          onClick={onClose}
          style={{
            width: "100%",
            padding: "10px 0",
            background: "none",
            border: "none",
            fontSize: 13,
            color: "#78705F",
            cursor: "pointer",
            fontFamily: "var(--font-manrope), sans-serif",
          }}
        >
          Maybe later
        </button>
      </div>
    </div>
  );
}
