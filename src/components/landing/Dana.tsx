/**
 * Dana, drawn in code: the cartoon author who acts out the eight steps in
 * StepLoop (Kyle 2026-12-22). Same hair, blazer and top as the story film.
 *
 * One drawing, posed by CSS: every part that can move has its own class
 * (dn-head, dn-look, dn-talk, dn-smile, dn-frown, dn-arm-l, dn-arm-r) and each
 * scene's class in dana.css decides what moves when. Origin = centre of her head.
 */
const HAIR = "M-4-54C14-62 34-50 40-36C54-30 58-14 52-3C60 8 56 25 45 30C42 41 28 44 20 38L-22 38C-32 44-45 38-47 28C-58 22-59 6-52-4C-58-16-52-31-39-36C-34-51-18-60-4-54Z";
const CURLS = [[-34, -36, 15], [-14, -48, 16], [10, -49, 16], [31, -37, 15], [45, -19, 14], [49, 2, 14], [44, 22, 13], [-46, -18, 14], [-50, 3, 14], [-45, 23, 13]];

export default function Dana({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} strokeLinecap="round" strokeLinejoin="round">
      <g className="dn-body">
        {/* blazer, top, neck */}
        <path d="M-20 58C-48 64-62 76-64 104L-68 190H68L64 104C62 76 48 64 20 58Z" fill="#B8543B" />
        <path d="M-17 56L-24 190H24L17 56Z" fill="#F6ECDB" />
        <path d="M-12 26V54C-12 68 12 68 12 54V26Z" fill="#8E5239" />
        <path d="M-18 54L-35 66L-26 92L-38 98L-20 190H-40L-50 70Z" fill="#9C4330" opacity="0.55" />
        <path d="M-18 53L-36 68L-27 90L-37 96L-18 158Z" fill="#CB6A4C" />
        <path d="M18 53L36 68L27 90L37 96L18 158Z" fill="#A94A34" />
      </g>
      <g className="dn-head">
        <path d={HAIR} fill="#35211C" />
        {CURLS.map(([cx, cy, r]) => <circle key={`${cx},${cy}`} cx={cx} cy={cy} r={r} fill="#35211C" />)}
        <ellipse cx="-33" cy="4" rx="6" ry="8" fill="#9A5B40" />
        <ellipse cx="33" cy="4" rx="6" ry="8" fill="#9A5B40" />
        <path d="M-32-10C-32-38 32-38 32-10V4C32 26 14 41 0 41C-14 41-32 26-32 4Z" fill="#B0704F" />
        <g className="dn-look">
          <ellipse cx="-19" cy="15" rx="7" ry="4.5" fill="#C9775A" opacity="0.55" />
          <ellipse cx="19" cy="15" rx="7" ry="4.5" fill="#C9775A" opacity="0.55" />
          <g className="dn-eyes">
            <ellipse cx="-13" cy="1" rx="5.6" ry="5" fill="#FFF8EE" />
            <ellipse cx="13" cy="1" rx="5.6" ry="5" fill="#FFF8EE" />
            <g className="dn-pupils" fill="#2A1914"><circle cx="-13" cy="1.4" r="3.5" /><circle cx="13" cy="1.4" r="3.5" /></g>
            <path d="M-19.5-2.500Q-13-7-7-2.500M7-2.500Q13-7 19.5-2.5" fill="none" stroke="#2A1914" strokeWidth="2.2" />
          </g>
          <path className="dn-brow-l" d="M-20-11Q-13-15-6.5-11.5" fill="none" stroke="#35211C" strokeWidth="3" />
          <path className="dn-brow-r" d="M20-11Q13-15 6.5-11.5" fill="none" stroke="#35211C" strokeWidth="3" />
          <path d="M-1 4Q-5 12 1.5 12.5" fill="none" stroke="#8A4E36" strokeWidth="2.2" />
          <path className="dn-smile" d="M-10 21Q0 30 10 21" fill="none" stroke="#6E2F24" strokeWidth="2.8" />
          <path className="dn-frown" d="M-8 26Q0 20 8 26" fill="none" stroke="#6E2F24" strokeWidth="2.8" />
          <g className="dn-talk"><path d="M-10 19H10C10 32-10 32-10 19Z" fill="#6A2320" /><path d="M-8.5 19H8.500V22H-8.500Z" fill="#FFF8EE" /></g>
        </g>
        {/* fringe, over the forehead */}
        {[[-25, -29, 11], [-9, -35, 11], [9, -36, 11], [25, -29, 11]].map(([cx, cy, r]) => <circle key={cx} cx={cx} cy={cy} r={r} fill="#35211C" />)}
        <path d="M-39-30Q-31-39-23-33M-12-46Q-3-53 5-46M20-42Q29-45 34-36M43-12Q51-7 48 1M-50-6Q-54 3-47 9M41 17Q47 22 43 29" fill="none" stroke="#6B453A" strokeWidth="2.4" />
      </g>
      <g className="dn-arm-l">
        <path d="M-53 84Q-74 116-66 146" fill="none" stroke="#A94A34" strokeWidth="25" />
        <g className="dn-fore-l">
          <path d="M-66 146L-46 124" fill="none" stroke="#B8543B" strokeWidth="22" />
          <Hand x={-36} y={112} r={42} />
        </g>
      </g>
      <g className="dn-arm-r">
        <path d="M53 84Q74 116 66 146" fill="none" stroke="#A94A34" strokeWidth="25" />
        <g className="dn-fore-r">
          <path d="M66 146L74 120" fill="none" stroke="#B8543B" strokeWidth="22" />
          <Hand x={78} y={106} r={14} />
        </g>
      </g>
    </g>
  );
}

