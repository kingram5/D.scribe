"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { Chapter } from "@/types";
import type { DeletedChapter, DeletedItems, DeletedPoint } from "@/lib/outline-save";
import { chapterName, type Ask } from "./boardCopy";

const INK = "#2C2419";
const MUTED = "#6b6459";
const RED = "#B03A2E";
const sans = "var(--font-manrope), sans-serif";
const btn: React.CSSProperties = { minHeight: 44, padding: "8px 16px", borderRadius: 10, border: "1px solid rgba(44,36,25,0.18)", background: "#fff", color: INK, fontSize: 14, fontWeight: 600, fontFamily: sans, cursor: "pointer", whiteSpace: "nowrap" };

/** Keeps the board underneath from starting a drag or a pan. */
const still = { onMouseDown: (e: React.MouseEvent) => e.stopPropagation() };

function Modal({ label, onClose, width, children }: { label: string; onClose: () => void; width: number; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      {...still}
      style={{ margin: "auto", width: `min(${width}px, calc(100vw - 32px))`, maxHeight: "min(640px, calc(100dvh - 48px))", padding: 0, border: "1px solid rgba(44,36,25,0.14)", borderRadius: 16, background: "#fffdf8", color: INK, fontFamily: sans, boxShadow: "0 20px 60px rgba(0,0,0,0.28)", cursor: "default" }}
    >
      <div style={{ padding: 22 }}>{children}</div>
    </dialog>
  );
}

export function AskDialog({ ask, danger, onConfirm, onCancel }: { ask: Ask; danger: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Modal label={ask.title} onClose={onCancel} width={440}>
      <h2 style={{ margin: 0, fontSize: 18, lineHeight: 1.35, fontWeight: 700, overflowWrap: "anywhere" }}>{ask.title}</h2>
      {ask.lines.map((line) => <p key={line} style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.5, color: MUTED }}>{line}</p>)}
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
        <button type="button" autoFocus style={btn} onClick={onCancel}>{ask.cancel}</button>
        <button type="button" style={{ ...btn, background: danger ? RED : INK, borderColor: danger ? RED : INK, color: "#fff" }} onClick={onConfirm}>{ask.confirm}</button>
      </div>
    </Modal>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function DeletedPanel({ items, error, live, onRestoreChapter, onRestorePoint, onRetry, onClose, entries = false }: {
  items: DeletedItems | null;
  error: boolean;
  live: Chapter[];
  onRestoreChapter: (item: DeletedChapter) => void;
  onRestorePoint: (item: DeletedPoint) => void;
  onRetry: () => void;
  onClose: () => void;
  /** A devotional or collection: its pieces are entries, and aren't numbered. */
  entries?: boolean;
}) {
  const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 14, padding: "14px 0", borderTop: "1px solid rgba(44,36,25,0.1)" };
  const small: React.CSSProperties = { margin: "3px 0 0", fontSize: 13, lineHeight: 1.45, color: MUTED };
  const head: React.CSSProperties = { margin: "18px 0 8px", fontSize: 13, fontWeight: 700, color: MUTED };
  const hasForeword = live.some((c) => c.chapter_number === 0);
  const empty = items && items.chapters.length === 0 && items.points.length === 0;
  return (
    <Modal label="Deleted from this book" onClose={onClose} width={560}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Deleted from this book</h2>
          <p style={{ ...small, fontSize: 14 }}>Nothing here is in your book. Restore puts it back.</p>
        </div>
        <button type="button" autoFocus style={btn} onClick={onClose}>Close</button>
      </div>
      {error && !items && (
        <p role="alert" style={{ ...small, marginTop: 16, color: RED }}>Couldn&apos;t load this list. <button type="button" style={{ ...btn, marginLeft: 8 }} onClick={onRetry}>Try again</button></p>
      )}
      {!error && !items && <p role="status" style={{ ...small, marginTop: 16 }}>Loading...</p>}
      {empty && <p style={{ ...small, marginTop: 16, fontSize: 14 }}>Nothing deleted. {entries ? "Entries" : "Chapters"} and key points you delete show up here.</p>}
      {items && items.chapters.length > 0 && <h3 style={head}>{entries ? "Entries" : "Chapters"}</h3>}
      {items?.chapters.map((item) => {
        const { chapter, points, words, versions } = item;
        const blocked = chapter.chapter_number === 0 && hasForeword;
        const facts = [
          words > 0 && `${words.toLocaleString("en-US")} words`,
          versions > 1 && `${versions} saved versions`,
          points.length > 0 && `${points.length} key point${points.length === 1 ? "" : "s"}`,
          words === 0 && "not written yet",
        ].filter(Boolean).join(", ");
        return (
          <div key={chapter.id} data-deleted-chapter={chapter.id} style={row}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 15, fontWeight: 600, overflowWrap: "anywhere" }}>{chapter.title || "Untitled"}</p>
              <p style={small}>{chapter.chapter_number === 0 ? "The foreword. " : entries ? (chapter.theme ? `From ${chapter.theme}. ` : "") : `Was Chapter ${chapter.chapter_number}. `}{facts.charAt(0).toUpperCase() + facts.slice(1)}. Deleted {day(item.deleted_at)}.</p>
              {blocked && <p style={small}>Your book has a foreword now. Delete that one first to bring this one back.</p>}
            </div>
            <button type="button" style={{ ...btn, opacity: blocked ? 0.45 : 1 }} disabled={blocked} aria-label={`Restore ${chapter.title}`} onClick={() => onRestoreChapter(item)}>Restore</button>
          </div>
        );
      })}
      {items && items.points.length > 0 && <h3 style={head}>Key points</h3>}
      {items?.points.map((item) => {
        const from = live.find((c) => c.id === item.chapter_id);
        return (
          <div key={item.point.id} data-deleted-point={item.point.id} style={row}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 15, fontWeight: 600, overflowWrap: "anywhere" }}>{item.point.title}</p>
              <p style={small}>{from ? `From ${chapterName(from)}. ` : ""}Deleted {day(item.deleted_at)}.</p>
            </div>
            <button type="button" style={btn} aria-label={`Restore ${item.point.title}`} onClick={() => onRestorePoint(item)}>Restore</button>
          </div>
        );
      })}
    </Modal>
  );
}

