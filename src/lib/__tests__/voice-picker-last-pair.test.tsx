/**
 * Answering the last loaded pair must not crash the page. On 1/1/2027 it did,
 * six times in one session, and the crash took the running editor read with it.
 */
import type { ReactElement, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

// Render by hand so every in-between render is seen, including the one before effects run.
const react = vi.hoisted(() => ({ slots: [] as unknown[], i: 0, effects: [] as (() => void)[] }));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useState(initial: unknown) {
      const i = react.i++;
      if (!(i in react.slots)) react.slots[i] = initial;
      return [react.slots[i], (v: unknown) => { react.slots[i] = typeof v === "function" ? v(react.slots[i]) : v; }];
    },
    useRef(initial: unknown) { const i = react.i++; return (react.slots[i] ??= { current: initial }); },
    useCallback: (fn: unknown) => fn,
    useEffect(fn: () => void, deps: unknown[]) {
      const i = react.i++;
      const old = react.slots[i] as unknown[] | undefined;
      // loadMore is rebuilt every render here, so functions are left out of the comparison.
      if (!old || deps.some((d, n) => typeof d !== "function" && d !== old[n])) react.effects.push(fn);
      react.slots[i] = deps;
    },
  };
});
import VoicePicker from "@/components/publisher-ready/VoicePicker";

const render = (active: boolean) => { react.i = 0; return VoicePicker({ projectId: "p1", active }); };
const settle = async (active: boolean) => {
  let tree = render(active);
  for (let n = 0; n < 6; n++) {
    react.effects.splice(0).forEach((fn) => fn());
    await new Promise((r) => setTimeout(r, 0));
    tree = render(active);
  }
  return tree;
};
const text = (n: ReactNode): string =>
  Array.isArray(n) ? n.map(text).join("") : n && typeof n === "object" ? text((n as ReactElement<{ children?: ReactNode }>).props.children) : typeof n === "string" || typeof n === "number" ? String(n) : "";
const buttons = (n: ReactNode): ReactElement<{ className?: string; onClick: () => Promise<void> }>[] =>
  Array.isArray(n) ? n.flatMap(buttons) : n && typeof n === "object"
    ? [...((n as ReactElement).type === "button" ? [n as never] : []), ...buttons((n as ReactElement<{ children?: ReactNode }>).props.children)] : [];
const pair = (id: string) => ({ id, option_a: `${id} one way`, option_b: `${id} another`, dimension: "length" });

afterEach(() => { react.slots = []; react.effects = []; vi.unstubAllGlobals(); });

it.each([true, false])("the last pick waits for more or finishes, and never crashes (editor reading: %s)", async (active) => {
  let batch = [pair("p1")];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") { batch = [pair("p2")]; return { ok: true, json: async () => ({}) }; }
    return { ok: true, json: async () => ({ done: false, answered: 0, pairs: batch }) };
  }));
  const tree = await settle(active);
  expect(text(tree)).toContain("p1 one way");
  await buttons(tree).find((b) => b.props.className === "ds-picker-option")!.props.onClick();
  expect(text(render(active))).toContain("Pulling a few more lines"); // the render that crashed
  expect(text(await settle(active))).toContain(active ? "p2 one way" : "Got it. 1 picks");
});
