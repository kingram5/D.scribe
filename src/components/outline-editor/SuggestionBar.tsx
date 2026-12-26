"use client";

/** Shown while dotted suggestions are on the board. Nothing is saved until Add is pressed. */
interface Props {
  points: number;
  newChapters: number;
  /** "Chapter 3 is already written", or empty. */
  written: string;
  /** Notes still waiting in "Points to place". */
  held: number;
  saving: boolean;
  error: string | null;
  canUndo: boolean;
  onUndo: () => void;
  onShowNext: () => void;
  onCancel: () => void;
  onApprove: () => void;
}

const btn = { minHeight: 44, padding: "8px 14px", fontSize: 14, fontWeight: 600, borderRadius: 8, cursor: "pointer", whiteSpace: "nowrap", background: "#fff", border: "1px solid rgba(0,0,0,0.14)", color: "#4d463c" } as const;
const plural = (n: number, word: string) => `${n} new ${word}${n === 1 ? "" : "s"}`;

export function SuggestionBar({ points, newChapters, written, held, saving, error, canUndo, onUndo, onShowNext, onCancel, onApprove }: Props) {
  const nothing = points === 0 && newChapters === 0 && held === 0;
  return (
    <div data-testid="suggestion-bar" className="ds-suggestion-bar" onMouseDown={(e) => e.stopPropagation()}>
      <style>{`
        .ds-suggestion-bar { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); z-index: 100; width: max-content; max-width: min(960px, calc(100vw - 24px)); box-sizing: border-box; cursor: default;
          display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px 20px; padding: 12px 16px; background: #fffdf8; border: 2px dashed #A05526; border-radius: 14px; box-shadow: 0 8px 28px rgba(0,0,0,0.14); }
        .ds-suggestion-bar button:disabled { opacity: 0.45; cursor: default; }
        /* Clear of the fixed header when Show next jumps to one. */
        .ds-outline-list [data-suggested] { scroll-margin-top: 104px; }
        @media (max-width: 768px) {
          .ds-suggestion-bar { bottom: calc(64px + env(safe-area-inset-bottom) + 8px); width: calc(100vw - 24px); padding: 10px 12px; gap: 8px; }
          .ds-suggestion-bar .ds-sb-undo { display: none; }
          .ds-suggestion-bar .ds-sb-buttons { width: 100%; }
          .ds-suggestion-bar .ds-sb-buttons button { flex: 1 1 auto; padding: 8px 10px; }
        }
      `}</style>
      <div style={{ minWidth: 0, flex: "0 1 auto" }}>
        <p style={{ fontSize: 14, fontWeight: 700, color: "#191816" }}>
          {nothing ? "No suggestions left" : [points + held > 0 && plural(points + held, "key point"), newChapters > 0 && plural(newChapters, "chapter")].filter(Boolean).join(" and ")}
        </p>
        <p style={{ fontSize: 13, color: "#6b6459", marginTop: 1 }}>
          {held > 0 ? "Move the notes in Points to place into a chapter, or delete them, then add." : "Nothing is saved until you add it. Move notes where you want."}{written && ` ${written}, so its text stays the same until you regenerate.`}
        </p>
        {error && <p role="alert" style={{ fontSize: 13, color: "#B3352C", marginTop: 2 }}>{error}</p>}
      </div>
      <div className="ds-sb-buttons" style={{ display: "flex", gap: 8 }}>
        <button type="button" className="ds-sb-undo" style={btn} onClick={onUndo} disabled={!canUndo || saving}>Undo</button>
        <button type="button" style={btn} onClick={onShowNext} disabled={nothing || saving}>Show next</button>
        <button type="button" style={btn} onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="button" style={{ ...btn, background: "#191816", borderColor: "#191816", color: "#fff" }} onClick={onApprove} disabled={nothing || held > 0 || saving}>
          {saving ? "Saving..." : "Add to outline"}
        </button>
      </div>
    </div>
  );
}
