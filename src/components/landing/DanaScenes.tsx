"use client";
/**
 * The home loop's script (Kyle's words, 2026-12-24): Dana and T.H.E.O. talk her
 * book out, one painted film per step, played as one shot. The times below follow
 * the films: when each mouth moves, when the sheet stands still, when the pencil goes down.
 */
import { Ask, Bar, Clip, Reply, Sticky, Title, Write } from "./DanaClip";
import { Dur, In, M, Swipe, T } from "./dana-kit";

/** Her book slides off, his tablet slides in. The title is painted on the film. */
const Open = () => <Clip name="dana-open" next="dana-upload" />;

const Upload = () => (
  <Clip name="dana-upload" next="dana-transcribe">
    <Ask at={0.7} says={["What do people misunderstand", "about communication?"]} up={2.76} /><Reply at={2.76} says={["They focus on being", "heard, not listening."]} />
  </Clip>
);

const fix = 8.9;
const Transcribe = () => (
  <Clip name="dana-transcribe" next="dana-structure">
    <Ask at={0.4} up={3.6} rise={60} out={5} says={["Here’s a transcript of", "everything we just", "talked about."]} /><Reply at={3.6} out={5} says={["We covered", "quite a bit."]} />
    <Ask at={5.3} up={8.1} rise={42} says={["Everything look", "correct here?"]} /><Reply at={8.1} says={["Just this one."]} />
    <Title at={2.95}>TRANSCRIPT</Title>
    <Write at={3}><Bar x={20} y={199} w={168} /></Write>
    <Write at={3.2}><T x={18} y={218} s={14}>I spoke for fifty</T></Write>
    <Write at={3.5}><T x={18} y={236} s={14}>minutes.</T><Bar x={90} y={232} w={98} /></Write>
    <Swipe at={fix} d={0.35} x={91} y={212.2} w={27} h={2.6} fill="#C1452F" />
    <M ease="steps(7)" f={[[[0, fix + 0.5], "clip-path:inset(-20% 100% -20% 0)"], [fix + 1.3, "clip-path:inset(-20% -4% -20% 0)"]]}><T x={121} y={218} s={14} f="#4F6A43">fifteen</T></M>
  </Clip>
);


const six = 5.7, eight = 9.9;
const Structure = () => (
  <Clip name="dana-structure" next="dana-analyze">
    <Ask at={0.25} up={2.15} out={4} says={["Who are we writing for?"]} /><Reply at={2.15} out={4} says={["Self Help readers."]} />
    <Ask at={4.25} up={8.95} rise={60} says={["Great! I think we’ve got", "enough material for about", "6 chapters.", "How’s that sound?"]} /><Reply at={8.95} says={["Let’s make it 8", "shorter chapters."]} />
    <Title>YOUR BOOK</Title>
    <T x={18} y={206} s={12} c="dn-label">Reader</T><rect x={68} y={192.5} width={80} height={19} rx={9.5} fill="#EFE3CB" />
    <In at={2.9}><rect x={68} y={192.5} width={80} height={19} rx={9.5} fill="#C1653F" /><T x={108} y={206} s={11.5} a="middle" c="dn-label" f="#FFF9ED">Self-Help</T></In>
    {[0, 1, 2, 3, 4, 5].map((i) => <In key={i} at={six + i * 0.1} out={eight} d={0.3}><rect x={18 + i * 30} y={217} width={26} height={30} rx={3} fill="#5C7250" /><T x={31 + i * 30} y={236.5} s={13} a="middle" c="dn-label" f="#FFF9ED">{i + 1}</T></In>)}
    {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <In key={i} at={eight + 0.2 + i * 0.07} d={0.3}><rect x={18 + i * 22.6} y={219} width={19} height={26} rx={3} fill="#C1653F" /><T x={27.5 + i * 22.6} y={236.5} s={12} a="middle" c="dn-label" f="#FFF9ED">{i + 1}</T></In>)}
  </Clip>
);

