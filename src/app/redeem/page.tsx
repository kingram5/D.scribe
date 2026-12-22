import type { Metadata } from "next";
import Link from "next/link";
import { getUser } from "@/lib/auth";
import { RedeemForm } from "@/components/gift/RedeemForm";
import { GIFT_BOOKS, GIFT_DAYS, GIFT_INK, formatGiftCode, normalizeGiftCode } from "@/lib/gift-rules";

// Where a gift recipient lands. Public on purpose: a signed-out visitor sees the
// gift and a sign-in button that brings them straight back here with the code.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Redeem your D.scribe gift",
  description: "Someone sent you a gift. Open it to start your book.",
  robots: { index: false, follow: false },
  // The preview card when the giver texts the link. It never shows the code.
  openGraph: { title: "A gift for you", description: "Someone sent you a gift. Open it to start your book.", siteName: "D.scribe", type: "website" },
  twitter: { card: "summary", title: "A gift for you", description: "Someone sent you a gift. Open it to start your book." },
};

const serif = "var(--font-playfair), var(--font-lora), serif";
const sans = "var(--font-inter), var(--font-manrope), sans-serif";

export default async function RedeemPage({ searchParams }: { searchParams: Promise<{ code?: string; claim?: string }> }) {
  const { code, claim } = await searchParams;
  const normalized = normalizeGiftCode(code);
  const initial = normalized ? formatGiftCode(normalized) : typeof code === "string" ? code.slice(0, 40) : "";
  const user = await getUser();

  return (
    <main style={{ minHeight: "100dvh", backgroundColor: "#2C2419", color: "#F9F7F2", padding: "clamp(20px, 5vw, 72px) 20px 96px" }}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <Link href="/" style={{ fontFamily: serif, fontStyle: "italic", fontSize: 22, color: "#F9F7F2", textDecoration: "none" }}>
          <span style={{ color: "#C17A47" }}>D.</span> scribe
        </Link>
        <h1 style={{ fontFamily: serif, fontWeight: 400, fontStyle: "italic", fontSize: "clamp(32px, 5vw, 46px)", lineHeight: 1.1, margin: "clamp(20px, 5vw, 48px) 0 0" }}>
          Someone believes you have a book in you.
        </h1>
        <p style={{ fontFamily: sans, fontSize: 16, lineHeight: 1.6, color: "#C8C0B4", marginTop: 16 }}>
          Your gift is {GIFT_DAYS} days to tell your stories out loud. T.H.E.O., our interviewer, asks the questions and D.scribe
          writes the chapters. No card needed, and nothing is billed to you.
        </p>
        <RedeemForm initialCode={initial} signedIn={Boolean(user)} email={user?.email ?? null} autoClaim={Boolean(user) && Boolean(normalized) && claim === "1"} />
        <p style={{ fontFamily: sans, fontSize: 13, lineHeight: 1.6, color: "#8F8677", margin: "24px 0 0" }}>
          {GIFT_DAYS} days of Premium, with enough Ink for {GIFT_BOOKS} ({GIFT_INK.toLocaleString("en-US")}).
        </p>
      </div>
    </main>
  );
}
