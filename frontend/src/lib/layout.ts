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
    const share = SIXTHS[width(id) as Width] ?? SIXTHS.half;
    if (used + share > 6) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push({ id, share });
    used += share;
  }
  return rows;
}

/** A saved layout, as rows or as saved before rows (an order, and a width for each panel). It's
 *  read with care: it comes from this device's storage, and a bad one mustn't stop the page. */
interface Saved {
  rows?: unknown;
  order?: unknown;
  width?: Record<string, Width>;
  hidden?: unknown;
  collapsed?: unknown;
}

const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const ids = (x: unknown) => list(x).filter((id): id is string => typeof id === "string");

/**
 * The saved layout for the page's panels as they are now: panels that are gone are left out,
 * and new ones are added at the end. A layout saved before rows becomes rows, in its order.
 */
export function current(stored: unknown, items: string[], width: (id: string) => Width | undefined): Layout {
  const saved: Saved = stored && typeof stored === "object" ? stored : {};
  const known = new Set(items);
  const placed = new Set<string>();
  const fresh = (id: unknown): id is string => typeof id === "string" && known.has(id) && !placed.has(id) && !!placed.add(id);
  let rows: Row[];
  if (Array.isArray(saved.rows)) {
    rows = saved.rows.map((row) =>
      list(row).flatMap((s) => {
        const { id, share } = (s ?? {}) as Partial<Slot>;
        return fresh(id) ? [{ id, share: typeof share === "number" && share > 0 && Number.isFinite(share) ? share : 1 }] : [];
      }));
  } else {
    const widths = saved.width && typeof saved.width === "object" ? saved.width : {};
    rows = pack(ids(saved.order).filter(fresh), (id) => widths[id] ?? width(id));
  }
  rows.push(...pack(items.filter((id) => !placed.has(id)), width));
  return {
    rows: rows.filter((row) => row.length),
    hidden: ids(saved.hidden).filter((id) => known.has(id)),
    collapsed: ids(saved.collapsed).filter((id) => known.has(id)),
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

/** Move a panel beside another (into its row), or into a row of its own above or below that row.
 *  Moved along its own row, it keeps its width. */
export function moveTo(rows: Row[], id: string, target: string, side: Side): Row[] {
  if (id === target) return rows;
  const [from, at] = find(rows, id);
  if (from < 0) return rows;
  const rest = without(rows, id);
  const [r, i] = find(rest, target);
  if (r < 0) return rows;
  if (side === "above" || side === "below") {
    const at = side === "above" ? r : r + 1;
    return [...rest.slice(0, at), [{ id, share: 1 }], ...rest.slice(at)];
  }
  const row = [...rest[r]];
  const same = rows[from].length > 1 && rows[from].some((s) => s.id === target);
  row.splice(side === "left" ? i : i + 1, 0, { id, share: same ? rows[from][at].share : average(rest[r]) });
  return rest.map((x, k) => (k === r ? row : x));
}

/** The rows as they're seen: without the panels in `away` (hidden, or with nothing to show). */
function seen(rows: Row[], away: Set<string>, keep?: string): Row[] {
  return rows.map((row) => row.filter((s) => s.id === keep || !away.has(s.id))).filter((row) => row.length);
}

/**
 * The buttons for moving without dragging: left and right go past the next panel (on into the
 * next row at the ends); up and down join the end of the row above or below, or make a row of
 * their own at the top or bottom. Panels in `away` aren't seen, so they're stepped over.
 */
export function nudge(rows: Row[], id: string, dir: "left" | "right" | "up" | "down", away = new Set<string>()): Row[] {
  const shown = seen(rows, away, id);
  const [r, i] = find(shown, id);
  if (r < 0) return rows;
  const row = shown[r];
  if (dir === "left" || dir === "right") {
    const next = row[dir === "left" ? i - 1 : i + 1];
    if (next) return moveTo(rows, id, next.id, dir);
    if (dir === "left") return shown[r - 1] ? moveTo(rows, id, shown[r - 1][shown[r - 1].length - 1].id, "right") : rows;
    return shown[r + 1] ? moveTo(rows, id, shown[r + 1][0].id, "left") : rows;
  }
  const other = shown[dir === "up" ? r - 1 : r + 1];
  if (other) return moveTo(rows, id, other[other.length - 1].id, "right");
  const neighbour = row.find((s) => s.id !== id);
  return neighbour ? moveTo(rows, id, neighbour.id, dir === "up" ? "above" : "below") : rows;
}

/** The next panel seen to the right of one in its row, if any. */
export function nextTo(rows: Row[], id: string, away = new Set<string>()): Slot | undefined {
  const [r, i] = find(rows, id);
  return rows[r]?.slice(i + 1).find((s) => !away.has(s.id));
}

/** Share a panel's and the next seen panel's width: `part` (0 to 1) of it for the panel. */
export function resize(rows: Row[], id: string, part: number, away = new Set<string>()): Row[] {
  const [r, i] = find(rows, id);
  const next = nextTo(rows, id, away);
  if (!next) return rows;
  const pair = rows[r][i].share + next.share;
  const mine = pair * Math.min(1, Math.max(0, part));
  return rows.map((row, k) => (k !== r ? row : row.map((s) => (s.id === id ? { ...s, share: mine } : s.id === next.id ? { ...s, share: pair - mine } : s))));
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
