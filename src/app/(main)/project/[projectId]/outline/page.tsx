"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { KeyPoint, Chapter, Enrichment } from "@/types";
import { isEntryBook } from "@/lib/book-format";
import EntryList from "@/components/entries/EntryList";
import dynamic from "next/dynamic";
import GlassCard from "@/components/ui/GlassCard";
import PanelTitle from "@/components/ui/PanelTitle";
import QuoteHeart from "@/components/ui/QuoteHeart";
import PageShell from "@/components/ui/PageShell";
import Spinner from "@/components/ui/Spinner";
import EmptyState from "@/components/ui/EmptyState";

const OutlineEditor = dynamic(
  () => import("@/components/outline-editor/OutlineEditor"),
  { ssr: false }
);

interface OutlineData {
  key_points: KeyPoint[];
  chapters: Chapter[];
  book_format?: string | null;
  deleted_chapters?: number;
}

export default function OutlinePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const [data, setData] = useState<OutlineData | null>(null);
  const [loading, setLoading] = useState(true);
  const [enrichments, setEnrichments] = useState<Record<string, Enrichment[]>>({});
  const [enriching, setEnriching] = useState<string | null>(null);
  const [activeEnrichChapter, setActiveEnrichChapter] = useState<string | null>(null);
  const [enrichError, setEnrichError] = useState<string | null>(null);

  async function fetchEnrichments(chapterId: string) {
    setEnriching(chapterId);
    setEnrichError(null);
    try {
      const res = await fetch("/api/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapter_id: chapterId }),
      });
      if (res.ok) {
        const data = await res.json();
        setEnrichments((prev) => ({ ...prev, [chapterId]: data }));
        if (!data.length) setEnrichError("No verified quotes are available for this chapter yet.");
      } else {
        const e = await res.json().catch(() => ({}));
        setEnrichError((res.status === 402 && e.message) || e.error || `Couldn't find quotes (error ${res.status}). Try again.`);
      }
    } catch {
      setEnrichError("Couldn't reach the server. Check your connection and try again.");
    }
    setEnriching(null);
  }

  async function toggleEnrichment(id: string, included: boolean) {
    const res = await fetch("/api/enrich", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, included }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setEnrichError(body.error || "This quote could not be included.");
      return;
    }
    setEnrichments((prev) => {
      const updated = { ...prev };
      for (const key of Object.keys(updated)) {
        updated[key] = updated[key].map((e) =>
          e.id === id ? { ...e, included } : e
        );
      }
      return updated;
    });
  }

  useEffect(() => {
    fetch(`/api/project/${projectId}`)
      .then((r) => r.json())
      .then((project) => {
        setData({
          key_points: project.key_points || [],
          chapters: project.chapters || [],
          book_format: project.book_format,
          deleted_chapters: project.deleted_chapters,
        });
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [projectId]);

  if (loading) {
    return (
      <PageShell projectId={projectId} currentStep="outline">
        <Spinner />
      </PageShell>
    );
  }

  const hasAnalysis = (data?.key_points?.length || 0) > 0;
  const hasChapters = (data?.chapters?.length || 0) > 0;

  if (data && isEntryBook(data) && (hasChapters || data.deleted_chapters)) {
    return (
      <PageShell projectId={projectId} currentStep="outline">
        <div style={{ padding: "0 clamp(16px, 4vw, 40px) 40px" }}>
          <EntryList projectId={projectId} chapters={data.chapters} deletedCount={data.deleted_chapters ?? 0} onContinue={() => router.push(`/project/${projectId}/generate`)}
            onReload={async () => {
              const res = await fetch(`/api/project/${projectId}`);
              if (!res.ok) throw new Error("Couldn't load your entries.");
              const p = await res.json();
              setData({ key_points: p.key_points || [], chapters: p.chapters || [], book_format: p.book_format, deleted_chapters: p.deleted_chapters });
            }} />
        </div>
      </PageShell>
    );
  }

  // No analysis yet — redirect to analysis
  if (!hasAnalysis) {
    return (
      <PageShell projectId={projectId} currentStep="outline">
        <div style={{ padding: "0 40px 40px", maxWidth: 600, margin: "0 auto" }}>
          <GlassCard style={{ padding: 32, textAlign: "center" }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, color: "#FFFFFF", marginBottom: 8 }}>
              Outline
            </h1>
            <p style={{ fontSize: 14, color: "rgba(255,255,255,0.6)", marginBottom: 24, lineHeight: 1.6 }}>
              Run analysis first to extract your key ideas. The outline is built from those ideas.
            </p>
            <button
              onClick={() => router.push(`/project/${projectId}/analysis`)}
              className="nodum-btn"
              style={{ justifyContent: "center" }}
            >
              Go to Analysis
            </button>
          </GlassCard>
        </div>
      </PageShell>
    );
  }

  // Has analysis but no chapters yet
  if (!hasChapters) {
    return (
      <PageShell projectId={projectId} currentStep="outline">
        <div style={{ padding: "0 40px 40px", maxWidth: 600, margin: "0 auto" }}>
          <EmptyState
            message="No outline yet. Run analysis and the chapters will surface."
            actionLabel="Go to Analysis"
            onAction={() => router.push(`/project/${projectId}/analysis`)}
          />
        </div>
      </PageShell>
    );
  }

  const chapters = data!.chapters;
  const activeChapterEnrichments = activeEnrichChapter ? enrichments[activeEnrichChapter] || [] : [];
  const activeEnrichCh = activeEnrichChapter ? chapters.find((c) => c.id === activeEnrichChapter) : null;
  const recommendedQuotes = activeEnrichCh ? Math.max(1, Math.min(6, Math.round((activeEnrichCh.target_word_count || 1500) / 750))) : 0;
  const selectedQuoteCount = activeChapterEnrichments.filter((e) => e.included).length;

  // Has chapters — show the outline editor
  return (
    <PageShell projectId={projectId} currentStep="outline">
      <div style={{ padding: "0 40px 40px" }}>
        <OutlineEditor
          projectId={projectId}
          initialChapters={chapters}
          initialKeyPoints={data!.key_points}
          onContinue={() => router.push(`/project/${projectId}/generate`)}
        />

        {/* Enrichment Quotes Section */}
        <GlassCard style={{ padding: 32, marginTop: 24 }}>
          <PanelTitle>Enrichment Quotes</PanelTitle>
          <p style={{ fontSize: 13, color: "rgba(255,255,255,0.5)", marginTop: 4, marginBottom: 20 }}>
            Find relevant quotes from books, articles, and research to weave into each chapter.
          </p>

          {/* Chapter selector */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 20 }}>
            {chapters.map((ch) => {
              const isActive = activeEnrichChapter === ch.id;
              const hasEnrichments = (enrichments[ch.id] || []).length > 0;
              return (
                <button
                  key={ch.id}
                  className="ds-enrich-chip"
                  onClick={() => setActiveEnrichChapter(isActive ? null : ch.id)}
                  style={{
                    padding: "8px 14px",
                    fontSize: 12,
                    fontWeight: 600,
                    borderRadius: 8,
                    border: isActive
                      ? "1px solid rgba(224,93,58,0.6)"
                      : "1px solid rgba(255,255,255,0.1)",
                    background: isActive
                      ? "rgba(224,93,58,0.15)"
                      : "rgba(255,255,255,0.04)",
                    color: isActive ? "#E05D3A" : "rgba(255,255,255,0.7)",
                    cursor: "pointer",
                    transition: "all 0.15s",
                    position: "relative",
                  }}
                >
                  Ch {ch.chapter_number}: {ch.title}
                  {hasEnrichments && (
                    <span style={{
                      position: "absolute",
                      top: -4,
                      right: -4,
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: "#E05D3A",
                    }} />
                  )}
                </button>
              );
            })}
          </div>

          {/* Find quotes button + results for active chapter */}
          {activeEnrichChapter && (
            <div>
              {activeChapterEnrichments.length > 0 && (
                <p style={{ fontSize: 12, color: "rgba(255,255,255,0.6)", marginBottom: 12 }}>
                  Suggested <strong>~{recommendedQuotes}</strong> for a chapter this length — pick your favorites.{" "}
                  <span style={{ color: selectedQuoteCount > recommendedQuotes ? "#E0A35D" : "rgba(255,255,255,0.45)" }}>
                    {selectedQuoteCount} selected{selectedQuoteCount > recommendedQuotes ? " (a few more than suggested)" : ""}.
                  </span>
                </p>
              )}
              <button
                onClick={() => fetchEnrichments(activeEnrichChapter)}
                disabled={enriching === activeEnrichChapter}
                className="nodum-btn-ghost"
                style={{ marginBottom: 16 }}
              >
                {enriching === activeEnrichChapter
                  ? "Finding quotes..."
                  : activeChapterEnrichments.length > 0
                    ? "Refresh Quotes"
                    : "Find Enrichment Quotes"}
              </button>

              {enrichError && (
                <p style={{ fontSize: 12, color: "#dc2626", marginBottom: 16 }}>{enrichError}</p>
              )}

              {/* Enrichment results */}
              {activeChapterEnrichments.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {activeChapterEnrichments.map((e) => (
                    <label
                      key={e.id}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 12,
                        cursor: "pointer",
                        color: "#fff",
                        padding: 12,
                        borderRadius: "var(--radius-sm)",
                        borderLeft: e.included ? "3px solid #E05D3A" : "3px solid rgba(255,255,255,0.08)",
                        background: e.included ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.03)",
                        opacity: e.included ? 1 : 0.78,
                        transition: "all 0.15s",
                      }}
                    >
                      <QuoteHeart checked={e.included} onChange={(checked) => toggleEnrichment(e.id, checked)} />
                      <span>
                        <span style={{ display: "block", fontSize: 13, fontStyle: "italic", color: "#FFFFFF", marginBottom: 4 }}>
                          &ldquo;{e.quote_text}&rdquo;
                        </span>
                        <span style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.6)" }}>
                          — {e.source_author}, <em>{e.source_title}</em>
                        </span>
                        <span style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.4)", marginTop: 2 }}>
                          {e.relevance_note}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
        </GlassCard>
      </div>
    </PageShell>
  );
}
