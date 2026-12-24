"use client";
/**
 * The painted scenes: a silent film clip of Dana with the words drawn over it in code (Kyle 2026-12-24).
 * Each film starts on the last picture of the one before it, so the scenes play as one shot, no fades.
 */
import { createContext, useContext, useEffect, useRef } from "react";
import { In, M, T, type F } from "./dana-kit";

/** False while the loop is paused or off screen, so the film stops with the bar. */
export const Playing = createContext(true);

export function Clip({ name, next, children }: { name: string; next?: string; children?: React.ReactNode }) {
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
        {next && <video className="dc-next" src={`/loop/${next}.mp4`} muted playsInline preload="auto" tabIndex={-1} />}
      </div>
      <svg className="dn" viewBox="0 -58 340 332" aria-hidden="true">{children}</svg>
    </div>
  );
}

const FS = 14.2, LH = 18;
const wide = (says: string[]) => Math.max(...says.map((l) => l.length)) * 7.45 + 26;

/** His question starts by the tablet, then moves up the page when she answers (rise = how far, when her answer is the taller one). */
export function Ask({ at, up, out, rise, says }: { at: number; up?: number; out?: number; rise?: number; says: string[] }) {
  const w = wide(says), h = says.length * LH + 15, x = 336 - w, y = 121 - h;
  const f: F = up ? [[[0, up - 0.35], "transform:none"], [up, `transform:translateY(${-(rise ?? h + 9)}px)`]] : [[0, "transform:none"]];
  return (
    <M f={f}><In at={at} out={out} o="80% 100%">
      <rect x={x + 2} y={y + 3} width={w} height={h} rx={14} fill="#5A3524" opacity="0.16" />
      <rect x={x} y={y} width={w} height={h} rx={14} fill="#3E2A26" />
      <M f={up ? [[[0, up - 0.35], "opacity:1"], [up - 0.1, "opacity:0"]] : [[0, "opacity:1"]]}><path d="M276 119L283 135L294 119Z" fill="#3E2A26" /></M>
      {says.map((l, i) => <T key={l} x={x + 13} y={y + 20 + i * LH} s={FS} c="dn-line dn-line-theo">{l}</T>)}
    </In></M>
  );
}
export function Reply({ at, out, more, says }: { at: number; out?: number; more?: boolean; says: string[] }) {
  const w = wide(says), h = says.length * LH + 15, x = 136, y = 121 - h;
  return (
    <In at={at} out={out} o="0% 80%">
      <rect x={x + 2} y={y + 3} width={w} height={h} rx={14} fill="#5A3524" opacity="0.16" />
      <rect x={x} y={y} width={w} height={h} rx={14} fill="#fff" />
      <path d={`M${x + 3} ${y + 28}L${x - 13} ${y + 48}L${x + 16} ${y + h - 1}Z`} fill="#fff" />
      {says.map((l, i) => <T key={l} x={x + 13} y={y + 20 + i * LH} s={FS} c="dn-line">{l}</T>)}
      {more && [0, 1, 2].map((i) => <circle key={i} cx={x + w + 9 + i * 10} cy={y + h / 2} r={3.4} fill="#C1653F" className="ds-dot" style={{ animationDelay: `${i * 0.22}s` }} />)}
    </In>
  );
}

/* ---- what is written on the blank painted sheet in front of her (it stands at x 5 to 206, y 174 to 252) ---- */
export const Title = ({ at = 0, out, children }: { at?: number; out?: number; children: string }) => <In at={at} out={out} how="fade"><T x={18} y={189} s={9.2} c="dn-name dn-name-page">{children}</T></In>;
/** Words that write themselves in from the left. */
export const Write = ({ at, d = 0.5, children }: { at: number; d?: number; children: React.ReactNode }) => <M ease="linear" f={[[[0, at], "clip-path:inset(-60% 100% -60% -5%)"], [at + d, "clip-path:inset(-60% -5% -60% -5%)"]]}>{children}</M>;
export const Bar = ({ x, y, w }: { x: number; y: number; w: number }) => <path d={`M${x} ${y}H${x + w}`} stroke="#DDCDB0" strokeWidth="5" strokeLinecap="round" />;
/** A sticky note taped to the sheet; it drops on and settles. */
export function Sticky({ at, x, y, w, h = 32, r, fill, bold, children }: { at: number; x: number; y: number; w: number; h?: number; r: number; fill: string; bold?: boolean; children: string }) {
  return (
    <g transform={`rotate(${r} ${x + w / 2} ${y + h / 2})`}><In at={at} how="drop">
      <path d={`M${x + 2} ${y + 3}h${w}v${h}h-${w}z`} fill="#5A3524" opacity=".18" />
      <path d={`M${x} ${y}h${w}v${h - 8}l-8 8h-${w - 8}z`} fill={fill} /><path d={`M${x + w} ${y + h - 8}l-8 8v-8z`} fill="#5A3524" opacity=".22" />
      <path d={`M${x + w / 2 - 11} ${y - 3}h22v6.5h-22z`} fill="#D98F68" opacity=".8" />
      <T x={x + w / 2} y={y + h / 2 + 4} s={11.8} a="middle" c={bold ? "dn-label" : "dn-line"}>{children}</T>
    </In></g>
  );
}
