import { useCallback, useEffect, useRef, useState } from "react";
import { readPref, writePref, zoomAround } from "./util";
import { sideOf, type Side } from "./layout";
import { ApiError, leaving } from "../api";

/** The latest value of each pref, in case localStorage is unavailable. */
const prefs = new Map<string, unknown>();

/** State that persists in this browser's localStorage, shared by every component using the same key. */
export function usePref<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => (prefs.has(key) ? prefs.get(key) : readPref(key, fallback)) as T);
  useEffect(() => {
    const changed = (e: Event) => setValue((e as CustomEvent<T>).detail);
    window.addEventListener(`pref:${key}`, changed);
    return () => window.removeEventListener(`pref:${key}`, changed);
  }, [key]);
  const set = useCallback(
    (v: T | ((prev: T) => T)) => {
      const prev = (prefs.has(key) ? prefs.get(key) : readPref(key, fallback)) as T;
      const next = typeof v === "function" ? (v as (p: T) => T)(prev) : v;
      prefs.set(key, next);
      writePref(key, next);
      // Tell the other components using this pref (e.g. the top bar's ☰ and the DM screen).
      window.dispatchEvent(new CustomEvent(`pref:${key}`, { detail: next }));
    },
    [key],
  );
  return [value, set] as const;
}

/** Load async data; `reload` re-runs the loader. Errors surface via `error`. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    load().then(
      (d) => live && setData(d),
      (e: Error) => live && setError(e),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  // Another device's changes arrived (sync/runner.ts): show them.
  useEffect(() => {
    window.addEventListener("questodian:synced", reload);
    return () => window.removeEventListener("questodian:synced", reload);
  }, [reload]);
  return { data, setData, error, reload };
}

export function useDebounced<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return useCallback(
    (...args: A) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => fnRef.current(...args), ms);
    },
    [ms],
  );
}

export type SaveStatus = "" | "Saving…" | "Saved" | "Save failed";

/** The top-level fields of `draft` that differ from `saved`, with its `id` (a save merges them
 *  into the stored record: crates/core/src/repo.rs `update`). Everything, if nothing was saved. */
export function changesFrom<T>(saved: T | null, draft: T): T {
  if (!saved || typeof draft !== "object" || draft === null) return draft;
  const before = saved as Record<string, unknown>;
  const after = draft as Record<string, unknown>;
  const changed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(after)) {
    if (key === "updated" || key === "created") continue;
    if (key === "id" || JSON.stringify(value) !== JSON.stringify(before[key])) changed[key] = value;
  }
  return changed as T;
}

/** Every open draft's save, to run when the page is hidden or closed (see below). */
const openDrafts = new Set<() => Promise<boolean>>();
/** Whether a failed save could work later: it didn't get through, or the server was busy. */
export const worthRetrying = (e: unknown) =>
  !(e instanceof ApiError) || e.status >= 500 || e.status === 408 || e.status === 429;
/** How long to wait before trying a failed save again: longer each time, up to a minute. */
const RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

// Edits waiting out the pause before saving are saved at once when the page is hidden or closed
// (switching app, closing the tab), with requests the browser finishes after the page has gone.
/** Save every open draft now; whether everything is saved. */
export const saveOpenDrafts = async () =>
  (await Promise.allSettled([...openDrafts].map((save) => save()))).every((r) => r.status === "fulfilled" && r.value);

if (typeof window !== "undefined") {
  const saveAll = () => {
    leaving.now = true;
    void saveOpenDrafts().finally(() => {
      leaving.now = false;
    });
  };
  window.addEventListener("pagehide", saveAll);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && saveAll());
}

/**
 * An editable copy of a server record that saves itself.
 *
 * `edit(fn)` applies a mutation to a deep copy and schedules a debounced save;
 * `flush()` saves now and waits for any save on its way (call it before server actions or
 * navigation), and says whether everything is saved; pending edits are also saved on unmount and
 * when the page is hidden or closed. Saves run one at a time. A save that didn't get through (no
 * connection, the server busy) stays pending and is tried again, later each time, while the page
 * is open; one the server refused (the record gone, a bad value) isn't.
 */
