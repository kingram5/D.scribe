import { createHash } from "crypto";
import { canonicalizeEmail } from "@/lib/email";
import { createServerClient } from "@/lib/supabase";

/** sha256 hex of an email string. */
function hashEmail(email: string): string {
  return createHash("sha256").update(email).digest("hex");
}

/** The hashes deleted_account_emails is checked against, or null when the email could not be read. */
export async function emailHashesFor(userId: string): Promise<string[] | null> {
  try {
    const { data } = await createServerClient().auth.admin.getUserById(userId);
    const email = data?.user?.email;
    return email ? [...new Set([hashEmail(email.toLowerCase()), hashEmail(canonicalizeEmail(email))])] : null;
  } catch {
    return null;
  }
}
