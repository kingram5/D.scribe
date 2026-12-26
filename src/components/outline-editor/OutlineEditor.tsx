"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chapter, KeyPoint } from "@/types";
import { useOutlineState, type EditorAction } from "./useOutlineState";
import {
  buildLayout,
  CHAPTER_WIDTH,
  CHAPTER_HEIGHT,
  KP_WIDTH,
  KP_HEIGHT,
  KP_GAP,
  KP_TOP_OFFSET,
  KP_INDENT,
  type ColumnLayout,
  type EdgeDef,
  type LayoutMode,
  type NoteColor,
} from "./layout";
import { ChapterNote } from "./ChapterNode";
import { KeyPointNote } from "./KeyPointNode";
import { EditorToolbar } from "./EditorToolbar";
import { OutlineListView } from "./OutlineListView";
import { SuggestionBar } from "./SuggestionBar";
import { AskDialog, BoardNotice, DeletedPanel } from "./BoardDialogs";
import { askDeleteChapter, askMergeChapters, askMergePoints, saidChapterDeleted, saidMerged, saidPointDeleted, saidPointRestored, saidRestored, type Ask } from "./boardCopy";
import { boardChanges, type Board, type DeletedChapter, type DeletedItems, type DeletedPoint } from "@/lib/outline-save";
import { adoptSaved, layOutProposal, readBoard, writtenTakingPoints, type Suggested } from "@/lib/outline-suggestions";
import type { SortProposal } from "@/lib/point-sorting";
import { setUnsavedEdits } from "@/lib/generation-guard";

interface OutlineEditorProps {
  projectId: string;
  initialChapters: Chapter[];
  initialKeyPoints: KeyPoint[];
  onContinue: () => void;
  /** True while there are changes the auto-save has not finished writing. */
  onUnsavedChange?: (unsaved: boolean) => void;
  /** The outline as it was just saved. */
  onSaved?: (board: Board) => void;
  /** New points and chapters to lay on the board, dotted, for the author to place. Read once, on mount. */
  proposal?: SortProposal | null;
  onProposalSaved?: (note: string) => void;
  onProposalCancelled?: () => void;
}

interface DragColumn {
  id: string;
  x: number;
  y: number;
  rotation: number;
  baseRotation: number;
  targetRotation: number;
  vx: number;
  isDragging: boolean;
}

interface KpDragState {
  kpId: string;
  fromChapterId: string;
  fromIndex: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  color: NoteColor;
}

const boardOf = (s: Board): Board => ({ chapters: s.chapters, keyPoints: s.keyPoints });
const NOTICE_MS = 12_000;

function randomRotation(range: number) {
  return (Math.random() - 0.5) * 2 * range;
}

const MOBILE_ZOOM_MIN = 0.25;
const MOBILE_ZOOM_MAX = 2.5;
const MOBILE_FRAME_PADDING = 20;
const LONG_PRESS_MS = 280;
const LONG_PRESS_CANCEL_PX = 28;

type LongPressPayload =
  | { type: "chapter"; chapterId: string }
  | { type: "kp"; kpId: string; chapterId: string; kpIndex: number; color: NoteColor };

