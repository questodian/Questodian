// A page's panels in rows (components/board.tsx). A row is a line of spots across the page; a spot
// holds one panel, or a few stacked. Each spot has a part of the row's width; the spots in a line
// stretch to fill it and are as tall as the tallest, and a spot that doesn't fit (its content
// needs more room than is left) goes on to the next line.

/** How wide a page suggests a panel is by default. */
export type Width = "third" | "half" | "two-thirds" | "full";
const PART: Record<Width, number> = { third: 1 / 3, half: 1 / 2, "two-thirds": 2 / 3, full: 1 };

export interface Spot {
  /** Stays the same while the spot is there, so the panels in it aren't made afresh as others move. */
  key: string;
  /** Its panels, top to bottom. */
  ids: string[];
  /** Its part of the row's width, 0 to 1. */
  part: number;
}
export type Row = Spot[];

export interface Layout {
  rows: Row[];
  hidden: string[];
  collapsed: string[];
  /** Panels made taller than their content, in pixels (a least height: content never gets cut off). */
  height: Record<string, number>;
}

/** Where a dragged panel goes against the one it's let go over: beside it (a spot of its own in
 *  that row), or stacked above or below it (in its spot). */
export type Side = "left" | "right" | "above" | "below";

export const EMPTY: Layout = { rows: [], hidden: [], collapsed: [], height: {} };
/** The least part of a row a spot keeps; its content keeps it wider if it needs to be. */
const LEAST = 0.05;

/** Panels in order, into rows of up to the page's width by their suggested widths. */
export function pack(ids: string[], width: (id: string) => Width | undefined): Row[] {
  const rows: Row[] = [];
  let used = 1;
  for (const id of ids) {
    const part = PART[width(id) as Width] ?? PART.half;
    if (used + part > 1.001) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push({ key: id, ids: [id], part });
    used += part;
  }
  return rows;
}

const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const strings = (x: unknown) => list(x).filter((id): id is string => typeof id === "string");

/**
 * The saved layout for the page's panels as they are now: panels that are gone are left out,
 * and new ones are added at the end. A layout saved before rows (an order, and a width for each
 * panel) becomes rows in its order. It's read with care: it comes from this device's storage, and
 * a damaged one mustn't stop the page.
 */
export function current(stored: unknown, items: string[], width: (id: string) => Width | undefined): Layout {
  const saved = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
  const known = new Set(items);
  const placed = new Set<string>();
  const fresh = (id: string) => known.has(id) && !placed.has(id) && !!placed.add(id);
  const keys = new Set<string>();
  const keyFor = (wanted: unknown, id: string) => {
    const key = typeof wanted === "string" && !keys.has(wanted) ? wanted : unique(keys, id);
    keys.add(key);
    return key;
  };
  let rows: Row[];
  if (Array.isArray(saved.rows)) {
    rows = saved.rows.map((row) =>
      list(row).flatMap((s) => {
        const spot = (s ?? {}) as Partial<Spot>;
        const ids = strings(spot.ids).filter(fresh);
        if (!ids.length) return [];
        const part = typeof spot.part === "number" && Number.isFinite(spot.part) ? Math.min(1, Math.max(LEAST, spot.part)) : PART.half;
        return [{ key: keyFor(spot.key, ids[0]), ids, part }];
      }));
  } else {
    const widths = (saved.width && typeof saved.width === "object" ? saved.width : {}) as Record<string, Width>;
    rows = pack(strings(saved.order).filter(fresh), (id) => widths[id] ?? width(id));
    rows.flat().forEach((s) => keys.add(s.key));
  }
  rows.push(...pack(items.filter((id) => !placed.has(id)), width).map((row) => row.map((s) => ({ ...s, key: keyFor(null, s.ids[0]) }))));
  return {
    rows: rows.filter((row) => row.length),
    hidden: strings(saved.hidden).filter((id) => known.has(id)),
    collapsed: strings(saved.collapsed).filter((id) => known.has(id)),
    height: Object.fromEntries(Object.entries((saved.height && typeof saved.height === "object" ? saved.height : {}) as Record<string, unknown>)
      .filter((e): e is [string, number] => known.has(e[0]) && typeof e[1] === "number" && e[1] > 0 && Number.isFinite(e[1]))),
  };
}

/** A key not yet taken, from a panel's id. */
function unique(taken: Set<string>, id: string): string {
  let key = id;
  for (let n = 2; taken.has(key); n++) key = `${id}~${n}`;
  return key;
}

/** Where a panel is: its row and spot. */
function find(rows: Row[], id: string): [number, number] {
  for (let r = 0; r < rows.length; r++) {
    const i = rows[r].findIndex((s) => s.ids.includes(id));
    if (i >= 0) return [r, i];
  }
  return [-1, -1];
}

/** Every spot's part scaled so the row adds up to the page's width. */
function fill(row: Row): Row {
  const total = row.reduce((sum, s) => sum + s.part, 0);
  return total > 0 ? row.map((s) => ({ ...s, part: s.part / total })) : row;
}

