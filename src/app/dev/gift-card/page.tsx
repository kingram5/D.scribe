import { redirect } from "next/navigation";

// Dev-only shortcut kept for old links: the giver's page with a made-up gift now
// lives at /gift/sample (previews and local dev only).
export default function DevGiftCardPage() {
  redirect("/gift/sample");
}