/** Open hand pointing up; r = tilt in degrees. */
function Hand({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r})`}>
      <path d="M-9 9H9" stroke="#F6ECDB" strokeWidth="6" />
      <rect x="-8.5" y="-9" width="17" height="17" rx="7" fill="#B0704F" />
      <path d="M-6-7V-16M-1.3-8V-19M3.4-8V-18M7.2-5V-13M-7 1L-13-5" stroke="#B0704F" strokeWidth="4.6" fill="none" />
    </g>
  );
}

function Bubble({ x, y, w, lines, theo, at }: { x: number; y: number; w: number; lines: string[]; theo?: boolean; at: number }) {
  const top = theo ? 15 : 0;
  const h = lines.length * 18 + 15 + top;
  return (
    <g className={theo ? "dn-bub dn-bub-theo" : "dn-bub dn-bub-dana"} style={{ animationDelay: `${at}s` }}>
      <path d={theo ? `M${x + w - 16} ${y + h - 14}L${x + w + 9} ${y + h + 3}L${x + w - 4} ${y + h - 22}Z` : `M${x + 5} ${y + h - 24}L${x - 13} ${y + h - 8}L${x + 18} ${y + h - 6}Z`} fill={theo ? "#2C2419" : "#FFFEFA"} />
      <rect x={x} y={y} width={w} height={h} rx="13" fill={theo ? "#2C2419" : "#FFFEFA"} />
      {theo && <text x={x + 12} y={y + 17} className="dn-name">T.H.E.O</text>}
      {lines.map((l, i) => <text key={l} x={x + 12} y={y + top + 21 + i * 18} className={theo ? "dn-line dn-line-theo" : "dn-line"}>{l}</text>)}
    </g>
  );
}

/** Step 1: she talks, T.H.E.O. asks, and the talk piles up as bubbles. */
export function TalkScene() {
  return (
    <svg className="dn dn-s1" viewBox="0 0 340 280" aria-hidden="true">
      <circle cx="86" cy="150" r="118" fill="#DFCFB4" />
      <Dana x={86} y={106} />
      <rect x="-200" y="262" width="740" height="90" fill="#8A5A3A" />
      <g>
        <path d="M86 262V244" stroke="#2C2419" strokeWidth="4" />
        <rect x="76" y="206" width="20" height="40" rx="10" fill="#2C2419" />
        <path d="M76 219H96M76 227H96" stroke="#6B5A48" strokeWidth="2" />
        <ellipse cx="86" cy="262" rx="17" ry="4" fill="#2C2419" />
        <circle className="dn-rec" cx="86" cy="237" r="3.2" fill="#FF5A4A" />
      </g>
      <Bubble theo x={186} y={5} w={140} lines={["What’s your book", "about?"]} at={0.2} />
      <Bubble x={172} y={78} w={150} lines={["The first time I", "froze on stage."]} at={1.15} />
      <Bubble theo x={186} y={136} w={140} lines={["What happened?"]} at={2.6} />
      <Bubble x={172} y={191} w={154} lines={["Twelve seconds", "of silence."]} at={3.4} />
    </svg>
  );
}

/** Step 2: two words are wrong. She spots them, shakes her head, fixes them. */
export function FixScene() {
  return (
    <svg className="dn dn-s2" viewBox="0 0 340 280" aria-hidden="true">
      <circle cx="76" cy="150" r="112" fill="#DFCFB4" />
      <Dana x={74} y={112} s={0.96} />
      <rect x="-200" y="262" width="740" height="90" fill="#8A5A3A" />
      <rect x="34" y="257" width="80" height="7" rx="3" fill="#2C2419" />
      <path d="M222 240H254L260 262H216Z" fill="#4A3E30" />
      <rect x="140" y="22" width="194" height="222" rx="13" fill="#2C2419" />
      <rect x="148" y="30" width="178" height="206" rx="7" fill="#FFFEFA" />
      <text x="161" y="54" className="dn-name dn-name-page">Transcript</text>
      <g className="dn-type">
        <text x="161" y="84">Twelve seconds of</text>
        <text x="161" y="110">silence. Then the</text>
        <text x="161" y="136">third row</text>
        <rect className="dn-hl" x="233" y="119" width="85" height="24" rx="4" />
        <rect className="dn-hl-ok" x="233" y="119" width="76" height="24" rx="4" />
        <text className="dn-old" x="237" y="136">learned in</text>
        <text className="dn-new" x="237" y="136">leaned in</text>
        <text x="161" y="162">and that silence</text>
        <text x="161" y="188">saved me.</text>
      </g>
      <g className="dn-saved"><rect x="161" y="203" width="74" height="24" rx="12" fill="#4A7C59" /><text x="198" y="219.5" textAnchor="middle">✓ Fixed</text></g>
      <path className="dn-cursor" d="M0 0V19L5 14.500L8.5 22L12 20.500L8.5 13H15Z" fill="#2C2419" stroke="#FFFEFA" strokeWidth="1.5" />
    </svg>
  );
}
