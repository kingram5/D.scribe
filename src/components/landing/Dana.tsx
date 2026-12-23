/**
 * Dana acts out the eight steps in StepLoop (Kyle 2026-12-22). She is the same
 * painted Dana as the story film: her film art was cut into parts (hair, head,
 * body, upper arm, forearm in /public/loop) and is moved like a paper puppet.
 * Her eyes, brows and mouth are drawn here so she can change expression.
 *
 * The rig keeps the film art's own coordinates. Each scene's class in dana.css
 * decides what moves when; one timeline = one 5.2 s scene (STEP_MS).
 */
const INK = "#3A2220";

function ArmParts() {
  return (
    <>
      <image href="/loop/dana-upper.webp" x="690" y="570" width="210" height="370" />
      <g className="dn-fore"><image href="/loop/dana-fore.webp" x="740" y="620" width="390" height="320" /></g>
    </>
  );
}

function Dana({ x = -73, y = -5, s = 0.27 }: { x?: number; y?: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} strokeLinecap="round" strokeLinejoin="round">
      <g className="dn-lean">
        <g className="dn-head"><image href="/loop/dana-hair.webp" x="310" y="170" width="490" height="430" /></g>
        <image href="/loop/dana-body.webp" x="380" y="440" width="410" height="680" />
        <g className="dn-head">
          <image href="/loop/dana-head.webp" x="310" y="170" width="490" height="360" />
          <g className="dn-look">
            <ellipse cx="512" cy="440" rx="26" ry="18" fill="#C4694F" opacity="0.3" />
            <ellipse cx="642" cy="436" rx="20" ry="17" fill="#C4694F" opacity="0.3" />
            <g className="dn-eyes" fill={INK}><ellipse cx="530" cy="389" rx="8.5" ry="14.5" /><ellipse cx="625" cy="384" rx="8.5" ry="14.5" /></g>
            <path className="dn-brow-l" d="M501 359Q515 346 536 350" fill="none" stroke={INK} strokeWidth="9" />
            <path className="dn-brow-r" d="M612 344Q628 340 643 345" fill="none" stroke={INK} strokeWidth="9" />
            <path d="M583 377Q588 400 599 412Q608 426 594 431Q585 433 578 430" fill="none" stroke="#7A4233" strokeWidth="6.5" />
            <path className="dn-smile" d="M549 463Q581 492 613 461" fill="none" stroke="#6B2E27" strokeWidth="8" />
            <path className="dn-frown" d="M553 482Q581 462 609 480" fill="none" stroke="#6B2E27" strokeWidth="8" />
            <ellipse className="dn-oh" cx="581" cy="474" rx="13" ry="16" fill="#5A2420" />
            <g className="dn-talk">
              <path d="M547 457Q581 449 616 457C619 480 603 497 582 497C560 497 545 479 547 457Z" fill="#4A1F1D" />
              <path d="M553 458Q581 452 611 458Q610 466 582 468Q556 467 553 458Z" fill="#FFF7EA" />
              <path d="M562 490Q582 478 602 489Q583 501 562 490Z" fill="#96453F" />
            </g>
          </g>
        </g>
        <g transform="translate(1144 0) scale(-1 1)"><g className="dn-arm dn-arm-l"><ArmParts /></g></g>
        <g className="dn-arm dn-arm-r"><ArmParts /></g>
      </g>
    </g>
  );
}

/** Dana at her desk, straight on the page: no room and no frame (Kyle 2026-12-22:
    "like it's just happening ON the page"). On a phone the desk runs off both sides. */
function Room({ scene, behind, front }: { scene: string; behind?: React.ReactNode; front?: React.ReactNode }) {
  return (
    <svg className={`dn ${scene}`} viewBox="0 0 340 274" aria-hidden="true">
      <defs>
        <radialGradient id="dn-glow"><stop offset="0" stopColor="#FFD58A" stopOpacity="0.5" /><stop offset="1" stopColor="#FFD58A" stopOpacity="0" /></radialGradient>
        <linearGradient id="dn-wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#C08457" /><stop offset="0.35" stopColor="#A96D43" /><stop offset="1" stopColor="#8F5836" /></linearGradient>
        <linearGradient id="dn-under" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5A3524" stopOpacity="0.22" /><stop offset="1" stopColor="#5A3524" stopOpacity="0" /></linearGradient>
        <clipPath id="dn-above"><rect x="-120" y="-60" width="580" height="314" /></clipPath>
        <linearGradient id="dn-cover" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#4F5A3E" /><stop offset="0.09" stopColor="#6B7752" /><stop offset="0.14" stopColor="#5C6848" /><stop offset="1" stopColor="#7A8560" /></linearGradient>
      </defs>
      <ellipse cx="170" cy="135" rx="230" ry="150" fill="url(#dn-glow)" />
      <g className="dn-set">{behind}</g>
      <g clipPath="url(#dn-above)"><Dana /></g>
      <g>
        <rect x="-36" y="266" width="412" height="12" rx="6" fill="url(#dn-under)" />
        <rect x="-42" y="252" width="424" height="16" rx="5" fill="url(#dn-wood)" />
        <path d="M-37 253.2H377" stroke="#D9A273" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M-20 260Q60 257.5 130 260.5M170 262.5Q250 260 350 262" stroke="#7F4C2E" strokeWidth="1.2" fill="none" opacity="0.5" />
      </g>
      <g className="dn-set">{front}</g>
    </svg>
  );
}

