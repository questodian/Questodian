import { describe, expect, it } from "vitest";
import { along, blankMap, cellAt, cellCenter, cropTo, edgeAt, edgeBetween, edgeClicked, edgeLine, edgeOn, edgeSides, floodFill, mapOf, strokeStep, vttWalls } from "./map";

describe("grids", () => {
  it.each(["square", "hex"] as const)("finds every %s cell from its centre and near its edge", (type) => {
    const m = blankMap(type);
    for (let r = 0; r < m.grid.rows; r++) {
      for (let c = 0; c < m.grid.cols; c++) {
        const p = cellCenter(m, c, r);
        expect(cellAt(m, p.x, p.y)).toEqual({ c, r });
        expect(cellAt(m, p.x + m.grid.size * 0.3, p.y + m.grid.size * 0.2)).toEqual({ c, r });
      }
    }
    expect(cellAt(m, -5, -5)).toBeNull();
  });

  it("picks the nearest edge on a square grid", () => {
    const m = blankMap("square");
    expect(edgeAt(m, 120, 60)).toBe("3,1,w");
    expect(edgeAt(m, 60, 79)).toBe("1,2,n");
  });
});

describe("walls", () => {
  const room = () => {
    const m = blankMap("square");
    m.grid.cols = 6;
    m.grid.rows = 4;
    return m;
  };

  it("on the right and bottom borders stay when the grid shrinks to them", () => {
    const m = room();
    m.walls = { "4,1,w": "wall", "2,3,n": "door", "5,1,w": "wall", "2,4,n": "wall" };
    m.grid.cols = 4;
    m.grid.rows = 3;
    expect(Object.keys(cropTo(m).walls).sort()).toEqual(["2,3,n", "4,1,w"]);
  });

  it("stop a flood fill", () => {
    const m = room();
    for (let r = 0; r < 4; r++) m.walls[`3,${r},w`] = "wall";
    expect(floodFill(m, 0, 0)).toHaveLength(12);
  });

  it("bound a fill up to the walls, whatever the colours inside", () => {
    const m = room();
    m.cells = { "0,0": "water", "1,1": "grass", "4,0": "stone" };
    expect(floodFill(m, 0, 0)).toEqual(["0,0"]);
    expect(floodFill(m, 0, 0, false)).toHaveLength(24);
    for (let r = 0; r < 4; r++) m.walls[`3,${r},w`] = "wall";
    expect(floodFill(m, 1, 1, false).sort()).toEqual(["0,0", "0,1", "0,2", "0,3", "1,0", "1,1", "1,2", "1,3", "2,0", "2,1", "2,2", "2,3"]);
  });

  it("go to a VTT as straight lines and doors, with secret doors as walls", () => {
    const m = room();
    m.walls = { "1,1,n": "wall", "2,1,n": "door", "3,1,n": "wall", "1,1,w": "secret", "1,2,w": "wall" };
    const { walls, portals } = vttWalls(m);
    expect(walls).toEqual([
      [{ x: 1, y: 1 }, { x: 2, y: 1 }],
      [{ x: 3, y: 1 }, { x: 4, y: 1 }],
      [{ x: 1, y: 1 }, { x: 1, y: 3 }],
    ]);
    expect(portals).toEqual([{ position: { x: 2.5, y: 1 }, bounds: [{ x: 2, y: 1 }, { x: 3, y: 1 }], rotation: 0, closed: true, freestanding: false }]);
  });
});

