"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { setGenerationBusy } from "@/lib/generation-guard";
import { KeyPoint, VoiceProfile, Chapter, Audience, AudioUpload, Transcript } from "@/types";
import { isEntryBook } from "@/lib/book-format";
import EntryList from "@/components/entries/EntryList";
import { recordingLabel } from "@/lib/recording-label";
import { loadProgress, postPatiently, saveProgress, setVoiceOwed, unreadRecordings, voiceOwed } from "@/lib/analysis-queue";
import dynamic from "next/dynamic";
import GlassCard from "@/components/ui/GlassCard";
import PanelTitle from "@/components/ui/PanelTitle";
import WriteByHand from "@/components/entries/WriteByHand";
import PageShell from "@/components/ui/PageShell";
import Spinner from "@/components/ui/Spinner";
import EmptyState from "@/components/ui/EmptyState";
import AnalysisMoments from "@/components/analysis/AnalysisMoments";
import InkUpgradeModal from "@/components/ui/InkUpgradeModal";
import type { SortProposal } from "@/lib/point-sorting";

// Code-split: the loading screen imports three.js at module scope (as a
// namespace import, which defeats tree-shaking), so a static import shipped
// the library in the page bundle to decorate the one screen where the user is
// already waiting. Same treatment OutlineEditor already gets below.
const AnalysisLoadingScreen = dynamic(
  () => import("@/components/analysis/AnalysisLoadingScreen"),
  { ssr: false }
);

const OutlineEditor = dynamic(
  () => import("@/components/outline-editor/OutlineEditor"),
  { ssr: false }
);

interface AnalysisData {
  key_points: KeyPoint[];
  chapters: Chapter[];
  voice_profile: VoiceProfile | null;
  transcripts: Transcript[];
  audio_uploads: AudioUpload[];
  /** Points the author deleted. Their recording was still read, so it is never read (and charged) again. */
  deleted_points: Pick<KeyPoint, "transcript_id" | "created_at">[];
  deleted_chapters: number;
  book_format?: string | null;
}

function toAnalysisData(project: Partial<AnalysisData>): AnalysisData {
  return {
    key_points: project.key_points || [],
    chapters: project.chapters || [],
    voice_profile: project.voice_profile ?? null,
    transcripts: project.transcripts || [],
    audio_uploads: project.audio_uploads || [],
    deleted_points: project.deleted_points || [],
    deleted_chapters: project.deleted_chapters || 0,
    book_format: project.book_format,
  };
}

const everRead = (d: AnalysisData) => [...d.key_points, ...d.deleted_points];

// The model returns voice-profile fields as either a string or a string[], and stored rows carry
// both shapes, so the declared VoiceProfile type does not describe the data. Read every field
// through these two helpers. Kyle 2026-09-21: opening Voice Profile crashed the whole page with
// "signature_phrases.map is not a function" on a profile whose fields came back as prose.
// Follow-up worth doing separately: normalise on write in /api/analyze/voice-profile.
function asList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  // Split on semicolons, pipes and newlines only. Items routinely contain commas
  // ("like I said" (appears 2 times, signals circling back)), so commas are not separators.
  if (typeof value === "string") return value.split(/\s*[;|]\s*|\s*\n\s*/).map((s) => s.trim()).filter(Boolean);
  return [];
}

function asText(value: unknown): string {
  if (Array.isArray(value)) return value.filter(Boolean).map(String).join(", ");
  if (value == null) return "";
  return String(value);
}

// Map a real voice profile to the 3 display traits shown during analysis.
function deriveTraits(vp: VoiceProfile | null): string[] {
  if (!vp) return [];
  return [
    asText(vp.tone) || null,
    vp.vocabulary_level ? `${asText(vp.vocabulary_level)} vocabulary` : null,
    vp.formality_score != null ? `Formality ${vp.formality_score}/5` : null,
  ].filter(Boolean) as string[];
}

