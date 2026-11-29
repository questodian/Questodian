// A page of panels in rows that fill the page (lib/layout.ts). In Arrange mode: drag a panel by ⠿
// beside another, stacked above or below it, or onto a strip between rows for a row of its own;
// drag a panel's right edge to set its width, from as narrow as its content allows to the whole
// page. The layout is kept per page on this device; the Arrange button goes in the page's header.

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useDragReorder, usePref } from "../lib/hooks";
import { current, EMPTY, evenOut, moveTo, nextTo, ownRow, resize, type Layout, type Side, type Spot, type Width } from "../lib/layout";
import { Corner, Splitter } from "./splitter";
import { Menu } from "./ui";
import { Icon } from "./icons";

export type { Width };

export interface BoardItem {
  id: string;
  /** Shown in Arrange mode and in the Hidden bar. */
  title: string;
  /** Its width at first, for laying the page out before it's arranged. */
  width?: Width;
  node: ReactNode;
}

// Whether a page's panels are being arranged: shared by its board and its Arrange button.
const arranging = new Map<string, boolean>();
function useArranging(board: string): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => arranging.get(board) ?? false);
  useEffect(() => {
    const changed = () => setOn(arranging.get(board) ?? false);
    window.addEventListener(`arrange:${board}`, changed);
    return () => window.removeEventListener(`arrange:${board}`, changed);
  }, [board]);
  const set = (value: boolean) => {
    arranging.set(board, value);
    window.dispatchEvent(new Event(`arrange:${board}`));
  };
  return [on, set];
}
const useLayout = (board: string) => usePref<Layout>(`layout.${board}`, EMPTY);

/** Arrange (and, while arranging, Reset layout and Done), for the page's header. */
export function ArrangeButton({ board }: { board: string }) {
  const [on, setOn] = useArranging(board);
  const [stored, setLayout] = useLayout(board);
  return (
    <>
      {on && JSON.stringify(stored) !== JSON.stringify(EMPTY) && (
        <button type="button" className="btn" onClick={() => setLayout(EMPTY)}>Reset layout</button>
      )}
      <button type="button" className={`btn ${on ? "primary" : ""}`} onClick={() => setOn(!on)} title="Move, resize, stack and hide the panels on this page">
        {on ? "Done arranging" : "Arrange"}
      </button>
    </>
  );
}

