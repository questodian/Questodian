import { describe, expect, it } from "vitest";
import { rules } from "../test/rules";
import type { Character } from "../types";
import {
  apply, buildOf, canStep, highestSpellLevel, isBuilt, levelUp, pickBackground, resetScores, spellCounts, startBuild, startingGear, step, withClasses, work, type Build,
} from "./builder";

const blank = {
  name: "Test", classes: [{ name: "Fighter", subclass: "", level: 1 }], race: "", background: "",
  abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, hp: { max: 10, current: 10, temp: 0 },
  hit_dice: { total: "1d10", remaining: 1 }, proficiencies: { armor: "", weapons: "", tools: "", languages: "Common" },
  attacks: [], spellcasting: { ability: "", slots: {}, spells: [] }, resources: [], features: [], skills: {}, build: {},
} as unknown as Character;

/** The build as one class at a level, with other changes. */
const as = (b: Build, name: string, level = 1, more: Partial<Build> = {}) => withClasses({ ...b, ...more }, [{ name, level, subclass: "" }]);

/** A Human Fighter 1, Soldier, with the Tough feat and the Defense style, in chain mail with a shield. */
const fighter: Build = as(Object.assign(buildOf(blank), {
  species: "Human", background: "Soldier", human_feat: "Tough", fighting_style: "Defense",
  base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 }, background_bonus: { str: 2, con: 1 },
  skill_picks: ["perception", "survival", "insight"], armor: "Chain Mail", shield: true, weapons: ["Longsword"],
}), "Fighter");

describe("ability scores", () => {
  it("spends exactly the point-buy budget, and greys out + when a step costs too much", () => {
    expect(work(fighter, rules).checks.points).toBe("27 of 27");
    expect(canStep(fighter, rules, "str", 1)).toBe(false);
    expect(canStep(fighter, rules, "int", -1)).toBe(false);
    expect(canStep({ ...fighter, base: { ...fighter.base, str: 14 } }, rules, "int", 1)).toBe(true);
  });

  it("deals the class's standard array and swaps with the next score", () => {
    const dealt = resetScores({ ...fighter, method: "standard_array" }, rules);
    expect(Object.values(dealt.base)).toEqual([15, 14, 13, 8, 10, 12]);
    expect(Object.values(step(dealt, rules, "str", -1).base).slice(0, 2)).toEqual([14, 15]);
  });

  it("picks background bonuses like radio buttons", () => {
    expect(pickBackground(fighter, rules, "dex", 1).background_bonus).toEqual({ str: 2, dex: 1 });
    expect(pickBackground(fighter, rules, "dex", 2).background_bonus).toEqual({ dex: 2, con: 1 });
    expect(pickBackground(fighter, rules, "str", 2).background_bonus).toEqual({ con: 1 });
    expect(pickBackground(fighter, rules, "wis", 1).background_bonus).toEqual(fighter.background_bonus);
  });
});

describe("working it out", () => {
  const s = work(fighter, rules);

  it("works out AC, HP, attacks and warnings", () => {
    expect(s.ac.value).toBe(19); // chain mail 16 + shield 2 + Defense 1
    expect(s.hp.value).toBe(14); // d10 10 + Con 2 + Tough 2
    expect(s.weapons[0]).toMatchObject({ attack: 5, damage: "1d8+3 Slashing" });
    expect(s.warnings).toEqual(["This armor gives Disadvantage on Stealth."]);
  });

  it("follows the Monk's Martial Arts and Unarmored Defense", () => {
    const monk = work(as(fighter, "Monk", 5, { armor: "None (unarmored)", shield: false, weapons: ["Dagger"], fighting_style: "",
      base: { str: 10, dex: 16, con: 12, int: 8, wis: 15, cha: 8 }, background_bonus: {} }), rules);
    expect(monk.ac.value).toBe(15);
    expect(monk.weapons[0].damage).toBe("1d8+3 Piercing");
    const armoured = work(as(fighter, "Monk", 5, { armor: "Leather Armor", weapons: ["Spear"], fighting_style: "" }), rules);
    expect(armoured.weapons[0].notes).toMatch(/^Uses Str/);
  });

  it("limits Expertise by class and level", () => {
    const rogue = { ...fighter, skill_picks: ["stealth", "acrobatics", "perception", "deception"] };
    expect(work(as(rogue, "Rogue", 1, { expertise: ["stealth", "acrobatics"] }), rules).expertise.ok).toBe(true);
    expect(work(as(rogue, "Rogue", 5, { expertise: ["stealth", "acrobatics", "perception"] }), rules).expertise.ok).toBe(false);
    expect(work({ ...fighter, expertise: ["athletics"] }, rules).expertise.ok).toBe(false);
  });
});

