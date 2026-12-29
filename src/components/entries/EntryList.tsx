"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Chapter, KeyPoint } from "@/types";
import { cleanTheme, groupByTheme, MAX_THEME } from "@/lib/book-format";
import { POINT_FIELDS, type BoardOps, type DeletedChapter, type DeletedItems, type DeletedPoint } from "@/lib/outline-save";
import { BoardNotice, DeletedPanel } from "@/components/outline-editor/BoardDialogs";
import { MAX_TITLE } from "@/lib/entry-split";
import { body, field, label, plural, quiet, sans, serif, sheet } from "./styles";

const isWritten = (c: Chapter) => c.status === "generated" || c.status === "edited";
const inOrder = (cs: Chapter[]) => groupByTheme(cs).flatMap((g) => g.entries);
const ids = (cs: Chapter[]) => cs.map((c) => c.id);
const point = (p: KeyPoint) => ({ id: p.id, ...Object.fromEntries(POINT_FIELDS.map((k) => [k, p[k]])) });
/** Numbers follow the order shown, as they will after the save. */
const renumber = (cs: Chapter[]) => { let n = 0; return cs.map((c) => (c.chapter_number === 0 ? c : { ...c, chapter_number: ++n })); };

/**
 * The outline of a devotional or collection: every entry under its theme, in
 * the order it prints. Saves as you go, one change at a time.
 */
