"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ChapterBlocks, KeptText } from "@/components/draft/ChapterReader";
import type { VersionDetail, VersionSummary } from "@/lib/version-history";

/** Where the panel reads versions from. Injectable so a preview can run on fake data. */
export interface VersionHistoryApi {
  list(chapterId: string): Promise<VersionSummary[]>;
  get(chapterId: string, version: number): Promise<VersionDetail>;
}

async function readJson(res: Response, fallback: string) {
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : fallback);
  return body;
}

export const versionHistoryApi: VersionHistoryApi = {
  async list(chapterId) {
    const body = await readJson(await fetch(`/api/chapter-content/${chapterId}/versions`), "Couldn't load this chapter's versions.");
    return Array.isArray(body?.versions) ? body.versions : [];
  },
  async get(chapterId, version) {
    return readJson(await fetch(`/api/chapter-content/${chapterId}/versions/${version}`), "Couldn't open that version.");
  },
};

/** Local date and time, short: "Today, 3:42 PM", "Nov 21, 9:05 AM", "Mar 4, 2025, 9:05 AM". */
export function formatVersionTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  const date = d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear()
    ? { month: "short", day: "numeric" }
    : { month: "short", day: "numeric", year: "numeric" });
  return `${date}, ${time}`;
}

const listMessage = (err: unknown) => (err instanceof Error ? err.message : "Couldn't load this chapter's versions.");
// True only in the browser after hydration: a portal must never be part of the
// server render, or mounting the panel during hydration would mismatch.
const noSubscribe = () => () => {};
const useIsClient = () => useSyncExternalStore(noSubscribe, () => true, () => false);

const words = (n: number) => `${n.toLocaleString()} ${n === 1 ? "word" : "words"}`;

type RestoreOutcome = { ok: true; latest: { version: number } } | { ok: false; error: string };

export interface VersionHistoryPanelProps {
  chapter: { id: string; chapter_number: number; title: string; kept?: boolean; theme?: string | null };
  /** A devotional or collection: its pieces go by theme, not number. */
  entries?: boolean;
  onClose: () => void;
  /** The open chapter has edits on screen that aren't saved yet. */
  unsaved: boolean;
  /** Why a restore can't run right now (a rewrite, a save, the final draft), or null. */
  blockedReason: string | null;
  onSaveEdits: () => Promise<boolean>;
  onRestore: (version: number) => Promise<RestoreOutcome>;
  api?: VersionHistoryApi;
}

/**
 * Version history for the chapter open in the editor. Same frame as the draft
 * pages' reader pane (right-hand panel on desktop, full-height sheet on a
 * phone), with the reader's own renderer for the read-only preview. Restoring
 * copies the chosen version to a new newest version; nothing is deleted.
 */
