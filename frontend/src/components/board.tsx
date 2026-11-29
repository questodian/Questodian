// A page of panels in rows that fill the page (lib/layout.ts): drag a panel beside another or
// into a row of its own, drag the gap between two to share the row's width differently,
// collapse or hide one. The layout is kept per page on this device.

import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useDragReorder, usePref } from "../lib/hooks";
import { current, EMPTY, evenOut, moveTo, nextTo, nudge, resize, type Layout, type Row, type Side, type Width } from "../lib/layout";
import { Splitter } from "./splitter";

export type { Width };

export interface BoardItem {
  id: string;
  /** Shown in Arrange mode and in the Hidden bar. */
  title: string;
  /** Its width at first, for laying the page out before it's arranged. */
  width?: Width;
  node: ReactNode;
}

/** Where each panel is on the screen: whether it ends its line (so has no divider), and whether
 *  it's on its row's first or last line (where a bar shows a drop above or below the row). */
type Lines = Record<string, { ends: boolean; first: boolean; last: boolean }>;

export function Board({ id, items }: { id: string; items: BoardItem[] }) {
  const [stored, setLayout] = usePref<Layout>(`layout.${id}`, EMPTY);
  const [arranging, setArranging] = useState(false);
  /** Panels with nothing to show (a warnings panel with no warnings): they take no room. */
  const [blank, setBlank] = useState<ReadonlySet<string>>(new Set());
  const byId = new Map(items.map((i) => [i.id, i]));
  const width = (x: string) => byId.get(x)?.width;
  const layout = current(stored, items.map((i) => i.id), width);
  // Panels that aren't seen are skipped by the buttons and dividers.
  const away = new Set([...layout.hidden, ...blank]);

  const change = (fn: (l: Layout) => Layout) => setLayout((prev) => fn(current(prev, items.map((i) => i.id), width)));
  const rows = (fn: (rows: Row[]) => Row[]) => change((l) => ({ ...l, rows: fn(l.rows) }));
  const toggle = (list: "hidden" | "collapsed", x: string) =>
    change((l) => ({ ...l, [list]: l[list].includes(x) ? l[list].filter((y) => y !== x) : [...l[list], x] }));
  const drag = useDragReorder((x, target, side) => rows((r) => moveTo(r, x, target, side)));
  const setEmpty = (x: string, empty: boolean) =>
    setBlank((prev) => (prev.has(x) === empty ? prev : new Set(empty ? [...prev, x] : [...prev].filter((y) => y !== x))));

  const shown = layout.rows.map((row) => row.filter((s) => !layout.hidden.includes(s.id))).filter((row) => row.length);
  const lines = useLines(shown, blank);
  // A drop above or below a panel goes above or below its whole row, so the bar shows across it.
  const over = drag.over;
  const dropRow = over && (over.side === "above" || over.side === "below") ? shown.find((row) => row.some((s) => s.id === over.id)) : undefined;
  const dropOn = (x: string): Side | undefined => {
    if (!over) return undefined;
    if (!dropRow) return over.id === x ? over.side : undefined;
    if (!dropRow.some((s) => s.id === x)) return undefined;
    if (over.side === "above") return lines.at[x]?.first ? "above" : undefined;
    return lines.at[x]?.last ? "below" : undefined;
  };

  return (
    <div className={`board ${arranging ? "arranging" : ""}`}>
      <div className="board-bar row gap wrap">
        {layout.hidden.length > 0 && (
          <span className="row gap-sm wrap">
            <span className="muted small">Hidden:</span>
            {layout.hidden.map((x) => (
              <button type="button" key={x} className="chip-btn" title="Show it again" onClick={() => toggle("hidden", x)}>{byId.get(x)?.title} ↺</button>
            ))}
          </span>
        )}
        <span className="grow" />
        {arranging && stored && JSON.stringify(stored) !== JSON.stringify(EMPTY) && (
          <button type="button" className="btn small" onClick={() => setLayout(EMPTY)}>Reset layout</button>
        )}
        <button type="button" className={`btn small ${arranging ? "primary" : ""}`} onClick={() => setArranging(!arranging)}
          title="Move, resize and hide the panels on this page">
          {arranging ? "Done arranging" : "Arrange"}
        </button>
      </div>
      {/* One list of panels with a break between rows, so a panel that moves isn't made afresh
          (and keeps what's typed in it). */}
      <div ref={lines.box} className="board-rows">
        {shown.flatMap((row, r) => [
          ...(r ? [<div key={`break-${r}`} className="row-break" />] : []),
          ...row.map((slot) => {
            const next = arranging && lines.at[slot.id] && !lines.at[slot.id].ends ? nextTo([row], slot.id, away) : undefined;
            return (
              <Tile key={slot.id} item={byId.get(slot.id)!} share={slot.share}
                collapsed={layout.collapsed.includes(slot.id)} arranging={arranging} empty={blank.has(slot.id)}
                dragging={drag.dragging === slot.id} drop={dropOn(slot.id)}
                onEmpty={(empty) => setEmpty(slot.id, empty)}
                onCollapse={() => toggle("collapsed", slot.id)}
                onHide={() => toggle("hidden", slot.id)}
                onMove={(dir) => rows((all) => nudge(all, slot.id, dir, away))}
                onGrab={(e) => drag.start(slot.id, e)}
                divider={next && {
                  next: next.id,
                  share: (part) => rows((all) => resize(all, slot.id, part, away)),
                  even: () => rows((all) => evenOut(all, slot.id)),
                }} />
            );
          }),
        ])}
      </div>
    </div>
  );
}