export default function EntryList({ projectId, chapters, deletedCount, onReload, onContinue }: {
  projectId: string;
  chapters: Chapter[];
  deletedCount: number;
  /** Fetch the book again; resolves once the new copy is on the page. */
  onReload: () => Promise<void>;
  onContinue: () => void;
}) {
  const [list, setList] = useState(() => inOrder(chapters));
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean; undo?: () => void } | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [deleted, setDeleted] = useState<DeletedItems | null>(null);
  const [deletedError, setDeletedError] = useState(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);

  // The server's copy replaces ours only when none of our changes are on their way.
  useEffect(() => { if (pending.current === 0) setList(inOrder(chapters)); }, [chapters]);
  useEffect(() => {
    if (!notice || notice.error) return;
    const t = setTimeout(() => setNotice(null), 9000);
    return () => clearTimeout(t);
  }, [notice]);

  async function send(url: string, method: string, payload: object) {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "That change wasn't saved.");
  }
  const board = (ops: Partial<BoardOps> | object) => send(`/api/project/${projectId}/board`, "POST", ops);

  /** Show it now, save it in turn. If it fails, the list goes back to what is really saved. */
  function save(next: Chapter[] | null, work: () => Promise<void>, said?: { text: string; undo?: () => void }) {
    if (next) setList(next);
    setNotice(said ?? null);
    pending.current++;
    setSaving(true);
    queue.current = queue.current.then(async () => {
      let failed: string | null = null;
      try { await work(); } catch (err) { failed = err instanceof TypeError ? "Couldn't reach the server, so that change wasn't saved." : (err as Error).message; }
      pending.current--;
      if (failed) setNotice({ text: failed, error: true });
      if (pending.current === 0) { await onReload().catch(() => {}); setSaving(false); }
    });
  }

  function rename(c: Chapter, title: string) {
    const t = title.replace(/\s+/g, " ").trim();
    if (!t || t === c.title) return;
    save(list.map((x) => (x.id === c.id ? { ...x, title: t } : x)), () => board({ edit_chapters: [{ id: c.id, title: t }] }));
  }
  function setTheme(c: Chapter, value: string) {
    const theme = cleanTheme(value) ?? null;
    if (theme === (c.theme ?? null)) return;
    const next = renumber(inOrder(list.map((x) => (x.id === c.id ? { ...x, theme } : x))));
    save(next, () => send(`/api/project/${projectId}`, "PATCH", { chapter_id: c.id, theme }), { text: theme ? `"${c.title}" moved to ${theme}.` : `"${c.title}" has no theme now.` });
  }
  function renameTheme(from: string, value: string) {
    const to = cleanTheme(value);
    if (!to || to === from) return;
    save(renumber(inOrder(list.map((x) => (x.theme === from ? { ...x, theme: to } : x)))), () => send(`/api/project/${projectId}/entries`, "PATCH", { from, to }));
  }
  function reorder(next: Chapter[]) {
    const now = renumber(next);
    save(now, () => board({ order: ids(now) }));
  }
  function move(c: Chapter, by: 1 | -1) {
    const at = list.findIndex((x) => x.id === c.id);
    const next = [...list];
    [next[at], next[at + by]] = [next[at + by], next[at]];
    reorder(next);
  }
  function moveTheme(i: number, by: 1 | -1) {
    const g = [...groups];
    [g[i], g[i + by]] = [g[i + by], g[i]];
    reorder(g.flatMap((x) => x.entries));
  }

  async function loadDeleted(): Promise<DeletedItems> {
    const res = await fetch(`/api/project/${projectId}/board`);
    if (!res.ok) throw new Error("Couldn't load what you deleted. Try again.");
    return res.json();
  }
  function openDeleted() {
    setShowDeleted(true); setDeleted(null); setDeletedError(false);
    void queue.current.then(loadDeleted).then(setDeleted, () => setDeletedError(true));
  }
  const bringBack = (item: DeletedChapter, order?: string[]) =>
    board({ add_points: item.points.map(point), add_chapters: [{ id: item.chapter.id }], ...(order ? { order } : {}) });

  function remove(c: Chapter) {
    const before = ids(list);
    setOpen(null);
    save(renumber(list.filter((x) => x.id !== c.id)), () => board({ delete_chapters: [c.id] }), {
      text: `"${c.title}" was deleted.${isWritten(c) ? " Its text is kept in Deleted." : ""}`,
      undo: () => save(null, async () => {
        const item = (await loadDeleted()).chapters.find((d) => d.chapter.id === c.id);
        if (item) await bringBack(item, before);
        // An empty entry isn't listed there: nothing of it to bring back but its name.
        else await board({ add_chapters: [{ id: c.id }], order: before });
      }, { text: `"${c.title}" is back.` }),
    });
  }
  function restore(item: DeletedChapter) {
    setShowDeleted(false);
    save(null, () => bringBack(item), { text: `"${item.chapter.title}" is back${item.chapter.theme ? ` in ${item.chapter.theme}` : ""}.` });
  }
  function restorePoint({ point: p, chapter_id }: DeletedPoint) {
    const home = list.find((c) => c.id === chapter_id && !c.kept);
    setShowDeleted(false);
    // Without its entry it comes back unsorted, and the page offers to sort it.
    save(null, () => board({ add_points: [point(p)], ...(home ? { edit_chapters: [{ id: home.id, key_point_ids: [...home.key_point_ids, p.id] }] } : {}) }), { text: `Key point "${p.title}" is back.` });
  }

  const groups = useMemo(() => groupByTheme(list), [list]);
  const themes = groups.flatMap((g) => g.theme ?? []);
  const unwritten = list.filter((c) => !isWritten(c)).length;
  const kept = list.filter((c) => c.kept).length;
  const facts = [plural(list.length, "entry", "entries"), themes.length > 0 && plural(themes.length, "theme"), kept > 0 && `${kept} kept as you wrote ${kept === 1 ? "it" : "them"}`, unwritten > 0 && `${unwritten} not written yet`].filter(Boolean).join(", ");
  const small = { ...quiet, padding: "8px 14px" };
  const text = { ...quiet, border: "none", background: "transparent", padding: "8px 8px", color: "var(--ds-error)" };

  return (
    <div data-testid="entry-list" style={{ maxWidth: 860 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px 24px", marginBottom: 18 }}>
        <p style={{ ...body, color: "var(--text-primary)", flex: "1 1 240px" }}>
          {facts}. <span role="status" style={{ color: "var(--text-secondary)" }}>{saving ? "Saving…" : ""}</span>
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <Link href={`/project/${projectId}/writing`} style={{ ...small, boxSizing: "border-box", display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Add my writing</Link>
          <button type="button" style={small} onClick={openDeleted}>Deleted{deletedCount > 0 ? ` (${deletedCount})` : ""}</button>
          <button type="button" className="nodum-btn" style={{ minHeight: 44 }} onClick={onContinue}>{unwritten > 0 ? "Write the rest" : "Continue"}</button>
        </div>
      </div>
      <datalist id="entry-list-themes">{themes.map((t) => <option key={t} value={t} />)}</datalist>
      {list.length === 0 && <p style={{ ...sheet, ...body, padding: 24 }}>No entries yet. Add your own writing, or record and let the entries come out of Analysis.</p>}

      {groups.map((g, gi) => {
        const firstTheme = groups[0].theme === null ? 1 : 0;
        return (
          <section key={g.theme ?? "\u0000none"} data-theme={g.theme ?? ""} style={{ marginBottom: 28 }}>
            {(g.theme || themes.length > 0) && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                {g.theme ? (
                  <input key={g.theme} aria-label={`Name of the theme ${g.theme}`} defaultValue={g.theme} maxLength={MAX_THEME}
                    onBlur={(e) => { renameTheme(g.theme!, e.target.value); if (!e.target.value.trim()) e.target.value = g.theme!; }}
                    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    style={{ ...field, flex: 1, minWidth: 0, border: "1px solid transparent", background: "transparent", padding: "4px 0", fontFamily: serif, fontStyle: "italic", fontSize: 24 }} />
                ) : <h2 style={{ ...body, flex: 1, fontWeight: 600 }}>No theme</h2>}
                <span style={{ ...body, fontSize: 13 }}>{g.entries.length}</span>
                {g.theme && themes.length > 1 && (
                  <>
                    <button type="button" aria-label={`Move the theme ${g.theme} up`} disabled={gi === firstTheme} style={{ ...text, minWidth: 44, opacity: gi === firstTheme ? 0.3 : 1 }} onClick={() => moveTheme(gi, -1)}>↑</button>
                    <button type="button" aria-label={`Move the theme ${g.theme} down`} disabled={gi === groups.length - 1} style={{ ...text, minWidth: 44, opacity: gi === groups.length - 1 ? 0.3 : 1 }} onClick={() => moveTheme(gi, 1)}>↓</button>
                  </>
                )}
              </div>
            )}
            <ul style={{ ...sheet, listStyle: "none", margin: 0, padding: 0, overflow: "hidden" }}>
              {g.entries.map((c, i) => {
                const isOpen = open === c.id;
                const foreword = c.chapter_number === 0;
                const up = i > 0 && !foreword && g.entries[i - 1].chapter_number > 0;
                const down = i < g.entries.length - 1 && !foreword;
                return (
                  <li key={c.id} data-entry={c.id} style={{ borderTop: i ? "1px solid var(--ds-divider)" : undefined }}>
                    <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : c.id)}
                      style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", minHeight: 52, padding: "10px 16px", border: "none", background: isOpen ? "var(--ds-card-hover)" : "transparent", cursor: "pointer", textAlign: "left" }}>
                      <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", fontFamily: serif, fontSize: 17, lineHeight: 1.35, color: "var(--text-primary)" }}>{c.title || "Untitled"}</span>
                      <span style={{ flexShrink: 0, fontFamily: sans, fontSize: 12.5, fontWeight: 600, color: c.kept ? "var(--ds-success)" : isWritten(c) ? "var(--text-secondary)" : "var(--ds-error)" }}>{c.kept ? "Yours" : isWritten(c) ? "Written" : "Not written yet"}</span>
                    </button>
                    {isOpen && (
                      <div style={{ padding: "4px 16px 16px", background: "var(--ds-card-hover)" }}>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 12 }}>
                          <div style={{ flex: "2 1 240px" }}>
                            <label htmlFor={`title-${c.id}`} style={label}>Title</label>
                            <input id={`title-${c.id}`} key={c.title} defaultValue={c.title} maxLength={MAX_TITLE} onBlur={(e) => { rename(c, e.target.value); if (!e.target.value.trim()) e.target.value = c.title; }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} style={field} />
                          </div>
                          {!foreword && (
                            <div style={{ flex: "1 1 200px" }}>
                              <label htmlFor={`theme-${c.id}`} style={label}>Theme</label>
                              <input id={`theme-${c.id}`} key={c.theme ?? ""} list="entry-list-themes" defaultValue={c.theme ?? ""} maxLength={MAX_THEME} placeholder="None" onBlur={(e) => setTheme(c, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} style={field} />
                            </div>
                          )}
                        </div>
                        {c.summary && !c.kept && <p style={{ ...body, fontSize: 14, marginBottom: 12, maxWidth: "65ch" }}>{c.summary}</p>}
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                          <Link href={`/project/${projectId}/${isWritten(c) ? "editor" : "generate"}?chapter=${c.id}`} style={{ ...small, boxSizing: "border-box", display: "inline-flex", alignItems: "center", textDecoration: "none" }}>{isWritten(c) ? "Open the text" : "Write it"}</Link>
                          {!foreword && <button type="button" disabled={!up} style={{ ...small, opacity: up ? 1 : 0.4 }} onClick={() => move(c, -1)}>Move up</button>}
                          {!foreword && <button type="button" disabled={!down} style={{ ...small, opacity: down ? 1 : 0.4 }} onClick={() => move(c, 1)}>Move down</button>}
                          <button type="button" style={{ ...small, color: "#B3352C" }} onClick={() => remove(c)}>Delete</button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {notice && <BoardNotice text={notice.text} error={notice.error} actions={[...(notice.undo ? [{ label: "Undo", run: notice.undo }] : []), ...(notice.error ? [{ label: "OK", run: () => setNotice(null) }] : [])]} />}
      {showDeleted && <DeletedPanel entries items={deleted} error={deletedError} live={list} onRestoreChapter={restore} onRestorePoint={restorePoint} onRetry={openDeleted} onClose={() => setShowDeleted(false)} />}
    </div>
  );
}
