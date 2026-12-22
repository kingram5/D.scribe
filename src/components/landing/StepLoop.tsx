"use client";

import { useEffect, useRef, useState } from "react";
import "./step-loop.css";

/**
 * The home page's self-playing "how it works" (Kyle 2026-12-22): a silent
 * ~45 second loop of the eight steps, drawn in code, opening on the finished
 * book. It replaced the long scroll of steps. Dana and her talk are the same
 * example the story film uses, so the loop and the link under it match.
 *
 * Mirrors PIPELINE_V2 in src/lib/pipeline-step.ts: keep the steps in lockstep.
 *
 * Timing: the bar under the numbers IS the clock. Its animation length is the
 * scene length and its end moves to the next scene, so pausing (off screen,
 * tab hidden, or the pause button) stops the bar and the art together.
 */
export const HOW_STEPS: { title: string; short: string; desc: string; optional?: boolean }[] = [
  { title: "Upload", short: "Record, upload, or paste a YouTube link.", desc: "Record live with T.H.E.O, our ghostwriting interviewer, upload an audio file, or paste a YouTube link. Any spoken word becomes raw material." },
  { title: "Transcribe", short: "Every word, captured.", desc: "D.scribe captures every word exactly as spoken — speaker detection, timestamps, the full picture." },
  { title: "Structure", short: "You pick the chapters, length and reader.", desc: "Set your chapter count, word targets, and reader. The blueprint for your book, built before a word is written." },
  { title: "Analyze", short: "It finds the ideas already in your talk.", desc: "Key themes extracted, voice profile built, narrative arcs identified. Your ideas, mapped." },
  { title: "First Draft", short: "Every chapter, drafted in your voice.", desc: "D.scribe drafts every chapter in your voice, not a robot’s. Read each one as it lands." },
  { title: "Editor Review", short: "An editor flags what still feels thin.", desc: "An editor reads the whole draft and flags what is thin, while you pick how you’d say things.", optional: true },
  { title: "Interview", short: "T.H.E.O asks. You just talk.", desc: "T.H.E.O asks the editor’s questions out loud. Only you can answer them.", optional: true },
  { title: "Final Draft", short: "Your answers go in. Then edit any line.", desc: "Your answers go into the book. Then review every sentence, refine, and make it yours." },
];
const EXPORT_DESC = "Download your finished book as PDF or DOCX. Print-ready. Publisher-ready. Yours.";
export const HOW_STEP_COUNT = HOW_STEPS.length;

/** Scene 0 is the finished book; scenes 1 to 8 are the steps. 3.4 + 8 x 5.2 = 45 seconds. */
export const BOOK_MS = 3400;
export const STEP_MS = 5200;

const at = (s: number): React.CSSProperties => ({ animationDelay: `${s}s` });

function Book({ small }: { small?: boolean }) {
  return (
    <div className={small ? "sl-book sl-book-small" : "sl-book"}>
      <span className="sl-book-title">The Pause Is the Point</span>
      <i />
      <span className="sl-book-sub">What twelve seconds of silence taught me about being heard</span>
      <span className="sl-book-by">Dana Whitfield</span>
    </div>
  );
}

const WAVE = [34, 58, 82, 46, 96, 70, 40, 88, 62, 100, 52, 78, 36, 92, 66, 44, 84, 56, 30, 72];
function Wave({ n = 20 }: { n?: number }) {
  return (
    <span className="sl-wave">
      {WAVE.slice(0, n).map((h, i) => <b key={i} style={{ height: `${h}%`, animationDelay: `${-i * 0.17}s` }} />)}
    </span>
  );
}

const SAID = "The first time I froze on stage, I thought my career was over. Twelve seconds of silence. Then the third row leaned in. That silence saved me.".split(" ");
const NOTES = ["Twelve seconds of silence", "The room catching up", "A breath before it", "You’re going to rush", "The pause is the point", "Hear the laugh coming"];

