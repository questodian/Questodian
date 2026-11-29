// A page's panels in rows (components/board.tsx): each row is as wide as the page, its panels
// sharing the width in proportion to their `share`, and as tall as its tallest panel. Rows that
// don't fit the screen wrap, and whatever wraps stretches to fill its line, so there are no holes.

/** How wide a page suggests a panel is by default, in sixths of the page. */
export type Width = "third" | "half" | "two-thirds" | "full";
const SIXTHS: Record<Width, number> = { third: 2, half: 3, "two-thirds": 4, full: 6 };

export interface Slot {
  id: string;
  /** Its part of the row's width, against the others in the row. */
  share: number;
}
export type Row = Slot[];

export interface Layout {
  rows: Row[];
  hidden: string[];
  collapsed: string[];
}

/** Where a dragged panel goes against the one it's let go over. */
export type Side = "left" | "right" | "above" | "below";

export const EMPTY: Layout = { rows: [], hidden: [], collapsed: [] };

/** Panels in order, into rows of up to the page's width by their suggested widths. */
export function pack(ids: string[], width: (id: string) => Width | undefined): Row[] {
  const rows: Row[] = [];
  let used = 6;
  for (const id of ids) {
    const share = SIXTHS[width(id) ?? "half"];
    if (used + share > 6) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push({ id, share });
    used += share;
  }
  return rows;
}

/** The layout as saved before rows: an order, and a width for each panel. */
interface Saved {
  rows?: Row[];
  order?: string[];
  width?: Record<string, Width>;
  hidden?: string[];
  collapsed?: string[];
}

/**
 * The saved layout for the page's panels as they are now: panels that are gone are left out,
 * and new ones are added at the end. A layout saved before rows becomes rows, in its order.
 */
export function current(saved: Saved | null | undefined, ids: string[], width: (id: string) => Width | undefined): Layout {
  const known = new Set(ids);
  const placedIds = new Set<string>();
  let rows: Row[];
  if (saved?.rows) {
    rows = saved.rows.map((row) => row.filter((s) => known.has(s.id) && !placedIds.has(s.id) && placedIds.add(s.id)));
  } else {
    const order = (saved?.order ?? []).filter((id) => known.has(id));
    order.forEach((id) => placedIds.add(id));
    rows = pack(order, (id) => saved?.width?.[id] ?? width(id));
  }
  rows.push(...pack(ids.filter((id) => !placedIds.has(id)), width));
  return {
    rows: rows.filter((row) => row.length),
    hidden: (saved?.hidden ?? []).filter((id) => known.has(id)),
    collapsed: (saved?.collapsed ?? []).filter((id) => known.has(id)),
  };
}

/** Where a panel is: its row, and its place in the row. */
function find(rows: Row[], id: string): [number, number] {
  for (let r = 0; r < rows.length; r++) {
    const i = rows[r].findIndex((s) => s.id === id);
    if (i >= 0) return [r, i];
  }
  return [-1, -1];
}

/** The rows without a panel; a row left empty goes. */
function without(rows: Row[], id: string): Row[] {
  return rows.map((row) => row.filter((s) => s.id !== id)).filter((row) => row.length);
}

/** A share for a panel joining a row: as much as an average one there. */
const average = (row: Row) => row.reduce((sum, s) => sum + s.share, 0) / row.length;

/** Move a panel beside another (into its row), or into a row of its own above or below that row. */
export function moveTo(rows: Row[], id: string, target: string, side: Side): Row[] {
  if (id === target) return rows;
  const rest = without(rows, id);
  const [r, i] = find(rest, target);
  if (r < 0) return rows;
  if (side === "above" || side === "below") {
    const at = side === "above" ? r : r + 1;
    return [...rest.slice(0, at), [{ id, share: 1 }], ...rest.slice(at)];
  }
  const row = [...rest[r]];
  row.splice(side === "left" ? i : i + 1, 0, { id, share: average(rest[r]) });
  return rest.map((x, k) => (k === r ? row : x));
}

/**
 * The buttons for moving without dragging: left and right go past the next panel (on into the
 * next row at the ends); up and down join the end of the row above or below, or make a row of
 * their own at the top or bottom.
 */
export function nudge(rows: Row[], id: string, dir: "left" | "right" | "up" | "down"): Row[] {
  const [r, i] = find(rows, id);
  if (r < 0) return rows;
  const row = rows[r];
  if (dir === "left" || dir === "right") {
    const next = row[dir === "left" ? i - 1 : i + 1];
    if (next) return moveTo(rows, id, next.id, dir);
    if (dir === "left") return rows[r - 1] ? moveTo(rows, id, rows[r - 1][rows[r - 1].length - 1].id, "right") : rows;
    return rows[r + 1] ? moveTo(rows, id, rows[r + 1][0].id, "left") : rows;
  }
  const other = rows[dir === "up" ? r - 1 : r + 1];
  if (other) return moveTo(rows, id, other[other.length - 1].id, "right");
  const neighbour = row.find((s) => s.id !== id);
  return neighbour ? moveTo(rows, id, neighbour.id, dir === "up" ? "above" : "below") : rows;
}

/** Set a panel's part of its row's width, taken from (or given to) the panel to its right. */
export function resize(rows: Row[], id: string, share: number): Row[] {
  const [r, i] = find(rows, id);
  const next = rows[r]?.[i + 1];
  if (!next) return rows;
  const pair = rows[r][i].share + next.share;
  const mine = Math.min(pair, Math.max(0, share));
  return rows.map((row, k) => (k !== r ? row : row.map((s, j) => (j === i ? { ...s, share: mine } : j === i + 1 ? { ...s, share: pair - mine } : s))));
}

/** Every panel in a panel's row the same width. */
export function evenOut(rows: Row[], id: string): Row[] {
  const [r] = find(rows, id);
  return rows.map((row, k) => (k === r ? row.map((s) => ({ ...s, share: 1 })) : row));
}

/** The side of an item the pointer is on: its left or right quarter, else its top or bottom half. */
export function sideOf(box: { left: number; top: number; width: number; height: number }, x: number, y: number): Side {
  const across = (x - box.left) / box.width;
  if (across < 0.25) return "left";
  if (across > 0.75) return "right";
  return y < box.top + box.height / 2 ? "above" : "below";
}
