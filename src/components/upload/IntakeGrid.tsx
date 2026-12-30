"use client";

// The upload step's four-source intake (2026-08-09, Kyle's ruling on the Resonant inspo):
// numbered plate cards in a print-shop grid — 01 record (the cassette graphic, kept),
// 02 your files (recordings and writing) with live per-file rows, 03 YouTube, 04 brainstorm studio.
// Replaces the old 45/55 LeftPanel/RightPanel split. All engine logic arrives via props.

import TheoOrb from "@/components/ui/TheoOrb";
import CassetteTape from "./CassetteTape";
import { STATUS_COLORS, STATUS_LABELS } from "@/lib/constants";
import { isPhotoName } from "@/lib/documents/read";
import { pagePrice, textPagesMessage } from "@/lib/documents/read-pages";
import { INK_PER_PAGE, SCAN_LIMITS } from "@/lib/documents/scan";

interface IntakeGridProps {
  // record
  isRecording: boolean;
  isPaused: boolean;
  recordingError?: string;
  seconds: number;
  onToggleRecording: () => void;
  onStopRecording: () => void;
  recordings: File[];
  sentRecordings: File[];
  onRemoveRecording: (file: File) => void;
  // files
  files: File[];
  sentFiles: File[];
  onRemoveFile: (file: File) => void;
  /** Photos and scans, by file name: pages still to read, of how many. */
  pageCounts: Record<string, { left: number; total: number }>;
  /** PDFs with pages that are mostly a picture but carry text, by file name. */
  textPages: Record<string, { pages: number[]; uncheckedFrom?: number; canRead: boolean; reading: boolean }>;
  onSwitchTextPages: (file: File) => void;
  /** A small look at each photo, by file name, turned the way the writer turned it. */
  photoViews: Record<string, { url: string; turn: number }>;
  onTurnPhoto: (file: File) => void;
  uploading: boolean;
  uploadPercent?: Record<string, number>;
  uploadError?: Record<string, string>;
  progressEntries: [string, string][];
  readingFile: string | null;
  fileNotes: string[];
  dragging: boolean;
  setDragging: (v: boolean) => void;
  handleDrop: (e: React.DragEvent) => void;
  handleFileInput: (e: React.ChangeEvent<HTMLInputElement>) => void;
  // youtube
  youtubeUrl: string;
  setYoutubeUrl: (v: string) => void;
  youtubeError: string;
  setYoutubeError: (v: string) => void;
  onYoutubeFetch: () => void;
  // flow
  canInitialize: boolean;
  allDone: boolean;
  onInitialize: () => void;
  onBrainstorm: () => void;
  pausedBrainstorm?: { turn_count: number; updated_at: string } | null;
  onContinueBrainstorm?: () => void;
  onFinishPausedBrainstorm?: () => void;
  onDiscardPausedBrainstorm?: () => void;
  finishingPausedBrainstorm?: boolean;
}

/** Mono label strip across the top of every card: number + name left, state right. */
function CardTop({ l, r, hot, light }: { l: string; r: string; hot?: boolean; light?: boolean }) {
  return (
    <header
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: 12,
        fontFamily: "var(--font-geist-mono), ui-monospace, monospace",
        fontSize: 10.5,
        letterSpacing: "0.08em",
        color: light ? "rgba(249,247,242,0.55)" : "var(--text-tertiary)",
        marginBottom: 4,
      }}
    >
      <span>{l}</span>
      <b style={{ fontWeight: 700, color: hot ? "#C17A47" : "inherit", whiteSpace: "nowrap" }}>{r}</b>
    </header>
  );
}

