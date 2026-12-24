"use client";

import { useEffect, useRef, useState } from "react";
import { Playing } from "./DanaClip";
import { SCENES, SCENE_MS } from "./DanaScenes";
import "./step-loop.css";
import "./dana.css";

/**
 * The home page's self-playing "how it works" (Kyle 2026-12-22, script
 * 2026-12-24): a silent loop of about 75 seconds in which Dana and T.H.E.O. talk her
 * book through the eight steps (DanaScenes.tsx). It replaced the long scroll.
 *
 * Mirrors PIPELINE_V2 in src/lib/pipeline-step.ts: keep the steps in lockstep.
 *
 * Timing: the bar under the numbers IS the clock. It crawls from one number to
 * the next over that scene, and its end moves to the next scene, so pausing (off screen,
 * tab hidden, or the pause button) stops the bar and the art together.
 */
export const HOW_STEPS: { title: string; short: string; desc: string; optional?: boolean }[] = [
  { title: "Upload", short: "Discuss your ideas with our Thematic Human Expression Organizer (you can just call him T.H.E.O)", desc: "Record live with T.H.E.O, our ghostwriting interviewer, upload an audio file, or paste a YouTube link. Any spoken word becomes raw material." },
  { title: "Transcribe", short: "Your conversation becomes the foundation of your book.", desc: "D.scribe captures every word exactly as spoken — speaker detection, timestamps, the full picture." },
  { title: "Structure", short: "Pick the right length and reader for your audience.", desc: "Set your chapter count, word targets, and reader. The blueprint for your book, built before a word is written." },
  { title: "Analyze", short: "Uncover and organize the key points of your own words.", desc: "Key themes extracted, voice profile built, narrative arcs identified. Your ideas, mapped." },
  { title: "First Draft", short: "Your expertise, developed into chapters in your voice.", desc: "D.scribe drafts every chapter in your voice, not a robot’s. Read each one as it lands." },
  { title: "Editor Review", short: "Editorial feedback makes your manuscript stronger.", desc: "An editor reads the whole draft and flags what is thin, while you pick how you’d say things.", optional: true },
  { title: "Interview", short: "Targeted conversations fill gaps in your manuscript.", desc: "T.H.E.O asks the editor’s questions out loud. Only you can answer them.", optional: true },
  { title: "Final Draft", short: "A complete book. Your words. Your voice.", desc: "Your answers go into the book. Then review every sentence, refine, and make it yours." },
];
const EXPORT_DESC = "Download your finished book as PDF or DOCX. Print-ready. Publisher-ready. Yours.";
export const HOW_STEP_COUNT = HOW_STEPS.length;

/**
 * Where the bar's head sits when scene n starts: under number n, so it crawls
 * across the whole row once per loop and reaches each number as that step
 * begins (Kyle 2026-12-24). The numbers sit at the left of eight equal slots.
 */
const barAt = (n: number) => (n === 0 ? "0%" : n > HOW_STEP_COUNT ? "100%" : `calc(${((n - 1) / HOW_STEP_COUNT) * 100}% + var(--sl-dot) / 2)`);

export default function StepLoop() {
  // `turn` counts every scene change, so tapping the scene that is already on
  // screen (or coming round again) restarts its art from the top.
  const [{ n, turn }, setScene] = useState({ n: 0, turn: 0 });
  const [stopped, setStopped] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const story = useRef<HTMLDialogElement>(null);
  const film = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { threshold: 0.35 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const go = (next: number) => setScene((s) => ({ n: next, turn: s.turn + 1 }));
  const Scene = SCENES[n];
  const step = n > 0 ? HOW_STEPS[n - 1] : null;

  return (
    <div className="sl-wrap">
      <div
        ref={root}
        className={`sl-card${onScreen && !stopped ? "" : " sl-hold"}`}
        role="group"
        aria-label="How it works, step by step"
      >
        <div className="sl-top">
          <div className="sl-track">
            <div className="sl-dots">
              {HOW_STEPS.map((s, i) => (
                <button
                  key={s.title}
                  type="button"
                  className={i + 1 === n ? "is-on" : i + 1 < n ? "is-past" : ""}
                  aria-label={`Step ${i + 1}: ${s.title}`}
                  aria-current={i + 1 === n ? "step" : undefined}
                  onClick={() => go(i + 1)}
                >
                  <span>{i + 1}</span>
                </button>
              ))}
            </div>
            <div className="sl-clock" aria-hidden="true">
              <i
                key={turn}
                style={{ "--from": barAt(n), "--to": barAt(n + 1), animationDuration: `${SCENE_MS[n]}ms` } as React.CSSProperties}
                onAnimationEnd={() => go((n + 1) % (HOW_STEP_COUNT + 1))}
              />
            </div>
          </div>
          <button type="button" className="sl-pause" aria-label={stopped ? "Play" : "Pause"} onClick={() => setStopped((v) => !v)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              {stopped ? <path d="M4 2.5v11l9-5.5z" /> : <path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" />}
            </svg>
          </button>
        </div>
        <div className={`sl-body${step ? "" : " sl-open"}`}>
          <div className="sl-text">
            {step && <span className="sl-eyebrow">{`Step ${n} of ${HOW_STEP_COUNT}${step.optional ? " · Optional" : ""}`}</span>}
            <h3>{step ? step.title : "What if writing your book started with a simple conversation?"}</h3>
            <p>{step ? step.short : "Watch Dana turn her expertise into polished chapters."}</p>
          </div>
          <div className="sl-stage" aria-hidden="true">
            <Playing.Provider value={onScreen && !stopped}><Scene key={turn} /></Playing.Provider>
          </div>
        </div>
      </div>

      <div className="sl-under">
        <button
          type="button"
          className="sl-story-link"
          onClick={() => {
            story.current?.showModal();
            void film.current?.play().catch(() => {});
          }}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" /></svg>
          Watch Dana’s story <span>1 min, with sound</span>
        </button>
        <p className="sl-example">Dana and her book are an example.</p>
      </div>

      <details className="sl-all">
        <summary>All eight steps in detail</summary>
        <ol>
          {HOW_STEPS.map((s) => (
            <li key={s.title}><h3>{s.title}</h3><p>{s.optional ? "Optional. " : ""}{s.desc}</p></li>
          ))}
          <li className="sl-all-end"><h3>Export</h3><p>{EXPORT_DESC}</p></li>
        </ol>
      </details>

      <dialog
        ref={story}
        className="sl-story"
        aria-label="Dana’s story"
        onClose={() => film.current?.pause()}
        onClick={(e) => { if (e.target === story.current) story.current?.close(); }}
      >
        <button type="button" className="sl-story-close" aria-label="Close" onClick={() => story.current?.close()}>✕</button>
        <video ref={film} className="sl-story-film" controls playsInline preload="none" poster="/dana-story-poster.jpg">
          <source src="/dana-story.mp4" type="video/mp4" />
        </video>
      </dialog>
    </div>
  );
}
