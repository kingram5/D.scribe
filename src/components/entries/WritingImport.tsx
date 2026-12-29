"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { setUnsavedEdits } from "@/lib/generation-guard";
import { cleanTheme, MAX_THEME } from "@/lib/book-format";
import { countWords, decodeText, joinPieces, MAX_TITLE, MAX_WRITING_CHARS, readEntries, splitPiece, splitPoints, splitWriting, type Piece } from "@/lib/entry-split";
import { body, field, heading, label, plural, quiet, sans, serif, sheet } from "./styles";

type Row = Piece & { id: string };
const withIds = (ps: Piece[]): Row[] => ps.map((p) => ({ ...p, id: crypto.randomUUID() }));
/** The host turns away bigger requests before they reach us. */
const MAX_REQUEST_BYTES = 4_000_000;

/** Finished writing in: paste or add files, check how it was divided, save. */
// Kept outside the component so it runs once per message, not on every keystroke.
const bringIntoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

export default function WritingImport({ projectId, themes, onDone }: { projectId: string; themes: string[]; onDone: () => void }) {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [past, setPast] = useState<{ rows: Row[]; said: string }[]>([]);
  const [typed, setTyped] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [theme, setTheme] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);

  const waiting = rows ? rows.length > 0 : text.trim().length > 0;
  useEffect(() => {
    setUnsavedEdits(waiting ? "Your writing isn't in the book yet" : null);
    return () => setUnsavedEdits(null);
  }, [waiting]);

  function check(pieces: Piece[]) {
    if (!pieces.length) { setError("There's no text there yet."); return; }
    setError(null); setPast([]); setTyped(false); setPicked(new Set());
    const next = withIds(pieces);
    setOpen(next.length === 1 ? next[0].id : null);
    setRows(next);
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: "start" }));
  }

  function splitPasted() {
    if (text.length > MAX_WRITING_CHARS) { setError("That's more writing than we can take at once. Add it in two or three parts."); return; }
    check(splitWriting(text));
  }

  async function addFiles(list: FileList | null) {
    const files = [...(list ?? [])];
    if (fileInput.current) fileInput.current.value = "";
    if (!files.length) return;
    const wrong = files.find((f) => !/\.(txt|text|md|markdown)$/i.test(f.name));
    if (wrong) {
      setError(/\.docx?$/i.test(wrong.name) ? "Word files aren't read yet. Open it in Word, copy everything, and paste it here." : `We can't read ${wrong.name}. Use .txt or .md files, or paste the text.`);
      return;
    }
    if (files.reduce((n, f) => n + f.size, 0) > MAX_REQUEST_BYTES) { setError("Those files are more than we can take at once. Add them in two or three parts."); return; }
    try {
      const sorted = files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      const pieces: Piece[] = text.trim() ? splitWriting(text) : [];
      for (const f of sorted) {
        const found = splitWriting(decodeText(new Uint8Array(await f.arrayBuffer())));
        // One untitled piece per file: the file's own name is the better title.
        if (found.length === 1 && found[0].heading === null) found[0].title = f.name.replace(/\.[^.]+$/, "").slice(0, MAX_TITLE) || found[0].title;
        pieces.push(...found);
      }
      check(pieces);
    } catch {
      setError("One of those files couldn't be opened. Try again, or paste the text.");
    }
  }

  /** Every change can be undone, one step at a time. */
  function change(next: Row[], said: string) {
    if (!rows) return;
    setPast((p) => [...p.slice(-49), { rows, said }]);
    setRows(next);
    setPicked((p) => new Set(next.filter((r) => p.has(r.id)).map((r) => r.id)));
    setError(null);
  }
  /** Typing isn't a step to undo, so undoing an earlier step keeps it. */
  function edit(id: string, part: Partial<Row>) {
    const apply = (rs: Row[]) => rs.map((r) => (r.id === id ? { ...r, ...part } : r));
    setTyped(true);
    setRows((rs) => rs && apply(rs));
    setPast((p) => p.map((s) => ({ ...s, rows: apply(s.rows) })));
  }

  function join(i: number) {
    if (!rows) return;
    change([...rows.slice(0, i - 1), { ...joinPieces(rows[i - 1], rows[i]), id: rows[i - 1].id }, ...rows.slice(i + 1)], `Joined to "${rows[i - 1].title}".`);
    setOpen(rows[i - 1].id);
  }
  function split(i: number, at: number) {
    if (!rows) return;
    const [a, b] = splitPiece(rows[i], at);
    const second = { ...b, id: crypto.randomUUID() };
    change([...rows.slice(0, i), { ...a, id: rows[i].id }, second, ...rows.slice(i + 1)], `Split "${rows[i].title}" in two.`);
    setOpen(second.id);
  }
  function remove(i: number) {
    if (rows) change(rows.filter((_, n) => n !== i), `Left out "${rows[i].title}".`);
  }
  function setThemes() {
    if (!rows) return;
    const t = cleanTheme(theme) ?? "";
    change(rows.map((r) => (picked.has(r.id) ? { ...r, theme: t } : r)), t ? `${plural(picked.size, "piece")} set to "${t}".` : `Theme cleared on ${plural(picked.size, "piece")}.`);
    setPicked(new Set());
    setTheme("");
  }

  const empty = rows?.filter((r) => !r.content.trim()).length ?? 0;
  const words = useMemo(() => (rows ?? []).reduce((n, r) => n + countWords(r.content), 0), [rows]);
  const known = useMemo(() => [...new Set([...themes, ...(rows ?? []).map((r) => r.theme)])].filter(Boolean), [themes, rows]);

  async function save() {
    if (!rows?.length || saving) return;
    const entries = rows.map(({ id, title, theme: t, content }) => ({ id, title, theme: t, content }));
    const checked = readEntries({ entries });
    if ("error" in checked) { setError(checked.error); return; }
    const payload = JSON.stringify({ entries });
    if (new Blob([payload]).size > MAX_REQUEST_BYTES) { setError("That's more writing than we can save at once. Add it in two or three parts."); return; }
    setSaving(true); setError(null);
    try {
      const res = await fetch(`/api/project/${projectId}/entries`, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload });
      const said = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(said.error || "Your writing wasn't saved. Try again.");
      setUnsavedEdits(null);
      onDone();
    } catch (err) {
      // The ids stay the same, so trying again can't add a piece twice.
      setError(err instanceof TypeError ? "Couldn't reach the server. Your writing is still here. Try again." : err instanceof Error ? err.message : "Your writing wasn't saved. Try again.");
      setSaving(false);
    }
  }

  const alert = error && <p role="alert" ref={bringIntoView} style={{ scrollMarginBottom: 24, margin: 0, padding: "10px 14px", borderRadius: 8, background: "rgba(179,53,44,0.08)", border: "1px solid rgba(179,53,44,0.25)", color: "#B3352C", fontFamily: sans, fontSize: 14, lineHeight: 1.5 }}>{error}</p>;

  if (!rows) {
    return (
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "10px 20px 48px", display: "flex", flexDirection: "column", gap: 18 }}>
        <div>
          <h1 style={heading}>Bring in what you&rsquo;ve written.</h1>
          <p style={{ ...body, marginTop: 10, maxWidth: "62ch" }}>Paste as many pieces as you like. We&rsquo;ll divide them and you check the result. Your words stay exactly as they are.</p>
        </div>
        <div>
          <label htmlFor="writing" style={label}>Your writing</label>
          <textarea id="writing" value={text} onChange={(e) => { setText(e.target.value); setError(null); }} placeholder={"Morning prayer\n\nLord, before the house wakes...\n\n---\n\nFor the drive home\n\n..."}
            style={{ ...field, minHeight: "min(46vh, 420px)", resize: "vertical", fontFamily: serif, fontSize: 17, lineHeight: 1.6, padding: "16px 18px" }} />
          <p style={{ ...body, fontSize: 13, marginTop: 8 }}>Headings, numbers, &ldquo;Day 1&rdquo; or a line of <span style={{ fontVariantLigatures: "none", whiteSpace: "nowrap" }}>---</span> between pieces help us find where each one starts.</p>
        </div>
        {alert}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <button type="button" className="nodum-btn" style={{ minHeight: 44 }} disabled={!text.trim()} onClick={splitPasted}>Divide it into pieces</button>
          <button type="button" style={quiet} onClick={() => fileInput.current?.click()}>Add text files</button>
          <input ref={fileInput} type="file" multiple hidden accept=".txt,.text,.md,.markdown,.doc,.docx" data-testid="writing-files" onChange={(e) => void addFiles(e.target.files)} />
        </div>
      </div>
    );
  }

  const last = past[past.length - 1];
  return (
    <div ref={top} className="ds-writing-check" style={{ /* more than what stands above it: the page goes back to its top, step header and all */ scrollMarginTop: 600, maxWidth: 860, margin: "0 auto", padding: "10px 20px 0", width: "100%", boxSizing: "border-box" }}>
      <h1 style={heading}>We found {plural(rows.length, "piece")}.</h1>
      <p style={{ ...body, margin: "10px 0 18px", maxWidth: "64ch" }}>
        {rows.length === 1 ? "If there's more than one in here, split it below. Or go back and put a line of three dashes between them." : "Check the titles, then join or split anything that came out wrong. Themes are optional: each one gets its own page in the book."}
      </p>
      <datalist id="entry-themes">{known.map((t) => <option key={t} value={t} />)}</datalist>

      {rows.length > 1 && (
        <div style={{ ...sheet, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "10px 14px", marginBottom: 12 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, fontFamily: sans, fontSize: 14, fontWeight: 600, color: "var(--text-primary)", cursor: "pointer" }}>
            <input type="checkbox" checked={picked.size === rows.length} onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} style={{ width: 20, height: 20, accentColor: "#C17A47" }} />
            {picked.size ? `${picked.size} picked` : "Pick all"}
          </label>
          <input list="entry-themes" aria-label="Theme for the picked pieces" placeholder="Theme" maxLength={MAX_THEME} value={theme} onChange={(e) => setTheme(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && picked.size) setThemes(); }} style={{ ...field, flex: "1 1 200px", width: "auto" }} />
          <button type="button" style={{ ...quiet, opacity: picked.size ? 1 : 0.5 }} disabled={!picked.size} onClick={setThemes}>Set theme</button>
        </div>
      )}

      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        {rows.map((r, i) => {
          const isOpen = open === r.id;
          const blank = !r.content.trim();
          const cuts = isOpen ? splitPoints(r.content) : [];
          return (
            <li key={r.id} data-piece style={{ ...sheet, padding: "12px 14px", borderColor: blank ? "rgba(179,53,44,0.45)" : "var(--ds-input-border)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                {rows.length > 1 && <input type="checkbox" aria-label={`Pick ${r.title || `piece ${i + 1}`}`} checked={picked.has(r.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} style={{ width: 20, height: 20, flexShrink: 0, accentColor: "#C17A47" }} />}
                <input aria-label={`Title of piece ${i + 1}`} value={r.title} maxLength={MAX_TITLE} onChange={(e) => edit(r.id, { title: e.target.value })}
                  style={{ ...field, flex: 1, minWidth: 0, border: "1px solid transparent", borderBottomColor: r.title.trim() ? "var(--ds-input-border)" : "#B3352C", borderRadius: 0, padding: "6px 2px", fontFamily: serif, fontSize: 18, fontWeight: 600 }} />
                <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? "Close" : "Open"} ${r.title}`} style={{ ...quiet, border: "none", background: "transparent", padding: "8px 6px", color: "var(--ds-error)" }} onClick={() => setOpen(isOpen ? null : r.id)}>{isOpen ? "Close" : "Open"}</button>
              </div>
              {!isOpen && (
                <p style={{ ...body, fontSize: 13.5, margin: "6px 0 0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: blank ? "#B3352C" : "var(--text-secondary)" }}>
                  {r.theme && <strong style={{ fontWeight: 600, color: "var(--ds-error)" }}>{r.theme} · </strong>}
                  {blank ? "Only a title, no text. Open it to join it or leave it out." : r.content.replace(/\s+/g, " ").slice(0, 160)}
                </p>
              )}
              {isOpen && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ maxWidth: 360, marginBottom: 14 }}>
                    <label htmlFor={`theme-${r.id}`} style={label}>Theme</label>
                    <input id={`theme-${r.id}`} list="entry-themes" value={r.theme} maxLength={MAX_THEME} placeholder="None" onChange={(e) => edit(r.id, { theme: e.target.value })} style={field} />
                  </div>
                  {[0, ...cuts].map((from, n) => (
                    <div key={from}>
                      {n > 0 && (
                        <button type="button" onClick={() => split(i, from)} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 36, padding: 0, border: "none", background: "none", cursor: "pointer", fontFamily: sans, fontSize: 12.5, fontWeight: 600, color: "var(--ds-error)" }}>
                          <span aria-hidden style={{ flex: 1, borderTop: "1px dashed rgba(193,122,71,0.5)" }} />Split here<span aria-hidden style={{ flex: 1, borderTop: "1px dashed rgba(193,122,71,0.5)" }} />
                        </button>
                      )}
                      <p style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: serif, fontSize: 16, lineHeight: 1.65, color: "var(--text-primary)" }}>{r.content.slice(from, cuts[n] ?? undefined).replace(/^(?:[ \t]*\n)+/, "")}</p>
                    </div>
                  ))}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
                    {i > 0 && <button type="button" style={quiet} onClick={() => join(i)}>Join to the one above</button>}
                    <button type="button" style={quiet} onClick={() => remove(i)}>Leave this one out</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="ds-writing-bar" style={{ zIndex: 5, padding: "12px 20px calc(14px + env(safe-area-inset-bottom))", background: "var(--env-bg)", borderTop: "1px solid var(--ds-input-border)", display: "flex", flexDirection: "column", gap: 10 }}>
        {last && (
          <p role="status" style={{ ...body, fontSize: 14, display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{last.said}</span>
            <button type="button" onClick={() => { setRows(last.rows); setPast((p) => p.slice(0, -1)); setPicked(new Set()); }} style={{ minHeight: 36, padding: "0 8px", border: "none", background: "none", cursor: "pointer", fontFamily: sans, fontSize: 14, fontWeight: 700, color: "var(--ds-error)" }}>Undo</button>
          </p>
        )}
        {alert}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          <button type="button" className="nodum-btn" style={{ minHeight: 44 }} disabled={saving || !rows.length || empty > 0} onClick={() => void save()}>{saving ? "Adding…" : `Add ${plural(rows.length, "piece")} to the book`}</button>
          <button type="button" style={quiet} disabled={saving} onClick={() => { if ((!past.length && !typed) || window.confirm("Go back? The changes you made here will be lost.")) { setRows(null); setError(null); } }}>Back</button>
          <span style={{ ...body, fontSize: 13.5 }}>{empty > 0 ? `${plural(empty, "piece")} ${empty === 1 ? "has" : "have"} no text yet` : plural(words, "word")}</span>
        </div>
      </div>
    </div>
  );
}
