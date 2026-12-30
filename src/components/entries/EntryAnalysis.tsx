"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import VoiceProfilePanel from "@/components/analysis/VoiceProfilePanel";
import EntryBoard from "@/components/entries/EntryBoard";
import EntryRepeats, { type Keep } from "@/components/entries/EntryRepeats";
import GlassCard from "@/components/ui/GlassCard";
import PageShell from "@/components/ui/PageShell";
import Spinner from "@/components/ui/Spinner";
import InkUpgradeModal from "@/components/ui/InkUpgradeModal";
import BrainstormChat from "@/components/upload/BrainstormChat";
import { ENTRY, entries as countOf } from "@/lib/book-format";
import { postPatiently } from "@/lib/analysis-queue";
import { boardThemes, moveEntry, moveTheme, renameTheme, themeNamed, type Order } from "@/lib/entries/board";
import type { EntryIdea } from "@/lib/entries/ideas";
import type { EntryBookView } from "@/lib/entries/server";
import { countSources, sourceName } from "@/lib/entries/sources";
import { setGenerationBusy } from "@/lib/generation-guard";

const barBtn: React.CSSProperties = { minHeight: 44, padding: "8px 14px", fontSize: 14, fontWeight: 600, borderRadius: 8, cursor: "pointer", whiteSpace: "nowrap", background: "#fff", border: "1px solid rgba(0,0,0,0.14)", color: "#4d463c", fontFamily: "var(--font-manrope), sans-serif" };
const noteBox: React.CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 16px", marginBottom: 16, borderRadius: 12, background: "rgba(217,119,6,0.08)", border: "1px solid rgba(217,119,6,0.2)", color: "#7A3A0B", fontSize: 14, lineHeight: 1.5 };

export function usePhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const update = () => setPhone(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return phone;
}

class OutOfInk extends Error {}
async function read(res: Response): Promise<EntryBookView> {
  const json = await res.json().catch(() => null);
  if (res.status === 402) throw new OutOfInk(json?.message || "You're out of Ink.");
  if (!res.ok || !json?.entries) throw new Error(json?.message || json?.error || "That didn't finish. Try again.");
  return json;
}

