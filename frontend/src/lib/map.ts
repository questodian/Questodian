// Maps drawn in the app: the data a map handout keeps (`handout.map`), and the grid maths for
// square and hex grids. Drawing is in dm/map.tsx.

export type GridType = "square" | "hex";
export type Edge = "wall" | "door" | "secret";

export interface LegendEntry { id: string; label: string; color: string }
export interface MapLabel { id: string; c: number; r: number; text: string; size: number; color: string; secret?: boolean }
export interface MapMarker { id: string; c: number; r: number; icon: string; label: string; note: string; secret?: boolean }
export interface MapToken { id: string; c: number; r: number; name: string; color: string; character_id?: string }

export interface MapData {
  grid: { type: GridType; cols: number; rows: number; /** Cell width in px. */ size: number };
  background: string;
  legend: LegendEntry[];
  /** "col,row" → legend id. */
  cells: Record<string, string>;
  /**
   * The lines between cells → what's there. Square grids: "col,row,n" (top edge) or "col,row,w"
   * (left edge). Hex grids: "col,row,w" (the left side), "col,row,nw" or "col,row,ne" (the two
   * upper sides); the cell can be just outside the grid, for its border.
   */
  walls: Record<string, Edge>;
  labels: MapLabel[];
  markers: MapMarker[];
  tokens: MapToken[];
  /** With fog on, the players see only revealed cells. */
  fog: { on: boolean; revealed: string[] };
  /** Players can drag their tokens on the players' screen. */
  players_move: boolean;
  show_legend: boolean;
}

export const MARKER_ICONS = ["📍", "🚪", "🪜", "💰", "🗝️", "⚠️", "☠️", "🔥", "⛺", "🌲", "⛰️", "🏰", "🏠", "⚓", "👤", "👹", "❓", "⭐"];
export const TOKEN_COLORS = ["#e5574e", "#f0892a", "#e0c341", "#2fb877", "#3aa7d9", "#7a6cf0", "#d05ad0", "#dde2ea"];

export const newId = () => Math.random().toString(16).slice(2, 10);

/** A new map: a 24 × 18 grid (hexes unless asked) with a starter legend. */
export function blankMap(type: GridType = "hex"): MapData {
  return {
    grid: { type, cols: 24, rows: 18, size: 40 },
    background: "#f1ead8",
    legend: [
      { id: "floor", label: "Floor", color: "#d9cfb6" },
      { id: "stone", label: "Wall / rock", color: "#5b5850" },
      { id: "water", label: "Water", color: "#4f8fc0" },
      { id: "grass", label: "Grass", color: "#7fae5a" },
      { id: "forest", label: "Forest", color: "#3e6b3a" },
      { id: "road", label: "Road", color: "#b08b5a" },
    ],
    cells: {},
    walls: {},
    labels: [],
    markers: [],
    tokens: [],
    fog: { on: false, revealed: [] },
    players_move: false,
    show_legend: true,
  };
}

/** Whether a handout is a drawn map (rather than an image). */
export const isMap = (map: unknown): map is MapData => !!map && typeof map === "object" && "grid" in (map as object);

/** A stored map with anything missing filled in (a grid saved without a type is square, as they all were then). */
export function mapOf(stored: unknown): MapData {
  const base = blankMap("square");
  const m = (stored ?? {}) as Partial<MapData>;
  return {
    ...base,
    ...m,
    grid: { ...base.grid, ...m.grid },
    fog: { ...base.fog, ...m.fog },
    legend: m.legend ?? base.legend,
    cells: m.cells ?? {},
    walls: m.walls ?? {},
    labels: m.labels ?? [],
    markers: m.markers ?? [],
    tokens: m.tokens ?? [],
  };
}

export const cellKey = (c: number, r: number) => `${c},${r}`;

// ------------------------------------------------------------------ geometry

const SQRT3 = Math.sqrt(3);

/** Pointy-top hexes in odd-row offset: the radius that makes a hex `size` wide. */
const hexRadius = (size: number) => size / SQRT3;

/** The map's size in px. */
export function mapSize(m: MapData) {
  const { type, cols, rows, size } = m.grid;
  if (type === "square") return { width: cols * size, height: rows * size };
  const R = hexRadius(size);
  return { width: size * (cols + 0.5), height: R * (1.5 * rows + 0.5) };
}

/** A cell's centre in px. */
export function cellCenter(m: MapData, c: number, r: number) {
  const { type, size } = m.grid;
  if (type === "square") return { x: (c + 0.5) * size, y: (r + 0.5) * size };
  const R = hexRadius(size);
  return { x: size * (c + 0.5 + (r & 1) * 0.5), y: R + r * 1.5 * R };
}

