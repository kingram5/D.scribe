import { voiceSourceText } from "@/lib/speakers";
import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { askClaudeWithUsage, cleanJsonLite } from "@/lib/claude-lite";
import { VOICE_PROFILE_SYSTEM, voiceProfilePrompt } from "@/lib/prompts/voice-profile";
import { requireAuth } from "@/lib/auth";
import { releaseInkReservation, reserveInk, settleInkReservation } from "@/lib/ink";
import { FREE_ANALYSIS_USED, freeLimitReached, inkDenied } from "@/lib/ink-denied";
import { claimFreeAnalysis, finishFreeAnalysis, logUnbilledInk } from "@/lib/ink-caps";
import { checkRateLimit } from "@/lib/rate-limit";

export const maxDuration = 60;

// POST /api/analyze/voice-profile — build the voice profile from every recording
// in the project, or from one when transcript_id is given (the phone app does).
export async function POST(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { allowed, retryAfterMs } = await checkRateLimit(user.id, "analyze");
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests. Please wait before trying again." }, {
      status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) },
    });
  }

  const { project_id, transcript_id } = await req.json();
  if (!project_id) {
    return NextResponse.json({ error: "project_id required" }, { status: 400 });
  }

  const supabase = createServerClient();

  const { data: projectOwner } = await supabase
    .from("projects")
    .select("id, voice_profile")
    .eq("id", project_id)
    .eq("user_id", user.id)
    .single();
  if (!projectOwner) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const columns = "id, full_text, segments, speaker_map";
  let transcripts;
  if (transcript_id) {
    const { data: transcript } = await supabase
      .from("transcripts")
      .select(columns)
      .eq("id", transcript_id)
      .eq("project_id", project_id)
      .single();
    if (!transcript) return NextResponse.json({ error: "Transcript not found" }, { status: 404 });
    transcripts = [transcript];
  } else {
    const { data, error } = await supabase
      .from("transcripts")
      .select(columns)
      .eq("project_id", project_id)
      .order("created_at");
    if (error) return NextResponse.json({ error: "Could not load recordings" }, { status: 500 });
    transcripts = (data || []).filter((t) => t.full_text);
    if (transcripts.length === 0) return NextResponse.json({ error: "Transcript not found" }, { status: 404 });
  }

  // Only the author's own lines once speakers are labeled (never another speaker's voice).
  const words = transcripts.map(voiceSourceText).join("\n\n").split(/\s+/).filter(Boolean);
  // Nothing in the author's own voice (e.g. material their AI assistant wrote
  // down): keep the existing profile, reserve no Ink, call no model.
  if (words.length === 0) {
    // Still the end of a free account's one analysis.
    await finishFreeAnalysis(user.id, "voice", "", true);
    return NextResponse.json({ voice_profile: projectOwner.voice_profile ?? null, skipped: "no_author_voice" });
  }
  const sampleSize = Math.min(1000, Math.floor(words.length / 3));
  const samples = [
    words.slice(0, sampleSize).join(" "),
    words.slice(Math.floor(words.length / 3), Math.floor(words.length / 3) + sampleSize).join(" "),
    words.slice(-sampleSize).join(" "),
  ];

  const inkCheck = await reserveInk(user.id, "voice_profile");
  if (!inkCheck.allowed || !inkCheck.reservationId) {
    return inkDenied(inkCheck);
  }
  const reservationId = inkCheck.reservationId;
  // Part of the free account's one analysis (migration 037).
  let claim: Awaited<ReturnType<typeof claimFreeAnalysis>>;
  try {
    claim = await claimFreeAnalysis(user.id, project_id, "voice");
  } catch (err) {
    await releaseInkReservation(reservationId);
    throw err;
  }
  if (claim !== "ok") {
    await releaseInkReservation(reservationId);
    if (claim === "limit") return freeLimitReached(FREE_ANALYSIS_USED);
    return NextResponse.json({ voice_profile: projectOwner.voice_profile ?? null });
  }
  let settled = false;
  let raw: string;
  let usage: { input_tokens: number; output_tokens: number };
  try {
    ({ text: raw, usage } = await askClaudeWithUsage(
      VOICE_PROFILE_SYSTEM,
      voiceProfilePrompt(samples, projectOwner.voice_profile),
      { model: "fast", maxTokens: 2048 }
    ));
  } catch (err) {
    await releaseInkReservation(reservationId);
    await finishFreeAnalysis(user.id, "voice", "", false);
    throw err;
  }

  // Parse BEFORE billing (edge-test 19/50) — a truncated response used to be
  // deducted and then return nothing.
  try {
    const profile = JSON.parse(cleanJsonLite(raw));
    await supabase.from("projects").update({ voice_profile: profile }).eq("id", project_id);
    await settleInkReservation(reservationId, project_id, "voice_profile", "fast", usage);
    settled = true;
    await finishFreeAnalysis(user.id, "voice", "", true);
    return NextResponse.json({ voice_profile: profile });
  } catch {
    await releaseInkReservation(reservationId);
    if (!settled) await logUnbilledInk(user.id, project_id, "voice_profile", "fast", usage);
    return NextResponse.json({ voice_profile: null });
  }
}
