import { verifiedEnrichments } from "@/lib/enrichment-policy";
import { loadAnalysisGuidance } from "@/lib/analysis-moments-server";
import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import {
  askClaudeWithUsage,
  creativeFreedomToTemp,
  creativeFreedomToInstruction,
} from "@/lib/claude-lite";
import { logger } from "@/lib/logger";
import { generateSystem, generatePrompt, HUMANIZER_RULES } from "@/lib/prompts/generate";
import { generationProfileBlock } from "@/lib/audience-profiles";
import { loadStyleMemory, styleMemoryPromptBlock } from "@/lib/style-memory";
import { extractExcerptsForChapter } from "@/lib/chunker";
import { refuseEntryWriting } from "@/lib/entry-writing";
import { requireAuth } from "@/lib/auth";
import { refuseKept } from "@/lib/kept";
import { sanitizeGenerated } from "@/lib/sanitize-output";
import { checkRateLimit } from "@/lib/rate-limit";
import { checkInk, recordInkUsage } from "@/lib/ink";
import { inkDenied } from "@/lib/ink-denied";
import { alreadyRunning, claimFreeStep, finishFreeStep } from "@/lib/free-chapter";
import { MODELS } from "@/lib/claude-lite";
import { loadVoiceDialsBlock } from "@/lib/voice-dials-store";
import {
  projectSourceText, hasOtherSpeakers, hasInterviewer, keyPointForPrompt, keyPointContext, interviewRuleBlock,
  NO_INTERVIEW_MENTIONS_RULE, OTHER_SPEAKERS_RULE, speakerWritingBlock, otherSpeakerNames,
} from "@/lib/speakers";
import { guardInterviewMentions, mentionOptionsFor } from "@/lib/interview-guard";

// Full chapters can take 60-180s to stream from Claude. On the 60s cap the
// Vercel function was killed before the save block ran, leaving blank chapters
// that the client mistook for success. 300 is the Pro-plan ceiling.
export const maxDuration = 300;

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";