export function Board({ id, items }: { id: string; items: BoardItem[] }) {
  const [stored, setLayout] = useLayout(id);
  const [on, setOn] = useArranging(id);
  // Arranging stops when the page is left.
  useEffect(() => () => setOn(false), [id]);
  /** Panels with nothing to show (a warnings panel with no warnings): they take no room. */
  const [blank, setBlank] = useState<ReadonlySet<string>>(new Set());
  const byId = new Map(items.map((i) => [i.id, i]));
  const width = (x: string) => byId.get(x)?.width;
  const layout = current(stored, items.map((i) => i.id), width);
  const hidden = new Set(layout.hidden);
  const shows = (x: string) => !hidden.has(x) && !blank.has(x);
  const seen = (s: Spot) => s.ids.some(shows);

  const change = (fn: (l: Layout) => Layout) => setLayout((prev) => fn(current(prev, items.map((i) => i.id), width)));
  const rows = (fn: (rows: Layout["rows"]) => Layout["rows"]) => change((l) => ({ ...l, rows: fn(l.rows) }));
  const toggle = (list: "hidden" | "collapsed", x: string) =>
    change((l) => ({ ...l, [list]: l[list].includes(x) ? l[list].filter((y) => y !== x) : [...l[list], x] }));
  const drag = useDragReorder((x, target, side) =>
    rows((r) => (target.startsWith("row:") ? ownRow(r, x, target.slice(4) || null) : moveTo(r, x, target, side))));
  const setHeight = (x: string, px: number | null) => change((l) => {
    const height = { ...l.height };
    if (px === null) delete height[x];
    else height[x] = px;
    return { ...l, height };
  });
  const setEmpty = (x: string, empty: boolean) =>
    setBlank((prev) => (prev.has(x) === empty ? prev : new Set(empty ? [...prev, x] : [...prev].filter((y) => y !== x))));

  // Hidden panels aren't drawn; panels with nothing to show are, so they show once they have something.
  const shown = layout.rows.map((row) => row.map((s) => ({ ...s, ids: s.ids.filter((x) => !hidden.has(x)) })).filter((s) => s.ids.length)).filter((row) => row.length);
  const over = drag.over;
  /** A strip between rows (or after the last) to drop a panel on for a row of its own. */
  const strip = (before: string) => (
    <div key={`row:${before}`} data-reorder={`row:${before}`} className={`row-break ${over?.id === `row:${before}` ? "drop-here" : ""}`} />
  );

  return (
    <div className={`board ${on ? "arranging" : ""}`}>
      {layout.hidden.length > 0 && (
        <div className="board-bar row gap-sm wrap">
          <span className="muted small">Hidden:</span>
          {layout.hidden.map((x) => (
            <button type="button" key={x} className="chip-btn" title="Show it again" onClick={() => toggle("hidden", x)}>{byId.get(x)?.title} <Icon name="restore" /></button>
          ))}
        </div>
      )}
      {/* One list of spots with a break between rows, so a spot's panels aren't made afresh as
          others move (and keep what's typed in them). */}
      <div className={`board-rows ${drag.dragging ? "dragging" : ""}`}>
        {shown.flatMap((row) => [
          strip(row[0].ids[0]),
          ...row.map((spot) => {
            const beside = over && (over.side === "left" || over.side === "right") && spot.ids.includes(over.id) ? over.side : undefined;
            return (
              <SpotView key={spot.key} spot={spot} empty={!spot.ids.some((x) => !blank.has(x))} drop={beside}
                edges={on ? {
                  last: !nextTo(shown, spot.key, seen),
                  part: (part) => rows((r) => resize(r, spot.key, part, seen)),
                  even: () => rows((r) => evenOut(r, spot.ids[0])),
                  height: (px) => {
                    const last = spot.ids.filter(shows).at(-1);
                    if (last) setHeight(last, px);
                  },
                } : undefined}>
                {spot.ids.map((x) => (
                  <Tile key={x} item={byId.get(x)!} collapsed={layout.collapsed.includes(x)} arranging={on} empty={blank.has(x)}
                    bottom={x === spot.ids.filter((y) => !blank.has(y)).at(-1)}
                    height={layout.height[x]} onHeight={(px) => setHeight(x, px)}
                    dragging={drag.dragging === x} drop={over?.id === x && (over.side === "above" || over.side === "below") ? over.side : undefined}
                    onEmpty={(empty) => setEmpty(x, empty)}
                    onCollapse={() => toggle("collapsed", x)}
                    onHide={() => toggle("hidden", x)}
                    onEven={() => rows((r) => evenOut(r, x))}
                    onGrab={(e) => drag.start(x, e)} />
                ))}
              </SpotView>
            );
          }),
        ])}
        {strip("")}
      </div>
      {on && <p className="muted small board-help">Drag a panel by its handle onto the side of a panel to put it beside it, onto its top or bottom half to stack it there, or onto a strip between rows for a row of its own. Drag a panel's right edge, bottom edge or corner to size it, like a window: never smaller than its content.</p>}
    </div>
  );
}

/** A spot in a row: one panel, or a few stacked. Its right edge sets its width, and its corner
 *  the width and its bottom panel's height. */
function SpotView({ spot, empty, drop, edges, children }: {
  spot: Spot;
  empty: boolean;
  /** The dragged panel goes on this side of the spot if let go now. */
  drop?: Side;
  /** `last`: the last in its row, which reaches the page's edge, so has no width handle (its
   *  corner sets only the height). */
  edges?: { last: boolean; part: (part: number) => void; even: () => void; height: (px: number) => void };
  children: ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const room = useRef({ width: 0, gap: 0, least: 0 });
  // At the start of a drag: the page's width, the gap, and the least the spot can be (as narrow
  // as its content allows, measured by letting it shrink for a moment). The part follows the
  // pointer from there.
  const start = () => {
    const me = el.current!;
    const { flexGrow, flexBasis } = me.style;
    me.style.flexGrow = "0";
    me.style.flexBasis = "0px";
    const least = me.offsetWidth;
    me.style.flexGrow = flexGrow;
    me.style.flexBasis = flexBasis;
    room.current = { width: me.parentElement?.clientWidth || 1, gap: parseFloat(getComputedStyle(me.parentElement!).columnGap) || 0, least };
    return me.offsetWidth;
  };
  const widthTo = (px: number) => {
    const { width, gap, least } = room.current;
    edges?.part(Math.min(Math.max(px, least) + gap, width) / width);
  };
  const bottom = () => [...el.current!.querySelectorAll<HTMLElement>(":scope > .tile:not(.empty)")].at(-1);
  return (
    <div ref={el} data-spot={spot.key} className={`spot ${empty ? "empty" : ""} ${drop ? `drop-${drop}` : ""}`}
      // Grow in proportion to its part, scaled so a line whose parts add up to less than the
      // page (one that's wrapped) is still filled.
      style={{ flexGrow: spot.part * 100, flexBasis: `calc(${spot.part * 100}% - var(--gap))` }}>
      {children}
      {edges && (
        <>
          {!edges.last && <Splitter className="row-divider grip" axis="x" start={start} max={() => room.current.width} onChange={widthTo} onReset={edges.even}
            title="Drag to set the width; double-click to make the row even" label="Panel width" />}
          <Corner className="corner-handle" start={() => [start(), bottom()?.offsetHeight ?? 0]}
            onChange={(w, h) => {
              if (!edges.last) widthTo(w);
              edges.height(h);
            }}
            title={edges.last ? "Drag to set the height" : "Drag to set the width and height"} label="Panel size" />
        </>
      )}
    </div>
  );
}

function Tile({ item, collapsed, arranging, empty, bottom, height, dragging, drop, onEmpty, onHeight, onCollapse, onHide, onEven, onGrab }: {
  item: BoardItem;
  collapsed: boolean;
  /** Its least height, if it's been made taller than its content. */
  height?: number;
  arranging: boolean;
  empty: boolean;
  /** The bottom panel in its spot, which stretches to the spot's height. */
  bottom: boolean;
  dragging: boolean;
  /** The dragged panel is stacked on this side of this one if let go now. */
  drop?: Side;
  onEmpty: (empty: boolean) => void;
  /** A least height for it, or null to fit its content again. */
  onHeight: (px: number | null) => void;
  onCollapse: () => void;
  onHide: () => void;
  onEven: () => void;
  onGrab: (e: PointerEvent) => void;
}) {
  const tile = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const least = useRef(0);
  // At the start of a height drag: its content's own height (measured by letting it be its
  // natural size for a moment). Dragged to that or less, it fits its content again.
  const startHeight = () => {
    const me = tile.current!;
    const { flex, minHeight } = me.style;
    me.style.flex = "none";
    me.style.minHeight = "0";
    least.current = me.offsetHeight;
    me.style.flex = flex;
    me.style.minHeight = minHeight;
    return me.offsetHeight;
  };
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

  return (
    <div ref={tile} data-reorder={arranging ? item.id : undefined} style={height && !collapsed ? { minHeight: height } : undefined}
      className={`tile ${bottom ? "bottom" : ""} ${collapsed ? "collapsed" : ""} ${empty ? "empty" : ""} ${dragging ? "dragging" : ""} ${drop ? `drop-${drop}` : ""}`}>
      <div ref={body} className="tile-body">{item.node}</div>
      <div className="tile-tools">
        {arranging && (
          <>
            <span className="drag-handle" title="Drag beside another panel, onto it to stack, or between rows" aria-label={`Move ${item.title}`} onPointerDown={onGrab}><Icon name="grip" /></span>
            <Menu label={`More for ${item.title}`} className="icon-btn">
              <button type="button" onClick={onHide}>Hide</button>
              <button type="button" onClick={onEven}>Same width as the others in its row</button>
              {height !== undefined && <button type="button" onClick={() => onHeight(null)}>Fit the height to its content</button>}
            </Menu>
          </>
        )}
        <button type="button" className="icon-btn collapse-btn" aria-expanded={!collapsed} aria-label={`${collapsed ? "Expand" : "Collapse"} ${item.title}`}
          title={collapsed ? "Expand" : "Collapse"} onClick={onCollapse}><Icon name={collapsed ? "chevron-right" : "chevron-down"} /></button>
      </div>
      {arranging && !collapsed && (
        <Splitter className="height-divider grip" axis="y" start={startHeight} onChange={(px) => onHeight(px > least.current ? px : null)} onReset={() => onHeight(null)}
          title="Drag to set the height (never less than its content); double-click to fit the content" label={`${item.title} height`} />
      )}
    </div>
  );
}
