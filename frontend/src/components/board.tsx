// A page of panels in rows that fill the page (lib/layout.ts): drag a panel beside another or
// into a row of its own, drag the gap between two to share the row's width differently,
// collapse or hide one. The layout is kept per page on this device.

import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useDragReorder, usePref } from "../lib/hooks";
import { current, EMPTY, evenOut, moveTo, nudge, resize, type Layout, type Row, type Side, type Width } from "../lib/layout";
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

export function Board({ id, items }: { id: string; items: BoardItem[] }) {
  const [stored, setLayout] = usePref<Layout>(`layout.${id}`, EMPTY);
  const [arranging, setArranging] = useState(false);
  const byId = new Map(items.map((i) => [i.id, i]));
  const width = (x: string) => byId.get(x)?.width;
  const layout = current(stored, items.map((i) => i.id), width);

  const change = (fn: (l: Layout) => Layout) => setLayout((prev) => fn(current(prev, items.map((i) => i.id), width)));
  const rows = (fn: (rows: Row[]) => Row[]) => change((l) => ({ ...l, rows: fn(l.rows) }));
  const toggle = (list: "hidden" | "collapsed", x: string) =>
    change((l) => ({ ...l, [list]: l[list].includes(x) ? l[list].filter((y) => y !== x) : [...l[list], x] }));
  const drag = useDragReorder((x, target, side) => rows((r) => moveTo(r, x, target, side)));

  const shown = layout.rows.map((row) => row.filter((s) => !layout.hidden.includes(s.id))).filter((row) => row.length);
  const hidden = layout.hidden;

  return (
    <div className={`board ${arranging ? "arranging" : ""}`}>
      <div className="board-bar row gap wrap">
        {hidden.length > 0 && (
          <span className="row gap-sm wrap">
            <span className="muted small">Hidden:</span>
            {hidden.map((x) => (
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
      <div className="board-rows">
        {shown.map((row) => (
          <BoardRow key={row[0].id} row={row}>
            {(slot, last, edge) => (
              <Tile key={slot.id} item={byId.get(slot.id)!} share={slot.share}
                collapsed={layout.collapsed.includes(slot.id)} arranging={arranging}
                dragging={drag.dragging === slot.id} drop={drag.over?.id === slot.id ? drag.over.side : undefined}
                onCollapse={() => toggle("collapsed", slot.id)}
                onHide={() => toggle("hidden", slot.id)}
                onMove={(dir) => rows((r) => nudge(r, slot.id, dir))}
                onGrab={(e) => drag.start(slot.id, e)}
                divider={arranging && !last && !edge ? {
                  share: (px, pair) => rows((r) => resize(r, slot.id, (slot.share + row[row.indexOf(slot) + 1].share) * px / pair)),
                  even: () => rows((r) => evenOut(r, slot.id)),
                } : undefined} />
            )}
          </BoardRow>
        ))}
      </div>
    </div>
  );
}

/** A row of panels; `edge` says a panel is the last on its line (the row has wrapped after it). */
function BoardRow({ row, children }: { row: Row; children: (slot: Row[number], last: boolean, edge: boolean) => ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<boolean[]>([]);
  useLayoutEffect(() => {
    const box = el.current;
    if (!box) return;
    const measure = () => {
      // A panel with nothing to show isn't there, so nothing is resized against it.
      const tops = [...(box.children as HTMLCollectionOf<HTMLElement>)].map((c) => (c.offsetParent ? c.offsetTop : NaN));
      const next = tops.map((top, i) => i < tops.length - 1 && tops[i + 1] !== top);
      setEdges((prev) => (prev.join() === next.join() ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [row.length]);
  return (
    <div ref={el} className="board-row">
      {row.map((slot, i) => children(slot, i === row.length - 1, edges[i] ?? false))}
    </div>
  );
}

function Tile({ item, share, collapsed, arranging, dragging, drop, onCollapse, onHide, onMove, onGrab, divider }: {
  item: BoardItem;
  share: number;
  collapsed: boolean;
  arranging: boolean;
  dragging: boolean;
  /** The dragged panel goes on this side of this one if let go now. */
  drop?: Side;
  onCollapse: () => void;
  onHide: () => void;
  onMove: (dir: "left" | "right" | "up" | "down") => void;
  onGrab: (e: PointerEvent) => void;
  /** The handle in the gap to its right, for sharing the width with the next panel. */
  divider?: { share: (px: number, pair: number) => void; even: () => void };
}) {
  const tile = useRef<HTMLDivElement>(null);
  const pair = useRef(0);
  // The panel's width at the start of a drag, and the most it can take from the next one.
  const start = () => {
    const me = tile.current!;
    const next = me.nextElementSibling as HTMLElement;
    pair.current = me.offsetWidth + next.offsetWidth;
    return me.offsetWidth;
  };
  const least = () => parseFloat(getComputedStyle(tile.current!).minWidth) || 0;

  return (
    <div ref={tile} data-reorder={arranging ? item.id : undefined} style={{ flexGrow: share }}
      className={`tile ${collapsed ? "collapsed" : ""} ${dragging ? "dragging" : ""} ${drop ? `drop-${drop}` : ""}`}>
      <div className="tile-body">{item.node}</div>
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
          onChange={(px) => divider.share(Math.max(least(), px), pair.current)} onReset={divider.even}
          title="Drag to share the width; double-click to make the row even" label={`${item.title} width`} />
      )}
    </div>
  );
}