/** The rows with a panel taken out: its spot goes if it's left empty, and the rest of its row
 *  widen to fill the room; a row left empty goes. */
function without(rows: Row[], id: string): Row[] {
  const [r, i] = find(rows, id);
  if (r < 0) return rows;
  if (rows[r][i].ids.length > 1) {
    return rows.map((row, k) => (k !== r ? row : row.map((s, j) => (j === i ? { ...s, ids: s.ids.filter((x) => x !== id) } : s))));
  }
  const row = fill(rows[r].filter((_, j) => j !== i));
  return [...rows.slice(0, r), ...(row.length ? [row] : []), ...rows.slice(r + 1)];
}

const keysOf = (rows: Row[]) => new Set(rows.flat().map((s) => s.key));

/**
 * Move a panel beside another (a spot of its own in that row, which makes room for it) or stacked
 * above or below it. A panel on its own moved along its own row keeps its width.
 */
export function moveTo(rows: Row[], id: string, target: string, side: Side): Row[] {
  const [from, at] = find(rows, id);
  const [r, i] = find(rows, target);
  if (id === target || from < 0 || r < 0) return rows;
  if (side === "above" || side === "below") {
    const rest = without(rows, id);
    const [tr, ti] = find(rest, target);
    return rest.map((row, k) => (k !== tr ? row : row.map((s, j) => {
      if (j !== ti) return s;
      const ids = s.ids.filter((x) => x !== id);
      ids.splice(ids.indexOf(target) + (side === "below" ? 1 : 0), 0, id);
      return { ...s, ids };
    })));
  }
  // Along its own row, a panel on its own keeps its width, as long as the row fits on one line
  // (if a spot was made wide enough to push the rest onto the next line, it's placed as if joining).
  if (from === r && rows[r][at].ids.length === 1 && rows[r].reduce((sum, s) => sum + s.part, 0) <= 1.001) {
    const spot = rows[r][at];
    const row = rows[r].filter((_, j) => j !== at);
    row.splice(row.indexOf(rows[r][i]) + (side === "right" ? 1 : 0), 0, spot);
    return rows.map((x, k) => (k === r ? row : x));
  }
  const rest = without(rows, id);
  const [tr, ti] = find(rest, target);
  const n = rest[tr].length;
  const row = rest[tr].map((s) => ({ ...s, part: (s.part * n) / (n + 1) }));
  row.splice(side === "left" ? ti : ti + 1, 0, { key: unique(keysOf(rest), id), ids: [id], part: 1 / (n + 1) });
  return rest.map((x, k) => (k === tr ? row : x));
}

/** Move a panel into a row of its own, above the row with `before` in it (at the end without). */
export function ownRow(rows: Row[], id: string, before: string | null): Row[] {
  const rest = without(rows, id);
  const [r] = before === null || before === id ? [-1] : find(rest, before);
  const at = r < 0 ? rest.length : r;
  return [...rest.slice(0, at), [{ key: unique(keysOf(rest), id), ids: [id], part: 1 }], ...rest.slice(at)];
}

/** The next spot seen to the right of one in its row, if any (`seen` says whether a spot shows). */
export function nextTo(rows: Row[], key: string, seen: (s: Spot) => boolean): Spot | undefined {
  for (const row of rows) {
    const i = row.findIndex((s) => s.key === key);
    if (i >= 0) return row.slice(i + 1).find(seen);
  }
  return undefined;
}

/**
 * Set a spot's part of its row's width (from dragging its right edge), from a little up to the
 * whole row; not the last spot seen in a row, which reaches the page's edge. The next spot seen gives up or takes the difference; once that's too narrow for
 * its content, it goes on to the next line.
 */
export function resize(rows: Row[], key: string, part: number, seen: (s: Spot) => boolean): Row[] {
  const next = nextTo(rows, key, seen);
  // The last in its row reaches the page's edge: its width is what the others leave.
  if (!next) return rows;
  return rows.map((row) => {
    const mine = row.find((s) => s.key === key);
    if (!mine) return row;
    const wanted = Math.min(1, Math.max(LEAST, part));
    const pair = mine.part + next.part;
    return row.map((s) => (s === mine ? { ...s, part: wanted } : s === next ? { ...s, part: Math.max(LEAST, pair - wanted) } : s));
  });
}

/** Every spot in a panel's row the same width. */
export function evenOut(rows: Row[], id: string): Row[] {
  const [r] = find(rows, id);
  return rows.map((row, k) => (k === r ? row.map((s) => ({ ...s, part: 1 / row.length })) : row));
}

/** The side of a panel the pointer is on: its left or right quarter, else its top or bottom half. */
export function sideOf(box: { left: number; top: number; width: number; height: number }, x: number, y: number): Side {
  const across = (x - box.left) / box.width;
  if (across < 0.25) return "left";
  if (across > 0.75) return "right";
  return y < box.top + box.height / 2 ? "above" : "below";
}
