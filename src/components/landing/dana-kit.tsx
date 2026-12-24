"use client";
/** Building blocks for the home loop's scenes: timed movement, Dana's acting, and small props. */
import { createContext, useContext, useId } from "react";
import { Room } from "./Dana";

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

/* ---- Dana's acting ---- */
export type N = [number | number[], number][]; export type XY = [number | number[], number, number][];
type Mouth = "smile" | "talk" | "frown" | "oh"; type Brow = "up" | "mad" | "one" | "no";
export interface Act { r?: N; l?: N; head?: N; look?: XY; mouth?: [number, Mouth][]; brow?: [number, Brow][]; lean?: N }
const DOWN: N = [[0, -166]];
function Pose({ r = DOWN, l = [[0, -150]], head = [[0, 0]], look = [[0, 4, 0]], mouth = [[0, "smile"]], brow = [[0, "no"]], lean }: Act) {
  const T = useContext(Dur); let css = "";
  const add = (sel: string, id: string, f: F, ease = "ease-in-out", more = "") => {
    const last = f[f.length - 1]; const first = f[0];
    const g: F = [...f]; if (([] as number[]).concat(first[0])[0] > 0) g.unshift([0, first[1]]);
    const end = ([] as number[]).concat(last[0]).at(-1)!; if (end < T) g.push([T, last[1]]);
    css += `.pv .${sel}{animation:pv-${id} ${T}s ${ease} both${more}}${frames(`pv-${id}`, g, T)}`;
  };
  const rot = (n: N): F => n.map(([t, d]) => [t, `transform:rotate(${d}deg)`]);
  add("dn-arm-r .dn-fore", "r", rot(r)); add("dn-arm-l .dn-fore", "l", rot(l)); add("dn-head", "h", rot(head));
  add("dn-look", "k", look.map(([t, x, y]) => [t, `transform:translate(${x}px,${y}px)`]));
  if (lean) add("dn-lean", "n", rot(lean));
  for (const kind of ["smile", "talk", "frown", "oh"] as Mouth[])
    add(`dn-${kind}`, kind, mouth.map(([t, m]) => [t, `opacity:${m === kind ? 1 : 0}`]), "steps(1)", kind === "talk" ? ",dn-mouth .27s ease-in-out infinite alternate" : "");
  const B: Record<Brow, [string, string]> = { up: ["translateY(-13px)", "translateY(-13px)"], mad: ["translateY(6px) rotate(12deg)", "translateY(6px) rotate(-9deg)"], one: ["translateY(5px) rotate(10deg)", "translateY(-16px) rotate(7deg)"], no: ["none", "none"] };
  (["l", "r"] as const).forEach((side, i) => add(`dn-brow-${side}`, `b${side}`, brow.flatMap(([t, b], j) => { const cur: F = [[t + (j ? 0.25 : 0), `transform:${B[b][i]}`]]; if (j) cur.unshift([t, `transform:${B[brow[j - 1][1]][i]}`]); return cur; })));
  return <style>{css}</style>;
}
export function S({ act, behind, front, keep, view }: { view?: string; act: Act; behind?: React.ReactNode; front?: React.ReactNode; keep?: React.ReactNode }) {
  return <Room view={view} scene="pv" behind={behind} front={front} keep={<><Pose {...act} />{keep}</>} />;
}


/* ---- props ---- */
export function Paper({ x, y, w, h, r = 0, fill = "#FFFDF6", children }: { x: number; y: number; w: number; h: number; r?: number; fill?: string; children?: React.ReactNode }) {
  return <g transform={r ? `rotate(${r} ${x + w / 2} ${y + h / 2})` : undefined}><rect x={x + 3} y={y + 4} width={w} height={h} rx="4" fill="#5A3524" opacity="0.17" /><rect x={x} y={y} width={w} height={h} rx="4" fill={fill} stroke="#E6D8BC" strokeWidth="1" />{children}</g>;
}
export function Mic({ on = true }: { on?: boolean }) {
  return <g><path d="M88 254V236" stroke="#3E2A26" strokeWidth="4" /><rect x="77" y="196" width="22" height="42" rx="11" fill="#4A322C" /><path d="M77 212H99M77 220H99" stroke="#7A584C" strokeWidth="1.8" /><ellipse cx="88" cy="255" rx="18" ry="4.5" fill="#3E2A26" />{on && <circle className="dn-rec" cx="88" cy="229" r="3.2" fill="#FF6B52" />}</g>;
}
export function Wave({ x, y, n = 14, h = 34 }: { x: number; y: number; n?: number; h?: number }) {
  return <g className="pv-wave">{Array.from({ length: n }, (_, i) => { const k = h * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.9 + 1))); return <rect key={i} x={x + i * 10} y={y - k / 2} width="5" height={k} rx="2.5" fill="#C1653F" style={{ animation: `sl-wave .9s ease-in-out ${-i * 0.13}s infinite`, transformBox: "fill-box", transformOrigin: "50% 50%" }} />; })}</g>;
}
export const T = ({ x, y, s = 16, c = "dn-read", f, a, children }: { x: number; y: number; s?: number; c?: string; f?: string; a?: "middle"; children: React.ReactNode }) => <text x={x} y={y} className={c} textAnchor={a} style={{ fontSize: s, fill: f }}>{children}</text>;
