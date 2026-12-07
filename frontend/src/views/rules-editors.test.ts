import { describe, expect, it } from "vitest";
import { rules } from "../test/rules";
import { isGrants, isLineages } from "./rules-grants";
import { countText, isUse, isUses, restText } from "./rules-uses";

describe("the Rules data page's editors", () => {
  it("read every bundled entry's spells, uses and lineages (none falls back to JSON)", () => {
    for (const c of rules.classes) {
      expect(isUses(c.resources), c.name).toBe(true);
      expect(isGrants(c.granted_spells), c.name).toBe(true);
    }
    for (const s of rules.subclasses ?? []) {
      expect(isUses(s.resources), s.name).toBe(true);
      expect(isGrants(s.granted_spells), s.name).toBe(true);
    }
    for (const s of rules.species) {
      expect(s.resource === null || isUse(s.resource), s.name).toBe(true);
      expect(isGrants(s.granted_spells), s.name).toBe(true);
      expect(isLineages(s.choices), s.name).toBe(true);
    }
  });

  it("say how many uses and when they come back in words", () => {
    expect(countText({ by_level: { "13": 2, "9": 1 } })).toBe("1 from level 9, 2 from level 13");
    expect(countText({ ability_mod: "cha", min: 1 })).toBe("Charisma modifier (at least 1)");
    expect(countText({ column: 0 }, ["Rages"])).toBe("the level table's “Rages”");
    expect(countText({ column: 2 })).toBe("the level table's column 3");
    expect(countText({ per_level: 5 })).toBe("5 × the class level");
    expect(countText({ per_level: 1 }, [], true)).toBe("1 × the character level");
    expect(restText({ from_level: 5, then: "all", else: "none" })).toBe("back on a Long Rest before level 5; from then, all back on a Short or Long Rest");
  });
});
