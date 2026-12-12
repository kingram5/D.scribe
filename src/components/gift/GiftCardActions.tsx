"use client";

import { useState } from "react";

const sans = "var(--font-inter), var(--font-manrope), sans-serif";

const button: React.CSSProperties = {
  fontFamily: sans,
  fontSize: 15,
  fontWeight: 600,
  color: "#F9F7F2",
  background: "rgba(249,247,242,0.06)",
  border: "1px solid rgba(249,247,242,0.18)",
  borderRadius: 999,
  padding: "11px 20px",
  cursor: "pointer",
  textDecoration: "none",
  display: "inline-block",
};

export function GiftCardActions({ code, link, share }: { code: string; link: string; share: string }) {
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  async function copy(what: "code" | "link") {
    try {
      await navigator.clipboard.writeText(what === "code" ? code : link);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  const subject = "A gift for you: D.scribe";
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 24 }}>
      <button type="button" style={button} onClick={() => window.print()}>Print the card</button>
      <a style={button} href={`sms:?&body=${encodeURIComponent(share)}`}>Text it</a>
      <a style={button} href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(share)}`}>Email it</a>
      <button type="button" style={button} onClick={() => copy("code")}>{copied === "code" ? "Copied" : "Copy code"}</button>
      <button type="button" style={button} onClick={() => copy("link")}>{copied === "link" ? "Copied" : "Copy link"}</button>
    </div>
  );
}
