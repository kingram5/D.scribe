"use client";
/** Building blocks for the home loop's scenes: timed movement and words. */
import { createContext, useContext, useId } from "react";

export type F = [number | number[], string][];
export const Dur = createContext(5.2);
export const frames = (name: string, f: F, T: number) =>
  `@keyframes ${name}{${f.map(([t, v]) => `${([] as number[]).concat(t).map((x) => `${Math.min(100, (x / T) * 100).toFixed(2)}%`).join(",")}{${v}}`).join("")}}`;
function useName() { return `b${useId().replace(/[^a-zA-Z0-9]/g, "")}`; }

/** Anything that moves: f = [seconds, css] keys. */
export function M({ f, o = "50% 50%", ease = "ease-in-out", box = "fill-box", children }: { box?: "fill-box" | "view-box"; f: F; o?: string; ease?: string; children: React.ReactNode }) {
  const n = useName(); const T = useContext(Dur);
  const last = f[f.length - 1]; if (([] as number[]).concat(last[0]).at(-1)! < T) f = [...f, [T, last[1]]];
  return <g style={{ animation: `${n} ${T}s ${ease} both`, transformBox: box, transformOrigin: o }}><style>{frames(n, f, T)}</style>{children}</g>;
}
const FROM: Record<string, string> = { pop: "transform:scale(.3)", up: "transform:translateY(26px)", drop: "transform:translateY(-70px) rotate(5deg)", dana: "transform:translate(-90px,30px) scale(.2)", right: "transform:translateX(60px)", fade: "" };
export function In({ at, how = "pop", out, d = 0.4, o, children }: { at: number; how?: string; out?: number; d?: number; o?: string; children: React.ReactNode }) {
  const f: F = [[[0, at], `opacity:0;${FROM[how]}`], [at + d * 0.7, `opacity:1;transform:${how === "pop" ? "scale(1.06)" : "translateY(3px)"}`], [at + d, "opacity:1;transform:none"]];
  if (out) f.push([out, "opacity:1;transform:none"], [out + 0.25, "opacity:0;transform:none"]);
  return <M f={f} o={o}>{children}</M>;
}
export function Swipe({ at, d = 0.5, x, y, w, h, fill }: { at: number; d?: number; x: number; y: number; w: number; h: number; fill: string }) {
  return <M ease="ease-out" o="0% 50%" f={[[[0, at], "transform:scaleX(0)"], [at + d, "transform:none"]]}><rect x={x} y={y} width={w} height={h} rx="4" fill={fill} /></M>;
}

export const T = ({ x, y, s = 16, c = "dn-read", f, a, children }: { x: number; y: number; s?: number; c?: string; f?: string; a?: "middle"; children: React.ReactNode }) => <text x={x} y={y} className={c} textAnchor={a} style={{ fontSize: s, fill: f }}>{children}</text>;