/** Which line of its row each panel is on, measured again whenever the page or the panels change. */
function useLines(shown: Row[], blank: ReadonlySet<string>) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<Lines>({});
  const shape = JSON.stringify([shown.map((row) => row.map((s) => s.id)), [...blank]]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const top = (x: string) => el.querySelector<HTMLElement>(`:scope > [data-tile="${CSS.escape(x)}"]`)?.offsetTop ?? 0;
      const next: Lines = {};
      for (const row of shown) {
        const seen = row.filter((s) => !blank.has(s.id)).map((s) => ({ id: s.id, top: top(s.id) }));
        seen.forEach(({ id, top }, i) => {
          next[id] = { ends: i === seen.length - 1 || seen[i + 1].top !== top, first: top === seen[0].top, last: top === seen[seen.length - 1].top };
        });
      }
      setAt((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [shape]); // `shape` stands for `shown` and `blank`
  return { box, at };
}

function Tile({ item, share, collapsed, arranging, empty, dragging, drop, onEmpty, onCollapse, onHide, onMove, onGrab, divider }: {
  item: BoardItem;
  share: number;
  collapsed: boolean;
  arranging: boolean;
  empty: boolean;
  dragging: boolean;
  /** The dragged panel goes on this side of this one (or of its row) if let go now. */
  drop?: Side;
  onEmpty: (empty: boolean) => void;
  onCollapse: () => void;
  onHide: () => void;
  onMove: (dir: "left" | "right" | "up" | "down") => void;
  onGrab: (e: PointerEvent) => void;
  /** The handle in the gap to its right, for sharing the width with the next panel there. */
  divider?: { next: string; share: (part: number) => void; even: () => void };
}) {
  const tile = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const pair = useRef(0);
  const onEmptyRef = useRef(onEmpty);
  onEmptyRef.current = onEmpty;

  // Whether there's anything to show, and again whenever that changes.
  useLayoutEffect(() => {
    const el = body.current!;
    const check = () => onEmptyRef.current(!el.firstElementChild);
    check();
    const observer = new MutationObserver(check);
    observer.observe(el, { childList: true });
    return () => observer.disconnect();
  }, []);

  // The two panels' widths together at the start of a drag, and the least a panel can be.
  const start = () => {
    const me = tile.current!;
    const next = me.parentElement?.querySelector<HTMLElement>(`:scope > [data-tile="${CSS.escape(divider!.next)}"]`);
    pair.current = me.offsetWidth + (next?.offsetWidth ?? 0);
    return me.offsetWidth;
  };
  const least = () => {
    const me = tile.current!;
    return Math.min(me.parentElement?.clientWidth ?? 0, parseFloat(getComputedStyle(me).getPropertyValue("--tile-min")) || 0);
  };

  return (
    <div ref={tile} data-tile={item.id} data-reorder={arranging ? item.id : undefined} style={{ flexGrow: share }}
      className={`tile ${collapsed ? "collapsed" : ""} ${empty ? "empty" : ""} ${dragging ? "dragging" : ""} ${drop ? `drop-${drop}` : ""}`}>
      <div ref={body} className="tile-body">{item.node}</div>
      <div className="tile-tools">
        {arranging && (
          <>
            <span className="drag-handle" title="Drag beside another panel, or above or below it" aria-label={`Move ${item.title}`} onPointerDown={onGrab}>⠿</span>
            <button type="button" className="icon-btn" aria-label={`Move ${item.title} left`} title="Move left" onClick={() => onMove("left")}>←</button>
            <button type="button" className="icon-btn" aria-label={`Move ${item.title} right`} title="Move right" onClick={() => onMove("right")}>→</button>
            <button type="button" className="icon-btn" aria-label={`Move ${item.title} up a row`} title="Up a row" onClick={() => onMove("up")}>↑</button>
            <button type="button" className="icon-btn" aria-label={`Move ${item.title} down a row`} title="Down a row" onClick={() => onMove("down")}>↓</button>
            <button type="button" className="icon-btn" aria-label={`Hide ${item.title}`} title="Hide (bring it back from the Hidden bar)" onClick={onHide}>✕</button>
          </>
        )}
        <button type="button" className="icon-btn collapse-btn" aria-expanded={!collapsed} aria-label={`${collapsed ? "Expand" : "Collapse"} ${item.title}`}
          title={collapsed ? "Expand" : "Collapse"} onClick={onCollapse}>{collapsed ? "▸" : "▾"}</button>
      </div>
      {divider && (
        <Splitter className="row-divider grip" axis="x" start={start} min={0} max={() => pair.current - least()}
          onChange={(px) => divider.share(Math.max(least(), px) / pair.current)} onReset={divider.even}
          title="Drag to share the width; double-click to make the row even" label={`${item.title} width`} />
      )}
    </div>
  );
}