export default function VersionHistoryPanel({
  chapter, entries = false, onClose, unsaved, blockedReason, onSaveEdits, onRestore, api = versionHistoryApi,
}: VersionHistoryPanelProps) {
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  // Each loaded preview remembers which version it belongs to, so a slow reply
  // for one version can never show under another.
  const [loaded, setLoaded] = useState<{ version: number; detail: VersionDetail | null; error: string | null } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"saving" | "restoring" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const paneRef = useRef<HTMLElement>(null);
  const titleId = `ds-history-title-${chapter.id}`;
  const isClient = useIsClient();

  const loadList = useCallback(async () => {
    setListError(null);
    try {
      setVersions(await api.list(chapter.id));
    } catch (err) {
      setListError(listMessage(err));
    }
  }, [api, chapter.id]);

  useEffect(() => {
    let alive = true;
    api.list(chapter.id)
      .then((v) => { if (alive) setVersions(v); })
      .catch((err) => { if (alive) setListError(listMessage(err)); });
    return () => { alive = false; };
  }, [api, chapter.id]);

  useEffect(() => {
    if (selected === null) return;
    let alive = true;
    api.get(chapter.id, selected)
      .then((d) => { if (alive) setLoaded({ version: selected, detail: d, error: null }); })
      .catch((err) => { if (alive) setLoaded({ version: selected, detail: null, error: err instanceof Error ? err.message : "Couldn't open that version." }); });
    return () => { alive = false; };
  }, [api, chapter.id, selected]);
  const detail = loaded && loaded.version === selected ? loaded.detail : null;
  const detailError = loaded && loaded.version === selected ? loaded.error : null;

  // Dialog behaviour: focus in on open, Escape closes (never mid-restore), the
  // page behind stays put, focus returns to the button that opened it.
  useEffect(() => {
    if (!isClient) return;
    const opener = document.activeElement as HTMLElement | null;
    paneRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
      opener?.focus?.();
    };
  }, [isClient]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const current = versions?.[0]?.version ?? null;
  const openVersion = (v: number) => { setSelected(v); setConfirming(false); setActionError(null); setNotice(null); };
  const backToList = () => { setSelected(null); setConfirming(false); setActionError(null); };

  const saveFirst = async () => {
    setBusy("saving");
    setActionError(null);
    const ok = await onSaveEdits();
    setBusy(null);
    if (!ok) { setActionError("Your edits couldn't be saved. Nothing was restored."); return; }
    await loadList();
    setNotice("Your edits are saved in this list. Restoring now won't lose them.");
  };

  const restore = async () => {
    if (selected === null) return;
    setBusy("restoring");
    setActionError(null);
    const result = await onRestore(selected);
    setBusy(null);
    if (!result.ok) { setActionError(result.error); return; }
    const from = selected;
    setSelected(null);
    setConfirming(false);
    setNotice(`Version ${from} is back as your newest version (v${result.latest.version}). It's in the editor now.`);
    await loadList();
  };

  if (!isClient) return null;

  const isCurrent = selected !== null && selected === current;
  const summary = selected !== null ? versions?.find((v) => v.version === selected) : undefined;
  const heading = detail?.label ?? summary?.label ?? "";

  return createPortal(
    <div className="ds-history" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <style>{HISTORY_CSS}</style>
      {/* paper-theme: the portal sits outside the page wrapper that carries the light tokens. */}
      <aside ref={paneRef} className="ds-history-pane paper-theme" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="ds-history-chrome">
          {selected === null ? (
            <span className="ds-label ds-label--accent">Version history</span>
          ) : (
            <button type="button" className="ds-history-ghost" onClick={backToList} disabled={!!busy}>‹ All versions</button>
          )}
          <button type="button" className="ds-history-ghost" onClick={onClose} disabled={!!busy} aria-label="Close version history">Close</button>
        </div>

        {selected === null ? (
          <div className="ds-history-scroll">
            <div className="ds-stamp" style={{ color: "var(--text-tertiary)" }}>
              {entries ? chapter.theme || "Entry" : `Chapter ${chapter.chapter_number}`}{versions ? ` · ${versions.length} ${versions.length === 1 ? "version" : "versions"}` : ""}
            </div>
            <h2 id={titleId} className="ds-history-title">{chapter.title}</h2>
            <p className="ds-history-intro">
              Every draft and every save is kept here. Open one to read it, or bring it back as your newest version.
            </p>
            {notice && <p className="ds-history-notice" role="status">{notice}</p>}

            {listError ? (
              <div className="ds-history-empty">
                <p>{listError}</p>
                <button type="button" className="ds-history-ghost ds-history-ghost--bordered" onClick={() => void loadList()}>Try again</button>
              </div>
            ) : !versions ? (
              <p className="ds-history-empty">Opening your versions…</p>
            ) : versions.length === 0 ? (
              <p className="ds-history-empty">Nothing saved for this chapter yet.</p>
            ) : (
              <ol className="ds-history-list">
                {versions.map((v, i) => (
                  <li key={v.version} className="ds-history-item">
                    {i < versions.length - 1 && <span className="ds-history-rail" aria-hidden="true" />}
                    <button type="button" className={`ds-history-row${i === 0 ? " is-current" : ""}`} onClick={() => openVersion(v.version)}>
                      <span className="ds-history-num">v{v.version}</span>
                      <span className="ds-history-info">
                        <span className="ds-history-label">
                          {v.label}
                          {i === 0 && <span className="ds-history-current">Current</span>}
                        </span>
                        <span className="ds-history-meta">{formatVersionTime(v.created_at)} · {words(v.word_count)}</span>
                      </span>
                      <span className="ds-history-chev" aria-hidden="true">›</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ) : (
          <>
            <div className="ds-history-scroll">
              <div className="ds-stamp" style={{ color: "var(--text-tertiary)" }}>
                Version {selected}
                {(detail ?? summary) ? ` · ${formatVersionTime((detail ?? summary)!.created_at)} · ${words((detail ?? summary)!.word_count)}` : ""}
              </div>
              <h2 id={titleId} className="ds-history-title">
                {heading}
                {isCurrent && <span className="ds-history-current">Current</span>}
              </h2>
              <p className="ds-history-intro">Read only. {isCurrent ? "This is the version in your editor." : "Restoring copies it to the top of the list."}</p>
              <div className="ds-history-page">
                {detailError ? (
                  <p className="ds-history-empty">{detailError}</p>
                ) : !detail ? (
                  <p className="ds-history-empty">Opening this version…</p>
                ) : !detail.content.trim() ? (
                  <p className="ds-history-empty">This version is empty.</p>
                ) : (
                  chapter.kept ? <KeptText text={detail.content} /> : <ChapterBlocks text={detail.content} />
                )}
              </div>
            </div>

            <div className="ds-history-foot">
              {isCurrent ? (
                <p className="ds-history-footnote">This is your current version.</p>
              ) : !confirming ? (
                <>
                  {blockedReason && <p className="ds-history-footnote">{blockedReason}</p>}
                  <button
                    type="button"
                    className="ds-history-primary"
                    disabled={!detail || !detail.content.trim() || !!blockedReason}
                    onClick={() => { setConfirming(true); setActionError(null); setNotice(null); }}
                  >
                    Restore this version
                  </button>
                </>
              ) : unsaved ? (
                <div className="ds-history-callout is-warn" role="alertdialog" aria-label="Unsaved edits">
                  <div className="ds-history-callout-title">You have unsaved edits in this chapter</div>
                  <p>Restoring replaces what&apos;s on screen. Save your edits first so they stay in this list.</p>
                  {actionError && <p className="ds-history-error" role="alert">{actionError}</p>}
                  <div className="ds-history-actions">
                    <button type="button" className="ds-history-primary" onClick={() => void saveFirst()} disabled={!!busy || !!blockedReason}>
                      {busy === "saving" ? "Saving…" : "Save my edits first"}
                    </button>
                    <button type="button" className="ds-history-ghost ds-history-ghost--bordered" onClick={() => setConfirming(false)} disabled={!!busy}>Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="ds-history-callout" role="alertdialog" aria-label={`Restore version ${selected}`}>
                  <div className="ds-history-callout-title">Restore version {selected}?</div>
                  <p>This becomes your newest version. Nothing is deleted.</p>
                  {notice && <p className="ds-history-notice" role="status">{notice}</p>}
                  {(actionError || blockedReason) && <p className="ds-history-error" role="alert">{actionError || blockedReason}</p>}
                  <div className="ds-history-actions">
                    <button type="button" className="ds-history-primary" onClick={() => void restore()} disabled={!!busy || !!blockedReason}>
                      {busy === "restoring" ? "Restoring…" : `Restore version ${selected}`}
                    </button>
                    <button type="button" className="ds-history-ghost ds-history-ghost--bordered" onClick={() => setConfirming(false)} disabled={!!busy}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </aside>
    </div>,
    document.body,
  );
}

// Tokens, fonts and colours from the editor and the draft pages' reader pane:
// paper ground, Lora for book text, Manrope to operate, Geist Mono to annotate,
// the #C17A47 -> #A86230 accent. Scoped here; globals.css is not touched.
const HISTORY_CSS = `
  .ds-history {
    position: fixed; inset: 0; z-index: 150;
    background: rgba(44,36,25,0.28);
    animation: dsHistoryFade 0.2s ease;
  }
  .ds-history-pane {
    position: absolute; top: 0; right: 0; bottom: 0;
    width: min(520px, 46vw); display: flex; flex-direction: column;
    background: var(--ds-paper, #F4F1E8); border-left: 1px solid var(--ds-card-border);
    box-shadow: -18px 0 50px rgba(44,36,25,0.18); animation: dsHistoryIn 0.25s ease;
    outline: none; color: var(--text-primary);
    font-family: var(--font-manrope), sans-serif;
  }
  @keyframes dsHistoryIn { from { transform: translateX(24px); opacity: 0 } to { transform: none; opacity: 1 } }
  @keyframes dsHistoryFade { from { opacity: 0 } to { opacity: 1 } }
  .ds-history-chrome {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 14px 18px; border-bottom: 1px solid var(--ds-card-border);
  }
  .ds-history-ghost {
    font-family: var(--font-manrope), sans-serif; font-size: 13px; font-weight: 600;
    padding: 7px 12px; border-radius: 8px; border: none; background: transparent;
    color: var(--text-secondary); cursor: pointer; transition: background 0.15s ease, color 0.15s ease;
  }
  .ds-history-ghost:hover:not(:disabled) { background: var(--ds-input-bg); color: var(--text-primary); }
  .ds-history-ghost:disabled { opacity: 0.45; cursor: default; }
  .ds-history-ghost--bordered { border: 1px solid var(--ds-card-border); border-radius: 9999px; padding: 0 18px; height: 48px; }
  .ds-history-scroll { flex: 1; overflow-y: auto; padding: 28px clamp(18px, 4vw, 36px) 40px; }
  .ds-history-title {
    font-family: var(--font-lora), serif; font-size: 26px; font-weight: 500; line-height: 1.25;
    color: var(--text-primary); margin: 8px 0 8px; display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
  }
  .ds-history-intro { font-size: 14px; line-height: 1.55; color: var(--text-secondary); margin: 0 0 22px; }
  .ds-history-notice {
    font-size: 13px; line-height: 1.5; color: var(--ds-score-good, #047857);
    background: rgba(4,120,87,0.07); border: 1px solid rgba(4,120,87,0.2);
    border-radius: 10px; padding: 10px 12px; margin: 0 0 18px;
  }
  .ds-history-empty { font-size: 14px; color: var(--text-secondary); display: grid; gap: 12px; justify-items: start; }
  .ds-history-empty p { margin: 0; }
  .ds-history-list { list-style: none; margin: 0; padding: 0; }
  .ds-history-item { position: relative; }
  .ds-history-rail { position: absolute; left: 31px; top: 50px; bottom: -6px; width: 1px; background: var(--ds-card-border); }
  .ds-history-row {
    position: relative; z-index: 1; display: flex; align-items: center; gap: 12px; width: 100%;
    padding: 10px 12px; margin-bottom: 4px; border-radius: 8px; border: 1px solid transparent;
    background: transparent; cursor: pointer; text-align: left; transition: background 0.15s ease, border-color 0.15s ease;
  }
  .ds-history-row:hover { background: var(--ds-input-bg); }
  .ds-history-row.is-current { border-color: rgba(193,122,71,0.4); background: rgba(193,122,71,0.12); }
  .ds-history-num {
    width: 40px; height: 40px; min-width: 40px; border-radius: 8px; display: flex; align-items: center; justify-content: center;
    background: var(--ds-card-bg); border: 1px solid var(--ds-card-border);
    font-family: var(--font-geist-mono), monospace; font-size: 12px; font-weight: 700; color: var(--text-secondary);
  }
  .ds-history-row.is-current .ds-history-num { background: rgba(193,122,71,0.2); border-color: rgba(193,122,71,0.3); color: #A05526; }
  .ds-history-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .ds-history-label { font-size: 14px; font-weight: 600; color: var(--text-primary); display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .ds-history-meta { font-family: var(--font-geist-mono), monospace; font-size: 11px; color: var(--text-tertiary); }
  .ds-history-chev { font-size: 18px; color: var(--text-tertiary); }
  .ds-history-current {
    font-family: var(--font-geist-mono), monospace; font-size: 10px; font-weight: 700; letter-spacing: 0.14em;
    text-transform: uppercase; color: #A05526; background: rgba(193,122,71,0.12);
    border: 1px solid rgba(193,122,71,0.35); border-radius: 9999px; padding: 2px 8px; line-height: 1.5;
  }
  .ds-history-page {
    background: var(--ds-card-bg); border-radius: 4px; padding: 28px clamp(18px, 4vw, 32px) 20px;
    box-shadow: 0 2px 24px rgba(44,36,25,0.08), 0 0 0 1px var(--ds-card-border);
  }
  .ds-history-foot {
    border-top: 1px solid var(--ds-card-border); padding: 14px 18px calc(14px + env(safe-area-inset-bottom));
    background: var(--ds-paper, #F4F1E8); display: grid; gap: 10px;
  }
  .ds-history-footnote { margin: 0; font-size: 13px; line-height: 1.5; color: var(--text-secondary); }
  .ds-history-foot > .ds-history-primary { justify-self: start; }
  .ds-history-primary {
    height: 48px; border-radius: 9999px; border: none; padding: 0 26px;
    background: linear-gradient(135deg, #C17A47 0%, #A86230 100%); color: #F9F7F2;
    font-family: var(--font-manrope), sans-serif; font-size: 14px; font-weight: 600; letter-spacing: 0.02em;
    box-shadow: 0 4px 20px rgba(193,122,71,0.35); cursor: pointer; transition: box-shadow 0.2s ease, transform 0.2s ease;
  }
  .ds-history-primary:hover:not(:disabled) { box-shadow: 0 6px 28px rgba(193,122,71,0.5); }
  .ds-history-primary:disabled { opacity: 0.45; cursor: not-allowed; box-shadow: none; }
  .ds-history-callout {
    border-radius: 12px; padding: 14px 16px; background: rgba(193,122,71,0.1); border: 1px solid rgba(193,122,71,0.3);
    font-size: 13px; line-height: 1.5; color: var(--text-secondary);
  }
  .ds-history-callout p { margin: 4px 0 0; }
  .ds-history-callout.is-warn { background: rgba(138,91,11,0.08); border-color: rgba(138,91,11,0.3); }
  .ds-history-callout-title { font-size: 14px; font-weight: 700; color: var(--text-primary); }
  .ds-history-callout.is-warn .ds-history-callout-title { color: var(--ds-score-warn, #8A5B0B); }
  .ds-history-callout .ds-history-notice { margin: 10px 0 0; }
  .ds-history-error { color: var(--ds-score-bad, #B3352C) !important; font-weight: 600; }
  .ds-history-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  @media (max-width: 820px) {
    .ds-history-pane { width: 100%; border-left: none; padding-top: env(safe-area-inset-top); }
    .ds-history-chrome { padding: 8px 12px; }
    .ds-history-chrome button { min-height: 44px; min-width: 44px; padding: 8px 14px; }
    .ds-history-row { min-height: 60px; }
    .ds-history-actions > button { flex: 1 1 100%; min-height: 48px; }
    .ds-history-foot > .ds-history-primary { width: 100%; }
  }
`;