describe("the character", () => {
  it("keeps damage taken and your own rows through every change", () => {
    let ch = apply(blank, fighter, rules);
    ch.hp.current = 5;
    ch.features.push({ name: "Improved Critical", source: "Fighter (Champion) 3", description: "" });
    ch = apply(ch, levelUp(buildOf(ch), rules, null)!.build, rules);
    expect([ch.hp.current, ch.hp.max]).toEqual([15, 24]);
    expect(ch.features.some((f) => f.name === "Improved Critical")).toBe(true);
    expect(JSON.stringify(apply(ch, buildOf(ch), rules))).toBe(JSON.stringify(ch));
  });

  it("gains HP on level up as the SRD says: the fixed value, or a roll with a minimum of 1", () => {
    // A Wizard with Con 3 (-4): the fixed value 4 - 4 gains nothing; a rolled 1 still gains 1.
    const frail = as(fighter, "Wizard", 1, { human_feat: "", fighting_style: "", base: { ...fighter.base, con: 3 }, background_bonus: {} });
    const hp = (b: Build) => work(b, rules).hp.value;
    expect(hp(levelUp(frail, rules, null)!.build) - hp(frail)).toBe(0);
    expect(hp(levelUp(frail, rules, 1)!.build) - hp(frail)).toBe(1);
  });

  it("leaves a sheet alone when its class isn't in the rules data", () => {
    const ch = apply(blank, fighter, rules);
    expect(apply(ch, buildOf(ch), { ...rules, classes: [] })).toBe(ch);
  });

  it("starts from a hand-made sheet's whole level", () => {
    expect(startBuild({ ...blank, classes: [{ name: "Fighter", subclass: "", level: 3 }, { name: "Wizard", subclass: "", level: 2 }] }, rules).level).toBe(5);
  });

  it("fills starting gear", () => {
    expect(startingGear(fighter, rules, "A", "A")).toMatchObject({ armor: "Chain Mail", gp: 18 });
  });

  it("counts spells that aren't from a feat", () => {
    const spells = [
      { level: 0, prepared: false, notes: "" }, { level: 0, prepared: false, notes: "Magic Initiate" },
      { level: 1, prepared: true, notes: "" }, { level: 1, prepared: true, notes: "Always" },
    ];
    expect(spellCounts(spells)).toEqual({ cantrips: 1, prepared: 1 });
  });
});

