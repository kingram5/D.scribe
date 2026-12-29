"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import GlassCard from "@/components/ui/GlassCard";
import PageShell from "@/components/ui/PageShell";
import { ENTRY_WRITING_MESSAGE } from "@/lib/entry-writing-message";
import { FORMAT_CHOICES, isEntryBook, type BookFormat } from "@/lib/book-format";
import { AUDIENCES, SCRIPTURE_AUDIENCES, TRANSLATIONS } from "@/lib/audience-profiles";

const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  background: "var(--ds-input-bg)",
  border: "1px solid var(--ds-input-border)",
  borderRadius: "var(--radius-sm)",
  padding: "12px 16px",
  fontSize: 16,
  color: "var(--text-primary)",
  outline: "none",
};

export default function NewProject() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [audience, setAudience] = useState<string | null>(null);
  const [format, setFormat] = useState<BookFormat>("chapters");
  const [translation, setTranslation] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Only scripture audiences get asked; anything else never sees the question and
  // never carries a value. Structure keeps its own picker for changes later.
  const needsTranslation = !!audience && SCRIPTURE_AUDIENCES.includes(audience);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!audience) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title || "Untitled Project",
          description: "",
          audience,
          book_format: format,
          scripture_translation: needsTranslation ? translation || null : null,
        }),
      });

      if (res.ok) {
        const project = await res.json();
        router.push(`/project/${project.id}/upload`);
        return;
      }
      // A failure here used to reset the button and say nothing at all, so the page simply
      // looked dead. Anything that stops a project being created has to be visible.
      let detail = "";
      try {
        const body = await res.json();
        detail = typeof body?.error === "string" ? body.error : "";
      } catch { /* non-JSON error body */ }
      setError(
        detail.includes("projects_audience_check")
          ? `"${audience}" isn't accepted by the database yet. Pick another reader for now.`
          : detail || `Couldn't create the project (error ${res.status}). Try again.`
      );
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    }
    setSubmitting(false);
  }

  return (
    <PageShell>
      {/* Scrolls on its own (Kyle 2026-11-25): the signed-in shell is locked to the
          screen on computers, so on a short laptop the Create button sat below the
          edge with no way to reach it. */}
      <div className="paper-theme ds-new-project" style={{ display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "40px 24px", flex: 1, minHeight: 0, overflowY: "auto" }}>
        <GlassCard style={{ maxWidth: 480, width: "100%", padding: 48 }}>
          <div style={{ fontSize: 11, fontFamily: "var(--font-manrope), sans-serif", fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--text-tertiary)", marginBottom: 12 }}>New Project</div>
          <h1 style={{ fontSize: 36, fontWeight: 400, fontStyle: "italic", letterSpacing: "-0.01em", color: "var(--text-primary)", marginBottom: 8, fontFamily: "var(--font-lora), serif" }}>
            Start a new project
          </h1>
          <p style={{ fontSize: 14, color: "var(--text-secondary)", lineHeight: 1.6, marginBottom: 32 }}>
            Name it now, or let it earn a title later.
          </p>

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 24 }}>
            <div>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Untitled is perfectly fine"
                style={inputStyle}
                autoFocus
              />
            </div>

            <div role="radiogroup" aria-labelledby="book-format">
              <div id="book-format" style={{ fontSize: 11, fontFamily: "var(--font-manrope), sans-serif", fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--text-tertiary)", marginBottom: 10 }}>
                What kind of book is it?
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {FORMAT_CHOICES.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    role="radio"
                    aria-checked={format === f.value}
                    onClick={() => setFormat(f.value)}
                    style={{
                      padding: "8px 14px",
                      minHeight: 36,
                      borderRadius: 9999,
                      fontSize: 13,
                      fontFamily: "var(--font-manrope), sans-serif",
                      fontWeight: format === f.value ? 600 : 400,
                      background: format === f.value ? "#C17A47" : "transparent",
                      color: format === f.value ? "#fff" : "var(--text-secondary)",
                      border: format === f.value ? "1px solid #C17A47" : "1px solid var(--ds-input-border)",
                      cursor: "pointer",
                      transition: "all 0.15s",
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <p style={{ fontSize: 11, color: "var(--text-tertiary)", marginTop: 8 }}>
                {FORMAT_CHOICES.find((f) => f.value === format)?.hint} You can change it later on the Structure step.{isEntryBook({ book_format: format }) && ` ${ENTRY_WRITING_MESSAGE}`}
              </p>
            </div>

            <div>
              <div style={{ fontSize: 11, fontFamily: "var(--font-manrope), sans-serif", fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--text-tertiary)", marginBottom: 10 }}>
                Who is this book for?
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {AUDIENCES.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setAudience(a)}
                    style={{
                      padding: "8px 14px",
                      minHeight: 36,
                      borderRadius: 9999,
                      fontSize: 13,
                      fontFamily: "var(--font-manrope), sans-serif",
                      fontWeight: audience === a ? 600 : 400,
                      background: audience === a ? "#C17A47" : "transparent",
                      color: audience === a ? "#fff" : "var(--text-secondary)",
                      border: audience === a ? "1px solid #C17A47" : "1px solid var(--ds-input-border)",
                      cursor: "pointer",
                      transition: "all 0.15s",
                    }}
                  >
                    {a}
                  </button>
                ))}
              </div>
              <p style={{ fontSize: 11, color: "var(--text-tertiary)", marginTop: 8 }}>
                Your AI collaborator specializes the whole process around this reader, starting with the brainstorm. You can change it later on the Structure step.
              </p>
            </div>

            {needsTranslation && (
              <div>
                <div style={{ fontSize: 11, fontFamily: "var(--font-manrope), sans-serif", fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--text-tertiary)", marginBottom: 10 }}>
                  Scripture translation
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {TRANSLATIONS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTranslation(translation === t ? "" : t)}
                      aria-pressed={translation === t}
                      style={{
                        padding: "8px 14px",
                        minHeight: 36,
                        borderRadius: 9999,
                        fontSize: 13,
                        fontFamily: "var(--font-manrope), sans-serif",
                        fontWeight: translation === t ? 600 : 400,
                        background: translation === t ? "#C17A47" : "transparent",
                        color: translation === t ? "#fff" : "var(--text-secondary)",
                        border: translation === t ? "1px solid #C17A47" : "1px solid var(--ds-input-border)",
                        cursor: "pointer",
                        transition: "all 0.15s",
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <p style={{ fontSize: 11, color: "var(--text-tertiary)", marginTop: 8 }}>
                  Optional. Quotes and references will use this translation.
                </p>
              </div>
            )}

            {error && (
              <p
                role="alert"
                style={{
                  fontSize: 13,
                  lineHeight: 1.5,
                  color: "#B3352C",
                  background: "rgba(179,53,44,0.08)",
                  border: "1px solid rgba(179,53,44,0.25)",
                  borderRadius: "var(--radius-sm)",
                  padding: "10px 14px",
                  margin: 0,
                }}
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || !audience}
              className="nodum-btn"
              style={{ width: "100%", justifyContent: "center", opacity: submitting || !audience ? 0.5 : 1 }}
            >
              {submitting ? "Creating..." : audience ? (format === "chapters" ? "Create & Upload Audio →" : "Create & Continue →") : "Pick your reader to continue"}
            </button>
          </form>
        </GlassCard>
      </div>
    </PageShell>
  );
}