function Scene({ n }: { n: number }) {
  switch (n) {
    case 0:
      return (
        <div className="sl-scene sl-s-book">
          <Book />
          <div className="sl-chips">
            <span className="sl-pop" style={at(0.7)}>PDF</span>
            <span className="sl-pop" style={at(0.95)}>DOCX</span>
          </div>
        </div>
      );
    case 1:
      return (
        <div className="sl-scene sl-s-upload">
          <div className="sl-drop">
            <div className="sl-file sl-fall" style={at(0.35)}>
              <span className="sl-file-ico">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M19 11a7 7 0 0 1-14 0M12 18v4" /></svg>
              </span>
              <span className="sl-file-name">Denver keynote.mp3<small>38 minutes</small></span>
              <span className="sl-tick sl-pop" style={at(3.3)}>✓</span>
            </div>
            <div className="sl-upbar"><i /></div>
            <Wave />
          </div>
        </div>
      );
    case 2:
      return (
        <div className="sl-scene sl-s-words">
          <Wave />
          <p className="sl-page">
            {SAID.map((w, i) => <span key={i} className={i > 22 ? "sl-word sl-mark" : "sl-word"} style={at(0.3 + i * 0.12)}>{w} </span>)}
          </p>
        </div>
      );
    case 3:
      return (
        <div className="sl-scene sl-s-structure">
          <div className="sl-set sl-rise" style={at(0.2)}>
            <span>Chapters</span>
            <div className="sl-chaps">{[1, 2, 3, 4, 5, 6, 7, 8].map((c, i) => <b key={c} className="sl-pop" style={at(0.5 + i * 0.13)}>{c}</b>)}</div>
          </div>
          <div className="sl-set sl-rise" style={at(1.5)}>
            <span>Words per chapter<em>1,500</em></span>
            <div className="sl-slider"><i /><b /></div>
          </div>
          <div className="sl-set sl-rise" style={at(2.7)}>
            <span>Target reader</span>
            <div className="sl-readers"><b>Christian Living</b><b className="sl-choose">Leadership</b><b>Self-Help</b></div>
          </div>
        </div>
      );
    case 4:
      return (
        <div className="sl-scene sl-s-analyze">
          <span className="sl-core sl-pop" style={at(0.1)}>Dana’s talk</span>
          {NOTES.map((t, i) => <span key={t} className={`sl-note sl-note-${i}`} style={at(0.5 + i * 0.42)}>“{t}”</span>)}
        </div>
      );
    case 5:
      return (
        <div className="sl-scene sl-s-draft">
          <ol className="sl-list">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((c, i) => <li key={c} className="sl-done" style={at(0.3 + i * 0.45)}><b>✓</b>{c}</li>)}
          </ol>
          <div className="sl-page sl-chapter">
            <small>Chapter 8</small>
            <strong>The Pause Is the Point</strong>
            <p>
              {["For years I thought silence", "meant I’d lost them. Then", "Denver. Twelve seconds of", "nothing. And a room that", "leaned in instead of", "checking out."].map((l, i) => <span key={l} className="sl-type" style={at(0.5 + i * 0.62)}>{l}</span>)}
            </p>
          </div>
        </div>
      );
    case 6:
      return (
        <div className="sl-scene sl-s-review">
          <div className="sl-page">
            <p>For years I thought silence meant I’d lost them. <span className="sl-flag">Then Denver.</span> Twelve seconds of nothing. And a room that leaned in instead of checking out.</p>
          </div>
          <div className="sl-ednote sl-rise" style={at(1.7)}>
            <small>Editor’s note</small>
            This is your best moment, and it goes by too fast. What happened in Denver?
          </div>
        </div>
      );
    case 7:
      return (
        <div className="sl-scene sl-s-interview">
          <div className="sl-ask sl-rise" style={at(0.2)}>
            <small>T.H.E.O</small>
            You said the silence saved you. What happened in Denver?
          </div>
          <div className="sl-say sl-rise" style={at(1.7)}>
            <Wave n={14} />
            <span className="sl-fade" style={at(2.4)}>“Two thousand people, and I lost my place.”</span>
          </div>
        </div>
      );
    default:
      return (
        <div className="sl-scene sl-s-final">
          <div className="sl-page">
            <p>For years I thought silence meant I’d lost them. Then Denver. <span className="sl-insert">Two thousand people, and I lost my place.</span> Twelve seconds of nothing. And a room that leaned in instead of checking out.</p>
            <span className="sl-from sl-pop" style={at(2.1)}>From your answer</span>
          </div>
          <span className="sl-ok sl-pop" style={at(3.2)}>✓ You have the last word</span>
        </div>
      );
  }
}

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
          <button type="button" className="sl-pause" aria-label={stopped ? "Play" : "Pause"} onClick={() => setStopped((v) => !v)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              {stopped ? <path d="M4 2.5v11l9-5.5z" /> : <path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" />}
            </svg>
          </button>
        </div>
        <div className="sl-clock" aria-hidden="true">
          <i
            key={turn}
            style={{ animationDuration: `${n === 0 ? BOOK_MS : STEP_MS}ms` }}
            onAnimationEnd={() => go((n + 1) % (HOW_STEP_COUNT + 1))}
          />
        </div>
        <div className="sl-body">
          <div className="sl-text">
            <span className="sl-eyebrow">{step ? `Step ${n} of ${HOW_STEP_COUNT}${step.optional ? " · Optional" : ""}` : "The finished book"}</span>
            <h3>{step ? step.title : "This started as a talk."}</h3>
            <p>{step ? step.short : "One 38-minute keynote. Eight steps."}</p>
          </div>
          <div className="sl-stage" aria-hidden="true">
            <Scene key={turn} n={n} />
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
