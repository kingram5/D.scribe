"use client";
/**
 * The home loop's script (Kyle's words, 2026-12-24): Dana and T.H.E.O. talk her
 * book out, one scene per step. Each scene is as long as its lines take to read.
 */
import { Ask, at, Clip, Reply } from "./DanaClip";
import { Dur, frames, In, M, Mic, Paper, S, Swipe, T, Wave, type Act, type F, type N, type XY } from "./dana-kit";

type Line = { who: "theo" | "dana"; says: string[]; wait?: number; hold?: number };
type Turn = Line & { at: number; stop: number; next: number };
/** Each line stays up long enough to read; wait = silence before it, hold = extra time after. */
function plan(lines: Line[], start = 0.3): Turn[] {
  let t = start;
  return lines.map((l) => {
    const words = l.says.join(" ").split(" ").length;
    const at = t + (l.wait ?? 0);
    t = at + 0.65 + words * 0.235 + (l.hold ?? 0);
    return { ...l, at, stop: at + 0.2 + words * 0.21, next: t };
  });
}
const spans = (turns: Turn[], who: Line["who"]) => turns.filter((t) => t.who === who).map((t) => [t.at, t.stop] as [number, number]);

/* ---- T.H.E.O. on his tablet: talks in every span, nods when she answers ---- */
function Theo({ turns }: { turns: Turn[] }) {
  const mouth: F = [[0, "opacity:0"]], smile: F = [[0, "opacity:1"]], sway: F = [[0, "transform:none"]], brow: F = [[0, "transform:none"]], blink: F = [[0, "transform:none"]];
  for (const t of turns) {
    if (t.who === "theo") {
      mouth.push([t.at + 0.19, "opacity:0;transform:scale(1,.4)"]); smile.push([t.at + 0.2, "opacity:0"]);
      let i = 0;
      for (let s = t.at + 0.2; s < t.stop; s += 0.13, i++) mouth.push([s, `opacity:1;transform:scale(${[1, 0.8, 1.05, 0.7][i % 4]},${[1, 0.35, 0.8, 0.5][i % 4]})`]);
      mouth.push([t.stop + 0.02, "opacity:1;transform:scale(.8,.3)"], [t.stop + 0.03, "opacity:0;transform:none"]); smile.push([t.stop + 0.03, "opacity:1"]);
      sway.push([t.at, "transform:none"]); i = 0;
      for (let s = t.at + 0.4; s < t.stop; s += 0.42, i++) sway.push([s, `transform:rotate(${i % 2 ? 2 : -2.6}deg) translateY(${i % 2 ? 0 : -2}px)`]);
      sway.push([t.stop + 0.25, "transform:none"]);
      brow.push([t.at, "transform:none"], [t.at + 0.25, "transform:translateY(-5px)"], [t.stop, "transform:none"]);
    } else {
      const a = t.at + 0.5;
      sway.push([a, "transform:none"], [a + 0.22, "transform:translateY(7px) rotate(-3deg)"], [a + 0.44, "transform:none"], [a + 0.66, "transform:translateY(6px) rotate(-3deg)"], [a + 0.9, "transform:none"]);
    }
    blink.push([t.at + 0.6, "transform:none"], [t.at + 0.67, "transform:scaleY(.1)"], [t.at + 0.76, "transform:none"]);
  }
  return (
    <g>
      <path d="M260 246H292L300 254H252Z" fill="#4A322C" /><rect x={217} y={114} width={120} height={137} rx={11} fill="#2A1813" opacity="0.16" /><rect x={214} y={111} width={120} height={137} rx={11} fill="#5A3C34" />
      <clipPath id="pv-tab"><rect x={220} y={117} width={108} height={125} rx={6} /></clipPath>
      <g clipPath="url(#pv-tab)">
        <g transform="translate(213 103) scale(0.51)" strokeLinecap="round">
          <image href="/loop/theo-set.webp" width="240" height="290" />
          <M f={sway} o="52% 85%">
            <image href="/loop/theo-head.webp" width="240" height="290" />
            <ellipse cx="80" cy="140" rx="11" ry="7" fill="#C4694F" opacity=".32" /><ellipse cx="134" cy="140" rx="13" ry="8" fill="#C4694F" opacity=".32" />
            <g fill="#FFF6E6" opacity=".28"><circle cx="82" cy="121" r="15.5" /><circle cx="121" cy="120" r="17.5" /></g>
            <M f={blink}><g fill="#3A2220"><ellipse cx="76" cy="116" rx="5" ry="7.8" /><ellipse cx="113" cy="115" rx="5.2" ry="8.2" /></g></M>
            <g fill="none" stroke="#4A2C22" strokeWidth="3.4"><circle cx="82" cy="121" r="16" /><circle cx="121" cy="120" r="18" /><path d="M98 118Q100.5 114 103 117M139 117L160 124" /></g>
            <M f={brow}><path d="M66 99Q76 91 91 96M107 94Q122 86 139 95" fill="none" stroke="#857B70" strokeWidth="6.5" /></M>
            <path d="M97 124Q86 138 84 146Q84 154 97 153" fill="none" stroke="#A2603F" strokeWidth="3.6" />
            <M ease="steps(1)" f={smile}><path d="M86 171Q99 183 115 170" fill="none" stroke="#6B2E27" strokeWidth="4.4" /></M>
            <M f={mouth}><ellipse cx="100" cy="174" rx="13" ry="9.5" fill="#4A1F1D" /><path d="M89 170Q100 165 111 170L110 173.500H90Z" fill="#FFF7EA" /></M>
            <path d="M98 158C88 154 76 158 72 168C82 170 92 170 98 163C108 171 122 170 132 165C126 155 110 153 98 158Z" fill="#E9E3D9" />
          </M>
        </g>
        <rect x={220} y={225} width={108} height={17} fill="#2A1813" opacity="0.62" />
      </g>
      <text x={274} y={237} textAnchor="middle" className="dn-name" style={{ fontSize: 9, fill: "#FFF3DC" }}>T.H.E.O</text>
    </g>
  );
}