function Keyboard() {
  return <path d="M42 249H132L138 258H36Z" fill="#4A322C" stroke="#6B4A40" strokeWidth="1.5" strokeLinejoin="round" />;
}

function Screen({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <g>
      <path d="M228 236H254L262 254H220Z" fill="#4A322C" />
      <rect x="152" y="17" width="186" height="224" rx="13" fill="#2A1813" opacity="0.16" />
      <rect x="149" y="13" width="186" height="224" rx="13" fill="#5A3C34" />
      <rect x="156" y="20" width="172" height="210" rx="8" fill="#FFF9ED" />
      <text x="167" y="41" className="dn-name dn-name-page">{title}</text>
      {children}
    </g>
  );
}

function Bubble({ x, y, w, lines, theo, at }: { x: number; y: number; w: number; lines: string[]; theo?: boolean; at: number }) {
  const top = theo ? 14 : 0;
  const h = lines.length * 18 + 14 + top;
  const fill = theo ? "#3E2A26" : "#FFFFFF";
  return (
    <g className={theo ? "dn-bub dn-bub-theo" : "dn-bub dn-bub-dana"} style={{ animationDelay: `${at}s` }}>
      <rect x={x + 2} y={y + 3} width={w} height={h} rx="14" fill="#5A3524" opacity="0.2" />
      <path d={theo ? `M${x + w - 18} ${y + h - 12}Q${x + w - 2} ${y + h} ${x + w + 8} ${y + h + 5}Q${x + w} ${y + h - 8} ${x + w - 1} ${y + h - 20}Z` : `M${x + 4} ${y + h - 24}Q${x - 2} ${y + h - 14} ${x - 13} ${y + h - 9}Q${x + 2} ${y + h - 4} ${x + 18} ${y + h - 7}Z`} fill={fill} />
      <rect x={x} y={y} width={w} height={h} rx="14" fill={fill} />
      {theo && <text x={x + 12} y={y + 17} className="dn-name">T.H.E.O</text>}
      {lines.map((l, i) => <text key={l} x={x + 12} y={y + top + 20 + i * 18} className={theo ? "dn-line dn-line-theo" : "dn-line"}>{l}</text>)}
    </g>
  );
}

function Lines({ rows, y, dy = 24, x = 167 }: { rows: string[]; y: number; dy?: number; x?: number }) {
  return <>{rows.map((r, i) => <text key={r} x={x} y={y + i * dy} className="dn-read">{r}</text>)}</>;
}

const later = (s: number): React.CSSProperties => ({ animationDelay: `${s}s` });

/** Opening: the finished book, and the woman who talked it out. */
export function BookScene() {
  return (
    <Room
      scene="dn-s0"
      behind={
        <g className="dn-book">
          <ellipse cx="268" cy="253" rx="66" ry="7" fill="#5A3524" opacity="0.3" />
          <path d="M324 70L331 75V246L324 251Z" fill="#EADDC4" />
          <rect x="212" y="66" width="113" height="186" rx="4" fill="url(#dn-cover)" />
          <path d="M224 66V252" stroke="#465036" strokeWidth="1.5" opacity="0.7" />
          <g className="dn-cover-text">
            <text x="234" y="104">The Pause</text><text x="234" y="126">Is the Point</text>
            <path d="M234 140H258" stroke="#F6E7C8" strokeWidth="1.5" />
            <text x="234" y="236" className="dn-author">Dana Whitfield</text>
          </g>
          <circle cx="279" cy="184" r="25" fill="#C1653F" /><path d="M271 172V196M287 172V196" stroke="#FFF3DC" strokeWidth="6" strokeLinecap="round" />
        </g>
      }
    />
  );
}

