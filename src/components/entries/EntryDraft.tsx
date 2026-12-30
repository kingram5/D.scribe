"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import EntryVerses from "@/components/entries/EntryVerses";
import CreativeFreedomSlider from "@/components/ui/CreativeFreedomSlider";
import GlassCard from "@/components/ui/GlassCard";
import InkUpgradeModal from "@/components/ui/InkUpgradeModal";
import PageShell from "@/components/ui/PageShell";
import Spinner from "@/components/ui/Spinner";
import Switch from "@/components/ui/Switch";
import { ENTRY, entries as countOf } from "@/lib/book-format";
import { TONES, type EntryMode } from "@/lib/entries/draft";
import type { DraftView } from "@/lib/entries/draft-server";
import { setGenerationBusy } from "@/lib/generation-guard";
import { usePhone } from "@/components/entries/EntryAnalysis";

type Entry = DraftView["entries"][number];
const SHOWN = 8;
const stamp: React.CSSProperties = { fontFamily: "var(--font-mono), ui-monospace, monospace", fontSize: 11, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase" };
const serif = "var(--font-lora), serif";
const plate: React.CSSProperties = { background: "#FDFCF8", border: "1px solid var(--ds-card-border)", borderRadius: 6, boxShadow: "0 8px 28px rgba(44,36,25,0.1)", padding: "24px 28px" };
const solid: React.CSSProperties = { minHeight: 44, padding: "10px 20px", borderRadius: 10, border: "none", background: "#A05526", color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer" };
const quiet: React.CSSProperties = { ...solid, background: "#fff", border: "1px solid rgba(44,36,25,0.18)", color: "#4d463c", fontWeight: 600 };
const link: React.CSSProperties = { background: "none", border: "none", padding: "8px 0", minHeight: 36, color: "#A05526", fontSize: 13, fontWeight: 600, textDecoration: "underline", cursor: "pointer", textAlign: "left" };
const NAME: Record<Entry["how"], string> = { written: "Written for you", improved: "Improved", as_is: "As is" };

class OutOfInk extends Error {}
async function read(res: Response): Promise<DraftView> {
  const json = await res.json().catch(() => null);
  if (res.status === 402) throw new OutOfInk(json?.message || "You're out of Ink.");
  if (!res.ok || !json?.entries) throw new Error(json?.message || json?.error || "That didn't finish. Try again.");
  return json;
}

/** Step 5 for a book of prayers: keep the author's words or have them improved, the first 3, then the rest. */
export default function EntryDraft({ projectId }: { projectId: string }) {
  const phone = usePhone();
  const router = useRouter();
  const [view, setView] = useState<DraftView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [writing, setWriting] = useState<string | null>(null);
  const [outOfInk, setOutOfInk] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const [all, setAll] = useState(false);
  const [tones, setTones] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [oneNote, setOneNote] = useState("");
  const [freedom, setFreedom] = useState(50);
  const [foreword, setForeword] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const fail = useCallback((e: unknown) => {
    if (!mounted.current) return;
    setError(e instanceof Error ? e.message : "That didn't finish. Try again.");
    if (e instanceof OutOfInk) setOutOfInk(true);
  }, []);
  const load = useCallback(async () => read(await fetch(`/api/entries/draft?project_id=${projectId}`)), [projectId]);
  const patch = useCallback(async (body: object): Promise<DraftView | null> => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/entries/draft", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project_id: projectId, ...body }) });
      if (res.status === 409) {
        const json = await res.json().catch(() => null);
        setView(await load());
        throw new Error(json?.error || "Your book changed in another window.");
      }
      const v = await read(res);
      if (mounted.current) setView(v);
      return v;
    } catch (e) {
      fail(e);
      return null;
    } finally {
      if (mounted.current) setSaving(false);
    }
  }, [projectId, load, fail]);

  useEffect(() => {
    load().then((v) => {
      if (!mounted.current) return;
      setView(v);
      setFreedom(v.freedom);
      setActiveId(v.entries[0]?.id ?? null);
      setOpen(v.entries[0]?.theme ?? null);
      // The author's own words go in the book as they are. No model, no Ink.
      if (v.settle > 0) void patch({ action: "settle" });
    }).catch(fail);
    setForeword(localStorage.getItem(`dscribe_foreword_${projectId}`) === "true");
  }, [load, patch, fail, projectId]);
  useEffect(() => {
    setGenerationBusy(writing ? `T.H.E.O. is still writing your ${ENTRY.many}` : null);
    return () => setGenerationBusy(null);
  }, [writing]);

  // On a phone the first ones open far below the list, so bring them into view.
  const reviewing = !!view && view.samples.length > 0 && !view.feel.agreed;
  const samplesTop = useRef<HTMLDivElement>(null);
  useEffect(() => { if (reviewing) samplesTop.current?.scrollIntoView({ block: "start" }); }, [reviewing]);

  const post = useCallback(async (body: object = {}) => {
    const v = await read(await fetch("/api/entries/write", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project_id: projectId, ...body }) }));
    if (mounted.current) setView(v);
    return v;
  }, [projectId]);
  const run = useCallback(async (label: string, work: () => Promise<void>) => {
    setWriting(label);
    setError(null);
    try { await work(); } catch (e) { fail(e); }
    if (mounted.current) setWriting(null);
  }, [fail]);

  /** A batch a call. What is written is saved, so leaving or running out of Ink loses nothing. */
  const writeAll = (start: DraftView) => run(`Writing ${start.next === 1 ? `1 ${ENTRY.one}` : countOf(start.next)}...`, async () => {
    const total = start.next;
    let v = start;
    while (v.next > 0 && mounted.current) {
      const before = v.next;
      if (total > 3) setWriting(`Writing ${total - before + 1} of ${total}...`);
      v = await post();
      if (v.next >= before) throw new Error(`${countOf(v.left)} didn't come out right and ${v.left === 1 ? "wasn't" : "weren't"} charged. Press the button to try ${v.left === 1 ? "it" : "them"} again.`);
      if (!v.feel.agreed && v.samples.length) break;
    }
    if (mounted.current && v.left === 0 && v.feel.agreed) await writeForeword(false);
  });

  async function writeForeword(again: boolean) {
    if (!foreword) return;
    setWriting("Writing the foreword...");
    const res = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "foreword", project_id: projectId, creative_freedom: freedom, regenerate: again }) });
    const json = await res.json().catch(() => null);
    if (res.status === 402) throw new OutOfInk(json?.message || "The foreword needs more Ink than you have left.");
    if (!res.ok) throw new Error(`Your ${ENTRY.many} are saved. ${json?.error || "The foreword didn't finish. Try again."}`);
  }

  const themes = useMemo(() => {
    const m = new Map<string | null, Entry[]>();
    for (const e of view?.entries ?? []) (m.get(e.theme) ?? m.set(e.theme, []).get(e.theme)!).push(e);
    return [...m.entries()];
  }, [view]);

  const errorLine = error && <p role="alert" style={{ padding: "10px 14px", marginBottom: view ? 0 : 16, fontSize: 14, lineHeight: 1.5, color: "#8E2B23", background: "rgba(179,53,44,0.07)", border: "1px solid rgba(179,53,44,0.25)", borderRadius: 10 }}>{error}</p>;
  const shell = (children: React.ReactNode) => (
    <PageShell projectId={projectId} currentStep="generate" disabledStepKeys={["review", "interview", "editor"]} nextLabel="Export" onNextClick={() => router.push(`/project/${projectId}/export`)} leaveAdvice={`Every finished ${ENTRY.one} is saved. You can carry on when you come back.`}>{/* The three steps between here and Export aren't ready for a book of prayers. */}{children}{outOfInk && <InkUpgradeModal onClose={() => setOutOfInk(false)} />}</PageShell>
  );
  if (!view) return shell(error ? <div style={{ padding: "0 24px" }}>{errorLine}</div> : <Spinner />);
  if (!view.entries.length) return shell(<p style={{ padding: "24px 40px", fontSize: 15 }}>There are no {ENTRY.many} yet. Sort your words on the Analysis step first.</p>);

  // These float at the bottom of the window: the buttons that start the writing are far down the page.
  const notices = (
    <>
      {errorLine}
      {writing && (
        <div role="status" data-testid="writing" style={{ padding: "12px 16px", marginBottom: 0, borderRadius: 12, background: "rgba(217,119,6,0.08)", border: "1px solid rgba(217,119,6,0.2)", color: "#7A3A0B", fontSize: 14, lineHeight: 1.5 }}>
          <strong>{writing}</strong> Each one is saved as it&apos;s finished. If you leave, you can carry on later.
        </div>
      )}
    </>
  );
  const busy = saving || !!writing;
  const active = view.entries.find((e) => e.id === activeId) ?? view.entries[0];
  const nth = view.entries.filter((e) => e.theme === active.theme).findIndex((e) => e.id === active.id) + 1;
  const samples = view.entries.filter((e) => view.samples.includes(e.id));
  const review = samples.length > 0 && !view.feel.agreed;
  const yours = view.entries.filter((e) => e.how === "as_is" || e.edited).length;
  const byTheo = view.entries.length - yours;
  const started = byTheo > view.left;
  const scribble = view.left === 0 ? "All done!" : started ? `${byTheo - view.left} of ${byTheo} written` : `${yours} yours, ${view.left} to write`;
  const cost = view.ink.high > 0 ? `About ${view.ink.low} to ${view.ink.high} Ink. ` : "";

  const show = (e: Entry, scroll = false) => {
    setActiveId(e.id);
    setOpen(e.theme);
    setOneNote("");
    if (scroll) card.current?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const choose = (e: Entry, mode: EntryMode) => {
    if (e.mode === mode || busy) return;
    if (e.edited && !window.confirm(`You changed "${e.title}" by hand. ${mode === "keep" ? "Put your first words back" : "Have it improved from your first words"}? Your version stays in the history.`)) return;
    void patch({ action: "mode", id: e.id, mode });
  };
  const trim = (e: Entry, end: "first" | "last") => {
    if (window.confirm(`Take this off "${e.title}"?\n\n${e.edges![end]}\n\nIt goes back to your leftover words.`)) void patch({ action: "trim", id: e.id, end });
  };

  const pills = (e: Entry) => (
    <span role="group" aria-label={`What to do with ${e.title}`} style={{ display: "inline-flex", gap: 6 }}>
      {(["keep", "improve"] as const).map((m) => <button key={m} type="button" className="ds-pill" aria-pressed={e.mode === m} disabled={busy} onClick={() => choose(e, m)}>{m === "keep" ? "As is" : "Improve"}</button>)}
    </span>
  );

  return shell(
    <div className="ds-pipeline-grid ds-entry-draft" style={{ display: "grid", gridTemplateColumns: "340px minmax(0, 1fr)", gap: 24, padding: "0 40px 40px", overflowY: "auto", flex: 1 }}>
      <style>{`
        .ds-entry-draft button:disabled { opacity: 0.55; cursor: default; }
        .ds-pill { min-height: 30px; padding: 4px 13px; border-radius: 999px; border: 1px solid rgba(44,36,25,0.25); background: #fff; color: #5b5346; font: 600 12px var(--font-manrope), sans-serif; cursor: pointer; white-space: nowrap; }
        .ds-pill[aria-pressed="true"], .ds-pill.on { background: #A05526; border-color: #A05526; color: #fff; }
        .ds-nb-theme, .ds-nb-name { background: none; border: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
        .ds-nb-theme { width: 100%; min-height: 40px; display: flex; justify-content: space-between; gap: 10px; padding: 4px 8px; font-size: 1.15rem; font-weight: 700; }
        .ds-nb-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 8px; border-radius: 4px; }
        .ds-nb-name { flex: 1; min-width: 0; min-height: 36px; font-size: 1.05rem; line-height: 1.25; overflow-wrap: anywhere; }
        .ds-choice { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .ds-choice button { display: flex; gap: 12px; padding: 16px; text-align: left; border-radius: 12px; border: 1px solid rgba(44,36,25,0.16); background: rgba(44,36,25,0.03); cursor: pointer; color: #2C2419; }
        .ds-choice button[aria-checked="true"] { border-color: #A05526; background: rgba(193,122,71,0.09); }
        .ds-draft-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
        @media (max-width: 768px) {
          .ds-choice { grid-template-columns: 1fr; }
          .ds-pill { min-height: 40px; }
          .ds-nb-name { min-height: 44px; }
          .ds-draft-foot > * { width: 100%; }
        }
      `}</style>

      <div className="lined-paper" data-tut="generate-chapters" style={{ alignSelf: "start", transform: "rotate(-0.5deg)" }}>
        <div className="scribble" data-testid="scribble" style={{ top: 12, right: 15, transform: "rotate(8deg)" }}>{scribble}</div>
        <h2 className="lined-paper-title">{ENTRY.Many}</h2>
        <div className="handwritten-note">
          {themes.map(([name, list]) => {
            const isOpen = open === name;
            const shown = all || list.length <= SHOWN + 1 ? list : list.slice(0, SHOWN);
            return (
              <div key={name ?? ""}>
                <button type="button" className="ds-nb-theme" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? undefined : name); setAll(false); }}>
                  <span><span aria-hidden style={{ fontSize: "0.7em" }}>{isOpen ? "▼" : "▶"}</span> {name ?? "Not grouped yet"}</span><span>{list.length}</span>
                </button>
                {isOpen && shown.map((e) => (
                  <div key={e.id} className="ds-nb-row" data-entry={e.id} style={{ background: e.id === active.id ? "rgba(193,122,71,0.1)" : undefined }}>
                    <button type="button" className="ds-nb-name" aria-current={e.id === active.id} onClick={() => show(e, true)} style={{ textDecoration: e.id === active.id ? "underline" : "none" }}>{e.id === active.id ? "→" : "·"} {e.title}</button>
                    {e.mode === null
                      ? <span style={{ fontSize: "0.85rem", color: "#7A7358", whiteSpace: "nowrap" }}>{e.done ? "written" : "to write"}</span>
                      : <button type="button" className={`ds-pill${e.mode === "improve" ? " on" : ""}`} disabled={busy} aria-label={`${e.title}: ${e.mode === "keep" ? "as is. Switch to improve" : "improve. Switch to as is"}`} onClick={() => choose(e, e.mode === "keep" ? "improve" : "keep")}>{e.edited ? "Your edit" : e.mode === "keep" ? "As is" : "Improve"}</button>}
                  </div>
                ))}
                {isOpen && shown.length < list.length && <button type="button" className="ds-nb-name" style={{ padding: "0 8px" }} onClick={() => setAll(true)}>+ {list.length - shown.length} more</button>}
              </div>
            );
          })}
        </div>
      </div>

      <GlassCard style={{ padding: "clamp(16px, 3vw, 32px)", alignSelf: "start", minWidth: 0 }}>
        {(error || writing) && createPortal(<div style={{ position: "fixed", left: 12, right: 12, bottom: phone ? 84 : 24, maxWidth: 560, margin: "0 auto", zIndex: 60 }}><div style={{ background: "#FDFCF8", borderRadius: 12, boxShadow: "0 10px 30px rgba(44,36,25,0.28)" }}>{notices}</div></div>, document.body)}

        {review ? (
          <div ref={samplesTop} data-testid="first-ones" style={{ scrollMarginTop: 90 }}>
            <h1 style={{ fontFamily: serif, fontSize: 28, fontWeight: 500, color: "var(--text-primary)" }}>{samples.length === 1 ? "Here is the first one" : `Here are the first ${samples.length}`}</h1>
            <p style={{ fontSize: 14, color: "var(--text-secondary)", margin: "4px 0 18px" }}>{view.left > 0 ? `The other ${view.left} wait${view.left === 1 ? "s" : ""} until ${samples.length === 1 ? "this feels" : "these feel"} right.` : `That's everything there was to write.`}</p>
            {samples.map((e, i) => (
              <article key={e.id} style={{ ...plate, marginBottom: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
                  <span style={{ ...stamp, color: "#6B644F" }}>{i + 1} of {samples.length}</span>
                  <span style={{ ...stamp, color: "#A05526" }}>{e.edited ? "Your edit" : NAME[e.how]}</span>
                </div>
                <h2 style={{ fontFamily: serif, fontSize: 22, fontWeight: 500, marginBottom: 8, color: "var(--text-primary)" }}>{e.title}</h2>
                <p style={{ fontFamily: serif, fontSize: 16, lineHeight: 1.65, whiteSpace: "pre-wrap", color: "#2C2419" }}>{e.text}</p>
                {e.own && !e.edited && <Original words={e.own} />}
              </article>
            ))}
            <h3 style={{ fontSize: 15, fontWeight: 700, margin: "22px 0 10px", color: "var(--text-primary)" }}>What should change?</h3>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
              {TONES.map((t) => <button key={t} type="button" className="ds-pill" style={{ minHeight: 44, padding: "8px 18px", fontSize: 14 }} aria-pressed={tones.includes(t)} disabled={busy} onClick={() => setTones((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]))}>{t}</button>)}
            </div>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} disabled={busy} aria-label="Tell T.H.E.O. what to change" placeholder="Or tell T.H.E.O. in your own words..." style={{ width: "100%", boxSizing: "border-box", minHeight: 48, padding: "10px 16px", fontSize: 16, borderRadius: 10, border: "1px solid rgba(44,36,25,0.18)", background: "rgba(44,36,25,0.03)", marginBottom: 16 }} />
            <div className="ds-draft-foot">
              <button type="button" style={{ ...quiet, background: "rgba(193,122,71,0.1)", borderColor: "rgba(160,85,38,0.4)", color: "#A05526", borderRadius: 999 }} disabled={busy || (!tones.length && !note.trim())}
                onClick={() => void run(`Writing ${samples.length === 1 ? "it" : `these ${samples.length}`} again...`, async () => { await post({ redo: true, tones, note }); setTones([]); setNote(""); })}>Redo {samples.length === 1 ? "this one" : `these ${samples.length}`}</button>
              <button type="button" style={solid} disabled={busy} onClick={async () => { const v = await patch({ action: "agree" }); if (v?.next) await writeAll(v); else if (v) await run("Finishing...", () => writeForeword(false)); }}>
                {view.left > 0 ? `Looks good, write the other ${view.left}` : "Looks good"}
              </button>
            </div>
            <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 10 }}>Both use Ink.</p>
          </div>
        ) : (
          <>
            <div data-tut="generate-foreword" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "14px 18px", border: "1px solid var(--ds-card-border)", borderRadius: "var(--radius-sm)", marginBottom: 24 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: "var(--text-primary)" }}>Include Foreword</div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>AI-generated intro previewing the themes ahead</div>
              </div>
              <Switch label="Include a foreword" checked={foreword} disabled={busy} onChange={(on) => { setForeword(on); localStorage.setItem(`dscribe_foreword_${projectId}`, String(on)); }} />
            </div>

            <h3 id="ds-choice-q" style={{ fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>What should T.H.E.O. do with your {ENTRY.many}?</h3>
            <p style={{ fontSize: 13, color: "var(--text-secondary)", margin: "4px 0 10px" }}>This sets all of them. Change any single one in the list or below.</p>
            <div className="ds-choice" role="radiogroup" aria-labelledby="ds-choice-q">
              {([["keep", "Keep it exactly as is", "Your words go in the book untouched."], ["improve", "Improve it", "He tightens the wording and keeps your meaning."]] as const).map(([m, title, hint]) => (
                <button key={m} type="button" role="radio" aria-checked={view.mode === m} disabled={busy} onClick={() => {
                  const other = view.entries.filter((e) => e.mode && e.mode !== m && !e.edited).length;
                  const single = view.entries.some((e) => e.mode && e.mode !== view.mode);
                  if ((view.mode === m && !single) || (single && !window.confirm(`Set all your ${ENTRY.many} to "${title}"? ${countOf(other)} will change.`))) return;
                  void patch({ action: "mode", mode: m });
                }}>
                  <span aria-hidden style={{ flexShrink: 0, width: 18, height: 18, marginTop: 2, borderRadius: "50%", boxSizing: "border-box", border: view.mode === m ? "5px solid #A05526" : "1.5px solid #9b917f", background: "#fff" }} />
                  <span><span style={{ display: "block", fontSize: 14, fontWeight: 700 }}>{title}</span><span style={{ display: "block", fontSize: 13, color: "#6B644F", marginTop: 3, lineHeight: 1.45 }}>{hint}</span></span>
                </button>
              ))}
            </div>

            {byTheo > 0 && (
              <div data-tut="generate-freedom" style={{ marginTop: 22 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 600, marginBottom: 8, color: "var(--text-primary)" }}><span>Creative Freedom</span><span style={{ color: "#A05526" }}>{freedom}%</span></div>
                <CreativeFreedomSlider value={freedom} onChange={setFreedom} onCommit={(value) => { void fetch(`/api/project/${projectId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ creative_freedom: value }) }).catch(() => {}); }} />
                <p style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 6 }}>Only for the {ENTRY.many} T.H.E.O. improves or writes. Ones kept as is never change.</p>
              </div>
            )}
            <div style={{ height: 1, background: "var(--ds-card-border)", margin: "22px 0" }} />

            <div ref={card} data-testid="open-prayer" style={{ ...plate, marginBottom: 20 }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 14 }}>
                <span style={{ ...stamp, color: "#6B644F" }}>{active.theme ?? "Not grouped yet"} · {ENTRY.One} {nth}</span>
                {active.mode === null ? <span style={{ ...stamp, color: "#A05526" }}>{NAME.written}</span> : pills(active)}
              </div>
              <h2 style={{ fontFamily: serif, fontSize: 26, fontWeight: 500, marginBottom: 10, color: "var(--text-primary)" }}>{active.title}</h2>
              <p data-testid="prayer-text" style={{ fontFamily: serif, fontSize: 16, lineHeight: 1.65, whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#2C2419" }}>{(active.done ? active.text : active.own) ?? <em style={{ color: "#6B644F" }}>Not written yet. T.H.E.O. writes it from the title and theme, and never makes up anything about you.</em>}</p>
              {!active.done && active.how === "improved" && <p style={{ fontSize: 13, color: "#6B644F", marginTop: 10 }}>These are your words. T.H.E.O. hasn&apos;t improved them yet.</p>}
              {active.edited && <p style={{ fontSize: 13, color: "#6B644F", marginTop: 10 }}>You edited this one by hand, so it stays the way you left it.</p>}
              {active.done && !active.edited && active.how === "improved" && active.own && <Original words={active.own} />}
              {active.edges && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0 20px", marginTop: 12 }}>
                  <button type="button" style={link} disabled={busy} onClick={() => trim(active, "first")}>Take off the first sentence</button>
                  <button type="button" style={link} disabled={busy} onClick={() => trim(active, "last")}>Take off the last sentence</button>
                </div>
              )}
              {active.how !== "as_is" && (active.done || view.feel.agreed) && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
                  <input value={oneNote} onChange={(e) => setOneNote(e.target.value)} maxLength={300} disabled={busy} aria-label={`What to change in ${active.title}`} placeholder="What should change? (optional)" style={{ flex: "1 1 200px", minHeight: 44, boxSizing: "border-box", padding: "8px 14px", fontSize: 16, borderRadius: 10, border: "1px solid rgba(44,36,25,0.18)", background: "#fff" }} />
                  <button type="button" style={quiet} disabled={busy} onClick={() => {
                    if (active.edited && !window.confirm(`Replace your edit of "${active.title}"? Your version stays in the history.`)) return;
                    void run(`Writing "${active.title}"...`, async () => { await post({ id: active.id, note: oneNote }); setOneNote(""); });
                  }}>{active.done ? "Write it again" : "Write this one"} (uses Ink)</button>
                </div>
              )}
              {active.how !== "as_is" && <EntryVerses key={active.id} entryId={active.id} projectId={projectId} busy={busy} onOutOfInk={() => setOutOfInk(true)} />}
            </div>

            <div className="ds-draft-foot">
              <button type="button" style={{ ...quiet, borderRadius: 999 }} onClick={() => { const i = view.entries.findIndex((e) => e.id === active.id); show(view.entries[(i + 1) % view.entries.length]); }}>Next {ENTRY.one} →</button>
              {view.left > 0
                ? <button type="button" data-testid="write" style={solid} disabled={busy} onClick={() => void writeAll(view)}>{view.feel.agreed ? `Write the ${view.left === 1 ? "last one" : `${view.left} left`}` : view.left <= 3 ? `Write ${view.left === 1 ? "the 1" : `the ${view.left}`} that need${view.left === 1 ? "s" : ""} it` : `Write the first ${view.next}`}</button>
                : foreword && <button type="button" style={quiet} disabled={busy} onClick={() => void run("Writing the foreword...", () => writeForeword(true))}>Write the foreword (uses Ink)</button>}
            </div>
            <p data-testid="cost" style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 12 }}>
              {view.left > 0 ? `${cost}Your own words are free.` : `All ${countOf(view.entries.length)} are in your book.`}
            </p>
          </>
        )}
      </GlassCard>
    </div>,
  );
}

function Original({ words }: { words: string }) {
  return (
    <details style={{ marginTop: 12, fontSize: 14, color: "#5b5346" }}>
      <summary style={{ cursor: "pointer", minHeight: 32, fontWeight: 600 }}>What you said</summary>
      <p style={{ fontFamily: serif, lineHeight: 1.6, whiteSpace: "pre-wrap", marginTop: 6 }}>{words}</p>
    </details>
  );
}
