import { describe, expect, it } from "vitest";
import { current, evenOut, moveTo, nudge, pack, resize, sideOf, type Row, type Width } from "./layout";

const ids = (rows: Row[]) => rows.map((row) => row.map((s) => s.id));
const widths: Record<string, Width> = { who: "full", a: "third", b: "third", c: "third", d: "half", e: "two-thirds" };
const width = (id: string) => widths[id];

describe("page layout", () => {
  it("packs panels into rows no wider than the page", () => {
    expect(ids(pack(["who", "a", "b", "c", "d", "e", "x"], width))).toEqual([["who"], ["a", "b", "c"], ["d"], ["e"], ["x"]]);
  });

  it("turns a layout saved before rows into rows, keeping its order and widths", () => {
    const saved = { order: ["c", "a", "gone"], width: { c: "half" as Width, a: "half" as Width }, hidden: ["a", "gone"], collapsed: [], height: { c: 300 } };
    const layout = current(saved, ["a", "b", "c"], width);
    expect(ids(layout.rows)).toEqual([["c", "a"], ["b"]]);
    expect(layout.hidden).toEqual(["a"]);
  });

  it("keeps saved rows, leaving out panels that are gone and adding new ones at the end", () => {
    const saved = { rows: [[{ id: "a", share: 2 }, { id: "gone", share: 1 }], [{ id: "gone2", share: 1 }], [{ id: "b", share: 1 }, { id: "a", share: 1 }]] };
    expect(ids(current(saved, ["a", "b", "c", "d"], width).rows)).toEqual([["a"], ["b"], ["c", "d"]]);
  });

  it("moves a panel beside another, or into a row of its own", () => {
    const rows = pack(["a", "b", "c", "d"], width);
    expect(ids(moveTo(rows, "d", "a", "right"))).toEqual([["a", "d", "b", "c"]]);
    expect(ids(moveTo(rows, "a", "d", "above"))).toEqual([["b", "c"], ["a"], ["d"]]);
    // Its own row left empty goes.
    expect(ids(moveTo(rows, "d", "b", "below"))).toEqual([["a", "b", "c"], ["d"]]);
    expect(ids(moveTo(rows, "a", "a", "left"))).toEqual(ids(rows));
  });

  it("gives a panel joining a row an average share of it", () => {
    const rows: Row[] = [[{ id: "a", share: 1 }, { id: "b", share: 3 }], [{ id: "c", share: 5 }]];
    expect(moveTo(rows, "c", "a", "left")[0][0]).toEqual({ id: "c", share: 2 });
  });

  it("moves with the buttons, across rows at the ends", () => {
    const rows = pack(["a", "b", "c", "d"], width);
    expect(ids(nudge(rows, "a", "right"))).toEqual([["b", "a", "c"], ["d"]]);
    expect(ids(nudge(rows, "c", "right"))).toEqual([["a", "b"], ["c", "d"]]);
    expect(ids(nudge(rows, "d", "left"))).toEqual([["a", "b", "c", "d"]]);
    expect(ids(nudge(rows, "d", "up"))).toEqual([["a", "b", "c", "d"]]);
    expect(ids(nudge(rows, "b", "down"))).toEqual([["a", "c"], ["d", "b"]]);
    expect(ids(nudge(rows, "a", "up"))).toEqual([["a"], ["b", "c"], ["d"]]);
    expect(ids(nudge(rows, "d", "down"))).toEqual(ids(rows));
  });

  it("resizes against the neighbour on the right, keeping the row full", () => {
    const rows: Row[] = [[{ id: "a", share: 2 }, { id: "b", share: 2 }, { id: "c", share: 2 }]];
    expect(resize(rows, "a", 0.75)[0].map((s) => s.share)).toEqual([3, 1, 2]);
    expect(resize(rows, "a", 2)[0].map((s) => s.share)).toEqual([4, 0, 2]);
    expect(resize(rows, "c", 0.5)).toBe(rows);
    expect(evenOut(rows, "b")[0].map((s) => s.share)).toEqual([1, 1, 1]);
  });

  it("resizes against the next panel seen, past a hidden one", () => {
    const rows: Row[] = [[{ id: "a", share: 1 }, { id: "b", share: 1 }, { id: "c", share: 1 }]];
    expect(resize(rows, "a", 0.75, new Set(["b"]))[0].map((s) => s.share)).toEqual([1.5, 1, 0.5]);
  });

  it("steps over hidden panels with the buttons", () => {
    const rows: Row[] = [[{ id: "h", share: 1 }], [{ id: "a", share: 1 }, { id: "b", share: 1 }, { id: "c", share: 1 }]];
    const away = new Set(["b", "h"]);
    expect(ids(nudge(rows, "a", "right", away))).toEqual([["h"], ["b", "c", "a"]]);
    // Nothing seen above, and nothing else seen in its row to make a row of its own from.
    expect(nudge([[{ id: "a", share: 1 }, { id: "b", share: 1 }]], "a", "up", new Set(["b"]))).toEqual([[{ id: "a", share: 1 }, { id: "b", share: 1 }]]);
  });

  it("keeps a panel's width when it moves along its own row", () => {
    const rows: Row[] = [[{ id: "a", share: 4 }, { id: "b", share: 1 }, { id: "c", share: 1 }]];
    expect(moveTo(rows, "a", "c", "right")[0]).toEqual([{ id: "b", share: 1 }, { id: "c", share: 1 }, { id: "a", share: 4 }]);
    expect(nudge(rows, "a", "right")[0][1]).toEqual({ id: "a", share: 4 });
  });

  it("lays out the page's own layout when what's saved is damaged", () => {
    for (const bad of [null, "garbage", 42, [], { order: "abc" }, { rows: {} }, { rows: [null, [null, { id: 3 }, { id: "a", share: -1 }]] }, { hidden: "a" }, { order: ["a"], width: { a: "quarter" } }]) {
      const layout = current(bad, ["a", "b"], width);
      expect(layout.rows.flat().map((s) => s.id).sort()).toEqual(["a", "b"]);
      expect(layout.rows.flat().every((s) => s.share > 0)).toBe(true);
    }
  });

  it("tells which side of a panel the pointer is on", () => {
    const box = { left: 0, top: 0, width: 400, height: 200 };
    expect(sideOf(box, 50, 150)).toBe("left");
    expect(sideOf(box, 380, 10)).toBe("right");
    expect(sideOf(box, 200, 50)).toBe("above");
    expect(sideOf(box, 200, 150)).toBe("below");
  });
});