export default function AnalysisPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const [data, setData] = useState<AnalysisData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"outline" | "voice">("outline");
  const [audience, setAudience] = useState<Audience>("General");
  const [analyzing, setAnalyzing] = useState(false);
  const [interactionVisible, setInteractionVisible] = useState(false);
  const [momentsReady, setMomentsReady] = useState(false);
  const interactionDone = useRef(false);
  const finishMoments = useRef<(() => void) | null>(null);
  function closeMoments() {
    interactionDone.current = true;
    setInteractionVisible(false);
    finishMoments.current?.();
    finishMoments.current = null;
  }
  const pageMounted = useRef(true);
  useEffect(() => {
    pageMounted.current = true;
    return () => { pageMounted.current = false; finishMoments.current?.(); };
  }, []);

  // Leave-guard: analysis is one long run (key points + voice profile + mind
  // map); abandoning it mid-flight loses the whole pass. See generation-guard.
  useEffect(() => {
    setGenerationBusy(analyzing ? "Analysis is still running" : null);
    return () => setGenerationBusy(null);
  }, [analyzing]);
  const [analyzeStep, setAnalyzeStep] = useState<string | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  // Live data surfaced into the analysis loading screen as each stage completes
  const [liveKeyPoints, setLiveKeyPoints] = useState<string[]>([]);
  const [liveTraits, setLiveTraits] = useState<string[]>([]);
  const [liveChapters, setLiveChapters] = useState<string[]>([]);
  const [analysisComplete, setAnalysisComplete] = useState(false);
  const [numChapters, setNumChapters] = useState(5);
  const [targetWords, setTargetWords] = useState(3000);
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<"ink" | "free_limit">("ink");
  const [expandState, setExpandState] = useState<"idle" | "previewing" | "review">("idle");
  const [proposal, setProposal] = useState<SortProposal | null>(null);
  // The editor reads its outline once, so a new key is how it gets fresh data.
  const [editorKey, setEditorKey] = useState(0);
  const [outlineUnsaved, setOutlineUnsaved] = useState(false);
  // A board emptied by deleting stays open: Deleted is where the chapters are.
  const [hadBoard, setHadBoard] = useState(false);
  const [sortedNote, setSortedNote] = useState<string | null>(null);
  const [expandError, setExpandError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/project/${projectId}`)
      .then((r) => r.json())
      .then((project) => {
        setData(toAnalysisData(project));
        if (project.audience) setAudience(project.audience);
        if (project.num_chapters) setNumChapters(project.num_chapters);
        if (project.target_words_per_chapter) setTargetWords(project.target_words_per_chapter);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [projectId]);

  async function runAnalysis() {
    setAnalyzing(true);
    setInteractionVisible(true);
    setMomentsReady(false);
    interactionDone.current = false;
    setAnalyzeError(null);
    setLiveKeyPoints([]);
    setLiveTraits([]);
    setLiveChapters((data?.chapters ?? []).map((c) => c.title));
    setAnalysisComplete(false);

    try {
      // Save audience to project before analyzing
      await fetch(`/api/project/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audience }),
      }).catch(() => {});

      // Every recording with words in it, oldest first, minus what was already read.
      const projRes = await fetch(`/api/project/${projectId}`);
      if (!projRes.ok) throw new Error("Could not load your recordings");
      const projData = toAnalysisData(await projRes.json());
      if (!projData.transcripts.some((t) => t.full_text && (t.word_count ?? 0) > 0)) {
        setAnalyzeError("No transcript with content found. Please upload and transcribe audio first.");
        setInteractionVisible(false);
        setAnalyzing(false);
        return;
      }
      const queue = unreadRecordings(projData.transcripts, everRead(projData), loadProgress(projectId));

      const headers = { "Content-Type": "application/json" };
      const outOfInk = async (res: Response) => {
        const body = await res.json().catch(() => null);
        setUpgradeReason(body?.code === "free_limit" ? "free_limit" : "ink");
        // The upgrade pop-up lives behind the card screen, so close that first.
        setInteractionVisible(false);
        setShowUpgrade(true);
        setAnalyzing(false);
        setAnalyzeStep(null);
      };

      // Step 1: Key points, one part at a time, across all the recordings.
      const totalParts = queue.reduce((n, r) => n + (r.total - r.from), 0);
      let part = 0;
      const knownTitles = projData.key_points.map((kp) => kp.title);
      const newTitles: string[] = [];
      if (queue.length > 0) setVoiceOwed(projectId, true);

      for (const recording of queue) {
        let chunkIndex = recording.from;
        let foundAny = recording.from > 0;
        let unreadable = false;
        let done = false;
        saveProgress(projectId, recording.id, chunkIndex);

        while (!done) {
          part++;
          const label = `Extracting key points (${part}/${Math.max(part, totalParts)})...`;
          setAnalyzeStep(label);
          const readPart = async () => {
            const res = await postPatiently("/api/analyze/key-points", {
              project_id: projectId,
              transcript_id: recording.id,
              chunk_index: chunkIndex,
              previous_titles: [...knownTitles, ...newTitles],
            }, () => setAnalyzeStep("Catching a breath, then more key points..."));
            if (res.ok) return res.json();
            if (res.status === 402) { await outOfInk(res); return null; }
            const e = await res.json().catch(() => ({ error: "Key points failed" }));
            throw new Error(e.error || "Key points failed");
          };
          let kpData = await readPart();
          // An unreadable reply is never charged, so it gets one more try.
          if (kpData?.parse_failed) kpData = await readPart();
          if (!kpData) return;

          if (kpData.parse_failed) unreadable = true;
          const titles: string[] = (kpData.key_points || []).map((kp: { title: string }) => kp.title);
          if (titles.length > 0) {
            foundAny = true;
            newTitles.push(...titles);
            setLiveKeyPoints([...newTitles]);
          }
          // Anything but an explicit false ends the recording: never spin.
          done = kpData.done !== false;
          chunkIndex++;
          // A recording we got nothing from because the replies were unreadable
          // stays on the list; everything else is finished for good.
          if (!done) saveProgress(projectId, recording.id, chunkIndex);
          else saveProgress(projectId, recording.id, unreadable && !foundAny ? 0 : "done");
          // Left the page: stop here, the next run picks up at this point.
          if (!pageMounted.current) return;
        }
      }

      // Step 2: Voice profile, from the author's words in every recording.
      // Skipped when nothing new was read and the voice is already known.
      if (queue.length > 0 || !projData.voice_profile || voiceOwed(projectId)) {
        setAnalyzeStep("Building voice profile...");
        const vpRes = await postPatiently("/api/analyze/voice-profile", { project_id: projectId });
        if (!vpRes.ok) {
          if (vpRes.status === 402) { await outOfInk(vpRes); return; }
          const e = await vpRes.json().catch(() => ({ error: "Voice profile failed" })); throw new Error(e.error || "Voice profile failed");
        }
        setVoiceOwed(projectId, false);
        const vpData = await vpRes.json().catch(() => null);
        if (vpData?.voice_profile) setLiveTraits(deriveTraits(vpData.voice_profile));
      }

      // Finish the current optional card before taking the outline's guidance snapshot.
      // Authors who chose "watch Analysis" never wait at this gate.
      setMomentsReady(true);
      setAnalyzeStep("Themes and voice are ready");
      if (!interactionDone.current) await new Promise<void>(resolve => { finishMoments.current = resolve; });
      if (!pageMounted.current) return;
      setMomentsReady(false);
      setInteractionVisible(false);

      // Step 3: Generate outline only if no chapters exist yet (prevents wiping a custom outline)
      if (projData.chapters.length === 0) {
        setAnalyzeStep("Generating chapter outline...");
        const olRes = await fetch("/api/outline", { method: "POST", headers, body: JSON.stringify({ project_id: projectId, num_chapters: numChapters }) });
        if (olRes.status === 402) { await outOfInk(olRes); return; }
        if (!olRes.ok) { const e = await olRes.json().catch(() => ({ error: "Outline failed" })); throw new Error(e.error || "Outline generation failed"); }
      }

      // Refresh data
      const project = await fetch(`/api/project/${projectId}`).then((r) => r.json());
      setData(toAnalysisData(project));
      setLiveChapters((project.chapters || []).map((c: { title: string }) => c.title));
      if (project.voice_profile) setLiveTraits(deriveTraits(project.voice_profile));

      // Brief "complete" beat so the outline column fills before we transition.
      setAnalyzeStep(null);
      setAnalysisComplete(true);
      await new Promise((r) => setTimeout(r, 1000));
      setTab("outline");
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : "Analysis failed");
    }

    setAnalyzing(false);
    setAnalyzeStep(null);
    setAnalysisComplete(false);
  }

  const unassignedKeyPoints = useMemo(() => {
    const assignedIds = new Set((data?.chapters ?? []).flatMap((c) => c.key_point_ids ?? []));
    return (data?.key_points ?? []).filter((kp) => !assignedIds.has(kp.id));
  }, [data]);

  // Recordings added after the outline was built (or skipped before Analysis
  // read them all). Recomputed when a run ends, so a resumed run shows what's left.
  const unread = useMemo(
    () => (data && !analyzing ? unreadRecordings(data.transcripts, everRead(data), loadProgress(projectId)) : []),
    [data, analyzing, projectId]
  );
  const unreadNames = unread.map(({ id }) => {
    const uploadId = data?.transcripts.find((t) => t.id === id)?.audio_upload_id;
    return recordingLabel(data?.audio_uploads.find((u) => u.id === uploadId)?.file_name);
  });

  // The board saves itself; the rest of the page follows what it saved.
  const outlineSaved = useCallback(({ chapters, keyPoints }: Pick<AnalysisData, "chapters"> & { keyPoints: KeyPoint[] }) => {
    setHadBoard(true);
    setData((d) => {
      if (!d) return d;
      const kept = new Set(keyPoints.map((kp) => kp.id));
      // Kept entries are never on the board (see below), so they keep their place here.
      const own = isEntryBook(d) ? d.chapters.filter((c) => c.kept) : [];
      return { ...d, chapters: [...own, ...chapters], key_points: keyPoints, deleted_points: [...d.deleted_points, ...d.key_points.filter((kp) => !kept.has(kp.id))] };
    });
  }, []);

  async function refreshProject() {
    const res = await fetch(`/api/project/${projectId}`);
    if (!res.ok) throw new Error("Couldn't load your outline. Try again.");
    setData(toAnalysisData(await res.json()));
  }

  async function previewExpand() {
    setExpandState("previewing");
    setExpandError(null);
    setSortedNote(null);
    try {
      const res = await fetch("/api/outline/expand", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project_id: projectId, dry_run: true }),
      });
      const json = await res.json().catch(() => ({}));
      await refreshProject();
      if (res.status === 402) { setUpgradeReason("ink"); setShowUpgrade(true); setExpandState("idle"); return; }
      if (!res.ok) throw new Error(json.error || "Sorting didn't finish. Try again.");
      setProposal(json);
      setEditorKey((k) => k + 1);
      setExpandState("review");
    } catch (err) {
      setExpandError(err instanceof Error ? err.message : "Sorting didn't finish. Try again.");
      setExpandState("idle");
    }
  }

  // The board keeps what it shows; this only catches the page up with it.
  async function proposalSaved(note: string) {
    setSortedNote(note);
    setProposal(null);
    setExpandState("idle");
    await refreshProject().catch(() => {});
  }

  async function proposalCancelled() {
    try {
      // Fresh, not the copy from before: a save that half worked may have placed some points.
      await refreshProject();
    } catch (err) {
      setExpandError(err instanceof Error ? err.message : "Couldn't load your outline. Try again.");
    }
    setProposal(null);
    setExpandState("idle");
    setEditorKey((k) => k + 1);
  }

  if (loading) {
    return (
      <PageShell projectId={projectId} currentStep="analysis">
        <Spinner />
      </PageShell>
    );
  }

  // Analysis running: full-area Neural loading screen, driven by real pipeline data
  if (analyzing || interactionVisible) {
    return (
      <PageShell projectId={projectId} currentStep="analysis" hideFooterNav>
        {analyzeError && <p role="alert" style={{ padding: "8px 24px", color: "#B4532A" }}>{analyzeError}</p>}
        {interactionVisible ? (
          <AnalysisMoments projectId={projectId} step={analyzeStep} ready={momentsReady || !analyzing} onFinish={closeMoments} />
        ) : <AnalysisLoadingScreen
          step={analyzeStep}
          complete={analysisComplete}
          keyPoints={liveKeyPoints}
          traits={liveTraits}
          chapters={liveChapters}
        />}
      </PageShell>
    );
  }

  // A devotional or collection can hold the author's own entries before anything is analyzed.
  const entryBook = isEntryBook(data);
  const hasAnalysis = (data?.key_points?.length || 0) > 0 || (entryBook && (data?.chapters?.length || 0) > 0) || hadBoard || (data?.deleted_chapters || 0) > 0;
  const hasChapters = (data?.chapters?.length || 0) > 0;
  const showBoard = hasChapters || hadBoard || (data?.deleted_chapters || 0) > 0;

  // Reading recordings only feeds entries T.H.E.O. would write, so there is nothing to run (or charge for) yet.
  if (entryBook && !hasAnalysis) {
    return (
      <PageShell projectId={projectId} currentStep="analysis">
        <WriteByHand projectId={projectId} />
      </PageShell>
    );
  }

  // Pre-analysis: show audience selector + run analysis button
  if (!hasAnalysis) {
    return (
      <PageShell projectId={projectId} currentStep="analysis">
        <div className="ds-analyze-card" style={{ padding: "0 40px 40px", maxWidth: 500, margin: "0 auto" }}>
          <GlassCard style={{ padding: 32, textAlign: "center" }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, color: "var(--text-primary)", marginBottom: 8 }}>
              Analysis
            </h1>
            <p style={{ fontSize: 14, color: "var(--text-secondary)", marginBottom: 24, lineHeight: 1.6 }}>
              Run analysis to extract key themes, build a voice profile, and generate your chapter outline.
            </p>

            {analyzeError && (
              <div
                style={{
                  padding: "12px 16px",
                  background: "rgba(193,122,71,0.1)",
                  border: "1px solid rgba(193,122,71,0.25)",
                  borderRadius: 8,
                  marginBottom: 16,
                }}
              >
                <p style={{ fontSize: 13, color: "#C17A47", fontWeight: 600, margin: 0 }}>
                  Still working on it — that step didn&apos;t finish. Your words are safe; give it another try.
                </p>
                <p style={{ fontSize: 11, color: "#A98F6B", margin: "4px 0 0" }}>{analyzeError}</p>
              </div>
            )}

            {analyzing && (
              <div style={{ marginBottom: 20 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span style={{ fontSize: 12, color: "var(--text-secondary)", fontFamily: "var(--font-manrope), sans-serif" }}>
                    {analyzeStep || "Starting analysis..."}
                  </span>
                </div>
                {/* Indeterminate progress bar */}
                <div style={{ height: 4, background: "var(--ds-card-border)", borderRadius: 2, overflow: "hidden" }}>
                  <div style={{
                    height: "100%",
                    width: "40%",
                    background: "linear-gradient(90deg, transparent 0%, #C17A47 50%, transparent 100%)",
                    borderRadius: 2,
                    animation: "analysisProgress 1.4s ease-in-out infinite",
                  }} />
                </div>
                <style>{`
                  @keyframes analysisProgress {
                    0% { transform: translateX(-200%); }
                    100% { transform: translateX(350%); }
                  }
                `}</style>
              </div>
            )}

            <button
              onClick={runAnalysis}
              disabled={analyzing}
              className="nodum-btn"
              data-tut="analysis-run"
              style={{ justifyContent: "center", opacity: analyzing ? 0.6 : 1, width: "100%" }}
            >
              {analyzing ? "Analyzing..." : "Run Analysis"}
            </button>
          </GlassCard>
        </div>
        {showUpgrade && <InkUpgradeModal reason={upgradeReason} onClose={() => setShowUpgrade(false)} />}
      </PageShell>
    );
  }

  // Post-analysis view: tabs for outline editor, voice profile, concept map
  return (
    <PageShell projectId={projectId} currentStep="analysis">
      {analyzing && (
        <div style={{
          position: "sticky",
          top: 0,
          zIndex: 10,
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "12px 40px",
          background: "rgba(193,122,71,0.12)",
          borderBottom: "1px solid rgba(193,122,71,0.2)",
        }}>
          <div style={{
            width: 16, height: 16, borderRadius: "50%",
            border: "2px solid rgba(193,122,71,0.3)",
            borderTopColor: "#C17A47",
            animation: "spin 0.8s linear infinite",
            flexShrink: 0,
          }} />
          <span style={{
            fontSize: 13,
            fontWeight: 600,
            color: "#C17A47",
            fontFamily: "var(--font-manrope), sans-serif",
          }}>
            {analyzeStep || "Analyzing your transcript..."}
          </span>
        </div>
      )}
      <div style={{ padding: "0 40px 40px" }}>
        {/* Tab bar */}
        <div data-tut="analysis-tabs" className="ds-analysis-tabs" style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          {[
            { key: "outline" as const, label: entryBook ? `Entries (${data?.chapters?.length || 0})` : `Outline (${data?.chapters?.length || 0} chapters)` },
            { key: "voice" as const, label: "Voice Profile" },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              style={{
                padding: "8px 16px",
                fontSize: 13,
                fontWeight: 600,
                border: "none",
                borderRadius: 20,
                background: tab === t.key ? "#191816" : "rgba(255,255,255,0.6)",
                color: tab === t.key ? "white" : "#7a7369",
                cursor: "pointer",
                transition: "all 0.15s",
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Outline tab — interactive mind map editor */}
        {tab === "outline" && hasChapters && !entryBook && unread.length > 0 && expandState === "idle" && (
          <div data-testid="unread-recordings" style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: "14px 20px",
            marginBottom: 16,
            background: "rgba(217,119,6,0.08)",
            border: "1px solid rgba(217,119,6,0.2)",
            borderRadius: 12,
          }}>
            <div style={{ flex: "1 1 220px" }}>
              <p style={{ fontSize: 14, fontWeight: 600, color: "#92400e", marginBottom: 2 }}>
                {unread.length === 1 ? "1 recording hasn't been read yet" : `${unread.length} recordings haven't been read yet`}
              </p>
              <p style={{ fontSize: 12, color: "#92400e" }}>
                {unreadNames.length > 1 && <span style={{ display: "block", overflowWrap: "anywhere" }}>{unreadNames.join(", ")}</span>}
                Reading uses Ink. Your current chapters stay as they are.
              </p>
              {analyzeError && <p role="alert" style={{ fontSize: 12, color: "#B3352C", marginTop: 4 }}>That didn&apos;t finish: {analyzeError}</p>}
            </div>
            <button
              onClick={runAnalysis}
              style={{
                minHeight: 44,
                padding: "9px 18px",
                fontSize: 13,
                fontWeight: 600,
                background: "#92400e",
                color: "#fff",
                border: "none",
                borderRadius: 8,
                cursor: "pointer",
                maxWidth: "100%",
                overflowWrap: "anywhere",
              }}
            >
              Add key points from {unread.length === 1 ? unreadNames[0] : `${unread.length} recordings`}
            </button>
          </div>
        )}

        {tab === "outline" && hasChapters && !entryBook && unassignedKeyPoints.length > 0 && expandState === "idle" && (
          <div data-testid="points-to-sort" style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 20px",
            marginBottom: 16,
            background: "rgba(217,119,6,0.08)",
            border: "1px solid rgba(217,119,6,0.2)",
            borderRadius: 12,
          }}>
            <div style={{ flex: "1 1 220px" }}>
              <p style={{ fontSize: 14, fontWeight: 600, color: "#92400e", marginBottom: 2 }}>
                {unassignedKeyPoints.length} key point{unassignedKeyPoints.length !== 1 ? "s aren't" : " isn't"} in your outline yet
              </p>
              <p style={{ fontSize: 12, color: "#b45309" }}>
                We&apos;ll suggest a chapter for each one. Nothing changes until you approve. Uses Ink.
              </p>
              {expandError && <p role="alert" style={{ fontSize: 12, color: "#B3352C", marginTop: 4 }}>{expandError}</p>}
            </div>
            <button
              onClick={previewExpand}
              disabled={outlineUnsaved}
              style={{
                minHeight: 44,
                padding: "9px 18px",
                fontSize: 13,
                fontWeight: 600,
                background: "#92400e",
                color: "#fff",
                border: "none",
                borderRadius: 8,
                cursor: "pointer",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              {outlineUnsaved ? "Saving your outline..." : "Sort into chapters →"}
            </button>
          </div>
        )}

        {tab === "outline" && hasChapters && expandState === "previewing" && (
          <div style={{
            padding: "14px 20px",
            marginBottom: 16,
            background: "rgba(217,119,6,0.06)",
            border: "1px solid rgba(217,119,6,0.15)",
            borderRadius: 12,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}>
            <div style={{
              width: 14, height: 14, borderRadius: "50%",
              border: "2px solid rgba(217,119,6,0.3)",
              borderTopColor: "#b45309",
              animation: "spin 0.8s linear infinite",
              flexShrink: 0,
            }} />
            <span style={{ fontSize: 13, color: "#92400e", fontWeight: 600 }}>
              Finding the right {entryBook ? "entry" : "chapter"} for each point...
            </span>
          </div>
        )}

        {tab === "outline" && sortedNote && expandState === "idle" && (
          <p role="status" data-testid="sorted-note" style={{ padding: "12px 20px", marginBottom: 16, fontSize: 14, color: "#2F5D3A", background: "rgba(63,125,78,0.08)", border: "1px solid rgba(63,125,78,0.25)", borderRadius: 12 }}>
            {sortedNote}
          </p>
        )}

        {/* Kept on the page behind the other tabs, so unsaved changes and undo survive a look at the voice profile. */}
        {showBoard && data && entryBook && expandState !== "review" && (
          <div inert={expandState === "previewing"} style={{ display: tab === "outline" ? undefined : "none", opacity: expandState === "previewing" ? 0.6 : 1 }}>
            <EntryList projectId={projectId} chapters={data.chapters} deletedCount={data.deleted_chapters} onReload={refreshProject} onContinue={() => router.push(`/project/${projectId}/generate`)} />
          </div>
        )}

        {/* In a devotional or collection the board is only for approving sorted points. Kept entries take none, so they stay off it. */}
        {showBoard && data && (!entryBook || expandState === "review") && (
          <div inert={expandState === "previewing"} style={{ display: tab === "outline" ? undefined : "none", opacity: expandState === "previewing" ? 0.6 : 1 }}>
            <OutlineEditor
              key={editorKey}
              onUnsavedChange={setOutlineUnsaved}
              onSaved={outlineSaved}
              projectId={projectId}
              initialChapters={entryBook ? data.chapters.filter((c) => !c.kept) : data.chapters}
              initialKeyPoints={data.key_points}
              onContinue={() => router.push(`/project/${projectId}/generate`)}
              proposal={proposal}
              onProposalSaved={proposalSaved}
              onProposalCancelled={proposalCancelled}
            />
          </div>
        )}

        {tab === "outline" && !showBoard && entryBook && <WriteByHand projectId={projectId} />}
        {tab === "outline" && !showBoard && !entryBook && (
          <EmptyState
            message="No outline yet. Run analysis and the chapters will surface."
            actionLabel="Re-analyze"
            onAction={runAnalysis}
          />
        )}

        {/* Voice Profile tab */}
        {tab === "voice" && (
          <GlassCard style={{ padding: 32 }}>
            <PanelTitle>Voice Profile</PanelTitle>
            {data?.voice_profile?.verdict && (
              <p style={{
                marginTop: 20,
                fontFamily: "var(--font-lora), serif",
                fontStyle: "italic",
                fontSize: 26,
                lineHeight: 1.3,
                color: "#2C2419",
                maxWidth: 640,
              }}>
                {asText(data.voice_profile.verdict)}
              </p>
            )}
            {data?.voice_profile ? (
              <div className="ds-voice-grid" style={{ marginTop: 16, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div>
                  <label style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 600, color: "#a0978a", letterSpacing: "0.08em" }}>
                    Tone
                  </label>
                  <p style={{ fontSize: 14, color: "#191816", marginTop: 4 }}>
                    {asText(data.voice_profile.tone)}
                  </p>
                </div>
                <div>
                  <label style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 600, color: "#a0978a", letterSpacing: "0.08em" }}>
                    Vocabulary Level
                  </label>
                  <p style={{ fontSize: 14, color: "#191816", marginTop: 4 }}>
                    {asText(data.voice_profile.vocabulary_level)}
                  </p>
                </div>
                <div>
                  <label style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 600, color: "#a0978a", letterSpacing: "0.08em" }}>
                    Formality
                  </label>
                  <p style={{ fontSize: 14, color: "#191816", marginTop: 4 }}>
                    {asText(data.voice_profile.formality_score)}/5
                  </p>
                </div>
                {asList(data.voice_profile.signature_phrases).length > 0 && (
                  <div>
                    <label style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 600, color: "#a0978a", letterSpacing: "0.08em" }}>
                      Signature Phrases
                    </label>
                    <div style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {asList(data.voice_profile.signature_phrases).map((p, i) => (
                        <span key={i} style={{
                          fontSize: 12,
                          padding: "2px 8px",
                          background: "rgba(180,83,9,0.08)",
                          borderRadius: 12,
                          color: "#7a7369",
                        }}>
                          {p}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {asList(data.voice_profile.avoid).length > 0 && (
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 600, color: "#B3352C", letterSpacing: "0.08em" }}>
                      Never in this voice
                    </label>
                    <div style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {asList(data.voice_profile.avoid).map((a, i) => (
                        <span key={i} style={{
                          fontSize: 12,
                          padding: "2px 8px",
                          background: "rgba(179,53,44,0.07)",
                          borderRadius: 12,
                          color: "#8a4a44",
                          textDecoration: "line-through",
                          textDecorationColor: "rgba(179,53,44,0.4)",
                        }}>
                          {a}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p style={{ color: "#a0978a", marginTop: 16 }}>No voice profile yet.</p>
            )}
          </GlassCard>
        )}
      </div>
      {showUpgrade && <InkUpgradeModal reason={upgradeReason} onClose={() => setShowUpgrade(false)} />}
    </PageShell>
  );
}