function clampZoom(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function touchDistance(t1: Touch, t2: Touch) {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

function getBorderColor(color: NoteColor) {
  switch (color) {
    case "#fdf5c9": return "rgba(230, 217, 108, 0.3)";
    case "#fbe0e0": return "rgba(232, 160, 160, 0.3)";
    case "#e0f2fe": return "rgba(126, 200, 240, 0.3)";
    case "#e6f4ea": return "rgba(140, 200, 158, 0.3)";
  }
}

function getHighlightBorder(color: NoteColor) {
  switch (color) {
    case "#fdf5c9": return "rgba(230, 217, 108, 0.7)";
    case "#fbe0e0": return "rgba(232, 160, 160, 0.7)";
    case "#e0f2fe": return "rgba(126, 200, 240, 0.7)";
    case "#e6f4ea": return "rgba(140, 200, 158, 0.7)";
  }
}

function getColumnBg(color: NoteColor) {
  switch (color) {
    case "#fdf5c9": return "rgba(253, 245, 201, 0.15)";
    case "#fbe0e0": return "rgba(251, 224, 224, 0.15)";
    case "#e0f2fe": return "rgba(224, 242, 254, 0.15)";
    case "#e6f4ea": return "rgba(230, 244, 234, 0.15)";
  }
}

function getHighlightBg(color: NoteColor) {
  switch (color) {
    case "#fdf5c9": return "rgba(253, 245, 201, 0.35)";
    case "#fbe0e0": return "rgba(251, 224, 224, 0.35)";
    case "#e0f2fe": return "rgba(224, 242, 254, 0.35)";
    case "#e6f4ea": return "rgba(230, 244, 234, 0.35)";
  }
}

function OutlineEditorInner({
  projectId,
  initialChapters,
  initialKeyPoints,
  onContinue,
  onUnsavedChange,
  onSaved,
  proposal,
  onProposalSaved,
  onProposalCancelled,
}: OutlineEditorProps) {
  const { state, dispatch: change, undo: stepBack, redo: stepForward, canUndo, canRedo } = useOutlineState();
  // The line saying what was just deleted. Its Undo is the ordinary undo, so the
  // next change of any kind takes it away.
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice]);
  const dispatch = useCallback((action: EditorAction) => {
    change(action);
    if (action.type !== "MARK_CLEAN") setNotice(null);
  }, [change]);
  const undo = useCallback(() => { stepBack(); setNotice(null); }, [stepBack]);
  const redo = useCallback(() => { stepForward(); setNotice(null); }, [stepForward]);
  // What the server has, so a save only sends the difference.
  const savedRef = useRef<Board>({ chapters: initialChapters, keyPoints: initialKeyPoints });
  const savingRef = useRef(false);
  const [saveError, setSaveError] = useState<{ text: string; reload: boolean } | null>(null);
  const onSavedRef = useRef(onSaved);
  useEffect(() => { onSavedRef.current = onSaved; }, [onSaved]);
  const [deleted, setDeleted] = useState<DeletedItems | null>(null);
  const [deletedError, setDeletedError] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const loadDeleted = useCallback(async () => {
    setDeletedError(false);
    try {
      const res = await fetch(`/api/project/${projectId}/board`);
      if (!res.ok) throw new Error();
      setDeleted(await res.json());
    } catch {
      setDeletedError(true);
    }
  }, [projectId]);
  useEffect(() => { void loadDeleted(); }, [loadDeleted]);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // While this is set the auto-save is off: approving saves, cancelling reloads.
  const [suggested, setSuggested] = useState<Suggested | null>(null);
  const suggestedRef = useRef<Suggested | null>(null);
  useEffect(() => { suggestedRef.current = suggested; }, [suggested]);
  const [approving, setApproving] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const shownRef = useRef(-1);

  // Always-current refs — used inside stale event handler closures
  const stateRef = useRef(state);
  const dispatchRef = useRef(dispatch);
  useEffect(() => { stateRef.current = state; dispatchRef.current = dispatch; }, [state, dispatch]);

  // Mutable column states for physics (avoid re-renders per frame)
  const columnsRef = useRef<Map<string, DragColumn>>(new Map());
  const dragRef = useRef<{
    noteId: string | null;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    canvasStartX: number;
    canvasStartY: number;
  }>({ noteId: null, startX: 0, startY: 0, offsetX: 0, offsetY: 0, canvasStartX: 0, canvasStartY: 0 });
  const rafRef = useRef<number>(0);
  const canvasRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const mobileSpacerRef = useRef<HTMLDivElement>(null);
  const mobileScaleRef = useRef<HTMLDivElement>(null);
  const canvasBoundsRef = useRef({ width: 800, height: 600 });
  const hasMobileFramedRef = useRef(false);
  const pendingPinchRef = useRef<{ zoom: number; viewportX: number; viewportY: number } | null>(null);
  const pinchRafRef = useRef(0);
  const longPressRef = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    startX: number;
    startY: number;
    payload: LongPressPayload;
  } | null>(null);
  const columnsListRef = useRef<ColumnLayout[]>([]);
  const isNoteDraggingRef = useRef(false);
  const lastTouchRef = useRef<{ clientX: number; clientY: number } | null>(null);

  const [layoutMode, setLayoutMode] = useState<LayoutMode>(() => {
    if (typeof window === "undefined") return "desktop";
    return window.matchMedia("(max-width: 768px)").matches ? "mobile" : "desktop";
  });
  const layoutModeRef = useRef<LayoutMode>("desktop");

  // KP drag state — separate from column drag
  const kpDragRef = useRef<KpDragState | null>(null);
  const [nearestColId, setNearestColId] = useState<string | null>(null);
  const [isNoteDragging, setIsNoteDragging] = useState(false);

  // Layout data
  const [columns, setColumns] = useState<ColumnLayout[]>([]);
  const [edges, setEdges] = useState<EdgeDef[]>([]);
  // Force re-render counter for physics updates
  const [, setRenderTick] = useState(0);

  // Pan + zoom state (mutable refs for perf, state for render)
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const pinchRef = useRef<{ initialDistance: number; initialZoom: number } | null>(null);

  // The question on screen, and what a yes does.
  const [question, setQuestion] = useState<{ ask: Ask; danger: boolean; yes: () => void } | null>(null);

  // Initialize state — deduplicate KPs so each appears in only one chapter
  useEffect(() => {
    if (initialChapters.length > 0 || initialKeyPoints.length > 0) {
      const seen = new Set<string>();
      const deduped = initialChapters.map((ch) => {
        const uniqueIds = (ch.key_point_ids || []).filter((id) => {
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        return uniqueIds.length !== (ch.key_point_ids || []).length
          ? { ...ch, key_point_ids: uniqueIds }
          : ch;
      });
      const laidOut = proposal ? layOutProposal(proposal, deduped, projectId) : null;
      if (laidOut) setSuggested(laidOut.suggested);
      dispatch({ type: "INIT", chapters: laidOut?.chapters ?? deduped, keyPoints: initialKeyPoints });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    layoutModeRef.current = layoutMode;
  }, [layoutMode]);

  useEffect(() => {
    columnsListRef.current = columns;
  }, [columns]);

  const clientToCanvas = useCallback((clientX: number, clientY: number) => {
    const el = canvasRef.current;
    if (!el) return { x: clientX, y: clientY };

    const rect = el.getBoundingClientRect();
    const z = zoomRef.current;

    if (layoutModeRef.current === "mobile") {
      return {
        x: (clientX - rect.left + el.scrollLeft) / z,
        y: (clientY - rect.top + el.scrollTop) / z,
      };
    }

    return {
      x: (clientX - rect.left - panRef.current.x) / z,
      y: (clientY - rect.top - panRef.current.y) / z,
    };
  }, []);

  const syncMobileZoomDom = useCallback((newZoom: number) => {
    const bounds = canvasBoundsRef.current;
    const spacer = mobileSpacerRef.current;
    const scaleLayer = mobileScaleRef.current;
    if (spacer) {
      spacer.style.width = `${bounds.width * newZoom}px`;
      spacer.style.height = `${bounds.height * newZoom}px`;
    }
    if (scaleLayer) {
      scaleLayer.style.transform = `scale(${newZoom})`;
    }
  }, []);

  const scrollFirstChapterIntoView = useCallback(() => {
    const el = canvasRef.current;
    if (!el) return false;

    const firstChapterId = columnsListRef.current[0]?.chapterId;
    if (!firstChapterId) return false;

    const note = el.querySelector(`[data-outline-chapter="${firstChapterId}"]`) as HTMLElement | null;
    if (!note) return false;

    const pad = MOBILE_FRAME_PADDING;
    const noteRect = note.getBoundingClientRect();
    const canvasRect = el.getBoundingClientRect();

    el.scrollLeft = Math.max(0, el.scrollLeft + (noteRect.left - canvasRect.left) - pad);
    el.scrollTop = Math.max(0, el.scrollTop + (noteRect.top - canvasRect.top) - pad);
    return true;
  }, []);

  const frameMobileViewport = useCallback(() => {
    const el = canvasRef.current;
    const cols = columnsListRef.current;
    if (!el || cols.length === 0 || layoutModeRef.current !== "mobile") return false;

    const viewW = el.clientWidth;
    const viewH = el.clientHeight;
    if (viewW < 40 || viewH < 40) return false;

    const pad = MOBILE_FRAME_PADDING;
    const firstCol = cols[0];
    const focusWidth = Math.max(CHAPTER_WIDTH, Math.min(firstCol.columnWidth, viewW));
    const fitZoom = clampZoom(
      (viewW - pad * 2) / focusWidth,
      MOBILE_ZOOM_MIN,
      1
    );

    zoomRef.current = fitZoom;
    setZoom(fitZoom);
    syncMobileZoomDom(fitZoom);

    requestAnimationFrame(() => {
      scrollFirstChapterIntoView();
      requestAnimationFrame(() => scrollFirstChapterIntoView());
    });

    return true;
  }, [scrollFirstChapterIntoView, syncMobileZoomDom]);

  const clearLongPress = useCallback(() => {
    if (longPressRef.current?.timer) {
      clearTimeout(longPressRef.current.timer);
    }
    longPressRef.current = null;
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const update = () => {
      const mode: LayoutMode = mq.matches ? "mobile" : "desktop";
      setLayoutMode(mode);
      layoutModeRef.current = mode;
    };
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (layoutMode === "mobile") {
      hasMobileFramedRef.current = false;
      panRef.current = { x: 0, y: 0 };
      setPan({ x: 0, y: 0 });
    } else {
      zoomRef.current = 1;
      setZoom(1);
    }
  }, [layoutMode]);

  // Rebuild layout when state changes
  useEffect(() => {
    const sortedChapters = [...state.chapters].sort((a, b) => a.chapter_number - b.chapter_number);
    const { columns: newCols, edges: newEdges } = buildLayout(sortedChapters, state.keyPoints, layoutMode);
    setColumns(newCols);
    setEdges(newEdges);

    // Initialize column physics state — only chapters get drag entries
    const existing = columnsRef.current;
    const newMap = new Map<string, DragColumn>();
    newCols.forEach((col) => {
      const prev = existing.get(col.chapterId);
      if (prev) {
        // Every note sits on the grid unless it is in the hand, so undo, delete and
        // merge put the others back in line too.
        if (!prev.isDragging) {
          prev.x = col.x;
          prev.y = col.y;
          prev.isDragging = false;
          prev.targetRotation = prev.baseRotation;
        }
        newMap.set(col.chapterId, prev);
      } else {
        const baseRot = randomRotation(2);
        newMap.set(col.chapterId, {
          id: col.chapterId,
          x: col.x,
          y: col.y,
          rotation: baseRot,
          baseRotation: baseRot,
          targetRotation: baseRot,
          vx: 0,
          isDragging: false,
        });
      }
    });
    columnsRef.current = newMap;
    setRenderTick((t) => t + 1);
  }, [state.chapters, state.keyPoints, layoutMode]);

  // Physics animation loop
  useEffect(() => {
    let running = true;
    function tick() {
      if (!running) return;
      let needsUpdate = false;
      columnsRef.current.forEach((col) => {
        if (col.isDragging) return;
        const diff = col.targetRotation - col.rotation;
        if (Math.abs(diff) > 0.1) {
          col.rotation += diff * 0.2;
          needsUpdate = true;
        }
      });
      if (needsUpdate) {
        setRenderTick((t) => t + 1);
      }
      rafRef.current = requestAnimationFrame(tick);
    }
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      running = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => { onUnsavedChange?.(state.dirty); }, [state.dirty, onUnsavedChange]);

  // Auto-save. Sends what changed since the last save, in one piece. Something
  // changed while a save is on its way goes out right after it.
  const saveNow = useCallback(async () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    if (savingRef.current || suggestedRef.current) return;
    savingRef.current = true;
    setSaveError(null);
    try {
      for (;;) {
        const now = boardOf(stateRef.current);
        const changes = boardChanges(savedRef.current, now);
        if (changes) {
          setSaveStatus("saving");
          const res = await fetch(`/api/project/${projectId}/board`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(changes),
          });
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            throw Object.assign(new Error(body.error || "Your change wasn't saved. Try again."), { code: body.code });
          }
          savedRef.current = now;
          onSavedRef.current?.(now);
          if (changes.add_chapters.length || changes.add_points.length || changes.delete_chapters.length || changes.delete_points.length) void loadDeleted();
        }
        if (stateRef.current.chapters === now.chapters && stateRef.current.keyPoints === now.keyPoints) {
          dispatch({ type: "MARK_CLEAN" });
          setSaveStatus(changes ? "saved" : "idle");
          return;
        }
      }
    } catch (err) {
      const e = err as Error & { code?: string };
      // A dropped connection says "Failed to fetch"; the author needs the plain version.
      setSaveError({ text: e instanceof TypeError ? "Your change wasn't saved. Check your connection and try again." : e.message, reload: e.code === "outline_changed" });
      setSaveStatus("error");
    } finally {
      savingRef.current = false;
    }
  }, [projectId, dispatch, loadDeleted]);

  useEffect(() => {
    if (!state.dirty || suggested) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(saveNow, 1000);
    return () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current); };
  }, [state.dirty, state.chapters, state.keyPoints, saveNow, suggested]);

  // Leaving the page inside that second still saves.
  useEffect(() => {
    const flush = () => {
      if (!stateRef.current.dirty || suggestedRef.current) return;
      const changes = boardChanges(savedRef.current, boardOf(stateRef.current));
      if (changes) void fetch(`/api/project/${projectId}/board`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes), keepalive: true }).catch(() => {});
    };
    return flush;
  }, [projectId]);

  useEffect(() => {
    if (saveStatus !== "saved") return;
    const t = setTimeout(() => setSaveStatus("idle"), 2000);
    return () => clearTimeout(t);
  }, [saveStatus]);

  useEffect(() => {
    setUnsavedEdits(suggested ? "Your new points aren't in the outline yet" : state.dirty ? "Your last outline change isn't saved yet" : null);
    return () => setUnsavedEdits(null);
  }, [suggested, state.dirty]);

  const showSuggestion = useCallback((step: number, fit = false) => {
    const s = suggestedRef.current;
    if (!s) return;
    if (layoutModeRef.current === "mobile") {
      const all = [...document.querySelectorAll<HTMLElement>(".ds-outline-list [data-suggested]")].filter((el) => !el.querySelector("[data-suggested]"));
      if (!all.length) return;
      shownRef.current = (shownRef.current + step) % all.length;
      all[shownRef.current].scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    const el = canvasRef.current;
    const cols = columnsListRef.current
      .map((col) => ({ col, at: columnsRef.current.get(col.chapterId), row: col.kpIds.findIndex((id) => s.points.has(id)) }))
      .filter((c) => c.at && (c.row >= 0 || s.chapters.has(c.col.chapterId)))
      .sort((a, b) => a.at!.x - b.at!.x);
    if (!el || !cols.length) return;
    if (fit) {
      const right = Math.max(...columnsListRef.current.map((c) => c.x + c.columnWidth));
      zoomRef.current = Math.min(1, Math.max(0.75, el.clientWidth / (right + 40)));
      setZoom(zoomRef.current);
    }
    shownRef.current = (shownRef.current + step) % cols.length;
    const { col, at, row } = cols[shownRef.current];
    const z = zoomRef.current;
    const bottom = at!.y + CHAPTER_HEIGHT + KP_TOP_OFFSET + (row + 1) * (KP_HEIGHT + KP_GAP) + 40;
    // Middle of the screen, low enough for the new note to clear the bar.
    const next = { x: el.clientWidth / 2 - (at!.x + col.columnWidth / 2) * z, y: Math.min(0, el.clientHeight - 130 - bottom * z) };
    panRef.current = next;
    setPan(next);
  }, []);

  // Open on the first dotted note: in a long book it would otherwise be off screen.
  const openedRef = useRef(false);
  useEffect(() => {
    if (!suggested || openedRef.current || columns.length === 0) return;
    openedRef.current = true;
    requestAnimationFrame(() => showSuggestion(1, true));
  }, [suggested, columns, showSuggestion]);

  async function approve() {
    if (!suggested) return;
    const board = readBoard(state.chapters, suggested);
    setApproving(true);
    setApproveError(null);
    try {
      const res = await fetch("/api/outline/expand", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project_id: projectId, additions: board.additions, chapters: board.chapters }),
      });
      const saved = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(saved)) throw new Error(saved?.error || "Couldn't save. Try again.");
      // The notes turn solid where they are; the auto-save then writes the arrangement.
      savedRef.current = { ...savedRef.current, chapters: [...savedRef.current.chapters, ...saved] };
      dispatch({ type: "ADOPT", chapters: adoptSaved(state.chapters, suggested, saved) });
      suggestedRef.current = null;
      setSuggested(null);
      onProposalSaved?.(board.note);
    } catch (err) {
      setApproveError(err instanceof Error ? err.message : "Couldn't save. Try again.");
    } finally {
      setApproving(false);
    }
  }

  // Find nearest column and compute KP insertion index from drag position
  const findNearestColumn = useCallback((canvasX: number, canvasY: number): { chapterId: string; insertIndex: number } | null => {
    let bestDist = Infinity;
    let bestColLayout: ColumnLayout | null = null;
    let bestColState: DragColumn | null = null;

    for (const col of columns) {
      const colState = columnsRef.current.get(col.chapterId);
      if (!colState) continue;
      // The foreword is written without key points, so a new one would be lost there.
      const dragged = kpDragRef.current?.kpId;
      if (dragged && suggestedRef.current?.points.has(dragged) && stateRef.current.chapters.find((c) => c.id === col.chapterId)?.chapter_number === 0) continue;

      if (layoutModeRef.current === "mobile") {
        const colCenterY = colState.y + col.columnHeight / 2;
        const dist = Math.abs(canvasY - colCenterY);
        if (dist < bestDist) {
          bestDist = dist;
          bestColLayout = col;
          bestColState = colState;
        }
      } else {
        const colCenterX = colState.x + CHAPTER_WIDTH / 2;
        const dist = Math.abs(canvasX - colCenterX);
        if (dist < bestDist) {
          bestDist = dist;
          bestColLayout = col;
          bestColState = colState;
        }
      }
    }

    if (!bestColLayout || !bestColState) return null;

    if (bestColLayout.kpOrientation === "horizontal") {
      const kpStartX = bestColState.x + KP_INDENT;
      const relX = canvasX - kpStartX;

      if (relX < 0) {
        return { chapterId: bestColLayout.chapterId, insertIndex: 0 };
      }

      const slotWidth = KP_WIDTH + KP_GAP;
      const idx = Math.round(relX / slotWidth);
      const clamped = Math.min(idx, bestColLayout.kpIds.length);
      return { chapterId: bestColLayout.chapterId, insertIndex: clamped };
    }

    const kpStartY = bestColState.y + CHAPTER_HEIGHT + KP_TOP_OFFSET;
    const relY = canvasY - kpStartY;

    if (relY < 0) {
      return { chapterId: bestColLayout.chapterId, insertIndex: 0 };
    }

    const slotHeight = KP_HEIGHT + KP_GAP;
    const idx = Math.round(relY / slotHeight);
    const clamped = Math.min(idx, bestColLayout.kpIds.length);
    return { chapterId: bestColLayout.chapterId, insertIndex: clamped };
  }, [columns]);

  const lockMobileCanvasTouch = useCallback(() => {
    const el = canvasRef.current;
    if (el) el.style.touchAction = "none";
  }, []);

  const unlockMobileCanvasTouch = useCallback(() => {
    const el = canvasRef.current;
    if (el) el.style.touchAction = "";
  }, []);

  const getLayoutPositionsForOrder = useCallback((orderedIds: string[]) => {
    const chapterMap = new Map(stateRef.current.chapters.map((ch) => [ch.id, ch]));
    const orderedChapters = orderedIds
      .map((id) => chapterMap.get(id))
      .filter((ch): ch is Chapter => Boolean(ch));
    const { columns: layoutCols } = buildLayout(
      orderedChapters,
      stateRef.current.keyPoints,
      layoutModeRef.current,
    );
    return new Map(layoutCols.map((col) => [col.chapterId, { x: col.x, y: col.y }]));
  }, []);

  const getColumnCenterY = useCallback((chapterId: string, col: DragColumn) => {
    const layout = columnsListRef.current.find((c) => c.chapterId === chapterId);
    return col.y + (layout?.columnHeight ?? CHAPTER_HEIGHT) / 2;
  }, []);

  const getSortedChapterIds = useCallback(() => {
    const chapters = stateRef.current.chapters;
    const chapterIds = new Set(chapters.map((ch) => ch.id));
    const sortAxis = layoutModeRef.current === "mobile" ? "y" : "x";

    return [...columnsRef.current.entries()]
      .filter(([id]) => chapterIds.has(id))
      .sort(([idA, a], [idB, b]) => {
        if (sortAxis === "y") {
          return getColumnCenterY(idA, a) - getColumnCenterY(idB, b);
        }
        return a.x - b.x;
      })
      .map(([id]) => id);
  }, [getColumnCenterY]);

  const applyMobileChapterPreview = useCallback((draggedId: string) => {
    const sortedIds = getSortedChapterIds();
    const positions = getLayoutPositionsForOrder(sortedIds);
    for (const [id, pos] of positions) {
      if (id === draggedId) continue;
      const col = columnsRef.current.get(id);
      if (col && !col.isDragging) {
        col.x = pos.x;
        col.y = pos.y;
      }
    }
  }, [getLayoutPositionsForOrder, getSortedChapterIds]);

  const mergeRef = useRef<(sourceId: string, targetId: string) => void>(() => {});
  // Check if a dropped column overlaps another column (chapter-chapter combine).
  const checkDropInteraction = useCallback((sourceId: string, sourceCol: DragColumn): boolean => {
    // Mobile stacks chapters vertically — overlap-based combine blocks reorder drops.
    if (layoutModeRef.current === "mobile") return false;
    // Placing suggestions is about where a chapter goes, never about merging it.
    if (suggestedRef.current) return false;

    for (const [targetId, targetCol] of columnsRef.current) {
      if (targetId === sourceId) continue;

      const overlapX = Math.abs(sourceCol.x - targetCol.x) < CHAPTER_WIDTH * 0.3; // on top of it: a drop in the gap between two is a move
      const overlapY = Math.abs(sourceCol.y - targetCol.y) < CHAPTER_HEIGHT * 0.6;
      if (overlapX && overlapY) {
        mergeRef.current(sourceId, targetId);
        return true;
      }
    }
    return false;
  }, []);

  const beginChapterDrag = useCallback((chapterId: string, clientX: number, clientY: number) => {
    const col = columnsRef.current.get(chapterId);
    if (!col) return;
    const canvas = clientToCanvas(clientX, clientY);
    col.isDragging = true;
    isNoteDraggingRef.current = true;
    setIsNoteDragging(true);
    dragRef.current = {
      noteId: chapterId,
      startX: clientX,
      startY: clientY,
      offsetX: col.x,
      offsetY: col.y,
      canvasStartX: canvas.x,
      canvasStartY: canvas.y,
    };
    setRenderTick((t) => t + 1);
  }, [clientToCanvas]);

  const beginKpDrag = useCallback((
    kpId: string,
    chapterId: string,
    kpIndex: number,
    color: NoteColor,
    clientX: number,
    clientY: number,
  ) => {
    const colState = columnsRef.current.get(chapterId);
    if (!colState) return;

    const colLayout = columnsListRef.current.find((c) => c.chapterId === chapterId);
    const isHorizontal = colLayout?.kpOrientation === "horizontal";

    const kpX = isHorizontal
      ? colState.x + KP_INDENT + kpIndex * (KP_WIDTH + KP_GAP)
      : colState.x + KP_INDENT;
    const kpY = isHorizontal
      ? colState.y + CHAPTER_HEIGHT + KP_TOP_OFFSET
      : colState.y + CHAPTER_HEIGHT + KP_TOP_OFFSET + kpIndex * (KP_HEIGHT + KP_GAP);

    const canvas = clientToCanvas(clientX, clientY);

    kpDragRef.current = {
      kpId,
      fromChapterId: chapterId,
      fromIndex: kpIndex,
      x: kpX,
      y: kpY,
      startX: clientX,
      startY: clientY,
      originX: kpX,
      originY: kpY,
      grabOffsetX: canvas.x - kpX,
      grabOffsetY: canvas.y - kpY,
      color,
    };
    isNoteDraggingRef.current = true;
    setIsNoteDragging(true);
    setRenderTick((t) => t + 1);
  }, [clientToCanvas]);

  const handlePointerMove = useCallback((clientX: number, clientY: number) => {
    if (isPanningRef.current && layoutModeRef.current === "desktop") {
      const dx = clientX - panStartRef.current.x;
      const dy = clientY - panStartRef.current.y;
      const newPan = {
        x: panStartRef.current.panX + dx,
        y: panStartRef.current.panY + dy,
      };
      panRef.current = newPan;
      setPan(newPan);
      return;
    }

    if (kpDragRef.current) {
      const canvas = clientToCanvas(clientX, clientY);
      kpDragRef.current.x = canvas.x - kpDragRef.current.grabOffsetX;
      kpDragRef.current.y = canvas.y - kpDragRef.current.grabOffsetY;

      const kpCenterX = kpDragRef.current.x + KP_WIDTH / 2;
      const kpCenterY = kpDragRef.current.y + KP_HEIGHT / 2;
      const nearest = findNearestColumn(kpCenterX, kpCenterY);
      setNearestColId(nearest?.chapterId ?? null);

      setRenderTick((t) => t + 1);
      return;
    }

    const { noteId, offsetX, offsetY, canvasStartX, canvasStartY } = dragRef.current;
    if (!noteId) return;
    const col = columnsRef.current.get(noteId);
    if (!col) return;

    if (layoutModeRef.current === "mobile") {
      const canvas = clientToCanvas(clientX, clientY);
      col.x = offsetX + (canvas.x - canvasStartX);
      col.y = offsetY + (canvas.y - canvasStartY);
      applyMobileChapterPreview(noteId);
    } else {
      const z = zoomRef.current;
      const dx = (clientX - dragRef.current.startX) / z;
      const dy = (clientY - dragRef.current.startY) / z;
      col.x = offsetX + dx;
      col.y = offsetY + dy;
      col.vx = dx;
      col.targetRotation = Math.max(-15, Math.min(15, dx * 0.3));
    }
    setRenderTick((t) => t + 1);
  }, [clientToCanvas, findNearestColumn, applyMobileChapterPreview]);

  const handlePointerUp = useCallback(() => {
    const chapterDragId = dragRef.current.noteId;
    const kpDragActive = !!kpDragRef.current;
    if (!chapterDragId && !kpDragActive && !isPanningRef.current) return;

    clearLongPress();
    unlockMobileCanvasTouch();
    isNoteDraggingRef.current = false;
    setIsNoteDragging(false);

    if (isPanningRef.current) {
      isPanningRef.current = false;
      return;
    }

    if (kpDragRef.current) {
      const kp = kpDragRef.current;
      const kpCenterX = kp.x + KP_WIDTH / 2;
      const kpCenterY = kp.y + KP_HEIGHT / 2;
      const nearest = findNearestColumn(kpCenterX, kpCenterY);

      if (nearest) {
        if (nearest.chapterId === kp.fromChapterId) {
          let newIndex = nearest.insertIndex;
          if (newIndex > kp.fromIndex) newIndex = Math.max(0, newIndex - 1);
          if (newIndex !== kp.fromIndex) {
            dispatch({
              type: "REORDER_KEY_POINT",
              chapterId: kp.fromChapterId,
              keyPointId: kp.kpId,
              newIndex,
            });
          }
        } else {
          dispatch({
            type: "MOVE_KEY_POINT",
            keyPointId: kp.kpId,
            fromChapterId: kp.fromChapterId,
            toChapterId: nearest.chapterId,
            toIndex: nearest.insertIndex,
          });
        }
      }

      kpDragRef.current = null;
      setNearestColId(null);
      setRenderTick((t) => t + 1);
      return;
    }

    const { noteId } = dragRef.current;
    if (!noteId) return;
    const col = columnsRef.current.get(noteId);
    if (col) {
      col.isDragging = false;
      col.targetRotation = col.baseRotation;

      const combined = checkDropInteraction(noteId, col);
      if (!combined) {
        const sortedIds = getSortedChapterIds();
        const currentOrder = [...stateRef.current.chapters]
          .sort((a, b) => a.chapter_number - b.chapter_number)
          .map((ch) => ch.id);
        const orderChanged = sortedIds.some((id, i) => id !== currentOrder[i]);
        if (orderChanged) {
          const positions = getLayoutPositionsForOrder(sortedIds);
          for (const [id, pos] of positions) {
            const colState = columnsRef.current.get(id);
            if (colState) {
              colState.x = pos.x;
              colState.y = pos.y;
            }
          }
          dispatchRef.current({ type: "REORDER_CHAPTERS", orderedIds: sortedIds });
        } else {
          for (const colLayout of columnsListRef.current) {
            const colState = columnsRef.current.get(colLayout.chapterId);
            if (colState) {
              colState.x = colLayout.x;
              colState.y = colLayout.y;
            }
          }
        }
      } else {
        for (const colLayout of columnsListRef.current) {
          const colState = columnsRef.current.get(colLayout.chapterId);
          if (colState) {
            colState.x = colLayout.x;
            colState.y = colLayout.y;
          }
        }
      }
    }
    dragRef.current.noteId = null;
    setRenderTick((t) => t + 1);
  }, [clearLongPress, dispatch, findNearestColumn, checkDropInteraction, getSortedChapterIds, getLayoutPositionsForOrder, unlockMobileCanvasTouch]);

  const finalizeActiveDrag = useCallback(() => {
    handlePointerUp();
  }, [handlePointerUp]);

  // Column drag handler
  const handleColumnMouseDown = useCallback((e: React.MouseEvent, chapterId: string) => {
    // A touch tap fires compatibility mouse events, so without this a tap on the card
    // body started a phantom drag on a phone. Mobile drags go through the handle's
    // pointer events, which already carry this guard (BMO 2026-09-21).
    if (layoutModeRef.current === "mobile") return;
    if ((e.target as HTMLElement).contentEditable === "true") return;
    e.preventDefault();
    e.stopPropagation();
    beginChapterDrag(chapterId, e.clientX, e.clientY);
  }, [beginChapterDrag]);

  const handleColumnPointerDown = useCallback((e: React.PointerEvent, chapterId: string) => {
    if (layoutModeRef.current !== "mobile") return;
    if (e.pointerType === "mouse") return;

    clearLongPress();
    lockMobileCanvasTouch();
    navigator.vibrate?.(8);
    beginChapterDrag(chapterId, e.clientX, e.clientY);
  }, [beginChapterDrag, clearLongPress, lockMobileCanvasTouch]);

  // KP drag handler — starts independent KP drag
  const handleKpMouseDown = useCallback((
    e: React.MouseEvent,
    kpId: string,
    chapterId: string,
    kpIndex: number,
    color: NoteColor,
  ) => {
    // See handleColumnMouseDown: on mobile the handle's pointer events own dragging.
    if (layoutModeRef.current === "mobile") return;
    if ((e.target as HTMLElement).contentEditable === "true") return;
    e.preventDefault();
    e.stopPropagation();
    beginKpDrag(kpId, chapterId, kpIndex, color, e.clientX, e.clientY);
  }, [beginKpDrag]);

  const handleKpPointerDown = useCallback((
    e: React.PointerEvent,
    kpId: string,
    chapterId: string,
    kpIndex: number,
    color: NoteColor,
  ) => {
    if (layoutModeRef.current !== "mobile") return;
    if (e.pointerType === "mouse") return;

    clearLongPress();
    lockMobileCanvasTouch();
    navigator.vibrate?.(8);
    beginKpDrag(kpId, chapterId, kpIndex, color, e.clientX, e.clientY);
  }, [beginKpDrag, clearLongPress, lockMobileCanvasTouch]);

  const handleDragHandlePointerUp = useCallback(() => {
    finalizeActiveDrag();
  }, [finalizeActiveDrag]);

  useEffect(() => {
    function handlePointerMoveEvent(e: PointerEvent) {
      if (!kpDragRef.current && !dragRef.current.noteId && !isPanningRef.current) return;
      if (kpDragRef.current || dragRef.current.noteId) e.preventDefault();
      handlePointerMove(e.clientX, e.clientY);
    }

    function handlePointerUpEvent() {
      if (kpDragRef.current || dragRef.current.noteId || isPanningRef.current) {
        handlePointerUp();
      }
    }

    function handleTouchMove(e: TouchEvent) {
      if (longPressRef.current && e.touches.length === 1) {
        const touch = e.touches[0];
        lastTouchRef.current = { clientX: touch.clientX, clientY: touch.clientY };
        const dx = touch.clientX - longPressRef.current.startX;
        const dy = touch.clientY - longPressRef.current.startY;
        if (Math.hypot(dx, dy) > LONG_PRESS_CANCEL_PX) {
          clearLongPress();
        }
      }

      if (kpDragRef.current || dragRef.current.noteId) {
        e.preventDefault();
        const touch = e.touches[0];
        if (touch) handlePointerMove(touch.clientX, touch.clientY);
      }
    }

    function handleTouchEnd() {
      if (kpDragRef.current || dragRef.current.noteId) {
        handlePointerUp();
      } else {
        clearLongPress();
      }
    }

    window.addEventListener("pointermove", handlePointerMoveEvent, { passive: false });
    window.addEventListener("pointerup", handlePointerUpEvent, { capture: true });
    window.addEventListener("pointercancel", handlePointerUpEvent, { capture: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: false });
    window.addEventListener("touchend", handleTouchEnd, { capture: true });
    window.addEventListener("touchcancel", handleTouchEnd, { capture: true });
    return () => {
      window.removeEventListener("pointermove", handlePointerMoveEvent);
      window.removeEventListener("pointerup", handlePointerUpEvent, { capture: true });
      window.removeEventListener("pointercancel", handlePointerUpEvent, { capture: true });
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd, { capture: true });
      window.removeEventListener("touchcancel", handleTouchEnd, { capture: true });
    };
  }, [clearLongPress, handlePointerMove, handlePointerUp]);

  const find = (id: string) => state.chapters.find((c) => c.id === id);

  function deleteChapter(id: string) {
    const chapter = find(id);
    if (!chapter) return;
    const dotted = !!suggested?.chapters.has(id);
    const run = () => {
      dispatch({ type: "DELETE_CHAPTER", chapterId: id, keepPoints: dotted });
      setNotice(saidChapterDeleted(chapter, dotted));
    };
    const ask = askDeleteChapter(chapter, state.chapters.filter((c) => c.chapter_number > 0).length, dotted);
    if (ask) setQuestion({ ask, danger: true, yes: run });
    else run();
  }

  function deletePoint(id: string) {
    const point = state.keyPoints.find((k) => k.id === id);
    if (!point) return;
    dispatch({ type: "DELETE_KEY_POINT", keyPointId: id });
    setNotice(saidPointDeleted(point.title));
  }

  function mergeChapters(sourceId: string, targetId: string) {
    const [source, target] = [find(sourceId), find(targetId)];
    if (!source || !target) return;
    setQuestion({ ask: askMergeChapters(source, target), danger: false, yes: () => {
      dispatch({ type: "COMBINE_CHAPTERS", targetId, sourceId });
      setNotice(saidMerged(source, target));
    } });
  }

  useEffect(() => { mergeRef.current = mergeChapters; });

  function mergePoints(sourceId: string, targetId: string) {
    const title = (id: string) => state.keyPoints.find((k) => k.id === id)?.title ?? "";
    setQuestion({ ask: askMergePoints(title(sourceId), title(targetId)), danger: false, yes: () => {
      dispatch({ type: "COMBINE_KEY_POINTS", targetId, sourceId });
      setNotice("The two key points are now one.");
    } });
  }

  const inBook = new Set([...state.chapters.map((c) => c.id), ...state.keyPoints.map((k) => k.id)]);
  const deletedNow = deleted && {
    chapters: deleted.chapters.filter((d) => !inBook.has(d.chapter.id)),
    points: deleted.points.filter((d) => !inBook.has(d.point.id)),
  };

  // Bring a restored note into view: in a long book it can land off screen.
  const [goTo, setGoTo] = useState<string | null>(null);
  useEffect(() => {
    if (!goTo) return;
    const at = columnsRef.current.get(goTo);
    if (!at) return;
    setGoTo(null);
    if (layoutModeRef.current === "mobile") {
      document.querySelector(`.ds-outline-list [data-outline-chapter="${goTo}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    } else if (canvasRef.current) {
      const next = { x: canvasRef.current.clientWidth / 2 - (at.x + CHAPTER_WIDTH / 2) * zoomRef.current, y: 40 - at.y * zoomRef.current };
      panRef.current = next;
      setPan(next);
    }
  }, [goTo, columns]);

  function restoreChapter({ chapter, points }: DeletedChapter) {
    dispatch({ type: "RESTORE_CHAPTER", chapter, points });
    const count = state.chapters.filter((c) => c.chapter_number > 0).length;
    setNotice(saidRestored({ ...chapter, chapter_number: Math.min(chapter.chapter_number, count + 1) }));
    setShowDeleted(false);
    setGoTo(chapter.id);
  }

  function restorePoint({ point, chapter_id }: DeletedPoint) {
    const numbered = [...state.chapters].filter((c) => c.chapter_number > 0).sort((a, b) => a.chapter_number - b.chapter_number);
    const home = numbered.find((c) => c.id === chapter_id) ?? numbered.at(-1);
    if (!home) { setShowDeleted(false); setNotice("Add a chapter first, then restore this key point into it."); return; }
    dispatch({ type: "RESTORE_KEY_POINT", point, chapterId: home.id });
    setNotice(saidPointRestored(point.title, home));
    setShowDeleted(false);
    setGoTo(home.id);
  }

  // Canvas pan on background drag
  const handleCanvasMouseDown = useCallback((e: React.MouseEvent) => {
    if (layoutModeRef.current === "mobile") return;
    if (dragRef.current.noteId) return;
    if (kpDragRef.current) return;
    isPanningRef.current = true;
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: panRef.current.x,
      panY: panRef.current.y,
    };
  }, []);

  // Wheel-to-zoom, anchored to cursor position (desktop only)
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || layoutMode !== "desktop") return;

    function handleWheel(e: WheelEvent) {
      e.preventDefault();
      const rect = el!.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;

      const oldZoom = zoomRef.current;
      const delta = e.deltaY > 0 ? -0.08 : 0.08;
      const newZoom = Math.min(3, Math.max(0.15, oldZoom + delta));
      const scale = newZoom / oldZoom;

      const newPanX = cursorX - scale * (cursorX - panRef.current.x);
      const newPanY = cursorY - scale * (cursorY - panRef.current.y);

      zoomRef.current = newZoom;
      panRef.current = { x: newPanX, y: newPanY };
      setZoom(newZoom);
      setPan({ x: newPanX, y: newPanY });
    }

    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [layoutMode]);

  // Pinch-to-zoom on mobile (single-finger scroll remains native)
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || layoutMode !== "mobile") return;

    function syncMobileZoomDomLocal(newZoom: number) {
      syncMobileZoomDom(newZoom);
    }

    function applyMobileZoom(newZoom: number, viewportX: number, viewportY: number) {
      const oldZoom = zoomRef.current;
      if (Math.abs(newZoom - oldZoom) < 0.002) return;

      const scale = newZoom / oldZoom;
      el!.scrollLeft = viewportX * (scale - 1) + el!.scrollLeft * scale;
      el!.scrollTop = viewportY * (scale - 1) + el!.scrollTop * scale;
      zoomRef.current = newZoom;
      syncMobileZoomDomLocal(newZoom);
    }

    function flushPendingPinch() {
      pinchRafRef.current = 0;
      const pending = pendingPinchRef.current;
      if (!pending) return;
      applyMobileZoom(pending.zoom, pending.viewportX, pending.viewportY);
      pendingPinchRef.current = null;
    }

    function scheduleMobileZoom(newZoom: number, viewportX: number, viewportY: number) {
      pendingPinchRef.current = { zoom: newZoom, viewportX, viewportY };
      if (!pinchRafRef.current) {
        pinchRafRef.current = requestAnimationFrame(flushPendingPinch);
      }
    }

    function handleTouchStart(e: TouchEvent) {
      if (isNoteDraggingRef.current) return;
      if (e.touches.length === 2) {
        pinchRef.current = {
          initialDistance: touchDistance(e.touches[0], e.touches[1]),
          initialZoom: zoomRef.current,
        };
      }
    }

    function handleTouchMove(e: TouchEvent) {
      if (!pinchRef.current || e.touches.length < 2) return;
      e.preventDefault();

      const distance = touchDistance(e.touches[0], e.touches[1]);
      const newZoom = clampZoom(
        pinchRef.current.initialZoom * (distance / pinchRef.current.initialDistance),
        MOBILE_ZOOM_MIN,
        MOBILE_ZOOM_MAX
      );

      const rect = el!.getBoundingClientRect();
      const viewportX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
      const viewportY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;

      scheduleMobileZoom(newZoom, viewportX, viewportY);
    }

    function handleTouchEnd(e: TouchEvent) {
      if (e.touches.length < 2) {
        if (pinchRafRef.current) {
          cancelAnimationFrame(pinchRafRef.current);
          flushPendingPinch();
        }
        pinchRef.current = null;
        setZoom(zoomRef.current);
      }
    }

    el.addEventListener("touchstart", handleTouchStart, { passive: true });
    el.addEventListener("touchmove", handleTouchMove, { passive: false });
    el.addEventListener("touchend", handleTouchEnd);
    el.addEventListener("touchcancel", handleTouchEnd);

    return () => {
      if (pinchRafRef.current) cancelAnimationFrame(pinchRafRef.current);
      el.removeEventListener("touchstart", handleTouchStart);
      el.removeEventListener("touchmove", handleTouchMove);
      el.removeEventListener("touchend", handleTouchEnd);
      el.removeEventListener("touchcancel", handleTouchEnd);
    };
  }, [layoutMode, syncMobileZoomDom]);

  const contentBounds = useMemo(() => {
    if (columns.length === 0) {
      return { x: 0, y: 0, width: 400, height: 400 };
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = 0;
    let maxY = 0;

    for (const col of columns) {
      const dragCol = columnsRef.current.get(col.chapterId);
      const x = dragCol?.x ?? col.x;
      const y = dragCol?.y ?? col.y;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + col.columnWidth);
      maxY = Math.max(maxY, y + col.columnHeight);
    }

    return {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    };
  }, [columns, layoutMode]);

  const canvasBounds = useMemo(() => {
    const edgePad = layoutMode === "mobile" ? MOBILE_FRAME_PADDING : 80;
    return {
      width: contentBounds.width + edgePad * 2,
      height: contentBounds.height + edgePad * 2,
    };
  }, [contentBounds, layoutMode]);

  useEffect(() => {
    canvasBoundsRef.current = { width: canvasBounds.width, height: canvasBounds.height };
  }, [canvasBounds]);

  // Frame mobile viewport when canvas gets real dimensions (tab visible, layout settled)
  useEffect(() => {
    if (layoutMode !== "mobile") return;

    const el = canvasRef.current;
    if (!el) return;

    let frameTimer: ReturnType<typeof setTimeout> | null = null;

    const tryFrame = () => {
      if (hasMobileFramedRef.current || columnsListRef.current.length === 0) return;
      if (frameMobileViewport()) {
        hasMobileFramedRef.current = true;
      }
    };

    const observer = new ResizeObserver(() => {
      if (frameTimer) clearTimeout(frameTimer);
      frameTimer = setTimeout(tryFrame, 50);
    });

    observer.observe(el);
    requestAnimationFrame(() => requestAnimationFrame(tryFrame));
    frameTimer = setTimeout(tryFrame, 150);

    return () => {
      observer.disconnect();
      if (frameTimer) clearTimeout(frameTimer);
    };
  }, [layoutMode, columns, frameMobileViewport]);

  const scaledCanvasBounds = useMemo(() => ({
    width: canvasBounds.width * zoom,
    height: canvasBounds.height * zoom,
  }), [canvasBounds, zoom]);

  const gridBackgroundStyle = {
    backgroundImage: `
      linear-gradient(rgba(0,0,0,0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgba(0,0,0,0.04) 1px, transparent 1px)
    `,
    backgroundSize: "40px 40px",
  } as const;

  // Compute edge path between chapter columns
  function getEdgePath(edge: EdgeDef): string {
    const sourceCol = columnsRef.current.get(edge.sourceId);
    const targetCol = columnsRef.current.get(edge.targetId);
    if (!sourceCol || !targetCol) return "";

    const sx = sourceCol.x + CHAPTER_WIDTH / 2;
    const sy = sourceCol.y + CHAPTER_HEIGHT / 2;
    const tx = targetCol.x + CHAPTER_WIDTH / 2;
    const ty = targetCol.y + CHAPTER_HEIGHT / 2;

    const mx = (sx + tx) / 2;
    const my = (sy + ty) / 2;
    const cx = mx;
    const cy = my - 40;

    return `M ${sx} ${sy} Q ${cx} ${cy} ${tx} ${ty}`;
  }

  const handleAddChapter = useCallback((color: NoteColor) => {
    dispatch({ type: "ADD_CHAPTER" });
  }, [dispatch]);

  // Current KP drag state for rendering
  const kpDrag = kpDragRef.current;

  const isMobileLayout = layoutMode === "mobile";

  const boardLayers = (
    <>
      {/* SVG edges layer */}
      <svg
        ref={svgRef}
        style={{
          position: isMobileLayout ? "relative" : "absolute",
          top: isMobileLayout ? undefined : 0,
          left: isMobileLayout ? undefined : 0,
          width: isMobileLayout ? canvasBounds.width : "100%",
          height: isMobileLayout ? canvasBounds.height : "100%",
          pointerEvents: "none",
          zIndex: 1,
        }}
      >
        <g
          filter="url(#marker-wobble)"
          transform={isMobileLayout ? undefined : `translate(${pan.x}, ${pan.y}) scale(${zoom})`}
        >
          {edges.map((edge) => {
            const path = getEdgePath(edge);
            if (!path) return null;
            return (
              <path
                key={edge.id}
                d={path}
                fill="none"
                stroke="rgba(0,0,0,0.12)"
                strokeWidth={4}
                opacity={0.3}
                strokeLinecap="round"
              />
            );
          })}
        </g>
      </svg>

      {/* Column layer */}
      <div
        style={{
          position: isMobileLayout ? "relative" : "absolute",
          top: isMobileLayout ? undefined : 0,
          left: isMobileLayout ? undefined : 0,
          width: isMobileLayout ? canvasBounds.width : "100%",
          height: isMobileLayout ? canvasBounds.height : "100%",
          minWidth: isMobileLayout ? canvasBounds.width : undefined,
          minHeight: isMobileLayout ? canvasBounds.height : undefined,
          zIndex: 2,
          transform: isMobileLayout ? undefined : `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "0 0",
        }}
      >
        {columns.map((col) => {
          const dragCol = columnsRef.current.get(col.chapterId);
          if (!dragCol) return null;

          const chapter = state.chapters.find((ch) => ch.id === col.chapterId);
          if (!chapter) return null;

          const scale = dragCol.isDragging ? 1.03 : 1;
          const isDropTarget = nearestColId === col.chapterId && kpDrag !== null;

          const colX = dragCol.x;
          const colY = dragCol.y;
          const isColumnDragging = dragCol.isDragging;

          return (
            <div
              key={col.chapterId}
              data-outline-chapter={col.chapterId}
              onMouseDown={(e) => handleColumnMouseDown(e, col.chapterId)}
              className={isColumnDragging ? "ds-outline-note--dragging" : undefined}
              style={{
                position: "absolute",
                left: colX,
                top: colY,
                width: col.columnWidth,
                transform: isMobileLayout
                  ? isColumnDragging ? "scale(1.02)" : undefined
                  : `rotate(${dragCol.rotation}deg) scale(${scale})`,
                zIndex: isColumnDragging ? 100 : 10,
                transition: isColumnDragging
                  ? "none"
                  : isMobileLayout
                    ? "left 0.28s ease-out, top 0.28s ease-out, transform 0.28s ease-out"
                    : "transform 0.3s ease-out",
              }}
            >
              {/* Column background — subtle grouping indicator */}
              <div
                style={{
                  position: "absolute",
                  top: -8,
                  left: -10,
                  right: -10,
                  bottom: -8,
                  background: isDropTarget ? getHighlightBg(col.color) : getColumnBg(col.color),
                  border: isDropTarget
                    ? `2.5px dashed ${getHighlightBorder(col.color)}`
                    : `1.5px dashed ${getBorderColor(col.color)}`,
                  borderRadius: 10,
                  pointerEvents: "none",
                  opacity: col.kpIds.length > 0 || isDropTarget ? 1 : 0,
                  transition: "background 0.15s, border 0.15s, opacity 0.15s",
                }}
              />

              {/* Chapter header card */}
              <ChapterNote
                chapter={chapter}
                color={col.color}
                rotation={dragCol.rotation}
                isDragging={dragCol.isDragging}
                keyPointCount={col.kpIds.length}
                suggested={suggested?.chapters.has(col.chapterId)}
                isMobile={isMobileLayout}
                onDragHandlePointerDown={(e) => handleColumnPointerDown(e, col.chapterId)}
                onDragHandlePointerUp={handleDragHandlePointerUp}
                onEdit={(field, value) => dispatch({ type: "EDIT_CHAPTER", chapterId: chapter.id, field, value })}
                onDelete={() => deleteChapter(chapter.id)}
                onAddKeyPoint={() => dispatch({ type: "ADD_KEY_POINT", chapterId: chapter.id })}
              />

              {/* Key points — vertical stack on desktop, horizontal row on mobile */}
              <div
                style={{
                  marginTop: KP_TOP_OFFSET,
                  marginLeft: KP_INDENT,
                  display: "flex",
                  flexDirection: col.kpOrientation === "horizontal" ? "row" : "column",
                  gap: KP_GAP,
                  flexWrap: col.kpOrientation === "horizontal" ? "nowrap" : undefined,
                }}
              >
                {col.kpIds.map((kpId, kpIndex) => {
                  const kp = state.keyPoints.find((k) => k.id === kpId);
                  if (!kp) return null;

                  // Hide KP from its slot while it's being dragged
                  const isBeingDragged = kpDrag?.kpId === kpId;

                  return (
                    <div
                      key={kpId}
                      data-outline-kp={kpId}
                      onMouseDown={(e) => handleKpMouseDown(e, kpId, col.chapterId, kpIndex, col.color)}
                      style={{
                        opacity: isBeingDragged ? 0.25 : 1,
                        transition: "opacity 0.15s",
                        flex: "0 0 auto",
                      }}
                    >
                      <KeyPointNote
                        keyPoint={kp}
                        color={col.color}
                        rotation={0}
                        isDragging={isBeingDragged}
                        suggested={suggested?.points.has(kpId)}
                        isMobile={isMobileLayout}
                        onDragHandlePointerDown={(e) => handleKpPointerDown(e, kpId, col.chapterId, kpIndex, col.color)}
                        onDragHandlePointerUp={handleDragHandlePointerUp}
                        onEdit={(field, value) => dispatch({ type: "EDIT_KEY_POINT", keyPointId: kp.id, field, value })}
                        onDelete={() => deletePoint(kp.id)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* Ghost KP — floating card while dragging */}
        {kpDrag && (() => {
          const kp = state.keyPoints.find((k) => k.id === kpDrag.kpId);
          if (!kp) return null;
          return (
            <div
              style={{
                position: "absolute",
                left: kpDrag.x,
                top: kpDrag.y,
                zIndex: 100,
                pointerEvents: "none",
                transform: "rotate(-2deg) scale(1.05)",
                opacity: 0.9,
              }}
            >
              <KeyPointNote
                keyPoint={kp}
                color={kpDrag.color}
                rotation={-2}
                isDragging={true}
                suggested={suggested?.points.has(kpDrag.kpId)}
                onEdit={() => {}}
                onDelete={() => {}}
              />
            </div>
          );
        })()}
      </div>
    </>
  );

  const board = suggested ? readBoard(state.chapters, suggested) : null;
  const toolbar = board && suggested ? (
    <SuggestionBar
      points={board.points}
      newChapters={board.chapters.length}
      written={writtenTakingPoints(state.chapters, suggested)}
      held={board.held}
      saving={approving}
      error={approveError}
      canUndo={canUndo}
      onUndo={undo}
      onShowNext={() => showSuggestion(1)}
      onCancel={() => onProposalCancelled?.()}
      onApprove={approve}
    />
  ) : (
    <EditorToolbar
      onUndo={undo}
      onRedo={redo}
      canUndo={canUndo}
      canRedo={canRedo}
      onAddChapter={handleAddChapter}
      saveStatus={saveStatus}
      isDirty={state.dirty}
      onContinue={onContinue}
      hasChapters={state.chapters.length > 0}
      deletedCount={deletedNow ? deletedNow.chapters.length + deletedNow.points.length : 0}
      onShowDeleted={() => { setShowDeleted(true); if (!deleted) void loadDeleted(); }}
    />
  );

  const overlays = (
    <>
      {saveError ? (
        <BoardNotice error text={saveError.text} actions={saveError.reload ? [{ label: "Reload", run: () => { setUnsavedEdits(null); window.location.reload(); } }] : [{ label: "Try again", run: () => void saveNow() }]} />
      ) : notice && (
        <BoardNotice text={notice} raised={!!suggested} actions={canUndo ? [{ label: "Undo", run: undo }] : []} />
      )}
      {question && (
        <AskDialog ask={question.ask} danger={question.danger} onCancel={() => setQuestion(null)} onConfirm={() => { setQuestion(null); question.yes(); }} />
      )}
      {showDeleted && (
        <DeletedPanel items={deletedNow} error={deletedError} live={state.chapters} onRestoreChapter={restoreChapter} onRestorePoint={restorePoint} onRetry={() => void loadDeleted()} onClose={() => setShowDeleted(false)} />
      )}
    </>
  );

  // Phones get a plain list instead of the canvas (Kyle's pick, 2026-09-29).
  if (isMobileLayout) {
    return (
      <div className="ds-outline-listwrap">
        <OutlineListView chapters={state.chapters} keyPoints={state.keyPoints} dispatch={dispatch} suggested={suggested} onDeleteChapter={deleteChapter} onDeletePoint={deletePoint} onMergeChapters={mergeChapters} onMergePoints={mergePoints} />
        {toolbar}
        {overlays}
      </div>
    );
  }

  return (
    <div
      ref={canvasRef}
      className={isMobileLayout ? "ds-outline-canvas ds-outline-canvas--mobile" : "ds-outline-canvas"}
      onMouseDown={handleCanvasMouseDown}
      style={{
        position: "relative",
        width: "100%",
        height: isMobileLayout ? undefined : "calc(100vh - 160px)",
        overflow: isMobileLayout ? "auto" : "hidden",
        // Phone: room for the compact toolbar parked above the step nav, so the last
        // card can scroll clear of both bars (Kyle 2026-09-21).
        paddingBottom: isMobileLayout ? 72 : undefined,
        WebkitOverflowScrolling: isMobileLayout ? "touch" : undefined,
        touchAction: isMobileLayout ? (isNoteDragging ? "none" : "pan-x pan-y") : undefined,
        background: "#f4f1ea",
        backgroundImage: isMobileLayout
          ? undefined
          : `
          linear-gradient(rgba(0,0,0,0.04) 1px, transparent 1px),
          linear-gradient(90deg, rgba(0,0,0,0.04) 1px, transparent 1px)
        `,
        backgroundSize: isMobileLayout ? undefined : `${40 * zoom}px ${40 * zoom}px`,
        backgroundPosition: isMobileLayout ? undefined : `${pan.x}px ${pan.y}px`,
        borderRadius: "0 0 12px 12px",
        cursor: isMobileLayout ? "default" : (isPanningRef.current ? "grabbing" : "grab"),
      }}
    >
      {/* SVG Filters */}
      <svg style={{ position: "absolute", width: 0, height: 0 }}>
        <defs>
          <filter id="paper-texture" x="0%" y="0%" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="5" result="noise" />
            <feDiffuseLighting in="noise" lightingColor="white" surfaceScale="1.5" result="light">
              <feDistantLight azimuth="45" elevation="55" />
            </feDiffuseLighting>
            <feComposite in="SourceGraphic" in2="light" operator="arithmetic" k1="0" k2="1" k3="0.1" k4="0" />
          </filter>
          <filter id="marker-wobble">
            <feTurbulence type="turbulence" baseFrequency="0.02" numOctaves="3" result="noise" seed="2" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="3" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          <filter id="rough-edge" x="-2%" y="-2%" width="104%" height="104%">
            <feTurbulence type="turbulence" baseFrequency="0.03" numOctaves="4" result="noise" seed="1" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="2" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>

      {isMobileLayout ? (
        <div
          ref={mobileSpacerRef}
          style={{
            width: scaledCanvasBounds.width,
            height: scaledCanvasBounds.height,
            position: "relative",
          }}
        >
          <div
            ref={mobileScaleRef}
            style={{
              width: canvasBounds.width,
              height: canvasBounds.height,
              transform: `scale(${zoom})`,
              transformOrigin: "0 0",
              position: "relative",
              background: "#f4f1ea",
              ...gridBackgroundStyle,
              willChange: "transform",
            }}
          >
            {boardLayers}
          </div>
        </div>
      ) : (
        boardLayers
      )}
      {state.chapters.length === 0 && !state.dirty && (
        <p style={{ position: "absolute", inset: "40% 0 auto", textAlign: "center", fontSize: 15, color: "#6b6459", pointerEvents: "none" }}>No chapters here. Add one with a + button below, or open Deleted to bring one back.</p>
      )}

      {/* Toolbar */}
      {toolbar}
      {overlays}
    </div>
  );
}

export default function OutlineEditor(props: OutlineEditorProps) {
  return <OutlineEditorInner {...props} />;
}
