"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./EraseDialog.module.css";

const HOLD_MS = 1100;

export default function EraseDialog({ title, onCancel, onErase }: {
  title: string;
  onCancel: () => void;
  onErase: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const timer = useRef<number | null>(null);
  const [holding, setHolding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [armed, setArmed] = useState(false);

  function reset() {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
    setArmed(false);
  }

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    window.addEventListener("blur", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      window.removeEventListener("blur", reset);
      document.removeEventListener("visibilitychange", reset);
      el.close();
    };
  }, []);

  async function confirm() {
    reset();
    setFailed(false);
    setBusy(true);
    try {
      await onErase();
      onCancel();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  function start() {
    if (busy || timer.current !== null) return;
    setHolding(true);
    timer.current = window.setTimeout(confirm, HOLD_MS);
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="erase-project-title"
      aria-describedby="erase-project-description"
      className={styles.dialog}
      onCancel={(e) => { e.preventDefault(); if (!busy) onCancel(); }}
      onClick={(e) => { if (!busy && e.target === e.currentTarget) onCancel(); }}
    >
      <div className={styles.content}>
        <h2 id="erase-project-title">Erase this project?</h2>
        <p id="erase-project-description">
          This moves <strong>&ldquo;{title}&rdquo;</strong> to the Erased shelf. Hold for a second to confirm, or release early to cancel.
        </p>
        {failed && <p role="alert">Couldn’t move this book. Please try again.</p>}
        <div className={styles.actions}>
          <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
          <button
            type="button"
            disabled={busy}
            className={styles.erase}
            data-holding={holding}
            style={{ ["--hold" as string]: `${HOLD_MS}ms` }}
            onPointerDown={(e) => {
              if (e.isPrimary && e.button === 0) {
                e.currentTarget.setPointerCapture(e.pointerId);
                start();
              }
            }}
            onPointerMove={(e) => {
              if (timer.current === null) return;
              const r = e.currentTarget.getBoundingClientRect();
              if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) reset();
            }}
            onPointerUp={reset}
            onPointerCancel={reset}
            onLostPointerCapture={reset}
            onContextMenu={(e) => e.preventDefault()}
            onBlur={reset}
            onKeyDown={(e) => {
              if (e.key !== " " && e.key !== "Enter") return;
              e.preventDefault();
              if (!e.repeat) start();
            }}
            onKeyUp={(e) => {
              if (e.key === " " || e.key === "Enter") {
                e.preventDefault();
                reset();
              }
            }}
            onClick={(e) => {
              // Assistive technology can issue clicks without down/up events.
              if (e.detail !== 0 || busy || timer.current !== null) return;
              if (armed) void confirm();
              else setArmed(true);
            }}
          >
            <span>{busy ? "Moving…" : armed ? "Confirm erase" : holding ? "Keep holding…" : "Hold to erase"}</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
