"use client";

import { useId } from "react";
import styles from "./QuoteHeart.module.css";

const HEART = "M12 21C9 18.6 2 13.7 2 8.4C2 2.6 9 1 12 6C15 1 22 2.6 22 8.4C22 13.7 15 18.6 12 21Z";

export default function QuoteHeart({ checked, onChange }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const clip = useId();
  return (
    <span className={styles.heart}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          <clipPath id={clip}><path d={HEART} /></clipPath>
        </defs>
        <g clipPath={`url(#${clip})`}>
          <g className={styles.level}>
            <path className={styles.wave} fill="currentColor"
              d="M-24 0q6 -5 12 0t12 0t12 0t12 0t12 0t12 0V32H-24Z" />
          </g>
          <path className={styles.shine} d="M5.5 8.2Q6 6.5 7.6 6.5" fill="none" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
        </g>
        <path d={HEART} stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