/** Her own words from step 1 go up on sticky notes; he names what they have in common and ties them together. */
const dots = 3.4;
const Analyze = () => (
  <Clip name="dana-analyze" next="dana-draft">
    <Ask at={0.25} up={6.95} rise={60} says={["Empathy and understanding", "seem to be central themes", "for you. Let’s connect", "those dots."]} /><Reply at={6.95} says={["I never thought", "of it that way."]} />
    <Sticky at={0.35} x={9} y={180} w={83} r={-2.5} fill="#F3DDA0">“Being heard”</Sticky><Sticky at={0.85} x={12} y={217} w={80} r={1.8} fill="#F3DDA0">“Listening”</Sticky>
    <Sticky at={1.7} x={107} y={179} w={94} h={33} r={1.8} fill="#C9D2B2" bold>Understanding</Sticky><Sticky at={2.2} x={110} y={217} w={90} h={33} r={-1.6} fill="#EDBFA5" bold>Empathy</Sticky>
    {[["M90 203Q99 211 109 204", 90, 203, 109, 204], ["M90 240Q100 248 112 241", 90, 240, 112, 241]].map(([d, a, b, x, y], i) => (
      <g key={i}>
        <In at={dots + i * 0.5} d={0.25}><circle cx={a} cy={b} r="2.8" fill="#C1653F" /></In>
        <M ease="linear" f={[[[0, dots + 0.15 + i * 0.5], "clip-path:inset(-200% 100% -200% 0)"], [dots + 0.6 + i * 0.5, "clip-path:inset(-200% -20% -200% -20%)"]]}><path d={d as string} fill="none" stroke="#C1653F" strokeWidth="2.4" strokeDasharray="1 4.5" strokeLinecap="round" /></M>
        <In at={dots + 0.55 + i * 0.5} d={0.25}><circle cx={x} cy={y} r="2.8" fill="#C1653F" /></In>
      </g>
    ))}
  </Clip>
);

const Draft = () => (
  <Clip name="dana-draft" next="dana-review">
    <Ask at={0.25} up={3.75} rise={42} out={5.75} says={["Chapter one is finished!", "Have a look!"]} />
    <Reply at={3.75} out={5.75} says={["That was quick!"]} /><Reply at={6.05} says={["And it sounds", "just like me!"]} />
    <Title>FIRST DRAFT</Title>
    <Write at={0.5}><T x={18} y={208} s={15.5} c="dn-title">Chapter One</T></Write>
    {[[220, 164], [231, 156], [242, 120]].map(([y, w], i) => <Write key={y} at={0.95 + i * 0.4}><Bar x={20} y={y} w={w} /></Write>)}
    <In at={2.4}><circle cx={188} cy={190} r={8.5} fill="#5C7250" /><path d="M184 190L187 193L192.5 187" stroke="#FFF9ED" strokeWidth="2.2" fill="none" strokeLinecap="round" /></In>
  </Clip>
);

const Review = () => (
  <Clip name="dana-review" next="dana-interview">
    <Ask at={0.45} up={6.35} rise={60} says={["Our AI editor suggests", "that chapter 3 could use", "some practical tips that", "helped you in your career."]} /><Reply at={6.35} says={["Oh, I know just", "what to add."]} />
    <Title>EDITOR REVIEW</Title><T x={18} y={208} s={15.5} c="dn-title">Chapter 3</T>
    <Bar x={20} y={218} w={166} /><Swipe at={1.6} x={14} y={223.5} w={182} h={17} fill="#F3D27E" /><Bar x={20} y={232} w={52} /><Bar x={20} y={246} w={150} />
    <In at={2.3} how="drop"><rect x={82} y={222} width={110} height={20} rx={10} fill="#3E2A26" /><T x={137} y={236} s={11.5} a="middle" c="dn-label" f="#FFF3DC">Add practical tips</T></In>
  </Clip>
);

const Interview = () => (
  <Clip name="dana-interview" next="dana-final">
    <Ask at={0.25} up={3.85} rise={60} says={["Tell me more about the", "client from Florida that", "said you “changed", "their life”."]} /><Reply at={3.85} more says={["Well I just", "suggested that she"]} />
  </Clip>
);

/** His arm comes out of the tablet with her book; then she sets it on the desk, which is where the opening starts. */
const Final = () => (
  <Clip name="dana-final" next="dana-open">
    <Ask at={0.6} out={4.6} says={["Well, Dana."]} /><Ask at={5} up={7.45} rise={60} out={10.5} says={["You wrote a book!"]} />
    <Reply at={7.45} out={10.5} says={["Couldn’t have done it", "without D.Scribe"]} />
  </Clip>
);

const LIST: [() => React.JSX.Element, number][] = [[Open, 5.3], [Upload, 5.05], [Transcribe, 11], [Structure, 11.2], [Analyze, 9], [Draft, 8.1], [Review, 8.3], [Interview, 7.9], [Final, 13.2]];
/** Scene 0 is the opening; scenes 1 to 8 are the steps. */
export const SCENE_MS = LIST.map(([, s]) => Math.round(s * 1000));
export const SCENES = LIST.map(([Sc, s]) => { const Timed = () => <Dur.Provider value={s}><Sc /></Dur.Provider>; return Timed; });
