import { ENTRY_NOT_YET, entryBooksOn, isEntryBook } from "@/lib/book-format";
import { spansText } from "@/lib/entries/spans";
import { isSearchedTranslation } from "@/lib/quote-notes";
import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { logger } from "@/lib/logger";
import { requireAuth } from "@/lib/auth";
import { checkInk, recordFlatInkUsage } from "@/lib/ink";
import { isVerifiedEnrichment, verifiedEnrichments, withSourceUrl } from "@/lib/enrichment-policy";
import { QUOTE_SEARCH_INK } from "@/lib/quote-notes";
import { checkRateLimit } from "@/lib/rate-limit";
import { lookUpQuotes, UnreadableAnswerError } from "@/lib/quote-lookup";
import { isLookupRow, LOOKUP_THEME } from "@/lib/research-corpus";

// Worst case: 15 s then a 35 s retry, 10 s of lookups, 15 s to choose.
export const maxDuration = 90;

// GET /api/enrich?project_id=xxx — read existing enrichments for all chapters in a project
export async function GET(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { allowed, retryAfterMs } = await checkRateLimit(user.id, "enrich");
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests. Please wait before trying again." }, {
      status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) },
    });
  }

  const projectId = new URL(req.url).searchParams.get("project_id");
  if (!projectId) {
    return NextResponse.json({ error: "project_id required" }, { status: 400 });
  }

  const supabase = createServerClient();

  // Verify project ownership
  const { data: project } = await supabase
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("user_id", user.id)
    .single();

  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  // Get all enrichments for this project's chapters
  const { data: chapters } = await supabase
    .from("chapters")
    .select("id")
    .eq("project_id", projectId);

  if (!chapters?.length) {
    return NextResponse.json({});
  }

  const chapterIds = chapters.map(c => c.id);
  const { data: enrichments } = await supabase
    .from("enrichments")
    .select("*")
    .in("chapter_id", chapterIds);

  const { data: sources, error: sourceError } = await supabase.from("research_items")
    .select("text, attribution, source_title, source_url").eq("project_id", projectId).eq("user_id", user.id).eq("status", "active");
  if (sourceError) return NextResponse.json({ error: "Could not verify quote sources." }, { status: 503 });

  // Group by chapter_id
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const grouped: Record<string, any[]> = {};
  for (const e of withSourceUrl(verifiedEnrichments(enrichments ?? [], sources ?? []), sources ?? [])) {
    if (!grouped[e.chapter_id]) grouped[e.chapter_id] = [];
    grouped[e.chapter_id].push(e);
  }

  return NextResponse.json(grouped);
}