/** 1: she talks, T.H.E.O. asks, and the talk piles up as bubbles. */
export function TalkScene() {
  return (
    <Room
      scene="dn-s1"
      front={
        <>
          <g>
            <path d="M88 254V236" stroke="#3E2A26" strokeWidth="4" />
            <rect x="77" y="196" width="22" height="42" rx="11" fill="#4A322C" /><path d="M82 203Q80 215 82 228" stroke="#7A584C" strokeWidth="2.5" fill="none" strokeLinecap="round" />
            <path d="M77 212H99M77 220H99" stroke="#7A584C" strokeWidth="1.8" />
            <ellipse cx="88" cy="255" rx="18" ry="4.5" fill="#3E2A26" />
            <circle className="dn-rec" cx="88" cy="229" r="3.2" fill="#FF6B52" />
          </g>
          <Bubble theo x={186} y={5} w={142} lines={["What’s your book", "about?"]} at={0.2} />
          <Bubble x={176} y={76} w={150} lines={["The first time I", "froze on stage."]} at={1.15} />
          <Bubble theo x={186} y={134} w={142} lines={["What happened?"]} at={2.6} />
          <Bubble x={176} y={187} w={150} lines={["Twelve seconds", "of silence."]} at={3.4} />
        </>
      }
    />
  );
}

/** 2: two words are wrong. She spots them, shakes her head, retypes them. */
export function FixScene() {
  return (
    <Room
      scene="dn-s2 dn-typing"
      front={
        <>
          <Keyboard />
          <Screen title="Transcript">
            <Lines rows={["Twelve seconds of", "silence. Then the", "third row"]} y={70} />
            <Lines rows={["and that silence", "saved me."]} y={142} />
            <rect className="dn-hl" x="236" y="102" width="82" height="22" rx="5" />
            <rect className="dn-hl-ok" x="236" y="102" width="74" height="22" rx="5" />
            <text className="dn-read dn-old" x="240" y="118">learned in</text>
            <text className="dn-read dn-new" x="240" y="118">leaned in</text>
            <g className="dn-badge" style={later(4.1)}><rect x="167" y="190" width="72" height="25" rx="12.5" fill="#5C7250" /><text x="203" y="207" textAnchor="middle">✓ Fixed</text></g>
          </Screen>
          <path className="dn-cursor" d="M0 0V19L5 14.500L8.5 22L12 20.500L8.5 13H15Z" fill="#3A2220" stroke="#FFF9ED" strokeWidth="1.5" />
        </>
      }
    />
  );
}

/** 3: she points out her picks and each one locks in. */
export function PlanScene() {
  return (
    <Room
      scene="dn-s3"
      behind={
        <g>
          <text x="188" y="39" className="dn-label">Chapters</text>
          <text x="320" y="39" textAnchor="end" className="dn-label dn-val dn-pop" style={later(1.15)}>8</text>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <rect key={i} className="dn-pop" style={later(0.35 + i * 0.09)} x={188 + i * 16.6} y="49" width="13.5" height="22" rx="3" fill="#C1653F" />)}
          <path d="M188 86H320M188 157H320" stroke="#DECDAE" strokeWidth="1.5" />
          <text x="188" y="109" className="dn-label">Words each</text>
          <text x="320" y="109" textAnchor="end" className="dn-label dn-val dn-pop" style={later(2.45)}>1,500</text>
          <path d="M190 130H318" stroke="#E3D3B4" strokeWidth="7" strokeLinecap="round" />
          <path className="dn-slide" d="M190 130H270" stroke="#C1653F" strokeWidth="7" strokeLinecap="round" />
          <circle className="dn-knob" cx="270" cy="130" r="9" fill="#FFF9ED" stroke="#C1653F" strokeWidth="4" />
          <text x="188" y="180" className="dn-label">Reader</text>
          <rect x="188" y="190" width="132" height="30" rx="15" fill="#E9DABF" />
          <rect className="dn-choose" x="188" y="190" width="132" height="30" rx="15" fill="#C1653F" />
          <text x="254" y="210" textAnchor="middle" className="dn-label dn-chosen">Leadership</text>
        </g>
      }
    />
  );
}

const NOTES: [string[], string, number, number, number][] = [
  [["Twelve seconds", "of silence"], "#F3DDA0", 188, 12, -3],
  [["The third row", "leaned in"], "#EDBFA5", 220, 71, 3],
  [["A breath", "before it"], "#C9D2B2", 182, 129, -2],
  [["The pause", "is the point"], "#F6E9CF", 219, 187, 2],
];
/** 4: her own lines lift out of the talk, and she sees the book in them. */
export function IdeasScene() {
  return (
    <Room
      scene="dn-s4"
      front={NOTES.map(([rows, fill, x, y, r], i) => (
        <g key={rows[0]} transform={`rotate(${r} ${x + 55} ${y + 26})`}>
          <g className="dn-note" style={later(0.35 + i * 0.75)}>
            <rect x={x + 2} y={y + 4} width="112" height="53" rx="3" fill="#5A3524" opacity="0.18" />
            <rect x={x} y={y} width="112" height="53" rx="3" fill={fill} />
            <path d={`M${x + 42} ${y - 4}H${x + 70}V${y + 5}H${x + 42}Z`} fill="#D98F68" opacity="0.75" />
            {rows.map((t, k) => <text key={t} x={x + 56} y={y + 24 + k * 18} textAnchor="middle" className="dn-quote">{k ? `${t}”` : `“${t}`}</text>)}
          </g>
        </g>
      ))}
    />
  );
}