/** The points of a hex cell, for an SVG polygon. */
export function hexPoints(m: MapData, c: number, r: number) {
  const { x, y } = cellCenter(m, c, r);
  const R = hexRadius(m.grid.size);
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return `${(x + R * Math.cos(a)).toFixed(2)},${(y + R * Math.sin(a)).toFixed(2)}`;
  }).join(" ");
}

/** The cell under a point in px, or null outside the grid. */
export function cellAt(m: MapData, x: number, y: number): { c: number; r: number } | null {
  const { c, r } = cellNear(m, x, y);
  return inGrid(m, c, r) ? { c, r } : null;
}

const inGrid = (m: MapData, c: number, r: number) => c >= 0 && r >= 0 && c < m.grid.cols && r < m.grid.rows;

/** The cell a point is in, inside the grid or not. */
function cellNear(m: MapData, x: number, y: number): { c: number; r: number } {
  const { type, size } = m.grid;
  let c: number;
  let r: number;
  if (type === "square") {
    c = Math.floor(x / size);
    r = Math.floor(y / size);
  } else {
    const R = hexRadius(size);
    // Pixel to axial (pointy-top), round in cube coordinates, then axial to odd-r offset.
    const px = x - size / 2;
    const py = y - R;
    const q = ((SQRT3 / 3) * px - (1 / 3) * py) / R;
    const ar = ((2 / 3) * py) / R;
    let rx = Math.round(q);
    let rz = Math.round(ar);
    const ry = Math.round(-q - ar);
    const dx = Math.abs(rx - q), dy = Math.abs(ry - (-q - ar)), dz = Math.abs(rz - ar);
    if (dx > dy && dx > dz) rx = -ry - rz;
    else if (dy <= dz) rz = -rx - ry;
    r = rz;
    c = rx + (rz - (rz & 1)) / 2;
  }
  return { c, r };
}

// ------------------------------------------------------------------ edges (walls and doors)

type Cell = [number, number];
type HexSide = "e" | "w" | "ne" | "nw" | "se" | "sw";

/** A pointy-top hex's sides, by the corners they run between (corner i is at 60i − 30°). */
const HEX_SIDES: [HexSide, number, number][] = [["e", 0, 1], ["se", 1, 2], ["sw", 2, 3], ["w", 3, 4], ["nw", 4, 5], ["ne", 5, 0]];

/** The cell across a hex side, in odd-row offset. */
function across(c: number, r: number, side: HexSide): Cell {
  const odd = r & 1;
  switch (side) {
    case "e": return [c + 1, r];
    case "w": return [c - 1, r];
    case "ne": return [c + odd, r - 1];
    case "nw": return [c + odd - 1, r - 1];
    case "se": return [c + odd, r + 1];
    case "sw": return [c + odd - 1, r + 1];
  }
}

/** A hex side's key: each line is kept once, as the left or an upper side of one of its cells. */
function hexKey(c: number, r: number, side: HexSide): string {
  if (side === "w" || side === "nw" || side === "ne") return `${c},${r},${side}`;
  const [oc, or] = across(c, r, side);
  return `${oc},${or},${side === "e" ? "w" : side === "se" ? "nw" : "ne"}`;
}

function hexCorner(m: MapData, c: number, r: number, i: number) {
  const { x, y } = cellCenter(m, c, r);
  const R = hexRadius(m.grid.size);
  const a = (Math.PI / 180) * (60 * i - 30);
  return { x: x + R * Math.cos(a), y: y + R * Math.sin(a) };
}

/** A stored hex side; anything else (a square grid's "n", from a file edited by hand) is read as
 *  the left side, as it's drawn. */
const hexSide = (side: string): HexSide => (HEX_SIDES.some(([s]) => s === side) ? side as HexSide : "w");

/** The two cells either side of an edge. */
export function edgeSides(m: MapData, key: string): [Cell, Cell] {
  const [cs, rs, side] = key.split(",");
  const c = Number(cs), r = Number(rs);
  if (m.grid.type === "square") return [[c, r], side === "w" ? [c - 1, r] : [c, r - 1]];
  return [[c, r], across(c, r, hexSide(side))];
}

/** Whether an edge is on the grid: a cell on at least one side of it is. */
const onGrid = (m: MapData, key: string) => edgeSides(m, key).some(([c, r]) => inGrid(m, c, r));

/** The edge between two neighbouring cells. */
export function edgeBetween(m: MapData, [ac, ar]: Cell, [bc, br]: Cell): string {
  if (m.grid.type === "square") return bc > ac ? `${bc},${br},w` : bc < ac ? `${ac},${ar},w` : br > ar ? `${bc},${br},n` : `${ac},${ar},n`;
  const side = HEX_SIDES.map(([s]) => s).find((s) => { const [c, r] = across(ac, ar, s); return c === bc && r === br; });
  return side ? hexKey(ac, ar, side) : "";
}

