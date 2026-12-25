"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { magnetic } from "@/components/ui/motion";
import { CinematicMurmurWaveform, CinematicCircularText } from "@/components/landing/CinematicClient";
import { useLandingData } from "@/components/landing/LandingDataContext";
import { FAQ_ITEMS } from "@/components/landing/faq";
// FOUNDER import removed (Kyle 2026-09-19): the footer no longer carries his name.
import "../cinematic-landing.css";
import PublicMobileMenu from "@/components/landing/PublicMobileMenu";
import HeroPriceLink from "@/components/landing/HeroPriceLink";
import { FOUNDING_BAR_HEIGHT } from "@/lib/founding-offer";
import GiftSection from "@/components/landing/GiftSection";
import StepLoop, { HOW_STEP_COUNT } from "@/components/landing/StepLoop";

function MicIcon({ className, size = 20 }: { className?: string; size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" x2="12" y1="19" y2="22" />
    </svg>
  );
}

function useInView(ref: React.RefObject<HTMLElement | null>, threshold = 0.15) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setVisible(true); obs.disconnect(); } },
      { threshold }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [ref, threshold]);
  return visible;
}

// Continuous visibility (does not latch) — used to pause animation loops off-screen
function useOnScreen(ref: React.RefObject<HTMLElement | null>, threshold = 0.1) {
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { threshold });
    obs.observe(el);
    return () => obs.disconnect();
  }, [ref, threshold]);
  return onScreen;
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Paper-theme colors for the in-page app mocks.
// Values mirror the REAL app tokens in globals.css (.paper-theme) so the
// marketing depiction and the product stay in lockstep — update both together.
const P = {
  paper:       "#F4F1E8",   // --env-bg / --ds-paper (paper-theme)
  cardBg:      "#FFFFFF",   // --ds-card-bg
  cardBorder:  "rgba(44,36,25,0.08)", // --ds-card-border
  inputBg:     "#EAE6DF",   // --ds-surface
  textPrimary: "#2C2419",   // --text-primary
  textSec:     "#6B644F",   // --text-secondary (AA on paper)
  textTert:    "#716A53",   // --text-tertiary (AA on paper)
  accent:      "#C17A47",   // --ds-accent-400
};

// ---------------------------------------------------------------------------
// Brainstorm chat mock — animated replica of the real BrainstormChat UI
// ---------------------------------------------------------------------------

const BS_SCRIPTS = [
  // 1 - Entrepreneur
  [
    { role: "user", text: "I want to write a book about building my business from zero to a million dollars" },
    { role: "ai",   text: "That's a powerful story. What was the single moment you knew it was actually going to work?" },
    { role: "user", text: "When our first corporate client signed a six-figure deal. I just sat in my car and cried" },
    { role: "ai",   text: "What had you given up to get to that moment? What did that contract really mean?" },
    { role: "user", text: "Everything. I hadn't paid myself in eight months. My wife believed in me more than I did" },
    { role: "ai",   text: "That's the heart of the book right there. Who do you most want to read this story?" },
    { role: "user", text: "Other entrepreneurs in the dark years, when you don't know if it's going to work" },
    { role: "ai",   text: "The dark years. What kept you going when you had every reason to quit?" },
    { role: "user", text: "Stubbornness. And one mentor who said the hardest part is always right before the breakthrough" },
    { role: "ai",   text: "That mentor deserves a chapter. What's the one thing he told you that changed everything?" },
    { role: "user", text: "He said: 'Stop trying to be ready. You never will be. Just ship the thing.'" },
    { role: "ai",   text: "That's your title. Or your first chapter. Let's build the whole structure around that moment." },
  ],
  // 2 - Grief & Running
  [
    { role: "user", text: "I want to write about the year I ran 12 marathons and what it taught me about grief" },
    { role: "ai",   text: "Grief and running. Both pull you forward. Who did you lose, and when did the running start?" },
    { role: "user", text: "My dad. Six months after the funeral I signed up for a race just to have something to wake up for" },
    { role: "ai",   text: "Something to wake up for. That's a book right there. What did the first race feel like?" },
    { role: "user", text: "Terrible. I cried through mile eight. But I finished, and for the first time in months I felt something" },
    { role: "ai",   text: "What was that feeling exactly. Not hope. Something more specific." },
    { role: "user", text: "Like I was still here. Like my body was proof I was alive even when my mind wasn't sure" },
    { role: "ai",   text: "That's extraordinary. Did the other runners know what you were carrying?" },
    { role: "user", text: "One woman did. She ran beside me for three miles without saying a word. Just stayed there." },
    { role: "ai",   text: "She has to be in the book. What would you want readers to take from your story?" },
    { role: "user", text: "That grief doesn't end. It changes shape. Running didn't fix me. It gave the pain somewhere to go." },
    { role: "ai",   text: "That's your last line. Now let's work backward and build everything that earns it." },
  ],
  // 3 - ER Doctor
  [
    { role: "user", text: "I've been an ER doctor for 22 years and I want to write about what the job really looks like" },
    { role: "ai",   text: "What does the public get most wrong about emergency medicine?" },
    { role: "user", text: "That it's dramatic. Mostly it's exhaustion, paperwork, and holding a broken system together" },
    { role: "ai",   text: "And yet you stayed for 22 years. What keeps an ER doctor showing up?" },
    { role: "user", text: "The moments. You can go 14 hours of chaos and one patient looks at you and you remember why" },
    { role: "ai",   text: "Tell me about one of those moments. A specific patient, a specific night." },
    { role: "user", text: "A kid came in alone at 2am. Fourteen years old. I won't say why. I stayed with him until morning." },
    { role: "ai",   text: "You don't have to say more. What does a night like that cost you?" },
    { role: "user", text: "Everything you don't talk about. That's why I'm writing this. Because we don't talk about it." },
    { role: "ai",   text: "Who should read this? Other doctors, or people who've never seen inside an ER?" },
    { role: "user", text: "Both. I want patients to understand what we carry. And young doctors to know it's okay to feel it." },
    { role: "ai",   text: "That's your purpose. This isn't just a memoir. It's permission. Let's build it around that." },
  ],
  // 4 - Family Legacy
  [
    { role: "user", text: "My grandmother came from Cuba in 1962 and I want to write her story before it's lost" },
    { role: "ai",   text: "Before it's lost. That urgency is real. Is she still with you?" },
    { role: "user", text: "She's 91. Her memory comes and goes. I've been recording her on my phone for two years" },
    { role: "ai",   text: "Two years of recordings. What does she talk about most when she's clear?" },
    { role: "user", text: "The house she left behind. She had a mango tree in the yard. Describes it like she can still smell it" },
    { role: "ai",   text: "The mango tree. That's the image that carries the whole book. What did leaving Cuba cost her?" },
    { role: "user", text: "Everything material. But she always said she left with the important things: her kids, her faith, her recipes" },
    { role: "ai",   text: "Her recipes. Are they written down anywhere?" },
    { role: "user", text: "Only in her head. I've been writing them down too. I want the book to include them as memory" },
    { role: "ai",   text: "A memoir with recipes woven through it. Each dish a portal to a different chapter of her life." },
    { role: "user", text: "Exactly. I want my kids to cook her ropa vieja and feel like they actually knew her" },
    { role: "ai",   text: "That's the most beautiful reason to write a book I've heard. Let's make sure it does exactly that." },
  ],
  // 5 - Life Coach
  [
    { role: "user", text: "I'm a life coach and I want to write about the one question that changed every client I've had" },
    { role: "ai",   text: "One question. What is it?" },
    { role: "user", text: "'What would you do if you weren't afraid?' Simple. But most people have never honestly answered it." },
    { role: "ai",   text: "Why not? What stops people from answering?" },
    { role: "user", text: "They've confused their fears with their identity. They think the fear IS them." },
    { role: "ai",   text: "That's a powerful distinction. When did you realize it yourself?" },
    { role: "user", text: "When I almost didn't become a coach. I told myself I wasn't qualified. That was fear, not fact." },
    { role: "ai",   text: "So the book is also your story. What happened when you finally asked yourself that question?" },
    { role: "user", text: "I quit my corporate job in 48 hours. Best decision of my life. Terrifying for six months after." },
    { role: "ai",   text: "The terror is part of the story. What do you want readers to do after finishing your book?" },
    { role: "user", text: "Write down their answer and actually do something about it that same week." },
    { role: "ai",   text: "That's your call to action and your last chapter. Let's design the whole book to build toward it." },
  ],
  // 6 - Faith
  [
    { role: "user", text: "I've been leading our congregation for fifteen years and I want to write about everyday faith" },
    { role: "ai",   text: "Everyday faith. What does that mean to you, separate from Sunday morning faith?" },
    { role: "user", text: "Most people think faith is for big moments. Funerals, miracles, weddings. But it lives in the Tuesday" },
    { role: "ai",   text: "The Tuesday afternoon. What does faith actually look like there?" },
    { role: "user", text: "It looks like choosing patience in the checkout line. Forgiving someone before they ask. Showing up anyway." },
    { role: "ai",   text: "Those are stories, not principles. Which one changed you personally the most?" },
    { role: "user", text: "When I almost walked away from ministry. I was burned out. Empty. Preaching words I wasn't feeling." },
    { role: "ai",   text: "What brought you back?" },
    { role: "user", text: "I admitted it from the pulpit. That I was dry. That I needed the congregation as much as they needed me." },
    { role: "ai",   text: "That moment of honesty belongs in the first chapter. What happened after you said it?" },
    { role: "user", text: "People cried. Then we prayed together. It was the most alive our church had felt in years." },
    { role: "ai",   text: "That's the whole book in one scene. Faith isn't performance. It's presence. Let's build from there." },
  ],
];

