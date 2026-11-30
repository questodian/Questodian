import { describe, expect, it } from "vitest";
import { changesFrom } from "./hooks";

describe("saving a draft", () => {
  it("sends only the fields that changed (and the id), so others changed meanwhile stay", () => {
    const saved = { id: "c1", name: "Wren", hp: { current: 10, max: 12 }, notes: "", updated: "t1" };
    const draft = { ...saved, notes: "Owes the guild 5 gp", updated: "t1" };
    expect(changesFrom(saved, draft)).toEqual({ id: "c1", notes: "Owes the guild 5 gp" });
  });

  it("sends a changed object whole, and everything when nothing was saved yet", () => {
    const saved = { id: "c1", hp: { current: 10, max: 12 } };
    expect(changesFrom(saved, { id: "c1", hp: { current: 4, max: 12 } })).toEqual({ id: "c1", hp: { current: 4, max: 12 } });
    expect(changesFrom(null, saved)).toBe(saved);
  });
});