export function useDraft<T>(
  initial: T | null,
  save: (doc: T) => Promise<unknown>,
  { delay = 600, onError }: { delay?: number; onError?: (e: Error) => void } = {},
) {
  const [doc, setDocState] = useState<T | null>(initial);
  const [status, setStatus] = useState<SaveStatus>("");
  const docRef = useRef(doc);
  /** The record as the server last had it (loaded or saved): a save sends only the fields that
   *  differ from it, so a field changed meanwhile by something else (a rest from the DM screen,
   *  another device's change by sync) isn't put back. Fields both changed: this edit wins. */
  const savedRef = useRef<T | null>(initial);
  /** Edits not saved yet (including ones whose save failed). */
  const pending = useRef(false);
  /** A save is on its way: a copy read before it would undo it. */
  const saving = useRef(false);
  /** The save on its way, to wait for before the next. */
  const inFlight = useRef<Promise<void> | null>(null);
  const failures = useRef(0);
  /** Counts `discard()`s, so a save that fails after one isn't kept for later. */
  const discards = useRef(0);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saveRef = useRef(save);
  saveRef.current = save;
  const errRef = useRef(onError);
  errRef.current = onError;

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    // One at a time: wait for the save on its way, then save what's changed since.
    while (inFlight.current) await inFlight.current;
    if (!pending.current || !docRef.current) return true;
    pending.current = false;
    saving.current = true;
    const sending = docRef.current as T;
    const round = discards.current;
    let ok = true;
    const run = (async () => {
      try {
        await saveRef.current(changesFrom(savedRef.current, sending));
        savedRef.current = sending;
        failures.current = 0;
        if (!pending.current) setStatus("Saved");
      } catch (e) {
        ok = false;
        // Dropped meanwhile (the record is being deleted): nothing to keep.
        if (round !== discards.current) return;
        setStatus("Save failed");
        errRef.current?.(e as Error);
        // Not saved: the edits stay pending (so a fresh copy can't replace them) and go again later,
        // if trying again could help and the page is still open.
        if (!mounted.current || !worthRetrying(e)) return;
        pending.current = true;
        const wait = RETRY_MS[Math.min(failures.current, RETRY_MS.length - 1)];
        failures.current += 1;
        timer.current = setTimeout(() => void flush(), wait);
      } finally {
        saving.current = false;
      }
    })();
    inFlight.current = run;
    try {
      await run;
    } finally {
      inFlight.current = null;
    }
    return ok && !pending.current;
  }, []);

  useEffect(() => {
    openDrafts.add(flush);
    return () => void openDrafts.delete(flush);
  }, [flush]);

  /** Replace the draft without saving (e.g. with a fresh copy from the server). */
  const setDoc = useCallback((next: T | null) => {
    docRef.current = next;
    savedRef.current = next;
    setDocState(next);
  }, []);

  // A fresh copy from the page (another device's changes arrived by sync, say) replaces the draft,
  // unless the draft has edits not saved yet, or being saved (they're the later change), or the
  // copy is older than the draft (read before its last save).
  const base = useRef(initial);
  useEffect(() => {
    if (initial === base.current) return;
    base.current = initial;
    const updated = (d: T | null) => (d as { updated?: string } | null)?.updated ?? "";
    if (pending.current || saving.current || updated(initial) < updated(docRef.current)) return;
    setDoc(initial);
  }, [initial, setDoc]);

  const edit = useCallback(
    (fn: (draft: T) => void) => {
      if (!docRef.current) return;
      const next = structuredClone(docRef.current);
      fn(next);
      docRef.current = next;
      setDocState(next);
      pending.current = true;
      setStatus("Saving…");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), delay);
    },
    [delay, flush],
  );

  /** Drop any unsaved edits (e.g. right before deleting the record). */
  const discard = useCallback(() => {
    clearTimeout(timer.current);
    pending.current = false;
    discards.current += 1;
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void flush();
    };
  }, [flush]);

  return { doc, setDoc, edit, flush, discard, status };
}

/**
 * Drag things into a new order: the DM screen's tabs, a page's panels. Each item carries
 * `data-reorder={id}`; `start(id, e)` from its (or its handle's) pointerdown. Past a few pixels it's
 * a drag, and the click that ends it is swallowed. Pointer events rather than HTML drag and drop,
 * which some browsers won't start from a button and desktop webviews can take over.
 *
 * With `lane` (items of one size in a row, like tabs), `onMove(id, target)` runs live as the
 * pointer comes over each item; the pointer only counts across, and near either end the lane
 * scrolls along. Without it (items of mixed sizes, which reflow as they move), `over` names the
 * item under the pointer and `onMove` runs once, on release. Escape cancels; with a lane, the
 * live moves are undone by `onCancel`. Without one, `side` is the side of that item the pointer
 * is on, for dropping beside it or above or below it (lib/layout.ts).
 */
