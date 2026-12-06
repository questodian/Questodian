import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rules } from "../test/rules";
import type { Character } from "../types";
import {
  FEATURE, MULTICLASS_SLOTS, addBack, keptPicks, listsFor, setFeatureOption, setInvocations, offListSpells, setPicks, setChoiceAbility, apply, buildOf, grantNotes, handOver, madeBy, changeClass, overlapNotes, classSpells, spellClassOf, canStep, cantPrepare, enforceSpells, isBuilt, removeClass, levelUp, setStyle, spellProblems, styleOf, pickBackground, resetScores, startBuild, startingGear, step, withClasses, work, type Build, type Rules,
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
  species: "Human", background: "Soldier", human_feat: "Tough", fighting_styles: { Fighter: "Defense" },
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
    const monk = work(as(fighter, "Monk", 5, { armor: "None (unarmored)", shield: false, weapons: ["Dagger"], fighting_styles: {},
      base: { str: 10, dex: 16, con: 12, int: 8, wis: 15, cha: 8 }, background_bonus: {} }), rules);
    expect(monk.ac.value).toBe(15);
    expect(monk.weapons[0].damage).toBe("1d8+3 Piercing");
    const armoured = work(as(fighter, "Monk", 5, { armor: "Leather Armor", weapons: ["Spear"], fighting_styles: {} }), rules);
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
    const frail = as(fighter, "Wizard", 1, { human_feat: "", fighting_styles: {}, base: { ...fighter.base, con: 3 }, background_bonus: {} });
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

  it("counts spells that aren't a feature's, by their tag alone", () => {
    const s = work(as(fighter, "Wizard", 1, { fighting_styles: {} }), rules);
    const spells = [
      { name: "a", level: 0, prepared: false, notes: "", srd_id: "", class: "Wizard" }, { name: "b", level: 0, prepared: false, notes: "", srd_id: "", class: "feature" },
      { name: "c", level: 1, prepared: true, notes: "", srd_id: "", class: "Wizard" }, { name: "d", level: 1, prepared: true, notes: "Always", srd_id: "", class: "feature" },
      { name: "e", level: 1, prepared: true, notes: "Magic Initiate", srd_id: "", class: "Wizard" }, // notes alone don't make it a feature's
    ];
    expect(classSpells(spells, s).map((c) => [c.cantrips, c.prepared])).toEqual([[1, 2]]);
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
    expect(Math.max(...s.casters.map((c) => c.highest))).toBe(2);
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

  it("keeps what's left of each Hit Die size through level ups, and adds new dice unspent", () => {
    let ch = apply(blank, multi(fighter, ["Fighter", 3]), rules);
    ch.hit_dice = { total: "3d10", remaining: 1, by_die: { d10: 1 } }; // two d10s spent
    ch = apply(ch, levelUp(buildOf(ch), rules, null, "Wizard")!.build, rules);
    expect(ch.hit_dice).toEqual({ total: "3d10 + 1d6", remaining: 2, by_die: { d10: 1, d6: 1 } });
    ch = apply(ch, levelUp(buildOf(ch), rules, null, "Fighter")!.build, rules);
    expect(ch.hit_dice.by_die).toEqual({ d10: 2, d6: 1 });
    // Removing the Wizard takes its dice away.
    ch = apply(ch, removeClass(buildOf(ch), 1), rules);
    expect(ch.hit_dice).toEqual({ total: "4d10", remaining: 2, by_die: { d10: 2 } });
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

  it("saves several classes and reads them back", () => {
    const ch = apply(blank, multi(fighter, ["Fighter", 3], ["Wizard", 2]), rules);
    expect(ch.build).toMatchObject({ class: "Fighter", level: 5, classes: [{ name: "Fighter", level: 3, subclass: "" }, { name: "Wizard", level: 2, subclass: "" }] });
    expect(isBuilt(ch)).toBe(true);
    expect(buildOf(ch).classes.map((c) => [c.name, c.level])).toEqual([["Fighter", 3], ["Wizard", 2]]);
    expect(JSON.stringify(apply(ch, buildOf(ch), rules))).toBe(JSON.stringify(ch)); // nothing changes on reopening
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

  it("gives each class its own Fighting Style, never the same one twice", () => {
    const pf = multi({ ...fighter, fighting_styles: {} }, ["Paladin", 2], ["Fighter", 1]);
    expect(work(pf, rules).warnings.join(" ")).toContain("Pick a Fighting Style for each of Paladin and Fighter");
    let b = setStyle(setStyle(pf, "Paladin", "Defense"), "Fighter", "Archery");
    const s = work(b, rules);
    expect(s.features.filter((f) => f.name.startsWith("Fighting Style:")).map((f) => `${f.name} · ${f.source}`))
      .toEqual(["Fighting Style: Defense · Paladin", "Fighting Style: Archery · Fighter"]);
    expect(s.ac.value).toBe(19); // chain mail 16 + shield 2 + Defense 1, once
    b = setStyle(b, "Fighter", "Defense");
    expect(work(b, rules).warnings.join(" ")).toContain("Defense is taken twice");
  });

  describe("spells, class by class", () => {
    const rs = multi(scholar, ["Ranger", 4], ["Sorcerer", 3]);
    const s = work(rs, rules);
    const spell = (name: string, level: number, cls: string, prepared = true) => ({ name, level, prepared, notes: "", srd_id: "", class: cls });
    /** The spells as the player's edit: all of them new, so all of them checked. */
    const edited = (spells: ReturnType<typeof spell>[]) => enforceSpells([], spells, s);

    it("holds each class to its own number: no borrowing another's", () => {
      const ranger = Array.from({ length: 6 }, (_, i) => spell(`R${i}`, 1, "Ranger"));
      const kept = edited(ranger);
      expect(kept.filter((x) => x.prepared)).toHaveLength(5); // Ranger 4 prepares 5, though Sorcerer has room
      expect(cantPrepare(spell("R6", 1, "Ranger", false), kept, s)).toContain("You've prepared 5 Ranger spells");
      expect(cantPrepare(spell("S1", 1, "Sorcerer", false), kept, s)).toBe("");
    });

    it("holds each class to the spell levels it reaches alone, whatever the slots", () => {
      expect(s.slots[2]).toBe(2); // level 3 slots from the multiclass table
      expect(edited([spell("Homebrew", 2, "Ranger")])[0].prepared).toBe(false); // Ranger 4: level 1 only
      expect(edited([spell("Homebrew", 3, "Sorcerer")])[0].prepared).toBe(false); // Sorcerer 3: up to 2
      expect(edited([spell("Homebrew", 2, "Sorcerer")])[0].prepared).toBe(true);
      expect(spellProblems([spell("Fireball", 3, "Sorcerer", false)], s)).toEqual(["Sorcerer can only have spells up to level 2: Fireball (3)."]);
    });

    it("can't be talked past its limits by a spell's notes", () => {
      // A new row on a sheet with several casting classes has no class yet; "feat" in its notes
      // doesn't make it a feature's.
      const sneaky = { ...spell("Shield", 1, ""), notes: "from a feat, honest" };
      expect(spellClassOf(sneaky, s)).toBe("");
      expect(edited([sneaky])[0].prepared).toBe(false);
    });

    it("needs a class for every spell, and a feature's spells don't count", () => {
      expect(edited([spell("Shield", 1, "")])[0].prepared).toBe(false);
      expect(spellProblems([spell("Shield", 1, "")], s)[0]).toContain("Choose the class for Shield");
      const fromFeat = { ...spell("Bless", 1, FEATURE), notes: "" };
      expect(edited([fromFeat])[0].prepared).toBe(true);
      // Notes can't exempt a spell that has a class.
      expect(edited([{ ...spell("Bless", 2, "Ranger"), notes: "feat" }])[0].prepared).toBe(false);
    });

    it("counts cantrips per class", () => {
      const cantrips = Array.from({ length: 5 }, (_, i) => spell(`C${i}`, 0, "Sorcerer", false));
      expect(spellProblems(cantrips, s)).toEqual(["Sorcerer: 5 cantrips, but Sorcerer knows 4."]);
    });

    it("keeps a caster's spells, each with its class, when a second casting class comes in", () => {
      let ch = apply(blank, as(scholar, "Sorcerer", 3), rules);
      ch.spellcasting.spells = [spell("Magic Missile", 1, "Sorcerer"), spell("Mirror Image", 2, "Sorcerer")];
      ch = apply(ch, levelUp(buildOf(ch), rules, null, "Cleric")!.build, rules);
      expect(ch.spellcasting.spells.map((x) => [x.name, x.class, x.prepared])).toEqual([["Magic Missile", "Sorcerer", true], ["Mirror Image", "Sorcerer", true]]);
    });
  });

  it("doesn't pass one class's Fighting Style to another, and removing a class takes its style", () => {
    // Paladin 1 / Fighter 1: only the Fighter has a style yet. Its Dueling stays the Fighter's
    // when the Paladin reaches level 2 and gets one of its own.
    let b = setStyle(multi({ ...fighter, fighting_styles: {} }, ["Paladin", 1], ["Fighter", 1]), "Fighter", "Dueling");
    b = levelUp(b, rules, null, "Paladin")!.build;
    expect([styleOf(b, "Paladin"), styleOf(b, "Fighter")]).toEqual(["", "Dueling"]);
    expect(work(b, rules).warnings.join(" ")).toContain("Pick a Fighting Style for Paladin");
    b = setStyle(b, "Paladin", "Defense");
    const gone = removeClass(b, 1);
    expect(gone.fighting_styles).toEqual({ Paladin: "Defense" });
  });

  it("shows what a score lacks to multiclass, and what it is now", () => {
    expect(work(multi(fighter, ["Fighter", 1], ["Wizard", 1]), rules).warnings.join(" ")).toContain("Wizard needs Intelligence 13 (you have 8)");
  });

  it("leaves prepared spells alone when a sheet opens, and shows what breaks the rules", () => {
    // A hand-made Wizard / Cleric switched to the builder: its spells have no class yet.
    const hand = { ...blank, classes: [{ name: "Wizard", subclass: "", level: 3 }, { name: "Cleric", subclass: "", level: 2 }],
      spellcasting: { ability: "int", slots: {}, spells: [
        { name: "Shield", level: 1, prepared: true, notes: "", srd_id: "" },
        { name: "Bless", level: 1, prepared: true, notes: "Cleric. Level 1 enchantment", srd_id: "" },
        { name: "Sleep", level: 1, prepared: true, notes: "Cast it to defeat the guards", srd_id: "" },
      ] } } as unknown as Character;
    const ch = apply(hand, startBuild(hand, rules), rules);
    expect(ch.spellcasting.spells.map((x) => [x.name, x.class ?? "", x.prepared])).toEqual([["Shield", "", true], ["Bless", "", true], ["Sleep", "", true]]);
    expect(spellProblems(ch.spellcasting.spells, work(buildOf(ch), rules)).join(" ")).toContain("Choose the class for Shield, Bless, Sleep");
  });

  it("checks only the spells an edit changes", () => {
    const s = work(multi(scholar, ["Ranger", 4], ["Sorcerer", 3]), rules);
    const old = [{ name: "Too high", level: 2, prepared: true, notes: "", srd_id: "", class: "Ranger" }];
    const added = { name: "Also too high", level: 2, prepared: true, notes: "", srd_id: "", class: "Ranger" };
    expect(enforceSpells(old, [...old, added], s).map((x) => x.prepared)).toEqual([true, false]);
  });

  describe("Armor Class without armor, and features that don't add up", () => {
    // Dex 14 (+2), Con 16 (+3), Wis 12 (+1), Cha 16 (+3).
    const bare = { ...fighter, method: "rolled" as const, base: { str: 10, dex: 14, con: 16, int: 8, wis: 12, cha: 16 }, background_bonus: {},
      armor: "None (unarmored)", shield: false, weapons: [], fighting_styles: {}, human_feat: "" };
    const ac = (b: Build) => work(b, rules).ac;

    it("gives Unarmored Defense from the first class only: a later class's isn't gained", () => {
      const bm = multi(bare, ["Barbarian", 1], ["Monk", 1]);
      expect(ac(bm).value).toBe(15); // Barbarian's: 10 + Dex 2 + Con 3 (the Monk's would be 13)
      const mb = multi(bare, ["Monk", 1], ["Barbarian", 1]);
      expect(ac(mb).value).toBe(13); // Monk's: 10 + Dex 2 + Wis 1; the Barbarian's isn't gained
      const s = work(mb, rules);
      expect(s.warnings.join(" ")).toContain("Barbarian doesn't give you Unarmored Defense: you have it from Monk already");
      expect(s.features.find((f) => f.name === "Unarmored Defense" && f.source === "Barbarian 1")?.description).toContain("Not gained");
    });

    it("works out Draconic Resilience beside Unarmored Defense, and uses the highest", () => {
      const draconic = (b: Build) => changeClass(b, b.classes.findIndex((c) => c.name === "Sorcerer"), { subclass: "Draconic Sorcery" });
      // Monk 1 / Sorcerer 3: Monk 13, Draconic 10 + 2 + Cha 3 = 15.
      const ms = draconic(multi(bare, ["Monk", 1], ["Sorcerer", 3]));
      expect(ac(ms)).toMatchObject({ value: 15 });
      expect(ac(ms).how).toContain("Draconic Resilience");
      // Barbarian 1 / Sorcerer 3: Barbarian 15 and Draconic 15 tie; the Barbarian's (first) is kept.
      expect(ac(draconic(multi(bare, ["Barbarian", 1], ["Sorcerer", 3])))).toMatchObject({ value: 15 });
      // Not before Sorcerer level 3, and HP +1 per Sorcerer level from 3.
      expect(ac(draconic(multi(bare, ["Monk", 1], ["Sorcerer", 2])))).toMatchObject({ value: 13 });
      const plain = work(multi(bare, ["Monk", 1], ["Sorcerer", 3]), rules).hp.value;
      expect(work(ms, rules).hp.value - plain).toBe(3);
    });

    it("marks Extra Attack from a second class as redundant, and Thirsting Blade beside it", () => {
      const s = work(multi(fighter, ["Fighter", 5], ["Paladin", 5]), rules);
      const extra = s.features.filter((f) => f.name === "Extra Attack");
      expect(extra[0].description).toContain("attack twice");
      expect(extra[1].description).toBe("Redundant: Extra Attack from two classes doesn't add up (you have it from Fighter 5).");
      const blade = [{ name: "Thirsting Blade", source: "Warlock invocation", description: "" }];
      expect(overlapNotes(blade, s)[0]).toContain("doesn't add an attack (you make 2)");
      expect(overlapNotes(blade, work(multi(fighter, ["Fighter", 4], ["Warlock", 5]), rules))).toEqual([]);
    });
  });

  it("keeps both classes when starting from a hand-made multiclass sheet", () => {
    const b = startBuild({ ...blank, classes: [{ name: "Fighter", subclass: "", level: 3 }, { name: "Wizard", subclass: "", level: 2 }] }, rules);
    expect(b.classes.map((c) => [c.name, c.level])).toEqual([["Fighter", 3], ["Wizard", 2]]);
  });
});

describe("proficiencies", () => {
  it("lists a tool once when the class and the background both give it", () => {
    const rogue = withClasses({ ...fighter, background: "Wayfarer" }, [{ name: "Rogue", level: 1, subclass: "" }]);
    expect(work(rogue, rules).proficiencies.tools).toBe("Thieves' Tools");
  });
});

describe("unarmed strikes", () => {
  it("deal 1 + Str, at least 0 (rules: Damage and Healing)", () => {
    const weak = (str: number) => work(as({ ...fighter, method: "rolled", base: { ...fighter.base, str }, background_bonus: {} }, "Wizard"), rules).unarmed.damage;
    expect(weak(8)).toBe("0 Bludgeoning");
    expect(weak(3)).toBe("0 Bludgeoning");
    expect(weak(12)).toBe("2 Bludgeoning");
  });
});

describe("the Multiclass Spellcaster table", () => {
  it("matches the SRD's, as transcribed in scripts/srd_sections", () => {
    const md = readFileSync(new URL("../../../scripts/srd_sections/5.2.1-multiclassing.md", import.meta.url), "utf8");
    const rows = [...md.matchAll(/^\| (\d+) \|((?: [\d—]+ \|){9})$/gm)].map((m) => m[2].split("|").map((x) => x.trim()).filter(Boolean)
      .map((x) => (x === "—" ? 0 : Number(x))));
    expect(rows).toHaveLength(20);
    expect(MULTICLASS_SLOTS.map((r) => Array.from({ length: 9 }, (_, i) => r[i] ?? 0))).toEqual(rows);
  });
});

describe("spells a class, subclass or species gives (always prepared)", () => {
  /** One class at a level, with a subclass, unarmored. */
  const as = (name: string, level: number, subclass = "", more: Partial<Build> = {}) =>
    withClasses({ ...fighter, armor: "None (unarmored)", shield: false, weapons: [], ...more }, [{ name, level, subclass }]);
  const names = (ch: Character) => ch.spellcasting.spells.map((x) => x.name);
  const withSpells = (spells: Character["spellcasting"]["spells"]) => ({ ...blank, spellcasting: { ability: "", slots: {}, spells } }) as Character;
  const life = as("Cleric", 3, "Life Domain");

  it("adds a subclass's spells from the class level each comes at, for that class, not counted", () => {
    const ch = apply(blank, life, rules);
    expect(names(ch)).toEqual(["Bless", "Cure Wounds", "Aid", "Lesser Restoration"]);
    expect(ch.spellcasting.spells.every((x) => x.class === "Cleric" && x.prepared && x.srd_id.startsWith("spells/"))).toBe(true);
    const s = work(life, rules);
    expect(classSpells(ch.spellcasting.spells, s)[0].prepared).toBe(0);
    expect(grantNotes(ch.spellcasting.spells, s, madeBy(ch))).toEqual([]);
    expect(work(as("Cleric", 2, "Life Domain"), rules).granted).toEqual([]);
  });

  it("knows a subclass whatever its case; any other name is homebrew and gives nothing", () => {
    expect(work(as("Cleric", 3, " life domain "), rules).granted).toHaveLength(4);
    expect(work(as("Cleric", 3, "Light Domain"), rules).granted).toEqual([]);
  });

  it("lists the spells a level up brings", () => {
    const gained = levelUp(as("Cleric", 4, "Life Domain"), rules, null)!.entry.gained.join(" ");
    expect(gained).toContain("Always prepared now");
    expect(gained).toContain("Mass Healing Word (Life Domain Spells (Cleric 5))");
  });

  it("removes the spells it added when the subclass changes, and keeps the player's own", () => {
    let ch = apply(blank, life, rules);
    ch = { ...ch, spellcasting: { ...ch.spellcasting, spells: [...ch.spellcasting.spells, { name: "Guidance", level: 0, prepared: false, notes: "", srd_id: "spells/guidance", class: "Cleric" }] } };
    ch = apply(ch, as("Cleric", 3, "Light Domain"), rules);
    expect(names(ch)).toEqual(["Guidance"]);
  });

  it("takes a spell the player had as the granted one, says so, and leaves it theirs", () => {
    const mine = { name: "Bless", level: 1, prepared: false, notes: "mine", srd_id: "spells/bless", class: "Cleric" };
    const ch = apply(withSpells([mine]), life, rules);
    expect(ch.spellcasting.spells.filter((x) => x.name === "Bless")).toEqual([{ ...mine, prepared: true }]);
    expect(grantNotes(ch.spellcasting.spells, work(life, rules), madeBy(ch)).map((n) => n.text).join(" ")).toContain("Bless: you already had this spell");
    expect(names(apply(ch, as("Cleric", 3, ""), rules))).toEqual(["Bless"]);
  });

  it("takes an older sheet's spell added with '+ From a feature' as the class's", () => {
    const old = withSpells([{ name: "Speak with Animals", level: 1, prepared: true, notes: "", srd_id: "spells/speak-with-animals", class: FEATURE }]);
    expect(apply(old, as("Druid", 1), rules).spellcasting.spells).toEqual([{ ...old.spellcasting.spells[0], class: "Druid" }]);
  });

  it("informs rather than forces: one unticked or removed stays so, with a note and a way back", () => {
    let ch = apply(blank, life, rules);
    ch = { ...ch, spellcasting: { ...ch.spellcasting, spells: ch.spellcasting.spells.filter((x) => x.name !== "Aid").map((x) => (x.name === "Bless" ? { ...x, prepared: false } : x)) } };
    ch = apply(ch, buildOf(ch), rules);
    expect(names(ch)).toEqual(["Bless", "Cure Wounds", "Lesser Restoration"]);
    expect(ch.spellcasting.spells[0].prepared).toBe(false);
    const notes = grantNotes(ch.spellcasting.spells, work(buildOf(ch), rules), madeBy(ch));
    expect(notes.map((n) => n.text)).toContain("Bless is always prepared (Life Domain Spells (Cleric 3)), though it's unticked here.");
    expect(notes.find((n) => n.restore)?.restore?.name).toBe("Aid");
  });

  it("never takes a lineage with no name as the one chosen", () => {
    const elf = rules.species.find((s) => s.name === "Elf")!;
    const odd: Rules = { ...rules, species: rules.species.map((s) => (s === elf ? { ...elf, choices: [...elf.choices!, { name: "", text: "", darkvision: 300, extra_speed: 0, granted_spells: [] }] } : s)) };
    const s = work(as("Wizard", 1, "", { species: "Elf", lineage: "" }), odd);
    expect(s.darkvision.value).toBe(60);
    expect(s.warnings.join(" ")).toContain("Pick your");
  });

  it("adds Circle of the Land's spells for the land type chosen, and asks for one", () => {
    const land = as("Druid", 3, "Circle of the Land");
    expect(work(land, rules).warnings.join(" ")).toContain("Choose a land type for Circle of the Land");
    let ch = apply(blank, { ...land, spell_options: { Druid: "Arid" } }, rules);
    expect(names(ch)).toEqual(["Fire Bolt", "Burning Hands", "Speak with Animals", "Blur"]);
    ch = apply(ch, { ...buildOf(ch), spell_options: { Druid: "Polar" } }, rules);
    expect(names(ch)).toEqual(["Ray of Frost", "Fog Cloud", "Speak with Animals", "Hold Person"]);
    expect(classSpells(ch.spellcasting.spells, work(buildOf(ch), rules))[0]).toMatchObject({ cantrips: 0, prepared: 0 });
  });

  it("opens the Cleric, Druid and Wizard lists to a Bard from level 10 (Magical Secrets)", () => {
    const bard = (level: number) => work(as("Bard", level), rules).casters[0];
    expect(bard(9).lists).toEqual(["Bard"]);
    expect(bard(10)).toMatchObject({ lists: ["Bard", "Cleric", "Druid", "Wizard"], listsFrom: ["Magical Secrets"] });
    // As a later class too: by the Bard's level, not the character's.
    const multi = work(withClasses(as("Fighter", 1), [{ name: "Fighter", level: 10, subclass: "" }, { name: "Bard", level: 9, subclass: "" }]), rules);
    expect(multi.casters.find((c) => c.name === "Bard")!.lists).toEqual(["Bard"]);
  });

  it("keeps a Bard's cantrips on the Bard list after Magical Secrets, and flags spells off its lists", () => {
    const at = (level: number) => work(as("Bard", level), rules);
    const c10 = at(10).casters[0];
    expect(listsFor(c10, 0)).toEqual(["Bard"]);
    expect(listsFor(c10, 3)).toEqual(["Bard", "Cleric", "Druid", "Wizard"]);
    const lists: Record<string, string[]> = { guidance: ["Cleric", "Druid"], revivify: ["Cleric", "Paladin"], fireball: ["Sorcerer", "Wizard"] };
    const spell = (name: string, level: number) => ({ name, level, prepared: true, notes: "", srd_id: name.toLowerCase(), class: "Bard" });
    const off = (level: number) => offListSpells([spell("Guidance", 0), spell("Revivify", 3), spell("Fireball", 3)], at(level), (id) => lists[id]);
    expect(off(9)).toHaveLength(3);
    expect(off(9)[1]).toBe("Revivify is a Cleric, Paladin spell, not on the Bard list Bard 9 prepares from.");
    // From 10 the level 1+ spells are fine; the cantrip still isn't, and says why.
    expect(off(10)).toEqual([
      "Guidance is a Cleric, Druid spell, not on the Bard list Bard 10 prepares from (Magical Secrets is for level 1+ spells; cantrips come from the Bard list).",
    ]);
    // A spell with no lists known (homebrew) isn't flagged.
    expect(offListSpells([spell("Homebrew", 1)], at(9), () => undefined)).toEqual([]);
  });

  it("gives a Circle of the Land Druid Natural Recovery's two uses from Druid level 6", () => {
    const natural = (level: number) => work(as("Druid", level, "Circle of the Land"), rules).resources.filter((r) => r.name.startsWith("Natural Recovery"));
    expect(natural(5)).toEqual([]);
    const at7 = natural(7);
    expect(at7.map((r) => [r.name, r.max, r.reset])).toEqual([
      ["Natural Recovery (free Circle spell)", 1, "long"],
      ["Natural Recovery (spell slots)", 1, "long"],
    ]);
    expect(at7[1].how).toContain("combined level of up to 4 (half your Druid level 7, rounded up), none of level 6 or higher");
    expect(work(as("Druid", 7, ""), rules).resources.some((r) => r.name.startsWith("Natural Recovery"))).toBe(false);
  });

  it("gives a Fiend Warlock's spells as Warlock spells, though they aren't on its list", () => {
    const fiend = as("Warlock", 5, "Fiend Patron");
    const ch = apply(blank, fiend, rules);
    const s = work(fiend, rules);
    const fireball = ch.spellcasting.spells.find((x) => x.name === "Fireball")!;
    expect(fireball.class).toBe("Warlock");
    expect(cantPrepare(fireball, ch.spellcasting.spells, s)).toBe("");
    expect(spellProblems(ch.spellcasting.spells, s)).toEqual([]);
  });

  it("gives a lineage's spells at character levels 1, 3 and 5, each with a free cast, in the ability chosen", () => {
    const drow = as("Fighter", 3, "", { species: "Elf", lineage: "Drow", human_feat: "" });
    expect(work(drow, rules).warnings.join(" ")).toContain("Choose the ability your Drow spells use");
    const ch = apply(blank, { ...drow, spell_ability: "cha" }, rules);
    expect(ch.spellcasting.spells.map((x) => [x.name, x.class])).toEqual([["Dancing Lights", FEATURE], ["Faerie Fire", FEATURE]]);
    expect(ch.resources.find((r) => r.name === "Faerie Fire (free cast)")).toMatchObject({ max: 1, reset: "long" });
    expect(work({ ...drow, spell_ability: "cha" }, rules).granted.every((g) => g.ability === "cha")).toBe(true);
  });

  it("gives a Forest Gnome Speak with Animals, free as many times as the Proficiency Bonus", () => {
    const ch = apply(blank, as("Fighter", 5, "", { species: "Gnome", lineage: "Forest Gnome", human_feat: "" }), rules);
    expect(names(ch)).toEqual(["Minor Illusion", "Speak with Animals"]);
    expect(ch.resources.find((r) => r.name === "Speak with Animals (free cast)")?.max).toBe(3);
  });

  it("gives class features' spells: the Paladin's Divine Smite, with a free cast", () => {
    const ch = apply(blank, as("Paladin", 2), rules);
    expect(names(ch)).toEqual(["Divine Smite"]);
    expect(ch.resources.find((r) => r.name === "Divine Smite (free cast)")).toMatchObject({ max: 1, reset: "long" });
  });

  it("keeps notes, ticks and removals through a subclass typed letter by letter, or a level lost and regained", () => {
    let ch = apply(blank, life, rules);
    ch = { ...ch, spellcasting: { ...ch.spellcasting, spells: ch.spellcasting.spells
      .filter((x) => x.name !== "Aid").map((x) => (x.name === "Bless" ? { ...x, prepared: false, notes: "my note" } : x)) } };
    ch = apply(ch, buildOf(ch), rules);
    for (const typed of ["Life Domai", "Life Domain"]) ch = apply(ch, as("Cleric", 3, typed), rules);
    for (const level of [2, 3]) ch = apply(ch, as("Cleric", level, "Life Domain"), rules);
    expect(ch.spellcasting.spells.map((x) => [x.name, x.prepared, x.notes])).toEqual([
      ["Bless", false, "my note"], ["Cure Wounds", true, ""], ["Lesser Restoration", true, ""],
    ]);
    expect(grantNotes(ch.spellcasting.spells, work(buildOf(ch), rules), madeBy(ch)).find((n) => n.restore)?.restore?.name).toBe("Aid");
  });

  it("gives a spell it took over back its own class and tick when the grant goes", () => {
    const feat = { name: "Bless", level: 1, prepared: false, notes: "Magic Initiate", srd_id: "spells/bless", class: FEATURE };
    let ch = apply(withSpells([feat]), life, rules);
    expect(ch.spellcasting.spells.find((x) => x.name === "Bless")).toMatchObject({ class: "Cleric", prepared: true });
    ch = apply(ch, as("Cleric", 3, ""), rules);
    expect(ch.spellcasting.spells).toEqual([feat]);
  });

  it("puts a spell added back after the player removed it in the builder's keeping again", () => {
    let ch = apply(blank, life, rules);
    ch = { ...ch, spellcasting: { ...ch.spellcasting, spells: ch.spellcasting.spells.filter((x) => x.name !== "Aid") } };
    ch = apply(ch, buildOf(ch), rules);
    const note = grantNotes(ch.spellcasting.spells, work(buildOf(ch), rules), madeBy(ch)).find((n) => n.restore)!;
    ch = apply(addBack(ch, note.restore!), buildOf(ch), rules);
    expect(names(ch)).toContain("Aid");
    expect(madeBy(ch).removed).toBeUndefined();
    expect(names(apply(ch, as("Cleric", 3, ""), rules))).toEqual([]);
  });

  it("leaves a spell the player adds themselves theirs, even one they'd removed as granted", () => {
    let ch = apply(blank, life, rules);
    ch = { ...ch, spellcasting: { ...ch.spellcasting, spells: ch.spellcasting.spells.filter((x) => x.name !== "Bless") } };
    ch = apply(ch, as("Cleric", 3, ""), rules);
    const mine = { name: "Bless", level: 1, prepared: true, notes: "my own", srd_id: "spells/bless", class: "Cleric" };
    ch = { ...ch, spellcasting: { ...ch.spellcasting, spells: [mine] } };
    for (const sub of ["Life Domain", "Light Domain"]) ch = apply(ch, as("Cleric", 3, sub), rules);
    expect(ch.spellcasting.spells).toEqual([mine]);
  });

  it("passes over what the builder saved when it's damaged", () => {
    const damaged = { ...blank, build: { ...life, made: { features: [], attacks: [], resources: [], adopted: ["spells/bless|Cleric"], removed: 5, parked: [null] } } } as unknown as Character;
    expect(() => apply(damaged, buildOf(damaged), rules)).not.toThrow();
  });

  it("works with a subclass added on the Rules data page without spells", () => {
    const mud = { ...rules, subclasses: [...rules.subclasses!, { name: "Circle of Mud", class: "Druid", option_label: "Mud", options: ["Wet", "Dry"] }] } as Rules;
    const b = as("Druid", 3, "Circle of Mud");
    expect(() => apply(blank, b, mud)).not.toThrow();
    expect(levelUp(b, mud, null)).not.toBeNull();
  });

  it("keeps build fields it doesn't know, from a newer version", () => {
    const newer = { ...blank, build: { ...life, from_the_future: { a: 1 } } } as unknown as Character;
    expect((buildOf(newer) as unknown as Record<string, unknown>).from_the_future).toEqual({ a: 1 });
  });

  it("comes out the same when worked out again", () => {
    const b = { ...life, species: "Elf", lineage: "Drow", human_feat: "", spell_ability: "wis" as const };
    const once = apply(blank, b, rules);
    expect(apply(once, buildOf(once), rules)).toEqual(once);
  });
});

describe("spells the player chooses for a feature (Spells you choose)", () => {
  const as = (name: string, level: number, subclass = "", more: Partial<Build> = {}) =>
    withClasses({ ...buildOf(blank), species: "Human", background: "Soldier", ...more }, [{ name, level, subclass }]);
  const sp = (name: string, level: number) => ({ name, level, srd_id: `spells/${name.toLowerCase().replace(/[’']/g, "").replace(/ /g, "-")}` });
  const names = (ch: Character) => ch.spellcasting.spells.map((x) => x.name);
  const slot = (b: Build, source: string, key: string) => work(b, rules).choices.find((c) => c.source === source && c.key === key)!;

  it("gives Magic Initiate's cantrips and spell, with a free cast and the ability chosen for them", () => {
    let b = as("Fighter", 1, "", { background: "Sage", base: { str: 15, dex: 13, con: 14, int: 12, wis: 10, cha: 8 } });
    expect(work(b, rules).warnings.join(" ")).toContain("Magic Initiate (Wizard) (background, Sage): choose 2 Wizard cantrips");
    b = setPicks(b, "feat:Magic Initiate (Wizard)", "cantrips", [sp("Fire Bolt", 0), sp("Mage Hand", 0)]);
    b = setPicks(b, "feat:Magic Initiate (Wizard)", "spell", [sp("Shield", 1)]);
    let s = work(b, rules);
    expect(s.granted.filter((g) => g.chosen).map((g) => [g.name, g.class])).toEqual([["Fire Bolt", FEATURE], ["Mage Hand", FEATURE], ["Shield", FEATURE]]);
    expect(s.resources.find((r) => r.name === "Shield (free cast)")).toMatchObject({ max: 1, reset: "long" });
    expect(s.warnings.join(" ")).toContain("Choose the ability Magic Initiate (Wizard)'s spells use");
    b = setChoiceAbility(b, "feat:Magic Initiate (Wizard)", "int");
    s = work(b, rules);
    expect(s.featureCasting).toEqual([{ source: "Magic Initiate (Wizard)", ability: "int", dc: 8 + 2 + 1, attack: 2 + 1, spells: ["Fire Bolt", "Mage Hand", "Shield"] }]);
    expect(s.warnings.join(" ")).not.toContain("Magic Initiate");
    const ch = apply(blank, b, rules);
    expect(names(ch)).toEqual(["Fire Bolt", "Mage Hand", "Shield"]);
    expect(ch.spellcasting.spells.find((x) => x.name === "Shield")).toMatchObject({ prepared: true, class: FEATURE });
    expect(apply(ch, buildOf(ch), rules)).toEqual(ch);
  });

  it("keeps two Magic Initiates apart, each with its own ability; the same one twice is warned", () => {
    let b = as("Fighter", 1, "", { background: "Acolyte", human_feat: "Magic Initiate (Wizard)" });
    b = setChoiceAbility(setChoiceAbility(b, "feat:Magic Initiate (Wizard)", "int"), "feat:Magic Initiate (Cleric)", "wis");
    b = setPicks(setPicks(b, "feat:Magic Initiate (Wizard)", "spell", [sp("Shield", 1)]), "feat:Magic Initiate (Cleric)", "spell", [sp("Bless", 1)]);
    const s = work(b, rules);
    expect(s.featureCasting.map((f) => [f.source, f.ability, f.spells])).toEqual([["Magic Initiate (Cleric)", "wis", ["Bless"]], ["Magic Initiate (Wizard)", "int", ["Shield"]]]);
    expect(work({ ...b, human_feat: "Magic Initiate (Cleric)" }, rules).warnings.join(" ")).toContain("Your background already gives Magic Initiate (Cleric)");
  });

  it("holds Magical Discoveries to what the Bard has slots for, counted as Bard spells but not toward its numbers", () => {
    let b = as("Bard", 6, "College of Lore");
    b = setPicks(b, "subclass:College of Lore", "discoveries", [sp("Fireball", 3), sp("Polymorph", 4)]);
    expect(slot(b, "subclass:College of Lore", "discoveries").maxLevel).toBe(3);
    const s = work(b, rules);
    expect(s.granted.filter((g) => g.chosen).map((g) => [g.name, g.class])).toEqual([["Fireball", "Bard"]]);
    expect(s.warnings.join(" ")).toContain("Magical Discoveries (College of Lore): choose 2 spells of level 0 (cantrip) to 3 from the Cleric, Druid or Wizard lists (1 chosen)");
    const ch = apply(blank, b, rules);
    expect(classSpells(ch.spellcasting.spells, s)[0]).toMatchObject({ prepared: 0 });
    // At Bard 7, level 4 fits: the kept pick comes in.
    expect(work({ ...b, ...withClasses(b, [{ name: "Bard", level: 7, subclass: "College of Lore" }]) }, rules).granted.some((g) => g.name === "Polymorph")).toBe(true);
  });

  it("gives Mystic Arcanum's spells from Warlock 11, 13…, castable once a Long Rest without a slot", () => {
    let b = as("Warlock", 13);
    b = setPicks(setPicks(b, "class:Warlock", "arcanum-6", [sp("Eyebite", 6)]), "class:Warlock", "arcanum-7", [sp("Finger of Death", 7)]);
    const s = work(b, rules);
    expect(s.granted.filter((g) => g.chosen).map((g) => [g.name, g.always])).toEqual([["Eyebite", false], ["Finger of Death", false]]);
    expect(s.resources.find((r) => r.name === "Eyebite (free cast)")).toMatchObject({ max: 1, reset: "long" });
    const ch = apply(blank, b, rules);
    expect(spellProblems(ch.spellcasting.spells, s)).toEqual([]);
    expect(ch.spellcasting.spells.find((x) => x.name === "Eyebite")).toMatchObject({ prepared: true, class: "Warlock" });
    // A level lower, the level 7 one isn't used but is kept for when it's back.
    const lower = withClasses(b, [{ name: "Warlock", level: 12, subclass: "" }]);
    expect(work(lower, rules).granted.map((g) => g.name)).not.toContain("Finger of Death");
    expect(lower.choices["class:Warlock"].spells!["arcanum-7"]).toHaveLength(1);
    expect(names(apply(ch, lower, rules))).not.toContain("Finger of Death");
  });

  it("casts Spell Mastery's at will (no uses) and Signature Spells once a Short Rest each", () => {
    let b = as("Wizard", 20);
    b = setPicks(b, "class:Wizard", "mastery-1", [sp("Magic Missile", 1)]);
    b = setPicks(b, "class:Wizard", "signature", [sp("Fireball", 3), sp("Fly", 3)]);
    const s = work(b, rules);
    expect(s.granted.find((g) => g.name === "Magic Missile")).toMatchObject({ atWill: true, always: true, class: "Wizard" });
    expect(s.resources.some((r) => r.name.startsWith("Magic Missile"))).toBe(false);
    expect(s.resources.find((r) => r.name === "Fly (free cast)")).toMatchObject({ max: 1, reset: "short" });
    expect(s.warnings.join(" ")).toContain("Spell Mastery (Wizard): choose a level 2 Wizard spell, cast as an Action, from your spellbook");
  });

  it("takes a spell from the spellbook as the chosen one without a note that it was had already", () => {
    let b = as("Wizard", 18);
    const book = { name: "Magic Missile", level: 1, prepared: false, notes: "", srd_id: "spells/magic-missile", class: "Wizard" };
    b = setPicks(b, "class:Wizard", "mastery-1", [sp("Magic Missile", 1)]);
    const ch = apply({ ...blank, spellcasting: { ...blank.spellcasting, spells: [book] } }, b, rules);
    expect(ch.spellcasting.spells).toEqual([{ ...book, prepared: true }]);
    expect(grantNotes(ch.spellcasting.spells, work(b, rules), madeBy(ch))).toEqual([]);
  });

  it("swaps the High Elf's Prestidigitation for the Wizard cantrip chosen, and back", () => {
    const elf = as("Fighter", 1, "", { species: "Elf", lineage: "High Elf", spell_ability: "int" });
    expect(work(elf, rules).warnings.join(" ")).not.toContain("Elven Lineage");
    const swapped = setPicks(elf, "lineage:High Elf", "cantrip", [sp("Fire Bolt", 0)]);
    let ch = apply(blank, swapped, rules);
    expect(names(ch)).toEqual(["Fire Bolt"]);
    ch = apply(ch, setPicks(buildOf(ch), "lineage:High Elf", "cantrip", []), rules);
    expect(names(ch)).toEqual(["Prestidigitation"]);
  });

  it("asks for each choice when a level brings it, and says when one can be swapped", () => {
    const at10 = as("Warlock", 10);
    const up = levelUp(at10, rules, null, "Warlock")!;
    expect(up.entry.todo).toContain("Mystic Arcanum: choose a level 6 Warlock spell (Spells you choose).");
    const picked = setPicks(up.build, "class:Warlock", "arcanum-6", [sp("Eyebite", 6)]);
    expect(levelUp(picked, rules, null, "Warlock")!.entry.todo).toContain("You can replace one of your Mystic Arcanum spells with another that fits (Spells you choose).");
  });

  it("counts the same spell picked twice once, so the choice isn't full", () => {
    const b = setPicks(as("Fighter", 1, "", { background: "Sage" }), "feat:Magic Initiate (Wizard)", "cantrips", [sp("Fire Bolt", 0), sp("Fire Bolt", 0)]);
    expect(keptPicks(slot(b, "feat:Magic Initiate (Wizard)", "cantrips"))).toEqual([sp("Fire Bolt", 0)]);
    expect(work(b, rules).warnings.join(" ")).toContain("choose 2 Wizard cantrips (1 chosen)");
  });

  it("doesn't ask again for a choice already made when its level comes back", () => {
    let b = as("Warlock", 12);
    b = setPicks(setPicks(b, "class:Warlock", "arcanum-6", [sp("Eyebite", 6)]), "class:Warlock", "arcanum-7", [sp("Finger of Death", 7)]);
    expect(levelUp(b, rules, null, "Warlock")!.entry.todo.join(" ")).not.toContain("choose a level 7");
  });

  it("lists a spell two features give under the first, and says it's one spell", () => {
    let b = as("Fighter", 1, "", { species: "Elf", lineage: "High Elf", spell_ability: "wis", background: "Sage" });
    b = setChoiceAbility(setPicks(b, "feat:Magic Initiate (Wizard)", "cantrips", [sp("Prestidigitation", 0), sp("Fire Bolt", 0)]), "feat:Magic Initiate (Wizard)", "int");
    const s = work(b, rules);
    // The lineage's one spell is the same Prestidigitation: it's under Magic Initiate, with Intelligence.
    expect(s.featureCasting.map((f) => [f.source, f.ability, f.spells])).toEqual([["Magic Initiate (Wizard)", "int", ["Prestidigitation", "Fire Bolt"]]]);
    expect(s.warnings.join(" ")).toContain("Prestidigitation comes from Magic Initiate (Wizard) (background, Sage, your choice) and");
  });

  it("forgets a class's picks when the class is removed", () => {
    let b = withClasses(as("Fighter", 1), [{ name: "Fighter", level: 1, subclass: "" }, { name: "Warlock", level: 11, subclass: "" }]);
    b = setPicks(b, "class:Warlock", "arcanum-6", [sp("Eyebite", 6)]);
    expect(removeClass(b, 1).choices["class:Warlock"]).toBeUndefined();
  });

  it("reads an older build without choices, and leaves out damaged ones", () => {
    expect(buildOf({ ...blank, build: { classes: [{ name: "Warlock", level: 11, subclass: "" }] } }).choices).toEqual({});
    const damaged = buildOf({ ...blank, build: { choices: { "class:Warlock": { spells: { "arcanum-6": [{ name: 3 }, sp("Eyebite", 6)], x: "no" }, ability: "luck" }, y: 4 } } });
    expect(damaged.choices).toEqual({ "class:Warlock": { spells: { "arcanum-6": [sp("Eyebite", 6)] } } });
    expect(keptPicks({ ...slot(as("Warlock", 11), "class:Warlock", "arcanum-6"), picks: [sp("Eyebite", 6), sp("True Seeing", 6)] })).toEqual([sp("Eyebite", 6)]);
  });
});

describe("roles and Fighting Style options (Divine Order, Primal Order, Blessed Warrior)", () => {
  const as = (name: string, level: number, more: Partial<Build> = {}) =>
    withClasses({ ...buildOf(blank), species: "Human", background: "Soldier", ...more }, [{ name, level, subclass: "" }]);
  const sp = (name: string, level: number) => ({ name, level, srd_id: `spells/${name.toLowerCase().replace(/ /g, "-")}` });

  it("asks for Divine Order, and gives Protector's Heavy armor and Martial weapons", () => {
    const cleric = as("Cleric", 1, { armor: "Plate Armor", weapons: ["Longsword"] });
    let s = work(cleric, rules);
    expect(s.warnings).toContain("Choose your Divine Order (Cleric): Protector or Thaumaturge.");
    expect(s.warnings.join(" ")).toContain("Not trained in this armor");
    expect(s.weapons[0].proficient).toBe(false);
    s = work(setFeatureOption(cleric, "Cleric", "Divine Order", "Protector"), rules);
    expect(s.warnings.join(" ")).not.toContain("Divine Order");
    expect(s.warnings.join(" ")).not.toContain("Not trained in this armor");
    expect(s.weapons[0].proficient).toBe(true);
    expect(s.proficiencies.armor).toContain("Heavy armor (Protector)");
    expect(s.proficiencies.weapons).toContain("Martial weapons (Protector)");
  });

  it("gives Thaumaturge one more Cleric cantrip and its Wisdom bonus (at least +1) to Arcana and Religion", () => {
    const low = { str: 10, dex: 10, con: 10, int: 10, wis: 8, cha: 10 };
    const plain = work(as("Cleric", 1, { base: low }), rules);
    const thaum = work(setFeatureOption(as("Cleric", 1, { base: low }), "Cleric", "Divine Order", "Thaumaturge"), rules);
    expect(thaum.casters[0].cantrips).toBe(plain.casters[0].cantrips + 1);
    // Wisdom 8 is −1: the bonus is +1, its minimum.
    expect(thaum.skills.arcana.bonus).toBe(plain.skills.arcana.bonus + 1);
    expect(thaum.skills.religion.bonus).toBe(plain.skills.religion.bonus + 1);
    expect(thaum.skills.nature.bonus).toBe(plain.skills.nature.bonus);
    // A background skill stays the background's (Acolyte: Insight and Religion).
    const acolyte = work(setFeatureOption(as("Cleric", 1, { base: low, background: "Acolyte" }), "Cleric", "Divine Order", "Thaumaturge"), rules);
    expect(acolyte.skills.religion).toMatchObject({ from: "Background", extra: "Thaumaturge +1" });
  });

  it("gives a Cleric taken later its Divine Order too, and drops it with the class", () => {
    let b = withClasses(as("Fighter", 1), [{ name: "Fighter", level: 1, subclass: "" }, { name: "Cleric", level: 1, subclass: "" }]);
    b = setFeatureOption(b, "Cleric", "Divine Order", "Thaumaturge");
    expect(work(b, rules).casters.find((c) => c.name === "Cleric")!.cantrips).toBe(work(as("Cleric", 1), rules).casters[0].cantrips + 1);
    expect(removeClass(b, 1).feature_options.Cleric).toBeUndefined();
  });

  it("asks for Primal Order on the level up that brings it", () => {
    const up = levelUp(withClasses(as("Fighter", 1), [{ name: "Fighter", level: 1, subclass: "" }]), rules, null, "Druid")!;
    expect(up.entry.todo).toContain("Choose your Primal Order: Magician or Warden.");
  });

  it("gives Warden Medium armor, and Magician its bonus to Arcana and Nature, not passive scores", () => {
    const druid = as("Druid", 1, { armor: "Scale Mail" });
    expect(work(setFeatureOption(druid, "Druid", "Primal Order", "Warden"), rules).proficiencies.armor).toContain("Medium armor (Warden)");
    const mage = work(setFeatureOption(druid, "Druid", "Primal Order", "Magician"), rules);
    expect([mage.skills.arcana.extra, mage.skills.nature.extra, mage.skills.religion.extra]).toEqual(["Magician +1", "Magician +1", undefined]);
  });

  it("reads an older build without roles, and leaves out damaged ones", () => {
    expect(buildOf({ ...blank, build: {} }).feature_options).toEqual({});
    expect(buildOf({ ...blank, build: { feature_options: { Cleric: { "Divine Order": "Protector", x: 3 }, Druid: ["Warden"] } } }).feature_options)
      .toEqual({ Cleric: { "Divine Order": "Protector" } });
  });

  it("offers Druidic Warrior to a Ranger, with its Druid cantrips, and names it in the level-up to-do", () => {
    const up = levelUp(as("Ranger", 1), rules, null, "Ranger")!;
    expect(up.entry.todo.join(" ")).toContain("Choose a Fighting Style for Ranger (or Druidic Warrior)");
    const s = work(setStyle(as("Ranger", 2), "Ranger", "Druidic Warrior"), rules);
    expect(s.choices.find((c) => c.key === "druidic-warrior")).toMatchObject({ owner: "Ranger", rule: { lists: ["Druid"], count: 2 } });
    // An edit of the Ranger from before its choices: the style is there but has no spells; say so.
    const old = { ...rules, classes: rules.classes.map((c) => (c.name === "Ranger" ? { ...c, spell_choices: [] } : c)) };
    expect(work(setStyle(as("Ranger", 2), "Ranger", "Druidic Warrior"), old).warnings.join(" ")).toContain("the rules data has no spells for it to choose");
  });

  it("gives Blessed Warrior's two Cleric cantrips as Paladin spells with Charisma, only while it's the Fighting Style", () => {
    let b = as("Paladin", 2);
    expect(work(b, rules).choices.some((c) => c.key === "blessed-warrior")).toBe(false);
    b = setStyle(b, "Paladin", "Blessed Warrior");
    expect(work(b, rules).warnings.join(" ")).toContain("Blessed Warrior (Paladin): choose 2 Cleric cantrips");
    b = setPicks(b, "class:Paladin", "blessed-warrior", [sp("Guidance", 0), sp("Sacred Flame", 0)]);
    const s = work(b, rules);
    expect(s.granted.filter((g) => g.chosen).map((g) => [g.name, g.class])).toEqual([["Guidance", "Paladin"], ["Sacred Flame", "Paladin"]]);
    expect(s.casters[0].ability).toBe("cha");
    const ch = apply(blank, b, rules);
    expect(spellProblems(ch.spellcasting.spells, s)).toEqual([]);
    // Another style: the cantrips go (kept in the build, unused).
    expect(work(setStyle(b, "Paladin", "Defense"), rules).granted.some((g) => g.name === "Guidance")).toBe(false);
  });
});

describe("Eldritch Invocations", () => {
  const as = (level: number, more: Partial<Build> = {}) =>
    withClasses({ ...buildOf(blank), species: "Human", background: "Soldier", ...more }, [{ name: "Warlock", level, subclass: "" }]);
  const sp = (name: string, level: number) => ({ name, level, srd_id: `spells/${name.toLowerCase().replace(/ /g, "-")}` });

  it("counts them by the Warlock's Invocations column, and asks for more on a level up", () => {
    expect(work(as(1), rules).warnings).toContain("Eldritch Invocations: 0 chosen, Warlock 1 has 1: choose 1 more.");
    expect(work(setInvocations(as(1), [{ name: "Pact of the Blade" }]), rules).warnings.join(" ")).not.toContain("Eldritch Invocations:");
    const up = levelUp(setInvocations(as(1), [{ name: "Pact of the Blade" }]), rules, null, "Warlock")!;
    expect(up.entry.todo).toContain("Choose 2 more Eldritch Invocations (3 in all).");
    expect(up.entry.todo).toContain("You can replace one of your Eldritch Invocations with another you qualify for (not one another needs).");
  });

  it("warns about prerequisites, repeats and a missing pick, without refusing them", () => {
    const b = setInvocations(as(5), [{ name: "Thirsting Blade" }, { name: "Witch Sight" }, { name: "Armor of Shadows" }, { name: "Armor of Shadows" }, { name: "Agonizing Blast" }]);
    const w = work(b, rules).warnings;
    expect(w).toContain("Thirsting Blade needs the Pact of the Blade invocation.");
    expect(w).toContain("Witch Sight needs Warlock level 15.");
    expect(w).toContain("Armor of Shadows is taken twice: it can be taken only once.");
    expect(w).toContain("Agonizing Blast: choose its cantrip.");
    const twice = setInvocations(as(5), [{ name: "Agonizing Blast", pick: "Eldritch Blast" }, { name: "Agonizing Blast", pick: "Eldritch Blast" }]);
    expect(work(twice, rules).warnings).toContain("Agonizing Blast: each one is for a different cantrip (Eldritch Blast is taken twice).");
  });

  it("gives an invocation's spell without a slot, and Gift of the Depths' once a Long Rest", () => {
    const s = work(setInvocations(as(5), [{ name: "Armor of Shadows" }, { name: "Gift of the Depths" }]), rules);
    expect(s.granted.find((g) => g.name === "Mage Armor")).toMatchObject({ class: "Warlock", noSlot: true, always: false });
    expect(s.granted.find((g) => g.name === "Water Breathing")).toMatchObject({ noSlot: false });
    expect(s.resources.find((r) => r.name === "Water Breathing (free cast)")).toMatchObject({ max: 1, reset: "long" });
    expect(s.features.find((f) => f.name === "Armor of Shadows")).toMatchObject({ source: "Warlock invocation" });
  });

  it("opens Pact of the Tome's three cantrips and two rituals from any list, as Warlock spells", () => {
    let b = setInvocations(as(1), [{ name: "Pact of the Tome" }]);
    const slots = work(b, rules).choices.filter((c) => c.rule.option === "Pact of the Tome");
    expect(slots.map((c) => [c.key, c.rule.count, c.rule.lists, c.rule.ritual, c.rule.change])).toEqual([
      ["tome-cantrips", 3, [], false, "rest"], ["tome-rituals", 2, [], true, "rest"],
    ]);
    b = setPicks(b, "class:Warlock", "tome-rituals", [sp("Find Familiar", 1)]);
    expect(work(b, rules).granted.find((g) => g.name === "Find Familiar")).toMatchObject({ class: "Warlock", chosen: true });
    expect(work(setInvocations(b, [{ name: "Pact of the Chain" }]), rules).choices.some((c) => c.key === "tome-cantrips")).toBe(false);
  });

  it("gives Lessons of the First Ones' Origin feat, and warns about one you have", () => {
    const b = setInvocations(as(2, { background: "Sage" }), [{ name: "Lessons of the First Ones", pick: "Alert" }, { name: "Lessons of the First Ones", pick: "Magic Initiate (Wizard)" }]);
    const s = work(b, rules);
    expect(s.features.find((f) => f.name === "Alert")).toMatchObject({ source: "Lessons of the First Ones" });
    expect(s.warnings).toContain("Lessons of the First Ones: you have Magic Initiate (Wizard) already: choose a different Origin feat.");
  });

  it("gives Skilled's picks again from Lessons, and labels each feat by where it comes from", () => {
    const one = work(as(2, { background: "Noble" }), rules);
    const two = work(setInvocations(as(2, { background: "Noble" }), [{ name: "Lessons of the First Ones", pick: "Skilled" }]), rules);
    expect(two.skillPicks.allowed).toBe(one.skillPicks.allowed + 3);
    expect(two.features.filter((f) => f.name === "Skilled").map((f) => f.source)).toEqual(["Background (Noble)", "Lessons of the First Ones"]);
  });

  it("warns when a Tome pick is a spell an invocation gives already", () => {
    let b = setInvocations(as(3), [{ name: "Pact of the Chain" }, { name: "Pact of the Tome" }]);
    b = setPicks(b, "class:Warlock", "tome-rituals", [sp("Find Familiar", 1), sp("Alarm", 1)]);
    expect(work(b, rules).warnings.join(" ")).toContain("Find Familiar comes from Pact of the Chain (Eldritch Invocation) and Pact of the Tome (Warlock, your choice): it's one spell on the sheet. Picking a different spell gives you both.");
  });

  it("reads an older build without invocations, and leaves out damaged ones", () => {
    expect(buildOf({ ...blank, build: {} }).invocations).toEqual([]);
    expect(buildOf({ ...blank, build: { invocations: [{ name: "Witch Sight", pick: 3 }, "x", { name: "" }, { name: "Agonizing Blast", pick: "Eldritch Blast" }] } }).invocations)
      .toEqual([{ name: "Witch Sight" }, { name: "Agonizing Blast", pick: "Eldritch Blast" }]);
  });
});

describe("names the rules data doesn't have (Not in the SRD)", () => {
  const notes = (b: Build, r: Rules = rules) => work(b, r).warnings.filter((w) => w.startsWith("Not in the SRD") || w.includes("hidden on the Rules data page"));
  const paladin = (level: number, subclass: string) => withClasses({ ...buildOf(blank), species: "Human", background: "Soldier" }, [{ name: "Paladin", level, subclass }]);

  it("says a typed-in subclass adds nothing, from the level the class takes one, and names the rules data's", () => {
    expect(notes(paladin(3, "Oath of the Unknown"))).toEqual([
      "Not in the SRD: Oath of the Unknown (Paladin subclass) isn't in the 2024 SRD (5.2.1) or your rules data, so the sheet adds none of its features or spells. "
        + "Add them yourself (Features & Traits, Spellcasting), or add the subclass on the Rules data page. The rules data's Paladin subclass is Oath of Devotion.",
    ]);
    expect(notes(paladin(2, "Oath of the Unknown"))).toEqual([]);
    expect(notes(paladin(3, " oath of devotion "))).toEqual([]);
  });

  it("calls an SRD entry hidden on the Rules data page hidden, not missing from the SRD", () => {
    const hid = { ...rules, subclasses: (rules.subclasses ?? []).filter((x) => x.name !== "Oath of Devotion"), hidden: { subclasses: ["Oath of Devotion"] } };
    expect(notes(paladin(3, "Oath of Devotion"), hid)[0]).toMatch(/^Oath of Devotion \(Paladin subclass\) is hidden on the Rules data page, so the sheet adds none/);
  });

  it("says a 2014 Draconic subclass still gets Draconic Resilience", () => {
    const b = withClasses({ ...buildOf(blank), species: "Human", background: "Soldier" }, [{ name: "Sorcerer", level: 3, subclass: "Draconic Bloodline" }]);
    expect(notes(b)[0]).toContain("adds none of its features or spells (except Draconic Resilience, which it works out from the name)");
  });

  it("says a feat or Fighting Style the sheet applies by name is still applied, so it isn't added twice", () => {
    const noTough = { ...rules, feats: rules.feats.filter((f) => f.name !== "Tough"), hidden: { feats: ["Tough"] } };
    expect(notes(fighter, noTough)).toEqual(["The feat Tough (Human feat) is hidden on the Rules data page; the sheet still applies it (it's built in), so don't add it again."]);
    expect(notes({ ...fighter, fighting_styles: { Fighter: "Blind Fighting" } })).toEqual([
      "Not in the SRD: the Fighting Style Blind Fighting (Fighter) isn't in the 2024 SRD (5.2.1) or your rules data, so the sheet works out none of it. Add what it gives yourself, or add it on the Rules data page.",
    ]);
  });

  it("reads a damaged build's weapons as names only", () => {
    expect(buildOf({ ...blank, build: { weapons: ["Longsword", { name: "Dagger" }, 3] } }).weapons).toEqual(["Longsword"]);
  });

  it("says so for a lineage, armor or weapon it doesn't have, once each", () => {
    const b = { ...fighter, species: "Elf", lineage: "Moon Elf", human_feat: "", armor: "Mithral Plate", weapons: ["Longsword", "Lightsaber", "Lightsaber"] };
    const w = work(b, rules).warnings;
    expect(w).toContain("Not in the SRD: Moon Elf isn't an elven lineage of the Elf in the 2024 SRD (5.2.1) or your rules data, so the sheet adds none of its traits or spells. Pick another in the Elven lineage list (or none), or add it on the Rules data page.");
    expect(w.some((x) => x.startsWith("Pick your elven lineage"))).toBe(false);
    expect(w.filter((x) => x.includes("Mithral Plate"))).toHaveLength(1);
    expect(w.filter((x) => x.includes("Lightsaber"))).toEqual(["Not in the SRD: the weapon Lightsaber isn't in the 2024 SRD (5.2.1) or your rules data, so it has no attack on the sheet. Add it under Other attacks, or add it on the Rules data page."]);
    // Blessed Warrior, the default armor and Lessons' feats aren't flagged.
    expect(notes(setStyle(withClasses(b, [{ name: "Paladin", level: 2, subclass: "" }]), "Paladin", "Blessed Warrior")).some((x) => x.includes("Fighting Style"))).toBe(false);
    expect(notes(fighter)).toEqual([]);
  });
});

describe("what features give (SRD 5.2.1)", () => {
  const one = (name: string, level: number, more: Partial<Build> = {}, subclass = "") =>
    withClasses({ ...fighter, fighting_styles: {}, ...more }, [{ name, level, subclass }]);

  it("gives heavy armor no Dex, even a negative one", () => {
    expect(work({ ...fighter, base: { ...fighter.base, dex: 8 }, shield: false, fighting_styles: {} }, rules).ac.value).toBe(16);
  });

  it("notes Great Weapon Fighting on two-handed and versatile melee weapons only", () => {
    const s = work({ ...fighter, fighting_styles: { Fighter: "Great Weapon Fighting" }, weapons: ["Greatsword", "Longsword", "Shortbow", "Dagger"] }, rules);
    const gwf = s.weapons.map((w) => w.notes.includes("GWF"));
    expect(gwf).toEqual([true, true, false, false]);
    expect(s.features.find((f) => f.name === "Fighting Style: Great Weapon Fighting")?.description).toContain("1 or 2 on a damage die as a 3");
    expect(s.warnings.some((w) => w.includes("Great Weapon Fighting"))).toBe(false);
  });

  it("works out a Light weapon's off-hand damage, with the modifier under Two-Weapon Fighting", () => {
    const off = (style: string) => work({ ...fighter, fighting_styles: { Fighter: style }, weapons: ["Shortsword"] }, rules).weapons[0].notes;
    expect(off("Defense")).toMatch(/off-hand 1d6($| ·)/);
    expect(off("Two-Weapon Fighting")).toContain("off-hand 1d6+3");
  });

  it("adds Rage Damage, Sneak Attack and the Champion's Critical Hit range to attacks", () => {
    expect(work(one("Barbarian", 9, { weapons: ["Greataxe"], armor: "Hide Armor" }), rules).weapons[0].notes).toContain("Rage +3");
    expect(work(one("Rogue", 5, { weapons: ["Rapier", "Club"] }), rules).weapons.map((w) => w.notes.includes("Sneak Attack +3d6"))).toEqual([true, false]);
    expect(work(one("Fighter", 3, {}, "Champion"), rules).weapons[0].notes).toContain("Critical Hit on 19–20");
    expect(work(one("Fighter", 15, {}, "Champion"), rules).weapons[0].notes).toContain("Critical Hit on 18–20");
  });

  it("lists subclass features by name, with the SRD's text and the class's own", () => {
    const f = work(one("Fighter", 3, {}, "Champion"), rules).features;
    expect(f.find((x) => x.name === "Improved Critical")?.description).toContain("19 or 20");
    expect(f.some((x) => x.name === "Subclass feature")).toBe(false);
    expect(f.find((x) => x.name === "Second Wind")?.description).toContain("1d10");
  });

  it("adds saving throws from Disciplined Survivor and Slippery Mind, and works out Aura of Protection", () => {
    expect(work(one("Monk", 14, { armor: "None (unarmored)", shield: false }), rules).saves).toEqual(["str", "dex", "con", "int", "wis", "cha"]);
    expect(work(one("Rogue", 15), rules).saves).toEqual(["dex", "int", "wis", "cha"]);
    const paladin = work(one("Paladin", 6, { base: { ...fighter.base, cha: 16 } }), rules);
    expect(paladin.aura.value).toBe(3);
    expect(paladin.features.find((x) => x.name === "Aura of Protection")?.description).toContain("+3 to saving throws");
  });

  it("counts Primal Knowledge's and Bonus Proficiencies' skills", () => {
    expect(work(one("Barbarian", 3), rules).skillPicks.allowed).toBe(work(one("Barbarian", 2), rules).skillPicks.allowed + 1);
    expect(work(one("Bard", 3, {}, "College of Lore"), rules).skillPicks.allowed).toBe(work(one("Bard", 3), rules).skillPicks.allowed + 3);
  });

  it("adds the languages features give", () => {
    expect(work(one("Rogue", 1), rules).proficiencies.languages).toBe("Common, Thieves' Cant + 3 of your choice");
    expect(work(one("Druid", 1), rules).proficiencies.languages).toBe("Common, Druidic + 2 of your choice");
    expect(work(one("Ranger", 2), rules).proficiencies.languages).toBe("Common + 4 of your choice");
  });

  it("gives Roving's Speed and Climb and Swim Speeds", () => {
    const ranger = work(one("Ranger", 6, { armor: "Leather Armor", shield: false }), rules);
    expect(ranger.speed.value).toBe(40);
    expect(ranger.otherSpeeds.value).toBe("Climb 40 ft, Swim 40 ft");
    expect(work(one("Ranger", 18), rules).senses.value).toBe("Blindsight 30 ft");
  });

  it("lists Damage Resistances from the species, lineage and subclass", () => {
    expect(work({ ...fighter, species: "Dwarf" }, rules).resistances.value.map((r) => r.type)).toEqual(["Poison"]);
    expect(work({ ...fighter, species: "Tiefling", lineage: "Infernal" }, rules).resistances.value.map((r) => r.type)).toEqual(["Fire"]);
    const land = one("Druid", 10, { spell_options: { Druid: "Polar" } }, "Circle of the Land");
    expect(work(land, rules).resistances.value.map((r) => r.type)).toEqual(["Cold"]);
    const draconic = one("Sorcerer", 6, {}, "Draconic Sorcery");
    expect(work(draconic, rules).warnings).toContain("Choose the damage type for Elemental Affinity (Sorcerer).");
    expect(work(setFeatureOption(draconic, "Sorcerer", "Elemental Affinity", "Acid"), rules).resistances.value.map((r) => r.type)).toEqual(["Acid"]);
  });

  it("counts the uses features give, from the level they start", () => {
    const names = (b: Build) => work(b, rules).resources.map((r) => r.name);
    expect(names(one("Ranger", 9))).not.toContain("Tireless");
    expect(names(one("Ranger", 10))).toContain("Tireless");
    expect(names({ ...fighter, species: "Orc" })).toContain("Relentless Endurance");
    expect(names({ ...fighter, species: "Goliath" })).not.toContain("Large Form");
    expect(names(one("Fighter", 5, { species: "Goliath" }))).toContain("Large Form");
  });
});

describe("writing features to the sheet", () => {
  const one = (name: string, level: number, more: Partial<Build> = {}, subclass = "") =>
    withClasses({ ...fighter, fighting_styles: {}, ...more }, [{ name, level, subclass }]);
  const desc = (ch: Character, name: string) => ch.features.find((f) => f.name === name)?.description ?? "";

  it("writes a description again when its numbers or choice change, unless the player changed it", () => {
    let ch = apply(blank, one("Barbarian", 1), rules);
    expect(desc(ch, "Rage")).toContain("Rage Damage +2");
    ch = apply(ch, one("Barbarian", 9), rules);
    expect(desc(ch, "Rage")).toContain("Rage Damage +3");
    ch = { ...ch, features: ch.features.map((f) => (f.name === "Rage" ? { ...f, description: "My own note" } : f)) };
    expect(desc(apply(ch, one("Barbarian", 16), rules), "Rage")).toBe("My own note");

    const cleric = apply(blank, one("Cleric", 1), rules);
    expect(desc(apply(cleric, setFeatureOption(one("Cleric", 1), "Cleric", "Divine Order", "Protector"), rules), "Divine Order")).toMatch(/^Protector: /);
  });

  it("updates text written before the builder kept fingerprints, and keeps notes on the old Subclass feature rows", () => {
    const old = {
      ...blank,
      features: [{ name: "Human traits", source: "Species", description: "" }, { name: "Subclass feature", source: "Fighter 3", description: "Crits on 19" }],
      build: { made: { features: ["Human traits|Species", "Subclass feature|Fighter 3"], attacks: [], resources: [] } },
    } as unknown as Character;
    const ch = apply(old, one("Fighter", 3, {}, "Champion"), rules);
    expect(desc(ch, "Human traits")).not.toBe("");
    expect(desc(ch, "Subclass feature")).toBe("Crits on 19");
    expect(desc(ch, "Improved Critical")).toContain("19 or 20");
  });

  it("works out languages again, unless the player wrote their own", () => {
    let ch = apply(blank, fighter, rules);
    expect(ch.proficiencies.languages).toBe("Common + 2 of your choice");
    ch = apply(ch, one("Rogue", 1), rules);
    expect(ch.proficiencies.languages).toBe("Common, Thieves' Cant + 3 of your choice");
    ch = { ...ch, proficiencies: { ...ch.proficiencies, languages: "Common, Elvish + 1 of your choice" } };
    expect(apply(ch, one("Rogue", 2), rules).proficiencies.languages).toBe("Common, Elvish + 1 of your choice");
  });

  it("gives no Rage in Heavy armor, and fills Primal Knowledge's pick from the Barbarian's list", () => {
    const heavy = work(one("Barbarian", 9, { weapons: ["Greataxe"] }), rules);
    expect(heavy.weapons[0].notes).not.toContain("Rage");
    expect(heavy.warnings).toContain("You can't Rage in Heavy armor (and a Rage ends if you put it on).");
    // A Dwarf Soldier: Athletics and Intimidation from the background, no extra skill from the species.
    const picks = (skill_picks: string[]) => work(one("Barbarian", 3, { skill_picks, species: "Dwarf", human_feat: "" }), rules).skillPicks;
    expect(picks(["nature", "perception", "survival"]).ok).toBe(true);
    expect(picks(["nature", "perception", "arcana"]).text).toContain("isn't on a list with room");
  });
});

describe("the save bonus and the defenses fields", () => {
  const one = (name: string, level: number, more: Partial<Build> = {}) =>
    withClasses({ ...fighter, fighting_styles: {}, ...more }, [{ name, level, subclass: "" }]);

  it("writes Aura of Protection into the save bonus, keeping what the player added", () => {
    const paladin = one("Paladin", 6, { base: { ...fighter.base, cha: 16 } });
    let ch = apply(blank, paladin, rules);
    expect(ch.save_bonus).toBe(3);
    ch = { ...ch, save_bonus: 4 }; // a magic item's +1 on top
    expect(apply(ch, one("Paladin", 7, { base: { ...fighter.base, cha: 18 } }), rules).save_bonus).toBe(5);
    expect(apply(blank, fighter, rules).save_bonus).toBe(0);
  });

  it("fills in resistances, immunities, senses and speeds, and keeps the player's own text", () => {
    let ch = apply(blank, { ...fighter, species: "Tiefling", lineage: "Infernal" }, rules);
    expect(ch.resistances).toBe("Fire (Infernal)");
    expect(ch.senses).toBe("Darkvision 60 ft");
    expect(ch.features.some((f) => f.name === "Resistances, senses and speeds")).toBe(false);
    ch = apply(ch, { ...fighter, species: "Dwarf" }, rules);
    expect([ch.resistances, ch.senses]).toEqual(["Poison (Dwarf)", "Darkvision 120 ft"]);
    ch = { ...ch, resistances: "Poison (Dwarf), Cold (ring)" };
    expect(apply(ch, { ...fighter, species: "Human" }, rules).resistances).toBe("Poison (Dwarf), Cold (ring)");
    const land = withClasses({ ...fighter, fighting_styles: {}, spell_options: { Druid: "Arid" } }, [{ name: "Druid", level: 10, subclass: "Circle of the Land" }]);
    expect(apply(blank, land, rules).immunities).toBe("Poisoned (Nature's Ward)");
    expect(apply(blank, one("Ranger", 6, { armor: "Leather Armor", shield: false }), rules).other_speeds).toBe("Climb 40 ft, Swim 40 ft");
  });

  it("follows the Aura down, and applying twice changes nothing", () => {
    const paladin = (level: number, cha = 16) => one("Paladin", level, { base: { ...fighter.base, cha } });
    let ch = apply(blank, paladin(6), rules);
    expect(apply(ch, paladin(6), rules).save_bonus).toBe(3);
    expect(apply(ch, paladin(5), rules).save_bonus).toBe(0);
    expect(apply(ch, paladin(6, 8), rules).save_bonus).toBe(1); // the Aura is at least +1
    ch = { ...ch, save_bonus: 4 };
    expect(apply(ch, fighter, rules).save_bonus).toBe(1); // the Paladin gone, the player's +1 stays
  });

  it("doesn't count the Aura twice when a sheet comes (back) to the builder", () => {
    const paladin = one("Paladin", 6, { base: { ...fighter.base, cha: 16 } });
    const by = (save_bonus: number) => {
      const { character, build, note } = handOver({ ...blank, save_bonus }, paladin, rules);
      return { bonus: apply(character, build, rules).save_bonus, note };
    };
    expect(by(3)).toEqual({ bonus: 3, note: expect.stringContaining("taken to include Aura of Protection (+3)") });
    expect(by(4).bonus).toBe(4);
    expect(by(0)).toEqual({ bonus: 3, note: undefined });
    // Built at level 5 (no Aura), then levelled and given the Aura by hand.
    const five = apply(blank, one("Paladin", 5, { base: { ...fighter.base, cha: 16 } }), rules);
    const typed = { ...five, save_bonus: 3 };
    const { character, build } = handOver(typed, { ...buildOf(typed), ...paladin, manual: false }, rules);
    expect(apply(character, build, rules).save_bonus).toBe(3);
  });

  it("still knows the languages the builder wrote before it kept every text field", () => {
    const rogue = one("Rogue", 1);
    const ch = apply(blank, rogue, rules);
    const old = { ...ch, build: { ...ch.build, made: { ...madeBy(ch), written: undefined, languages: ch.proficiencies.languages } } };
    expect(madeBy(old).written).toEqual({ languages: ch.proficiencies.languages });
  });
});
