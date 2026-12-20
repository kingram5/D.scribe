"use client";

// The fold-in-half card on one letter page, landscape (Kyle tg 17185, mockup
// card-mockups/delivery/4-print.png): left half = the back (bookplate with the
// message, code and QR, plus how it works), right half = the front cover.
// Both halves are pictures drawn by the card renderer, so the dark cover and
// the gold print the same in every browser. Opens the print dialog once both
// pictures have loaded; the button prints again.

import { useEffect, useRef, useState } from "react";

const sans = "var(--font-manrope), var(--font-inter), sans-serif";
const serif = "var(--font-playfair), var(--font-lora), serif";

export function GiftPrintSheet({ coverSrc, plateSrc, toName }: { coverSrc: string; plateSrc: string; toName: string | null }) {
  const [ready, setReady] = useState<{ plate: boolean; cover: boolean }>({ plate: false, cover: false });
  const loaded = (ready.plate ? 1 : 0) + (ready.cover ? 1 : 0);
  const printed = useRef(false);
  const plateRef = useRef<HTMLImageElement>(null);
  const coverRef = useRef<HTMLImageElement>(null);

  // A picture can finish loading before the page wakes up, so its load event is missed: check once on mount.
  useEffect(() => {
    const done = (img: HTMLImageElement | null) => Boolean(img?.complete && img.naturalWidth > 0);
    setReady((r) => ({ plate: r.plate || done(plateRef.current), cover: r.cover || done(coverRef.current) }));
  }, []);

  useEffect(() => {
    if (loaded < 2 || printed.current) return;
    printed.current = true;
    const t = setTimeout(() => window.print(), 300);
    return () => clearTimeout(t);
  }, [loaded]);


  return (
    <>
      <style>{`
        @page { size: letter landscape; margin: 0; }
        .gift-print-sheet, .gift-print-sheet * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .gift-print-sheet { position: relative; width: 100%; aspect-ratio: 11 / 8.5; background: #fff; display: flex; container-type: inline-size; box-shadow: 0 14px 40px rgba(44,36,25,0.22); }
        .gift-print-half { position: relative; width: 50%; height: 100%; }
        @media print {
          html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; height: 8.5in !important; overflow: hidden !important; }
          /* Only the sheet prints, on exactly one page: everything else leaves the layout. */
          body > *:not(:has(.gift-print-sheet)) { display: none !important; }
          .gift-print-screen { display: none !important; }
          .gift-print-page { padding: 0 !important; min-height: 0 !important; }
          .gift-print-page > div { max-width: none !important; margin: 0 !important; }
          /* Fallback for browsers without :has(): hide the rest, pin the sheet to page one. */
          body * { visibility: hidden !important; }
          .gift-print-sheet, .gift-print-sheet * { visibility: visible !important; }
          .gift-print-sheet { position: absolute; left: 0; top: 0; width: 11in; height: 8.5in; aspect-ratio: auto; box-shadow: none; break-inside: avoid; }
          .gift-print-fold { border-color: #d8d2c6 !important; }
        }
      `}</style>

      <div className="gift-print-screen" style={{ fontFamily: sans, color: "#2C2419" }}>
        <h1 style={{ fontFamily: serif, fontWeight: 400, fontSize: 34, margin: "26px 0 6px" }}>{toName ? `Print ${toName}\u2019s card` : "Print the card"}</h1>
        <p style={{ fontSize: 16, lineHeight: 1.55, color: "#5C5345", margin: "0 0 18px" }}>
          One letter page, landscape. Fold it in half along the middle line so the green cover is on the front and the code is on the back.
          Any home printer works; turn off &ldquo;fit to page&rdquo; margins if your printer adds a white border.
        </p>
        <button
          type="button"
          onClick={() => window.print()}
          style={{ fontFamily: sans, fontSize: 17, fontWeight: 700, color: "#fff", background: "#C17A47", border: "none", borderRadius: 999, padding: "14px 28px", cursor: "pointer", marginBottom: 24 }}
        >
          {loaded < 2 ? "Getting the card ready\u2026" : "Print"}
        </button>
      </div>

      <div className="gift-print-sheet" aria-label="Printable gift card">
        <div className="gift-print-half gift-print-fold" style={{ background: "#F9F7F2", borderRight: "1px dashed #b9ab92", boxSizing: "border-box" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a private, per-gift picture */}
          <img
            src={plateSrc}
            ref={plateRef}
            alt="The back of the card: the message, the gift code and the QR code"
            onLoad={() => setReady((r) => ({ ...r, plate: true }))}
            style={{ position: "absolute", left: "10%", top: "22%", width: "80%", height: "auto", borderRadius: 6, boxShadow: "0 1px 4px rgba(44,36,25,0.12)" }}
          />
          <p style={{ position: "absolute", left: "10%", right: "10%", bottom: "9%", margin: 0, fontFamily: sans, fontSize: "1.25cqw", lineHeight: 1.55, color: "#5C5345" }}>
            How it works: scan the code or go to d-scribe.app/redeem, make a free account, and the 30 days start. Talk about your life and your stories, and D.scribe writes the chapters in your own voice.
          </p>
          <span style={{ position: "absolute", right: "3%", bottom: "2.5%", fontFamily: sans, fontSize: "1.1cqw", color: "#8A8070" }}>fold</span>
        </div>
        <div className="gift-print-half" style={{ background: "#173f3f" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a private, per-gift picture */}
          <img src={coverSrc} alt={toName ? `The front cover: The Stories of ${toName}` : "The front cover"} ref={coverRef} onLoad={() => setReady((r) => ({ ...r, cover: true }))} style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
        </div>
      </div>
    </>
  );
}