export function useDragReorder(
  onMove: (id: string, target: string, side: Side) => void,
  { lane, onCancel }: { lane?: { current: HTMLElement | null }; onCancel?: () => void } = {},
) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; side: Side } | null>(null);
  const press = useRef<{ id: string; x: number; y: number; moved: boolean; over: string; side: Side; cancelled?: boolean } | null>(null);
  const moveRef = useRef(onMove);
  moveRef.current = onMove;
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const p = press.current;
      if (!p || p.cancelled) return;
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
      if (!p.moved) {
        p.moved = true;
        setDragging(p.id);
      }
      let { clientX: x, clientY: y } = e;
      const row = lane?.current;
      if (row) {
        const box = row.getBoundingClientRect();
        if (x < box.left + 16) row.scrollLeft -= 12;
        else if (x > box.right - 16) row.scrollLeft += 12;
        x = Math.min(box.right - 2, Math.max(box.left + 2, x));
        y = box.top + box.height / 2;
      }
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-reorder]");
      const under = el?.dataset.reorder ?? "";
      const side = el && !row ? sideOf(el.getBoundingClientRect(), x, y) : "right";
      if (under === p.over && side === p.side) return;
      p.over = under;
      p.side = side;
      if (!row) setOver(under && under !== p.id ? { id: under, side } : null);
      else if (under && under !== p.id) moveRef.current(p.id, under, side);
    };
    const onUp = (e: PointerEvent) => {
      const p = press.current;
      press.current = null;
      if (!p?.moved) return;
      setDragging(null);
      setOver(null);
      if (!p.cancelled && !lane?.current && e.type === "pointerup" && p.over && p.over !== p.id) moveRef.current(p.id, p.over, p.side);
      // The release would also click what's under it; swallow that one click.
      const swallow = (e: MouseEvent) => { e.stopPropagation(); e.preventDefault(); };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    };
    const onKey = (e: KeyboardEvent) => {
      const p = press.current;
      if (e.key !== "Escape" || !p?.moved || p.cancelled) return;
      // Stay pressed until release, so that release's click is still swallowed.
      p.cancelled = true;
      setDragging(null);
      setOver(null);
      if (lane?.current) cancelRef.current?.();
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
    };
  }, [lane]);

  const start = useCallback((id: string, e: { button: number; clientX: number; clientY: number }) => {
    if (e.button === 0) press.current = { id, x: e.clientX, y: e.clientY, moved: false, over: id, side: "right" };
  }, []);
  return { dragging, over, start };
}

/**
 * Wheel to zoom around the cursor and drag to pan, for anything drawn with
 * `translate(x, y) scale(zoom)`: handout images and maps. Put `wheelRef` on the element: its wheel
 * zooms and doesn't also scroll the page (React's own wheel handler can't stop that). `start`
 * begins a pan from a pointerdown, `move` follows it (false when not panning), `end` stops it.
 */
export function usePanZoom<V extends { zoom: number; x: number; y: number }>(view: V, onView: ((v: V) => void) | undefined, limits: [number, number]) {
  const from = useRef<{ x: number; y: number } | null>(null);
  const latest = useRef({ view, onView, limits });
  latest.current = { view, onView, limits };
  const attached = useRef<{ el: HTMLElement; fn: (e: WheelEvent) => void } | null>(null);
  const wheelRef = useCallback((el: HTMLElement | null) => {
    if (attached.current) attached.current.el.removeEventListener("wheel", attached.current.fn);
    attached.current = null;
    if (!el) return;
    const fn = (e: WheelEvent) => {
      const { view, onView, limits } = latest.current;
      if (!onView) return;
      e.preventDefault();
      onView(zoomAround(view, e, el.getBoundingClientRect(), limits));
    };
    el.addEventListener("wheel", fn, { passive: false });
    attached.current = { el, fn };
  }, []);
  return {
    wheelRef,
    start: (e: { clientX: number; clientY: number }) => { from.current = { x: e.clientX - view.x, y: e.clientY - view.y }; },
    move: (e: { clientX: number; clientY: number }) => {
      if (!from.current) return false;
      onView?.({ ...view, x: e.clientX - from.current.x, y: e.clientY - from.current.y });
      return true;
    },
    end: () => { from.current = null; },
  };
}
