"use client";

import { useCallback, useEffect, useState } from "react";

export interface FreeChapterInfo {
  /** The account has a free first chapter (migration 038). */
  on: boolean;
  /** Free minutes of audio left. */
  minutesLeft: number;
  /** The free chapter has not been written yet. */
  chapterLeft: boolean;
  /** Any written chapter in any book. Null = could not tell. */
  hasChapter: boolean | null;
}

/** null while loading; on any failure it reads as "no free chapter", so nothing is promised by mistake. */
export function useFreeChapter(): { free: FreeChapterInfo | null; refresh: () => void } {
  const [free, setFree] = useState<FreeChapterInfo | null>(null);
  const refresh = useCallback(() => {
    fetch("/api/free-chapter")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => setFree({ on: d.on === true, minutesLeft: Number(d.minutesLeft) || 0, chapterLeft: d.chapterLeft === true, hasChapter: typeof d.hasChapter === "boolean" ? d.hasChapter : null }))
      .catch(() => setFree({ on: false, minutesLeft: 0, chapterLeft: false, hasChapter: null }));
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  return { free, refresh };
}
