import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { type DocumentPart, isPageList, isParts, withScan } from "@/lib/documents/scan";
import { documentRowId, tidyFileName } from "@/lib/documents/store";
import { byteLength, countWords, DOCUMENT_LIMITS, documentSegments, joinSegments, tidyDocumentText, TOO_LONG } from "@/lib/documents/text";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { DOCUMENT_SPEAKER_MAP } from "@/lib/speakers";
import { createServerClient } from "@/lib/supabase";

const fail = (error: string, status: number, headers?: Record<string, string>) => NextResponse.json({ error }, { status, headers });
const ALREADY_THERE = "23505";

// POST /api/document { project_id, document_id, file_name, text }
// Saves the words of a file the author's browser already opened, stored the way
// a recording's are: an audio_uploads row with no file, plus a transcripts row.
// No model reads it and it costs no Ink.
//
// A PDF that is part typed, part pictures sends { parts, picture_pages } in
// place of text: the typed pages are saved here, free, each paragraph with its
// page, and /api/document/page adds the picture pages in between, one at a time.
export async function POST(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { allowed, retryAfterMs } = await checkRateLimit(user.id, "document", 60);
  if (!allowed) return fail("That was a lot of files at once. Wait a minute and try again.", 429, { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) });

  const body = await req.json().catch(() => null);
  const { project_id, document_id, file_name, text } = body ?? {};
  const mixed = body?.parts !== undefined;
  if ([project_id, document_id, file_name, mixed ? "-" : text].some((v) => typeof v !== "string" || !v)) {
    return fail("project_id, document_id, file_name and text are required", 400);
  }
  if (mixed && !(isParts(body.parts) && isPageList(body.picture_pages))) return fail("parts or picture_pages are not in the right shape", 400);
  const parts: DocumentPart[] = mixed ? body.parts : [{ page: 0, text }];
  if (parts.reduce((n, p) => n + byteLength(p.text), 0) > DOCUMENT_LIMITS.maxTextBytes) return fail(`This file ${TOO_LONG}`, 413);

  const segments = parts.flatMap((p) => documentSegments(tidyDocumentText(p.text)).map((s) => (p.page ? { ...s, page: p.page } : s)));
  if (!segments.length) return fail("This file has no words in it.", 400);
  const fullText = joinSegments(segments);
  const words = countWords(fullText);
  const name = tidyFileName(file_name);

  const db = createServerClient();
  const { data: project } = await db.from("projects").select("id").eq("id", project_id).eq("user_id", user.id).single();
  if (!project) return fail("Project not found", 404);

  const { data: existing } = await db.from("transcripts").select("full_text, segments").eq("project_id", project_id);
  if (byteLength(JSON.stringify([...(existing ?? []), { full_text: fullText, segments }])) > DOCUMENT_LIMITS.maxProjectBytes) {
    return fail("This book already holds about as many words as it can. Start a second book for the rest.", 413);
  }

  // Same pick, same id: a retry after a dropped connection can't add it twice.
  const id = documentRowId(project_id, document_id);
  const { error: uploadError } = await db.from("audio_uploads").insert({
    id, project_id, file_path: "", file_name: name, file_size_bytes: 0, status: "transcribed",
  });
  const { error } = uploadError && uploadError.code !== ALREADY_THERE ? { error: uploadError } : await db.from("transcripts").insert({
    id,
    audio_upload_id: id,
    project_id,
    full_text: fullText,
    segments,
    word_count: words,
    speaker_count: 1,
    speaker_map: mixed ? withScan(DOCUMENT_SPEAKER_MAP, { rev: crypto.randomUUID(), pages: body.picture_pages, read: [], blank: [] }) : DOCUMENT_SPEAKER_MAP,
    speakers_confirmed_at: new Date().toISOString(),
  });
  if (error && error.code !== ALREADY_THERE) {
    logger.error("document: save failed", { route: "/api/document", userId: user.id, error });
    if (!uploadError) await db.from("audio_uploads").delete().eq("id", id).eq("project_id", project_id);
    return fail("We couldn't save this file. Try again.", 500);
  }
  return NextResponse.json({ id, transcript_id: id, word_count: words }, { status: 201 });
}
