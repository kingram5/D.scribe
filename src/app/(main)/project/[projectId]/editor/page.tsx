"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Chapter, ChapterContent } from "@/types";
import { isEntryBook, readingOrder } from "@/lib/book-format";
import Link from "next/link";
import PageShell from "@/components/ui/PageShell";
import Spinner from "@/components/ui/Spinner";
import EmptyState from "@/components/ui/EmptyState";
import TipTapEditor, { TipTapSelection, TipTapEditorHandle, textToHtml } from "@/components/editor/TipTapEditor";
import { ENTRY_WRITING_MESSAGE } from "@/lib/entry-writing-message";
import MagicEditBubble from "@/components/editor/MagicEditBubble";
import RewritePromptBar from "@/components/editor/RewritePromptBar";
import VoiceMatchBadge from "@/components/editor/VoiceMatchBadge";
import InkUpgradeModal from "@/components/ui/InkUpgradeModal";
import { useInkGuard } from "@/hooks/useInkGuard";
import { usePrStepRunner, type PrStep } from "@/hooks/usePrStepRunner";
import { useChapterEdits } from "@/hooks/useChapterEdits";
import { setGenerationBusy, setUnsavedEdits } from "@/lib/generation-guard";
import VersionHistoryPanel from "@/components/editor/VersionHistoryPanel";
import { hasKeepableEdits, restoreBlockedReason } from "@/lib/version-history";
import { restoreChapterVersion } from "@/lib/version-restore";

