"use client";
/** The painted scenes: a silent film clip of Dana with the words drawn over it in code (Kyle 2026-12-24). */
import { createContext, useContext, useEffect, useRef } from "react";
import { In, M, T, type F } from "./dana-kit";

/** False while the loop is paused or off screen, so the film stops with the bar. */
export const Playing = createContext(true);

/* where the film sits in the scene's own units: the frame is 370 wide, its bottom edge is the front of the desk */
const X = -15, Y = 38, W = 370, H = 230;

export function Clip({ name, from, next, children }: { name: string; from?: string; next?: string; children?: React.ReactNode }) {
  const film = useRef<HTMLVideoElement>(null);
  const playing = useContext(Playing);
  useEffect(() => {
    const v = film.current;
    if (!v) return;
    // reduced motion: hold the finished picture
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { v.poster = `/loop/${name}-end.webp`; return; }
    if (playing) void v.play().catch(() => {}); else v.pause();
  }, [playing, name]);
  return (
    <div className="dc">
      <div className="dc-film">
        <video ref={film} src={`/loop/${name}.mp4`} poster={`/loop/${name}.webp`} muted playsInline preload="auto" tabIndex={-1} />
        {/* the last picture of the scene before, fading off, so she never blinks out */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {from && <img className="dc-from" src={`/loop/${from}-end.webp`} alt="" />}
        {next && <video className="dc-next" src={`/loop/${next}.mp4`} muted playsInline preload="auto" tabIndex={-1} />}
      </div>
      <svg className="dn" viewBox="0 -58 340 332" aria-hidden="true">{children}</svg>
    </div>
  );
}

const FS = 14.2, LH = 18;
const wide = (says: string[]) => Math.max(...says.map((l) => l.length)) * 7.45 + 26;

/** His question starts by the tablet, then moves up the page when she answers. */
export function Ask({ at, up, says }: { at: number; up?: number; says: string[] }) {
  const w = wide(says), h = says.length * LH + 15, x = 336 - w, y = 121 - h;
  const f: F = up ? [[[0, up - 0.35], "transform:none"], [up, `transform:translateY(${-h - 9}px)`]] : [[0, "transform:none"]];
  return (
    <M f={f}><In at={at} o="80% 100%">
      <rect x={x + 2} y={y + 3} width={w} height={h} rx={14} fill="#5A3524" opacity="0.16" />
      <rect x={x} y={y} width={w} height={h} rx={14} fill="#3E2A26" />
      <M f={up ? [[[0, up - 0.35], "opacity:1"], [up - 0.1, "opacity:0"]] : [[0, "opacity:1"]]}><path d="M276 119L283 135L294 119Z" fill="#3E2A26" /></M>
      {says.map((l, i) => <T key={l} x={x + 13} y={y + 20 + i * LH} s={FS} c="dn-line dn-line-theo">{l}</T>)}
    </In></M>
  );
}
export function Reply({ at, says }: { at: number; says: string[] }) {
  const w = wide(says), h = says.length * LH + 15, x = 136, y = 121 - h;
  return (
    <In at={at} o="0% 80%">
      <rect x={x + 2} y={y + 3} width={w} height={h} rx={14} fill="#5A3524" opacity="0.16" />
      <rect x={x} y={y} width={w} height={h} rx={14} fill="#fff" />
      <path d={`M${x + 3} ${y + 28}L${x - 13} ${y + 48}L${x + 16} ${y + h - 1}Z`} fill="#fff" />
      {says.map((l, i) => <T key={l} x={x + 13} y={y + 20 + i * LH} s={FS} c="dn-line">{l}</T>)}
    </In>
  );
}
/** Film position (0 to 1 across and down the original frame) to scene units. */
export const at = (fx: number, fy: number) => ({ x: X + fx * W, y: Y + (fy / 0.93) * H });
