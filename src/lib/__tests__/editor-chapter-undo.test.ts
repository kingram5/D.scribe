import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState } from "@tiptap/pm/state";
import { history, undo } from "@tiptap/pm/history";
import { withoutUndoHistory } from "@/components/editor/TipTapEditor";

const fill = (state: EditorState, text: string) =>
  state.apply(state.tr.insertText(text, 1, state.doc.content.size - 1));

/** Chapter one was open and edited, then chapter two's text was put in its place. */
function switchedToChapterTwo() {
  // `as never`: a second copy of the model package gives the same schema another type.
  const empty = EditorState.create({ schema: getSchema([StarterKit]) as never, plugins: [history()] });
  return fill(fill(empty, "Chapter one"), "Chapter two");
}

function pressUndo(state: EditorState) {
  let next = state;
  const handled = undo(state, (tr) => { next = state.apply(tr); });
  return { handled, text: next.doc.textContent };
}

describe("Ctrl+Z right after a chapter switch", () => {
  it("would bring earlier text back if the history were kept (the bug)", () => {
    const { handled, text } = pressUndo(switchedToChapterTwo());
    expect(handled).toBe(true);
    expect(text).not.toBe("Chapter two");
  });

  it("does nothing on a chapter that has not been edited", () => {
    const state = withoutUndoHistory(switchedToChapterTwo());
    expect(state.doc.textContent).toBe("Chapter two");
    expect(pressUndo(state)).toEqual({ handled: false, text: "Chapter two" });
  });

  it("still undoes edits made in the chapter now open", () => {
    const opened = withoutUndoHistory(switchedToChapterTwo());
    const edited = opened.apply(opened.tr.insertText("!", 12));
    expect(edited.doc.textContent).toBe("Chapter two!");
    expect(pressUndo(edited)).toEqual({ handled: true, text: "Chapter two" });
  });
});