/* ---- bubbles: his across the top, growing upward; hers beside her face ---- */
const FS = 14.2, LH = 18;
const wide = (says: string[]) => Math.max(...says.map((l) => l.length)) * 7.45 + 26;
function Say({ t, out, more }: { t: Turn; out?: number; more?: boolean }) {
  const theo = t.who === "theo"; const w = Math.min(wide(t.says), 326), h = t.says.length * LH + 15;
  const x = theo ? 336 - w : 130, y = theo ? 13 - h : 27;
  return (
    <In at={t.at} out={out} how={theo ? "pop" : "dana"} o={theo ? "88% 100%" : undefined}>
      <rect x={x + 2} y={y + 3} width={w} height={h} rx={14} fill="#5A3524" opacity="0.2" />
      <rect x={x} y={y} width={w} height={h} rx={14} fill={theo ? "#3E2A26" : "#fff"} />
      <path d={theo ? "M308 11L321 27L326 11Z" : `M${x + 8} ${y + 17}L${x - 10} ${y + 32}L${x + 12} ${y + 31}Z`} fill={theo ? "#3E2A26" : "#fff"} />
      {t.says.map((l, i) => <T key={l} x={x + 13} y={y + 20 + i * LH} s={FS} c={theo ? "dn-line dn-line-theo" : "dn-line"}>{l}</T>)}
      {more && [0, 1, 2].map((i) => <circle key={i} cx={x + w + 9 + i * 10} cy={y + h / 2} r={3.4} fill="#C1653F" className="ds-dot" style={{ animationDelay: `${i * 0.22}s` }} />)}
    </In>
  );
}

