"use client";

import { useState } from "react";
import { ENTRY, entries as countOf } from "@/lib/book-format";
import type { BoardEntry, BoardTheme } from "@/lib/entries/board";
import type { EntryIdea } from "@/lib/entries/ideas";

// The outline of a book of prayers: one column of sticky notes per theme on a
// computer, one card per theme on a phone (the same look as the chapter outline,
// with buttons for everything a chapter board does by dragging).

const COLORS: [string, string][] = [["#fdf5c9", "#e6d96c"], ["#fbe0e0", "#e8a0a0"], ["#e0f2fe", "#7ec8f0"], ["#e6f4ea", "#8cc89e"]];
const DOTTED = "2.5px dotted #A05526";
const INK = "#2C2419";
const MUTED = "#6B644F";
const RED = "#B03A2E";
const FOLD_AT = 5;

const sans = "var(--font-manrope), sans-serif";
const iconBtn: React.CSSProperties = {
  minWidth: 44, minHeight: 44, display: "inline-flex", alignItems: "center", justifyContent: "center",
  padding: "0 10px", borderRadius: 10, border: "1px solid rgba(44,36,25,0.14)",
  background: "rgba(255,255,255,0.6)", color: INK, fontSize: 13, fontWeight: 600, fontFamily: sans, cursor: "pointer",
};
const plainBtn: React.CSSProperties = { background: "none", border: "none", padding: 0, font: "inherit", color: "inherit", cursor: "pointer", textAlign: "left" };
const ideaTag = <span style={{ flexShrink: 0, padding: "1px 8px", borderRadius: 999, background: "#A05526", color: "#fff", font: `700 10px/1.6 ${sans}`, letterSpacing: "0.06em" }}>IDEA</span>;

export interface BoardActions {
  busy: boolean;
  onMoveTheme: (from: number, to: number) => void;
  onRenameTheme: (name: string | null, to: string) => void;
  onDeleteTheme: (theme: BoardTheme) => void;
  onMoveEntry: (id: string, to: { theme: string } | { by: -1 | 1 }) => void;
  onRetitle: (id: string, title: string) => void;
  onDeleteEntry: (entry: BoardEntry) => void;
  onPick: (idea: EntryIdea, pick: "talk" | "write") => void;
}

interface Props extends BoardActions {
  themes: BoardTheme[];
  phone: boolean;
  /** Themes opened (phone) or shown in full (computer). */
  open: Set<string | null>;
  onToggle: (name: string | null) => void;
}

