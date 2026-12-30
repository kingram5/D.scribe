"use client";

import styles from "./TranscribeButton.module.css";

interface Props {
  uploading: boolean;
  allDone: boolean;
  canInitialize: boolean;
  progressEntries: [string, string][];
  uploadPercent: Record<string, number>;
  /** Photographed or scanned pages waiting to be read, and what they cost: "3 pages, 3 Ink". */
  price?: string;
  /** Which page is being read right now: "page 4 of 12". */
  readingPage?: string;
  onClick: () => void;
}

export default function TranscribeButton({
  uploading, allDone, canInitialize, progressEntries, uploadPercent, price, readingPage, onClick,
}: Props) {
  // The engine sends files sequentially. Only the current transfer has a
  // measurable percentage. Transcription and YouTube imports have no ETA.
  const active = progressEntries.find(([, status]) => status !== "done" && status !== "failed");
  const percent = active?.[1] === "uploading" ? uploadPercent[active[0]] : undefined;
  const status = percent !== undefined ? `Uploading · ${percent}%`
    : active?.[1] === "transcribing" ? "Transcribing…"
    : active?.[1] === "reading" ? `Reading ${readingPage ?? "…"}`
    : active?.[1] === "fetching" ? "Importing…"
    : "Preparing…";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={(!canInitialize && !allDone) || uploading}
      aria-busy={uploading}
      className={`transcribe-btn ${styles.action}${allDone && !uploading ? " ds-cta-pulse" : ""}`}
      data-tut="upload-transcribe"
    >
      <span className={styles.track} aria-hidden="true">
        {uploading && (
          <span
            className={percent === undefined ? styles.waiting : styles.fill}
            style={percent === undefined ? undefined : { transform: `scaleX(${percent / 100})` }}
          />
        )}
      </span>
      <span className={styles.label} aria-hidden={uploading}>{allDone ? "View Transcripts →" : price ? `Transcribe · ${price} →` : "Transcribe →"}</span>
      {uploading && <span className={styles.status}>{status}</span>}
    </button>
  );
}