// POST /api/generate — stream chapter or foreword generation as SSE
// Streaming keeps the Vercel connection alive past the 10s non-streaming limit.
export async function POST(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { allowed, retryAfterMs } = await checkRateLimit(user.id, "generate");
  if (!allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait before trying again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } }
    );
  }

  const body = await req.json();
  const { creative_freedom = 50 } = body;
  const supabase = createServerClient();

  // ── Foreword: non-streaming (short, under 60s) ──
  if (body.type === "foreword" && body.project_id) {
    const { data: project } = await supabase
      .from("projects").select("*").eq("id", body.project_id).eq("user_id", user.id).single();
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    const refused = refuseEntryWriting(project);
    if (refused) return refused;

    const inkCheck = await checkInk(user.id, "generate");
    if (!inkCheck.allowed) return inkDenied(inkCheck);

    // #15 — never overwrite an existing foreword unless the user explicitly regenerates.
    if (!body.regenerate) {
      const { data: existingFw } = await supabase
        .from("chapters").select("id").eq("project_id", body.project_id).eq("chapter_number", 0).maybeSingle();
      if (existingFw) {
        const { data: existingContent } = await supabase
          .from("chapter_contents").select("id").eq("chapter_id", existingFw.id).limit(1).maybeSingle();
        if (existingContent) {
          return NextResponse.json({ foreword: true, skipped: true }, { status: 200 });
        }
      }
    }

    const chaptersInfo = (body.chapters || [])
      .map((ch: { title: string; summary: string }, i: number) => `Chapter ${i + 1}: ${ch.title}\n${ch.summary}`)
      .join("\n\n");

    const temperature = creativeFreedomToTemp(creative_freedom);
    const voiceNote = project.voice_profile
      ? `Match this voice: ${project.voice_profile.tone || ""}, formality ${project.voice_profile.formality_score || 3}/5.`
      : "";

    const authorGuidance = await loadAnalysisGuidance(project.id);
    // Chapter summaries come from key points, which can name T.H.E.O. in a
    // brainstorm project: same rule and guard as the chapters there.
    const { data: fwTranscripts } = await supabase
      .from("transcripts").select("id, full_text, segments, speaker_map").eq("project_id", body.project_id);
    const fwSources = fwTranscripts || [];
    const fwInterviewer = fwSources.some(hasInterviewer);
    const { text: written, usage } = await askClaudeWithUsage(
      `You are a skilled book ghostwriter. Write a compelling foreword/introduction chapter in FIRST PERSON as the author (never refer to "the author" or "the speaker" in third person). ${voiceNote}\n${HUMANIZER_RULES}`,
      `Write a foreword for a book titled "${project.title}" aimed at a ${project.audience || "General"} audience.\n\nThe book contains these chapters:\n${chaptersInfo}\n\nThe foreword should:\n- Welcome the reader and set the tone\n- Preview what's ahead without spoiling key moments\n- Establish why these topics matter\n- Create anticipation for what's to come\n- Be warm, inviting, and written in my own authentic voice (first person)\n\nKeep it tight: 500-700 words total. Write the full foreword now.${authorGuidance}`
        + (fwInterviewer ? `\n\n${NO_INTERVIEW_MENTIONS_RULE}` : ""),
      { temperature, maxTokens: 8192 }
    );

    // Meter the foreword against Ink — this path was gate-only (checkInk above
    // verifies balance > 0 but never deducted). Mirrors the chapter path's metering.
    await recordInkUsage(user.id, body.project_id, "foreword", "quality", usage);

    const content = fwInterviewer
      ? await guardInterviewMentions(written, {
          ...mentionOptionsFor(fwSources),
          log: { route: "/api/generate", userId: user.id, projectId: body.project_id, step: "foreword" },
        })
      : written;

    await supabase.from("chapters").delete()
      .eq("project_id", body.project_id).eq("chapter_number", 0);

    const { data: forewordChapter } = await supabase.from("chapters").insert({
      project_id: body.project_id,
      chapter_number: 0,
      title: "Foreword",
      summary: "A short introduction to the themes ahead.",
      key_point_ids: [],
      target_word_count: 600,
      sort_order: -1,
      status: "generated",
    }).select().single();

    if (forewordChapter) {
      await supabase.from("chapter_contents").insert({
        chapter_id: forewordChapter.id,
        content,
        word_count: content.split(/\s+/).length,
        generation_params: { creative_freedom, type: "foreword" },
        version: 1,
      });
    }

    return NextResponse.json({ foreword: true, word_count: content.split(/\s+/).length }, { status: 201 });
  }

  // ── Chapter: streaming (long-running, keeps Vercel connection alive) ──
  const { chapter_id } = body;
  if (!chapter_id) return NextResponse.json({ error: "chapter_id required" }, { status: 400 });

  const { data: chapter, error: chErr } = await supabase
    .from("chapters").select("*").eq("id", chapter_id).single();
  if (chErr || !chapter) return NextResponse.json({ error: "Chapter not found" }, { status: 404 });

  const { data: projectOwner } = await supabase
    .from("projects").select("*").eq("id", chapter.project_id).eq("user_id", user.id).single();
  if (!projectOwner) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  const refused = refuseKept(chapter) ?? refuseEntryWriting(projectOwner);
  if (refused) return refused;

  const [projectRes, transcriptRes, keyPointsRes, enrichRes, prevChaptersRes, prevChapterContentRes, researchRes] =
    await Promise.all([
      supabase.from("projects").select("*").eq("id", chapter.project_id).single(),
      // Segments + labels for [Author] / [Name] tags (needs migration 031; unlabeled = plain text, as before).
      supabase.from("transcripts").select("id, full_text, segments, speaker_map").eq("project_id", chapter.project_id),
      supabase.from("key_points").select("*").in("id", chapter.key_point_ids || []),
      supabase.from("enrichments").select("*").eq("chapter_id", chapter_id),
      supabase.from("chapters").select("title, summary").eq("project_id", chapter.project_id)
        .lt("chapter_number", chapter.chapter_number).order("chapter_number"),
      (async () => {
        if (chapter.chapter_number <= 1) return { data: null };
        const { data: prevCh } = await supabase.from("chapters").select("id")
          .eq("project_id", chapter.project_id).eq("chapter_number", chapter.chapter_number - 1).single();
        if (!prevCh) return { data: null };
        return supabase.from("chapter_contents").select("content")
          .eq("chapter_id", prevCh.id).order("version", { ascending: false }).limit(1).single();
      })(),
      supabase.from("research_items").select("text, attribution, source_title, source_url")
        .eq("project_id", chapter.project_id).eq("user_id", user.id).eq("status", "active"),
    ]);

  const project = projectRes.data;
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const transcripts = transcriptRes.data || [];
  const keyPoints = keyPointsRes.data || [];
  const enrichments = researchRes.error ? [] : verifiedEnrichments(enrichRes.data || [], researchRes.data || []);
  const previousChapters = prevChaptersRes.data || [];

  let previousChapterTail = "";
  if (prevChapterContentRes?.data?.content) {
    const words = prevChapterContentRes.data.content.split(/\s+/);
    previousChapterTail = words.slice(-500).join(" ");
  }

  // Tagged [Author] / [Name] where the author labeled speakers; plain text otherwise.
  const fullText = projectSourceText(transcripts);
  const otherSpeakers = transcripts.some(hasOtherSpeakers);
  // A T.H.E.O. brainstorm in the material: his questions are tagged [Question],
  // stored attributions to him are dropped, and the chapter gets the
  // no-interview rule plus the guard below. False = everything as before.
  const kpCtx = keyPointContext(transcripts);
  const interviewer = kpCtx.hasInterviewer;
  const excerpts = extractExcerptsForChapter(fullText, keyPoints.map((kp) => kp.supporting_quotes || []));

  const tracker = project.narrative_tracker;
  const coveredPoints = tracker?.covered_points || [];
  const narrativeThread = tracker?.arc_position || undefined;

  const temperature = creativeFreedomToTemp(creative_freedom);
  const freedomInstruction = creativeFreedomToInstruction(creative_freedom);
  const styleMemory = await loadStyleMemory(user.id);
  const system = generateSystem(
    project.voice_profile,
    styleMemoryPromptBlock(styleMemory) + (await loadVoiceDialsBlock(user.id)) + (await loadAnalysisGuidance(chapter.project_id)),
    generationProfileBlock(project.audience, project.scripture_translation) + (otherSpeakers ? `\n\n${OTHER_SPEAKERS_RULE}` : "")
  );
  const prompt = generatePrompt({
    chapterNumber: chapter.chapter_number,
    chapterTitle: chapter.title,
    chapterSummary: chapter.summary,
    transcriptExcerpts: excerpts,
    keyPoints: keyPoints.map((kp) => keyPointForPrompt(kp, kpCtx)).map((kp) => ({ title: kp.title, summary: kp.summary })),
    enrichments,
    previousChapters,
    coveredPoints,
    narrativeThread,
    previousChapterTail: previousChapterTail || undefined,
    targetWords: chapter.target_word_count,
    audience: project.audience,
    freedomInstruction,
  }) + speakerWritingBlock(otherSpeakerNames(transcripts)) + (interviewer ? interviewRuleBlock({ questionLines: true }) : "");

  // The first chapter an account writes is on us (migration 038). Rewriting it,
  // and every other chapter, runs on Ink.
  const free = chapter.chapter_number > 0 ? await claimFreeStep(user.id, "chapter", chapter_id, system + prompt) : "no";
  if (free === "busy") return alreadyRunning("This chapter is already being written in another tab. It will be here when it's done.");
  const onUs = free === "yes";
  if (!onUs) {
    const inkCheck = await checkInk(user.id, "generate");
    if (!inkCheck.allowed) return inkDenied(inkCheck);
  }

  await supabase.from("chapters").update({ status: "generating" }).eq("id", chapter_id);

  // Stream from Anthropic API. Abortable: when the client walks away we stop
  // paying for tokens nobody will read (see the ReadableStream cancel below).
  const upstreamAbort = new AbortController();
  const anthropicRes = await fetch(API_URL, {
    method: "POST",
    signal: upstreamAbort.signal,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": API_VERSION,
    },
    body: JSON.stringify({
      model: MODELS.quality,
      max_tokens: 8192,
      temperature,
      stream: true,
      system,
      messages: [{ role: "user", content: prompt }],
    }),
  }).catch(async (err) => {
    if (onUs) await finishFreeStep(user.id, "chapter", chapter_id, "unused");
    await supabase.from("chapters").update({ status: "outlined" }).eq("id", chapter_id);
    throw err;
  });

  if (!anthropicRes.ok) {
    if (onUs) await finishFreeStep(user.id, "chapter", chapter_id, "unused");
    await supabase.from("chapters").update({ status: "outlined" }).eq("id", chapter_id);
    const err = await anthropicRes.text();
    return NextResponse.json({ error: `Claude API ${anthropicRes.status}: ${err.slice(0, 200)}` }, { status: 500 });
  }

  const encoder = new TextEncoder();
  const reader = anthropicRes.body!.getReader();
  const decoder = new TextDecoder();

  let inputTokens = 0;
  let outputTokens = 0;
  let usageSettled = false;
  let streamedChars = 0;
  const settleUsage = async (saved = false) => {
    if (usageSettled) return;
    usageSettled = true;
    if (onUs) {
      // The output count only arrives with the last event; a stream cut short is counted from its text.
      const usage = { input_tokens: inputTokens, output_tokens: outputTokens || Math.ceil(streamedChars / 3.5) };
      await finishFreeStep(user.id, "chapter", chapter_id, saved ? "done" : usage.input_tokens + usage.output_tokens > 0 ? "failed" : "unused",
        { projectId: chapter.project_id, operation: "generate", model: "quality", usage });
      return;
    }
    if (inputTokens > 0 || outputTokens > 0) {
      recordInkUsage(user.id, chapter.project_id, "generate", "quality", {
        input_tokens: inputTokens,
        output_tokens: outputTokens,
      }).catch((err) => logger.error("recordInkUsage failed", { route: "/api/generate", userId: user.id, error: err }));
    }
  };

  const stream = new ReadableStream({
    async start(controller) {
      let buffer = "";
      let fullContent = "";

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            const data = line.slice(6).trim();
            if (data === "[DONE]") continue;

            try {
              const event = JSON.parse(data);
              if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
                fullContent += event.delta.text;
                streamedChars += event.delta.text.length;
                // Send heartbeat chunk to keep Vercel connection alive
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ chunk: event.delta.text })}\n\n`));
              }
              if (event.type === "message_start" && event.message?.usage) {
                inputTokens = event.message.usage.input_tokens || 0;
              }
              if (event.type === "message_delta" && event.usage) {
                outputTokens = event.usage.output_tokens || 0;
              }
              // Anthropic emits error events mid-stream (overloaded_error etc.) —
              // swallowing them was how blank chapters got saved as "generated".
              if (event.type === "error") {
                throw new Error(`Claude stream error: ${event.error?.type || "unknown"} — ${event.error?.message || ""}`);
              }
            } catch (err) {
              if (err instanceof Error && err.message.startsWith("Claude stream error")) throw err;
              /* skip malformed JSON lines */
            }
          }
        }

        // Save the generated content — but never save emptiness as success.
        // (An error event or early stream end used to produce a blank chapter
        // marked "generated" with word_count 1 — the exact failure the
        // maxDuration comment describes.)
        const sanitized = sanitizeGenerated(fullContent);
        if (!sanitized.trim()) {
          throw new Error("Generation produced no content — chapter not saved. Try again.");
        }
        // Interview guard BEFORE the save. The client never shows streamed
        // chunks (generate/page.tsx discards them and refetches the saved
        // chapter after "done"), so the repaired text is what the author sees.
        const content = interviewer
          ? await guardInterviewMentions(sanitized, {
              ...mentionOptionsFor(transcripts),
              log: { route: "/api/generate", userId: user.id, projectId: chapter.project_id, chapterId: chapter_id, step: "generate" },
            })
          : sanitized;
        const wordCount = content.trim().split(/\s+/).length;

        const { data: existing } = await supabase.from("chapter_contents").select("version")
          .eq("chapter_id", chapter_id).order("version", { ascending: false }).limit(1);
        const nextVersion = (existing?.[0]?.version || 0) + 1;

        const { error: saveErr } = await supabase.from("chapter_contents").insert({
          chapter_id,
          content,
          word_count: wordCount,
          generation_params: {
            creative_freedom,
            audience: project.audience,
            target_words: chapter.target_word_count,
            include_enrichments: enrichments.some((e) => e.included),
            key_point_ids: chapter.key_point_ids || [],
          },
          version: nextVersion,
        });

        if (saveErr) throw saveErr;

        await supabase.from("chapters").update({ status: "generated" }).eq("id", chapter_id);

        // Update narrative tracker
        const newCoveredPoints = [...coveredPoints, ...keyPoints.map((kp) => kp.title)];
        await supabase.from("projects").update({
          narrative_tracker: {
            themes: tracker?.themes || [],
            covered_points: newCoveredPoints,
            arc_position: `After chapter ${chapter.chapter_number}`,
            chapter_summaries: [
              ...(tracker?.chapter_summaries || []),
              { chapter: chapter.chapter_number, title: chapter.title, summary: chapter.summary },
            ],
          },
        }).eq("id", chapter.project_id);

        // Record ink usage
        await settleUsage(true);

        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true, chapter_id, word_count: wordCount })}\n\n`));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();

      } catch (err) {
        // Bill whatever streamed before the failure — a dead client controller
        // used to skip usage recording entirely, so an abandoned generation was
        // fully paid to the vendor and never billed.
        await settleUsage();
        try { await supabase.from("chapters").update({ status: "outlined" }).eq("id", chapter_id); } catch {}
        const message = err instanceof Error ? err.message : "Generation failed";
        logger.error(message, { route: "/api/generate", userId: user.id, error: err, meta: { chapter_id } });
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: message })}\n\n`));
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        } catch {
          // Controller already dead (client gone) — nothing left to tell it.
        }
      }
    },
    // Client disconnected mid-generation (tab closed, navigation away).
    // Without this the chapter stayed "generating" forever, the upstream call
    // kept generating tokens to completion at our expense, and the tokens that
    // DID stream were never billed.
    async cancel() {
      upstreamAbort.abort();
      try { await reader.cancel(); } catch {}
      await settleUsage();
      try { await supabase.from("chapters").update({ status: "outlined" }).eq("id", chapter_id); } catch {}
      logger.warn("generate stream cancelled by client", { route: "/api/generate", userId: user.id, meta: { chapter_id } });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