/** 5: chapters tick off while she reads the newest one. */
export function DraftScene() {
  return (
    <Room
      scene="dn-s5 dn-typing"
      front={
        <>
          <Keyboard />
          <Screen title="First draft">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((c, i) => (
              <g key={c}>
                <circle cx={174 + i * 19.4} cy="60" r="8.5" fill="#F2E7D2" />
                <g className="dn-pop" style={later(0.3 + i * 0.42)}><circle cx={174 + i * 19.4} cy="60" r="8.5" fill="#5C7250" /><path d={`M${170 + i * 19.4} 60L${173 + i * 19.4} 63.500L${178.5 + i * 19.4} 56.5`} stroke="#FFF9ED" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></g>
              </g>
            ))}
            <text x="167" y="96" className="dn-name dn-name-page">Chapter 8</text>
            <text x="167" y="119" className="dn-title">The Pause Is the Point</text>
            {["For years I thought", "silence meant I’d lost", "them. Then Denver."].map((l, i) => <text key={l} x="167" y={146 + i * 23} className="dn-read dn-wipe" style={later(0.7 + i * 0.95)}>{l}</text>)}
          </Screen>
        </>
      }
    />
  );
}

/** 6: the editor's note lands on the thin line, and up goes the eyebrow. */
export function ReviewScene() {
  return (
    <Room
      scene="dn-s6"
      front={
        <>
          <Screen title="Editor review">
            <rect className="dn-hl dn-hl-6" x="209" y="102" width="103" height="22" rx="5" />
            <Lines rows={["For years I thought", "silence meant I’d lost", "them. Then Denver.", "A room leaned in."]} y={70} />
          </Screen>
          <g className="dn-drop">
            <rect x="170" y="166" width="156" height="74" rx="12" fill="#5A3524" opacity="0.2" />
            <path d="M250 163L262 146L272 163Z" fill="#3E2A26" />
            <rect x="168" y="162" width="156" height="74" rx="12" fill="#3E2A26" />
            <text x="181" y="181" className="dn-name">Editor’s note</text>
            <text x="181" y="202" className="dn-line dn-line-theo">Goes by too fast.</text>
            <text x="181" y="221" className="dn-line dn-line-theo">What happened?</text>
          </g>
        </>
      }
    />
  );
}

/** 7: T.H.E.O. asks it out loud. She thinks, then she tells him. */
export function AnswerScene() {
  return (
    <Room
      scene="dn-s7"
      front={
        <>
          <Bubble theo x={182} y={16} w={146} lines={["What happened", "in Denver?"]} at={0.25} />
          {[0, 1, 2].map((i) => <circle key={i} className="dn-think" style={later(1.2 + i * 0.22)} cx={172 + i * 14} cy={110 - i * 7} r={3.5 + i * 1.5} fill="#D9B98C" />)}
          <Bubble x={176} y={112} w={152} lines={["Two thousand", "people, and I lost", "my place."]} at={2.5} />
          <g className="dn-wave">{[10, 20, 32, 18, 38, 26, 14, 34, 22, 40, 24, 12, 28, 16].map((h, i) => <rect key={i} style={later(-i * 0.13)} x={182 + i * 10.3} y={216 - h / 2} width="5" height={h} rx="2.5" fill="#C1653F" />)}</g>
        </>
      }
    />
  );
}

/** 8: her answer slides into the page, she changes the last words, done. */
export function FinalScene() {
  return (
    <Room
      scene="dn-s8 dn-typing"
      front={
        <>
          <Keyboard />
          <Screen title="Final draft">
            <Lines rows={["Then Denver."]} y={67} />
            <g className="dn-slot">
              <rect x="161" y="76" width="165" height="46" rx="6" fill="#C9D2B2" />
              <g className="dn-slot-text"><Lines rows={["Two thousand people,", "and I lost my place."]} y={93} dy={21} /></g>
            </g>
            <Lines rows={["And a room that", "leaned in"]} y={144} dy={23} />
            <text className="dn-read dn-old" x="236" y="167">and waited.</text>
            <text className="dn-read dn-new" x="236" y="167">and stayed.</text>
            <g className="dn-badge" style={later(3.9)}><rect x="167" y="186" width="150" height="29" rx="14.5" fill="#C1653F" /><text x="242" y="205" textAnchor="middle">✓ The last word is yours</text></g>
          </Screen>
        </>
      }
    />
  );
}
