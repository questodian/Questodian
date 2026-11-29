import { describe, expect, it } from "vitest";
import { current, evenOut, moveTo, nextTo, ownRow, pack, resize, sideOf, type Row, type Spot, type Width } from "./layout";

/** The rows as panel ids: a spot of one panel as its id, a stack as a list. */
const ids = (rows: Row[]) => rows.map((row) => row.map((s) => (s.ids.length === 1 ? s.ids[0] : s.ids)));
const parts = (row: Row) => row.map((s) => Math.round(s.part * 100) / 100);
const widths: Record<string, Width> = { who: "full", a: "third", b: "third", c: "third", d: "half", e: "two-thirds" };
const width = (id: string) => widths[id];
const spot = (id: string, part: number, more: string[] = []): Spot => ({ key: id, ids: [id, ...more], part });
const all = () => true;

describe("page layout", () => {
  it("packs panels into rows no wider than the page", () => {
    const rows = pack(["who", "a", "b", "c", "d", "e", "x"], width);
    expect(ids(rows)).toEqual([["who"], ["a", "b", "c"], ["d"], ["e"], ["x"]]);
    expect(parts(rows[1])).toEqual([0.33, 0.33, 0.33]);
  });

  it("turns a layout saved before rows into rows, keeping its order and widths", () => {
    const saved = { order: ["c", "a", "gone"], width: { c: "half", a: "half" }, hidden: ["a", "gone"], collapsed: [], height: { c: 300 } };
    const layout = current(saved, ["a", "b", "c"], width);
    expect(ids(layout.rows)).toEqual([["c", "a"], ["b"]]);
    expect(layout.hidden).toEqual(["a"]);
    // Its heights were fixed (with a scroll bar); they're kept as least heights.
    expect(layout.height).toEqual({ c: 300 });
  });

  it("keeps saved rows, leaving out panels that are gone and adding new ones at the end", () => {
    const saved = { rows: [[{ key: "a", ids: ["a", "gone"], part: 0.6 }, { key: "g", ids: ["gone"], part: 0.4 }], [{ key: "x", ids: ["b", "a"], part: 1 }]] };
    const layout = current(saved, ["a", "b", "c", "d"], width);
    expect(ids(layout.rows)).toEqual([["a"], ["b"], ["c", "d"]]);
    expect(new Set(layout.rows.flat().map((s) => s.key)).size).toBe(4);
  });

  it("lays out the page's own layout when what's saved is damaged", () => {
    for (const bad of [null, "garbage", 42, [], { order: "abc" }, { rows: {} }, { rows: [null, [null, { ids: [3] }, { ids: ["a"], part: -1, key: 5 }]] }, { hidden: "a" }, { order: ["a"], width: { a: "quarter" } }, { height: { a: "tall", b: -4, gone: 9 } }]) {
      const layout = current(bad, ["a", "b"], width);
      expect(layout.rows.flat().flatMap((s) => s.ids).sort()).toEqual(["a", "b"]);
      expect(layout.rows.flat().every((s) => s.part > 0 && typeof s.key === "string")).toBe(true);
      expect(layout.height).toEqual({});
    }
  });

  it("moves a panel beside another, making room for it in that row", () => {
    const rows = pack(["a", "b", "c", "d"], width);
    const moved = moveTo(rows, "d", "a", "right");
    expect(ids(moved)).toEqual([["a", "d", "b", "c"]]);
    expect(parts(moved[0])).toEqual([0.25, 0.25, 0.25, 0.25]);
    // The row it left widens to fill the page.
    const left = moveTo(rows, "a", "d", "left");
    expect(ids(left)).toEqual([["b", "c"], ["a", "d"]]);
    expect(parts(left[0])).toEqual([0.5, 0.5]);
  });

  it("keeps a panel's width when it moves along its own row", () => {
    const rows: Row[] = [[spot("a", 0.6), spot("b", 0.2), spot("c", 0.2)]];
    expect(moveTo(rows, "a", "c", "right")[0]).toEqual([spot("b", 0.2), spot("c", 0.2), spot("a", 0.6)]);
  });

  it("makes room in its row for a panel that had been pushed onto the next line", () => {
    // The roller made as wide as the page: the calculator, still in its row, is on the next line.
    const rows: Row[] = [[spot("roller", 1), spot("calc", 0.05)]];
    const back = moveTo(rows, "calc", "roller", "right");
    expect(ids(back)).toEqual([["roller", "calc"]]);
    expect(parts(back[0])).toEqual([0.5, 0.5]);
  });

  it("stacks a panel above or below another, and takes it out of a stack", () => {
    const rows: Row[] = [[spot("a", 0.5), spot("b", 0.5)], [spot("c", 1)]];
    const stacked = moveTo(rows, "c", "b", "below");
    expect(ids(stacked)).toEqual([["a", ["b", "c"]]]);
    expect(ids(moveTo(stacked, "a", "c", "above"))).toEqual([[["b", "a", "c"]]]);
    expect(ids(moveTo(stacked, "c", "a", "left"))).toEqual([["c", "a", "b"]]);
    expect(ids(ownRow(stacked, "b", null))).toEqual([["a", "c"], ["b"]]);
  });

  it("moves a panel into a row of its own", () => {
    const rows = pack(["a", "b", "c", "d"], width);
    expect(ids(ownRow(rows, "d", "a"))).toEqual([["d"], ["a", "b", "c"]]);
    expect(ids(ownRow(rows, "a", "d"))).toEqual([["b", "c"], ["a"], ["d"]]);
    expect(ids(ownRow(rows, "a", null))).toEqual([["b", "c"], ["d"], ["a"]]);
    expect(ownRow(rows, "a", null).at(-1)![0].part).toBe(1);
  });

  it("sets a spot's width against the next one seen, up to the whole row", () => {
    const rows: Row[] = [[spot("a", 0.4), spot("b", 0.3), spot("c", 0.3)]];
    expect(parts(resize(rows, "a", 0.5, all)[0])).toEqual([0.5, 0.2, 0.3]);
    // Past the next one's room, it keeps a little (its content keeps it wider, or it wraps).
    expect(parts(resize(rows, "a", 1.4, all)[0])).toEqual([1, 0.05, 0.3]);
    // A hidden one is passed over.
    expect(parts(resize(rows, "a", 0.5, (s) => s.key !== "b")[0])).toEqual([0.5, 0.3, 0.2]);
    expect(nextTo(rows, "c", all)).toBeUndefined();
    expect(resize(rows, "c", 0.1, all)).toBe(rows);
    expect(parts(evenOut(rows, "b")[0])).toEqual([0.33, 0.33, 0.33]);
  });

  it("tells which side of a panel the pointer is on", () => {
    const box = { left: 0, top: 0, width: 400, height: 200 };
    expect(sideOf(box, 50, 150)).toBe("left");
    expect(sideOf(box, 380, 10)).toBe("right");
    expect(sideOf(box, 200, 50)).toBe("above");
    expect(sideOf(box, 200, 150)).toBe("below");
  });
});