/** One line above the toolbar: what just happened, or why it didn't save. */
export function BoardNotice({ text, error, raised, actions }: { text: string; error?: boolean; raised?: boolean; actions: { label: string; run: () => void }[] }) {
  return (
    <div role={error ? "alert" : "status"} className={raised ? "ds-board-notice ds-board-notice--raised" : "ds-board-notice"} {...still} style={{ borderColor: error ? RED : "transparent", background: error ? "#fff5f3" : INK, color: error ? RED : "#fff" }}>
      <style>{`
        .ds-board-notice { position: fixed; left: 50%; bottom: 92px; transform: translateX(-50%); z-index: 110; box-sizing: border-box; width: max-content; max-width: min(640px, calc(100vw - 24px)); display: flex; align-items: center; gap: 12px; padding: 8px 8px 8px 16px; border: 1px solid; border-radius: 12px; box-shadow: 0 8px 28px rgba(0,0,0,0.22); font: 500 14px/1.45 ${sans}; cursor: default; }
        .ds-board-notice--raised { bottom: 116px; }
        @media (max-width: 768px) { .ds-board-notice { width: calc(100vw - 24px); bottom: calc(132px + env(safe-area-inset-bottom)); } .ds-board-notice--raised { bottom: calc(216px + env(safe-area-inset-bottom)); } }
      `}</style>
      <span style={{ flex: 1, minWidth: 0, padding: "6px 0", overflowWrap: "anywhere" }}>{text}</span>
      {actions.map((a) => (
        <button key={a.label} type="button" onClick={a.run} style={{ ...btn, padding: "8px 14px", background: error ? "#fff" : "rgba(255,255,255,0.14)", color: error ? RED : "#fff", borderColor: error ? RED : "rgba(255,255,255,0.3)" }}>{a.label}</button>
      ))}
    </div>
  );
}