const arm = (sp: [number, number][], rest: number, a: number, b: number, step: number): N => {
  const o: N = [[0, rest]];
  for (const [s, e] of sp) { o.push([s, rest]); let i = 0; for (let t = s + 0.3; t < e; t += step, i++) o.push([t, i % 2 ? a : b]); o.push([e + 0.3, rest]); }
  return o;
};
function Scene({ turns, act = {}, front, keep, first, trail }: { turns: Turn[]; act?: Act; front?: React.ReactNode; keep?: React.ReactNode; first?: boolean; trail?: boolean }) {
  const hers = spans(turns, "dana");
  const look: XY = [[0, 12, 0]], head: N = [[0, 2]], mouth: Act["mouth"] = [[0, "smile"]];
  for (const t of turns) {
    if (t.who === "theo") { look.push([t.at + 0.35, 17, 1]); head.push([t.at + 0.4, 5]); }
    else { look.push([t.at - 0.05, 17, 1], [t.at + 0.25, 10, 0]); head.push([t.at, 4], [t.at + 0.4, -2], [t.at + 0.9, 3], [t.stop, 1]); mouth.push([t.at, "talk"], [t.stop, "smile"]); }
  }
  const nextTheo = (i: number) => turns.slice(i + 1).find((t) => t.who === "theo")?.at;
  return (
    <S view="0 -58 340 332" act={{ r: arm(hers, -62, -52, -30, 0.42), l: arm(hers, -118, -98, -76, 0.5), look, head, mouth, ...act }}
      front={<>{front}{turns.map((t, i) => { const n = nextTheo(i); return <Say key={i} t={t} out={n ? n - 0.2 : undefined} more={trail && t.who === "dana"} />; })}</>}
      keep={<>{first ? <In at={0} how="up"><Theo turns={turns} /></In> : <Theo turns={turns} />}{keep}</>} />
  );
}

/* ---- the page they are both working on, in front of her ---- */
const Page = ({ at = 0, title, children }: { at?: number; title: string; children: React.ReactNode }) => (
  <In at={at} how="up"><Paper x={10} y={164} w={196} h={94}><T x={22} y={181} s={9.6} c="dn-name dn-name-page">{title}</T>{children}</Paper></In>
);
const Bar = ({ x, y, w }: { x: number; y: number; w: number }) => <path d={`M${x} ${y}H${x + w}`} stroke="#DDCDB0" strokeWidth="5" strokeLinecap="round" />;