// POST /api/enrich — find enrichment quotes for a chapter
export async function POST(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  // A search that finds nothing is free to the writer but not to us.
  const { allowed, retryAfterMs } = await checkRateLimit(user.id, "enrich-find", 6);
  if (!allowed) {
    return NextResponse.json({ error: "Too many quote searches. Please wait a minute and try again." }, {
      status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) },
    });
  }

  const { chapter_id } = await req.json();
  if (!chapter_id) {
    return NextResponse.json({ error: "chapter_id required" }, { status: 400 });
  }

  const supabase = createServerClient();

  // Get chapter + project
  const { data: chapter } = await supabase
    .from("chapters")
    .select("*, projects(*)")
    .eq("id", chapter_id)
    .single();

  if (!chapter) {
    return NextResponse.json({ error: "Chapter not found" }, { status: 404 });
  }

  // Verify the chapter's project belongs to this user
  if (chapter.projects?.user_id !== user.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // A book of prayers: scripture only, and never for a prayer kept exactly as it was said.
  const prayer = isEntryBook(chapter.projects);
  if (prayer) {
    if (!entryBooksOn() || chapter.chapter_number < 1) return NextResponse.json({ error: ENTRY_NOT_YET }, { status: 409 });
    if (chapter.source_spans && (chapter.entry_mode ?? chapter.projects.entry_mode) !== "improve") {
      return NextResponse.json({ error: "This prayer is kept exactly as is, so no verse goes in it. Switch it to Improve first." }, { status: 409 });
    }
  }

  // Pre-flight Ink check
  const inkCheck = await checkInk(user.id, "enrich");
  if (!inkCheck.allowed) {
    return NextResponse.json(
      { error: "out_of_ink", message: inkCheck.reason },
      { status: 402 }
    );
  }

  // Get key points for this chapter
  const kpIds = chapter.key_point_ids || [];
  let keyPoints: { title: string }[] | null = [];
  if (kpIds.length > 0) {
    const { data } = await supabase
      .from("key_points")
      .select("title")
      .in("id", kpIds);
    keyPoints = data;
  }

  // Refresh keeps the quotes the user has toggled ON and only replaces the rest.
  // On first generation nothing is included yet, so this is a no-op.
  const { data: existingEnrichments } = await supabase
    .from("enrichments").select("*").eq("chapter_id", chapter_id);
  const { data: researched, error: sourceError } = await supabase.from("research_items")
    .select("text, attribution, source_title, source_url, themes").eq("project_id", chapter.projects.id).eq("user_id", user.id).eq("status", "active");
  if (sourceError) return NextResponse.json({ error: "Could not verify quote sources." }, { status: 503 });
  const sources = (researched ?? []).filter((r) => isVerifiedEnrichment({ quote_text: r.text, source_author: r.attribution, source_title: r.source_title, source_type: "research" }, researched ?? []));
  // What the writer already sees for this chapter. When a search turns up nothing
  // new this goes back unchanged, so the quotes on screen never vanish.
  const visible = verifiedEnrichments(existingEnrichments ?? [], sources);
  const kept = visible.filter((e) => e.included);

  // Exclude every quote already shown ANYWHERE in this project (this chapter's
  // quotes + all other chapters' quotes + earlier finds the writer refreshed
  // away) so nothing is recycled and a refresh returns genuinely new material.
  const { data: projectChapters } = await supabase
    .from("chapters").select("id").eq("project_id", chapter.projects.id);
  const chapterIds = (projectChapters || []).map((c) => c.id);
  const { data: bookEnrichments } = await supabase
    .from("enrichments").select("quote_text, source_title").in("chapter_id", [chapter_id, ...chapterIds]);
  const shown = [
    ...sources.filter(isLookupRow).map((r) => ({ quote_text: r.text, source_title: r.source_title })),
    ...(bookEnrichments ?? []).filter((e) => e.quote_text),
  ];
  const seen = new Set(shown.map((s) => s.quote_text));

  // #12 — offer the FULL candidate set, but pre-select a sensible number scaled to
  // chapter length (~1 per 750 words, capped 1-6) as a soft default. Every other
  // candidate is still shown and toggleable — this just nudges the writer toward
  // their favorite few instead of cramming all of them into a short chapter.
  const targetWords = chapter.target_word_count || 1500;
  const recommendedQuotes = Math.max(1, Math.min(6, Math.round(targetWords / 750)));

  try {
    const { items, usage, searches, dropped } = await lookUpQuotes({
      title: chapter.title,
      summary: prayer ? [chapter.theme && `Theme: ${chapter.theme}.`, chapter.source_spans && spansText(chapter.source_spans).slice(0, 1200)].filter(Boolean).join(" ") : chapter.summary ?? "",
      ...(prayer ? { versesOnly: true } : {}),
      keyPoints: (keyPoints || []).map((kp) => kp.title),
      audience: chapter.projects.audience ?? "General",
      bookTitle: chapter.projects.title,
      // Prayers use the NLT or the NIV; the KJV when that is the author's own choice.
      translation: prayer && !isSearchedTranslation(chapter.projects.scripture_translation) && chapter.projects.scripture_translation !== "KJV" ? "NLT" : chapter.projects.scripture_translation,
      saved: sources.filter((s) => !isLookupRow(s) && !seen.has(s.text)),
      shown,
    });

    // A quote found just now gets a saved source row (words, person, work, page),
    // so it passes the same check on every later read, toggle and chapter write.
    const newSources = items.filter((i) => !i.saved).map((i) => ({
      project_id: chapter.projects.id, user_id: user.id, kind: "quote", text: i.quote_text, attribution: i.source_author,
      source_title: i.source_title, source_url: i.source_url, themes: [LOOKUP_THEME], status: "active",
    }));
    const picked = verifiedEnrichments(items, [...sources, ...newSources]);
    logger.info("Quote search finished", { route: "/api/enrich", userId: user.id, meta: { chapter_id, offered: picked.length, dropped: dropped.map((d) => d.why), searches, input_tokens: usage.input_tokens, output_tokens: usage.output_tokens } });
    // A smaller or empty list is preferable to an invented substitute.
    if (!picked.length) return NextResponse.json(withSourceUrl(visible, sources));

    const dbError = (error: { message: string }) => {
      logger.error("Supabase insert error in enrich", { route: "/api/enrich", userId: user.id, error, meta: { chapter_id } });
      return NextResponse.json({ error: `DB error: ${error.message}` }, { status: 500 });
    };
    let sourceIds: string[] = [];
    if (newSources.length) {
      const { data: rows, error } = await supabase.from("research_items").insert(newSources).select("id");
      if (error) return dbError(error);
      sourceIds = (rows ?? []).map((r) => r.id);
    }

    // Insert fresh candidates. Auto-select up to the recommended count, counting the
    // kept favorites first, so a refresh tops up toward the suggestion without
    // overriding the picks the user already made.
    // The policy already validated source types; never invent a fallback type.
    const { data: inserted, error } = await supabase
      .from("enrichments")
      .insert(
        picked.map((item, idx) => ({
          chapter_id,
          quote_text: item.quote_text,
          source_author: item.source_author,
          source_title: item.source_title,
          source_type: item.source_type,
          relevance_note: item.relevance_note,
          included: (kept.length + idx) < recommendedQuotes,
        }))
      )
      .select();
    if (error) {
      // Nothing was shown, so these must not count as "already shown" next time.
      if (sourceIds.length) await supabase.from("research_items").delete().in("id", sourceIds);
      return dbError(error);
    }

    // Only now replace the old UN-selected quotes. By id, and still un-selected:
    // one the writer turned on while the search ran stays put.
    const oldIds = (existingEnrichments ?? []).filter((e) => !e.included).map((e) => e.id);
    if (oldIds.length) {
      const { data: gone } = await supabase.from("enrichments").delete().in("id", oldIds).eq("included", false).select("quote_text, source_title");
      // NLT and NIV words are kept only while the writer has them. The reference
      // stays, so the same verse is not offered again.
      await Promise.all((gone ?? []).filter((e) => /\((?:NLT|NIV)\)$/.test(e.source_title ?? "")).map((e) =>
        supabase.from("research_items").update({ text: e.source_title }).eq("project_id", chapter.projects.id).eq("user_id", user.id).eq("source_title", e.source_title).eq("text", e.quote_text)));
    }

    // One flat charge, and only once there are new quotes to show. Awaited: a
    // charge still running when the reply goes out can be lost on serverless.
    await recordFlatInkUsage(user.id, chapter.projects.id, "enrich", searches ? "sonnet+tavily" : "sonnet", QUOTE_SEARCH_INK)
      .catch((err) => logger.error("recordFlatInkUsage failed", { route: "/api/enrich", userId: user.id, error: err }));

    // Return the kept favorites plus the freshly found candidates.
    return NextResponse.json(withSourceUrl([...kept, ...(inserted || [])], [...sources, ...newSources]));
  } catch (err) {
    const message = err instanceof UnreadableAnswerError ? err.message
      : err instanceof Error && err.name === "TimeoutError" ? "The quote search took too long. Nothing was charged, please try again."
      : err instanceof Error ? err.message : "Enrichment failed";
    logger.error(message, {
      route: "/api/enrich",
      userId: user.id,
      error: err,
      meta: { chapter_id },
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// PATCH /api/enrich — toggle enrichment inclusion
export async function PATCH(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { id, included } = await req.json();
  const supabase = createServerClient();

  // Verify the enrichment belongs to a chapter owned by this user
  const { data: enrichment } = await supabase
    .from("enrichments")
    .select("*, chapters(project_id, projects(user_id))")
    .eq("id", id)
    .single();

  if (!enrichment) {
    return NextResponse.json({ error: "Enrichment not found" }, { status: 404 });
  }

  const projectUserId = (enrichment as unknown as {
    chapters: { projects: { user_id: string } };
  }).chapters?.projects?.user_id;

  if (projectUserId !== user.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (typeof included !== "boolean") return NextResponse.json({ error: "included must be a boolean" }, { status: 400 });
  if (included) {
    const projectId = (enrichment as unknown as { chapters: { project_id: string } }).chapters.project_id;
    const { data: sources, error: sourceError } = await supabase.from("research_items")
      .select("text, attribution, source_title, source_url").eq("project_id", projectId).eq("user_id", user.id).eq("status", "active");
    if (sourceError) return NextResponse.json({ error: "Could not verify quote sources." }, { status: 503 });
    if (!isVerifiedEnrichment(enrichment, sources ?? [])) return NextResponse.json({ error: "This quote has no saved source, so it can't be included. Choose another one." }, { status: 422 });
  }

  const { data, error } = await supabase
    .from("enrichments")
    .update({ included })
    .eq("id", id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}
