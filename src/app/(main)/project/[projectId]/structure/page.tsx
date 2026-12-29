"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ENTRY_WRITING_MESSAGE } from "@/lib/entry-writing-message";
import PageShell from "@/components/ui/PageShell";
import Spinner from "@/components/ui/Spinner";
import { FORMAT_CHOICES, isEntryBook, type BookFormat } from "@/lib/book-format";
import { AUDIENCES, SCRIPTURE_AUDIENCES, TRANSLATIONS } from "@/lib/audience-profiles";

function ChevronUp() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m18 15-6-6-6 6" />
    </svg>
  );
}

function ChevronDown() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function ArrowRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  );
}

const SAVE_FAILED = "Couldn't save your structure settings. Check your connection and try again.";

export default function StructurePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [numChapters, setNumChapters] = useState(8);
  const [wordsPerChapter, setWordsPerChapter] = useState(2500);
  const [audience, setAudience] = useState("General");
  const [translation, setTranslation] = useState("");
  const [format, setFormat] = useState<BookFormat>("chapters");
  /* Sent only when the author picks one here, so saving the other settings never touches it. */
  const [formatPicked, setFormatPicked] = useState(false);
  const [hasKept, setHasKept] = useState(false);
  const savedFormat = useRef<BookFormat>("chapters");
  const entryBook = isEntryBook({ book_format: format });
  const [saving, setSaving] = useState(false);
  /* Drives the "Saved" indicator only. It used to gate the Next button, set
     from the loaded chapter count — but that column is NOT NULL with a default
     of 8, so the flag was already true on first render of every new project.
     The gate therefore never fired, Next stayed a live link, and a changed
     chapter count could be abandoned by navigating away, unwritten. */
  const [hasSaved, setHasSaved] = useState(false);
  /* True once the user actually touches a control — distinguishes "8 because
     they chose 8" from "8 because that's the column default". */
  const dirtyRef = useRef(false);

  // AUDIENCES + SCRIPTURE_AUDIENCES + TRANSLATIONS now live in @/lib/audience-profiles —
  // one source of truth shared with project creation and the AI pipeline conditioning.

  useEffect(() => {
    fetch(`/api/project/${projectId}`)
      .then((r) => r.json())
      .then((p) => {
        if (p.num_chapters) setNumChapters(p.num_chapters);
        if (p.target_words_per_chapter) setWordsPerChapter(p.target_words_per_chapter);
        if (p.audience) setAudience(p.audience);
        if (p.scripture_translation) setTranslation(p.scripture_translation);
        if (p.book_format) { setFormat(p.book_format); savedFormat.current = p.book_format; }
        setHasKept((p.chapters ?? []).some((c: { kept?: boolean }) => c.kept));
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [projectId]);

  /** Write the settings. Returns what went wrong, or null, so callers can
   *  decide whether it's safe to navigate. */
  const saveSettings = useCallback(async (): Promise<string | null> => {
    try {
      const res = await fetch(`/api/project/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          num_chapters: numChapters,
          target_words_per_chapter: wordsPerChapter,
          audience,
          ...(formatPicked ? { book_format: format } : {}),
          scripture_translation: SCRIPTURE_AUDIENCES.includes(audience) ? (translation || null) : null,
        }),
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        if (e.code !== "kept_entry") return SAVE_FAILED;
        // Writing was brought in since this page loaded: go back to the format the book has.
        setHasKept(true);
        setFormat(savedFormat.current);
        setFormatPicked(false);
        return e.error;
      }
      if (formatPicked) savedFormat.current = format;
      dirtyRef.current = false;
      setHasSaved(true);
      return null;
    } catch {
      return SAVE_FAILED;
    }
    // SCRIPTURE_AUDIENCES is a module-level constant in practice; the settings
    // are the real dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, numChapters, wordsPerChapter, audience, translation, format, formatPicked]);

  /* Auto-save settings shortly after any change. This is what actually closes
     the bug: previously only the "Commence Mapping" button persisted, so
     adjusting the chapter count and then leaving by ANY other route (footer
     Next, a step dot, the back link) silently discarded it and analysis ran on
     the stale value. */
  useEffect(() => {
    if (loading || !dirtyRef.current) return;
    const t = setTimeout(() => { void saveSettings(); }, 500);
    return () => clearTimeout(t);
  }, [loading, saveSettings]);

  /** Mark the form dirty — call from every control's change handler. */
  function touch() {
    dirtyRef.current = true;
  }

  async function commenceMapping() {
    setSaving(true);
    // Await the write before navigating so analysis can never read a stale
    // chapter count, even if the debounce hasn't fired yet.
    const failed = await saveSettings();
    if (failed) {
      setSaving(false);
      alert(failed);
      return;
    }

    // After saving project settings, update existing chapters' target_word_count
    const projectData = await fetch(`/api/project/${projectId}`).then(r => r.json()).catch(() => null);
    const existingChapters = projectData?.chapters || [];
    if (existingChapters.length > 0) {
      // A kept entry is as long as the author made it.
      await Promise.all(existingChapters.filter((ch: { kept?: boolean }) => !ch.kept).map((ch: { id: string }) =>
        fetch(`/api/project/${projectId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chapter_id: ch.id, target_word_count: wordsPerChapter }),
        })
      ));
    }

    setSaving(false);
    router.push(`/project/${projectId}/analysis`);
  }

  if (loading) {
    return (
      <PageShell projectId={projectId} currentStep="structure">
        <Spinner />
      </PageShell>
    );
  }

  const totalWords = numChapters * wordsPerChapter;
  const bookSize =
    totalWords < 20000 ? "pamphlet" :
    totalWords < 50000 ? "short book" :
    totalWords < 80000 ? "standard book" : "long book";

  /* The footer Next runs the same save-then-navigate as Commence Mapping. It
     used to be a bare link, which made it the fastest way to lose a setting.
     Nothing gates it now: every project has valid defaults, so there is no
     "unconfigured" state to protect against, which is why the old gate keyed
     off the column default and was therefore never actually on. */
  return (
    <PageShell
      projectId={projectId}
      currentStep="structure"
      onNextClick={() => { void commenceMapping(); }}
    >
      <style>{`
        @media (max-width: 768px) {
          .ds-structure-wrap { overflow-y: auto !important; padding: 16px !important; align-items: flex-start !important; }
          .ds-structure-card { padding: 24px 16px !important; border-radius: 20px !important; }
        }
      `}</style>
      <div className="ds-structure-wrap" style={{
        flex: 1,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        overflowY: "auto",
        padding: "32px 24px 48px",
      }}>
        {/* Centered card */}
        <div className="ds-structure-card" style={{
          width: "100%",
          maxWidth: 640,
          padding: 48,
          borderRadius: 32,
          background: "var(--ds-card-bg)",
          border: "1px solid var(--ds-card-border)",
          boxShadow: "0 8px 32px rgba(0,0,0,0.3)",
        }}>
          {/* Header */}
          <h1 style={{
            fontFamily: "var(--font-playfair), serif",
            fontStyle: "italic",
            fontSize: 32,
            fontWeight: 400,
            color: "var(--text-primary)",
            margin: 0,
            marginBottom: 8,
          }}>
            Structure Setup
          </h1>
          <p style={{
            fontFamily: "var(--font-manrope), sans-serif",
            fontSize: 14,
            color: "var(--text-secondary)",
            margin: 0,
            marginBottom: 32,
          }}>
            Define the structural parameters for your manuscript.
          </p>

          {/* Accent divider */}
          <div style={{
            width: 40,
            height: 1,
            background: "#C17A47",
            opacity: 0.5,
            marginBottom: 40,
          }} />

          {/* What kind of book: asked when it was created, changed here */}
          <div role="radiogroup" aria-labelledby="structure-format" style={{ borderBottom: "1px solid var(--ds-card-border)", paddingBottom: 24, marginBottom: 32 }}>
            <h2 id="structure-format" style={{ fontFamily: "var(--font-playfair), serif", fontSize: 24, fontWeight: 400, color: "var(--text-primary)", margin: 0, marginBottom: 16 }}>Kind of Book</h2>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {FORMAT_CHOICES.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  role="radio"
                  aria-checked={format === f.value}
                  disabled={hasKept && f.value === "chapters"}
                  onClick={() => { touch(); setFormat(f.value); setFormatPicked(true); }}
                  style={{
                    padding: "8px 16px",
                    fontSize: 13,
                    fontFamily: "var(--font-manrope), sans-serif",
                    fontWeight: format === f.value ? 600 : 400,
                    background: format === f.value ? "#C17A47" : "transparent",
                    color: format === f.value ? "#fff" : "var(--text-secondary)",
                    border: format === f.value ? "1px solid #C17A47" : "1px solid var(--ds-card-border)",
                    borderRadius: 8,
                    cursor: hasKept && f.value === "chapters" ? "not-allowed" : "pointer",
                    opacity: hasKept && f.value === "chapters" ? 0.45 : 1,
                    transition: "all 0.15s",
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <p style={{ fontSize: 13, lineHeight: 1.5, color: "var(--text-secondary)", fontFamily: "var(--font-manrope), sans-serif", margin: "12px 0 0" }}>
              {FORMAT_CHOICES.find((f) => f.value === format)?.hint}{entryBook && ` ${ENTRY_WRITING_MESSAGE}`}
              {hasKept && " This book holds writing you brought in, so it can't become a chapters book."}
            </p>
          </div>

          {/* Target Chapters row */}
          <div data-tut="structure-chapters" style={{
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            borderBottom: "1px solid var(--ds-card-border)",
            paddingBottom: 24,
            marginBottom: 32,
          }}>
            <div>
              <div style={{
                fontSize: 10,
                fontFamily: "var(--font-manrope), sans-serif",
                fontWeight: 700,
                textTransform: "uppercase" as const,
                letterSpacing: "0.15em",
                color: "#C17A47",
                marginBottom: 12,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}>
                <span>01</span>
                <span style={{ width: 16, height: 1, background: "#C17A47" }} />
                <span>Divisions</span>
              </div>
              <h2 style={{
                fontFamily: "var(--font-playfair), serif",
                fontSize: 24,
                fontWeight: 400,
                color: "var(--text-primary)",
                margin: 0,
              }}>{entryBook ? "Target Entries" : "Target Chapters"}</h2>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
              <span style={{
                fontFamily: "var(--font-manrope), sans-serif",
                fontWeight: 300,
                fontSize: 48,
                fontVariantNumeric: "tabular-nums",
                letterSpacing: "-0.04em",
                width: 64,
                textAlign: "right",
                color: "var(--text-primary)",
              }}>{numChapters}</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <button
                  className="ds-stepper-btn"
                  aria-label="One more chapter"
                  onClick={() => { touch(); setNumChapters(Math.min(30, numChapters + 1)); }}
                  style={{
                    width: 40, height: 32,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    border: "1px solid var(--ds-card-border)",
                    borderRadius: 4,
                    background: "transparent",
                    color: "var(--text-primary)",
                    cursor: "pointer",
                    transition: "background 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--ds-input-bg)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                ><ChevronUp /></button>
                <button
                  className="ds-stepper-btn"
                  aria-label="One fewer chapter"
                  onClick={() => { touch(); setNumChapters(Math.max(1, numChapters - 1)); }}
                  style={{
                    width: 40, height: 32,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    border: "1px solid var(--ds-card-border)",
                    borderRadius: 4,
                    background: "transparent",
                    color: "var(--text-primary)",
                    cursor: "pointer",
                    transition: "background 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--ds-input-bg)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                ><ChevronDown /></button>
              </div>
            </div>
          </div>

          {/* Words per Chapter row */}
          <div data-tut="structure-words" style={{
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            borderBottom: "1px solid var(--ds-card-border)",
            paddingBottom: 24,
            marginBottom: 32,
          }}>
            <div>
              <div style={{
                fontSize: 10,
                fontFamily: "var(--font-manrope), sans-serif",
                fontWeight: 700,
                textTransform: "uppercase" as const,
                letterSpacing: "0.15em",
                color: "#C17A47",
                marginBottom: 12,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}>
                <span>02</span>
                <span style={{ width: 16, height: 1, background: "#C17A47" }} />
                <span>Volume</span>
              </div>
              <h2 style={{
                fontFamily: "var(--font-playfair), serif",
                fontSize: 24,
                fontWeight: 400,
                color: "var(--text-primary)",
                margin: 0,
              }}>{entryBook ? "Words per Entry" : "Words per Chapter"}</h2>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
              <span style={{
                fontFamily: "var(--font-manrope), sans-serif",
                fontWeight: 300,
                fontSize: 48,
                fontVariantNumeric: "tabular-nums",
                letterSpacing: "-0.04em",
                width: 100,
                textAlign: "right",
                color: "var(--text-primary)",
              }}>{wordsPerChapter.toLocaleString()}</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <button
                  className="ds-stepper-btn"
                  aria-label="250 more words per chapter"
                  onClick={() => { touch(); setWordsPerChapter(Math.min(10000, wordsPerChapter + 250)); }}
                  style={{
                    width: 40, height: 32,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    border: "1px solid var(--ds-card-border)",
                    borderRadius: 4,
                    background: "transparent",
                    color: "var(--text-primary)",
                    cursor: "pointer",
                    transition: "background 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--ds-input-bg)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                ><ChevronUp /></button>
                <button
                  className="ds-stepper-btn"
                  aria-label="250 fewer words per chapter"
                  onClick={() => { touch(); setWordsPerChapter(Math.max(500, wordsPerChapter - 250)); }}
                  style={{
                    width: 40, height: 32,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    border: "1px solid var(--ds-card-border)",
                    borderRadius: 4,
                    background: "transparent",
                    color: "var(--text-primary)",
                    cursor: "pointer",
                    transition: "background 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--ds-input-bg)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                ><ChevronDown /></button>
              </div>
            </div>
          </div>

          {/* Book math — live manuscript estimate from chapters × words */}
          <div style={{
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            gap: 16,
            background: "linear-gradient(135deg, #C17A47 0%, #A86230 100%)",
            borderRadius: 8,
            padding: "20px 24px",
            marginBottom: 32,
          }}>
            <div>
              <div className="ds-label" style={{ color: "rgba(249,247,242,0.85)" }}>
                Estimated manuscript
              </div>
              <div className="ds-label" style={{ color: "rgba(249,247,242,0.65)", marginTop: 6 }}>
                words · about {Math.max(1, Math.round((numChapters * wordsPerChapter) / 250)).toLocaleString()} pages
              </div>
            </div>
            <span style={{
              fontFamily: "var(--font-playfair), var(--font-lora), serif",
              fontSize: 44,
              lineHeight: 1,
              color: "#F9F7F2",
              fontVariantNumeric: "tabular-nums",
            }}>
              {(numChapters * wordsPerChapter).toLocaleString()}
            </span>
          </div>

          {/* Audience selector */}
          <div data-tut="structure-audience" style={{
            borderBottom: "1px solid var(--ds-card-border)",
            paddingBottom: 24,
            marginBottom: 32,
          }}>
            <div style={{
              fontSize: 10,
              fontFamily: "var(--font-manrope), sans-serif",
              fontWeight: 700,
              textTransform: "uppercase" as const,
              letterSpacing: "0.15em",
              color: "#C17A47",
              marginBottom: 12,
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}>
              <span>03</span>
              <span style={{ width: 16, height: 1, background: "#C17A47" }} />
              <span>Audience</span>
            </div>
            <h2 style={{
              fontFamily: "var(--font-playfair), serif",
              fontSize: 24,
              fontWeight: 400,
              color: "var(--text-primary)",
              margin: 0,
              marginBottom: 16,
            }}>Target Reader</h2>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {AUDIENCES.map((a) => (
                <button
                  key={a}
                  onClick={() => { touch(); setAudience(a); }}
                  style={{
                    padding: "8px 16px",
                    fontSize: 13,
                    fontFamily: "var(--font-manrope), sans-serif",
                    fontWeight: audience === a ? 600 : 400,
                    background: audience === a ? "#C17A47" : "transparent",
                    color: audience === a ? "#fff" : "var(--text-secondary)",
                    border: audience === a ? "1px solid #C17A47" : "1px solid var(--ds-card-border)",
                    borderRadius: 8,
                    cursor: "pointer",
                    transition: "all 0.15s",
                  }}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>

          {/* Scripture translation — only for faith audiences (#11) */}
          {SCRIPTURE_AUDIENCES.includes(audience) && (
            <div style={{
              borderBottom: "1px solid var(--ds-card-border)",
              paddingBottom: 24,
              marginBottom: 32,
            }}>
              <div style={{
                fontSize: 10,
                fontFamily: "var(--font-manrope), sans-serif",
                fontWeight: 700,
                textTransform: "uppercase" as const,
                letterSpacing: "0.15em",
                color: "#C17A47",
                marginBottom: 12,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}>
                <span>04</span>
                <span style={{ width: 16, height: 1, background: "#C17A47" }} />
                <span>Scripture</span>
              </div>
              <h2 style={{
                fontFamily: "var(--font-playfair), serif",
                fontSize: 24,
                fontWeight: 400,
                color: "var(--text-primary)",
                margin: 0,
                marginBottom: 16,
              }}>Bible Translation</h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {TRANSLATIONS.map((t) => (
                  <button
                    key={t}
                    onClick={() => { touch(); setTranslation(t); }}
                    style={{
                      padding: "8px 16px",
                      fontSize: 13,
                      fontFamily: "var(--font-manrope), sans-serif",
                      fontWeight: translation === t ? 600 : 400,
                      background: translation === t ? "#C17A47" : "transparent",
                      color: translation === t ? "#fff" : "var(--text-secondary)",
                      border: translation === t ? "1px solid #C17A47" : "1px solid var(--ds-card-border)",
                      borderRadius: 8,
                      cursor: "pointer",
                      transition: "all 0.15s",
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Total estimate */}
          <div style={{
            textAlign: "center",
            fontSize: 13,
            color: "var(--text-tertiary)",
            fontFamily: "var(--font-manrope), sans-serif",
            marginBottom: 8,
          }}>
            ~{totalWords.toLocaleString()} words total ({bookSize})
          </div>

          {/* Autosave confirmation — settings persist on change now, so say so
              rather than leaving the user to guess whether it took. */}
          <div style={{
            textAlign: "center",
            fontSize: 12,
            height: 18,
            color: "var(--text-tertiary)",
            fontFamily: "var(--font-manrope), sans-serif",
            marginBottom: 22,
            opacity: hasSaved ? 1 : 0,
            transition: "opacity 0.2s",
          }}>
            Settings saved
          </div>

          {/* Commence Mapping button */}
          <button
            onClick={commenceMapping}
            disabled={saving}
            data-tut="structure-commence"
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 16,
              background: "#C17A47",
              color: "var(--text-primary)",
              padding: 16,
              paddingLeft: 32,
              paddingRight: 16,
              borderRadius: 9999,
              border: "none",
              fontFamily: "var(--font-manrope), sans-serif",
              fontSize: 15,
              fontWeight: 600,
              letterSpacing: "0.02em",
              cursor: saving ? "wait" : "pointer",
              transition: "background 0.15s",
              opacity: saving ? 0.7 : 1,
            }}
            onMouseEnter={(e) => { if (!saving) e.currentTarget.style.background = "#D98B58"; }}
            onMouseLeave={(e) => { if (!saving) e.currentTarget.style.background = "#C17A47"; }}
          >
            <span style={{ flex: 1 }}>{saving ? "Saving..." : (entryBook ? "Set Entries / Words" : "Set Chapters / Words")}</span>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: "50%",
              background: "var(--ds-input-border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}>
              <ArrowRight />
            </div>
          </button>
        </div>
      </div>
    </PageShell>
  );
}