describe("strokes", () => {
  it("draw walls along their own direction, with no stubs at the corners they cross", () => {
    const m = blankMap("square");
    // Drawn across, a little below the line between rows 2 and 3, over five cells.
    const across = new Set(along({ x: 5, y: 84 }, { x: 195, y: 84 }, m.grid.size / 4).map((p) => edgeOn(m, p.x, p.y, "n")));
    expect([...across]).toEqual(["0,2,n", "1,2,n", "2,2,n", "3,2,n", "4,2,n"]);
    const down = new Set(along({ x: 41, y: 5 }, { x: 41, y: 115 }, m.grid.size / 4).map((p) => edgeOn(m, p.x, p.y, "w")));
    expect([...down]).toEqual(["1,0,w", "1,1,w", "1,2,w"]);
  });

  it("touch every cell between two pointer positions", () => {
    const m = blankMap("square");
    const cells = new Set(along({ x: 10, y: 10 }, { x: 410, y: 10 }, m.grid.size / 3).map((p) => cellAt(m, p.x, p.y)?.c));
    expect([...cells]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

describe("new and old maps", () => {
  it("start as hexes, and a map saved without a grid type stays square", () => {
    expect(blankMap().grid.type).toBe("hex");
    expect(mapOf({ grid: { cols: 10, rows: 8, size: 40 } }).grid.type).toBe("square");
    expect(mapOf(blankMap()).grid.type).toBe("hex");
  });
});

describe("hex walls", () => {
  const room = () => {
    const m = blankMap("hex");
    m.grid.cols = 6;
    m.grid.rows = 5;
    return m;
  };
  const point = (l: { x1: number; y1: number; x2: number; y2: number }) => ({ x: (l.x1 + l.x2) / 2, y: (l.y1 + l.y2) / 2 });
  const same = (a: { x1: number; y1: number; x2: number; y2: number }, b: typeof a) =>
    [a.x1, a.y1, a.x2, a.y2].every((v, i) => Math.abs(v - [b.x1, b.y1, b.x2, b.y2][i]) < 1e-6)
    || [a.x1, a.y1, a.x2, a.y2].every((v, i) => Math.abs(v - [b.x2, b.y2, b.x1, b.y1][i]) < 1e-6);

  it("have one key for each line between two hexes, found by clicking on it", () => {
    const m = room();
    for (let r = 0; r < m.grid.rows; r++) {
      for (let c = 0; c < m.grid.cols; c++) {
        for (const [nc, nr] of [[c + 1, r], [c, r + 1], [c - 1, r + 1], [c + 1, r + 1]]) {
          const key = edgeBetween(m, [c, r], [nc, nr]);
          if (!key) continue; // not neighbours on this row
          expect(edgeBetween(m, [nc, nr], [c, r])).toBe(key);
          expect(edgeSides(m, key).map(String).sort()).toEqual([`${c},${r}`, `${nc},${nr}`].sort());
          // The line is where the two hexes meet: halfway between their centres.
          const a = cellCenter(m, c, r), b = cellCenter(m, nc, nr), mid = point(edgeLine(m, key));
          expect(mid.x).toBeCloseTo((a.x + b.x) / 2);
          expect(mid.y).toBeCloseTo((a.y + b.y) / 2);
          expect(edgeAt(m, mid.x, mid.y)).toBe(key);
        }
      }
    }
  });

  it("go round the grid's border too", () => {
    const m = room();
    const left = edgeLine(m, "0,0,w");
    expect(edgeAt(m, point(left).x - 2, point(left).y)).toBe("0,0,w");
    // Below the last row: the bottom sides belong to cells just outside the grid.
    const bottom = cellCenter(m, 2, 4);
    const key = edgeAt(m, bottom.x - 5, bottom.y + m.grid.size * 0.5);
    expect(key).not.toBeNull();
    expect(edgeSides(m, key!).some(([c, r]) => c === 2 && r === 4)).toBe(true);
    expect(edgeAt(m, -200, -200)).toBeNull();
  });

  it("stop a flood fill", () => {
    const m = room();
    const ring = [[3, 2], [1, 2], [1, 1], [2, 1], [1, 3], [2, 3]].map(([c, r]) => edgeBetween(m, [2, 2], [c, r]));
    expect(new Set(ring).size).toBe(6);
    for (const key of ring) m.walls[key] = "wall";
    expect(floodFill(m, 2, 2)).toEqual(["2,2"]);
    expect(floodFill(m, 0, 0)).toHaveLength(29);
    m.walls[ring[0]] = "door";
    expect(floodFill(m, 2, 2)).toEqual(["2,2"]); // doors stop a fill too, as on squares
  });

  it("are drawn along a stroke without the third side at each corner", () => {
    const m = room();
    // Over the two upper sides of hex (2,2): its upper-left corner, the top, the upper-right corner.
    const c = (i: number) => {
      const p = cellCenter(m, 2, 2), R = m.grid.size / Math.sqrt(3), a = (Math.PI / 180) * (60 * i - 30);
      return { x: p.x + R * Math.cos(a), y: p.y + R * Math.sin(a) };
    };
    const stroke = [...along(c(4), c(5), strokeStep(m)), ...along(c(5), c(0), strokeStep(m))];
    const edges = new Set(stroke.map((p) => edgeOn(m, p.x, p.y, "n")).filter(Boolean));
    expect([...edges].sort()).toEqual([edgeBetween(m, [2, 2], [1, 1]), edgeBetween(m, [2, 2], [2, 1])].sort());
    // Through the middle of a hex: nothing.
    const mid = cellCenter(m, 4, 3);
    expect(edgeOn(m, mid.x, mid.y, "n")).toBeNull();
  });

  it("aren't started on the third side by a click just off a corner", () => {
    const m = room();
    const R = m.grid.size / Math.sqrt(3), p = cellCenter(m, 2, 2);
    const corner = { x: p.x + R * Math.cos((210 * Math.PI) / 180), y: p.y + R * Math.sin((210 * Math.PI) / 180) };
    for (const [dx, dy] of [[0, 1], [1, 1], [-1, 1], [0, 0]]) expect(edgeClicked(m, corner.x + dx, corner.y + dy)).toBeNull();
    const side = edgeLine(m, "2,2,nw");
    expect(edgeClicked(m, (side.x1 + side.x2) / 2, (side.y1 + side.y2) / 2)).toBe("2,2,nw");
    expect(edgeClicked(m, p.x, p.y)).toBeNull(); // the middle of a hex
  });

  it("read a square grid's key (from a file edited by hand) as a left side, without failing", () => {
    const m = room();
    m.walls = { "2,2,n": "wall" };
    expect(edgeSides(m, "2,2,n")).toEqual(edgeSides(m, "2,2,w"));
    expect(edgeLine(m, "2,2,n")).toEqual(edgeLine(m, "2,2,w"));
    expect(Object.keys(cropTo(m).walls)).toEqual(["2,2,n"]);
  });

  it("stay on the new border when the grid shrinks", () => {
    const m = room();
    m.walls = { [edgeBetween(m, [2, 2], [3, 2])]: "wall", [edgeBetween(m, [4, 2], [5, 2])]: "door", [edgeBetween(m, [1, 1], [1, 2])]: "secret" };
    m.grid.cols = 3;
    const cropped = cropTo(m);
    expect(Object.keys(cropped.walls).sort()).toEqual([edgeBetween(m, [2, 2], [3, 2]), edgeBetween(m, [1, 1], [1, 2])].sort());
  });

  it("go to a VTT as lines and doors along the hexes' sides, in cell widths", () => {
    const m = room();
    const wall = edgeBetween(m, [2, 2], [3, 2]);
    const door = edgeBetween(m, [2, 2], [2, 1]);
    const secret = edgeBetween(m, [2, 2], [1, 2]);
    m.walls = { [wall]: "wall", [door]: "door", [secret]: "secret" };
    const { walls, portals } = vttWalls(m);
    const s = m.grid.size;
    const units = (key: string) => { const l = edgeLine(m, key); return { x1: l.x1 / s, y1: l.y1 / s, x2: l.x2 / s, y2: l.y2 / s }; };
    expect(walls).toHaveLength(2);
    for (const [key, line] of [[wall, walls[0]], [secret, walls[1]]] as const) {
      expect(same(units(key), { x1: line[0].x, y1: line[0].y, x2: line[1].x, y2: line[1].y })).toBe(true);
    }
    expect(portals).toHaveLength(1);
    const [a, b] = portals[0].bounds;
    expect(same(units(door), { x1: a.x, y1: a.y, x2: b.x, y2: b.y })).toBe(true);
    expect(portals[0].rotation).toBeCloseTo(Math.atan2(b.y - a.y, b.x - a.x));
  });
});
