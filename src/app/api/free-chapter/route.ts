import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { freeChapterStatus } from "@/lib/free-chapter";
import { createServerClient } from "@/lib/supabase";

// GET /api/free-chapter: what is left of the account's free first chapter, and
// whether it has a written chapter yet (nothing sells an upgrade before that).
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;

  const [status, written] = await Promise.all([
    freeChapterStatus(user.id),
    createServerClient().from("projects").select("id, chapters!inner(id)")
      .eq("user_id", user.id).gt("chapters.chapter_number", 0).in("chapters.status", ["generated", "edited"]).limit(1),
  ]);
  return NextResponse.json({ ...status, hasChapter: written.error ? null : (written.data?.length ?? 0) > 0 });
}