/* ---- her book, with her picture on it ---- */
export function HerBook({ x, y, k = 1 }: { x: number; y: number; k?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`}>
      <path d="M112 4L119 9V180L112 185Z" fill="#EADDC4" />
      <rect width="113" height="186" rx="4" fill="url(#dn-cover)" /><path d="M12 0V186" stroke="#465036" strokeWidth="1.5" opacity="0.7" />
      <g className="dn-cover-text"><text x="63" y="30" textAnchor="middle">The Art of</text><text x="63" y="50" textAnchor="middle">Being Heard</text><text x="63" y="172" textAnchor="middle" className="dn-author">Dana Whitfield</text></g>
      <clipPath id="ds-face"><circle cx="63" cy="107" r="42" /></clipPath>
      <circle cx="63" cy="107" r="44.500" fill="#F6E7C8" /><circle cx="63" cy="107" r="42" fill="#E9B98A" />
      <g clipPath="url(#ds-face)">
        <g transform="translate(-26.500 37) scale(.157)" strokeLinecap="round">
          <image href="/loop/dana-hair.webp" x="310" y="170" width="490" height="430" /><image href="/loop/dana-body.webp" x="380" y="440" width="410" height="680" /><image href="/loop/dana-head.webp" x="310" y="170" width="490" height="360" />
          <g fill="#3A2220"><ellipse cx="530" cy="389" rx="9" ry="15" /><ellipse cx="625" cy="384" rx="9" ry="15" /></g>
          <path d="M501 359Q515 346 536 350M612 344Q628 340 643 345" fill="none" stroke="#3A2220" strokeWidth="9" /><path d="M583 377Q588 400 599 412Q608 426 594 431Q585 433 578 430" fill="none" stroke="#7A4233" strokeWidth="7" /><path d="M545 460Q581 498 617 458" fill="none" stroke="#6B2E27" strokeWidth="10" />
        </g>
      </g>
    </g>
  );
}

/** Her fingers round the edge of the book. */
const Grip = ({ x }: { x: number }) => <g transform={`translate(${x} 212) scale(.8)`} fill="#B5714F" stroke="#8A4F3A" strokeWidth=".9" strokeLinejoin="round">{[0, 7.4, 14.6, 21.4].map((y, i) => <path key={y} d={`M-4 ${y}H${[9, 11.5, 11, 8.500][i]}Q${[14, 16.5, 16, 13][i]} ${y + 3.6} ${[9, 11.5, 11, 8.5][i]} ${y + 7}H-4Z`} />)}</g>;

/* ================= the scenes ================= */
const cover = at(0.792, 0.5);
const Open = () => (
  <Clip name="dana-open" next="dana-upload">
    <g className="dn-cover-text">
      <text x={cover.x} y={at(0, 0.465).y} textAnchor="middle" style={{ fontSize: 11.4 }}>The Art of</text>
      <text x={cover.x} y={at(0, 0.525).y} textAnchor="middle" style={{ fontSize: 11.4 }}>Being Heard</text>
      <text x={cover.x} y={at(0, 0.795).y} textAnchor="middle" className="dn-author" style={{ fontSize: 7.8 }}>Dana Whitfield</text>
    </g>
  </Clip>
);

const t1 = plan([{ who: "theo", says: ["What do people misunderstand", "about communication?"], wait: 0.4 }, { who: "dana", says: ["They focus on being", "heard, not listening."] }]);
const Upload = () => <Clip name="dana-upload" from="dana-open"><Ask at={t1[0].at} up={t1[1].at} says={t1[0].says} /><Reply at={t1[1].at} says={t1[1].says} /></Clip>;

const t2 = plan([
  { who: "theo", says: ["Here’s a transcript of everything", "we just talked about."] }, { who: "dana", says: ["We covered", "quite a bit."], hold: 0.2 },
  { who: "theo", says: ["Everything look correct here?"], hold: 0.9 }, { who: "dana", says: ["Just this one."], hold: 2.7 },
]);
const fix = t2[3].at + 0.9;
const Transcribe = () => (
  <Scene turns={t2}
    act={{
      look: [[0, 12, 0], [0.6, 17, 1], [1.4, 4, 15], [t2[1].at, 0, 15], [t2[1].at + 0.3, 12, 0], [t2[2].at + 0.3, 17, 1], [t2[2].at + 1, -8, 15], [t2[2].at + 1.5, 10, 16], [t2[3].at, 10, 14], [t2[3].at + 0.2, 16, 1], [fix, 4, 16], [fix + 1.6, 10, 16], [fix + 2, 16, 1]],
      mouth: [[0, "smile"], [1.5, "oh"], [t2[1].at, "talk"], [t2[1].stop, "smile"], [t2[2].at + 1.3, "frown"], [t2[3].at, "talk"], [t2[3].stop, "smile"]],
      brow: [[0, "no"], [1.4, "up"], [t2[1].stop + 0.2, "no"], [t2[2].at + 1.3, "one"], [fix + 1.6, "no"]],
    }}
    front={<Page at={0.7} title="TRANSCRIPT">
      <Bar x={24} y={193} w={160} />
      <T x={22} y={215}>I spoke for fifty</T>
      <Swipe at={fix} d={0.35} x={106} y={209} w={30} h={2.6} fill="#C1452F" />
      <M ease="steps(7)" f={[[[0, fix + 0.6], "clip-path:inset(-20% 100% -20% 0)"], [fix + 1.5, "clip-path:inset(-20% -2% -20% 0)"]]}><T x={141} y={215} f="#4F6A43">fifteen</T></M>
      <M ease="steps(1)" f={[[0, "opacity:0"], [fix + 0.4, "opacity:1"], [fix + 1.8, "opacity:0"]]}><M ease="steps(7)" f={[[[0, fix + 0.6], "transform:none"], [fix + 1.5, "transform:translateX(47px)"]]}><path d="M140 203V219" stroke="#3A2220" strokeWidth="1.6" /></M></M>
      <T x={22} y={235}>minutes.</T><Bar x={96} y={231} w={88} /><Bar x={24} y={248} w={120} />
    </Page>} />
);

const t3 = plan([
  { who: "theo", says: ["Who are we writing for?"] }, { who: "dana", says: ["Self Help readers."], hold: 0.3 },
  { who: "theo", says: ["Great! I think we’ve got enough", "material for about 6 chapters.", "How’s that sound?"] }, { who: "dana", says: ["Let’s make it 8", "shorter chapters."], wait: 0.3, hold: 1.2 },
]);
const six = t3[2].at + 1.6, eight = t3[3].at + 1.1;
const Structure = () => (
  <Scene turns={t3} act={{ look: [[0, 12, 0], [0.7, 17, 1], [t3[1].at + 0.3, 10, 0], [t3[2].at + 0.3, 17, 1], [six, 17, 1], [six + 0.3, 0, 16], [t3[3].at - 0.4, -10, -14], [t3[3].at + 0.2, 10, 0], [eight, 10, 0], [eight + 0.3, 0, 16], [eight + 1.5, 16, 1]] }}
    front={<Page title="YOUR BOOK">
      <T x={22} y={201} s={12.5} c="dn-label">Reader</T><rect x={74} y={187} width={84} height={20} rx={10} fill="#EFE3CB" /><In at={t3[1].at + 0.8}><rect x={74} y={187} width={84} height={20} rx={10} fill="#C1653F" /><T x={116} y={201} s={12} a="middle" c="dn-label" f="#FFF9ED">Self-Help</T></In>
      {[0, 1, 2, 3, 4, 5].map((i) => <In key={i} at={six + i * 0.09} out={eight} d={0.3}><rect x={22 + i * 29.5} y={214} width={25} height={37} rx={3} fill="#5C7250" /><T x={34.5 + i * 29.5} y={237} s={13} a="middle" c="dn-label" f="#FFF9ED">{i + 1}</T></In>)}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <In key={i} at={eight + 0.2 + i * 0.07} d={0.3}><rect x={22 + i * 22} y={222} width={18.5} height={26} rx={3} fill="#C1653F" /><T x={31.2 + i * 22} y={239} s={12} a="middle" c="dn-label" f="#FFF9ED">{i + 1}</T></In>)}
    </Page>} />
);

const t4 = plan([{ who: "theo", says: ["Empathy and understanding seem to be", "central themes for you.", "Let’s connect those dots."] }, { who: "dana", says: ["I never thought", "of it that way."], wait: 1.5, hold: 0.8 }]);
const think = t4[0].next;
const Analyze = () => (
  <Scene turns={t4}
    act={{ look: [[0, 12, 0], [0.7, 17, 1], [2.6, 17, 1], [2.9, 0, 16], [think - 0.2, 0, 16], [think + 0.2, -10, -18], [t4[1].at - 0.1, -10, -18], [t4[1].at + 0.3, 12, 0]], head: [[0, 2], [0.7, 5], [think, 4], [think + 0.3, -6], [t4[1].at - 0.1, -6], [t4[1].at + 0.4, 3], [t4[1].stop, 0]], mouth: [[0, "smile"], [think, "oh"], [t4[1].at, "talk"], [t4[1].stop, "smile"]], brow: [[0, "no"], [think, "up"]] }}
    front={<>
      <Page title="YOUR THEMES">
        <M ease="linear" f={[[[0, 2.6], "clip-path:inset(-60% 100% -60% 0)"], [4, "clip-path:inset(-60% 0 -60% 0)"]]}><path d="M46 224L78 198L112 236L146 206L178 226" fill="none" stroke="#C1653F" strokeWidth="2.4" strokeDasharray="1 5" strokeLinecap="round" /></M>
        {[[46, 224], [78, 198], [112, 236], [146, 206], [178, 226]].map(([x, y], i) => <In key={x} at={0.4 + i * 0.12}><circle cx={x} cy={y} r={i === 1 || i === 3 ? 6.5 : 4.5} fill={i === 1 || i === 3 ? "#C1653F" : "#A9BD85"} /></In>)}
        <In at={0.9} how="up"><T x={90} y={196} s={12.5} c="dn-label">Empathy</T></In><In at={1.3} how="up"><T x={151} y={248} s={12.5} a="middle" c="dn-label">Understanding</T></In>
      </Page>
      {[0, 1, 2].map((i) => <In key={i} at={think + 0.25 + i * 0.25} out={t4[1].at - 0.15}><circle cx={134 + i * 15} cy={62 - i * 7} r={3.5 + i * 1.6} fill="#D9B98C" /></In>)}
    </>} />
);

const t5 = plan([{ who: "theo", says: ["Chapter one is finished!", "Have a look!"], hold: 1.7 }, { who: "dana", says: ["That was quick! And it", "sounds just like me!"], hold: 0.6 }]);
const Draft = () => (
  <Scene turns={t5} act={{ look: [[0, 12, 0], [0.7, 17, 1], [1.7, 17, 1], [2, -8, 14], [2.6, 10, 14], [2.75, -8, 17], [3.4, 10, 17], [3.55, -8, 20], [t5[1].at - 0.2, 8, 20], [t5[1].at + 0.2, 12, 0]], brow: [[0, "no"], [t5[1].at - 0.3, "up"]] }}
    front={<Page title="FIRST DRAFT"><T x={22} y={203} s={15.5} c="dn-title">Chapter One</T>{[[216, 164], [228, 156], [240, 168], [250, 96]].map(([y, w], i) => <M key={y} ease="linear" o="0% 50%" f={[[[0, 0.4 + i * 0.35], "clip-path:inset(-200% 100% -200% 0)"], [0.8 + i * 0.35, "clip-path:inset(-200% -5% -200% -5%)"]]}><Bar x={24} y={y} w={w} /></M>)}<In at={1.9}><circle cx={186} cy={184} r={9} fill="#5C7250" /><path d="M181.500 184L185 187.500L191 180.500" stroke="#FFF9ED" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></In></Page>} />
);

const t6 = plan([{ who: "theo", says: ["Our AI editor suggests that chapter 3", "could use some practical tips that", "helped you in your career."] }, { who: "dana", says: ["Oh, I know just", "what to add."], hold: 0.6 }]);
const Review = () => (
  <Scene turns={t6} act={{ look: [[0, 12, 0], [0.7, 17, 1], [2, 17, 1], [2.3, 0, 16], [t6[0].next - 0.6, 6, 16], [t6[1].at - 0.1, 10, 0]], mouth: [[0, "smile"], [2.4, "frown"], [t6[1].at - 0.4, "smile"], [t6[1].at, "talk"], [t6[1].stop, "smile"]], brow: [[0, "no"], [2.3, "one"], [t6[1].at - 0.4, "up"]] }}
    front={<Page title="EDITOR REVIEW"><T x={22} y={203} s={15.5} c="dn-title">Chapter 3</T><Bar x={24} y={216} w={164} /><Bar x={24} y={248} w={150} /><Swipe at={1.4} x={18} y={222} w={180} h={19} fill="#F3D27E" /><Bar x={24} y={231} w={52} /><In at={2} how="drop"><rect x={84} y={221} width={110} height={21} rx={10.5} fill="#3E2A26" /><T x={139} y={235.5} s={11.5} a="middle" c="dn-label" f="#FFF3DC">Add practical tips</T></In></Page>} />
);

const t7 = plan([{ who: "theo", says: ["Tell me more about the client from", "Florida that said you “changed", "their life”."] }, { who: "dana", says: ["Well I just", "suggested that she"], wait: 0.3, hold: 1.9 }]);
t7[1].stop = t7[1].next + 2;
const Interview = () => <Scene trail turns={t7} act={{ look: [[0, 12, 0], [0.7, 17, 1], [t7[1].at - 0.6, 17, 1], [t7[1].at - 0.3, -10, -14], [t7[1].at + 0.2, 10, 0]] }} front={<><Mic /><In at={t7[1].at + 0.5} how="fade"><g transform="translate(108 0)"><Wave x={0} y={222} n={10} h={36} /></g></In></>} />;

const t8 = plan([{ who: "theo", says: ["Well, Dana."], hold: 2.2 }, { who: "theo", says: ["You wrote a book!"], hold: 0.7 }, { who: "dana", says: ["Couldn’t have done it", "without D.Scribe"], hold: 1.2 }]);
const R = 1.5, GIVE = t8[1].at; // he starts reaching; she has it
const PORTAL = "262px 219px";
const Final = () => {
  const O = ({ f, children }: { f: F; children: React.ReactNode }) => <M f={f} box="view-box" o={PORTAL}>{children}</M>;
  const reach: F = [[[0, R], "opacity:0;transform:scale(.08)"], [R + 0.12, "opacity:1;transform:scale(.14)"], [R + 1.1, "opacity:1;transform:scale(1.04)"], [R + 1.3, "opacity:1;transform:none"]];
  return (
    <Scene turns={t8}
      act={{
        r: [[0, -62], [R + 0.4, -62], [R + 1, -34], [GIVE, -34], [GIVE + 0.6, -128]], l: [[0, -118], [R + 0.4, -118], [R + 1, -92], [GIVE, -92], [GIVE + 0.6, -128]],
        look: [[0, 12, 0], [0.7, 17, 1], [R, 17, 1], [R + 0.6, 18, 10], [GIVE, 10, 16], [GIVE + 0.6, 4, 19], [t8[2].at + 0.1, 4, 19], [t8[2].at + 0.4, 12, 0], [t8[2].stop, 12, 0], [t8[2].stop + 0.4, 4, 19]],
        head: [[0, 2], [0.7, 5], [GIVE, 5], [GIVE + 0.6, 7], [t8[2].at + 0.1, 7], [t8[2].at + 0.5, 1], [t8[2].stop, 2], [t8[2].stop + 0.5, 7]],
        mouth: [[0, "smile"], [R + 0.5, "oh"], [GIVE, "smile"], [t8[2].at, "talk"], [t8[2].stop, "smile"]], brow: [[0, "no"], [R + 0.4, "up"]],
      }}
      front={<>
        {[0, 1, 2].map((i) => <O key={i} f={[[[0, R - 0.1 + i * 0.25], "opacity:0;transform:scale(.2)"], [R + 0.15 + i * 0.25, "opacity:.9;transform:scale(.7)"], [R + 1 + i * 0.25, "opacity:0;transform:scale(1.5)"]]}><ellipse cx={262} cy={219} rx={24} ry={27} fill="none" stroke="#FFE7B3" strokeWidth="3" /></O>)}
        <O f={[...reach, [GIVE + 0.2, "opacity:1;transform:none"], [GIVE + 1, "opacity:1;transform:scale(.14)"], [GIVE + 1.1, "opacity:0;transform:scale(.08)"]]}><ellipse cx={262} cy={219} rx={19} ry={17} fill="#FFE7B3" opacity=".85" /><image href="/loop/theo-arm.webp" x={142} y={182} width={126} height={74} /></O>
        <O f={reach}><M f={[[[0, GIVE + 0.1], "transform:none"], [GIVE + 0.7, "transform:translate(-32px,-1px) rotate(-3deg)"]]}><HerBook x={82} y={141} k={0.6} /></M></O>
        <style>{`.pv .dn-eyes{animation:ds-down ${t8[2].next}s linear both}${frames("ds-down", [[[0, GIVE + 0.2], "transform:none"], [[GIVE + 0.6, t8[2].at], "transform:scaleY(.42)"], [[t8[2].at + 0.4, t8[2].stop], "transform:none"], [[t8[2].stop + 0.4, t8[2].next], "transform:scaleY(.42)"]], t8[2].next)}`}</style>
        <In at={GIVE + 0.55} how="fade" d={0.3}><Grip x={48} /><g transform="translate(168 0) scale(-1 1)"><Grip x={48} /></g></In>
        <O f={[...reach, [GIVE + 0.2, "opacity:1;transform:none"], [GIVE + 1, "opacity:1;transform:scale(.14)"], [GIVE + 1.1, "opacity:0;transform:scale(.08)"]]}><image href="/loop/theo-thumb.webp" x={142} y={182} width={126} height={74} /></O>
      </>} />
  );
};

const LIST: [() => React.JSX.Element, number][] = [[Open, 5], [Upload, t1[1].next], [Transcribe, t2[3].next], [Structure, t3[3].next], [Analyze, t4[1].next], [Draft, t5[1].next], [Review, t6[1].next], [Interview, t7[1].next], [Final, t8[2].next]];
/** Scene 0 is the opening; scenes 1 to 8 are the steps. */
export const SCENE_MS = LIST.map(([, s]) => Math.round(s * 1000));
export const SCENES = LIST.map(([Sc, s]) => { const Timed = () => <Dur.Provider value={s}><Sc /></Dur.Provider>; return Timed; });