/** Step 4 for a book of prayers: what was said, cut into prayers and grouped by theme. */
export default function EntryAnalysis({ projectId }: { projectId: string }) {
  const phone = usePhone();
  const [view, setView] = useState<EntryBookView | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<"outline" | "voice">("outline");
  const [open, setOpen] = useState<Set<string | null>>(new Set());
  const [ideasHidden, setIdeasHidden] = useState(false);
  const [showLeft, setShowLeft] = useState(false);
  const [outOfInk, setOutOfInk] = useState(false);
  const [talking, setTalking] = useState<EntryIdea | null>(null);
  const shownIdea = useRef<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const load = useCallback(async () => {
    const v = await read(await fetch(`/api/entries?project_id=${projectId}`));
    if (mounted.current) setView(v);
    return v;
  }, [projectId]);
  useEffect(() => { load().catch((e: Error) => setError(e.message)); }, [load]);

  useEffect(() => {
    setGenerationBusy(step ? "Analysis is still running" : null);
    return () => setGenerationBusy(null);
  }, [step]);

  /** Cut what hasn't been, then group and suggest, then learn the voice (first time only). */
  const run = useCallback(async (start: EntryBookView, moreIdeas = false): Promise<EntryBookView> => {
    let v = start;
    setError(null);
    const post = async (path: string) => read(await postPatiently(path, { project_id: projectId }, () => setStep("Catching a breath, then carrying on...")));
    try {
      const total = v.waiting.length;
      while (v.waiting.length > 0) {
        const before = v.waiting.length;
        setStep(`Finding the ${ENTRY.many} in ${sourceName(v.waiting[0])}${total > 1 ? ` (${total - before + 1} of ${total})` : ""}...`);
        v = await post("/api/entries/cut");
        if (!mounted.current) return v;
        setView(v);
        if (v.waiting.length >= before) break;
      }
      if (v.entries.length && (v.unsorted > 0 || !v.suggested || moreIdeas)) {
        setStep(moreIdeas ? "Thinking of ideas..." : `Grouping ${countOf(v.entries.length)} by theme...`);
        v = await post("/api/entries/ideas");
        if (!mounted.current) return v;
        setView(v);
        setIdeasHidden(false);
      }
      if (v.entries.length && !v.voice_profile) {
        // The outline stands without it, so a voice that didn't work never blocks the page.
        setStep("Learning how you sound...");
        const res = await postPatiently("/api/analyze/voice-profile", { project_id: projectId });
        if (res.ok) v = await load();
      }
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : "That didn't finish. Try again.");
      if (mounted.current && e instanceof OutOfInk) setOutOfInk(true);
    }
    if (mounted.current) setStep(null);
    return v;
  }, [projectId, load]);

  const save = useCallback(async (body: Record<string, unknown>): Promise<EntryBookView | null> => {
    setSaving(true);
    setError(null);
    setNote(null);
    try {
      const res = await fetch("/api/entries", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project_id: projectId, ...body }) });
      if (res.status === 409) {
        const json = await res.json().catch(() => null);
        await load();
        throw new Error(json?.error || "Your book changed in another window.");
      }
      const v = await read(res);
      setView(v);
      return v;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save. Try again.");
      return null;
    } finally {
      setSaving(false);
    }
  }, [projectId, load]);
  const arrange = (order: Order | null, extra: Record<string, unknown> = {}) => {
    // A prayer without a theme can only be saved with one.
    if (order) void save({ action: "arrange", order: order.map((o) => ({ ...o, theme: o.theme ?? "Not grouped yet" })), ...extra });
  };

  // The room is an overlay with one history entry of its own, as on the Upload
  // step: a phone's Back closes it and lands here.
  useEffect(() => {
    if (!talking) return;
    window.history.pushState({ ...window.history.state, dsStudio: true }, "", window.location.href);
    const onPop = () => setTalking(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [talking]);
  const closeRoom = useCallback(() => {
    if (window.history.state?.dsStudio) window.history.back();
    else setTalking(null);
  }, []);
  const talkDone = useCallback(async () => {
    const idea = talking;
    closeRoom();
    try {
      const had = new Set((view?.entries ?? []).map((e) => e.id));
      const after = await run(await load());
      const added = after.entries.filter((e) => !had.has(e.id));
      if (!mounted.current || after.waiting.length > 0) return;
      setNote(added.length
        ? `${added.length === 1 ? `"${added[0].title}" is` : `${countOf(added.length)} are`} in your outline, in your own words.`
        : `We didn't find a finished ${ENTRY.one} in that talk. What you said is with the leftover words, and the idea is still open.`);
      if (idea) setOpen((o) => new Set(o).add(idea.theme));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't finish. Try again.");
    }
  }, [talking, closeRoom, view, run, load]);

  const ideas = useMemo(() => (ideasHidden ? [] : view?.ideas ?? []), [view, ideasHidden]);
  const themes = useMemo(() => boardThemes(view?.entries ?? [], ideas), [view, ideas]);
  const picked = ideas.filter((i) => i.pick).length;

  function showNext() {
    const list = themes.flatMap((t) => t.ideas).filter((i) => !i.pick);
    const all = list.length ? list : themes.flatMap((t) => t.ideas);
    const next = all[(all.findIndex((i) => i.id === shownIdea.current) + 1) % all.length];
    if (!next) return;
    shownIdea.current = next.id;
    if (phone) setOpen((o) => new Set(o).add(next.theme));
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.querySelector(`[data-idea="${next.id}"]`)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center", inline: "center" });
    }));
  }

  async function pickIdea(idea: EntryIdea, pick: "talk" | "write") {
    if (pick === "talk") {
      if (idea.pick === "talk" || (await save({ action: "pick", idea_id: idea.id, pick }))) setTalking(idea);
    } else void save({ action: "pick", idea_id: idea.id, pick: idea.pick === "write" ? null : pick });
  }

  async function donePicking() {
    const before = view?.entries.length ?? 0;
    const v = await save({ action: "done" });
    if (!v) return;
    setIdeasHidden(true);
    const added = v.entries.length - before;
    if (added > 0) setNote(`${countOf(added)} added to your outline. T.H.E.O. writes ${added === 1 ? "it" : "them"} in the First Draft step.`);
  }

  async function settle([first, second]: { id: string; title: string }[], keep: Keep) {
    const v = await save({ action: "repeat", first: first.id, second: second.id, keep });
    if (v) setNote(keep === "both" ? `Both are in your book. We won't ask about these two again.` : `Kept "${(keep === "first" ? first : second).title}". The other one's words are in your leftover words.`);
  }

  const errorLine = error && <p role="alert" style={{ padding: "10px 14px", marginBottom: 16, fontSize: 14, lineHeight: 1.5, color: "#8E2B23", background: "rgba(179,53,44,0.07)", border: "1px solid rgba(179,53,44,0.25)", borderRadius: 10 }}>{error}</p>;

  const inkWall = outOfInk && <InkUpgradeModal onClose={() => setOutOfInk(false)} />;

  if (!view) {
    return <PageShell projectId={projectId} currentStep="analysis">{error ? <div style={{ padding: "0 24px" }}>{errorLine}</div> : <Spinner />}</PageShell>;
  }

  // Nothing sorted yet, or the first sort is running.
  if (view.entries.length === 0 && (view.waiting.length > 0 || view.leftovers.length === 0 || step)) {
    return (
      <PageShell projectId={projectId} currentStep="analysis">
        <div className="ds-analyze-card" style={{ padding: "0 40px 40px", maxWidth: 500, margin: "0 auto" }}>
          <GlassCard style={{ padding: 32, textAlign: "center" }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, color: "var(--text-primary)", marginBottom: 8 }}>Analysis</h1>
            <p style={{ fontSize: 14, color: "var(--text-secondary)", marginBottom: 24, lineHeight: 1.6 }}>
              {view.waiting.length > 0
                ? `Everything you said or wrote is sorted into ${ENTRY.many} and grouped by theme. Your words stay exactly as they are. Uses Ink.`
                : `There's nothing to sort yet. Talk with T.H.E.O., or add a recording or some writing on the Upload step.`}
            </p>
            {errorLine}
            {step && <Progress step={step} />}
            {view.waiting.length > 0 && (
              <button type="button" onClick={() => void run(view)} disabled={!!step} className="nodum-btn" data-tut="analysis-run" style={{ justifyContent: "center", opacity: step ? 0.6 : 1, width: "100%" }}>
                {step ? "Analyzing..." : "Run Analysis"}
              </button>
            )}
          </GlassCard>
        </div>
        {inkWall}
      </PageShell>
    );
  }

  const waiting = view.waiting.length;
  const toGo = view.set - view.entries.length;
  return (
    <PageShell projectId={projectId} currentStep="analysis">
      <div className="ds-entry-wrap" style={{ padding: "8px 40px 0", paddingBottom: ideas.length ? 200 : 96 }}>
        <style>{`
          /* On a computer PageShell clips its content, so this is what scrolls. A phone scrolls the page. */
          .ds-entry-wrap { flex: 1; min-height: 0; overflow-y: auto; }
          .ds-entry-board button:disabled { opacity: 0.4; cursor: default; }
          .ds-ideas-bar { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); z-index: 60; width: max-content; max-width: calc(100vw - 24px); box-sizing: border-box;
            display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px 20px; padding: 12px 16px; background: #fffdf8; border: 2px dashed #A05526; border-radius: 14px; box-shadow: 0 8px 28px rgba(0,0,0,0.14); }
          .ds-ideas-bar button:disabled { opacity: 0.45; cursor: default; }
          .ds-ib-buttons { display: flex; gap: 8px; }
          @media (max-width: 768px) {
            .ds-entry-wrap { flex: none; overflow: visible; padding-left: 16px !important; padding-right: 16px !important; padding-bottom: ${ideas.length ? 260 : 120}px !important; }
            .ds-ideas-bar { bottom: calc(64px + env(safe-area-inset-bottom) + 8px); width: calc(100vw - 24px); gap: 8px; padding: 10px 12px; justify-content: flex-start; }
            .ds-ib-buttons { width: 100%; }
            .ds-ib-buttons button { flex: 1 1 auto; padding: 8px 10px !important; }
          }
        `}</style>

        <div data-tut="analysis-tabs" className="ds-analysis-tabs" style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          {([["outline", `Outline (${view.entries.length} of ${countOf(view.target)})`], ["voice", "Voice Profile"]] as const).map(([k, text]) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} style={{ padding: "8px 16px", minHeight: 36, fontSize: 13, fontWeight: 600, border: "none", borderRadius: 20, background: tab === k ? "#191816" : "rgba(255,255,255,0.6)", color: tab === k ? "white" : "#6B644F", cursor: "pointer" }}>{text}</button>
          ))}
        </div>

        {errorLine}
        {step && <div style={{ ...noteBox, display: "block" }}><Progress step={step} /></div>}

        {tab === "voice" ? <VoiceProfilePanel voice={view.voice_profile} /> : (
          <>
            {note && <p role="status" data-testid="entry-note" style={{ padding: "12px 16px", marginBottom: 16, fontSize: 14, lineHeight: 1.5, color: "#2F5D3A", background: "rgba(63,125,78,0.08)", border: "1px solid rgba(63,125,78,0.25)", borderRadius: 12 }}>{note}</p>}

            {!step && waiting > 0 && (
              <div data-testid="uncut" style={noteBox}>
                <span style={{ flex: "1 1 220px" }}><strong>{countSources(view.waiting)} {waiting === 1 ? "hasn't" : "haven't"} been sorted yet.</strong> The {ENTRY.many} you have stay as they are. Uses Ink.</span>
                <button type="button" style={{ ...barBtn, background: "#92400e", borderColor: "#92400e", color: "#fff" }} onClick={() => void run(view)}>Find the {ENTRY.many} in {waiting === 1 ? "it" : "them"}</button>
              </div>
            )}
            {!step && waiting === 0 && view.unsorted > 0 && (
              <div style={noteBox}>
                <span style={{ flex: "1 1 220px" }}>{countOf(view.unsorted)} {view.unsorted === 1 ? "isn't" : "aren't"} grouped under a theme yet. Grouping uses Ink.</span>
                <button type="button" style={barBtn} onClick={() => void run(view)}>Group {view.unsorted === 1 ? "it" : "them"}</button>
              </div>
            )}

            {!step && waiting === 0 && view.repeats.length > 0 && <EntryRepeats repeats={view.repeats} entries={view.entries} busy={saving} onKeep={(pair, keep) => void settle(pair, keep)} />}

            {!step && waiting === 0 && ((ideasHidden && view.ideas.length > 0) || (view.entries.length > 0 && view.unsorted === 0 && toGo > 0 && view.ideas.length === 0)) && (
              <p style={{ marginBottom: 16, fontSize: 14, color: "#6B644F" }}>
                {view.ideas.length > 0 ? `${view.ideas.length} idea${view.ideas.length === 1 ? " is" : "s are"} still open. ` : `${countOf(toGo)} to go. `}
                <button type="button" style={{ background: "none", border: "none", padding: "10px 0", color: "#A05526", fontWeight: 600, fontSize: 14, textDecoration: "underline", cursor: "pointer" }} onClick={() => (view.ideas.length > 0 ? setIdeasHidden(false) : void run(view, true))}>
                  {view.ideas.length > 0 ? "Show them" : "Suggest ideas (uses Ink)"}
                </button>
              </p>
            )}

            {view.entries.length === 0 && <p style={{ fontSize: 15, lineHeight: 1.6, color: "#2C2419" }}>We didn&apos;t find a finished {ENTRY.one} in your words. Everything is in the leftover words below, so you can turn any of it into one.</p>}
            <EntryBoard
              themes={themes}
              phone={phone}
              open={open}
              onToggle={(name) => setOpen((o) => { const n = new Set(o); if (!n.delete(name)) n.add(name); return n; })}
              busy={saving || !!step}
              onMoveTheme={(from, to) => arrange(moveTheme(themes, from, to))}
              onRenameTheme={(name, to) => {
                // Only its own capitals or spaces changed: that's still a rename.
                const there = themeNamed(themes.filter((t) => t.name !== name), to)?.name;
                if (there && !window.confirm(`You already have a theme called "${there}". Put these ${ENTRY.many} in it?`)) return;
                to = there ?? to;
                setOpen((o) => (o.has(name) ? new Set(o).add(to) : o));
                arrange(renameTheme(themes, name, to), name ? { renamed: { from: name, to } } : {});
              }}
              onDeleteTheme={(t) => {
                const what = [t.entries.length && countOf(t.entries.length), t.ideas.length && `${t.ideas.length} idea${t.ideas.length === 1 ? "" : "s"}`].filter(Boolean).join(" and ");
                if (window.confirm(`Delete "${t.name ?? "Not grouped yet"}" with ${what}? Your words go back to the leftover words.`)) void save({ action: "remove", ids: t.entries.map((e) => e.id), theme: t.name });
              }}
              onMoveEntry={(id, to) => {
                const order = moveEntry(themes, id, to);
                if (order && "theme" in to) setOpen((o) => new Set(o).add(themeNamed(themes, to.theme)?.name ?? to.theme));
                arrange(order);
              }}
              onRetitle={(id, title) => void save({ action: "retitle", id, title })}
              onDeleteEntry={(e) => {
                if (window.confirm(`Delete "${e.title}"?${e.words === null ? "" : " Its words go back to the leftover words."}`)) void save({ action: "remove", ids: [e.id] });
              }}
              onPick={(idea, pick) => void pickIdea(idea, pick)}
            />

            {view.leftovers.length > 0 && (
              <div data-testid="leftovers" style={{ marginTop: 16, borderRadius: 12, border: "1px solid rgba(44,36,25,0.12)", background: "rgba(255,255,255,0.45)" }}>
                <button type="button" aria-expanded={showLeft} onClick={() => setShowLeft((s) => !s)} style={{ width: "100%", minHeight: 44, padding: "10px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, background: "none", border: "none", cursor: "pointer", textAlign: "left", fontSize: 14, color: "#2C2419" }}>
                  <span><strong>Leftover words ({view.leftovers.length})</strong> <span style={{ color: "#6B644F" }}>Your words that aren&apos;t in a {ENTRY.one}</span></span>
                  <span aria-hidden>{showLeft ? "▴" : "▾"}</span>
                </button>
                {showLeft && (
                  <ul style={{ listStyle: "none", margin: 0, padding: "0 16px 12px", display: "grid", gap: 10, maxHeight: 420, overflowY: "auto" }}>
                    {view.leftovers.map((l) => (
                      <li key={`${l.spans[0].transcript_id}-${l.spans[0].seg}-${l.spans[0].start}`} style={{ borderTop: "1px solid rgba(44,36,25,0.08)", paddingTop: 10, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-start", justifyContent: "space-between" }}>
                        <span style={{ flex: "1 1 240px", whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: "var(--font-lora), serif", fontSize: 15, lineHeight: 1.55 }}>{l.words}</span>
                        <button type="button" style={barBtn} disabled={saving || !!step} onClick={() => void save({ action: "keep", spans: l.spans })}>Make it a {ENTRY.one}</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {tab === "outline" && ideas.length > 0 && !step && !talking && (
        <div className="ds-ideas-bar" data-testid="ideas-bar">
          <div style={{ minWidth: 0 }}>
            <p style={{ fontSize: 14, fontWeight: 700, color: "#191816" }}>{ideas.length} idea{ideas.length === 1 ? "" : "s"} {toGo > 0 && ideas.length >= toGo ? `to get you to ${view.set}` : `for more ${ENTRY.many}`}</p>
            <p style={{ fontSize: 13, color: "#6b6459", marginTop: 1 }}>Nothing is written until you pick it. {picked} picked so far.</p>
          </div>
          <div className="ds-ib-buttons">
            <button type="button" style={barBtn} onClick={showNext}>Show next</button>
            <button type="button" style={barBtn} disabled={saving || picked === ideas.length} onClick={() => { if (window.confirm(`Skip the ${ideas.length - picked} ideas you haven't picked?`)) void save({ action: "skip" }); }}>Skip the rest</button>
            <button type="button" style={{ ...barBtn, background: "#191816", borderColor: "#191816", color: "#fff" }} disabled={saving} onClick={() => void donePicking()}>Done</button>
          </div>
        </div>
      )}

      {inkWall}
      {talking && <BrainstormChat projectId={projectId} autoStart ideaId={talking.id} onComplete={() => void talkDone()} onBack={closeRoom} />}
    </PageShell>
  );
}

function Progress({ step }: { step: string }) {
  return (
    <div role="status" style={{ marginBottom: 12 }}>
      <p style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 8, textAlign: "left" }}>{step}</p>
      <div style={{ height: 4, background: "var(--ds-card-border)", borderRadius: 2, overflow: "hidden" }}>
        <div className="ds-entry-progress" style={{ height: "100%", width: "40%", background: "linear-gradient(90deg, transparent 0%, #C17A47 50%, transparent 100%)", borderRadius: 2 }} />
      </div>
      <style>{`@keyframes dsEntryProgress { 0% { transform: translateX(-200%); } 100% { transform: translateX(350%); } } .ds-entry-progress { animation: dsEntryProgress 1.4s ease-in-out infinite; }`}</style>
    </div>
  );
}