function formatRecordingTime(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

const cardBase: React.CSSProperties = {
  border: "1px solid var(--ds-card-border, rgba(44,36,25,0.1))",
  borderRadius: 14,
  background: "var(--ds-card-bg, rgba(255,255,255,0.6))",
  padding: "20px 24px 24px",
  display: "flex",
  flexDirection: "column",
  position: "relative",
  minHeight: 0,
};

const serifH3: React.CSSProperties = {
  fontFamily: "var(--font-lora), serif",
  fontStyle: "italic",
  fontWeight: 400,
  fontSize: 24,
  lineHeight: 1.1,
  color: "var(--ds-ink)",
  letterSpacing: "-0.01em",
  margin: "14px 0 8px",
  textWrap: "balance" as never,
};

const linkButton: React.CSSProperties = {
  minHeight: 44, padding: "0 6px 0 0",
  background: "none", border: "none", cursor: "pointer",
  color: "#A05526", fontSize: 12, fontWeight: 600,
  fontFamily: "var(--font-manrope), sans-serif",
};

export default function IntakeGrid(p: IntakeGridProps) {
  const transcribing = p.progressEntries.filter(([, s]) => s === "transcribing" || s === "reading").length;
  // Files added after a batch was sent have no progress yet; they still belong on the list.
  const ledger: [string, string][] = [
    ...p.progressEntries,
    ...p.files.filter((f) => !p.progressEntries.some(([name]) => name === f.name)).map((f): [string, string] => [f.name, "staged"]),
  ];
  const failed = p.progressEntries.filter(([, s]) => s === "failed").length;
  const photos = p.files.filter((f) => isPhotoName(f.name)).map((f) => f.name);
  const rowName = (name: string) => (photos.includes(name) ? `Page ${photos.indexOf(name) + 1} · ${name}` : name);
  const sourceState = p.readingFile
    ? "OPENING"
    : p.allDone
    ? "✓ SOURCES READY"
    : failed > 0
      ? `${failed} FAILED`
      : transcribing > 0
        ? `TRANSCRIBING · ${transcribing}`
        : p.uploading
          ? "UPLOADING"
          : "DROP OR BROWSE";

  return (
    <div className="ds-intake">
      {/* ── 01 · BRAINSTORM STUDIO — the featured way in (Kyle 2026-08-09:
             "the brainstorm should really be the primarily featured option") ── */}
      <article className="ds-intake-brain" data-tut="upload-brainstorm" style={{
        ...cardBase,
        background: "radial-gradient(circle at 28% 0%, #3A3023 0%, #2C2419 55%, #241D14 100%)",
        border: "1px solid rgba(193,122,71,0.4)",
        padding: "22px 28px 26px",
      }}>
        <CardTop
          l="01 / BRAINSTORM STUDIO"
          r={p.pausedBrainstorm ? "IN PROGRESS" : "● LIVE"}
          hot
          light
        />
        <div style={{ display: "flex", alignItems: "center", gap: 26, flexWrap: "wrap", marginTop: 12 }}>
          {/* T.H.E.O's live identity: the orange orb sits straight on the brown card, no
              medallion behind it (Kyle 2026-08-09). */}
          <div style={{ flexShrink: 0, display: "grid", placeItems: "center", width: 140, height: 140 }}>
            <TheoOrb state="listening" size={64} display={128} speed={0.6} aria-label="T.H.E.O, listening" />
          </div>
          <div style={{ flex: 1, minWidth: 260 }}>
            <h3 style={{ ...serifH3, color: "#F9F7F2", fontSize: 30, margin: "0 0 8px" }}>
              {p.pausedBrainstorm ? "We left something mid-thought." : "Talk your book into existence."}
            </h3>
            <p style={{ fontSize: 14, color: "rgba(249,247,242,0.75)", lineHeight: 1.6, maxWidth: 560, margin: 0 }}>
              {p.pausedBrainstorm
                ? `Brainstorm in progress — ${p.pausedBrainstorm.turn_count} answer${p.pausedBrainstorm.turn_count === 1 ? "" : "s"}, last touched ${p.pausedBrainstorm.updated_at}.`
                : "Sit down with T.H.E.O, your ghostwriter — already tuned to this book\u2019s reader. No script, no blank page. He listens for the book inside the way you tell it."}
            </p>
          </div>
          {p.pausedBrainstorm ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, flexShrink: 0, minWidth: 200 }}>
              <button
                type="button"
                onClick={p.onContinueBrainstorm ?? p.onBrainstorm}
                style={{
                  border: "none",
                  borderRadius: 12,
                  background: "#C17A47",
                  color: "#241D14",
                  fontFamily: "var(--font-manrope), sans-serif",
                  fontSize: 16,
                  fontWeight: 700,
                  padding: "17px 26px",
                  cursor: "pointer",
                  boxShadow: "0 0 24px rgba(193,122,71,0.35)",
                }}
              >
                Continue ↗
              </button>
              <button
                type="button"
                onClick={p.onFinishPausedBrainstorm}
                disabled={p.finishingPausedBrainstorm || p.pausedBrainstorm.turn_count < 2}
                style={{
                  border: "1px solid rgba(249,247,242,0.28)",
                  borderRadius: 10,
                  background: "none",
                  color: "rgba(249,247,242,0.78)",
                  fontFamily: "var(--font-manrope), sans-serif",
                  fontSize: 13,
                  fontWeight: 600,
                  padding: "10px 14px",
                  cursor: p.finishingPausedBrainstorm || p.pausedBrainstorm.turn_count < 2 ? "default" : "pointer",
                  opacity: p.pausedBrainstorm.turn_count < 2 ? 0.45 : 1,
                }}
              >
                {p.finishingPausedBrainstorm ? "Finishing…" : "Finish now"}
              </button>
              <button
                type="button"
                onClick={p.onDiscardPausedBrainstorm}
                style={{
                  border: "none",
                  background: "none",
                  color: "rgba(249,247,242,0.5)",
                  fontFamily: "var(--font-manrope), sans-serif",
                  fontSize: 12,
                  cursor: "pointer",
                  padding: "4px 2px",
                }}
              >
                Discard
              </button>
            </div>
          ) : (
          <button
            type="button"
            onClick={p.onBrainstorm}
            style={{
              flexShrink: 0,
              border: "none",
              borderRadius: 12,
              background: "#C17A47",
              color: "#241D14",
              fontFamily: "var(--font-manrope), sans-serif",
              fontSize: 16,
              fontWeight: 700,
              padding: "17px 26px",
              cursor: "pointer",
              boxShadow: "0 0 24px rgba(193,122,71,0.35)",
            }}
          >
            Enter the studio ↗
          </button>
          )}
        </div>
      </article>

      {/* ── 02 · RECORD — the cassette stays ─────────────────────────────── */}
      <article
        className="ds-intake-record"
        data-tut="upload-record"
        data-recording={p.isRecording || undefined}
        style={{
          ...cardBase,
          background: "var(--ds-paper)",
          alignItems: "center",
          borderColor: p.isRecording ? "rgba(193,122,71,0.8)" : undefined,
          boxShadow: p.isRecording ? "0 0 0 3px rgba(193,122,71,0.14)" : undefined,
        }}
      >
        <div style={{ alignSelf: "stretch" }}>
          <CardTop
            l="02 / RECORD LIVE"
            r={p.isRecording ? "● RECORDING" : p.isPaused ? "PAUSED" : p.recordings.length ? "SAVED" : "STANDBY"}
            hot={p.isRecording}
          />
        </div>
        <h3 style={{ ...serifH3, fontSize: 30, textAlign: "center", marginTop: 22 }}>
          Capture your voice, live.
        </h3>
        <p style={{ fontSize: 13, color: "var(--text-secondary)", maxWidth: 300, textAlign: "center", lineHeight: 1.55, marginBottom: 18 }}>
          Hit record and speak naturally. The AI handles the rest.
        </p>

        <CassetteTape
          isRecording={p.isRecording}
          isPaused={p.isPaused}
          hasRecording={p.recordings.length > 0}
          seconds={p.seconds}
          onToggleRecording={p.onToggleRecording}
          onStopRecording={p.onStopRecording}
        />

        <div style={{ marginTop: 18, textAlign: "center", minHeight: 34 }}>
          {!p.isRecording && !p.isPaused && p.seconds === 0 ? (
            <div className="ds-record-hint" style={{
              fontSize: 19,
              fontWeight: 500,
              color: "var(--ds-ink)",
              fontFamily: "var(--font-lora), serif",
              fontStyle: "italic",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
            }}>
              <svg width="20" height="20" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="8" cy="8" r="6" stroke="var(--ds-ink)" strokeWidth="1.5" fill="none" />
                <circle cx="8" cy="8" r="3" fill="#C17A47" />
              </svg>
              Press to record
            </div>
          ) : p.isRecording ? (
            <div role="status" aria-live="polite" style={{
              fontSize: 19,
              fontWeight: 500,
              color: "var(--ds-ink)",
              fontFamily: "var(--font-lora), serif",
              fontStyle: "italic",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
            }}>
              <span className="ds-rec-dot" aria-hidden="true" />
              Recording {formatRecordingTime(p.seconds)} — tap Stop when you&apos;re done
            </div>
          ) : p.isPaused ? (
            <div role="status" aria-live="polite" style={{
              fontSize: 16,
              fontWeight: 500,
              color: "var(--text-secondary)",
              fontFamily: "var(--font-lora), serif",
              fontStyle: "italic",
            }}>
              Paused at {formatRecordingTime(p.seconds)} — press Record to continue, or Stop to save
            </div>
          ) : null}
          {p.recordingError && (
            <p role="alert" style={{ marginTop: 10, fontSize: 13, fontWeight: 500, color: "#b3462e", maxWidth: 340 }}>
              {p.recordingError}
            </p>
          )}
        </div>

        {p.recordings.length > 0 && (
          <section
            className="ds-recorded-files"
            aria-label="Recorded audio ready to transcribe"
            style={{
              alignSelf: "stretch",
              marginTop: 16,
              padding: "12px 14px",
              background: "rgba(193,122,71,0.09)",
              border: "1px solid rgba(193,122,71,0.28)",
              borderRadius: 10,
            }}
          >
            <div style={{
              color: "var(--ds-ink)",
              fontFamily: "var(--font-geist-mono), monospace",
              fontSize: 10.5,
              fontWeight: 700,
              letterSpacing: "0.06em",
            }}>
              {p.recordings.every((f) => p.sentRecordings.includes(f))
                ? "RECORDED HERE · TRANSCRIBED"
                : "RECORDED HERE · READY TO TRANSCRIBE"}
            </div>
            {p.recordings.map((file) => (
              <div key={file.name} style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                marginTop: 8,
                color: "var(--text-secondary)",
                fontSize: 12,
                minWidth: 0,
              }}>
                <span aria-hidden="true" className="ds-rec-dot" style={{ width: 8, height: 8, animation: "none" }} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{file.name}</span>
                {!p.sentRecordings.includes(file) && !p.uploading && (
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => {
                      if (window.confirm("Remove this recording? It can't be brought back.")) p.onRemoveRecording(file);
                    }}
                    style={{
                      minHeight: 44, padding: "0 6px", flexShrink: 0,
                      background: "none", border: "none", cursor: "pointer",
                      color: "#A05526", fontSize: 12, fontWeight: 600,
                      fontFamily: "var(--font-manrope), sans-serif",
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </section>
        )}

        <div style={{
          marginTop: "auto",
          paddingTop: 18,
          alignSelf: "stretch",
          borderTop: "1px solid rgba(44,36,25,0.08)",
          display: "flex",
          justifyContent: "space-between",
          gap: 16,
          fontFamily: "var(--font-geist-mono), ui-monospace, monospace",
          fontSize: 10,
          letterSpacing: "0.05em",
          color: "var(--text-tertiary)",
        }}>
          <span>15–60 MIN IS THE SWEET SPOT</span>
          <span>QUIET ROOM = CLEANER TEXT</span>
        </div>
      </article>

      {/* ── 02 · YOUR FILES + the live source ledger ────────────────────── */}
      <article
        data-tut="upload-files"
        style={{
          ...cardBase,
          ...(p.dragging ? { borderColor: "#C17A47", background: "rgba(193,122,71,0.06)" } : null),
        }}
        onDrop={p.handleDrop}
        onDragOver={(e) => { e.preventDefault(); p.setDragging(true); }}
        onDragLeave={() => p.setDragging(false)}
      >
        <CardTop l="03 / YOUR FILES" r={sourceState} hot={p.allDone || transcribing > 0 || failed > 0} />
        <h3 style={serifH3}>Drop in what you already have.</h3>
        <p style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 }}>
          {p.dragging ? "Drop to add them to this book." : `Recordings (MP3, WAV, M4A, MP4, up to 500 MB each) and your own writing: Word, PDF or text files, or photos of handwritten or printed pages. Photos and scanned PDFs take ${INK_PER_PAGE} Ink a page, up to ${SCAN_LIMITS.maxPages} pages a file. Everything typed is free.`}
        </p>
        <div style={{ marginTop: 14 }}>
          <button type="button" className="transcribe-btn" style={{ padding: "10px 18px" }}
            onClick={() => document.getElementById("file-input-new")?.click()}>
            Choose files
          </button>
          {p.files.length > 0 && (
            <span style={{ marginLeft: 12, fontSize: 12, fontWeight: 600, color: "var(--ds-accent-500, #A05526)" }}>
              {p.files.length} file{p.files.length !== 1 ? "s" : ""} staged
            </span>
          )}
        </div>
        <input
          id="file-input-new"
          type="file"
          accept="audio/*,video/webm,video/mp4,.mp3,.wav,.m4a,.mp4,.webm,.ogg,.docx,.pdf,.txt,.md,.jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf,text/plain,text/markdown"
          multiple
          onChange={p.handleFileInput}
          style={{ display: "none" }}
        />

        {p.readingFile && (
          <p role="status" style={{ marginTop: 12, fontSize: 12.5, color: "var(--text-secondary)", overflowWrap: "anywhere" }}>
            Opening {p.readingFile}…
          </p>
        )}
        {p.fileNotes.map((note, i) => (
          <p key={i} role="alert" style={{ marginTop: 12, fontSize: 12.5, lineHeight: 1.5, color: "#b3462e", overflowWrap: "anywhere" }}>
            {note}
          </p>
        ))}

        {/* Source ledger: every staged file / import with its live state */}
        {(p.progressEntries.length > 0 || p.files.length > 0) && (
          <div style={{ marginTop: 16, borderTop: "1px solid rgba(44,36,25,0.1)", maxHeight: 300, overflowY: "auto" }}>
            {ledger.map(([name, status]) => {
              const pages = p.pageCounts[name];
              const file = p.files.find((f) => f.name === name);
              const removable = !!file && !p.uploading && !p.sentFiles.includes(file);
              const textPages = p.textPages[name] && textPagesMessage(p.textPages[name]);
              const pct = status === "uploading" ? p.uploadPercent?.[name] : undefined;
              const color = STATUS_COLORS[status] || "var(--text-tertiary)";
              return (
                <div key={name} style={{ paddingTop: 12, paddingBottom: 4 }}>
                  <div style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                    fontFamily: "var(--font-geist-mono), ui-monospace, monospace",
                    fontSize: 10.5,
                    letterSpacing: "0.04em",
                  }}>
                    <span style={{ color: "var(--ds-ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {rowName(name)}
                    </span>
                    <b style={{ color: status === "staged" ? "var(--text-tertiary)" : color, fontWeight: 700, whiteSpace: "nowrap" }}>
                      {status === "staged"
                        ? (pages ? pagePrice(pages.left).toUpperCase() : "STAGED")
                        : status === "reading" && pages
                          ? `PAGE ${Math.min(pages.total - pages.left + 1, pages.total)} OF ${pages.total}`
                        : `${(STATUS_LABELS[status] || status).toUpperCase()}${pct != null ? ` · ${pct}%` : ""}`}
                    </b>
                  </div>
                  <div style={{ marginTop: 8, height: 3, background: "rgba(44,36,25,0.08)", borderRadius: 2, overflow: "hidden" }}>
                    <div
                      className={status === "transcribing" ? "ds-bar-active" : undefined}
                      style={{
                        height: "100%",
                        background: color,
                        borderRadius: 2,
                        transformOrigin: "left",
                        transform: `scaleX(${
                          status === "completed" ? 1
                          : status === "uploading" ? (pct ?? 0) / 100
                          : status === "transcribing" ? 1
                          : status === "reading" ? (pages ? Math.max(0.04, (pages.total - pages.left) / pages.total) : 1)
                          : status === "failed" ? 1
                          : 0
                        })`,
                        transition: "transform 0.3s ease",
                      }}
                    />
                  </div>
                  {status === "failed" && p.uploadError?.[name] && (
                    <p style={{ marginTop: 4, fontSize: 10, color: "#b3462e" }}>{p.uploadError[name]}</p>
                  )}
                  {pages && status === "staged" && pages.left < pages.total && (
                    <p style={{ marginTop: 4, fontSize: 10, color: "var(--text-secondary)" }}>{pages.total - pages.left} of {pages.total} pages are already read and paid for.</p>
                  )}
                  {textPages && (
                    <p role="status" style={{ marginTop: 6, fontSize: 12.5, lineHeight: 1.5, color: "var(--ds-ink)" }}>{textPages.text}</p>
                  )}
                  {textPages?.button && removable && (
                    <button
                      type="button"
                      onClick={() => p.onSwitchTextPages(file)}
                      style={{
                        display: "block", minHeight: 44, padding: 0, textAlign: "left",
                        background: "none", border: "none", cursor: "pointer",
                        color: "#A05526", fontSize: 12.5, fontWeight: 700, textDecoration: "underline",
                        fontFamily: "var(--font-manrope), sans-serif",
                      }}
                    >
                      {textPages.button}
                    </button>
                  )}
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    {p.photoViews[name] && (
                      // eslint-disable-next-line @next/next/no-img-element -- a picture still on the writer's own device
                      <img src={p.photoViews[name].url} alt="" style={{
                        width: 72, height: 72, margin: "8px 0 4px", objectFit: "contain", flexShrink: 0,
                        background: "rgba(44,36,25,0.05)", borderRadius: 4,
                        transform: `rotate(${p.photoViews[name].turn}deg)`,
                      }} />
                    )}
                    {removable && p.photoViews[name] && (
                      <button type="button" aria-label={`Turn ${name}`} onClick={() => p.onTurnPhoto(file)} style={linkButton}>
                        Turn
                      </button>
                    )}
                    {removable && (
                      <button type="button" aria-label={`Remove ${name}`} onClick={() => p.onRemoveFile(file)} style={linkButton}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </article>

      {/* ── 03 · YOUTUBE ─────────────────────────────────────────────────── */}
      <article data-tut="upload-youtube" style={cardBase}>
        <CardTop l="04 / YOUTUBE" r="2 INK" hot />
        <h3 style={serifH3}>Bring a public conversation in.</h3>
        <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
          <input
            type="url"
            placeholder="Paste a YouTube URL"
            aria-label="YouTube URL"
            value={p.youtubeUrl}
            onChange={(e) => { p.setYoutubeUrl(e.target.value); p.setYoutubeError(""); }}
            onKeyDown={(e) => { if (e.key === "Enter" && p.youtubeUrl.trim()) p.onYoutubeFetch(); }}
            style={{
              flex: 1,
              minWidth: 0,
              border: "none",
              borderBottom: "1px solid rgba(44,36,25,0.25)",
              background: "none",
              padding: "10px 2px",
              // 16px floor: anything smaller makes iOS focus-zoom the page (M27).
              fontSize: 16,
              color: "var(--ds-ink)",
              outline: "none",
              fontFamily: "var(--font-manrope), sans-serif",
            }}
          />
          <button
            type="button"
            className="transcribe-btn"
            style={{ padding: "8px 16px", flexShrink: 0 }}
            disabled={!p.youtubeUrl.trim() || p.uploading}
            onClick={p.onYoutubeFetch}
          >
            Fetch →
          </button>
        </div>
        {p.youtubeError && (
          <p role="alert" style={{ fontSize: 12, color: "#dc2626", marginTop: 8 }}>{p.youtubeError}</p>
        )}
        <p style={{ fontSize: 11.5, color: "var(--text-tertiary)", marginTop: 12 }}>
          We import the transcript — never the video.
        </p>
      </article>

    </div>
  );
}
