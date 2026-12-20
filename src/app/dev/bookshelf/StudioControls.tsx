"use client";

import { useEffect, useState } from "react";
import { useMenuOrigin } from "@/components/ui/motion";
import Switch from "@/components/ui/Switch";
import CreativeFreedomSlider from "@/components/ui/CreativeFreedomSlider";
import QuoteHeart from "@/components/ui/QuoteHeart";
import TranscribeButton from "@/components/upload/TranscribeButton";
import styles from "./StudioControls.module.css";

// Preview the project's controls in the dev library without a session or a paid job.
export default function StudioControls({ reload }: { reload: () => void }) {
  const [open, setOpen] = useState(false);
  const { buttonRef, menuRef } = useMenuOrigin(open);
  const [foreword, setForeword] = useState(false);
  const [quote, setQuote] = useState(false);
  const [freedom, setFreedom] = useState(50);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    function close(e: PointerEvent) {
      if (!menuRef.current?.contains(e.target as Node) && !buttonRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open, buttonRef, menuRef]);

  useEffect(() => {
    if (progress === null) return;
    const timer = setTimeout(() => setProgress(progress === 100 ? null : progress + 5), progress === 100 ? 1300 : 125);
    return () => clearTimeout(timer);
  }, [progress]);

  return (
    <div className={styles.wrap} onKeyDown={(e) => {
      if (e.key === "Escape" && open) {
        e.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    }}>
      <button ref={buttonRef} type="button" className="nodum-btn-ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
        Studio controls
      </button>
      {open && (
        <div ref={menuRef} className={`paper-theme ${styles.panel}`}>
          <h2>Studio preview</h2>
          <label>Include a foreword <Switch label="Include a foreword" checked={foreword} onChange={setForeword} /></label>
          <label>Include quote <QuoteHeart checked={quote} onChange={setQuote} /></label>
          <div>
            Creative freedom
            <CreativeFreedomSlider value={freedom} onChange={setFreedom} onCommit={() => {}} />
          </div>
          <TranscribeButton
            uploading={progress !== null}
            allDone={false}
            canInitialize
            progressEntries={[["Sample", progress === 100 ? "transcribing" : "uploading"]]}
            uploadPercent={{ Sample: progress ?? 0 }}
            onClick={() => setProgress(0)}
          />
          <button type="button" className="nodum-btn-ghost" onClick={() => { setOpen(false); reload(); }}>Replay shelf loading</button>
          <small>Sample data only. No Ink used.</small>
        </div>
      )}
    </div>
  );
}