/** Saves on blur or Enter, like the chapter titles. */
function TitleInput({ value, label, onCommit, big }: { value: string; label: string; onCommit: (v: string) => void; big?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      aria-label={label}
      value={draft ?? value}
      maxLength={big ? 80 : 120}
      onFocus={() => setDraft(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { const v = draft?.trim(); setDraft(null); if (v && v !== value) onCommit(v); }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      style={{
        flex: 1, width: "100%", minWidth: 0, minHeight: 44, padding: "8px 10px", borderRadius: 8, boxSizing: "border-box",
        border: "1px solid rgba(44,36,25,0.12)", background: "rgba(255,255,255,0.75)", color: INK,
        fontSize: big ? 17 : 15, fontWeight: big ? 600 : 500, fontFamily: big ? "var(--font-playfair), var(--font-lora), serif" : sans,
      }}
    />
  );
}

// No theme can have this name: names are trimmed.
const NEW_THEME = " new";
// On a phone the form opens behind the bottom bar otherwise.
const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

/** Everything one prayer can do, opened from its "..." */
function EntryPanel({ entry, first, last, themeNames, a }: { entry: BoardEntry; first: boolean; last: boolean; themeNames: string[]; a: BoardActions }) {
  const [naming, setNaming] = useState<string | null>(null);
  return (
    <div data-testid="entry-panel" style={{ display: "grid", gap: 8, marginTop: 8, fontFamily: sans, fontWeight: 400 }}>
      {entry.words === null ? (
        <p style={{ fontSize: 13, lineHeight: 1.5, color: MUTED }}>No words yet. T.H.E.O. writes this one in the First Draft step.</p>
      ) : (
        <p data-testid="entry-words" style={{ maxHeight: 220, overflowY: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: "var(--font-lora), serif", fontSize: 15, lineHeight: 1.6, color: INK, background: "rgba(255,255,255,0.65)", borderRadius: 8, padding: "10px 12px" }}>{entry.words}</p>
      )}
      <TitleInput value={entry.title} label={`Title of "${entry.title}"`} onCommit={(v) => a.onRetitle(entry.id, v)} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        <button type="button" style={iconBtn} disabled={first || a.busy} aria-label={`Move "${entry.title}" up`} onClick={() => a.onMoveEntry(entry.id, { by: -1 })}>↑</button>
        <button type="button" style={iconBtn} disabled={last || a.busy} aria-label={`Move "${entry.title}" down`} onClick={() => a.onMoveEntry(entry.id, { by: 1 })}>↓</button>
        <select aria-label={`Move "${entry.title}" to another theme`} value="" disabled={a.busy} style={{ ...iconBtn, flex: "1 1 110px", minWidth: 0 }}
          onChange={(e) => { const to = e.target.value; if (to === NEW_THEME) setNaming(""); else if (to) a.onMoveEntry(entry.id, { theme: to }); }}>
          <option value="">Move to...</option>
          {themeNames.map((n) => <option key={n} value={n}>{n}</option>)}
          <option value={NEW_THEME}>New theme...</option>
        </select>
        <button type="button" style={{ ...iconBtn, color: RED }} disabled={a.busy} onClick={() => a.onDeleteEntry(entry)}>Delete</button>
      </div>
      {naming !== null && (
        <form ref={intoView} data-testid="new-theme" style={{ scrollMarginBottom: 100, display: "flex", flexWrap: "wrap", gap: 6 }} onSubmit={(e) => { e.preventDefault(); if (!naming.trim() || a.busy) return; a.onMoveEntry(entry.id, { theme: naming.trim() }); setNaming(null); }}>
          <input autoFocus aria-label="Name of the new theme" placeholder="Name the theme" maxLength={80} value={naming} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setNaming(null); }}
            style={{ flex: "1 1 100%", minWidth: 0, minHeight: 44, boxSizing: "border-box", padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(44,36,25,0.3)", background: "#fff", color: INK, fontSize: 16, fontFamily: sans }} />
          <button type="submit" style={{ ...iconBtn, flex: "1 1 auto", background: INK, borderColor: INK, color: "#fff" }} disabled={!naming.trim() || a.busy}>Move it there</button>
          <button type="button" style={iconBtn} onClick={() => setNaming(null)}>Cancel</button>
        </form>
      )}
    </div>
  );
}

function PickButtons({ idea, phone, a }: { idea: EntryIdea; phone: boolean; a: BoardActions }) {
  return (
    <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
      {([["talk", "Talk it through"], ["write", "Have it written"]] as const).map(([pick, label]) => {
        const on = idea.pick === pick;
        return (
          <button key={pick} type="button" aria-pressed={on} disabled={a.busy} aria-label={`${label}: ${idea.title}`} onClick={() => a.onPick(idea, pick)}
            style={{ flex: "1 1 0", minHeight: phone ? 44 : 32, padding: "6px 4px", borderRadius: 8, font: `600 ${phone ? 13 : 12}px ${sans}`, cursor: "pointer", border: `1px solid ${on ? "#A05526" : "rgba(44,36,25,0.25)"}`, background: on ? "#A05526" : "#fff", color: on ? "#fff" : INK }}>
            {on ? "✓ " : ""}{label}
          </button>
        );
      })}
    </div>
  );
}

const label = (t: BoardTheme, folded: boolean) => (
  <>{countOf(t.entries.length)}{t.ideas.length > 0 && folded ? ` · ${t.ideas.length} idea${t.ideas.length === 1 ? "" : "s"}` : ""} <span aria-hidden style={{ fontSize: "0.8em" }}>{folded ? "▾" : "▴"}</span></>
);

export default function EntryBoard({ themes, phone, open, onToggle, ...a }: Props) {
  const [panel, setPanel] = useState<string | null>(null);
  const names = themes.flatMap((t) => (t.name && t.entries.length ? [t.name] : []));
  const nameOf = (t: BoardTheme) => t.name ?? "Not grouped yet";

  const entryRow = (t: BoardTheme, e: BoardEntry, i: number) => ({
    toggle: () => setPanel((p) => (p === e.id ? null : e.id)),
    panel: panel === e.id && <EntryPanel entry={e} first={i === 0} last={i === t.entries.length - 1} themeNames={names.filter((n) => n !== t.name)} a={a} />,
  });
  const themeButtons = (t: BoardTheme, i: number) => (
    <>
      <button type="button" style={iconBtn} disabled={a.busy || i === 0 || !t.entries.length} aria-label={`Move theme "${nameOf(t)}" earlier`} onClick={() => a.onMoveTheme(i, i - 1)}>{phone ? "↑" : "←"}</button>
      <button type="button" style={iconBtn} disabled={a.busy || !t.entries.length || !themes[i + 1]?.entries.length} aria-label={`Move theme "${nameOf(t)}" later`} onClick={() => a.onMoveTheme(i, i + 1)}>{phone ? "↓" : "→"}</button>
      <button type="button" style={{ ...iconBtn, color: RED }} disabled={a.busy} aria-label={`Delete theme "${nameOf(t)}"`} onClick={() => a.onDeleteTheme(t)}>Delete</button>
    </>
  );

  if (phone) {
    return (
      <div className="ds-entry-board" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {themes.map((t, i) => {
          const isOpen = open.has(t.name);
          return (
            <section key={t.name ?? ""} aria-label={`Theme ${i + 1}: ${nameOf(t)}`} style={{ background: "#fdf8ec", border: "1px solid rgba(44,36,25,0.12)", borderRadius: 12, padding: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontFamily: "var(--font-geist-mono), monospace", fontSize: 11, fontWeight: 700, color: "#A05526", whiteSpace: "nowrap" }}>THEME {i + 1}</span>
                <TitleInput big value={nameOf(t)} label={`Theme ${i + 1} name`} onCommit={(v) => a.onRenameTheme(t.name, v)} />
              </div>
              <div style={{ display: "flex", gap: 6, marginTop: 10, alignItems: "center" }}>
                {themeButtons(t, i)}
                <button type="button" aria-expanded={isOpen} onClick={() => onToggle(t.name)} style={{ ...plainBtn, marginLeft: "auto", minHeight: 44, padding: "0 2px", fontSize: 13, color: "#716A53", textAlign: "right", fontFamily: sans }}>{label(t, !isOpen)}</button>
              </div>
              {isOpen && (
                <>
                  {t.entries.map((e, k) => {
                    const row = entryRow(t, e, k);
                    return (
                      <div key={e.id} data-entry={e.id} style={{ borderTop: "1px solid rgba(44,36,25,0.08)", marginTop: k ? 4 : 12, paddingTop: 4 }}>
                        <button type="button" aria-expanded={!!row.panel} aria-label={`Open "${e.title}"`} onClick={row.toggle} style={{ ...plainBtn, width: "100%", minHeight: 44, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, fontSize: 15, fontWeight: 500, fontFamily: sans, color: INK }}>
                          <span style={{ overflowWrap: "anywhere" }}>{e.title}</span><span aria-hidden style={{ color: "#716A53" }}>⋯</span>
                        </button>
                        {row.panel}
                      </div>
                    );
                  })}
                  {t.ideas.map((idea) => (
                    <div key={idea.id} data-idea={idea.id} data-picked={idea.pick || undefined} style={{ border: DOTTED, borderRadius: 10, padding: 10, background: "rgba(255,255,255,0.5)", marginTop: 10, scrollMarginTop: 120 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, fontSize: 15, fontWeight: 500, fontFamily: sans, color: INK }}><span style={{ overflowWrap: "anywhere" }}>{idea.title}</span>{ideaTag}</div>
                      <PickButtons idea={idea} phone a={a} />
                    </div>
                  ))}
                </>
              )}
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className="ds-entry-board"
      tabIndex={0}
      role="region"
      aria-label="Your outline, scroll sideways for more themes"
      style={{
        display: "flex", alignItems: "flex-start", gap: 60, padding: "34px 40px 48px", minHeight: 480, overflowX: "auto",
        background: "repeating-linear-gradient(0deg, rgba(44,36,25,0.05) 0 1px, transparent 1px 40px), repeating-linear-gradient(90deg, rgba(44,36,25,0.05) 0 1px, transparent 1px 40px)",
      }}
    >
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
        <filter id="entry-rough-edge" x="-2%" y="-2%" width="104%" height="104%">
          <feTurbulence type="turbulence" baseFrequency="0.03" numOctaves="4" result="noise" seed="1" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="2" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      {themes.map((t, i) => {
        const [bg, edge] = COLORS[i % COLORS.length];
        const all = open.has(t.name);
        const shown = all ? t.entries : t.entries.slice(0, FOLD_AT);
        const hidden = t.entries.length - shown.length;
        const note: React.CSSProperties = { width: 280, boxSizing: "border-box", background: bg, border: `2px solid ${edge}`, borderRadius: 3, padding: "12px 14px", minHeight: 50 };
        return (
          <section key={t.name ?? ""} aria-label={`Theme ${i + 1}: ${nameOf(t)}`} className="ds-entry-column" style={{ flex: "0 0 320px", position: "relative", fontFamily: "'Kalam', cursive" }}>
            <span aria-hidden style={{ position: "absolute", top: -16, left: 14, fontSize: 28, zIndex: 2, lineHeight: 1.2 }}>📖</span>
            <div style={{ background: bg, border: `3px solid ${edge}`, borderRadius: 4, padding: "20px 18px 14px", filter: "url(#entry-rough-edge)", marginBottom: 14 }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", color: "rgba(0,0,0,0.6)", margin: "8px 0 4px" }}>THEME {i + 1}</div>
              <NoteTitle value={nameOf(t)} label={`Theme ${i + 1} name`} onCommit={(v) => a.onRenameTheme(t.name, v)} />
              <button type="button" aria-expanded={all} onClick={() => onToggle(t.name)} style={{ ...plainBtn, fontSize: 12, fontStyle: "italic", color: "rgba(0,0,0,0.6)", marginTop: 6, minHeight: 24 }}>
                {countOf(t.entries.length)} <span aria-hidden style={{ fontSize: "0.8em" }}>{all ? "▴" : "▾"}</span>
              </button>
              {all && <div style={{ display: "flex", gap: 6, marginTop: 8 }}>{themeButtons(t, i)}</div>}
            </div>
            <div style={{ paddingLeft: 20, display: "grid", gap: 8 }}>
              {shown.map((e, k) => {
                const row = entryRow(t, e, k);
                return (
                  <div key={e.id} data-entry={e.id} style={{ ...note, filter: row.panel ? undefined : "url(#entry-rough-edge)" }}>
                    <button type="button" aria-expanded={!!row.panel} aria-label={`Open "${e.title}"`} onClick={row.toggle} style={{ ...plainBtn, width: "100%", fontSize: 14, fontWeight: 700, color: "rgba(0,0,0,0.7)", overflowWrap: "anywhere" }}>• {e.title}</button>
                    {row.panel}
                  </div>
                );
              })}
              {hidden > 0 && <button type="button" onClick={() => onToggle(t.name)} style={{ ...plainBtn, fontSize: 13, color: "rgba(0,0,0,0.6)", paddingLeft: 14, minHeight: 24 }}>+ {hidden} more</button>}
              {t.ideas.map((idea) => (
                <div key={idea.id} data-idea={idea.id} data-picked={idea.pick || undefined} style={{ width: 280, boxSizing: "border-box", background: `${bg}99`, border: DOTTED, borderRadius: 3, padding: "10px 12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start", fontSize: 14, fontWeight: 700, color: "rgba(0,0,0,0.7)" }}><span style={{ overflowWrap: "anywhere" }}>{idea.title}</span>{ideaTag}</div>
                  <PickButtons idea={idea} phone={false} a={a} />
                </div>
              ))}
              {!t.entries.length && !t.ideas.length && <p style={{ fontSize: 13, color: "rgba(0,0,0,0.6)" }}>No {ENTRY.many} here.</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** The theme's name written on its note, editable in place. */
function NoteTitle({ value, label: name, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <textarea
      aria-label={name}
      rows={1}
      maxLength={80}
      value={draft ?? value}
      onFocus={() => setDraft(value)}
      onChange={(e) => setDraft(e.target.value.replace(/\n/g, " "))}
      onBlur={() => { const v = draft?.trim(); setDraft(null); if (v && v !== value) onCommit(v); }}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
      style={{ display: "block", width: "100%", boxSizing: "border-box", fieldSizing: "content", resize: "none", overflow: "hidden", border: "none", background: "transparent", padding: 0, font: "inherit", fontSize: 18, lineHeight: 1.35, fontWeight: 700, color: "rgba(0,0,0,0.8)" } as React.CSSProperties}
    />
  );
}