describe("multiclassing", () => {
  /** The build with several classes, the first being the starting class. */
  const multi = (b: Build, ...classes: [string, number][]) => withClasses(b, classes.map(([name, level]) => ({ name, level, subclass: "" })));
  const scholar = { ...fighter, base: { str: 8, dex: 14, con: 14, int: 8, wis: 14, cha: 15 }, background_bonus: { cha: 2, wis: 1 }, armor: "None (unarmored)", shield: false, weapons: [] };

  it("reads a build saved before multiclassing as one class", () => {
    const old = buildOf({ ...blank, build: { class: "Rogue", level: 3, subclass: "Thief" } });
    expect(old.classes).toEqual([{ name: "Rogue", level: 3, subclass: "Thief" }]);
    expect([old.class, old.level, old.subclass]).toEqual(["Rogue", 3, "Thief"]);
  });

  it("uses the Multiclass Spellcaster table, but each class prepares by its own (the SRD's Ranger 4 / Sorcerer 3)", () => {
    const s = work(multi(scholar, ["Ranger", 4], ["Sorcerer", 3]), rules);
    expect(s.slots.slice(0, 4)).toEqual([4, 3, 2, 0]);
    expect(s.casters.map((c) => [c.name, c.prepared, c.cantrips, c.highest])).toEqual([["Ranger", 5, 0, 1], ["Sorcerer", 6, 4, 2]]);
    expect(highestSpellLevel(s)).toBe(2);
  });

  it("uses a class's own slots when it's the only one with Spellcasting", () => {
    expect(work(multi(fighter, ["Fighter", 3], ["Paladin", 1]), rules).slots.slice(0, 2)).toEqual([2, 0]);
  });

  it("takes the full Hit Die only at level 1, and pools Hit Dice by size", () => {
    const b = multi(fighter, ["Fighter", 1], ["Wizard", 1]);
    expect(work(b, rules).hp.value).toBe(22); // d10 10 + Con 2, then d6 average 4 + Con 2, Tough 4
    expect(apply(blank, b, rules).hit_dice.total).toBe("1d10 + 1d6");
    expect(apply(blank, multi(fighter, ["Fighter", 2], ["Paladin", 3]), rules).hit_dice.total).toBe("5d10");
  });

  it("gives a later class only its multiclass proficiencies", () => {
    const wizardFirst = multi({ ...fighter, armor: "Leather Armor", shield: true, weapons: ["Longsword"] }, ["Wizard", 1], ["Fighter", 1]);
    const s = work(wizardFirst, rules);
    expect(s.saves).toEqual(rules.classes.find((c) => c.name === "Wizard")!.saves);
    expect(s.weapons[0].proficient).toBe(true); // Martial weapons from Fighter
    expect(s.ac.how).toContain("Shield 2");
    expect(s.proficiencies.weapons).toContain("Martial weapons (Fighter)");
    // Cleric taken later gives no weapons: the longsword stays unproficient.
    expect(work(multi(wizardFirst, ["Wizard", 1], ["Cleric", 1]), rules).weapons[0].proficient).toBe(false);
  });

  it("doesn't add Extra Attack up across classes", () => {
    expect(work(multi(fighter, ["Fighter", 5], ["Paladin", 5]), rules).attacksPerAction.value).toBe(2);
    expect(work(multi(fighter, ["Fighter", 11], ["Paladin", 5]), rules).attacksPerAction.value).toBe(3);
  });

  it("warns, without stopping it, when a primary ability is under 13", () => {
    const s = work(multi(fighter, ["Fighter", 1], ["Wizard", 1]), rules);
    expect(s.warnings.join(" ")).toContain("Wizard needs Intelligence 13");
    expect(work(multi(scholar, ["Sorcerer", 1], ["Bard", 1]), rules).warnings.join(" ")).not.toContain("Multiclassing needs");
  });

  it("adds a class on level up, and levels up any of them", () => {
    const up = levelUp(fighter, rules, null, "Wizard")!;
    expect(up.build.classes.map((c) => [c.name, c.level])).toEqual([["Fighter", 1], ["Wizard", 1]]);
    expect(up.build.level).toBe(2);
    expect(up.entry.class).toBe("Wizard 1");
    expect(up.entry.hp).toBe(8); // d6 average 4 + Con 2 + Tough 2
    const again = levelUp(up.build, rules, null, "Fighter")!;
    expect(again.build.classes.map((c) => c.level)).toEqual([2, 1]);
  });

  it("keeps a Warlock's Pact Magic apart from another class's spell slots", () => {
    const ch = apply(blank, multi(scholar, ["Warlock", 1], ["Sorcerer", 1]), rules);
    expect(ch.spellcasting.slots[1]).toEqual({ max: 2, used: 0 });
    expect(ch.resources.find((r) => r.name.startsWith("Pact Magic"))).toMatchObject({ name: "Pact Magic slots (level 1)", max: 1, reset: "short" });
  });

  it("saves several classes so older versions leave them alone, and reads them back", () => {
    const ch = apply(blank, multi(fighter, ["Fighter", 3], ["Wizard", 2]), rules);
    expect(ch.build).toMatchObject({ class: "", subclass: "", level: 5 }); // versions before multiclassing need a class to rewrite it
    expect(isBuilt(ch)).toBe(true);
    expect(buildOf(ch).classes.map((c) => [c.name, c.level])).toEqual([["Fighter", 3], ["Wizard", 2]]);
    expect(buildOf(ch).class).toBe("Fighter");
    expect(JSON.stringify(apply(ch, buildOf(ch), rules))).toBe(JSON.stringify(ch)); // nothing changes on reopening
    expect(apply(blank, fighter, rules).build).toMatchObject({ class: "Fighter" }); // one class: as before
  });

  it("tidies a saved list: each class once, 20 levels at most", () => {
    const b = buildOf({ ...blank, build: { classes: [{ name: "Fighter", level: 15 }, { name: "Fighter", level: 2 }, { name: "Wizard", level: 10 }] } });
    expect(b.classes.map((c) => [c.name, c.level])).toEqual([["Fighter", 15], ["Wizard", 5]]);
    expect(b.level).toBe(20);
  });

  it("takes each class's skill picks from its own list", () => {
    const fr = (skill_picks: string[]) => work({ ...multi(fighter, ["Fighter", 1], ["Ranger", 1]), skill_picks }, rules).skillPicks;
    // Fighter 2 from the Fighter list, Ranger 1 from the Ranger list, the Human's 1 from any.
    expect(fr(["perception", "insight", "stealth", "arcana"]).ok).toBe(true);
    const rangerOnly = fr(["investigation", "nature", "stealth", "arcana"]);
    expect(rangerOnly.ok).toBe(false);
    expect(rangerOnly.text).toContain("Fighter");
  });

  it("puts each class's Expertise where that class allows", () => {
    const rw = (expertise: string[]) => work({ ...multi(fighter, ["Rogue", 1], ["Wizard", 2]), skill_picks: ["stealth", "acrobatics", "perception", "arcana"], expertise }, rules).expertise;
    expect(rw(["stealth", "acrobatics", "arcana"]).ok).toBe(true); // Rogue 2 anywhere, Wizard 1 on Arcana
    expect(rw(["stealth", "acrobatics", "perception"]).ok).toBe(false); // nothing on the Wizard's list
  });

  it("keeps each class's Channel Divinity apart", () => {
    const s = work(multi(scholar, ["Cleric", 2], ["Paladin", 3]), rules);
    expect(s.resources.filter((r) => r.name.startsWith("Channel Divinity")).map((r) => r.name)).toEqual(["Channel Divinity (Cleric)", "Channel Divinity (Paladin)"]);
  });

  it("keeps spent Pact Magic slots when their level goes up", () => {
    let ch = apply(blank, multi(scholar, ["Warlock", 2], ["Sorcerer", 1]), rules);
    ch.resources.find((r) => r.name.startsWith("Pact Magic"))!.current = 0;
    ch = apply(ch, levelUp(buildOf(ch), rules, null, "Warlock")!.build, rules);
    expect(ch.resources.filter((r) => r.name.startsWith("Pact Magic"))).toEqual([expect.objectContaining({ name: "Pact Magic slots (level 2)", current: 0 })]);
  });

  it("keeps both classes when starting from a hand-made multiclass sheet", () => {
    const b = startBuild({ ...blank, classes: [{ name: "Fighter", subclass: "", level: 3 }, { name: "Wizard", subclass: "", level: 2 }] }, rules);
    expect(b.classes.map((c) => [c.name, c.level])).toEqual([["Fighter", 3], ["Wizard", 2]]);
  });
});