/** How far a point is from a line segment. */
function distance(p: { x: number; y: number }, l: { x1: number; y1: number; x2: number; y2: number }) {
  const dx = l.x2 - l.x1, dy = l.y2 - l.y1;
  const t = Math.max(0, Math.min(1, ((p.x - l.x1) * dx + (p.y - l.y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - (l.x1 + t * dx), p.y - (l.y1 + t * dy));
}

/** The hex side nearest a point, with how far away it is. */
function nearestHexSide(m: MapData, x: number, y: number) {
  const { c, r } = cellNear(m, x, y);
  return HEX_SIDES.map(([side]) => {
    const key = hexKey(c, r, side);
    return { key, d: distance({ x, y }, edgeLine(m, key)) };
  }).reduce((a, b) => (b.d < a.d ? b : a));
}

/** The edge nearest a point: on squares, the top or left side of a cell; on hexes, any side. */
export function edgeAt(m: MapData, x: number, y: number): string | null {
  if (m.grid.type === "hex") {
    const { key } = nearestHexSide(m, x, y);
    return onGrid(m, key) ? key : null;
  }
  const s = m.grid.size;
  const fx = x / s, fy = y / s;
  const nearX = Math.round(fx), nearY = Math.round(fy);
  const dx = Math.abs(fx - nearX), dy = Math.abs(fy - nearY);
  // Closer to a vertical line (left edge of column nearX) or a horizontal one (top of row nearY).
  if (dx < dy) {
    const r = Math.floor(fy);
    return nearX >= 0 && nearX <= m.grid.cols && r >= 0 && r < m.grid.rows ? `${nearX},${r},w` : null;
  }
  const c = Math.floor(fx);
  return nearY >= 0 && nearY <= m.grid.rows && c >= 0 && c < m.grid.cols ? `${c},${nearY},n` : null;
}

/**
 * The edge a point of a stroke is on. Squares: the edge of one direction nearest it, a top edge
 * ("n") for a stroke drawn across, a left edge ("w") for one drawn down, so a stroke that isn't
 * exactly on a grid line doesn't pick up the crossing edges at each corner. Hexes: the side it's
 * close to, but none near a corner (where three sides meet) or in the middle of a cell.
 */
export function edgeOn(m: MapData, x: number, y: number, side: "n" | "w"): string | null {
  if (m.grid.type === "hex") {
    const R = hexRadius(m.grid.size);
    const { key, d } = nearestHexSide(m, x, y);
    const l = edgeLine(m, key);
    const corner = Math.min(Math.hypot(x - l.x1, y - l.y1), Math.hypot(x - l.x2, y - l.y2));
    return d < 0.35 * R && corner > 0.2 * R && onGrid(m, key) ? key : null;
  }
  const s = m.grid.size;
  const [c, r] = side === "n" ? [Math.floor(x / s), Math.round(y / s)] : [Math.round(x / s), Math.floor(y / s)];
  const inside = side === "n" ? c >= 0 && c < m.grid.cols && r >= 0 && r <= m.grid.rows : c >= 0 && c <= m.grid.cols && r >= 0 && r < m.grid.rows;
  return inside ? `${c},${r},${side}` : null;
}

/**
 * The edge a click (or the start of a stroke) is on. On hexes, only near a side and away from its
 * corners, as for a stroke: a stroke started at a corner doesn't wall the third side there.
 */
export const edgeClicked = (m: MapData, x: number, y: number) => (m.grid.type === "hex" ? edgeOn(m, x, y, "n") : edgeAt(m, x, y));

/** How far apart the points of a stroke are looked at, so none of the edges it runs along is missed. */
export const strokeStep = (m: MapData) => m.grid.size / (m.grid.type === "hex" ? 6 : 4);

/** The line of an edge, in px. */
export function edgeLine(m: MapData, key: string) {
  const [cs, rs, side] = key.split(",");
  const c = Number(cs), r = Number(rs);
  if (m.grid.type === "hex") {
    const [, i, j] = HEX_SIDES.find(([s]) => s === hexSide(side))!;
    const a = hexCorner(m, c, r, i), b = hexCorner(m, c, r, j);
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  }
  const s = m.grid.size;
  const x = c * s, y = r * s;
  return side === "w" ? { x1: x, y1: y, x2: x, y2: y + s } : { x1: x, y1: y, x2: x + s, y2: y };
}

/** Whether a point is close to an edge's line (for erasing walls rather than the cell). */
export const nearLine = (m: MapData, p: { x: number; y: number }, key: string) => distance(p, edgeLine(m, key)) < m.grid.size * 0.2;

/** Neighbouring cells, for flood fill. */
function neighbours(m: MapData, c: number, r: number): Cell[] {
  if (m.grid.type === "square") return [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]];
  return HEX_SIDES.map(([side]) => across(c, r, side));
}

/**
 * The cells a fill from (c, r) covers, stopping at walls and doors. `sameColour`: only the
 * connected cells painted like (c, r); otherwise every cell the walls enclose, whatever its
 * colour (the whole grid if there are none), to lay one surface over another.
 */
export function floodFill(m: MapData, c: number, r: number, sameColour = true): string[] {
  const start = m.cells[cellKey(c, r)] ?? "";
  const seen = new Set([cellKey(c, r)]);
  const queue: [number, number][] = [[c, r]];
  const blocked = (a: Cell, b: Cell) => !!m.walls[edgeBetween(m, a, b)];
  for (let i = 0; i < queue.length && seen.size < 20000; i++) {
    const here = queue[i];
    for (const next of neighbours(m, here[0], here[1])) {
      const [nc, nr] = next;
      const key = cellKey(nc, nr);
      if (nc < 0 || nr < 0 || nc >= m.grid.cols || nr >= m.grid.rows || seen.has(key)) continue;
      if ((sameColour && (m.cells[key] ?? "") !== start) || blocked(here, next)) continue;
      seen.add(key);
      queue.push(next);
    }
  }
  return [...seen];
}

/** The points every `step` px along a line, ends included: a fast stroke still touches every cell it crosses. */
export function along(a: { x: number; y: number }, b: { x: number; y: number }, step: number) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
}

/** Drop what's outside the grid after it shrinks. */
export function cropTo(m: MapData): MapData {
  const { cols, rows } = m.grid;
  const inside = (c: number, r: number) => c < cols && r < rows;
  const cells = Object.fromEntries(Object.entries(m.cells).filter(([k]) => inside(...(k.split(",").map(Number) as [number, number]))));
  // An edge stays while a cell on either side of it does (so the new border's walls stay).
  const walls = Object.fromEntries(Object.entries(m.walls).filter(([k]) => edgeSides(m, k).some(([c, r]) => c >= 0 && r >= 0 && inside(c, r))));
  return {
    ...m,
    cells,
    walls,
    labels: m.labels.filter((x) => inside(x.c, x.r)),
    markers: m.markers.filter((x) => inside(x.c, x.r)),
    tokens: m.tokens.filter((x) => inside(x.c, x.r)),
    fog: { ...m.fog, revealed: m.fog.revealed.filter((k) => inside(...(k.split(",").map(Number) as [number, number]))) },
  };
}

/**
 * Walls and doors for a Universal VTT file, in grid units (a cell's width): on squares, edges in
 * a straight line join into one wall; on hexes, each side is a wall of its own. Doors become
 * portals; secret doors stay walls (the players mustn't find them in a VTT either).
 */
export function vttWalls(m: MapData) {
  type P = { x: number; y: number };
  const walls: P[][] = [];
  const portals: { position: P; bounds: [P, P]; rotation: number; closed: boolean; freestanding: boolean }[] = [];
  const solid = (key: string) => !!m.walls[key] && m.walls[key] !== "door";
  if (m.grid.type === "hex") {
    const s = m.grid.size;
    for (const [key, kind] of Object.entries(m.walls)) {
      const l = edgeLine(m, key);
      const a = { x: l.x1 / s, y: l.y1 / s }, b = { x: l.x2 / s, y: l.y2 / s };
      if (kind !== "door") walls.push([a, b]);
      else portals.push({ position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, bounds: [a, b], rotation: Math.atan2(b.y - a.y, b.x - a.x), closed: true, freestanding: false });
    }
    return { walls, portals };
  }
  for (let r = 0; r <= m.grid.rows; r++) {
    for (let c = 0; c < m.grid.cols; c++) {
      if (!solid(`${c},${r},n`) || solid(`${c - 1},${r},n`)) continue;
      let end = c;
      while (solid(`${end + 1},${r},n`)) end++;
      walls.push([{ x: c, y: r }, { x: end + 1, y: r }]);
    }
  }
  for (let c = 0; c <= m.grid.cols; c++) {
    for (let r = 0; r < m.grid.rows; r++) {
      if (!solid(`${c},${r},w`) || solid(`${c},${r - 1},w`)) continue;
      let end = r;
      while (solid(`${c},${end + 1},w`)) end++;
      walls.push([{ x: c, y: r }, { x: c, y: end + 1 }]);
    }
  }
  for (const [key, kind] of Object.entries(m.walls)) {
    if (kind !== "door") continue;
    const [c, r, side] = key.split(",");
    const a = { x: Number(c), y: Number(r) };
    const b = side === "w" ? { x: a.x, y: a.y + 1 } : { x: a.x + 1, y: a.y };
    portals.push({ position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, bounds: [a, b], rotation: side === "w" ? Math.PI / 2 : 0, closed: true, freestanding: false });
  }
  return { walls, portals };
}
