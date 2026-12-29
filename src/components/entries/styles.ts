import type { CSSProperties } from "react";

export const sans = "var(--font-manrope), sans-serif";
export const serif = "var(--font-lora), serif";
/** The light button beside .nodum-btn; .nodum-btn-ghost is drawn for the dark pages. */
export const quiet: CSSProperties = {
  minHeight: 44, padding: "8px 16px", borderRadius: 9999, border: "1px solid var(--ds-input-border)", background: "var(--ds-card-bg)",
  color: "var(--text-primary)", fontSize: 13.5, fontWeight: 600, fontFamily: sans, cursor: "pointer", whiteSpace: "nowrap",
};
export const field: CSSProperties = {
  width: "100%", boxSizing: "border-box", minHeight: 44, padding: "9px 12px", borderRadius: 8, border: "1px solid var(--ds-input-border)",
  background: "var(--ds-card-bg)", color: "var(--text-primary)", fontSize: 16, fontFamily: sans,
};
export const label: CSSProperties = { display: "block", marginBottom: 5, fontSize: 12.5, fontWeight: 600, color: "var(--text-secondary)", fontFamily: sans };
export const sheet: CSSProperties = { background: "var(--ds-card-bg)", border: "1px solid var(--ds-input-border)", borderRadius: 12 };
export const heading: CSSProperties = { margin: 0, fontFamily: serif, fontStyle: "italic", fontWeight: 400, fontSize: "clamp(26px, 3.2vw, 38px)", lineHeight: 1.1, letterSpacing: "-0.02em", color: "var(--ds-ink)", textWrap: "balance" };
export const body: CSSProperties = { margin: 0, fontFamily: sans, fontSize: 14.5, lineHeight: 1.55, color: "var(--text-secondary)" };
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
