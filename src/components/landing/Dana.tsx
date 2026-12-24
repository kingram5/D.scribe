/**
 * Dana acts out the eight steps in StepLoop (Kyle 2026-12-22). She is the same
 * painted Dana as the story film: her film art was cut into parts (hair, head,
 * body, upper arm, forearm in /public/loop) and is moved like a paper puppet.
 * Her eyes, brows and mouth are drawn here so she can change expression.
 *
 * The rig keeps the film art's own coordinates. How she moves in each scene is
 * set by Pose in dana-kit.tsx; the scenes are in DanaScenes.tsx.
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

export function Dana({ x = -73, y = -5, s = 0.27 }: { x?: number; y?: number; s?: number }) {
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
export function Room({ scene, behind, front, keep, view = "0 0 340 274" }: { view?: string; scene: string; keep?: React.ReactNode; behind?: React.ReactNode; front?: React.ReactNode }) {
  return (
    <svg className={`dn ${scene}`} viewBox={view} aria-hidden="true">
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
      {keep}
      <g className="dn-set">{front}</g>
    </svg>
  );
}