function BrainstormMock() {
  const [displayed, setDisplayed] = useState<{ role: string; text: string }[]>([]);
  const [currentText, setCurrentText] = useState("");
  const [typingRole, setTypingRole] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [fading, setFading] = useState(false);
  const scriptSetRef = useRef(0);
  const messagesRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(rootRef);

  useEffect(() => {
    // Type-on loop runs only while the mock is on screen; static under reduced motion
    if (!onScreen || prefersReducedMotion()) return;
    let cancelled = false;

    async function sleep(ms: number) {
      return new Promise<void>(r => setTimeout(r, ms));
    }

    async function typeMessage(text: string, role: string) {
      if (cancelled) return;
      setTypingRole(role);
      setCurrentText("");
      for (let i = 0; i <= text.length; i++) {
        if (cancelled) return;
        setCurrentText(text.slice(0, i));
        await sleep(22);
      }
      if (cancelled) return;
      setDisplayed(prev => [...prev, { role, text }]);
      setCurrentText("");
      setTypingRole(null);
    }

    async function run() {
      const script = BS_SCRIPTS[scriptSetRef.current % BS_SCRIPTS.length];
      await sleep(600);
      for (let i = 0; i < script.length; i++) {
        if (cancelled) return;
        const entry = script[i];
        if (entry.role === "ai") {
          setThinking(true);
          await sleep(1100);
          if (cancelled) return;
          setThinking(false);
        }
        await typeMessage(entry.text, entry.role);
        if (cancelled) return;
        await sleep(600);
      }
      // Fade out, rotate to next script
      if (cancelled) return;
      setFading(true);
      await sleep(800);
      if (cancelled) return;
      setDisplayed([]);
      scriptSetRef.current += 1;
      setFading(false);
      await sleep(500);
      if (!cancelled) run();
    }

    run();
    return () => { cancelled = true; };
  }, [onScreen]);

  useEffect(() => {
    if (messagesRef.current) {
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
    }
  }, [displayed, currentText, thinking]);

  const accent = P.accent;
  const paper  = P.paper;
  const cardBg = P.cardBg;
  const border = P.cardBorder;
  const ink    = P.textPrimary;

  return (
    <div ref={rootRef} className="lv2-brainstorm-inner" style={{
      background: paper,
      borderRadius: 20,
      boxShadow: "0 32px 80px rgba(0,0,0,0.18), 0 0 0 1px rgba(0,0,0,0.06)",
      display: "flex",
      flexDirection: "column",
      height: 650,
      width: "min(840px, 100%)",
      maxWidth: "100%",
      overflow: "hidden",
      opacity: fading ? 0 : 1,
      transition: "opacity 0.6s ease",
    }}>
      {/* Header */}
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "14px 18px",
        borderBottom: `1px solid ${border}`,
        width: "100%",
        flexShrink: 0,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: ink }}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 2L4 7l5 5" />
          </svg>
          <span style={{ fontFamily: "var(--font-manrope), sans-serif", fontSize: 13, fontWeight: 600, color: ink }}>
            Brainstorm Session
          </span>
        </div>
        <div style={{
          background: accent, color: paper,
          padding: "6px 14px", borderRadius: 8,
          fontSize: 12, fontWeight: 600,
          fontFamily: "var(--font-manrope), sans-serif",
          cursor: "default",
        }}>
          Finish & Transcribe →
        </div>
      </div>

      {/* Messages */}
      <div ref={messagesRef} style={{
        flex: 1, overflowY: "auto", padding: "16px 20px",
        display: "flex", flexDirection: "column", gap: 12,
        width: "100%",
      }}>
        {displayed.map((m, i) => (
          <div key={i} style={{ display: "flex", justifyContent: m.role === "user" ? "flex-end" : "flex-start" }}>
            <div style={{
              maxWidth: "80%",
              padding: "10px 16px",
              borderRadius: m.role === "user" ? "16px 16px 4px 16px" : "16px 16px 16px 4px",
              background: m.role === "user" ? accent : "rgba(0,0,0,0.05)",
              color: m.role === "user" ? paper : ink,
              fontSize: 14,
              lineHeight: 1.5,
              fontFamily: "var(--font-manrope), sans-serif",
            }}>
              {m.text}
            </div>
          </div>
        ))}

        {/* Currently typing */}
        {typingRole && (
          <div style={{ display: "flex", justifyContent: typingRole === "user" ? "flex-end" : "flex-start" }}>
            <div style={{
              maxWidth: "80%",
              padding: "10px 16px",
              borderRadius: typingRole === "user" ? "16px 16px 4px 16px" : "16px 16px 16px 4px",
              background: typingRole === "user" ? accent : "rgba(0,0,0,0.05)",
              color: typingRole === "user" ? paper : ink,
              fontSize: 14,
              lineHeight: 1.5,
              fontFamily: "var(--font-manrope), sans-serif",
              whiteSpace: "pre-wrap",
            }}>
              {currentText}
              <span style={{
                display: "inline-block", width: 2, height: "1em",
                background: typingRole === "user" ? "rgba(255,255,255,0.8)" : "rgba(0,0,0,0.4)",
                marginLeft: 2, verticalAlign: "text-bottom",
                animation: "bs-dot-pulse 0.7s step-end infinite",
              }} />
            </div>
          </div>
        )}

        {/* AI thinking dots */}
        {thinking && (
          <div style={{ display: "flex", justifyContent: "flex-start" }}>
            <div style={{
              padding: "12px 18px",
              borderRadius: "16px 16px 16px 4px",
              background: "rgba(0,0,0,0.05)",
              display: "flex", gap: 5, alignItems: "center",
            }}>
              {[0, 0.2, 0.4].map((delay, i) => (
                <div key={i} style={{
                  width: 7, height: 7, borderRadius: "50%",
                  background: "rgba(0,0,0,0.3)",
                  animation: `bs-dot-pulse 1.2s ease-in-out ${delay}s infinite`,
                }} />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Input area */}
      <div style={{
        padding: "12px 16px 16px",
        borderTop: `1px solid ${border}`,
        flexShrink: 0,
      }}>
        <div style={{
          display: "flex", alignItems: "center", gap: 10,
          background: "rgba(255,255,255,0.8)",
          border: `1px solid rgba(0,0,0,0.1)`,
          borderRadius: 16,
          padding: "10px 14px",
        }}>
          <div style={{
            flex: 1, fontSize: 14, fontFamily: "var(--font-manrope), sans-serif",
            color: "rgba(0,0,0,0.3)", lineHeight: 1.5,
          }}>
            Share your ideas…
          </div>
          <div style={{
            width: 36, height: 36, borderRadius: 10, flexShrink: 0,
            background: cardBg, border: `1px solid ${border}`,
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
          </div>
          <div style={{
            width: 36, height: 36, borderRadius: 10, flexShrink: 0,
            background: accent, display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </div>
        </div>
        <div style={{ fontSize: 11, color: "rgba(0,0,0,0.3)", textAlign: "center", marginTop: 6, fontFamily: "var(--font-manrope), sans-serif" }}>
          {displayed.length >= 2 ? `${Math.floor(displayed.length / 2)} exchanges · Ready to finish when you are` : "Keep going, share a few more ideas before finishing"}
        </div>
      </div>
    </div>
  );
}

// Cover palette mirrors the dashboard library (Bookshelf.tsx COVERS): the same
// six leather treatments, so the books on the landing page read as books from
// the same shelf as the app.
const LEATHER = (hi: string, mid: string, lo: string) =>
  `radial-gradient(ellipse at 28% 18%, rgba(255,235,200,0.18) 0%, transparent 42%), linear-gradient(160deg, ${hi} 0%, ${mid} 45%, ${lo} 100%)`;
const LANDING_BOOKS = [
  {
    title: "Leading With Clarity",
    author: "Marcus T.",
    genre: "Business / Leadership",
    cover: LEATHER("#8A3A30", "#6E2A2A", "#3E1615"), // oxblood
    snippet: "The first time I told my team I didn't have the answer, I expected to lose their trust. Instead, I gained it. Leadership isn't about certainty. It's about direction. For years I thought great leaders never showed doubt. I was wrong. The teams that trusted me most were the ones who watched me sit with a hard problem, think out loud, and admit when I needed help. That vulnerability wasn't weakness. It was the whole thing.",
    review: "I never thought I'd write a book. But after years of leading teams through uncertainty, I realized the lessons I was sharing in meetings deserved a wider audience. D. scribe turned three hours of rambling voice memos into twelve coherent chapters.",
  },
  {
    title: "Faith in the Everyday",
    author: "Pastor Renee J.",
    genre: "Faith Community",
    cover: LEATHER("#2F5A46", "#244235", "#142720"), // forest
    snippet: "Grace doesn't wait for Sunday. I found it in the checkout line, in the argument I didn't start, in the apology I finally made. It lives in the ordinary. My congregation had been asking me to write this down for years: the small moments, the quiet miracles hiding inside Tuesday afternoons. I kept saying I wasn't a writer. But I had been preaching for twenty-six years. I had something to say.",
    review: "My congregation had been asking me to write down my sermons for years. What I couldn't have done in a decade, D. scribe helped me accomplish in a weekend. Every word still sounds like me.",
  },
  {
    title: "The Anxiety Playbook",
    author: "Dr. Sam K.",
    genre: "Self-Help",
    cover: LEATHER("#2E4A66", "#223449", "#121D2B"), // navy
    snippet: "Anxiety lies to you about the future. The most powerful skill isn't silencing it. It's acting anyway, one small step at a time. I've spent fifteen years as a therapist saying this. The book I ended up writing isn't about curing anxiety. It's about learning to move while it's loud. Every tool inside came from someone who thought they were too broken to use it, and used it anyway.",
    review: "I recorded my thoughts during my morning runs for three months. D. scribe organized them into something I'm genuinely proud of, a practical guide that my patients actually want to read.",
  },
  {
    title: "Fifty Miles, Fifty Lessons",
    author: "James R.",
    genre: "Running / Memoir",
    cover: LEATHER("#7A5030", "#5A3A22", "#31200F"), // saddle brown
    snippet: "I signed up for my first ultramarathon at 47, eighteen months after my divorce. People thought I was having a crisis. Maybe I was. But somewhere around mile thirty-one on a trail in Colorado, I stopped running away from something and started running toward it. This book isn't really about running. It's about what happens when you put your body through something your mind says is impossible, and you survive it, and learn to do it again.",
    review: "I never journaled, never kept notes, just ran. D. scribe turned thirty voice recordings from my training runs into a real manuscript. People at my gym ask me where they can buy it.",
  },
  {
    title: "The First Generation",
    author: "Maria L.",
    genre: "Immigration / Family",
    cover: LEATHER("#5E3A5E", "#4A2A47", "#2A1628"), // plum
    snippet: "My mother crossed the border with eleven dollars and a name written on a napkin. She never learned to read English. Forty years later, I'm writing her story in a language she never had. This book is for every child who grew up translating: at the doctor's office, at the bank, at parent-teacher conferences. You weren't the child. You were the bridge. And that shaped you in ways you're still discovering.",
    review: "Writing this felt impossible. Too emotional, too personal, too much. D. scribe gave me enough distance to tell the story honestly. My mother cried the first time I read it to her.",
  },
  {
    title: "Built From the Ground Up",
    author: "Derek O.",
    genre: "Entrepreneurship",
    cover: LEATHER("#5C5A38", "#4A4A2E", "#2A2A18"), // olive
    snippet: "I started my company with a work truck, a phone, and a list of people who owed me favors. No MBA. No investors. No plan beyond showing up every day. Eight years later we had forty-two employees and more work than we could handle. I'm not a business genius. I just refused to quit longer than anyone else did. This book is the manual I wish I'd had. The honest, unglamorous version of building something from nothing, mistake by mistake.",
    review: "Three years of late nights and hard lessons. I kept saying I'd write it all down someday. D. scribe made someday happen in about two weekends. Worth every minute.",
  },
];

function LandingBook({ title, author, cover, snippet, interactive = true }: { title: string; author: string; cover: string; snippet: string; interactive?: boolean }) {
  return (
    <div className="lbook-root" style={{ perspective: 1000, width: BOOK_W, height: BOOK_H, margin: "0 auto", cursor: "default" }}>
      <div className={`lbook-wrap${interactive ? "" : " lbook-static"}`} style={{ width: "100%", height: "100%", position: "relative", transformStyle: "preserve-3d" }}>
        {/* Glow */}
        <div className="lbook-glow" style={{ position: "absolute", bottom: -20, left: 20, right: 20, height: 40, background: "radial-gradient(ellipse, rgba(193,122,71,0.25) 0%, transparent 70%)", opacity: 0, transition: "opacity 0.6s ease", transform: "translateZ(-1px)" }} />
        {/* Back cover */}
        <div style={{ position: "absolute", inset: 0, background: "#2C1F15", borderRadius: "2px 10px 10px 2px", transform: "translateZ(-24px)" }} />
        {/* Page block */}
        <div style={{ position: "absolute", top: 4, bottom: 4, right: 0, width: 28, background: "linear-gradient(to right, #E8E0D0, #F4F1E8 30%, #EDE8DC 70%, #E0D8C8)", transform: "translateZ(-12px) translateX(4px)", borderRadius: "0 5px 5px 0", boxShadow: "inset -1px 0 2px rgba(0,0,0,0.05)" }}>
          {Array.from({ length: 26 }).map((_, i) => (
            <div key={i} style={{ position: "absolute", right: 2, top: 8 + i * 13, width: 20, height: 0.5, background: "rgba(0,0,0,0.04)" }} />
          ))}
        </div>
        {/* Spine */}
        <div style={{ position: "absolute", left: -12, top: 0, bottom: 0, width: 24, background: "linear-gradient(90deg, rgba(0,0,0,0.4), rgba(0,0,0,0.15) 30%, rgba(255,255,255,0.05) 70%, rgba(0,0,0,0.1))", transform: "rotateY(90deg) translateZ(0px)", transformOrigin: "right center", borderRadius: "4px 0 0 4px" }}>
          <div style={{ position: "absolute", top: 20, left: 4, right: 4, height: 1, background: "rgba(193,122,71,0.3)" }} />
          <div style={{ position: "absolute", bottom: 20, left: 4, right: 4, height: 1, background: "rgba(193,122,71,0.3)" }} />
        </div>
        {/* Inner page — revealed when cover swings open */}
        <div style={{ position: "absolute", inset: 0, background: "#FAF8F3", borderRadius: "2px 14px 14px 2px", display: "flex", flexDirection: "column", justifyContent: "center", padding: "24px 20px", boxSizing: "border-box", overflow: "hidden" }}>
          <div style={{ width: 20, height: 1, background: "#C17A47", opacity: 0.5, marginBottom: 16 }} />
          <p style={{ fontFamily: "var(--font-lora), serif", fontStyle: "italic", fontSize: 11.5, lineHeight: 1.75, color: "#4A3D2C" }}>
            &ldquo;{snippet}&rdquo;
          </p>
        </div>
        {/* Front cover — rotates open on hover */}
        <div className="lbook-cover" style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d", transformOrigin: "left center", transition: "transform 0.75s cubic-bezier(0.16,1,0.3,1)" }}>
          {/* Front face */}
          <div className="lbook-cover-front" style={{ position: "absolute", inset: 0, background: cover, borderRadius: "2px 14px 14px 2px", padding: "32px 24px", display: "flex", flexDirection: "column", justifyContent: "space-between", overflow: "hidden", backfaceVisibility: "hidden" }}>
            <div style={{ position: "absolute", inset: 0, backgroundImage: "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 100 100' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")", opacity: 0.04, mixBlendMode: "multiply", pointerEvents: "none" }} />
            <div style={{ position: "absolute", top: 14, left: 14, right: 14, height: 1, background: "linear-gradient(to right, transparent, rgba(193,122,71,0.3), transparent)" }} />
            <div style={{ position: "relative", zIndex: 1 }}>
              <div style={{ width: 28, height: 1, background: "rgba(193,122,71,0.5)", marginBottom: 18 }} />
              <h3 className="lbook-title" style={{ fontFamily: "var(--font-playfair), serif", fontStyle: "italic", fontSize: 22, fontWeight: 500, color: "#F4E8D1", lineHeight: 1.2, textShadow: "0 1px 3px rgba(0,0,0,0.3)", margin: 0, textWrap: "balance" }}>{title}</h3>
              <p className="lbook-author" style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em", color: "rgba(255,255,255,0.4)", fontFamily: "var(--font-manrope), sans-serif", marginTop: 10 }}>{author}</p>
            </div>
            <div style={{ position: "absolute", bottom: 14, left: 14, right: 14, height: 1, background: "linear-gradient(to right, transparent, rgba(193,122,71,0.2), transparent)" }} />
            {/* The ❦ seal every finished book carries in the dashboard library */}
            <span aria-hidden="true" style={{ position: "absolute", right: 16, bottom: 24, fontSize: 15, color: "#E3C27E", textShadow: "0 1px 0 rgba(0,0,0,0.6)", zIndex: 2 }}>❦</span>
          </div>
          {/* Inside of cover (paper) */}
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(135deg, #EDE5D8, #F5EFE4)", borderRadius: "2px 14px 14px 2px", transform: "rotateY(180deg) translateZ(1px)", backfaceVisibility: "hidden" }} />
        </div>
      </div>
    </div>
  );
}

const BOOK_W = 266;
const BOOK_H = 373;

function BookCarousel({ books }: { books: typeof LANDING_BOOKS }) {
  const [current, setCurrent] = useState(0);
  const n = books.length;

  function circularOffset(i: number) {
    let d = ((i - current) % n + n) % n;
    if (d > Math.floor(n / 2)) d -= n;
    return d;
  }

  const goNext = () => setCurrent(c => (c + 1) % n);
  const goPrev = () => setCurrent(c => (c - 1 + n) % n);

  const arrowStyle: React.CSSProperties = {
    position: "absolute", top: `calc(50% - ${BOOK_H / 2 + 8}px)`, marginTop: BOOK_H / 2,
    width: 48, height: 48, borderRadius: "50%",
    background: "rgba(193,122,71,0.12)", border: "1px solid rgba(193,122,71,0.3)",
    color: "#C17A47", fontSize: 26, cursor: "pointer",
    display: "flex", alignItems: "center", justifyContent: "center",
    transition: "background 0.2s",
    zIndex: 20,
  };

  return (
    <div className="lbook-carousel">
      {/* 3D Stage */}
      <div className="lbook-stage" style={{ position: "relative", height: BOOK_H + 60, perspective: "1400px", perspectiveOrigin: "50% 50%", overflowX: "clip" }}>
        {books.map((book, i) => {
          const d = circularOffset(i);
          const isCenter = d === 0;
          const isAdj = Math.abs(d) === 1;
          const isVisible = Math.abs(d) <= 1;
          const tx = d * 348;
          const scale = isCenter ? 1 : 0.72;
          const ry = d * -28;
          const opacity = isCenter ? 1 : isAdj ? 0.65 : 0;

          return (
            <div
              key={book.title}
              onClick={() => {
                if (d === 1) goNext();
                if (d === -1) goPrev();
              }}
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                transform: `translate(calc(-50% + ${tx}px), -50%) scale(${scale}) rotateY(${ry}deg)`,
                opacity,
                zIndex: isCenter ? 10 : isAdj ? 5 : 0,
                transition: "transform 0.65s cubic-bezier(0.16,1,0.3,1), opacity 0.65s cubic-bezier(0.16,1,0.3,1)",
                cursor: isAdj ? "pointer" : "default",
                pointerEvents: isVisible ? "auto" : "none",
              }}
            >
              <LandingBook {...book} interactive={isCenter} />
            </div>
          );
        })}
      </div>

      {/* Arrows */}
      <button onClick={goPrev} aria-label="Previous book" className="lbook-arrow" style={{ ...arrowStyle, left: 16 }}>‹</button>
      <button onClick={goNext} aria-label="Next book" className="lbook-arrow" style={{ ...arrowStyle, right: 16 }}>›</button>

      {/* Dots */}
      <div className="lbook-dots" style={{ display: "flex", justifyContent: "center", gap: 4, marginTop: 8 }}>
        {books.map((_, i) => (
          <button
            key={i}
            onClick={() => setCurrent(i)}
            aria-label={`Show book ${i + 1} of ${books.length}`}
            aria-current={i === current}
            style={{
              minWidth: 32, height: 32, borderRadius: 16,
              background: "transparent", border: "none", cursor: "pointer",
              padding: 0, display: "flex", alignItems: "center", justifyContent: "center",
            }}
          >
            <span style={{
              width: i === current ? 24 : 8, height: 8, borderRadius: 4,
              background: i === current ? "#C17A47" : "rgba(193,122,71,0.25)",
              transition: "all 0.3s ease", display: "block",
            }} />
          </button>
        ))}
      </div>

      {/* Review card — synced to current book */}
      <div key={current} className="lbook-review-card">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.15em", color: "#A89F94", marginBottom: 4, fontFamily: "var(--font-manrope), sans-serif" }}>
              {books[current].author}
            </div>
            <div style={{ fontFamily: "var(--font-playfair), serif", fontSize: 20, fontWeight: 600, color: "#F9F7F2" }}>
              {books[current].title}
            </div>
          </div>
          <span style={{ padding: "4px 14px", borderRadius: 999, fontSize: 11, fontWeight: 600, fontFamily: "var(--font-manrope), sans-serif", border: "1px solid rgba(193,122,71,0.4)", background: "rgba(193,122,71,0.08)", color: "#C17A47", letterSpacing: "0.04em", whiteSpace: "nowrap" }}>
            {books[current].genre}
          </span>
        </div>
        <p style={{ fontFamily: "var(--font-lora), serif", fontStyle: "italic", fontSize: 16, lineHeight: 1.7, color: "#A89F94" }}>
          &ldquo;{books[current].review}&rdquo;
        </p>
      </div>
    </div>
  );
}

function FadeSection({ children, className = "", delay = 0, style = {} }: { children: React.ReactNode; className?: string; delay?: number; key?: React.Key; style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref);
  return (
    <div ref={ref} className={className} style={{
      opacity: visible ? 1 : 0,
      transform: visible ? "translateY(0)" : "translateY(24px)",
      transition: `opacity 0.6s ease-out ${delay}s, transform 0.6s ease-out ${delay}s`,
      ...style,
    }}>
      {children}
    </div>
  );
}

export default function LandingV2() {
  const [scrolled, setScrolled] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  // founding: the live Founding 100 offer, or null/absent while it is off (then
  // every line below that reads it renders exactly what it did before).
  const { booksGenerated, founding } = useLandingData();

  // HeyCatch item 3: one hero stat is a real number from Supabase. Below 100
  // books the honest framing is the "first 100 authors" invitation; at 100 and
  // above the live count is shown. Never hard-coded.
  const USAGE_MILESTONE = 100;
  const usageStat = booksGenerated !== null && booksGenerated >= USAGE_MILESTONE
    ? { big: booksGenerated.toLocaleString("en-US"), label: "Books generated with D.scribe" }
    : { big: "First 100", label: "Join the first 100 authors using D.scribe" };

  useEffect(() => {
    function onScroll() { setScrolled(window.scrollY > 50); }
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = 1;
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches && videoRef.current) {
      videoRef.current.pause();
    }
  }, []);

  // Perf: the hero is one viewport of a very long page. Once it scrolls away,
  // stop paying for video decode and the waveform animation entirely.
  useEffect(() => {
    const video = videoRef.current;
    const hero = video?.closest("section");
    if (!video || !hero) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let heroVisible = true;
    const io = new IntersectionObserver(
      ([entry]) => {
        heroVisible = entry.isIntersecting;
        if (entry.isIntersecting) {
          hero.classList.remove("lv2-offscreen");
          if (!mq.matches) video.play().catch(() => {});
        } else {
          hero.classList.add("lv2-offscreen");
          video.pause();
        }
      },
      { threshold: 0.05 }
    );
    io.observe(hero);

    // iOS refuses muted autoplay in Low Power Mode and Low Data Mode. The poster
    // holds (its play button is hidden in CSS) and the first tap anywhere on the
    // page starts the video, since a play() inside a user gesture is allowed.
    const kick = () => {
      if (!mq.matches && heroVisible && video.paused) video.play().catch(() => {});
    };
    const stopKicking = () => {
      document.removeEventListener("touchend", kick);
      document.removeEventListener("click", kick);
    };
    document.addEventListener("touchend", kick, { passive: true });
    document.addEventListener("click", kick);
    video.addEventListener("playing", stopKicking, { once: true });

    return () => {
      io.disconnect();
      stopKicking();
      video.removeEventListener("playing", stopKicking);
    };
  }, []);

  return (
    <div className={founding ? "landing-v2 lv2-founding-on" : "landing-v2"} style={{ background: "#2C2419", color: "#F9F7F2", minHeight: "100vh" }}>

      {/* ─── Navbar ─── (sits under the fixed Founding 100 bar while the offer is on) */}
      <nav style={{
        position: "fixed", top: founding ? FOUNDING_BAR_HEIGHT : 0, left: 0, right: 0, zIndex: 100,
        padding: "0 60px", height: 80,
        display: "flex", alignItems: "center", justifyContent: "space-between",
        transition: "background 0.3s ease",
        background: scrolled ? "rgba(26,20,14,0.85)" : "transparent",
        backdropFilter: scrolled ? "blur(20px)" : "none",
      }}>
        {/* Wordmark matches the actual logotype: Playfair Display italic 500, the
            glowing D. from dscribe-d-logo — not a sans-serif box approximation. */}
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginLeft: 5 }}>
          <span style={{ fontFamily: "var(--font-playfair), 'Playfair Display', serif", fontStyle: "italic", fontWeight: 500, fontSize: 34, lineHeight: 1, color: "#F0A878", textShadow: "0 0 12px rgba(240,168,120,0.55), 0 0 28px rgba(193,122,71,0.35)" }}>D.</span>
          <span style={{ fontFamily: "var(--font-playfair), 'Playfair Display', serif", fontStyle: "italic", fontWeight: 500, fontSize: 23, color: "#F9F7F2", letterSpacing: "0.01em" }}>scribe</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 32 }}>
          <Link href="/pricing" className="lv2-nav-link ds-pubnav-desktop">Pricing</Link>
          <Link href="/login" className="lv2-nav-link ds-pubnav-desktop">Sign in</Link>
          <Link href="/login" className="lv2-pill-cta ds-magnetic" {...magnetic}>
            <span>Get Started <span style={{ fontSize: 15 }}>→</span></span>
          </Link>
          <PublicMobileMenu />
        </div>
      </nav>

      {/* ─── Hero Section ─── */}
      <section className="lv2-hero">

        {/* Video background. preload="auto" (restored 2026-09-10 on Kyle's call):
            he wants the hero video playing immediately, not the poster holding
            first. autoplay/loop/muted/playsInline were never changed. */}
        <video
          ref={videoRef}
          className="lv2-hero-video"
          aria-hidden="true"
          style={{
            position: "absolute", inset: 0, width: "100%", height: "100%",
            objectFit: "cover", objectPosition: "center center",
            willChange: "transform", transform: "translate3d(0,0,0)",
          }}
          autoPlay loop muted playsInline preload="auto"
          poster="/bg-video-poster.jpg"
          disablePictureInPicture disableRemotePlayback
        >
          <source src="/bg-video-desk.mp4" type="video/mp4" />
        </video>

        {/* Overlay */}
        <div className="lv2-hero-overlay" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundImage: "linear-gradient(to bottom, rgba(26, 20, 14, 0.4), rgba(26, 20, 14, 0.8))", zIndex: 0, pointerEvents: "none" }} />

        {/* Waveform Logo */}
        <div className="lv2-hero-waveform">
          <div className="lv2-waveform-halo" />
          <CinematicMurmurWaveform />
        </div>

        {/* Sub-hero CTA — restored 2026-09-10 on Kyle's call. He keeps the
            "Your Story Starts → HERE" pill; the informational link moved to the
            author CTA below instead. */}
        <div className="lv2-hero-subarrow">
          <span className="lv2-subarrow-script" style={{ fontFamily: "'Cormorant Garamond', serif", fontStyle: "italic", color: "#ffffff", opacity: 0.9 }}>Your Story Starts <span style={{ fontStyle: "normal" }}>→</span></span>
          <Link
            href="/login"
            style={{ padding: "14px 44px", background: "#C17A47", color: "#1A140E", fontSize: 18, fontWeight: 800, borderRadius: 20, textDecoration: "none", boxShadow: "0 4px 15px rgba(0,0,0,0.3)", display: "inline-flex", alignItems: "center", minHeight: 48 }}
          >
            HERE
          </Link>
        </div>

        {/* Center Tagline */}
        <div className="lv2-hero-tagline">
          <div className="lv2-tagline-main" style={{ fontFamily: "var(--font-playfair), 'Playfair Display', serif", color: "#F9F7F2", fontWeight: 400, marginBottom: 12 }}>You talk. <em style={{ fontStyle: "italic", color: "#dd9f19" }}>It writes.</em></div>
          <div className="lv2-tagline-sub" style={{ fontFamily: "var(--font-playfair), 'Playfair Display', serif", fontStyle: "italic", color: "#ffffff", marginBottom: 4, letterSpacing: "0.02em" }}>Stop waiting to write your book...</div>
          <div className="lv2-tagline-kick" style={{ fontFamily: "var(--font-playfair), 'Playfair Display', serif", fontWeight: 700, color: "#bb8f19", letterSpacing: "0.02em" }}>just start talking.</div>
        </div>

        {/* Left Side Author Content */}
        <div className="lv2-hero-author">
          {/* 2026-09-10: Kyle's call — the original h1 stays. HeyCatch item 1
              proposed naming the category/buyer here; he keeps the brand line. */}
          <h1 style={{ fontFamily: "var(--font-playfair), 'Playfair Display', serif", fontWeight: 700, lineHeight: 0.95, color: "#F9F7F2", margin: 0, textWrap: "balance" }}>
            There&rsquo;s an<br className="lv2-h1-break" /> Author<br /><span style={{ fontStyle: "italic", fontWeight: 400, color: "#D98B58" }}>Inside You</span>
          </h1>
          <p className="lv2-author-copy" style={{ fontSize: 17, lineHeight: 1.6, color: "rgba(249,247,242,0.72)" }}>
            Upload the sermons and talks you already have. D.scribe drafts the chapters from your words, in your voice.
          </p>
          {/* The phone cookie banner starts at y = 409 on a 393 x 660 screen: this button has to end above it. */}
          <Link href="/login" className="lv2-start-free">Start free</Link>
          <p className="lv2-start-note">
            No card needed.{founding ? ` $${founding.price} a month if you subscribe.` : ""}
          </p>
          <a
            href="#how-it-works"
            className="lv2-author-cta ds-magnetic"
            {...magnetic}
            style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "13px 24px", background: "#E6C18B", color: "#1A140E", fontSize: 15, lineHeight: "22px", fontWeight: "bold", borderRadius: 4, textDecoration: "none", textTransform: "uppercase", letterSpacing: "0.05em", minHeight: 50 }}
            onClick={(e) => {
              const target = document.getElementById("how-it-works");
              if (!target) return; // fall back to the plain hash jump
              e.preventDefault();
              target.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
              history.replaceState(null, "", "#how-it-works");
            }}
          >
            <span>See how it works</span>
          </a>
          <HeroPriceLink founding={founding} />
        </div>

      </section>

      {/* ─── How it works: the self-playing loop, first thing under the hero (Kyle 2026-12-22) ─── */}
      <div className="lv2-blend" aria-hidden="true" />
      <section id="how-it-works" className="lv2-section lv2-how" style={{ scrollMarginTop: founding ? 80 + FOUNDING_BAR_HEIGHT : 80 }}>
        <h2 style={{
          fontFamily: "var(--font-playfair), serif", fontStyle: "italic",
          fontSize: "clamp(26px, 5vw, 60px)", lineHeight: 1.15, fontWeight: 400, textAlign: "center",
        }}>
          Eight steps. One manuscript.
        </h2>
        <StepLoop />
        <div style={{ textAlign: "center", marginTop: 20 }}>
          <Link href="/pricing" className="lv2-price-link">What does it cost? See the plans &rarr;</Link>
        </div>
      </section>

        <div className="lv2-blend-out" aria-hidden="true" />

        {/* Bottom Stats Footer */}
        <div className="lv2-hero-stats" style={{ display: "flex", flexWrap: "wrap", gap: 24, justifyContent: "space-around", background: "rgba(26, 20, 14, 0.95)", backdropFilter: "blur(4px)" }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontFamily: "var(--font-playfair), 'Playfair Display', serif", fontSize: 44, fontWeight: 900, color: "#E6C18B", marginBottom: 2 }}>{"< 10 min"}</div>
            <div style={{ fontSize: 12, color: "rgba(255, 255, 255, 0.6)", textTransform: "uppercase", letterSpacing: "0.15em" }}>Audio to first chapter</div>
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontFamily: "var(--font-playfair), 'Playfair Display', serif", fontSize: 44, fontWeight: 900, color: "#E6C18B", marginBottom: 4 }}>{HOW_STEP_COUNT} steps</div>
            <div style={{ fontSize: 12, color: "rgba(255, 255, 255, 0.6)", textTransform: "uppercase", letterSpacing: "0.15em" }}>From voice to published book</div>
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontFamily: "var(--font-playfair), 'Playfair Display', serif", fontSize: 44, fontWeight: 900, color: "#E6C18B", marginBottom: 4 }}>{usageStat.big}</div>
            <div style={{ fontSize: 12, color: "rgba(255, 255, 255, 0.6)", textTransform: "uppercase", letterSpacing: "0.15em" }}>{usageStat.label}</div>
          </div>
        </div>

      {/* ─── Gift (Kyle 2026-12-12: higher up, right after how it works) ─── */}
      <FadeSection>
        <GiftSection />
      </FadeSection>

      {/* ─── Human + AI Collaboration ─── */}
      <section style={{
        padding: "96px 40px",
        background: "linear-gradient(to bottom, transparent, rgba(193,122,71,0.04) 240px, transparent)",
      }}>
        <div className="lv2-humanai-grid" style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 80, alignItems: "center" }}>
          {/* Left: text + pillars */}
          <FadeSection>
            <div>
              <div style={{
                fontFamily: "var(--font-lora), serif", fontSize: 26,
                textTransform: "uppercase", letterSpacing: "0.14em",
                color: "#C17A47", marginBottom: 16, fontWeight: 600,
              }}>
                Human + AI
              </div>
              <h2 style={{
                fontFamily: "var(--font-playfair), serif", fontStyle: "italic",
                fontSize: "clamp(56px, 8vw, 84px)", fontWeight: 400,
                lineHeight: 1.2, marginBottom: 24,
              }}>
                You bring the ideas. We fill in the gaps.
              </h2>
              <p style={{
                fontFamily: "var(--font-lora), serif", fontSize: 36, lineHeight: 1.7,
                color: "#A89F94", maxWidth: 1500, marginBottom: 48,
              }}>
                D.&thinsp;scribe doesn&rsquo;t replace your ideas — it listens, learns your voice, and shapes your spoken words into prose that sounds like you wrote it by hand.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
                {[
                  { title: "Your Voice", desc: "D.scribe captures your speaking style — rhythm, vocabulary, pacing — and writes in it." },
                  { title: "Your Ideas", desc: "Every key point comes from your words. Nothing invented. Nothing hallucinated." },
                  { title: "Your Book", desc: "Edit every sentence. Rearrange every chapter. Export when it's ready. Yours forever." },
                ].map((pillar) => (
                  <div key={pillar.title}>
                    <div style={{ width: 32, height: 2, background: "#C17A47", marginBottom: 16, opacity: 0.6 }} />
                    <h3 style={{ fontFamily: "var(--font-playfair), serif", fontSize: 36, fontWeight: 700, marginBottom: 8 }}>
                      {pillar.title}
                    </h3>
                    <p style={{ fontFamily: "var(--font-lora), serif", fontSize: 30, lineHeight: 1.6, color: "#A89F94" }}>
                      {pillar.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </FadeSection>

          {/* Right: brainstorm chat mock, labeled (HeyCatch item 4) */}
          <FadeSection delay={0.2}>
            <div className="lv2-brainstorm-wrap" style={{ marginLeft: "-5%", display: "flex", flexDirection: "column", alignItems: "center", gap: 20 }}>
              <div className="lv2-brainstorm-label" style={{ width: "min(840px, 100%)" }}>
                <p style={{ fontFamily: "var(--font-inter), var(--font-manrope), sans-serif", fontSize: 12, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "#C17A47", margin: "0 0 8px" }}>
                  Spoken brainstorming
                </p>
                <h3 style={{ fontFamily: "var(--font-playfair), serif", fontStyle: "italic", fontSize: "clamp(24px, 2.4vw, 32px)", fontWeight: 400, color: "#F9F7F2", margin: "0 0 6px", lineHeight: 1.2 }}>
                  Talk it out with your ghostwriter.
                </h3>
                <p style={{ fontFamily: "var(--font-lora), serif", fontSize: 17, lineHeight: 1.6, color: "#A89F94", margin: 0 }}>
                  Speak or text with T.H.E.O in our Brainstorm Studio and watch the ideas pour out!
                </p>
              </div>
              <BrainstormMock />
            </div>
          </FadeSection>
        </div>
      </section>

      {/* ─── Written by real people ─── */}
      <FadeSection>
        <section className="py-32 relative z-20" style={{ color: "#CBB68A", background: "linear-gradient(to bottom, #2C2419, #312109 200px, #312109 calc(100% - 200px), #2C2419)" }}>
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#1E1810]/60 to-transparent pointer-events-none" />
          <div className="max-w-[1440px] mx-auto px-6 lg:px-12 relative z-10">
            <div className="text-center max-w-3xl mx-auto mb-24">
              <h2 className="italic text-4xl md:text-6xl text-[#F9F7F2] mb-6" style={{ fontFamily: "var(--font-playfair), var(--font-lora), serif" }}>
                Written by real people.
              </h2>
              <p className="text-lg md:text-xl font-light opacity-80" style={{ fontFamily: "var(--font-inter), var(--font-manrope), sans-serif" }}>
                Everyday voices turned into books that last — stories, wisdom, and expertise finally on the page.
              </p>
            </div>
            <BookCarousel books={LANDING_BOOKS} />

            <div className="text-center mt-16 ds-touch-links">
              {/* "Explore all books →" (/discover) is hidden while no book is
                  published: /discover only says "No published books yet".
                  This page has no published-book count today (booksGenerated
                  counts every book with a written chapter, public or not).
                  To bring it back, add a
                  head count of projects where is_public = true to
                  getLandingData() in src/lib/landing-data.ts (same filter as
                  /api/discover), then render this before "See pricing" when
                  that count is above 0:
                    <Link href="/discover" className="text-[#A89F94] hover:text-[#C17A47] transition-colors text-base font-medium" style={{ fontFamily: "var(--font-inter), var(--font-manrope), sans-serif" }}>Explore all books →</Link>
                    <span aria-hidden="true" style={{ color: "#5E5448", margin: "0 14px" }}>·</span> */}
              <Link href="/pricing" className="lv2-price-link">See pricing &rarr;</Link>
            </div>
          </div>
        </section>
      </FadeSection>

      {/* ─── Always listening. Always learning. ─── */}
      <FadeSection>
        <section id="intelligence" className="py-32 relative flex flex-col items-center justify-center overflow-hidden z-30">
          <div className="absolute inset-0 bg-[#2C2419]/40 backdrop-blur-[2px] z-0" />
          <div className="max-w-7xl mx-auto px-6 lg:px-12 w-full relative z-10 flex flex-col lg:flex-row items-center justify-center gap-16">
            <div className="lg:w-1/2 text-center lg:text-left">
              <h2 className="text-4xl md:text-6xl text-[#F9F7F2] mb-6" style={{ fontFamily: "var(--font-playfair), var(--font-lora), serif" }}>
                Always listening.<br />Always learning.
              </h2>
              <p className="text-[#A89F94] text-lg md:text-xl font-light max-w-lg mx-auto lg:mx-0 leading-relaxed" style={{ fontFamily: "var(--font-inter), var(--font-manrope), sans-serif" }}>
                Upload more recordings and D. scribe maps your vocabulary, sentence rhythms, and rhetorical patterns — so every chapter sounds like you wrote it, not a machine.
              </p>
            </div>
            <div className="lg:w-1/2 relative flex justify-center items-center h-[500px]">
              <div className="absolute inset-0 flex items-center justify-center scale-75 md:scale-100">
                <div className="w-64 h-64 border border-[#C17A47]/30 rounded-full absolute animate-ping" style={{ animationDuration: "4s" }} />
                <div className="w-96 h-96 border border-[rgba(249,247,242,0.1)] rounded-full absolute cinematic-spin-slow" />
                <div className="w-[450px] h-[450px] border border-[rgba(249,247,242,0.2)] border-dashed rounded-full absolute cinematic-spin-slow-reverse" />
                <div className="relative z-10 w-28 h-28 bg-[#3D3428]/40 backdrop-blur-xl border border-[rgba(249,247,242,0.1)] rounded-full flex items-center justify-center shadow-[0_0_40px_rgba(193,122,71,0.3)] cinematic-pulse-glow">
                  <MicIcon size={36} className="text-[#C17A47]" />
                </div>
                <div className="absolute">
                  <CinematicCircularText />
                </div>
              </div>
            </div>
          </div>
        </section>
      </FadeSection>

      {/* ─── FAQ ─── */}
      <FadeSection>
        <section style={{ padding: "96px 40px 80px", maxWidth: 860, margin: "0 auto" }}>
          <p style={{ fontFamily: "var(--font-inter), var(--font-manrope), sans-serif", fontSize: 12, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "#C17A47", marginBottom: 16, textAlign: "center" }}>FAQ</p>
          <h2 style={{ fontFamily: "var(--font-playfair), serif", fontSize: "clamp(28px, 4vw, 44px)", fontWeight: 400, fontStyle: "italic", color: "#F9F7F2", textAlign: "center", marginBottom: 60 }}>
            Questions, answered
          </h2>
          {/* Items live in components/landing/faq.ts, shared with the FAQPage JSON-LD in app/page.tsx (HeyCatch item 8). */}
          <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
            {FAQ_ITEMS.map((item, i) => (
              <div key={i} style={{ padding: "28px 0", borderBottom: "1px solid rgba(249,247,242,0.08)", borderTop: i === 0 ? "1px solid rgba(249,247,242,0.08)" : "none" }}>
                <p style={{ fontFamily: "var(--font-playfair), serif", fontSize: 20, fontWeight: 400, color: "#F9F7F2", marginBottom: 12 }}>{item.q}</p>
                <p style={{ fontFamily: "var(--font-inter), var(--font-manrope), sans-serif", fontSize: 15, color: "#A89F94", lineHeight: 1.75, margin: 0 }}>{item.a}</p>
              </div>
            ))}
          </div>
        </section>
      </FadeSection>

      {/* ─── Final CTA ─── */}
      <FadeSection>
        <section style={{
          padding: "96px 40px", textAlign: "center",
        }}>
          <h2 style={{
            fontFamily: "var(--font-playfair), serif",
            fontSize: "clamp(32px, 5vw, 52px)", fontWeight: 800,
            lineHeight: 1.1, marginBottom: 12,
          }}>
            Stop waiting to write<br />
            <span style={{ fontStyle: "italic", fontWeight: 400, color: "#D98B58" }}>your book.</span>
          </h2>
          <p style={{
            fontFamily: "var(--font-lora), serif", fontSize: 18,
            color: "#A89F94", maxWidth: 400, margin: "0 auto 40px",
          }}>
            Just start talking.
          </p>
          <Link href="/login" className="lv2-cta">
            Begin Your Book
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12h14M12 5l7 7-7 7" />
            </svg>
          </Link>
          <div style={{ marginTop: 18 }}>
            <Link href="/pricing" className="lv2-price-link">Compare plans &rarr;</Link>
          </div>
        </section>
      </FadeSection>

      {/* ─── Footer ─── */}
      <footer style={{
        padding: "32px 40px",
        display: "flex", justifyContent: "space-between", alignItems: "center",
        flexWrap: "wrap", gap: 16,
      }}>
        {/* Founder block (HeyCatch item 2). Facts only; Kyle's own note lives on /about. */}
        {/* Kyle 2026-09-19: no name, no location, no face in the footer — just the link. */}
        <Link href="/about" className="lv2-founder" aria-label="Why we built D.scribe">
          <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: "50%", border: "1px solid rgba(193,122,71,0.5)", background: "rgba(193,122,71,0.08)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--font-playfair), serif", fontStyle: "italic", fontSize: 17, color: "#C17A47", flexShrink: 0 }}>
            D.
          </span>
          <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontFamily: "var(--font-playfair), serif", fontSize: 15, color: "#F9F7F2" }}>
              D.scribe
            </span>
            <span style={{ fontFamily: "var(--font-inter), var(--font-manrope), sans-serif", fontSize: 12.5, color: "#C17A47" }}>
              Why we built D.scribe &rarr;
            </span>
          </span>
        </Link>
        <span style={{ fontFamily: "var(--font-playfair), serif", fontStyle: "italic", fontSize: 14, color: "#A89F94" }}>
          D. scribe &mdash; Your Voice, Written
        </span>
        <nav aria-label="Legal" className="ds-touch-links" style={{ display: "flex", flexWrap: "wrap", gap: "6px 18px", fontSize: 12.5, color: "#A89F94" }}>
          <Link href="/pricing" style={{ color: "#C17A47", textDecoration: "none", fontWeight: 600 }}>Pricing</Link>
          {/* /partners had no inbound link from any page (2026-10-30 crawl). */}
          <Link href="/gift" style={{ color: "inherit", textDecoration: "none", opacity: 0.85 }}>Gifts</Link>
          <Link href="/partners" style={{ color: "inherit", textDecoration: "none", opacity: 0.85 }}>Partners</Link>
          {[
            ["/legal/terms", "Terms"],
            ["/legal/privacy", "Privacy"],
            ["/legal/refunds", "Refunds"],
            ["/legal/acceptable-use", "Acceptable Use"],
            ["/legal/dmca", "DMCA"],
          ].map(([href, label]) => (
            <Link key={href} href={href} style={{ color: "inherit", textDecoration: "none", opacity: 0.85 }}>{label}</Link>
          ))}
          <a href="mailto:kyle@d-scribe.app" style={{ color: "inherit", textDecoration: "none", opacity: 0.85 }}>Contact</a>
        </nav>
        {/* Compare links (HeyCatch action plan): competitor-intent search traffic
            needs a crawlable path from the homepage, not only a sitemap entry. */}
        <nav aria-label="Compare" className="ds-touch-links" style={{ display: "flex", flexWrap: "wrap", gap: "6px 18px", fontSize: 12.5, color: "#A89F94" }}>
          <Link href="/vs" style={{ color: "inherit", textDecoration: "none", opacity: 0.85 }}>Compare</Link>
          {[
            ["/vs/builtwritten", "vs Built&Written"],
            ["/vs/squibler", "vs Squibler"],
            ["/vs/dictate", "vs Dictate"],
          ].map(([href, label]) => (
            <Link key={href} href={href} style={{ color: "inherit", textDecoration: "none", opacity: 0.85 }}>{label}</Link>
          ))}
        </nav>
        <span style={{ flexBasis: "100%", fontSize: 12, color: "#7E766C", lineHeight: 1.5 }}>
          Manuscripts are drafted with AI from your own recordings. You review, edit, and own the result.
          &copy; {new Date().getFullYear()} D.scribe, Dallas, Texas.
        </span>
      </footer>

      {/* ─── Styles ─── */}
      <style>{`
        /* Cormorant Garamond used to arrive here via @import from Google Fonts, an
           extra third-party stylesheet on every landing visit for one desktop-only
           line. It is now self-hosted by next/font (root layout, --font-cormorant,
           no preload) and applied to that line below. 2026-11-14 speed pass. */

        /* Circular text — replicate .cinematic-root scope from cinematic-landing.css */
        .circular-text {
          width: 320px;
          height: 320px;
          position: relative;
          border-radius: 50%;
        }
        .circular-text span {
          position: absolute;
          left: 50%;
          font-size: 13px;
          font-family: var(--font-inter), 'Inter', sans-serif;
          font-weight: 500;
          text-transform: uppercase;
          letter-spacing: 0.25em;
          color: #F9F7F2;
          opacity: 0.6;
          transform-origin: 0 160px;
        }

        /* Waveform. PERF (2026-08-08): the old five stacked drop-shadows (kernels up
           to 100px) plus contrast/saturate re-rasterized on every frame of the bar
           animation, and each bar carried its OWN animated drop-shadow on top —
           that filter storm ran at 60fps over the hero video and starved decode on
           every machine. The letterform keeps two tight shadows; the wide halo is
           now the static .lv2-waveform-halo layer behind it (zero per-frame cost). */
        .landing-v2 .murmur-svg {
          width: 100%;
          height: auto;
          max-height: 35vh;
          display: block;
          filter: drop-shadow(0 0 5px rgba(255, 204, 95, 1))
                  drop-shadow(0 0 14px rgba(250, 172, 55, 0.95))
                  drop-shadow(0 0 36px rgba(200, 120, 40, 0.7));
          margin: 0 auto;
          transform: translateZ(0);
        }
        .landing-v2 .lv2-waveform-halo {
          position: absolute;
          inset: -35% -20%;
          background:
            radial-gradient(ellipse 30% 28% at 50% 50%,
              rgba(255, 190, 80, 0.55), transparent 68%),
            radial-gradient(ellipse 55% 50% at 50% 50%,
              rgba(195, 120, 40, 0.42), rgba(195, 120, 40, 0.16) 55%, transparent 75%);
          pointer-events: none;
        }
        .landing-v2 .bar {
          /* Moonlit gold — matched side-by-side against the original filter-chain
             render (which cooked #F0A878 toward incandescent gold); the fill
             carries that color directly so the look costs no per-frame filters. */
          fill: #FFC65E;
          transform-box: fill-box;
          transform-origin: center;
          will-change: transform, opacity;
          animation: lv2-murmurWave var(--anim-duration, 2s) cubic-bezier(0.4, 0, 0.2, 1) infinite alternate;
          animation-delay: var(--anim-delay, 0s);
        }
        .landing-v2 .lv2-hero.lv2-offscreen .bar { animation-play-state: paused; }
        @keyframes lv2-murmurWave {
          0%   { transform: scaleY(var(--scale-min, 0.2)); opacity: 0.95; }
          100% { transform: scaleY(var(--scale-max, 1));   opacity: 1; }
        }

        /* Navbar links + Get Started pill — same serif voice as the logotype */
        .lv2-nav-link {
          font-family: var(--font-playfair), 'Playfair Display', serif;
          font-size: 17px;
          font-weight: 500;
          color: #F9F7F2;
          opacity: 0.85;
          text-decoration: none;
          transition: opacity 0.2s ease;
        }
        .lv2-nav-link:hover { opacity: 1; }
        .lv2-pill-cta {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 11px 26px;
          background: #C17A47;
          color: #1A140E;
          font-family: var(--font-playfair), 'Playfair Display', serif;
          font-size: 17px;
          font-weight: 600;
          border-radius: 999px;
          cursor: pointer;
          text-decoration: none;
          transition: background 0.2s ease;
        }
        .lv2-pill-cta:hover { background: #D98B58; }

        /* Pricing funnel links: quiet copper text, a full 44px tap row */
        .lv2-price-link {
          display: inline-flex;
          align-items: center;
          min-height: 44px;
          font-family: var(--font-inter), var(--font-manrope), sans-serif;
          font-size: 15px;
          font-weight: 600;
          color: #D98B58;
          text-decoration: none;
          border-bottom: 1px solid transparent;
          transition: color 0.2s ease;
        }
        .lv2-price-link:hover { color: #F0A878; }
        .lv2-hero-price { margin-left: 20px; vertical-align: middle; }
        @media (max-width: 1279px) { .lv2-hero-price { margin: 6px 0 0; } }

        /* Footer founder block */
        .lv2-founder {
          display: inline-flex;
          align-items: center;
          gap: 12px;
          text-decoration: none;
          flex-basis: 100%;
          padding-bottom: 16px;
          border-bottom: 1px solid rgba(249,247,242,0.06);
          transition: opacity 0.2s ease;
        }
        .lv2-founder:hover { opacity: 0.85; }

        /* Final CTA */
        .lv2-cta {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          padding: 16px 32px;
          background: #C17A47;
          color: #F9F7F2;
          font-family: var(--font-playfair), serif;
          font-size: 18px;
          font-weight: 700;
          border: none;
          border-radius: 2px;
          cursor: pointer;
          text-decoration: none;
          transition: background 0.2s ease, transform 0.15s ease;
        }
        .lv2-cta:hover { background: #a8672f; transform: translateY(-2px); }
        .lv2-cta:active { transform: translateY(0) scale(0.98); }

        /* Review card fade-in */
        @keyframes lbook-card-in {
          from { opacity: 0; transform: translateY(10px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .lbook-review-card {
          animation: lbook-card-in 0.45s ease-out both;
          max-width: 640px;
          margin: 48px auto 0;
          background: rgba(255,255,255,0.04);
          border: 1px solid rgba(249,247,242,0.08);
          border-radius: 20px;
          padding: 32px 48px;
          display: flex;
          flex-direction: column;
          gap: 16px;
          box-sizing: border-box;
        }

        .lbook-carousel {
          position: relative;
          padding: 0 80px;
        }

        /* Landing books */
        .lbook-wrap:hover .lbook-cover { transform: rotateY(-155deg); }
        .lbook-wrap:hover .lbook-glow { opacity: 1; }
        .lbook-static:hover .lbook-cover { transform: none !important; }
        .lbook-static:hover .lbook-glow { opacity: 0 !important; }

        /* ── Hero layout system ──
           Desktop (≥1280px): layered art direction, absolutely positioned.
           Below 1280px: single-column flow — the layers stack, nothing collides. */
        .lv2-hero { position: relative; z-index: 1; overflow: hidden; }
        /* The hero video is a backdrop. When iOS refuses to autoplay it (Low Power
           Mode, Low Data Mode) Safari paints its own play button over the poster;
           never show that button, and never let the backdrop take taps. */
        .lv2-hero-video { pointer-events: none; }
        .lv2-hero-video::-webkit-media-controls,
        .lv2-hero-video::-webkit-media-controls-panel,
        .lv2-hero-video::-webkit-media-controls-play-button,
        .lv2-hero-video::-webkit-media-controls-start-playback-button {
          display: none !important;
          -webkit-appearance: none;
        }
        .lv2-hero-waveform { pointer-events: none; text-align: center; position: relative; }
        /* Original brand headline, restored 2026-09-10. */
        .lv2-hero-author h1 { font-size: clamp(40px, 4.4vw, 66px); }
        .lv2-author-copy { max-width: 46ch; margin: 14px 0 18px; }
        .lv2-start-free { display: block; box-sizing: border-box; width: 100%; max-width: 360px; padding: 14px 20px; border-radius: 14px; background: #C17A47; color: #1A140E; font-family: var(--font-inter), var(--font-manrope), sans-serif; font-size: 17px; font-weight: 700; line-height: 22px; text-align: center; text-decoration: none; }
        .lv2-start-free:hover { background: #D98B58; }
        .lv2-start-free:focus-visible { outline: 2px solid #F9F7F2; outline-offset: 3px; }
        .lv2-start-note { max-width: 360px; margin: 8px 0 18px; font-family: var(--font-inter), var(--font-manrope), sans-serif; font-size: 13px; line-height: 18px; color: #F9F7F2; text-align: center; }
        .lv2-tagline-main { font-size: clamp(34px, 4vw, 57px); }
        .lv2-tagline-sub { font-size: clamp(17px, 1.9vw, 25px); }
        .lv2-tagline-kick { font-size: clamp(16px, 1.8vw, 24px); }
        .lv2-subarrow-script { font-size: clamp(28px, 3.2vw, 46px); font-family: var(--font-cormorant), 'Cormorant Garamond', serif !important; }

        @media (min-width: 1280px) {
          .lv2-hero { height: 100vh; }
          .lv2-hero-waveform { position: absolute; top: 18%; left: 50%; transform: translateX(-50%); width: 100%; height: 30vh; z-index: 2; }
          .lv2-hero-subarrow { position: absolute; top: 45%; left: 52%; transform: translateX(-50%); display: flex; align-items: center; gap: 24px; z-index: 2; }
          .lv2-hero-tagline { position: absolute; top: 53%; left: 50%; transform: translateX(-50%); text-align: center; width: 100%; z-index: 2; }
          .lv2-hero-author { position: absolute; top: 47%; left: 33px; max-width: 480px; z-index: 2; }
          .lv2-hero-author h1 { margin-top: 16px; }
          /* Start free beside See how it works, the note under both. */
          .lv2-hero-author { display: flex; flex-wrap: wrap; align-items: center; }
          .lv2-hero-author h1, .lv2-hero-author .lv2-author-copy { flex: 0 0 100%; }
          .lv2-start-free { order: 1; width: auto; padding: 14px 36px; margin-right: 14px; }
          .lv2-author-cta, .lv2-hero-price { order: 1; }
          .lv2-start-note { order: 2; flex: 0 0 100%; max-width: none; margin: 10px 0 0; text-align: left; }
        }

        @media (max-width: 1279px) {
          .lv2-hero {
            min-height: 100svh; height: auto;
            display: flex; flex-direction: column; align-items: center; justify-content: center;
            text-align: center; padding: 110px 24px 56px; gap: 28px;
          }
          .lv2-hero-waveform { position: relative; width: 100%; height: 22vh; min-height: 140px; order: 0; z-index: 2; }
          .lv2-hero-author { position: relative; order: 1; z-index: 2; display: flex; flex-direction: column; align-items: center; max-width: 560px; }
          .lv2-author-copy { margin: 12px auto 20px; }
          .lv2-hero-tagline { position: relative; order: 2; z-index: 2; }
          .lv2-hero-subarrow { position: relative; order: 3; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 16px 24px; }
        }

        /* Stats band */
        .lv2-hero-stats { padding: clamp(24px, 5vw, 40px) clamp(16px, 6vw, 80px); }

        .lv2-how { padding: 56px 40px 64px; background: #F7F0E3; color: #2C2419; overflow-x: clip; }
        /* The dark hero melts into the cream section (Kyle 2026-12-24). Below 1280px the
           hero text is stacked with room under it, so the photo itself fades out. From
           1280px text runs to the hero's bottom edge: the photo goes dark there and
           .lv2-blend, a strip between the two sections, carries the fade clear of any words. */
        .lv2-blend { display: none; }
        /* The same fade at the other breaks: cream back down to the dark stats band, and
           the band's own bottom edge into the page brown (the gift card starts 96px down). */
        .lv2-blend-out {
          height: 110px;
          background: linear-gradient(to top, #1B150F, #2A1E14 12%, #4F3A28 28%, #836549 45%, #B4967A 61%, #DAC5AB 77%, #EFE4D2 90%, #F7F0E3);
        }
        .lv2-hero-stats { position: relative; }
        .lv2-hero-stats::after {
          content: ""; position: absolute; left: 0; right: 0; top: 100%; height: 90px; pointer-events: none;
          background: linear-gradient(to bottom, #1B150F, rgba(27,21,15,0.5) 50%, rgba(27,21,15,0));
        }
        .lv2-hero::after {
          content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 110px; z-index: 1; pointer-events: none;
          background: linear-gradient(to bottom, rgba(150,112,76,0), rgba(160,122,86,0.1) 22%, rgba(178,142,106,0.3) 42%, rgba(205,175,142,0.6) 62%, rgba(232,214,189,0.86) 82%, #F7F0E3);
        }
        @media (min-width: 769px) and (max-width: 1279px) { .lv2-hero { padding-bottom: 110px; } }
        @media (min-width: 1280px) {
          .lv2-hero::after { height: 140px; background: linear-gradient(to bottom, rgba(26,20,14,0), rgba(26,20,14,0.55) 55%, #1A140E); }
          .lv2-blend-out { height: 150px; }
          .lv2-blend {
            display: block; height: 150px;
            background: linear-gradient(to bottom, #1A140E, #2A1E14 12%, #4F3A28 28%, #836549 45%, #B4967A 61%, #DAC5AB 77%, #EFE4D2 90%, #F7F0E3);
          }
        }
        .landing-v2 .lv2-how .lv2-price-link { color: #8F5224; }
        .lv2-how h2 { margin: 0 0 28px; }
        @media (max-width: 1279px) {
          .lv2-brainstorm-wrap { margin-left: 0 !important; }
          .lv2-humanai-grid { grid-template-columns: 1fr !important; gap: 48px !important; }
          .lv2-brainstorm-wrap { display: flex; justify-content: center; }
        }
        /* Mobile */
        @media (max-width: 768px) {
          .landing-v2 nav { padding: 0 16px !important; }
          .lv2-pillars { grid-template-columns: 1fr !important; }
          .lv2-humanai-grid { grid-template-columns: 1fr !important; gap: 48px !important; }
          .lv2-hero { padding: 80px 16px 28px !important; gap: 16px !important; min-height: 0 !important; justify-content: flex-start !important; }
          .lv2-hero-waveform, .lv2-hero-subarrow { display: none !important; }
          .lv2-hero-author h1 { font-size: 42px; }
          .lv2-author-copy { font-size: 16px !important; padding: 0 4px; }
          .lv2-hero-tagline { padding: 4px 12px 0; }
          .lv2-tagline-main { font-size: 22px; }
          .lv2-hero-stats {
            flex-direction: column;
            gap: 20px !important;
            padding: 28px 20px !important;
          }
          .lv2-hero-stats > div > div:first-child { font-size: 32px !important; }
          .lv2-section { padding: 56px 20px !important; }
          .landing-v2 section.lv2-section.lv2-how { padding: 28px 16px 40px !important; }
          .landing-v2 .lv2-how h2 { margin: 0 0 14px; font-size: clamp(22px, 7vw, 30px) !important; }
          .lbook-carousel { padding: 0 16px; }
          .lbook-review-card {
            max-width: none;
            width: 100%;
            margin: 48px 0 0;
            padding: 32px 20px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .landing-v2 * {
            animation-duration: 0.01ms !important;
            transition-duration: 0.01ms !important;
          }
          .landing-v2 video { display: none; }
          .landing-v2 .bar { animation: none !important; }
        }
      `}</style>
    </div>
  );
}
