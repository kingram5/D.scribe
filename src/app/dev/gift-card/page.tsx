import { notFound } from "next/navigation";
import { GiftReady } from "@/components/gift/GiftReady";

// Dev-only preview of the giver's gift card with a made-up code, so the card can
// be screenshotted without a real Stripe payment. Never served in production:
// the middleware only lets /dev/* through in development, and this page 404s on
// its own as a second guard.
export default function DevGiftCardPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main style={{ minHeight: "100dvh", backgroundColor: "#2C2419", color: "#F9F7F2", padding: "72px 20px 96px" }}>
      <div style={{ maxWidth: 640, margin: "0 auto" }}>
        <GiftReady
          gift={{
            code: "7KQ2M9XHTR4C",
            status: "paid",
            to_name: "Mom",
            from_name: "Kyle",
            message: "You've told these stories for years. Time to write them down.",
          }}
        />
      </div>
    </main>
  );
}
