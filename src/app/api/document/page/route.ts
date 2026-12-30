import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { askAboutPicture, NEXT_MODELS, NEXT_RATES } from "@/lib/claude-next";
import { PAGE_MAX_TOKENS, PAGE_REQUEST, PAGE_SYSTEM, parsePageAnswer } from "@/lib/documents/page-prompt";
import { loadScan, pageState, savePage } from "@/lib/documents/save-page";
import { INK_PER_PAGE, isPageList, isPageNumber, SCAN_LIMITS, scanOf } from "@/lib/documents/scan";
import { documentRowId, tidyFileName } from "@/lib/documents/store";
import { isTurn, straighten, TOP_EDGE_USD_PER_MTOK } from "@/lib/documents/straighten";
import { byteLength, DOCUMENT_LIMITS, documentSegments, tidyDocumentText, TOO_LONG } from "@/lib/documents/text";
import { releaseInkReservation, reserveInk, settleInkReservation } from "@/lib/ink";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { createServerClient } from "@/lib/supabase";

// The reading must end well before the function does, so the Ink hold is always let go.
export const maxDuration = 120;
const READ_TIMEOUT_MS = 90_000;
/** Page reading only: on real handwriting it made a third of the mistakes of the model the rest of the app uses. */
const READER = "sonnet56";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const FILE_HASH = /^[0-9a-f]{64}$/;
const route = "/api/document/page";

const fail = (error: string, status: number, headers?: Record<string, string>) => NextResponse.json({ error }, { status, headers });

/** A JPEG and nothing else, whatever the browser called it. */
function jpegOf(base64: unknown): string | null {
  if (typeof base64 !== "string" || !base64 || base64.length > (SCAN_LIMITS.maxPictureBytes * 4) / 3 + 4) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const b = Buffer.from(base64, "base64");
  return b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? base64 : null;
}

async function ownsProject(projectId: string, userId: string) {
  const { data } = await createServerClient().from("projects").select("id").eq("id", projectId).eq("user_id", userId).maybeSingle();
  return !!data;
}

// GET /api/document/page?project_id=&document_id=
// Which pages of this file are already in the book, so the price shown is only for the rest.
export async function GET(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const projectId = req.nextUrl.searchParams.get("project_id") ?? "";
  const documentId = req.nextUrl.searchParams.get("document_id") ?? "";
  if (!UUID.test(projectId) || !FILE_HASH.test(documentId)) return fail("project_id and document_id are required", 400);
  if (!(await ownsProject(projectId, user.id))) return fail("Project not found", 404);
  const scan = scanOf((await loadScan(createServerClient(), projectId, documentRowId(projectId, documentId)))?.speaker_map);
  return NextResponse.json({ read: scan?.read ?? [], blank: scan?.blank ?? [], pages: scan?.pages ?? null });
}

