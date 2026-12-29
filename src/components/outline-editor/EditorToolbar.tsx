"use client";

import type { NoteColor } from "./layout";

interface EditorToolbarProps {
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onAddChapter: (color: NoteColor) => void;
  saveStatus: "idle" | "saving" | "saved" | "error";
  isDirty: boolean;
  onContinue: () => void;
  hasChapters: boolean;
  /** How many chapters and key points are in Deleted. */
  deletedCount: number;
  onShowDeleted: () => void;
}

const COLOR_OPTIONS: { color: NoteColor; label: string; border: string }[] = [
  { color: "#fdf5c9", label: "Yellow", border: "#e6d96c" },
  { color: "#fbe0e0", label: "Pink", border: "#e8a0a0" },
  { color: "#e0f2fe", label: "Blue", border: "#7ec8f0" },
  { color: "#e6f4ea", label: "Green", border: "#8cc89e" },
];

export function EditorToolbar({
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onAddChapter,
  saveStatus,
  isDirty,
  onContinue,
  hasChapters,
  deletedCount,
  onShowDeleted,
}: EditorToolbarProps) {
  const failed = saveStatus === "error";
  const isSaving = isDirty || saveStatus === "saving";
  return (
    <>
    <style>{`
      /* Phone (Kyle 2026-09-21): the pill wrapped to three rows and sat on top of the
         step nav, hiding the bottom of the outline. One row: undo, redo, one add
         button, save dot. Continue lives in the step nav's Next on a phone. Parked just
         above that nav so both stay reachable and neither covers the other. */
      @media (max-width: 768px) {
        .ds-outline-toolbar { bottom: calc(64px + env(safe-area-inset-bottom) + 8px) !important; flex-wrap: nowrap !important; gap: 6px !important; padding: 6px 12px !important; }
        .ds-outline-toolbar .ds-tb-divider, .ds-outline-toolbar .ds-tb-continue, .ds-outline-toolbar .ds-tb-color:not(.ds-tb-color--primary) { display: none !important; }
        .ds-outline-toolbar .ds-tb-status { min-width: 0 !important; font-size: 10px !important; }
      }
    `}</style>
    <div className="ds-outline-toolbar" data-tut="analysis-toolbar" style={{
      position: "fixed",
      bottom: 24,
      left: "50%",
      transform: "translateX(-50%)",
      display: "flex",
      alignItems: "center",
      // Buttons no longer shrink, so the row has to wrap on a narrow screen instead of
      // pushing past the viewport edge.
      flexWrap: "wrap",
      justifyContent: "center",
      maxWidth: "calc(100vw - 24px)",
      gap: 8,
      padding: "10px 20px",
      background: "rgba(255,255,255,0.7)",
      backdropFilter: "blur(12px)",
      WebkitBackdropFilter: "blur(12px)",
      borderRadius: 999,
      border: "1px solid rgba(0,0,0,0.08)",
      boxShadow: "0 4px 16px rgba(0,0,0,0.08)",
      zIndex: 100,
      filter: "url(#rough-edge)",
      fontFamily: "'Kalam', cursive",
    }}>
      {/* Undo/Redo */}
      <button
        className="ds-tb-undo"
        onClick={onUndo}
        disabled={!canUndo}
        title="Undo (Ctrl+Z)"
        aria-label="Undo"
        style={btnStyle(!canUndo)}
      >
        ↩
      </button>
      <button
        className="ds-tb-redo"
        onClick={onRedo}
        disabled={!canRedo}
        title="Redo (Ctrl+Shift+Z)"
        aria-label="Redo"
        style={btnStyle(!canRedo)}
      >
        ↪
      </button>

      <div className="ds-tb-divider" style={{ width: 1, height: 20, background: "rgba(0,0,0,0.1)", margin: "0 4px" }} />

      {/* Color add buttons */}
      {COLOR_OPTIONS.map((opt, i) => (
        <button
          key={opt.color}
          className={i === 0 ? "ds-tb-color ds-tb-color--primary" : "ds-tb-color"}
          onClick={() => onAddChapter(opt.color)}
          title={`Add ${opt.label} chapter`}
          aria-label={`Add ${opt.label} chapter`}
          style={{
            width: 28,
            height: 28,
            flexShrink: 0,
            borderRadius: "50%",
            background: opt.color,
            border: `2px solid ${opt.border}`,
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 14,
            transition: "transform 0.1s",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.transform = "scale(1.15)")}
          onMouseLeave={(e) => (e.currentTarget.style.transform = "scale(1)")}
        >
          +
        </button>
      ))}

      <div className="ds-tb-divider" style={{ width: 1, height: 20, background: "rgba(0,0,0,0.1)", margin: "0 4px" }} />

      <button
        type="button"
        className="ds-tb-deleted"
        onClick={onShowDeleted}
        title="Chapters and key points you deleted"
        style={{ minHeight: 32, padding: "4px 12px", flexShrink: 0, borderRadius: 999, border: "1px solid rgba(0,0,0,0.14)", background: "rgba(255,255,255,0.8)", color: "#191816", fontSize: 13, fontWeight: 700, fontFamily: "'Kalam', cursive", cursor: "pointer", whiteSpace: "nowrap" }}
      >
        Deleted{deletedCount > 0 ? ` (${deletedCount})` : ""}
      </button>

      {/* Save status */}
      <span className="ds-tb-status" style={{
        fontSize: 11,
        fontWeight: 600,
        color: saveStatus === "saving" ? "#a0978a"
          : saveStatus === "saved" ? "#059669"
          : saveStatus === "error" ? "#dc2626"
          : "transparent",
        minWidth: 50,
        textAlign: "center",
      }}>
        {saveStatus === "saving" ? "Saving..."
          : saveStatus === "saved" ? "Saved"
          : saveStatus === "error" ? "Not saved"
          : "\u00A0"}
      </span>

      {/* Continue button */}
      {hasChapters && (
        <button
          className="ds-tb-continue"
          onClick={onContinue}
          disabled={isSaving}
          style={{
            padding: "8px 18px",
            fontSize: 13,
            fontWeight: 700,
            border: "none",
            borderRadius: 999,
            background: isSaving ? "#9a9890" : "#191816",
            color: "white",
            cursor: isSaving ? "not-allowed" : "pointer",
            fontFamily: "'Kalam', cursive",
            transition: "background 0.15s",
          }}
        >
          {failed ? "Not saved yet" : isSaving ? "Saving..." : "Continue to Generate"}
        </button>
      )}
    </div>
    </>
  );
}

function btnStyle(disabled: boolean): React.CSSProperties {
  return {
    width: 32,
    height: 32,
    // The toolbar is a flex row that runs out of width on a phone; without this the
    // declared 32px collapses to ~18px, under the WCAG 2.5.8 24x24 minimum.
    flexShrink: 0,
    borderRadius: "50%",
    background: disabled ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.8)",
    border: "1px solid rgba(0,0,0,0.1)",
    color: disabled ? "#c0b9ae" : "#191816",
    cursor: disabled ? "default" : "pointer",
    fontSize: 16,
    fontWeight: 700,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.1s",
  };
}