export default function EditorPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const [chapters, setChapters] = useState<
    (Chapter & { latest_content?: ChapterContent })[]
  >([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const activeIdxRef = useRef(0);
  activeIdxRef.current = activeIdx;
  const [textStylesOpen, setTextStylesOpen] = useState(false);
  // A devotional or collection: short entries, each complete on its own.
  const [entryBook, setEntryBook] = useState(false);
  const many = entryBook ? "entries" : "chapters";
  const [loading, setLoading] = useState(true);
  const [entriesFailed, setEntriesFailed] = useState(false);
  const [selection, setSelection] = useState<TipTapSelection | null>(null);
  const [isRewriting, setIsRewriting] = useState(false);
  const [rewriteError, setRewriteError] = useState<string | null>(null);
  const editorRef = useRef<TipTapEditorHandle>(null);
  const preRewriteContentRef = useRef<string>("");

  const onSaved = useCallback((chapterId: string, data: ChapterContent) => {
    setChapters((prev) => prev.map((ch) => ch.id === chapterId
      ? { ...ch, latest_content: data, status: "edited" as const } : ch));
  }, []);
  const { content, saved, saving, saveError, dirty, loadChapter, handleContentChange, refreshChapter, saveContent, holdSaves, releaseSaves, replaceFromServer } = useChapterEdits(onSaved);
  const wordCount = content.split(/\s+/).filter(Boolean).length;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [magicEditing, setMagicEditing] = useState(false);

  const fetchChapters = useCallback(async () => {
    try {
      const res = await fetch(`/api/project/${projectId}`);
      const project = await res.json();
      setEntryBook(isEntryBook(project));
      const chs: Chapter[] = readingOrder(project, project.chapters || []);

      // A book of many entries is read in one request. If that fails nothing is
      // shown: an entry that didn't load must never look like an empty one.
      let texts: Map<string, ChapterContent> | null = null;
      if (isEntryBook(project)) {
        const all = await fetch(`/api/project/${projectId}/entries`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        if (!all) { setEntriesFailed(true); return; }
        texts = new Map((all.contents as ChapterContent[]).map((c) => [c.chapter_id, c]));
      }

      // Fetch latest content for each chapter in parallel
      const withContent = await Promise.all(
        chs.map(async (ch) => {
          if (texts) return { ...ch, latest_content: texts.get(ch.id) };
          const contentRes = await fetch(`/api/chapter-content/${ch.id}`);
          const contentData = await contentRes.json();
          // API returns the ChapterContent object directly (with content, word_count, version fields)
          const hasContent = contentData.content && contentData.word_count > 0;
          return {
            ...ch,
            latest_content: hasContent
              ? (contentData as ChapterContent)
              : undefined,
          };
        })
      );

      setChapters(withContent);
      const asked = new URLSearchParams(window.location.search).get("chapter");
      const at = isEntryBook(project) ? Math.max(0, withContent.findIndex((ch) => ch.id === asked)) : 0;
      if (withContent.length > 0) {
        setActiveIdx(at);
        loadChapter(withContent[at].id, withContent[at].latest_content?.content ?? "");
      }
    } catch {
      // leave loading state, show empty chapters list
    } finally {
      setLoading(false);
    }
  }, [projectId, loadChapter]);

  useEffect(() => {
    fetchChapters();
  }, [fetchChapters]);

  // Final Draft (flow v2, Kyle 9/28): after the interview, the revision and the
  // final check run here, and each chapter swaps in as its rewrite lands.
  const { showUpgrade, setShowUpgrade, guardedFetch } = useInkGuard();
  const openUpgrade = useCallback(() => setShowUpgrade(true), [setShowUpgrade]);
  const pr = usePrStepRunner(guardedFetch, openUpgrade);
  const [revision, setRevision] = useState<{ runId: string; stage: PrStep | "done" } | null>(null);
  const [rejectedFinalEdits, setRejectedFinalEdits] = useState(0);
  const [revisedReady, setRevisedReady] = useState<string | null>(null);
  const revisingRef = useRef(false);

  /** Pull one chapter's newest text after its rewrite lands. */
  const reloadChapter = useCallback(async (chapterId: string) => {
    const data = await fetch(`/api/chapter-content/${chapterId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!data?.content) return;
    if (!refreshChapter(chapterId, data.content)) setRevisedReady(chapterId);
    setChapters((prev) => prev.map((ch) => ch.id === chapterId ? { ...ch, latest_content: data } : ch));
  }, [refreshChapter]);

  useEffect(() => {
    if (revisingRef.current) return;
    let alive = true;
    fetch(`/api/publisher-ready/run?project_id=${projectId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(async (d) => {
        const run = d?.run;
        if (!alive || !run || !["revising", "checking"].includes(run.status) || revisingRef.current) return;
        revisingRef.current = true;
        const chs: { id: string; chapter_number: number }[] = d.chapters ?? [];
        const passes: { chapter_id: string; step: string }[] = d.passes ?? [];
        const todo = (step: string) => chs.filter((c) => !passes.some((p) => p.chapter_id === c.id && p.step === step));
        setRevision({ runId: run.id, stage: "revise" });
        if (!(await pr.runStep(run.id, "revise", todo("revise"), reloadChapter))) { revisingRef.current = false; return; }
        if (!alive) return;
        setRevision({ runId: run.id, stage: "final" });
        if (!(await pr.runStep(run.id, "final", todo("final"), async (id, result) => {
          if (result && typeof result === "object" && "rejected" in result && typeof result.rejected === "number") { const count = result.rejected; setRejectedFinalEdits((n) => n + count); }
          await reloadChapter(id);
        }))) { revisingRef.current = false; return; }
        if (!alive) return;
        const completed = await guardedFetch("/api/publisher-ready/run", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ run_id: run.id, action: "complete" }),
        });
        if (!completed.ok) throw new Error("The final draft's completion could not be saved. Reload progress before retrying.");
        if (alive) setRevision({ runId: run.id, stage: "done" });
        revisingRef.current = false;
      })
      .catch((err) => {
        revisingRef.current = false;
        if (alive) pr.setError(err instanceof Error ? err.message : "The revision could not finish. Reload progress before retrying.");
      });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per project; the runner is stable
  }, [projectId]);

  useEffect(() => {
    setGenerationBusy(pr.running ? "Your final draft is still being written" : null);
    return () => setGenerationBusy(null);
  }, [pr.running]);

  useEffect(() => {
    setUnsavedEdits(dirty ? "You have unsaved chapter edits" : null);
    return () => setUnsavedEdits(null);
  }, [dirty]);

  // Version history: restore runs only when nothing in this tab can save over
  // it; the server separately refuses while a generation or a Publisher-Ready
  // step is writing this chapter.
  const historyBlockedReason = restoreBlockedReason({
    saving,
    rewriting: isRewriting,
    magicEditing,
    revisionRunning: !!pr.running || (!!revision && revision.stage !== "done" && !pr.error),
  });
  const restoreVersion = useCallback(async (chapterId: string, version: number) => {
    const result = await restoreChapterVersion({
      chapterId,
      version,
      edits: { holdSaves, releaseSaves, replaceFromServer },
      onLatest: (id, latest) => {
        // Swap the editor text outside the undo history, so Ctrl+Z / Undo can't
        // bring the pre-restore text back as an unsaved draft. (The earlier
        // undo steps map onto a fully replaced document and drop out.)
        editorRef.current?.getEditor()?.chain()
          .setMeta("addToHistory", false)
          .setContent(textToHtml(latest.content), { emitUpdate: false })
          .run();
        // latest_content drives the v{N} chip, the Voice-Match badge (keyed on
        // version) and what a chapter switch loads.
        setChapters((prev) => prev.map((ch) => ch.id === id ? { ...ch, latest_content: latest, status: "edited" as const } : ch));
        setRevisedReady((r) => (r === id ? null : r));
        setSelection(null);
      },
    });
    return result;
  }, [holdSaves, releaseSaves, replaceFromServer]);

  function switchChapter(idx: number) {
    const ch = chapters[idx];
    if (!ch || isRewriting) return;
    activeIdxRef.current = idx;
    setActiveIdx(idx);
    setSelection(null);
    loadChapter(ch.id, ch.latest_content?.content ?? "");
  }

  if (loading) {
    return (
      <PageShell projectId={projectId} currentStep="editor">
        <Spinner />
      </PageShell>
    );
  }

  if (entriesFailed) {
    return (
      <PageShell projectId={projectId} currentStep="editor">
        <EmptyState message="Your entries didn't load. Nothing is lost. Wait a minute and try again." actionLabel="Try again" onAction={() => window.location.reload()} />
      </PageShell>
    );
  }

  if (chapters.length === 0) {
    return (
      <PageShell projectId={projectId} currentStep="editor">
        <EmptyState
          message={entryBook ? "Nothing to edit until an entry is written." : "Nothing to edit until a chapter is written."}
          actionLabel={entryBook ? "Add my writing" : "Generate Chapters"}
          onAction={() => router.push(`/project/${projectId}/${entryBook ? "writing" : "generate"}`)}
        />
      </PageShell>
    );
  }

  const activeChapter = chapters[activeIdx];
  const totalWords = chapters.reduce((sum, ch) => sum + (ch.latest_content?.word_count || 0), 0);
  const chaptersWithContent = chapters.filter(ch => ch.latest_content && ch.latest_content.word_count > 0).length;
  const readingTime = Math.max(1, Math.round(wordCount / 250));

  // Convert chapter number to roman numeral
  function toRoman(num: number): string {
    const vals = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
    const syms = ["M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"];
    let result = "";
    for (let i = 0; i < vals.length; i++) {
      while (num >= vals[i]) {
        result += syms[i];
        num -= vals[i];
      }
    }
    return result;
  }

  return (
    <PageShell projectId={projectId} currentStep="editor">
      {showUpgrade && <InkUpgradeModal onClose={() => setShowUpgrade(false)} />}
      {historyOpen && activeChapter && (
        <VersionHistoryPanel
          key={activeChapter.id}
          chapter={activeChapter}
          entries={entryBook}
          onClose={() => setHistoryOpen(false)}
          unsaved={hasKeepableEdits(saved, content)}
          blockedReason={historyBlockedReason}
          onSaveEdits={saveContent}
          onRestore={(version) => restoreVersion(activeChapter.id, version)}
        />
      )}
      {/* Final Draft: the revision landing chapter by chapter after the interview. */}
      {revision && (revision.stage !== "done" || pr.error) && (
        <div role="status" style={{
          margin: "0 clamp(16px, 4vw, 40px) 12px", padding: "12px 16px", borderRadius: 12,
          background: "rgba(193,122,71,0.1)", border: "1px solid rgba(193,122,71,0.3)",
          display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, fontSize: 14, color: "var(--text-primary)",
        }}>
          {pr.running && <Spinner />}
          <span style={{ fontWeight: 600 }}>
            {pr.error
              ? `The revision stopped: ${pr.error}`
              : revision.stage === "revise"
                ? `Putting your answers into the book · ${pr.progress.done} of ${pr.progress.total} ${many}`
                : `Final check · ${pr.progress.done} of ${pr.progress.total} ${many}`}
          </span>
          {!pr.error && <span style={{ color: "var(--text-secondary)" }}>{entryBook ? "Entries" : "Chapters"} update here as each one lands. Keep this tab open.</span>}
          {pr.error && (
            <button onClick={() => window.location.reload()} style={{ fontSize: 13, fontWeight: 600, padding: "6px 12px", borderRadius: 8, border: "none", background: "var(--ds-accent-500, #C17A47)", color: "#fff", cursor: "pointer" }}>
              Try again
            </button>
          )}
        </div>
      )}
      {rejectedFinalEdits > 0 && <div role="status" style={{ padding: "8px 24px" }}>Final check preserved the original quotations and skipped {rejectedFinalEdits} suggested edits. Review those passages before publishing.</div>}
      {revisedReady && chapters[activeIdx]?.id === revisedReady && (
        <div role="status" style={{ margin: "0 clamp(16px, 4vw, 40px) 12px", fontSize: 13, color: "var(--text-secondary)", display: "flex", gap: 10, alignItems: "center" }}>
          The revised version of this chapter is ready. Your unsaved edits are still on screen.
          <button onClick={() => {
            const ch = chapters[activeIdx];
            if (ch?.latest_content && window.confirm("Replace your unsaved edits with the revision?")) {
              // Keep the draft until the author explicitly chooses this replacement.
              handleContentChange(ch.latest_content.content);
            } else return;
            setRevisedReady(null);
          }} style={{ border: "none", background: "none", color: "#A05526", fontWeight: 700, cursor: "pointer", padding: 0, fontSize: 13 }}>
            Load the revision
          </button>
        </div>
      )}
      {saveError && <div role="alert" style={{ padding: "8px 24px", color: "#b91c1c" }}>{saveError}</div>}
      {isRewriting && (
        <div style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 100,
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "12px 40px",
          background: "rgba(193,122,71,0.95)",
          backdropFilter: "blur(8px)",
        }}>
          <div style={{
            width: 14, height: 14, borderRadius: "50%",
            border: "2px solid rgba(255,255,255,0.4)",
            borderTopColor: "#fff",
            animation: "spin 0.8s linear infinite",
            flexShrink: 0,
          }} />
          <span style={{
            fontSize: 13,
            fontWeight: 600,
            color: "#fff",
            fontFamily: "var(--font-manrope), sans-serif",
          }}>
            Applying your notes...
          </span>
        </div>
      )}
      <style>{`
        @media (min-width: 769px) {
          html, body { overflow: hidden; }
          .ds-editor-sidebar { overflow: hidden; }
          .ds-editor-chapter-strip { display: none !important; }
        }
        @media (max-width: 768px) {
          html, body { overflow: auto; }
          .ds-editor-layout {
            flex-direction: column !important;
            overflow: visible !important;
            height: auto !important;
            min-height: 0 !important;
          }
          .ds-editor-sidebar {
            width: 100% !important;
            min-width: 0 !important;
            max-height: none !important;
            height: auto !important;
            flex: 0 0 auto !important;
            overflow: visible !important;
            border-right: none !important;
            border-bottom: 1px solid var(--ds-card-border);
          }
          .ds-editor-chapter-list { display: none !important; }
          .ds-editor-sidebar-stats { display: none !important; }
          .ds-editor-sidebar-brand { display: none !important; }
          .ds-editor-chapter-strip { display: flex !important; }
          .ds-editor-main {
            flex: 0 0 auto !important;
            width: 100% !important;
            min-height: 0 !important;
            overflow: visible !important;
            position: static !important;
          }
          .ds-paper-area {
            flex: 0 0 auto !important;
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            padding: 4px 4px !important;
          }
          .ds-editor-paper-surface {
            min-height: 55vh !important;
            overflow: visible !important;
          }
          .ds-paper-margin-line { display: none !important; }
          .ds-paper-header {
            padding: 22px 14px 0 !important;
          }
          .ds-paper-header h1 {
            font-size: 26px !important;
          }
          .ds-paper-body {
            padding: 0 14px 32px !important;
          }
          .ds-editor-project-card {
            margin: 8px 12px 0 !important;
            padding: 10px 12px !important;
          }
          .ds-editor-float-toolbar { display: none !important; }
          .ds-editor-stats-bar { display: none !important; }
        }
      `}</style>
      <div className="ds-editor-layout" style={{
        display: "flex",
        height: "calc(100dvh - 56px)",
        overflow: "hidden",
        background: "var(--env-bg)",
      }}>

        {/* ===== LEFT SIDEBAR ===== */}
        <div className="ds-editor-sidebar" data-tut="editor-chapters" style={{
          width: 340,
          minWidth: 340,
          background: "var(--ds-card-bg)",
          borderRight: "1px solid var(--ds-card-border)",
          display: "flex",
          flexDirection: "column",
        }}>

          {/* Sidebar Header */}
          <div className="ds-editor-sidebar-brand" style={{
            padding: "20px 24px 16px",
            borderBottom: "1px solid var(--ds-card-border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{
                width: 28,
                height: 28,
                borderRadius: 6,
                background: "linear-gradient(135deg, #C17A47 0%, #A86230 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 14,
                fontWeight: 700,
                color: "var(--text-primary)",
                fontFamily: "var(--font-playfair), var(--font-lora), serif",
              }}>
                D
              </div>
              <div>
                <span style={{
                  fontSize: 15,
                  fontWeight: 600,
                  color: "var(--text-primary)",
                  fontFamily: "var(--font-manrope), sans-serif",
                  letterSpacing: "-0.01em",
                }}>D.scribe</span>
                <span style={{
                  fontSize: 11,
                  color: "var(--text-secondary)",
                  marginLeft: 6,
                  fontFamily: "var(--font-manrope), sans-serif",
                  fontWeight: 500,
                }}>Studio</span>
              </div>
            </div>
            <button
              onClick={saveContent}
              disabled={saving || !content.trim()}
              title="Save manuscript"
              style={{
                width: 32,
                height: 32,
                borderRadius: 6,
                border: "1px solid var(--ds-card-border)",
                background: "var(--ds-input-bg)",
                color: "var(--text-secondary)",
                cursor: saving || !content.trim() ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                opacity: saving || !content.trim() ? 0.4 : 1,
                transition: "all 0.2s ease",
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </button>
          </div>

          {/* Project Card */}
          <div className="ds-editor-project-card" style={{
            margin: "16px 16px 0",
            padding: "14px 16px",
            borderRadius: 10,
            background: "var(--ds-input-bg)",
            border: "1px solid var(--ds-card-border)",
          }}>
            <div style={{
              fontSize: 9,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.12em",
              color: "#C17A47",
              marginBottom: 6,
              fontFamily: "var(--font-manrope), sans-serif",
            }}>
              Current Project
            </div>
            <div style={{
              fontSize: 14,
              fontWeight: 600,
              color: "var(--text-primary)",
              fontFamily: "var(--font-playfair), var(--font-lora), serif",
              lineHeight: 1.3,
              marginBottom: 8,
            }}>
              {activeChapter?.title ? (entryBook ? activeChapter.title : `Chapter ${activeChapter.chapter_number}`) : "Untitled"}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {saved ? (
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#059669" }} />
                  <span style={{ fontSize: 11, color: "var(--text-secondary)", fontFamily: "var(--font-manrope), sans-serif" }}>Saved to editorial memory</span>
                </div>
              ) : (
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#C17A47" }} />
                  <span style={{ fontSize: 11, color: "var(--text-secondary)", fontFamily: "var(--font-manrope), sans-serif" }}>
                    {saving ? "Saving..." : "Unsaved changes"}
                  </span>
                </div>
              )}
              <span style={{
                fontSize: 10,
                color: "var(--text-tertiary)",
                fontFamily: "var(--font-geist-mono), monospace",
                background: "var(--ds-input-bg)",
                padding: "2px 6px",
                borderRadius: 4,
              }}>
                DRAFT
              </span>
            </div>
          </div>

          {/* Chapter List — desktop only; mobile uses the strip above the paper */}
          <div className="ds-editor-chapter-list" style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
          }}>
          <div style={{
            padding: "20px 16px 8px",
          }}>
            <div style={{
              fontSize: 9,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.14em",
              color: "var(--text-tertiary)",
              marginBottom: 12,
              fontFamily: "var(--font-manrope), sans-serif",
            }}>
              Manuscript
            </div>
          </div>

          <div style={{
            flex: 1,
            overflowY: "auto",
            padding: "0 16px 16px",
          }}>
            {chapters.map((ch, i) => {
              const isActive = i === activeIdx;
              const chNum = String(ch.chapter_number).padStart(2, "0");
              const chWords = ch.latest_content?.word_count || 0;
              const isLast = i === chapters.length - 1;
              return (
                <div key={ch.id} style={{ position: "relative" }}>
                  {/* Vertical connecting line */}
                  {!isLast && (
                    <div style={{
                      position: "absolute",
                      left: 19,
                      top: 40,
                      bottom: -8,
                      width: 1,
                      background: "var(--ds-card-border)",
                    }} />
                  )}
                  <button
                    onClick={() => switchChapter(i)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      width: "100%",
                      padding: "10px 12px",
                      marginBottom: 4,
                      borderRadius: 8,
                      border: isActive ? "1px solid rgba(193,122,71,0.4)" : "1px solid transparent",
                      background: isActive ? "rgba(193,122,71,0.12)" : "transparent",
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "all 0.15s ease",
                      position: "relative",
                      zIndex: 1,
                    }}
                    onMouseEnter={(e) => {
                      if (!isActive) {
                        e.currentTarget.style.background = "var(--ds-input-bg)";
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isActive) {
                        e.currentTarget.style.background = "transparent";
                      }
                    }}
                  >
                    {/* Chapter number square */}
                    <div style={{
                      width: 38,
                      height: 38,
                      minWidth: 38,
                      borderRadius: 8,
                      background: isActive ? "rgba(193,122,71,0.2)" : "var(--ds-input-bg)",
                      border: isActive ? "1px solid rgba(193,122,71,0.3)" : "1px solid var(--ds-card-border)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 13,
                      fontWeight: 700,
                      color: isActive ? "#C17A47" : "var(--text-secondary)",
                      fontFamily: "var(--font-geist-mono), monospace",
                      transition: "all 0.15s ease",
                    }}>
                      {entryBook ? i + 1 : chNum}
                    </div>
                    {/* Chapter info */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{
                        fontSize: 13,
                        fontWeight: isActive ? 600 : 500,
                        color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
                        fontFamily: "var(--font-manrope), sans-serif",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        transition: "color 0.15s ease",
                      }}>
                        {ch.title}
                      </div>
                      <div style={{
                        fontSize: 11,
                        color: "var(--text-tertiary)",
                        fontFamily: "var(--font-geist-mono), monospace",
                        marginTop: 2,
                      }}>
                        {chWords > 0 ? `${chWords.toLocaleString()} words` : "No content"}
                      </div>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>

          </div>

          {/* Manuscript Stats */}
          <div className="ds-editor-sidebar-stats" style={{
            padding: "16px",
            borderTop: "1px solid var(--ds-card-border)",
          }}>
            <div style={{
              padding: "16px",
              borderRadius: 10,
              background: "var(--ds-input-bg)",
              border: "1px solid var(--ds-input-bg)",
            }}>
              <div style={{
                fontSize: 32,
                fontWeight: 700,
                color: "var(--text-primary)",
                fontFamily: "var(--font-manrope), sans-serif",
                lineHeight: 1,
              }}>
                {totalWords.toLocaleString()}
              </div>
              <div style={{
                fontSize: 12,
                color: "var(--text-secondary)",
                fontFamily: "var(--font-manrope), sans-serif",
                marginTop: 4,
              }}>
                words across {chaptersWithContent}/{chapters.length} {many}
              </div>
              {/* Progress bar */}
              <div style={{
                marginTop: 10,
                height: 4,
                borderRadius: 2,
                background: "var(--ds-card-border)",
                overflow: "hidden",
              }}>
                <div style={{
                  height: "100%",
                  borderRadius: 2,
                  background: chaptersWithContent === chapters.length ? "#059669" : "#C17A47",
                  width: `${chapters.length > 0 ? (chaptersWithContent / chapters.length) * 100 : 0}%`,
                  transition: "width 0.4s ease",
                }} />
              </div>
            </div>

            {/* Export link */}
            <Link
              href={`/project/${projectId}/export`}
              className={chapters.length > 0 && chaptersWithContent === chapters.length ? "ds-cta-pulse" : undefined}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                marginTop: 12,
                padding: "8px 0",
                fontSize: 12,
                fontWeight: 500,
                color: "var(--text-secondary)",
                textDecoration: "none",
                borderRadius: 6,
                border: "1px solid var(--ds-card-border)",
                background: "transparent",
                fontFamily: "var(--font-manrope), sans-serif",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "var(--ds-input-bg)";
                e.currentTarget.style.color = "var(--text-primary)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "transparent";
                e.currentTarget.style.color = "var(--text-secondary)";
              }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
                <polyline points="10 9 9 9 8 9" />
              </svg>
              Export Manuscript
            </Link>
          </div>
        </div>

        {/* ===== MAIN EDITOR AREA ===== */}
        <div className="ds-editor-main" style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          position: "relative",
          overflow: "hidden",
          background: "var(--env-bg)",
        }}>

          {/* Mobile chapter strip — above paper so it cannot be covered */}
          <div className="ds-editor-chapter-strip" style={{
            display: "none",
            flexDirection: "column",
            background: "var(--ds-card-bg)",
            borderBottom: "1px solid var(--ds-card-border)",
            position: "sticky",
            top: 0,
            zIndex: 20,
          }}>
            <div style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              padding: "6px 12px 4px 16px",
            }}>
              <span style={{
                fontSize: 9,
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.14em",
                color: "var(--text-tertiary)",
                fontFamily: "var(--font-manrope), sans-serif",
              }}>
                {entryBook ? "Entries" : "Chapters"}
              </span>
              {/* Phone entry to Version history: the floating toolbar is hidden here. */}
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                disabled={!activeChapter}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "0 14px",
                  borderRadius: 9999,
                  border: "1px solid var(--ds-card-border)",
                  background: "var(--ds-card-bg)",
                  color: "var(--text-secondary)",
                  fontSize: 12,
                  fontWeight: 600,
                  fontFamily: "var(--font-manrope), sans-serif",
                  cursor: "pointer",
                }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 2.64-6.36L3 8" /><polyline points="3 3 3 8 8 8" /><polyline points="12 7 12 12 15.5 14" /></svg>
                Version history
              </button>
            </div>
            <div style={{
              display: "flex",
              gap: 8,
              overflowX: "auto",
              padding: "0 16px 12px",
              WebkitOverflowScrolling: "touch",
            }}>
              {chapters.map((ch, i) => {
                const isActive = i === activeIdx;
                const chNum = String(ch.chapter_number).padStart(2, "0");
                return (
                  <button
                    key={ch.id}
                    onClick={() => switchChapter(i)}
                    style={{
                      flex: "0 0 auto",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "10px 14px",
                      borderRadius: 9999,
                      border: isActive ? "1px solid rgba(193,122,71,0.5)" : "1px solid var(--ds-card-border)",
                      background: isActive ? "rgba(193,122,71,0.14)" : "var(--ds-card-bg)",
                      cursor: "pointer",
                      maxWidth: 220,
                    }}
                  >
                    <span style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: isActive ? "#C17A47" : "var(--text-secondary)",
                      fontFamily: "var(--font-geist-mono), monospace",
                    }}>
                      {entryBook ? i + 1 : chNum}
                    </span>
                    <span style={{
                      fontSize: 13,
                      fontWeight: isActive ? 600 : 500,
                      color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
                      fontFamily: "var(--font-manrope), sans-serif",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}>
                      {ch.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Floating Stats Bar — top center */}
          <div className="ds-editor-stats-bar" style={{
            position: "absolute",
            top: 16,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 10,
            display: "flex",
            alignItems: "center",
            gap: 16,
            padding: "8px 20px",
            borderRadius: 40,
            background: "var(--ds-card-bg)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            border: "1px solid var(--ds-card-border)",
            boxShadow: "0 4px 20px rgba(0,0,0,0.25)",
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
              </svg>
              <span style={{
                fontSize: 12,
                fontWeight: 600,
                color: "var(--text-primary)",
                fontFamily: "var(--font-geist-mono), monospace",
              }}>
                {wordCount.toLocaleString()}
              </span>
              <span style={{ fontSize: 11, color: "var(--text-tertiary)", fontFamily: "var(--font-manrope), sans-serif" }}>
                words
              </span>
            </div>
            <div style={{ width: 1, height: 14, background: "var(--ds-card-border)" }} />
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
              </svg>
              <span style={{
                fontSize: 12,
                fontWeight: 600,
                color: "var(--text-primary)",
                fontFamily: "var(--font-geist-mono), monospace",
              }}>
                {readingTime}
              </span>
              <span style={{ fontSize: 11, color: "var(--text-tertiary)", fontFamily: "var(--font-manrope), sans-serif" }}>
                min read
              </span>
            </div>
            {activeChapter?.latest_content && (
              <>
                <div style={{ width: 1, height: 14, background: "var(--ds-card-border)" }} />
                <span style={{
                  fontSize: 10,
                  fontWeight: 600,
                  color: "var(--text-tertiary)",
                  fontFamily: "var(--font-geist-mono), monospace",
                  letterSpacing: "0.05em",
                }}>
                  v{activeChapter.latest_content.version}
                </span>
                <div style={{ width: 1, height: 14, background: "var(--ds-card-border)" }} />
                {/* Nothing to match on a kept entry: it is the author's own voice. */}
                {activeChapter.kept ? (
                  <span style={{ fontSize: 11, color: "var(--ds-success)", fontFamily: "var(--font-manrope), sans-serif", fontWeight: 600 }}>Kept as you wrote it</span>
                ) : <VoiceMatchBadge
                  chapterId={activeChapter.id}
                  contentVersion={activeChapter.latest_content.version}
                  cachedScores={activeChapter.latest_content.generation_params?.scores ?? null}
                />}
              </>
            )}
          </div>

          {/* Floating Toolbar — left edge, vertically centered */}
          <div className="ds-editor-float-toolbar" style={{
            position: "absolute",
            left: 20,
            top: "50%",
            transform: "translateY(-50%)",
            zIndex: 10,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 2,
            padding: "8px 6px",
            borderRadius: 12,
            background: "var(--ds-card-bg)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            border: "1px solid var(--ds-card-border)",
            boxShadow: "0 4px 20px rgba(0,0,0,0.25)",
          }}>
            {/* Text style, bold, italic and quote put markers in the text, and a kept entry prints exactly what is typed. */}
            {!activeChapter?.kept && <>
            <button style={{
              width: 36,
              height: 36,
              borderRadius: 8,
              border: "none",
              background: "transparent",
              color: "var(--text-secondary)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 15,
              fontWeight: 700,
              fontFamily: "var(--font-playfair), var(--font-lora), serif",
              transition: "all 0.15s ease",
            }}
              title="Text styles"
              onClick={() => setTextStylesOpen((v) => !v)}
              onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ds-card-border)"; e.currentTarget.style.color = "var(--text-primary)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--text-secondary)"; }}
            >
              A
            </button>
            {textStylesOpen && !activeChapter?.kept && (
              <div style={{
                position: "absolute",
                left: "calc(100% + 10px)",
                top: 4,
                display: "flex",
                flexDirection: "column",
                gap: 2,
                padding: 6,
                borderRadius: 12,
                background: "var(--ds-card-bg)",
                backdropFilter: "blur(12px)",
                WebkitBackdropFilter: "blur(12px)",
                border: "1px solid var(--ds-card-border)",
                boxShadow: "0 4px 20px rgba(0,0,0,0.25)",
                whiteSpace: "nowrap",
              }}>
                {([
                  { label: "Paragraph", style: { fontSize: 13 }, run: () => editorRef.current?.getEditor()?.chain().focus().setParagraph().run() },
                  { label: "Heading 2", style: { fontSize: 15, fontWeight: 700, fontFamily: "var(--font-playfair), serif" }, run: () => editorRef.current?.getEditor()?.chain().focus().toggleHeading({ level: 2 }).run() },
                  { label: "Heading 3", style: { fontSize: 13.5, fontWeight: 600, fontFamily: "var(--font-playfair), serif" }, run: () => editorRef.current?.getEditor()?.chain().focus().toggleHeading({ level: 3 }).run() },
                ] as const).map((opt) => (
                  <button
                    key={opt.label}
                    onClick={() => { opt.run(); setTextStylesOpen(false); }}
                    style={{
                      padding: "8px 14px",
                      minHeight: 36,
                      borderRadius: 8,
                      border: "none",
                      background: "transparent",
                      color: "var(--text-secondary)",
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "all 0.15s ease",
                      ...opt.style,
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ds-card-border)"; e.currentTarget.style.color = "var(--text-primary)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--text-secondary)"; }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
            {/* Bold */}
            <button style={{
              width: 36,
              height: 36,
              borderRadius: 8,
              border: "none",
              background: "transparent",
              color: "var(--text-secondary)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 14,
              fontWeight: 800,
              fontFamily: "var(--font-manrope), sans-serif",
              transition: "all 0.15s ease",
            }}
              title="Bold"
              onClick={() => editorRef.current?.getEditor()?.chain().focus().toggleBold().run()}
              onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ds-card-border)"; e.currentTarget.style.color = "var(--text-primary)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--text-secondary)"; }}
            >
              B
            </button>
            {/* Italic */}
            <button style={{
              width: 36,
              height: 36,
              borderRadius: 8,
              border: "none",
              background: "transparent",
              color: "var(--text-secondary)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 14,
              fontStyle: "italic",
              fontWeight: 600,
              fontFamily: "var(--font-playfair), var(--font-lora), serif",
              transition: "all 0.15s ease",
            }}
              title="Italic"
              onClick={() => editorRef.current?.getEditor()?.chain().focus().toggleItalic().run()}
              onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ds-card-border)"; e.currentTarget.style.color = "var(--text-primary)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--text-secondary)"; }}
            >
              I
            </button>
            {/* Divider */}
            <div style={{ width: 20, height: 1, background: "var(--ds-card-border)", margin: "4px 0" }} />
            {/* Quote */}
            <button style={{
              width: 36,
              height: 36,
              borderRadius: 8,
              border: "none",
              background: "transparent",
              color: "var(--text-secondary)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 18,
              fontWeight: 700,
              fontFamily: "var(--font-playfair), var(--font-lora), serif",
              lineHeight: 1,
              transition: "all 0.15s ease",
            }}
              title="Quote"
              onClick={() => {
                const editor = editorRef.current?.getEditor();
                if (!editor) return;
                const { state } = editor;
                const { from, to, empty, $from, $to } = state.selection;
                // Surgical quote: a selection inside ONE paragraph pulls just the
                // highlighted text out into its own blockquote, leaving the rest
                // of the paragraph in place. Cursor-only or multi-block
                // selections keep the standard whole-block toggle.
                if (empty || !$from.sameParent($to) || $from.parent.type.name !== "paragraph") {
                  editor.chain().focus().toggleBlockquote().run();
                  return;
                }
                const text = state.doc.textBetween(from, to, " ").replace(/\s+/g, " ").trim();
                if (!text) {
                  editor.chain().focus().toggleBlockquote().run();
                  return;
                }
                const quoteNode = {
                  type: "blockquote",
                  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
                };
                editor.chain().focus().deleteRange({ from, to }).run();
                const $pos = editor.state.selection.$from;
                if ($pos.parent.content.size === 0) {
                  // The selection WAS the whole paragraph: refill it and wrap.
                  editor.chain().insertContent(text).selectParentNode().toggleBlockquote().run();
                } else if ($pos.parentOffset === 0) {
                  editor.chain().insertContentAt($pos.before(), quoteNode).run();
                } else if ($pos.parentOffset === $pos.parent.content.size) {
                  editor.chain().insertContentAt($pos.after(), quoteNode).run();
                } else {
                  editor.chain().splitBlock().run();
                  editor.chain().insertContentAt(editor.state.selection.$from.before(), quoteNode).run();
                }
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ds-card-border)"; e.currentTarget.style.color = "var(--text-primary)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--text-secondary)"; }}
            >
              &ldquo;
            </button>
            {/* Divider */}
            <div style={{ width: 20, height: 1, background: "var(--ds-card-border)", margin: "4px 0" }} />
            {/* Undo */}
            <button style={{ width: 36, height: 36, borderRadius: 8, border: "none", background: "transparent", color: "var(--text-secondary)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.15s ease" }}
              title="Undo"
              onClick={() => editorRef.current?.getEditor()?.chain().focus().undo().run()}
              onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ds-card-border)"; e.currentTarget.style.color = "var(--text-primary)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--text-secondary)"; }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" /></svg>
            </button>
            {/* Redo */}
            <button style={{ width: 36, height: 36, borderRadius: 8, border: "none", background: "transparent", color: "var(--text-secondary)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.15s ease" }}
              title="Redo"
              onClick={() => editorRef.current?.getEditor()?.chain().focus().redo().run()}
              onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ds-card-border)"; e.currentTarget.style.color = "var(--text-primary)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--text-secondary)"; }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.13-9.36L23 10" /></svg>
            </button>
            </>}
            {/* Version history */}
            <button style={{ width: 36, height: 36, borderRadius: 8, border: "none", background: historyOpen ? "var(--ds-card-border)" : "transparent", color: historyOpen ? "var(--text-primary)" : "var(--text-secondary)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.15s ease" }}
              title="Version history"
              aria-label="Version history"
              onClick={() => setHistoryOpen(true)}
              onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ds-card-border)"; e.currentTarget.style.color = "var(--text-primary)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--text-secondary)"; }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 2.64-6.36L3 8" /><polyline points="3 3 3 8 8 8" /><polyline points="12 7 12 12 15.5 14" /></svg>
            </button>
            {/* Divider */}
            <div style={{ width: 20, height: 1, background: "var(--ds-card-border)", margin: "4px 0" }} />
            {/* AI Sparkle */}
            {!activeChapter?.kept && <button style={{
              width: 36,
              height: 36,
              borderRadius: 8,
              border: "none",
              background: "linear-gradient(135deg, #C17A47 0%, #A86230 100%)",
              color: "var(--text-primary)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              transition: "all 0.15s ease",
              boxShadow: "0 2px 8px rgba(193,122,71,0.3)",
            }}
              title="AI Assist"
              onMouseEnter={(e) => { e.currentTarget.style.boxShadow = "0 4px 16px rgba(193,122,71,0.5)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.boxShadow = "0 2px 8px rgba(193,122,71,0.3)"; }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2L13.09 8.26L18 6L14.74 10.91L21 12L14.74 13.09L18 18L13.09 15.74L12 22L10.91 15.74L6 18L9.26 13.09L3 12L9.26 10.91L6 6L10.91 8.26L12 2Z" />
              </svg>
            </button>}
          </div>

          {/* Paper Area — fills available height, no outer scroll */}
          <div className="ds-paper-area" style={{
            flex: 1,
            overflow: "hidden",
            padding: "20px 80px",
            display: "flex",
            justifyContent: "center",
            minHeight: 0,
          }}>
            <div style={{
              width: "100%",
              maxWidth: 840,
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
            }}>
              {/* Paper surface — fixed height, flex column */}
              <div className="ds-editor-paper-surface" data-tut="editor-page" style={{
                flex: 1,
                overflow: "hidden",
                background: "rgba(252,251,248,0.04)",
                borderRadius: 4,
                boxShadow: "0 2px 40px rgba(0,0,0,0.15), 0 0 0 1px var(--ds-input-bg)",
                position: "relative",
                display: "flex",
                flexDirection: "column",
                minHeight: 0,
              }}>
                {/* Red margin line */}
                <div className="ds-paper-margin-line" style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: 64,
                  width: 1,
                  background: "rgba(193,122,71,0.12)",
                  pointerEvents: "none",
                }} />
                {/* Second faint margin line */}
                <div className="ds-paper-margin-line" style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: 66,
                  width: 1,
                  background: "rgba(193,122,71,0.06)",
                  pointerEvents: "none",
                }} />

                {/* Chapter Header — static, never scrolls */}
                <div className="ds-paper-header" style={{ flexShrink: 0, padding: "48px 80px 0", paddingLeft: 104 }}>
                  <div style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.2em",
                    color: "#C17A47",
                    fontFamily: "var(--font-manrope), sans-serif",
                    marginBottom: 12,
                  }}>
                    {entryBook ? activeChapter?.theme || "Entry" : `Chapter ${toRoman(activeChapter?.chapter_number || 1)}`}
                  </div>
                  <h1 style={{
                    fontSize: 48,
                    fontWeight: 700,
                    color: "var(--text-primary)",
                    fontFamily: "var(--font-playfair), var(--font-lora), serif",
                    lineHeight: 1.15,
                    margin: 0,
                    letterSpacing: "-0.02em",
                  }}>
                    {activeChapter?.title || (entryBook ? "Untitled" : "Untitled Chapter")}
                  </h1>
                  <div style={{
                    marginTop: 20,
                    marginBottom: 32,
                    width: 60,
                    height: 2,
                    background: "linear-gradient(90deg, #C17A47, transparent)",
                    borderRadius: 1,
                  }} />
                </div>

                {/* Text body — only this scrolls */}
                <div className="ds-paper-body" style={{ flex: 1, overflowY: "auto", padding: "0 80px 60px", paddingLeft: 104, position: "relative" }}>
                  {activeChapter?.kept ? (
                    /* A plain box, not the rich editor: that one tidies spacing and markers as it loads. */
                    <textarea
                      key={activeChapter.id}
                      aria-label={activeChapter.title}
                      data-testid="kept-text"
                      value={content}
                      onChange={(e) => handleContentChange(e.target.value)}
                      ref={(el) => { if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; } }}
                      style={{ display: "block", width: "100%", minHeight: "40vh", boxSizing: "border-box", padding: 0, border: "none", outline: "none", resize: "none", overflow: "hidden", background: "transparent", fontFamily: "var(--font-lora), serif", fontSize: 17, lineHeight: 1.8, color: "var(--text-primary)" }}
                    />
                  ) : <>
                  <TipTapEditor
                    ref={editorRef}
                    content={content}
                    documentKey={activeChapter?.id}
                    onChange={handleContentChange}
                    onSelectionChange={setSelection}
                    editable={!isRewriting}
                    placeholder={entryBook ? "The page is yours." : "The page is yours. Write, or let Generate hand you a draft..."}
                  />
                  {!entryBook && <MagicEditBubble
                    editor={editorRef.current?.getEditor() ?? null}
                    selection={selection}
                    chapterId={activeChapter?.id || ""}
                    onBusyChange={setMagicEditing}
                    onRewritten={() => {
                      const editor = editorRef.current?.getEditor();
                      if (editor) {
                        const paragraphs: string[] = [];
                        editor.state.doc.forEach((node) => paragraphs.push(node.textContent));
                        const newContent = paragraphs.join("\n\n");
                        handleContentChange(newContent);
                        void saveContent();
                      }
                    }}
                  />}
                  </>}
                </div>
              </div>
            </div>
          </div>

          {/* Rewriting overlay */}
          {isRewriting && (
            <div style={{
              position: "absolute", top: 16, right: 24, zIndex: 20,
              display: "flex", alignItems: "center", gap: 8,
              padding: "8px 16px", borderRadius: 20,
              background: "rgba(193,122,71,0.15)", border: "1px solid rgba(193,122,71,0.3)", backdropFilter: "blur(8px)",
            }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#C17A47", animation: "pulse 1.5s infinite" }} />
              <span style={{ fontSize: 12, fontWeight: 600, color: "#C17A47", fontFamily: "var(--font-manrope), sans-serif" }}>
                Magic Rewrite in progress...
              </span>
            </div>
          )}

          {/* Rewrite error toast */}
          {rewriteError && (
            <div style={{
              position: "absolute", bottom: 80, left: "50%", transform: "translateX(-50%)", zIndex: 20,
              padding: "10px 20px", borderRadius: 10, background: "rgba(220,38,38,0.9)", color: "white",
              fontSize: 13, fontFamily: "var(--font-manrope), sans-serif", fontWeight: 500,
              boxShadow: "0 4px 16px rgba(220,38,38,0.3)",
            }}>
              {rewriteError}
            </div>
          )}

          {/* Bottom bar — rewrite input + save button, always in flow */}
          <div data-tut="editor-rewrite" className="ds-editor-actionbar" style={{
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "12px 24px",
            borderTop: "1px solid var(--ds-card-border)",
            background: "var(--env-bg)",
          }}>
            {activeChapter?.kept ? (
              <p style={{ flex: 1, margin: 0, fontSize: 13, lineHeight: 1.45, color: "var(--text-secondary)", fontFamily: "var(--font-manrope), sans-serif" }}>You wrote this one, so nothing here rewrites it. Edit it yourself anytime.</p>
            ) : entryBook ? (
              <p style={{ flex: 1, margin: 0, fontSize: 13, lineHeight: 1.45, color: "var(--text-secondary)", fontFamily: "var(--font-manrope), sans-serif" }}>{ENTRY_WRITING_MESSAGE}</p>
            ) : activeChapter && content.trim() ? (
              <RewritePromptBar
                chapterId={activeChapter.id}
                disabled={isRewriting}
                onRewriteStart={() => {
                  preRewriteContentRef.current = content;
                  setIsRewriting(true);
                  setRewriteError(null);
                }}
                onRewriteChunk={(accumulated) => {
                  handleContentChange(accumulated);
                }}
                onRewriteComplete={(finalText) => {
                  handleContentChange(finalText);
                  setIsRewriting(false);
                  void saveContent();
                }}
                onRewriteError={(error) => {
                  handleContentChange(preRewriteContentRef.current);
                  setIsRewriting(false);
                  setRewriteError(error);
                  setTimeout(() => setRewriteError(null), 5000);
                }}
              />
            ) : (
              <div style={{ flex: 1 }} />
            )}
            <button
              onClick={saveContent}
              disabled={saving || !content.trim()}
              data-tut="editor-save"
              style={{
                flexShrink: 0,
                height: 48,
                borderRadius: 9999,
                border: "none",
                background: saved
                  ? "#059669"
                  : saving
                    ? "rgba(193,122,71,0.5)"
                    : "linear-gradient(135deg, #C17A47 0%, #A86230 100%)",
                color: "#F9F7F2",
                cursor: saving || !content.trim() ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 10,
                padding: "0 28px",
                boxShadow: "0 4px 20px rgba(193,122,71,0.35)",
                transition: "all 0.2s ease",
                opacity: !content.trim() ? 0.4 : 1,
                fontFamily: "var(--font-manrope), sans-serif",
                fontSize: 14,
                fontWeight: 600,
                letterSpacing: "0.02em",
              }}
              onMouseEnter={(e) => {
                if (!saving && content.trim()) {
                  e.currentTarget.style.boxShadow = "0 6px 28px rgba(193,122,71,0.5)";
                  e.currentTarget.style.transform = "scale(1.03)";
                }
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.boxShadow = "0 4px 20px rgba(193,122,71,0.35)";
                e.currentTarget.style.transform = "scale(1)";
              }}
            >
              {saving ? (
                <>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ animation: "spin 1s linear infinite" }}>
                    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                  </svg>
                  Saving...
                </>
              ) : saved ? (
                <>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  Saved to memory
                </>
              ) : (
                <>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                    <polyline points="17 21 17 13 7 13 7 21" />
                    <polyline points="7 3 7 8 15 8" />
                  </svg>
                  Save Changes
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Keyframes + TipTap styles */}
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(4px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .ds-tiptap-editor .ProseMirror {
          outline: none;
        }
        .ds-tiptap-editor .ProseMirror ::selection {
          background: rgba(193,122,71,0.25);
        }
        .ds-magic-edit-active.ProseMirror ::selection {
          background: rgba(193,122,71,0.3) !important;
        }
        .ds-tiptap-editor .ProseMirror p.is-editor-empty:first-child::before {
          content: attr(data-placeholder);
          float: left;
          color: var(--text-tertiary);
          pointer-events: none;
          height: 0;
          font-style: italic;
        }
      `}</style>
    </PageShell>
  );
}