// POST /api/document/page { project_id, document_id, file_name, page, pages, picture, blank?, waited_ms?, turn? }
// Reads the words on one photographed or scanned page and saves them in the
// file's transcript. 1 Ink, taken only after the words are saved. The picture
// is not kept.
//
// turn: the writer turned the picture this many degrees. Without it we work out
// which way up the page is ourselves. Either way it is free.
//
// document_id is the sha-256 of the file the writer picked, so the same page of
// the same file is always the same page here: a retry, a double tap or a reload
// finds it already read and is not charged.
export async function POST(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  for (const [name, limit, windowMs] of [["document-page", 40, 60_000], ["document-page-day", 1000, 86_400_000]] as const) {
    const { allowed, retryAfterMs } = await checkRateLimit(user.id, name, limit, windowMs);
    if (!allowed) return fail("That was a lot of pages at once. Wait a while and press Transcribe again.", 429, { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) });
  }

  const body = await req.json().catch(() => null);
  const { project_id, document_id, file_name, page, pages } = body ?? {};
  if (typeof project_id !== "string" || !UUID.test(project_id) || typeof document_id !== "string" || !FILE_HASH.test(document_id)
    || typeof file_name !== "string" || !file_name || !isPageNumber(page) || !isPageList(pages) || !pages.includes(page)) {
    return fail("project_id, document_id, file_name, page and pages are required", 400);
  }
  const alsoBlank = Array.isArray(body.blank) ? pages.filter((p) => p !== page && body.blank.includes(p)) : [];
  // A photo that failed first time still takes its place among the others picked with it.
  const waited = Number.isFinite(body.waited_ms) ? Math.min(Math.max(body.waited_ms, 0), 86_400_000) : 0;
  const since = new Date(Date.now() - waited).toISOString();
  const picture = body.picture === null ? null : jpegOf(body.picture);
  if (picture === null && body.picture !== null) return fail("This picture can't be read. Try a JPEG or PNG.", 400);
  if (!(await ownsProject(project_id, user.id))) return fail("Project not found", 404);

  const db = createServerClient();
  const id = documentRowId(project_id, document_id);
  const before = await loadScan(db, project_id, id);
  const done = pageState(before, page);
  if (done) return NextResponse.json({ status: done, already: true });
  if (before && !scanOf(before.speaker_map)) return fail("This file is already in your book as text.", 409);
  const at = { projectId: project_id, id, fileName: tidyFileName(file_name), pages, page, alsoBlank, since };

  // The browser found nothing at all on this page (one flat color), so there is no picture to read. Just note it.
  if (!picture) {
    await savePage(db, at, []);
    return NextResponse.json({ status: "blank" });
  }

  // Room for it, checked before anything is spent. A new file: the whole book, as /api/document does.
  if (before) {
    if (byteLength(JSON.stringify(before.segments)) > DOCUMENT_LIMITS.maxTextBytes) return fail(`This file ${TOO_LONG}`, 413);
  } else {
    const { data: existing } = await db.from("transcripts").select("full_text, segments").eq("project_id", project_id);
    if (byteLength(JSON.stringify(existing ?? [])) > DOCUMENT_LIMITS.maxProjectBytes - 100_000) {
      return fail("This book already holds about as many words as it can. Start a second book for the rest.", 413);
    }
  }

  const ink = await reserveInk(user.id, "read_page");
  if (!ink.allowed) {
    // The same request, sent twice, may have just used the last of it.
    const now = pageState(await loadScan(db, project_id, id), page);
    return now ? NextResponse.json({ status: now, already: true }) : fail(ink.reason ?? "Not enough Ink", 402);
  }

  let charge = false;
  try {
    const upright = await straighten(picture, isTurn(body.turn) ? body.turn : undefined);
    if (upright.problem) logger.warn("document page: read without straightening", { route, userId: user.id, meta: { problem: upright.problem } });
    const answer = await askAboutPicture(upright.picture, PAGE_REQUEST, { model: NEXT_MODELS[READER], system: PAGE_SYSTEM, maxTokens: PAGE_MAX_TOKENS, timeoutMs: READ_TIMEOUT_MS });
    const usd = (answer.usage.input_tokens * NEXT_RATES[READER].in + answer.usage.output_tokens * NEXT_RATES[READER].out
      + (upright.check?.input_tokens ?? 0) * TOP_EDGE_USD_PER_MTOK.in + (upright.check?.output_tokens ?? 0) * TOP_EDGE_USD_PER_MTOK.out) / 1_000_000;
    logger.info("document page: read", { route, userId: user.id, meta: { usd: Number(usd.toFixed(5)), turned: upright.turned, stop: answer.stopReason } });
    const read = parsePageAnswer(answer.text, answer.stopReason);
    if (read.kind === "cut_off") return fail("There is too much writing on this page to read in one go. Take it as two photos and add those. You weren't charged.", 422);
    if (read.kind === "no_answer") return fail("We couldn't read this page. You weren't charged.", 422);
    if (read.kind === "unreadable") return fail("The writing on this page wasn't clear enough to read. Try a closer, brighter photo. You weren't charged.", 422);

    const segments = read.kind === "words" ? documentSegments(tidyDocumentText(read.text)) : [];
    const saved = await savePage(db, at, segments);
    if (!segments.length) return NextResponse.json({ status: "blank" });
    if (saved === "already") return NextResponse.json({ status: "read", already: true });

    // The words are safe. Only now is the page charged for, and only by the request that saved it.
    try {
      await settleInkReservation(ink.reservationId!, project_id, "read_page", READER, answer.usage, INK_PER_PAGE);
      charge = true;
    } catch (error) {
      logger.error("document page: saved but not charged", { route, userId: user.id, error });
    }
    return NextResponse.json({ status: "read" }, { status: 201 });
  } catch (error) {
    logger.error("document page: read failed", { route, userId: user.id, error });
    return fail("We couldn't read this page just now. You weren't charged. Try again.", 502);
  } finally {
    if (!charge) await releaseInkReservation(ink.reservationId).catch((error) => logger.error("document page: hold not released", { route, userId: user.id, error }));
  }
}
