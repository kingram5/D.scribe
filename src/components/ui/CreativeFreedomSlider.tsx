"use client";

import { useEffect, useRef, type PointerEvent } from "react";
import styles from "./CreativeFreedomSlider.module.css";

export default function CreativeFreedomSlider({ value, onChange, onCommit }: {
  value: number;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
}) {
  const bubble = useRef<HTMLSpanElement>(null);
  const sample = useRef<{ x: number; time: number } | null>(null);
  const settle = useRef<number>(0);

  useEffect(() => () => window.clearTimeout(settle.current), []);

  function track(e: PointerEvent<HTMLInputElement>) {
    const last = sample.current;
    if (!last || !bubble.current) return;
    const velocity = (e.clientX - last.x) / Math.max(8, e.timeStamp - last.time);
    sample.current = { x: e.clientX, time: e.timeStamp };
    bubble.current.style.setProperty("--tilt", `${Math.max(-24, Math.min(24, -velocity * 17))}deg`);
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => bubble.current?.style.removeProperty("--tilt"), 85);
  }

  function finish(e: PointerEvent<HTMLInputElement>) {
    if (!sample.current) return;
    sample.current = null;
    bubble.current?.style.removeProperty("--tilt");
    onCommit(e.currentTarget.valueAsNumber);
  }

  return (
    <div className={styles.slider}>
      <input
        type="range"
        aria-label="Creative freedom"
        aria-valuetext={`${value}%`}
        min={0}
        max={100}
        value={value}
        onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          sample.current = { x: e.clientX, time: e.timeStamp };
        }}
        onPointerMove={track}
        onLostPointerCapture={finish}
        onKeyUp={(e) => onCommit(e.currentTarget.valueAsNumber)}
      />
      <span className={styles.track} aria-hidden="true">
        <span className={styles.bubble} ref={bubble} style={{ left: `${value}%` }}>{value}%</span>
      </span>
    </div>
  );
}
