// The character builder (2024 rules): the choices a player makes (`Build`) and everything worked
// out from them, with a plain-language explanation of each number.
// The rules data comes from GET /api/rules: the bundled data with the user's own edits.

import type { Ability, Attack, Character, Feature, Resource, SkillProficiency } from "../types";
import { ABILITIES, ABILITY_NAMES, hitDiceLeft, hitDicePools, modOf, profBonus, signed } from "./util";

// ------------------------------------------------------------------ rules data

export type Source = "bundled" | "edited" | "added";
export type ShortRest = "all" | "one" | "none" | { from_level: number; then: ShortRest; else: ShortRest };
export type ResourceMax =
  | { column: number }
  | { ability_mod: Ability; min: number }
  | { by_level: Record<string, number> }
  | { per_level: number }
  | { fixed: number }
  | { proficiency_bonus: true };

/** Uses a class, subclass or species gives: how many, what a Short Rest gives back, and the level
 *  they start at when the count doesn't say (one counted by an ability modifier). */
export interface UseRules { name: string; max: ResourceMax; short_rest: ShortRest; level?: number }
/** A class or subclass feature's SRD text, and the class level it comes at. */
export interface FeatureText { name: string; level: number; text: string }
export interface GearLine { item: string; qty: number }
export interface LevelRow {
  level: number;
  features: string[];
  columns: (string | number)[];
  cantrips: number;
  prepared: number;
  slots: number[];
  pact_slots: number;
  pact_level: number;
  masteries: number;
}
export interface ClassRules {
  name: string;
  hit_die: number;
  saves: Ability[];
  skill_picks: number;
  skill_options: string[] | "any";
  /** How many skills get Expertise, from each class level on ({"2": 2, "9": 4} for the Bard). */
  expertise?: Record<string, number>;
  /** The skills Expertise can go on, when the class limits it (the Wizard's Scholar). */
  expertise_options?: string[] | null;
  weapon_rule: "All" | "Simple" | "Monk" | "Rogue";
  /** Martial weapons it's trained with beyond its rule (the Rogue's Longsword). */
  extra_weapons?: string[];
  weapons_text: string;
  armor_text: string;
  armor_training: { light: boolean; medium: boolean; heavy: boolean; shield: boolean };
  spell_ability: Ability | null;
  unarmored_defense: "Barbarian" | "Monk" | null;
  tools_text: string;
  column_labels: string[];
  standard_array: number[];
  resources: UseRules[];
  /** Its features' SRD text (missing in rules data saved before they were in it). */
  feature_texts?: FeatureText[];
  /** Other classes' lists it may prepare its spells from, from a class level (the Bard's Magical
   *  Secrets): each chosen spell counts as this class's. */
  spell_lists?: { feature: string; level: number; lists: string[] }[];
  /** Spells the class lets the player choose (Mystic Arcanum, Spell Mastery, Signature Spells). */
  spell_choices?: SpellChoiceRules[];
  /** Roles it chooses one of at a level (Divine Order: Protector or Thaumaturge). */
  feature_options?: FeatureOptions[];
  /** Fighting Style choices besides the Fighting Style feats (the Paladin's Blessed Warrior). */
  style_options?: string[];
  /** The options the class chooses from by its Invocations column (the Warlock's). */
  invocations?: InvocationRules[];
  fighting_style_level: number | null;
  starting_gear: Record<string, GearLine[]>;
  levels: LevelRow[];
  /** The ability a character needs 13 in to multiclass into or out of the class (both, unless
   *  `primary_any`: either one). Missing only in a class added in the app without them. */
  primary_abilities?: Ability[];
  primary_any?: boolean;
  /** What the class gives when it isn't the character's first (its "As a Multiclass Character"). */
  multiclass?: MulticlassRules;
  /** Spells the class gives, always prepared (Druidic's Speak with Animals). */
  granted_spells?: GrantRules[];
  srd?: boolean;
  source?: Source;
}
/** One of the Warlock's Eldritch Invocation options (SRD 5.2.1): its text, the Warlock level and
 *  invocation it needs, whether it can be taken again and what for (a cantrip, an Origin feat), and
 *  the spells it lets you cast without a spell slot (once a Long Rest, if `free`). */
export interface InvocationRules {
  name: string;
  text: string;
  level: number;
  requires: string;
  repeatable: boolean;
  pick: "" | "cantrip" | "origin_feat";
  spells: GrantRules["spells"];
  free: GrantRules["free"];
}
/** A role a class chooses one of (SRD 5.2.1, Divine Order and Primal Order), and what each gives. */
export interface FeatureOptions { feature: string; level: number; options: FeatureOption[] }
export interface FeatureOption {
  name: string;
  text: string;
  martial_weapons: boolean;
  /** Armor training it adds ("heavy", "medium"), or "". */
  armor: "" | "light" | "medium" | "heavy";
  /** Cantrips it adds to the class's number (Thaumaturge: one more Cleric cantrip). */
  extra_cantrips: number;
  /** A bonus to these skills' checks: the ability's modifier, at least `min`. */
  check_bonus: { skills: string[]; ability: Ability; min: number } | null;
}
/** Spells a class, subclass, species or lineage gives from a level on (the class's level for a
 *  class or subclass, the character's for a species): always prepared, not counted toward what a
 *  class prepares (SRD 5.2.1, each class's Spellcasting). */
export interface GrantRules {
  feature: string;
  level: number;
  spells: { name: string; level: number; srd_id: string }[];
  /** The subclass option it comes with ("Arid": Circle of the Land's land type), or "". */
  option: string;
  always_prepared: boolean;
  /** Casts without a spell slot, if the feature gives any. */
  free: { max: ResourceMax; short_rest: ShortRest } | null;
}
/** Spells the player chooses from a feature (Mystic Arcanum, Magic Initiate): `count` of them,
 *  from `lists` ([]: any list), of level `min_level` to `max_level`. */
export interface SpellChoiceRules {
  /** Unique within its entry: the player's picks are kept by it. */
  key: string;
  feature: string;
  /** The class level it comes at (a class's or subclass's); a feat's or lineage's: 1. */
  level: number;
  count: number;
  lists: string[];
  min_level: number;
  max_level: number;
  /** No higher than the class has spell slots for (Magical Discoveries). */
  up_to_slots: boolean;
  /** Only Ritual spells; only spells with this casting time ("": any). */
  ritual: boolean;
  casting_time: string;
  /** From the Wizard's own spells (Spell Mastery, Signature Spells). */
  spellbook: boolean;
  always_prepared: boolean;
  free: { max: ResourceMax; short_rest: ShortRest } | null;
  /** Cast at its lowest level without a slot, as often as wanted (Spell Mastery). */
  at_will: boolean;
  /** When the rules let one be swapped: on gaining a level, after a Long Rest, after any rest, or never. */
  change: "level" | "long_rest" | "rest" | "never";
  /** A spell the same entry gives that the choice stands in for (the High Elf's Prestidigitation), or "". */
  replaces: string;
  /** The Fighting Style option it comes with (Blessed Warrior), or "" (none). */
  option?: string;
}
export interface SubclassRules {
  name: string;
  class: string;
  /** A choice the subclass makes ("Land type"), and its options; "" and [] when it has none. */
  option_label: string;
  options: string[];
  granted_spells: GrantRules[];
  /** Uses it gives (Natural Recovery), by the class's level like the class's own. */
  resources: ClassRules["resources"];
  spell_choices?: SpellChoiceRules[];
  /** Its features, with their SRD text: they take the class table's "Subclass feature" places. */
  feature_texts?: FeatureText[];
  srd?: boolean;
  source?: Source;
}
export interface MulticlassRules {
  martial_weapons: boolean;
  armor_training: { light: boolean; medium: boolean; heavy: boolean; shield: boolean };
  skill_picks: number;
  skill_options: string[] | "any";
  tools_text: string;
  text: string;
}
export interface Lineage {
  name: string; text: string; darkvision: number; extra_speed: number; granted_spells?: GrantRules[];
  /** Damage Resistances it gives (a Dragonborn's ancestry, a Tiefling's legacy). */
  resistances?: string[];
  /** Spells it lets the player choose (the High Elf's cantrip). */
  spell_choices?: SpellChoiceRules[];
}
export interface SpeciesRules {
  name: string;
  size: string;
  speed: number;
  darkvision: number;
  hp_per_level: number;
  extra_skill_picks: number;
  /** Where the extra skill comes from (the Elf's Keen Senses); any skill when missing. */
  extra_skill_options?: string[] | null;
  carry_multiplier: number;
  traits: string;
  choice_label: string | null;
  choices?: Lineage[];
  /** Spells the species gives whatever its lineage (the Tiefling's Thaumaturgy). */
  granted_spells?: GrantRules[];
  /** The abilities its spells can use, chosen by the player; [] when it gives none. */
  spell_abilities?: Ability[];
  resource: UseRules | null;
  /** Its other uses (Draconic Flight, Large Form), by character level. */
  resources?: UseRules[];
  /** Damage Resistances it gives whatever its lineage (Dwarven Resilience). */
  resistances?: string[];
  heroic_inspiration_on_long_rest: boolean;
  extra_origin_feat: boolean;
  srd?: boolean;
  source?: Source;
}
export interface BackgroundRules {
  name: string;
  abilities: Ability[];
  feat: string;
  skills: string[];
  tool: string;
  starting_gear: Record<string, GearLine[]>;
  srd?: boolean;
  source?: Source;
}
export interface FeatRules {
  name: string; type: string; text: string;
  /** Spells the feat lets the player choose (Magic Initiate), and the abilities they can use. */
  spell_choices?: SpellChoiceRules[];
  spell_abilities?: Ability[];
  srd?: boolean; source?: Source;
}
export interface ArmorRules { name: string; category: "None" | "Light" | "Medium" | "Heavy" | "Shield"; base_ac: number; max_dex: number; str_required: number; stealth: string; source?: Source }
export interface WeaponRules { name: string; damage: string; properties: string; mastery: string; category: string; kind: "Melee" | "Ranged"; weight: string; cost: string; source?: Source }
export interface ItemRules { name: string; weight: number; cost: string; kind: string; note: string; source?: Source }
export interface MasteryRules { name: string; text: string; source?: Source }

export interface Rules {
  meta: { title: string; source: string };
  abilities: Ability[];
  skills: Record<string, Ability>;
  ability_uses: Record<Ability, string>;
  point_buy: { budget: number; min: number; max: number; costs: Record<string, number> };
  standard_array: number[];
  rolled: { min: number; max: number };
  score_cap: number;
  alignments: string[];
  fighting_styles: string[];
  classes: ClassRules[];
  /** Missing from rules data saved before subclasses were in it. */
  subclasses?: SubclassRules[];
  species: SpeciesRules[];
  backgrounds: BackgroundRules[];
  feats: FeatRules[];
  armor: ArmorRules[];
  weapons: WeaponRules[];
  masteries: MasteryRules[];
  items: ItemRules[];
  hidden: Partial<Record<string, string[]>>;
  edited_settings: string[];
}

// ------------------------------------------------------------------ the player's choices

export interface SpellPick { name: string; level: number; srd_id: string }
export interface SourceChoices { spells?: Record<string, SpellPick[]>; ability?: Ability }

export interface Invocation { name: string; pick?: string }

export type Method = "point_buy" | "standard_array" | "rolled";
export const METHODS: [Method, string][] = [["point_buy", "Point Buy"], ["standard_array", "Standard Array"], ["rolled", "Rolled"]];

export interface LevelLogEntry { date: string; level: number; hp: number; gained: string[]; todo: string[]; class?: string }

/** One of the character's classes. The first is the one they started with. */
export interface ClassPick { name: string; level: number; subclass: string }

export interface Build {
  method: Method;
  base: Record<Ability, number>;
  /** Background increases: 2 or 1 on the background's abilities. */
  background_bonus: Partial<Record<Ability, number>>;
  /** Ability Score Improvements and other feats. */
  other_bonus: Partial<Record<Ability, number>>;
  /** Every class, the first being the starting class (Multiclassing). */
  classes: ClassPick[];
  /** The starting class, the total level and the starting class's subclass: kept in step with
   *  `classes` (see withClasses): conveniences for the starting class and the character level. */
  class: string;
  level: number;
  subclass: string;
  species: string;
  lineage: string;
  background: string;
  /** The Human's second Origin feat. */
  human_feat: string;
  /** Each class's Fighting Style, by class: a Paladin who takes Fighter has two, and can't
   *  take the same one twice. */
  fighting_styles: Record<string, string>;
  /** Skills the player picked (class, species and Skilled picks). Background skills aren't here. */
  skill_picks: string[];
  expertise: string[];
  armor: string;
  shield: boolean;
  weapons: string[];
  /** HP from rolling instead of taking the average at level up (can be negative). */
  extra_hp: number;
  level_log: LevelLogEntry[];
  /** What the builder last wrote, so it replaces only its own rows and leaves the player's alone. */
  made?: Made;
  /** A subclass's option, by class (Circle of the Land's land type: "Arid"). */
  spell_options: Record<string, string>;
  /** Each class's role chosen (Divine Order: "Protector"), by class, then by feature. */
  feature_options: Record<string, Record<string, string>>;
  /** Eldritch Invocations, in order; `pick` is what a repeatable one is for (its cantrip, its
   *  Origin feat). */
  invocations: Invocation[];
  /** The ability the species' spells use (Elf, Gnome, Tiefling: the player chooses). */
  spell_ability: Ability | "";
  /** The spells the player chose for a feature (and, for a feat, the ability they use), by source:
   *  "class:Warlock", "subclass:College of Lore", "feat:Magic Initiate (Wizard)", "lineage:High Elf";
   *  then by the choice's key. Kept by name, so they survive changes of level, class order and
   *  background; picks for a source not taken now are kept but not used. */
  choices: Record<string, SourceChoices>;
  /** Edited by hand: the builder keeps these choices but works nothing out until switched back on. */
  manual?: boolean;
}

/** What the builder wrote last time, so it changes only its own rows. For granted spells (see
 *  placeGranted), by grantKey: `spells` it added; `adopted`, the player's own it took as granted
 *  ones, with their class and prepared box before; `removed`, ones the player removed; `parked`,
 *  rows it took off when their grant went, to put back as they were. `texts`: a fingerprint of each
 *  feature description it wrote, by feature key, so one the player hasn't changed is written again
 *  (they change with level and choices) and one they have is kept; `written`, what it wrote in
 *  the text fields (languages, resistances, immunities, senses, other speeds), and `save_bonus`. */
export interface Made {
  features: string[]; attacks: string[]; resources: string[];
  spells?: string[]; adopted?: Adopted[]; removed?: string[]; parked?: Character["spellcasting"]["spells"];
  texts?: Record<string, string>; written?: Partial<Record<WrittenField, string>>; save_bonus?: number;
}

/** The character's text fields the builder fills in. */
export const WRITTEN = ["languages", "resistances", "immunities", "senses", "other_speeds"] as const;
export type WrittenField = (typeof WRITTEN)[number];

/** A short fingerprint of a text (FNV-1a), to tell later whether it was changed. */
export function fingerprint(t: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16);
}
export interface Adopted { key: string; name: string; srd_id: string; class: string; was: { class: string; prepared: boolean } }

/** Whether the character has builder choices (worked out unless `manual`, or its class is missing). */
export const isBuilt = (ch: Character) => {
  const b = ch.build as Partial<Build> | undefined;
  return !!(b?.class || (Array.isArray(b?.classes) && b.classes[0]?.name));
};

/** What a choice takes, in words: "a level 7 Warlock spell", "2 Wizard cantrips", "2 spells of level 0–3 from the Cleric, Druid or Wizard lists". */
export function choiceWhat(c: ChoiceSlot): string {
  const r = c.rule;
  const n = r.count;
  const lists = r.lists.length ? r.lists.length > 1 ? ` from the ${r.lists.slice(0, -1).join(", ")} or ${r.lists.at(-1)} lists` : "" : " from any list";
  const one = r.lists.length === 1 ? `${r.lists[0]} ` : "";
  const top = c.maxLevel;
  const kind = r.min_level === top
    ? top === 0 ? `${one}cantrip${n > 1 ? "s" : ""}` : `level ${top} ${one}spell${n > 1 ? "s" : ""}`
    : `${one}spell${n > 1 ? "s" : ""} of level ${r.min_level === 0 ? "0 (cantrip)" : r.min_level} to ${top}`;
  const extra = [r.ritual && "with the Ritual tag", r.casting_time && `cast as ${/^[aeiou]/i.test(r.casting_time) ? "an" : "a"} ${r.casting_time}`, r.spellbook && "from your spellbook"].filter(Boolean).join(", ");
  return `${n === 1 ? (/^[aeiou]/i.test(kind) ? "an" : "a") : n} ${kind}${lists}${extra ? `, ${extra}` : ""}`;
}

/** A choice's name for people: its Fighting Style option's (Blessed Warrior), or its feature's. */
export const choiceName = (r: SpellChoiceRules) => r.option || r.feature;

/** The build with a choice's picks set (an empty list clears them). */
export function setPicks(b: Build, source: string, key: string, picks: SpellPick[]): Build {
  const mine = b.choices[source] ?? {};
  const spells = { ...mine.spells, [key]: picks };
  if (!picks.length) delete spells[key];
  return { ...b, choices: { ...b.choices, [source]: { ...mine, spells } } };
}

/** The build with the ability a source's spells use (a feat's) set. */
export function setChoiceAbility(b: Build, source: string, ability: Ability | ""): Build {
  const mine = { ...b.choices[source] };
  if (ability) mine.ability = ability;
  else delete mine.ability;
  return { ...b, choices: { ...b.choices, [source]: mine } };
}

/** The picks a choice uses: the first `count` different spells of the right level. */
export function keptPicks(c: ChoiceSlot): SpellPick[] {
  return c.picks.filter((x, i) => x.level >= c.rule.min_level && x.level <= c.maxLevel && c.picks.findIndex((y) => sameSpell(x, y)) === i)
    .slice(0, c.rule.count);
}

/** The saved choices, with anything of the wrong shape (a damaged or hand-edited build) left out. */
function choicesOf(saved: unknown): Record<string, SourceChoices> {
  const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
  const out: Record<string, SourceChoices> = {};
  if (!obj(saved)) return out;
  for (const [source, c] of Object.entries(saved)) {
    if (!obj(c)) continue;
    const spells: Record<string, SpellPick[]> = {};
    if (obj(c.spells)) {
      for (const [key, list] of Object.entries(c.spells)) {
        if (!Array.isArray(list)) continue;
        spells[key] = list.filter((x): x is SpellPick => obj(x) && typeof x.name === "string" && !!x.name && typeof x.level === "number" && typeof x.srd_id === "string")
          .map((x) => ({ ...x }));
      }
    }
    out[source] = { ...c, spells, ...(ABILITIES.includes(c.ability as Ability) ? { ability: c.ability as Ability } : { ability: undefined }) };
    if (!out[source].ability) delete out[source].ability;
  }
  return out;
}

/** A character's build with anything missing filled in. */
export function buildOf(ch: Character): Build {
  const b = (ch.build ?? {}) as Partial<Build>;
  const zero = () => Object.fromEntries(ABILITIES.map((a) => [a, 0])) as Record<Ability, number>;
  const clampLevel = (n: unknown) => Math.min(20, Math.max(1, Number(n) || 1));
  // Builds from before multiclassing have only class, level and subclass.
  // A saved list is tidied: each class once, and 20 levels at most (an imported or hand-edited
  // build could have more).
  const saved = Array.isArray(b.classes) ? b.classes.filter((c) => c && typeof c.name === "string" && c.name) : [];
  let room = 20;
  const classes: ClassPick[] = [];
  for (const c of saved) {
    if (classes.some((x) => x.name === c.name) || room <= 0) continue;
    const level = Math.min(room, clampLevel(c.level));
    room -= level;
    classes.push({ name: c.name, level, subclass: String(c.subclass ?? "") });
  }
  if (!classes.length) classes.push({ name: b.class ?? "", level: clampLevel(b.level), subclass: b.subclass ?? "" });
  return withClasses({
    // Fields this version doesn't know (from a newer one) are kept, so saving here doesn't lose them.
    ...b,
    method: b.method ?? "point_buy",
    base: { ...Object.fromEntries(ABILITIES.map((a) => [a, 8])), ...b.base } as Record<Ability, number>,
    background_bonus: { ...b.background_bonus },
    other_bonus: { ...zero(), ...b.other_bonus },
    classes,
    class: "",
    level: 1,
    subclass: "",
    species: b.species ?? "",
    lineage: b.lineage ?? "",
    background: b.background ?? "",
    human_feat: b.human_feat ?? "",
    fighting_styles: { ...(b.fighting_styles && typeof b.fighting_styles === "object" ? b.fighting_styles : {}) },
    skill_picks: [...(b.skill_picks ?? [])],
    expertise: [...(b.expertise ?? [])],
    armor: b.armor ?? "None (unarmored)",
    shield: !!b.shield,
    // Names only (a damaged or hand-edited build may hold something else).
    weapons: (Array.isArray(b.weapons) ? b.weapons : []).filter((w): w is string => typeof w === "string"),
    extra_hp: Number(b.extra_hp) || 0,
    level_log: [...(b.level_log ?? [])],
    spell_options: { ...(b.spell_options && typeof b.spell_options === "object" ? b.spell_options : {}) },
    feature_options: Object.fromEntries(Object.entries(b.feature_options && typeof b.feature_options === "object" ? b.feature_options : {})
      .filter(([, v]) => !!v && typeof v === "object" && !Array.isArray(v))
      .map(([k, v]) => [k, Object.fromEntries(Object.entries(v as object).filter(([, x]) => typeof x === "string"))])),
    invocations: (Array.isArray(b.invocations) ? b.invocations : [])
      .filter((x): x is Invocation => !!x && typeof x === "object" && typeof (x as Invocation).name === "string" && !!(x as Invocation).name)
      .map(({ pick, ...rest }) => (typeof pick === "string" ? { ...rest, pick } : rest)),
    spell_ability: ABILITIES.includes(b.spell_ability as Ability) ? b.spell_ability as Ability : "",
    choices: choicesOf(b.choices),
    made: b.made,
    manual: b.manual,
  }, classes);
}

/** The build with these classes, and its class, level and subclass to match. */
export function withClasses(b: Build, classes: ClassPick[]): Build {
  const list = classes.length ? classes : [{ name: "", level: 1, subclass: "" }];
  return {
    ...b,
    classes: list,
    class: list[0].name,
    level: Math.min(20, list.reduce((t, c) => t + c.level, 0)),
    subclass: list[0].subclass,
  };
}

/** The build with one class changed (by its place in the list). */
export const changeClass = (b: Build, i: number, patch: Partial<ClassPick>) =>
  withClasses(b, b.classes.map((c, j) => (j === i ? { ...c, ...patch } : c)));

/** The character's level in a class (0 without it). */
export const classLevel = (b: Build, name: string) => b.classes.find((c) => c.name === name)?.level ?? 0;

/** A fresh build: point buy at 8s, or what the character already has where it matches. */
export function startBuild(ch: Character, rules: Rules): Build {
  const b = buildOf({ ...ch, build: {} });
  const named = <T extends { name: string }>(list: T[], name: string) => find(list, name, true)?.name ?? "";
  // Each class the rules data has, with its level; the first stays first.
  const known: ClassPick[] = ch.classes
    .map((c) => ({ name: named(rules.classes, c.name), level: Math.max(1, Number(c.level) || 1), subclass: c.subclass ?? "" }))
    .filter((c) => c.name);
  let room = 20;
  const classes = known.map((c) => {
    const level = Math.min(c.level, room);
    room -= level;
    return { ...c, level };
  }).filter((c) => c.level > 0);
  Object.assign(b, withClasses(b, classes.length ? classes : [{ name: rules.classes[0]?.name ?? "", level: 1, subclass: "" }]));
  // "Elf (Wood Elf)" is the species and its lineage, as the builder writes it.
  const [, speciesName = ch.race, lineageName = ""] = ch.race.match(/^(.*?)\s*\((.*)\)$/) ?? [];
  b.species = named(rules.species, speciesName);
  b.lineage = find(find(rules.species, b.species)?.choices ?? [], lineageName, true)?.name ?? "";
  b.background = named(rules.backgrounds, ch.background);
  const scores = ABILITIES.map((a) => Number(ch.abilities[a]) || 10);
  if (!scores.every((x) => x === 10)) {
    // Typed-in scores become rolled bases; anything above the rolled maximum goes in "Other +".
    b.method = "rolled";
    ABILITIES.forEach((a, i) => {
      b.base[a] = Math.min(rules.rolled.max, Math.max(rules.rolled.min, scores[i]));
      b.other_bonus[a] = Math.max(0, scores[i] - b.base[a]);
    });
  }
  return b;
}

/** What switching a hand-made sheet to the builder changes besides the worked-out numbers. */
export function startNotes(ch: Character, b: Build): string[] {
  const notes: string[] = [];
  const missing = ch.classes.filter((c) => c.name && !b.classes.some((k) => k.name.toLowerCase() === c.name.trim().toLowerCase()));
  if (missing.length) {
    const kept = b.classes.map((c) => `${c.name} ${c.level}`).join(" / ");
    notes.push(`${missing.map((c) => c.name).join(", ")} ${missing.length > 1 ? "aren't" : "isn't"} in the rules data, so the classes become ${kept}.`);
  }
  if (ch.race && !b.species) notes.push(`${ch.race} isn't in the rules data: pick a species.`);
  if (ch.background && !b.background) notes.push(`${ch.background} isn't in the rules data: pick a background.`);
  return notes;
}

/**
 * Switching a sheet (back) to the builder: the bonus to every save typed by hand may already hold
 * Aura of Protection's, so it's taken to include it (the larger of the two), never counted twice.
 * The character comes back with the build on it, as apply() reads what was made last from there.
 */
export function handOver(ch: Character, b: Build, rules: Rules): { character: Character; build: Build; note?: string } {
  const typed = Number(ch.save_bonus) || 0;
  const aura = work(b, rules).aura.value;
  const build = { ...b, made: { ...(b.made ?? madeBy(ch)), save_bonus: Math.min(typed, aura) } };
  const note = typed > 0 && aura > 0
    ? `The bonus to every saving throw (${signed(typed)}) is taken to include Aura of Protection (${signed(aura)}), so it becomes ${signed(Math.max(typed, aura))}.`
    : undefined;
  return { character: { ...ch, build: build as unknown as Record<string, unknown> }, build, note };
}

// ------------------------------------------------------------------ lookups

export const skillKey = (name: string) => name.toLowerCase().replace(/\s+/g, "-");
/** An entry by name; `loose` ignores case and spaces around it (for names typed by hand). */
function find<T extends { name: string }>(list: T[], name: string, loose = false) {
  const want = loose ? name.trim().toLowerCase() : name;
  return list.find((x) => (loose ? x.name.toLowerCase() : x.name) === want);
}
/** "Arcane Focus (orb)" → "Arcane Focus": the item a variant is of. */
const baseName = (name: string) => (name.includes(" (") ? name.slice(0, name.indexOf(" (")) : name);
/** Whether a weapon has a property ("Light", "Finesse"…: one word), as a whole word. */
const hasProperty = (w: WeaponRules, prop: string) => w.properties.toLowerCase().split(/[^a-z]+/).includes(prop.toLowerCase());

/** One of the character's classes with its rules: its row is the one for its own level, and `sub`
 *  its subclass, if the rules data has one of that name for the class (any other is homebrew). */
export interface Taken { pick: ClassPick; cls?: ClassRules; row?: LevelRow; sub?: SubclassRules; first: boolean }

export interface Parts {
  /** The starting class (saves, skill list, full proficiencies and starting gear come from it). */
  cls?: ClassRules;
  row?: LevelRow;
  /** Every class, the starting one first. */
  taken: Taken[];
  species?: SpeciesRules;
  lineage?: Lineage;
  background?: BackgroundRules;
  feats: string[];
  /** Feats from Lessons of the First Ones (also in `feats`). */
  lessons: string[];
  /** Where each of `feats` comes from, for people, in the same order. */
  featSources: string[];
  armor?: ArmorRules;
}

const LESSONS = "Lessons of the First Ones";
/** Where a feat comes from, for people: "Background (Sage)", "Human feat", "Lessons of the First Ones". */
const featFrom = (name: string, p: Parts) => p.featSources[p.feats.indexOf(name)] ?? "";

/** The Eldritch Invocations a character has, by the class that gives them (the Warlock): how many
 *  its level allows, and each one's rules (undefined: not in the rules data). */
export function invocationsOf(b: Build, p: Parts) {
  const t = p.taken.find((x) => x.cls?.invocations?.length);
  if (!t) return null;
  const col = t.cls!.column_labels.indexOf("Eldritch Invocations");
  const allowed = col >= 0 ? Number(t.row?.columns[col]) || 0 : 0;
  return { taken: t, allowed, list: b.invocations.map((i) => ({ ...i, rules: t.cls!.invocations!.find((r) => r.name === i.name) })) };
}

/** The build with its invocations set. */
export const setInvocations = (b: Build, invocations: Invocation[]): Build => ({ ...b, invocations });

export function parts(b: Build, rules: Rules): Parts {
  const taken = b.classes.map((pick, i): Taken => {
    const cls = find(rules.classes, pick.name);
    const sub = pick.subclass.trim() ? subclassesOf(rules, pick.name).find((x) => x.name.toLowerCase() === pick.subclass.trim().toLowerCase()) : undefined;
    return { pick, cls, row: cls?.levels.find((r) => r.level === pick.level), sub, first: i === 0 };
  });
  const species = find(rules.species, b.species);
  const background = find(rules.backgrounds, b.background);
  // "" is no lineage chosen, never one without a name.
  const lineage = b.lineage ? species?.choices?.find((c) => c.name === b.lineage) : undefined;
  // An Origin feat from each Lessons of the First Ones (a Warlock invocation), while the class is taken.
  const lessons = taken.some((t) => t.cls?.invocations?.length)
    ? b.invocations.filter((i) => i.name === LESSONS && i.pick).map((i) => i.pick!) : [];
  const from: [string | undefined, string][] = [
    [background?.feat, `Background (${background?.name})`],
    [species?.extra_origin_feat ? b.human_feat : "", `${species?.name} feat`],
    ...lessons.map((l): [string, string] => [l, LESSONS]),
  ];
  const given = from.filter((x): x is [string, string] => !!x[0]);
  const feats = given.map(([f]) => f);
  return {
    cls: taken[0]?.cls,
    row: taken[0]?.row,
    taken,
    species,
    lineage,
    background,
    feats,
    lessons,
    featSources: given.map(([, s]) => s),
    armor: find(rules.armor, b.armor) ?? rules.armor.find((a) => a.category === "None"),
  };
}

/** The subclasses the rules data has for a class. */
export const subclassesOf = (rules: Rules, cls: string) => (rules.subclasses ?? []).filter((x) => x.class === cls);
const hasFeat = (p: Parts, name: string) => p.feats.includes(name);
/** A class among the character's, with its level. */
const takenOf = (p: Parts, name: string) => p.taken.find((t) => t.pick.name === name && t.cls);
/** The class whose Unarmored Defense the character has: the first that gave it. */
const unarmoredDefense = (p: Parts) => p.taken.find((t) => t.cls?.unarmored_defense);
/** A Draconic Sorcerer of level 3 or more, with Draconic Resilience (SRD 5.2.1 classes/sorcerer,
 *  Draconic Sorcery): the subclass is typed, so any name with "Draconic" counts. */
const draconicSorcerer = (p: Parts) => p.taken.find((t) => t.pick.name === "Sorcerer" && t.pick.level >= 3 && /draconic/i.test(t.pick.subclass));

/** The classes whose Fighting Style the character has by now, the first one first. */
export const styleClasses = (p: Parts) => p.taken.filter((t) => t.cls?.fighting_style_level != null && t.pick.level >= t.cls.fighting_style_level);
/** A class's Fighting Style. */
export const styleOf = (b: Build, cls: string) => b.fighting_styles[cls] ?? "";
/** Every Fighting Style the character has. */
export const chosenStyles = (b: Build, p: Parts) => styleClasses(p).map((t) => styleOf(b, t.pick.name)).filter(Boolean);

/** The build with a class's Fighting Style set. */
export const setStyle = (b: Build, cls: string, style: string): Build =>
  ({ ...b, fighting_styles: { ...b.fighting_styles, [cls]: style } });

/** Each class's roles it has reached (Divine Order), with the option chosen (undefined: none yet). */
export function featureOptions(b: Build, p: Parts): { cls: string; f: FeatureOptions; chosen?: FeatureOption }[] {
  return p.taken.flatMap((t) => (t.cls?.feature_options ?? []).filter((f) => t.pick.level >= f.level)
    .map((f) => ({ cls: t.pick.name, f, chosen: f.options.find((o) => o.name === b.feature_options[t.pick.name]?.[f.feature]) })));
}

/** The build with a class's role set ("" clears it). */
export function setFeatureOption(b: Build, cls: string, feature: string, option: string): Build {
  const mine = { ...b.feature_options[cls] };
  if (option) mine[feature] = option;
  else delete mine[feature];
  return { ...b, feature_options: { ...b.feature_options, [cls]: mine } };
}

/** The build without one of its later classes: its levels come off, and its Fighting Style. */
export function removeClass(b: Build, i: number): Build {
  if (i <= 0 || i >= b.classes.length) return b;
  const styles = { ...b.fighting_styles };
  delete styles[b.classes[i].name];
  // Its spell choices go with it (its subclass's are kept, unused, in case it comes back).
  const choices = { ...b.choices };
  delete choices[`class:${b.classes[i].name}`];
  const options = { ...b.feature_options };
  delete options[b.classes[i].name];
  return { ...withClasses(b, b.classes.filter((_, j) => j !== i)), fighting_styles: styles, choices, feature_options: options };
}
export const needsLineage = (p: Parts) => (p.species?.choices?.length ?? 0) > 1;

// ------------------------------------------------------------------ ability scores

function pointCost(rules: Rules, score: number): number | null {
  const cost = rules.point_buy.costs[String(score)];
  return cost === undefined ? null : cost;
}

/** Points spent, or null if a base score is outside point buy's range. */
function pointsSpent(b: Build, rules: Rules): number | null {
  let total = 0;
  for (const a of ABILITIES) {
    const cost = pointCost(rules, b.base[a]);
    if (cost === null) return null;
    total += cost;
  }
  return total;
}

/** The standard array, lowest first. */
const ascending = (xs: number[]) => [...xs].sort((x, y) => x - y);
const sameNumbers = (xs: number[], ys: number[]) => ascending(xs).join() === ascending(ys).join();

export const standardArrayOK = (b: Build, rules: Rules) => sameNumbers(ABILITIES.map((a) => b.base[a]), rules.standard_array);

/** Level 20 capstones that raise two scores by 4, to a maximum of 25 (Primal Champion, Body and Mind). */
const CAPSTONES: Record<string, Ability[]> = { Barbarian: ["str", "con"], Monk: ["dex", "wis"] };
const capstone = (b: Build, a: Ability) => Object.entries(CAPSTONES).some(([name, raised]) => classLevel(b, name) >= 20 && raised.includes(a));

export function scores(b: Build, rules: Rules): Record<Ability, number> {
  return Object.fromEntries(
    ABILITIES.map((a) => {
      const score = Math.min(rules.score_cap, b.base[a] + (b.background_bonus[a] ?? 0) + (b.other_bonus[a] ?? 0));
      return [a, capstone(b, a) ? Math.min(25, score + 4) : score];
    }),
  ) as Record<Ability, number>;
}

/** Whether − (dir -1) or + (dir 1) can be used on an ability (greyed out otherwise). */
export function canStep(b: Build, rules: Rules, a: Ability, dir: 1 | -1): boolean {
  const cur = b.base[a];
  if (b.method === "standard_array") {
    const arr = ascending(rules.standard_array);
    return standardArrayOK(b, rules) && (dir > 0 ? cur < arr[arr.length - 1] : cur > arr[0]);
  }
  if (b.method === "rolled") return dir > 0 ? cur < rules.rolled.max : cur > rules.rolled.min;
  const { min, max, budget } = rules.point_buy;
  if (cur < min || cur > max) return true; // out of range (e.g. after switching method): a click brings it back in
  if (dir < 0) return cur > min;
  const spent = pointsSpent(b, rules) ?? 0;
  return cur < max && (pointCost(rules, cur + 1) ?? 0) - (pointCost(rules, cur) ?? 0) <= budget - spent;
}

/** − / + on a base score. Standard array swaps with the next score in the array, so it stays valid. */
export function step(b: Build, rules: Rules, a: Ability, dir: 1 | -1): Build {
  if (!canStep(b, rules, a, dir)) return b;
  const base = { ...b.base };
  const cur = base[a];
  if (b.method === "standard_array") {
    const arr = ascending(rules.standard_array);
    const target = arr[arr.indexOf(cur) + dir];
    const other = ABILITIES.find((x) => x !== a && base[x] === target);
    if (other) base[other] = cur;
    base[a] = target;
  } else if (b.method === "rolled") {
    base[a] = cur + dir;
  } else {
    const { min, max } = rules.point_buy;
    base[a] = cur < min ? min : cur > max ? max : cur + dir;
  }
  return { ...b, base };
}

/** Deal out fresh scores for the method: 8s for point buy, the class's suggested array, or 10s. */
export function resetScores(b: Build, rules: Rules): Build {
  const cls = find(rules.classes, b.class);
  // The class's suggested order, as long as it's the same six numbers as the (possibly edited) array.
  const array = cls?.standard_array?.length === 6 && sameNumbers(cls.standard_array, rules.standard_array) ? cls.standard_array : rules.standard_array;
  const value = (i: number) => (b.method === "point_buy" ? rules.point_buy.min : b.method === "standard_array" ? array[i] : 10);
  return { ...b, base: Object.fromEntries(ABILITIES.map((a, i) => [a, value(i)])) as Record<Ability, number> };
}

/**
 * The background's +2 / +1 picks, like radio buttons: +2 on one of its three abilities and +1 on
 * another, or +1 on all three. Picking a +2 moves any other +2 here; with a +2, a new +1 replaces
 * the old one. Clicking a pick again clears it.
 */
export function pickBackground(b: Build, rules: Rules, a: Ability, amount: 1 | 2): Build {
  const allowed = find(rules.backgrounds, b.background)?.abilities ?? [];
  if (!allowed.includes(a)) return b;
  const bonus: Partial<Record<Ability, number>> = {};
  for (const x of allowed) if (b.background_bonus[x]) bonus[x] = b.background_bonus[x]; // drop picks from another background
  if (bonus[a] === amount) {
    delete bonus[a];
    return { ...b, background_bonus: bonus };
  }
  if (amount === 2) {
    for (const x of allowed) if (x !== a && bonus[x] === 2) delete bonus[x];
    bonus[a] = 2;
    let keptOne = false;
    for (const x of allowed) {
      if (x !== a && bonus[x] === 1) {
        if (keptOne) delete bonus[x];
        else keptOne = true;
      }
    }
  } else {
    bonus[a] = 1;
    if (Object.values(bonus).includes(2)) for (const x of allowed) if (x !== a && bonus[x] === 1) delete bonus[x];
  }
  return { ...b, background_bonus: bonus };
}

// ------------------------------------------------------------------ everything worked out

export interface Explained<T> { value: T; how: string }
export interface BuiltWeapon { name: string; attack: number; damage: string; mastery: string; notes: string; proficient: boolean; how: string; damageHow: string }
export interface BuiltResource { name: string; max: number; reset: Resource["reset"]; how: string }
/** A spell the character is given: always prepared, not counted toward a class's numbers. `class`
 *  is the class it counts as (a class's or subclass's), or FEATURE (a species'); `ability` the one it
 *  uses (null: not chosen yet). The same spell from two sources is one, with both sources. */
export interface GrantedSpell {
  name: string; level: number; srd_id: string; class: string; sources: string[]; ability: Ability | null;
  /** Always prepared (false: Mystic Arcanum, which is just castable); cast at will (Spell Mastery);
   *  one the player chose (Spells you choose), not one the feature names. */
  always: boolean; atWill: boolean; chosen: boolean;
  /** Cast without a spell slot, with no limit given (an Eldritch Invocation's). */
  noSlot: boolean;
}
/** One choice of spells, as the builder shows it: the rule, what's picked, and whether it's in use. */
export interface ChoiceSlot {
  /** The source's key in Build.choices ("class:Warlock") and the choice's key ("arcanum-6"). */
  source: string;
  key: string;
  /** Where it comes from, for people: "Warlock 11", "Magic Initiate (Wizard): background". */
  from: string;
  rule: SpellChoiceRules;
  /** The class the spells count as, or FEATURE. */
  owner: string;
  ability: Ability | null;
  /** The abilities the player can choose for the source's spells (a feat's), if any. */
  abilities: Ability[];
  /** The highest level a pick can be (Magical Discoveries: no higher than the Bard's slots). */
  maxLevel: number;
  picks: SpellPick[];
  /** The source is taken and its level reached. */
  active: boolean;
}
export interface Sheet {
  pb: number;
  scores: Record<Ability, number>;
  mods: Record<Ability, number>;
  scoreHow: Record<Ability, string>;
  saves: Ability[];
  /** Where the saving throw proficiencies come from. */
  savesHow: string;
  /** Aura of Protection's bonus to saves (0: none): not in the save bonuses, as it depends on not being Incapacitated. */
  aura: Explained<number>;
  /** Damage Resistances (each type once, with where it comes from), and immunities (Nature's Ward's Poisoned). */
  resistances: Explained<{ type: string; from: string }[]>;
  immunities: Explained<{ type: string; from: string }[]>;
  /** The resistance choices reached (Elemental Affinity), with the type chosen ("": not yet). */
  resistanceChoices: ReturnType<typeof resistanceChoices>;
  /** Blindsight, Truesight and the like ("": none). */
  senses: Explained<string>;
  /** Climb and Swim Speeds ("": none). */
  otherSpeeds: Explained<string>;
  /** Proficiency for every skill (by key), and where it comes from. */
  /** `extra`: what else is in the bonus, if anything ("Thaumaturge +1"). */
  skills: Record<string, { prof: SkillProficiency; from: string; bonus: number; extra?: string; extraBonus?: number }>;
  skillPicks: { used: number; allowed: number; text: string; ok: boolean };
  /** Expertise: how many are allowed at this level, and on which skills (null: any proficient one). */
  expertise: { used: number; allowed: number; options: string[] | null; text: string; ok: boolean };
  jack: boolean;
  ac: Explained<number>;
  initiative: Explained<number>;
  hp: Explained<number>;
  speed: Explained<number>;
  darkvision: Explained<number>;
  passivePerception: Explained<number>;
  spell: { ability: Ability; dc: number; attack: number; how: string } | null;
  /** Each class with Spellcasting (several when multiclassed), the first one's ability above. */
  casters: CasterClass[];
  attacksPerAction: Explained<number>;
  masteries: Explained<number>;
  weapons: BuiltWeapon[];
  unarmed: BuiltWeapon;
  resources: BuiltResource[];
  slots: number[];
  slotHow: string;
  pact: { slots: number; level: number };
  carry: Explained<number>;
  /** Spells the classes, subclasses, species and lineage give. */
  granted: GrantedSpell[];
  /** The spells the player chooses for features, each choice with its picks. */
  choices: ChoiceSlot[];
  /** The ability, save DC and attack of each source whose spells use their own ability (a
   *  species', a feat's), with its spells. */
  featureCasting: { source: string; ability: Ability | null; dc: number; attack: number; spells: string[] }[];
  /** Eldritch Invocations (null: no class gives them). */
  invocations: ReturnType<typeof invocationsOf>;
  features: Feature[];
  proficiencies: Character["proficiencies"];
  checks: { abilities: string; background: string; points: string };
  warnings: string[];
  /** The starting class's Hit Die. */
  hitDie: number;
  /** Hit Point Dice by size, biggest first: one per level of each class. */
  hitDice: { die: number; count: number }[];
}

function resourceMax(max: ResourceMax, level: number, row: LevelRow | undefined, mods: Record<Ability, number>, pb: number): number {
  if ("column" in max) return Number(row?.columns[max.column]) || 0;
  if ("ability_mod" in max) return Math.max(max.min, mods[max.ability_mod]);
  if ("by_level" in max) {
    let n = 0;
    for (const [lvl, v] of Object.entries(max.by_level)) if (level >= Number(lvl)) n = v;
    return n;
  }
  if ("per_level" in max) return max.per_level * level;
  if ("fixed" in max) return max.fixed;
  return pb;
}

function resetOf(rule: ShortRest, level: number): Resource["reset"] {
  if (typeof rule === "object") return resetOf(level >= rule.from_level ? rule.then : rule.else, level);
  return rule === "all" ? "short" : rule === "one" ? "short_one" : "long";
}

const RESET_TEXT: Record<Resource["reset"], string> = {
  short: "Short rest: all · Long rest: all",
  short_one: "Short rest: 1 back · Long rest: all",
  long: "Long rest: all",
  none: "Reset by hand",
};
export const resetText = (r: Resource["reset"]) => RESET_TEXT[r];

/** Martial Arts works only unarmored and without a shield. */
const martialArts = (b: Build, p: Parts) => !!takenOf(p, "Monk") && p.armor?.category === "None" && !b.shield;

/** Multiclass Spellcaster: Spell Slots per Spell Level (SRD 5.2.1, Multiclassing), by combined
 *  caster level 1–20. */
export const MULTICLASS_SLOTS = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];
const nine = (slots: number[]) => Array.from({ length: 9 }, (_, i) => slots[i] ?? 0);

/** How a class counts toward multiclass spell slots, by its own table: one that reaches level 9
 *  slots counts every level (Bard, Cleric, Druid, Sorcerer, Wizard), one that stops at level 5
 *  half (Paladin, Ranger), rounded up. Pact Magic (Warlock) isn't Spellcasting and doesn't count. */
function casterShare(t: Taken): number {
  const top = t.cls?.levels.reduce((h, r) => Math.max(h, r.slots.reduce((x, n, i) => (n > 0 ? i + 1 : x), 0)), 0) ?? 0;
  if (top >= 9) return t.pick.level;
  if (top >= 5) return Math.ceil(t.pick.level / 2);
  return 0;
}
const castsSpells = (t: Taken) => !!t.cls?.levels.some((r) => r.slots.some((n) => n > 0));

/** Classes whose Extra Attack (2 attacks) comes at their level 5; the Fighter's goes further. */
const EXTRA_ATTACK_AT_5 = ["Barbarian", "Monk", "Paladin", "Ranger"];

/** "None of your classes cast spells" / "Wizards don't…": a build that can't do something. */
export const noneOf = (b: Build, verb: string) =>
  b.classes.length > 1 ? `None of your classes ${verb}` : b.class ? `${b.class}s don't ${verb}` : `This class doesn't ${verb}`;

/** What a class gives as a later class, in words: "only its Hit Point Die", or its list. */
export const laterClassText = (cls: ClassRules) => (/^Hit Point Die\.?$/.test(cls.multiclass?.text ?? "")
  ? `As a later class, ${cls.name} gives only its Hit Point Die: no saving throws or other proficiencies.`
  : `As a later class, ${cls.name} gives: ${cls.multiclass?.text ?? "its Hit Point Die."} Not its saving throws or its other proficiencies: those come only with the class you start with.`);

/** Extra Attack and its Fighter improvements, for one class at its level. They don't add up. */
function attacksFrom(t: Taken): number {
  const n = t.pick.name, lvl = t.pick.level;
  if (n === "Fighter") return lvl >= 20 ? 4 : lvl >= 11 ? 3 : lvl >= 5 ? 2 : 1;
  return EXTRA_ATTACK_AT_5.includes(n) && lvl >= 5 ? 2 : 1;
}

/** The SRD's Markdown emphasis taken out, for the sheet's plain text. */
const plain = (t: string) => t.replace(/\*\*_|_\*\*|\*\*|\b_|_\b/g, "");
/** A feature's name as the SRD's are matched: ’ as ', without the class table's "(two uses)". */
const featureKey = (n: string) => n.replace(/’/g, "'").replace(/ \(.*\)$/, "").trim().toLowerCase();
/** A class's value in its level table's column of this label ("Rage damage"), or "". */
const column = (t: Taken | undefined, label: string) => {
  const i = t?.cls?.column_labels.indexOf(label) ?? -1;
  return i >= 0 ? String(t?.row?.columns[i] ?? "") : "";
};

/** A feature a class has by its level, with the SRD text the rules data has for it. */
export interface Gained extends FeatureText { t: Taken; sub: boolean }
/** A class's features up to its level (its level table's), its subclass's in the table's
 *  "Subclass feature" places when the rules data has them. */
function gainedOf(t: Taken): Gained[] {
  const texts = t.cls?.feature_texts ?? [];
  const subs = t.sub?.feature_texts ?? [];
  const out: Gained[] = [];
  for (const r of t.cls?.levels ?? []) {
    if (r.level > t.pick.level) break;
    for (const name of r.features) {
      if (name === "Subclass feature" && subs.length) continue;
      out.push({ name, level: r.level, text: texts.find((x) => featureKey(x.name) === featureKey(name))?.text ?? "", t, sub: false });
    }
    out.push(...subs.filter((f) => f.level === r.level).map((f) => ({ ...f, t, sub: true })));
  }
  return out;
}

/** The damage types (SRD 5.2.1, Rules Glossary). */
export const DAMAGE_TYPES = ["Acid", "Bludgeoning", "Cold", "Fire", "Force", "Lightning", "Necrotic", "Piercing", "Poison", "Psychic", "Radiant", "Slashing", "Thunder"];
/** Resistances a subclass feature lets the player choose: the damage types it can be, and when it
 *  can be changed (SRD 5.2.1: Draconic Sorcery's Elemental Affinity, the Fiend's Fiendish Resilience). */
export const RESISTANCE_CHOICES: { feature: string; cls: string; types: string[]; change: string }[] = [
  { feature: "Elemental Affinity", cls: "Sorcerer", types: ["Acid", "Cold", "Fire", "Lightning", "Poison"], change: "you choose it once" },
  { feature: "Fiendish Resilience", cls: "Warlock", types: DAMAGE_TYPES.filter((d) => d !== "Force"), change: "you can choose again after each Short or Long Rest" },
];
/** Circle of the Land's Nature's Ward: a Resistance by the land chosen (SRD 5.2.1, Druid level 10). */
const NATURES_WARD: Record<string, string> = { Arid: "Fire", Polar: "Cold", Temperate: "Lightning", Tropical: "Poison" };

/** The resistance choices a build has reached (its subclass has the feature by its level), with the type chosen. */
export function resistanceChoices(b: Build, p: Parts) {
  return p.taken.flatMap((t) => gainedOf(t).filter((g) => g.sub).flatMap((g) => RESISTANCE_CHOICES
    .filter((c) => c.cls === t.pick.name && featureKey(c.feature) === featureKey(g.name))
    .map((c) => {
      const chosen = b.feature_options[t.pick.name]?.[c.feature] ?? "";
      return { ...c, chosen: c.types.includes(chosen) ? chosen : "" };
    })));
}

/** What a weapon's attack gets from features besides its numbers: the Critical Hit range
 *  (Champion), Rage Damage and Sneak Attack at the character's level ("" without), and Pact of the
 *  Blade. */
interface AttackExtras { crit: number; rage: string; sneak: string; pactBlade: boolean }

/** The four Fighting Style feats (SRD 5.2.1), as the sheet applies them. */
export const STYLE_TEXT: Record<string, string> = {
  Archery: "You gain a +2 bonus to attack rolls you make with Ranged weapons (included in your attacks).",
  Defense: "While you're wearing Light, Medium, or Heavy armor, you gain a +1 bonus to Armor Class (included in your AC).",
  "Great Weapon Fighting": "When you roll damage for an attack you make with a Melee weapon that you are holding with two hands, you can treat any 1 or 2 on a damage die as a 3. The weapon must have the Two-Handed or Versatile property to gain this benefit (noted on those weapons).",
  "Two-Weapon Fighting": "When you make an extra attack as a result of using a weapon that has the Light property, you can add your ability modifier to the damage of that attack if you aren't already adding it to the damage (included in the off-hand damage of Light weapons).",
};

function weapon(w: WeaponRules, b: Build, p: Parts, mods: Record<Ability, number>, sc: Record<Ability, number>, pb: number, rules: Rules, masteries: number, extra: AttackExtras): BuiltWeapon {
  const rule = p.cls?.weapon_rule ?? "Simple";
  const light = hasProperty(w, "Light");
  const finesse = hasProperty(w, "Finesse");
  // Martial weapons can also come from a class taken later (Multiclassing: Fighter, Paladin...).
  // And from a role (Divine Order's Protector), whichever class it's in.
  const martialFrom = p.taken.find((t) => !t.first && t.cls?.multiclass?.martial_weapons) || featureOptions(b, p).some((o) => o.chosen?.martial_weapons);
  const proficient = rule === "All" || w.category === "Simple" || (rule === "Monk" && light) || (rule === "Rogue" && (light || finesse))
    || !!p.cls?.extra_weapons?.includes(w.name) || (!!martialFrom && w.category === "Martial");
  const monkWeapon = martialArts(b, p) && w.kind === "Melee" && (w.category === "Simple" || light);
  const ranged = w.kind === "Ranged";
  const ability: Ability = finesse || monkWeapon ? (mods.dex > mods.str ? "dex" : "str") : ranged ? "dex" : "str";
  const mod = mods[ability];
  const styles = chosenStyles(b, p);
  const archery = styles.includes("Archery") && ranged;
  const attack = mod + (proficient ? pb : 0) + (archery ? 2 : 0);
  const [weaponDie, ...type] = w.damage.split(" ");
  // Martial Arts: a Monk weapon can use the Martial Arts die instead, when it's bigger.
  const artsDie = monkWeapon ? String(takenOf(p, "Monk")?.row?.columns[0] ?? "") : "";
  const sides = (d: string) => Number(d.match(/d(\d+)/)?.[1] ?? 0);
  const dice = artsDie && sides(artsDie) > sides(weaponDie) ? artsDie : weaponDie;
  const plus = (m: number) => (m === 0 ? "" : signed(m));
  const damage = `${dice}${plus(mod)} ${type.join(" ")}`.trim();
  const why = finesse
    ? " (finesse: Str or Dex, whichever is higher)"
    : monkWeapon ? " (Martial Arts: Monks can use Dex)"
    : ranged ? " (ranged weapons use Dex)"
    : hasProperty(w, "Thrown") ? " (melee weapon, thrown or not: Str)" : " (melee weapons use Str)";
  const heavyLow = hasProperty(w, "Heavy") && sc[ranged ? "dex" : "str"] < 13;
  const how = `${w.name}: ${signed(attack)} = ${ABILITY_NAMES[ability].slice(0, 3)} ${signed(mod)}${why}`
    + (proficient ? ` + Prof ${signed(pb)}` : " + no Prof (not proficient)")
    + (archery ? " + Archery 2" : "")
    + (heavyLow ? `. Heavy weapon and your ${ranged ? "Dex" : "Str"} is under 13: Disadvantage.` : "");
  const masteryText = rules.masteries.find((m) => m.name === w.mastery)?.text ?? "";
  const twf = styles.includes("Two-Weapon Fighting");
  // Great Weapon Fighting: a Melee weapon with Two-Handed or Versatile, held in two hands.
  const gwf = styles.includes("Great Weapon Fighting") && !ranged && (/two-handed/i.test(w.properties) || hasProperty(w, "Versatile"));
  // Rage Damage: attacks using Strength. Sneak Attack: a Finesse or a Ranged weapon.
  const rage = extra.rage && ability === "str" ? extra.rage : "";
  const sneak = extra.sneak && (finesse || ranged) ? extra.sneak : "";
  // Pact of the Blade: a Melee weapon bonded as the pact weapon, with Charisma and proficiency.
  const pact = extra.pactBlade && !ranged ? { attack: mods.cha + pb, damage: `${dice}${plus(mods.cha)}` } : null;
  const offHand = `${dice}${twf || mod < 0 ? plus(mod) : ""}`;
  const gwfText = "Great Weapon Fighting: held in two hands, treat any 1 or 2 on a damage die as a 3";
  const critText = extra.crit < 20 ? `Critical Hit on ${extra.crit}–20` : "";
  const damageHow = `Damage ${damage} = ${dice === weaponDie ? "weapon die" : "Martial Arts die (bigger than the weapon's)"} + the same ${ABILITY_NAMES[ability].slice(0, 3)} modifier.`
    + (hasProperty(w, "Versatile") ? " Versatile: bigger die two-handed (see properties)." : "")
    + (light ? ` Light: an extra attack with a different Light weapon as a Bonus Action, ${offHand} damage (${twf ? "Two-Weapon Fighting adds the modifier" : "no modifier unless it's negative"}).` : "")
    + (gwf ? ` ${gwfText}.` : "")
    + (rage ? ` While raging: ${rage} damage (Rage Damage).` : "")
    + (sneak ? ` Sneak Attack: +${sneak} once per turn, with Advantage or an ally next to the target.` : "")
    + (pact ? ` As your pact weapon (Pact of the Blade): ${signed(pact.attack)} to hit with Cha, ${pact.damage} damage.` : "")
    + (critText ? ` ${critText}.` : "")
    + (masteries > 0 ? ` Mastery ${w.mastery}: ${masteryText}` : "");
  const notes = [`Uses ${ABILITY_NAMES[ability].slice(0, 3)}`, w.properties, proficient ? "" : "NOT PROFICIENT",
    light && `off-hand ${offHand}`, gwf && "GWF: 1s and 2s on damage dice count as 3 (two-handed)", rage && `Rage ${rage}`,
    sneak && `Sneak Attack +${sneak} once a turn (Advantage, or an ally by the target)`, pact && `pact weapon ${signed(pact.attack)}, ${pact.damage} (Cha)`, critText].filter(Boolean).join(" · ");
  return { name: w.name, attack, damage, mastery: masteries > 0 ? w.mastery : "", notes, proficient, how, damageHow };
}

/** A class's spellcasting: its ability, save DC and attack, and how many cantrips and prepared
 *  spells it has at its own level (each class prepares its own: Multiclassing, Spellcasting). */
export interface CasterClass {
  name: string; level: number; ability: Ability; dc: number; attack: number; cantrips: number; prepared: number;
  /** The highest level of spell it can prepare: by its own table, whatever slots multiclassing gives. */
  highest: number;
  /** The lists its level 1+ spells come from: its own, and any a feature opens at its level
   *  (Magical Secrets). Its cantrips come from its own list only. */
  lists: string[];
  /** The features that open the other lists ("Magical Secrets"), for saying why. */
  listsFrom: string[];
  how: string;
}

/**
 * Matching choices to the places they can go (skill picks to the classes that give them, each
 * from its own list; Expertise to the classes that give it). `slots` are the places, each with the
 * choices it takes (null: any). Returns, for each slot, the choice put there ("" if none), filling
 * as many slots as can be (augmenting paths: the lists are short).
 */
export function matchSlots(choices: string[], slots: (string[] | null)[]): string[] {
  const owner = new Map<string, number>(); // choice → slot
  const fits = (slot: number, choice: string) => slots[slot] === null || slots[slot]!.includes(choice);
  const place = (slot: number, seen: Set<string>): boolean => {
    for (const choice of choices) {
      if (!fits(slot, choice) || seen.has(choice)) continue;
      seen.add(choice);
      const held = owner.get(choice);
      if (held === undefined || place(held, seen)) {
        owner.set(choice, slot);
        return true;
      }
    }
    return false;
  };
  slots.forEach((_, i) => place(i, new Set()));
  const out = slots.map(() => "");
  for (const [choice, slot] of owner) out[slot] = choice;
  return out;
}

/** What a character's scores lack to multiclass into or out of a class (13 in its primary
 *  ability: "Strength 13 (you have 10)"), or "" if nothing. */
export function primaryShort(cls: ClassRules, sc: Record<Ability, number>): string {
  // Rules data from another device or an edit could have any shape: only a list of abilities counts.
  const need = (Array.isArray(cls.primary_abilities) ? cls.primary_abilities : []).filter((a) => a in sc);
  if (!need.length) return "";
  const ok = cls.primary_any ? need.some((a) => sc[a] >= 13) : need.every((a) => sc[a] >= 13);
  return ok ? "" : need.filter((a) => sc[a] < 13 || cls.primary_any).map((a) => `${ABILITY_NAMES[a]} 13 (you have ${sc[a]})`).join(cls.primary_any ? " or " : " and ");
}

export function work(b: Build, rules: Rules): Sheet {
  const p = parts(b, rules);
  const { cls, species, lineage, background, taken } = p;
  const added = taken.filter((t) => !t.first);
  const multi = added.length > 0;
  const pb = profBonus(b.level);
  const sc = scores(b, rules);
  const mods = Object.fromEntries(ABILITIES.map((a) => [a, modOf(sc[a])])) as Record<Ability, number>;
  const styles = chosenStyles(b, p);
  const roles = featureOptions(b, p);
  const invocations = invocationsOf(b, p);
  // Every class feature reached, the subclasses' with them: what the sheet applies by name.
  const gained = taken.flatMap(gainedOf);
  const has = (name: string) => gained.find((g) => featureKey(g.name) === featureKey(name));
  const invoked = (name: string) => !!invocations?.list.some((i) => i.name === name && i.rules && i.rules.level <= invocations.taken.pick.level);
  const S = signed;
  const named = (t: Taken) => `${t.pick.name} ${t.pick.level}`;
  const classText = taken.map(named).join(" / ");

  const scoreHow = Object.fromEntries(ABILITIES.map((a) => {
    const raw = b.base[a] + (b.background_bonus[a] ?? 0) + (b.other_bonus[a] ?? 0);
    return [a, `Score ${sc[a]} = base ${b.base[a]} + background ${b.background_bonus[a] ?? 0} + other ${b.other_bonus[a] ?? 0}`
      + (raw > rules.score_cap ? ` (capped at ${rules.score_cap})` : "") + (capstone(b, a) ? ` + 4 from your level 20 feature (up to 25)` : "") + `. Modifier ${S(mods[a])} = (score − 10) ÷ 2, rounded down.`];
  })) as Record<Ability, string>;

  // Skills: background skills, then the player's picks; Expertise on top. Bards from level 2 add
  // half their Proficiency Bonus to the rest (Jack of All Trades: skill checks only).
  const jack = classLevel(b, "Bard") >= 2;
  const bgSkills = (background?.skills ?? []).map(skillKey);
  const skills: Sheet["skills"] = {};
  for (const [name, ab] of Object.entries(rules.skills)) {
    const key = skillKey(name);
    const fromBg = bgSkills.includes(key);
    const picked = b.skill_picks.includes(key);
    const expert = (fromBg || picked) && b.expertise.includes(key);
    const prof: SkillProficiency = expert ? "expertise" : fromBg || picked ? "proficient" : jack ? "half" : "none";
    const bonus = mods[ab] + (prof === "expertise" ? 2 * pb : prof === "proficient" ? pb : prof === "half" ? Math.floor(pb / 2) : 0);
    skills[key] = { prof, from: fromBg ? "Background" : picked ? "Your pick" : "", bonus };
  }
  // A role's bonus to some skills' checks (Thaumaturge: Wisdom modifier, at least +1, to Arcana and Religion).
  for (const r of roles) {
    const cb = r.chosen?.check_bonus;
    for (const name of cb?.skills ?? []) {
      const x = skills[skillKey(name)];
      if (!x) continue;
      x.bonus += Math.max(cb!.min, mods[cb!.ability]);
      x.extraBonus = (x.extraBonus ?? 0) + Math.max(cb!.min, mods[cb!.ability]);
      x.extra = [x.extra, `${r.chosen!.name} +${Math.max(cb!.min, mods[cb!.ability])}`].filter(Boolean).join(", ");
    }
  }
  // Skilled can be taken more than once (a background's, and Lessons of the First Ones'): 3 each time.
  const skilled = p.feats.filter((f) => f === "Skilled").length;
  // A class taken later may give a skill: from its own list (Ranger, Rogue) or any (Bard).
  const mcSkills: { from: string; picks: number; options: string[] | "any" }[] = added
    .map((t) => ({ from: t.pick.name, picks: t.cls?.multiclass?.skill_picks ?? 0, options: t.cls?.multiclass?.skill_options ?? [] })).filter((x) => x.picks > 0);
  // Features that give skills: Primal Knowledge (one from the Barbarian's list), the College of
  // Lore's Bonus Proficiencies (any three).
  const primal = has("Primal Knowledge");
  const featureSkills = [
    ...(primal ? [{ from: "Primal Knowledge", picks: 1, options: primal.t.cls!.skill_options }] : []),
    ...(has("Bonus Proficiencies") ? [{ from: "Bonus Proficiencies", picks: 3, options: "any" as const }] : []),
  ];
  mcSkills.push(...featureSkills);
  const mcAny = mcSkills.filter((x) => x.options === "any").reduce((n, x) => n + x.picks, 0);
  const mcListed = mcSkills.filter((x) => x.options !== "any");
  const classPicks = (cls?.skill_picks ?? 0) + mcListed.reduce((n, x) => n + x.picks, 0);
  const allowed = classPicks + mcAny + (species?.extra_skill_picks ?? 0) + 3 * skilled;
  const picks = b.skill_picks.filter((k) => !bgSkills.includes(k));
  // Each class's picks come from its own list: the starting class's, then each later class's.
  // Matched pick by pick, so the starting class's can't all be taken from a later class's list.
  const listOf = (o: string[] | "any") => (o === "any" ? null : o.map(skillKey));
  const classSlots: { from: string; list: string[] | null }[] = [
    ...Array.from({ length: cls?.skill_picks ?? 0 }, () => ({ from: cls!.name, list: listOf(cls!.skill_options) })),
    ...mcSkills.flatMap((x) => Array.from({ length: x.picks }, () => ({ from: x.from, list: listOf(x.options) }))),
  ];
  const freePicks = allowed - classSlots.length;
  const placed = matchSlots(picks, [...classSlots.map((x) => x.list), ...Array.from({ length: Math.max(0, freePicks) }, () => null)]);
  const unplaced = classSlots.filter((_, i) => !placed[i] && classSlots[i].list).map((x) => x.from);
  // Picks that went nowhere because they're on no list that has room.
  const outsideClass = picks.length - placed.filter(Boolean).length;
  // The Elf's extra skill (Keen Senses) is one of a few: one of them must be among the skills.
  const speciesOptions = species?.extra_skill_options?.map(skillKey);
  const keenMissing = !!speciesOptions && ![...picks, ...bgSkills].some((k) => speciesOptions.includes(k));
  // Skilled gives three skills or tools: tools aren't picked here, so up to three fewer is fine.
  const enough = skilled ? picks.length <= allowed && picks.length >= allowed - 3 * skilled : picks.length === allowed;
  const shortLists = enough && picks.length >= classSlots.length ? [...new Set(unplaced)] : [];
  const pickOK = enough && outsideClass === 0 && !shortLists.length && !keenMissing;

  // Expertise: Rogue (2 at 1, 4 at 6), Bard (2 at 2, 4 at 9), Ranger (1 at 2, 3 at 9), Wizard (1
  // at 2), each by its own class level, added up across classes.
  const expertiseFrom = taken.map((t) => {
    let n = 0;
    for (const [lvl, k] of Object.entries(t.cls?.expertise ?? {})) if (t.pick.level >= Number(lvl)) n = Math.max(n, k);
    return { t, n };
  }).filter((x) => x.n > 0);
  const expertiseAllowed = expertiseFrom.reduce((n, x) => n + x.n, 0);
  // Each class's Expertise goes where that class allows (the Wizard's Scholar: a few skills).
  const limits = expertiseFrom.map((x) => x.t.cls?.expertise_options ?? null);
  const limitNames = limits.length && limits.every(Boolean) ? [...new Set(limits.flat() as string[])] : null;
  const expertiseOptions = limitNames?.map(skillKey) ?? null;
  const expertSkills = Object.entries(skills).filter(([, v]) => v.prof === "expertise").map(([k]) => k);
  const expertiseUsed = expertSkills.length;
  const expertiseSlots = expertiseFrom.flatMap((x) => Array.from({ length: x.n }, () => x.t.cls?.expertise_options?.map(skillKey) ?? null));
  const badExpertise = expertiseUsed <= expertiseAllowed ? expertiseUsed - matchSlots(expertSkills, expertiseSlots).filter(Boolean).length : 0;
  const limitedBy = expertiseFrom.filter((x) => x.t.cls?.expertise_options).map((x) => `${x.t.pick.name}'s on ${x.t.cls!.expertise_options!.join(", ")}`);
  const expertiseOK = expertiseUsed <= expertiseAllowed && badExpertise === 0;
  const someLater = taken.some((t) => t.pick.level < 20 && t.cls?.expertise && Object.keys(t.cls.expertise).length);
  const expertiseText = expertiseAllowed
    ? `Expertise ${expertiseUsed} of ${expertiseAllowed}${limitNames ? ` (${limitNames.join(", ")})` : " (on skills you're proficient in)"}.`
    : expertiseUsed ? `${multi ? "Your classes give" : `${b.class || "This class"} gets`} no Expertise${someLater ? " yet" : ""}: remove it.` : "";
  const pickText = `Used ${picks.length} of ${allowed} (class ${cls?.skill_picks ?? 0}`
    + mcSkills.map((x) => `, ${x.from} ${x.picks}`).join("")
    + (species?.extra_skill_picks ? `, ${species.name} ${species.extra_skill_picks}` : "") + (skilled ? `, Skilled feat${skilled > 1 ? ` ×${skilled}` : ""} ${3 * skilled} skills or tools` : "") + ")."
    + (outsideClass > 0 ? ` ${outsideClass} of your picks ${outsideClass > 1 ? "aren't" : "isn't"} on a list with room for ${outsideClass > 1 ? "them" : "it"}.` : "")
    + (shortLists.length ? ` Still to pick from the ${shortLists.join(" and ")} list${shortLists.length > 1 ? "s" : ""}.` : "")
    + (!outsideClass && !shortLists.length && classSlots.some((x) => x.list) ? ` Class picks come from ${[...new Set(classSlots.filter((x) => x.list).map((x) => `the ${x.from}`))].join(" and ")} list.` : "")
    + (keenMissing ? ` The ${species!.name}'s skill must be one of ${species!.extra_skill_options!.join(", ")}.` : "");

  // Training: the starting class's, plus what each later class gives (Multiclassing).
  // And a role's (Divine Order's Protector: Heavy armor).
  const roleArmor = (a: FeatureOption["armor"]) => roles.some((r) => r.chosen?.armor === a);
  const trained = cls ? {
    light: cls.armor_training.light || added.some((t) => t.cls?.multiclass?.armor_training.light) || roleArmor("light"),
    medium: cls.armor_training.medium || added.some((t) => t.cls?.multiclass?.armor_training.medium) || roleArmor("medium"),
    heavy: cls.armor_training.heavy || added.some((t) => t.cls?.multiclass?.armor_training.heavy) || roleArmor("heavy"),
    shield: cls.armor_training.shield || added.some((t) => t.cls?.multiclass?.armor_training.shield),
  } : undefined;

  // Armor Class. Unarmored ways to work it out: Unarmored Defense, from the first class that gave
  // it (it can't be gained again from another class), and Draconic Resilience (a Draconic Sorcerer
  // from level 3). Only one counts at a time (Multiclassing, Armor Class): each is worked out, and
  // the highest is used.
  const armor = p.armor;
  const cat = armor?.category ?? "None";
  const unarmored = cat === "None";
  const ud = unarmoredDefense(p);
  const draconic = draconicSorcerer(p);
  let acValue: number;
  let acHow: string;
  if (unarmored) {
    const ways: [number, string][] = [[10 + mods.dex, `No armor: 10 + Dex ${S(mods.dex)}`]];
    if (ud?.cls?.unarmored_defense === "Barbarian")
      ways.push([10 + mods.dex + mods.con, `Unarmored Defense (Barbarian): 10 + Dex ${S(mods.dex)} + Con ${S(mods.con)}`]);
    if (ud?.cls?.unarmored_defense === "Monk" && !b.shield)
      ways.push([10 + mods.dex + mods.wis, `Unarmored Defense (Monk): 10 + Dex ${S(mods.dex)} + Wis ${S(mods.wis)}`]);
    if (draconic) ways.push([10 + mods.dex + mods.cha, `Draconic Resilience (Sorcerer): 10 + Dex ${S(mods.dex)} + Cha ${S(mods.cha)}`]);
    [acValue, acHow] = ways.reduce((best, w) => (w[0] > best[0] ? w : best));
    if (ways.length > 2) acHow += ` (the highest of ${ways.length - 1} ways: only one counts at a time)`;
  } else {
    // Heavy armor has no Dex at all, not even a negative one (SRD 5.2.1, Armor table).
    const dex = cat === "Heavy" ? 0 : Math.min(mods.dex, armor!.max_dex);
    acValue = armor!.base_ac + dex;
    acHow = `${armor!.name} ${armor!.base_ac}` + (cat === "Heavy" ? " (heavy armor: no Dex)" : ` + Dex ${S(dex)}${cat === "Medium" ? " (medium armor: Dex counts up to +2)" : ""}`);
  }
  // Without shield training there's no AC bonus from it (rules glossary: Armor Training).
  const shieldTrained = trained?.shield ?? false;
  if (b.shield && shieldTrained) {
    acValue += 2;
    acHow += " + Shield 2";
  } else if (b.shield) {
    acHow += " (no Shield bonus: not trained with shields)";
  }
  if (styles.includes("Defense") && !unarmored) {
    acValue += 1;
    acHow += " + Defense style 1";
  }

  // Initiative: Dex, plus Proficiency with Alert. Jack of All Trades doesn't apply (not a skill check).
  const alert = hasFeat(p, "Alert");
  const initiative = mods.dex + (alert ? pb : 0);
  const initHow = `Initiative ${S(initiative)} = Dex ${S(mods.dex)}${alert ? ` + Alert feat (Prof ${S(pb)})` : ""}. Roll d20 + this when a fight starts.`
    + (jack ? " (Jack of All Trades doesn't apply: Initiative isn't a skill check.)" : "");

  // Hit Points: the starting class's full die at level 1, then each class's average for each of
  // its levels after that (a class taken later counts all its levels: Multiclassing, Hit Points).
  // Dwarven Toughness and Tough add per level.
  const die = cls?.hit_die ?? 8;
  const tough = hasFeat(p, "Tough");
  const spHp = species?.hp_per_level ?? 0;
  const later = taken.map((t) => ({ t, die: t.cls?.hit_die ?? 8, levels: t.first ? t.pick.level - 1 : t.pick.level })).filter((x) => x.levels > 0);
  const laterHp = later.reduce((n, x) => n + x.levels * (x.die / 2 + 1 + mods.con), 0);
  // Draconic Resilience: +3 at Sorcerer level 3 and +1 for each Sorcerer level after, so the
  // Sorcerer's level.
  const draconicHp = draconic ? draconic.pick.level : 0;
  const hpValue = Math.max(1, die + mods.con + laterHp + spHp * b.level + (tough ? 2 * b.level : 0) + draconicHp + b.extra_hp);
  const laterText = later.map((x) => multi
    ? `${x.t.pick.name} ${x.levels} level${x.levels > 1 ? "s" : ""}${x.t.first ? " after level 1" : ""}: ${x.die / 2 + 1} + Con ${S(mods.con)} each (average of d${x.die})`
    : `levels 2–${b.level}: ${x.die / 2 + 1} + Con ${S(mods.con)} each (average)`).join("; ");
  const hpHow = cls
    ? `HP max ${hpValue} = level 1: the full d${die} (${die}) + Con ${S(mods.con)}${multi ? ` (${cls.name}, your first class)` : ""}`
      + (laterText ? `; ${laterText}` : "")
      + (spHp > 0 ? `; ${species!.name} +${spHp * b.level}` : "") + (tough ? `; Tough feat +${2 * b.level}` : "")
      + (draconicHp ? `; Draconic Resilience +${draconicHp} (Sorcerer level)` : "")
      + (b.extra_hp ? `; extra from rolling ${S(b.extra_hp)}` : "")
    : "Pick a class.";
  // Hit Point Dice: one per level, of each class's die; the same dice pool together.
  const hitDice: { die: number; count: number }[] = [];
  for (const t of taken) {
    const d = t.cls?.hit_die ?? 8;
    const pool = hitDice.find((x) => x.die === d);
    if (pool) pool.count += t.pick.level;
    else hitDice.push({ die: d, count: t.pick.level });
  }
  hitDice.sort((x, y) => y.die - x.die);

  // Speed.
  const monk = takenOf(p, "Monk");
  const strShort = !!armor && armor.str_required > 0 && sc.str < armor.str_required;
  const monkMove = martialArts(b, p) ? parseInt(String(monk?.row?.columns[2] ?? "").replace(/[^\d]/g, ""), 10) || 0 : 0;
  const barbMove = classLevel(b, "Barbarian") >= 5 && cat !== "Heavy" ? 10 : 0;
  // Roving (Ranger 6): +10 ft without Heavy armor.
  const roving = !!has("Roving");
  const roveMove = roving && cat !== "Heavy" ? 10 : 0;
  const linSpeed = lineage?.extra_speed ?? 0;
  const speedValue = (species?.speed ?? 30) + linSpeed + monkMove + barbMove + roveMove - (strShort ? 10 : 0);
  const speedHow = `Speed ${speedValue} ft = ${species?.name ?? "base"} ${species?.speed ?? 30} ft`
    + (linSpeed ? ` + ${lineage!.name} ${linSpeed} ft` : "") + (monkMove ? ` + Unarmored Movement ${monkMove} ft` : "")
    + (barbMove ? " + Fast Movement 10 ft" : "") + (roveMove ? " + Roving 10 ft" : "")
    + (strShort ? ` − 10 ft (Str ${sc.str} is below this armor's ${armor!.str_required})` : "");
  // Climb and Swim Speeds equal to the Speed: Roving (both), the Thief's Second-Story Work (Climb),
  // the Gift of the Depths invocation (Swim).
  const climbFrom = [roving && "Roving", has("Second-Story Work") && "Second-Story Work"].filter(Boolean) as string[];
  const swimFrom = [roving && "Roving", invoked("Gift of the Depths") && "Gift of the Depths"].filter(Boolean) as string[];
  const otherSpeeds = [climbFrom.length && `Climb ${speedValue} ft`, swimFrom.length && `Swim ${speedValue} ft`].filter(Boolean).join(", ");
  const otherSpeedsHow = otherSpeeds
    ? [climbFrom.length && `Climb Speed equal to your Speed (${climbFrom.join(", ")})`, swimFrom.length && `Swim Speed equal to your Speed (${swimFrom.join(", ")})`].filter(Boolean).join("; ") + "."
    : "No Climb, Swim or Fly Speed: climbing and swimming cost 1 extra foot per foot moved.";

  const fromLineage = (lineage?.darkvision ?? 0) > (species?.darkvision ?? 0);
  const dark = Math.max(species?.darkvision ?? 0, lineage?.darkvision ?? 0);
  const darkHow = dark ? `${fromLineage ? lineage!.name : species?.name} Darkvision: within ${dark} ft you see dim light as bright and darkness as dim (shades of grey).` : "No Darkvision: you need light to see.";
  // Other senses: Feral Senses (Ranger 18), Devil's Sight and Witch Sight (invocations).
  const senses = [
    has("Feral Senses") && ["Blindsight 30 ft", "Blindsight 30 ft", "Feral Senses"],
    invoked("Witch Sight") && ["Truesight 30 ft", "Truesight 30 ft", "Witch Sight"],
    invoked("Devil's Sight") && ["Devil's Sight 120 ft", "You see normally in Dim Light and Darkness, magical or not, within 120 ft", "Devil's Sight"],
  ].filter((x): x is string[] => !!x);
  const sensesText = senses.map(([short]) => short).join(", ");
  const sensesHow = senses.length ? `${senses.map(([, what, from]) => `${what} (${from})`).join("; ")}.` : "";

  // Damage Resistances: the species' and lineage's, and subclass features' (Nature's Ward by the
  // land chosen; Elemental Affinity and Fiendish Resilience by the type chosen).
  const resist: [string, string][] = [
    ...(species?.resistances ?? []).filter(Boolean).map((d): [string, string] => [d, species!.name]),
    ...(lineage?.resistances ?? []).filter(Boolean).map((d): [string, string] => [d, lineage!.name]),
  ];
  const ward = has("Nature's Ward");
  if (ward && NATURES_WARD[b.spell_options[ward.t.pick.name] ?? ""]) resist.push([NATURES_WARD[b.spell_options[ward.t.pick.name]], "Nature's Ward"]);
  const typeChoices = resistanceChoices(b, p);
  for (const c of typeChoices.filter((x) => x.chosen)) resist.push([c.chosen, c.feature]);
  const resistances = resist.filter(([d], i) => resist.findIndex(([x]) => x === d) === i).map(([type, from]) => ({ type, from }));
  const immunities = ward ? [{ type: "Poisoned", from: "Nature's Ward" }] : [];
  const rageResist = has("Rage") && cat !== "Heavy" ? " While raging: Resistance to Bludgeoning, Piercing and Slashing damage (Rage)." : "";
  const resistHow = (resist.length ? `Resistance (half damage) to ${resist.map(([d, from]) => `${d} (${from})`).join(", ")}.` : "No Damage Resistances.") + rageResist;
  const immuneHow = ward ? "Immune to the Poisoned condition (Nature's Ward)." : "";

  // A role's bonus is to checks only: not passive scores.
  const perception = (skills.perception?.bonus ?? mods.wis) - (skills.perception?.extraBonus ?? 0);
  const ppHow = `Passive Perception ${10 + perception} = 10 + your Perception bonus ${S(perception)} (Wis ${S(mods.wis)}${perception !== mods.wis ? " + proficiency" : ""}). The DM uses it to see if you notice things without rolling.`;

  // Spellcasting, class by class: each uses its own ability, and prepares its own spells.
  const casters: CasterClass[] = taken.filter((t) => t.cls?.spell_ability).map((t) => {
    const sa = t.cls!.spell_ability!;
    const dc = 8 + pb + mods[sa], attack = pb + mods[sa];
    const own = (t.row?.slots ?? []).reduce((h, n, k) => (n > 0 ? k + 1 : h), 0);
    const opened = (t.cls!.spell_lists ?? []).filter((l) => t.pick.level >= l.level);
    return {
      name: t.pick.name, level: t.pick.level, ability: sa, dc, attack, cantrips: (t.row?.cantrips ?? 0) + roles.filter((r) => r.cls === t.pick.name).reduce((n, r) => n + (r.chosen?.extra_cantrips ?? 0), 0),
      prepared: t.row?.prepared ?? 0,
      highest: Math.max(own, t.row?.pact_level ?? 0),
      lists: [t.pick.name, ...opened.flatMap((l) => l.lists).filter((l) => l !== t.pick.name)].filter((l, i, all) => all.indexOf(l) === i),
      listsFrom: opened.map((l) => l.feature),
      how: `${multi ? `${t.pick.name}: s` : "S"}pell save DC ${dc} = 8 + Prof ${S(pb)} + ${ABILITY_NAMES[sa]} ${S(mods[sa])}. Spell attack ${S(attack)} = Prof ${S(pb)} + ${ABILITY_NAMES[sa]} ${S(mods[sa])}.`,
    };
  });
  const spell = casters[0] ? { ability: casters[0].ability, dc: casters[0].dc, attack: casters[0].attack, how: casters.map((c) => c.how).join(" ") } : null;

  // Spell slots: one class with Spellcasting uses its own table; two or more, the Multiclass
  // Spellcaster table. Pact Magic (Warlock) is apart from both.
  const slotClasses = taken.filter(castsSpells);
  const casterLevel = slotClasses.reduce((n, t) => n + casterShare(t), 0);
  const slots = slotClasses.length > 1 ? nine(MULTICLASS_SLOTS[Math.min(20, casterLevel) - 1] ?? [])
    : nine(slotClasses[0]?.row?.slots ?? []);
  const slotHow = slotClasses.length > 1
    ? `Spell slots: the Multiclass Spellcaster table at level ${casterLevel} = ${slotClasses.map((t) => casterShare(t) === t.pick.level ? `${t.pick.name} ${t.pick.level}` : `half of ${t.pick.name} ${t.pick.level}, rounded up (${casterShare(t)})`).join(" + ")}.`
    : slotClasses[0] ? `Spell slots: the ${slotClasses[0].pick.name} table at ${slotClasses[0].pick.name} level ${slotClasses[0].pick.level}.` : "";
  const warlock = takenOf(p, "Warlock");
  const pact = { slots: warlock?.row?.pact_slots ?? 0, level: warlock?.row?.pact_level ?? 0 };

  // Extra Attack from two classes doesn't add up: the best one counts.
  const apa = Math.max(1, ...taken.map(attacksFrom));
  const bestAttacks = taken.find((t) => attacksFrom(t) === apa && apa > 1);
  const apaHow = `Attacks per Attack action: ${apa}` + (multi
    ? bestAttacks ? ` (from ${bestAttacks.pick.name}; Extra Attack from two classes doesn't add up).` : ". None of your classes gives Extra Attack yet."
    : b.class === "Fighter" ? ". Fighters get Extra Attack at 5, two extra at 11, three at 20."
    : EXTRA_ATTACK_AT_5.includes(b.class) ? `. ${b.class}s get Extra Attack (2 attacks) at level 5.`
    : `. ${b.class ? `${b.class}s don't` : "This class doesn't"} get Extra Attack.`);
  const masteries = Math.max(0, ...taken.map((t) => t.row?.masteries ?? 0));
  const masteryHow = masteries > 0 ? `Weapon Mastery: you can use the mastery property of ${masteries} kinds of weapon you're proficient with. You can swap one after a Long Rest.`
    : `${multi ? "Your classes don't" : b.class ? `${b.class}s don't` : "This class doesn't"} get Weapon Mastery.`;

  const extra: AttackExtras = {
    crit: has("Superior Critical") ? 18 : has("Improved Critical") ? 19 : 20,
    // No Rage in Heavy armor (SRD 5.2.1: it can't be entered, and ends if you don it).
    rage: has("Rage") && cat !== "Heavy" ? column(takenOf(p, "Barbarian"), "Rage damage") : "",
    sneak: has("Sneak Attack") ? column(takenOf(p, "Rogue"), "Sneak Attack") : "",
    pactBlade: invoked("Pact of the Blade"),
  };
  const weapons = b.weapons.map((n) => find(rules.weapons, n)).filter((w): w is WeaponRules => !!w).map((w) => weapon(w, b, p, mods, sc, pb, rules, masteries, extra));
  // Martial Arts: the higher of Str or Dex for Unarmed Strikes, and for the Grapple and Shove DC.
  const monkOK = martialArts(b, p);
  const uaAbility: Ability = monkOK && mods.dex > mods.str ? "dex" : "str";
  const uaMod = mods[uaAbility];
  // 1 + Str, which can be 0 but never negative (rules: Damage and Healing).
  const uaDamage = monkOK ? `${monk?.row?.columns[0] ?? "1d6"}${uaMod === 0 ? "" : S(uaMod)} Bludgeoning` : `${Math.max(0, 1 + mods.str)} Bludgeoning`;
  const grappleAbility = uaAbility;
  const grappleDC = 8 + mods[grappleAbility] + pb;
  const unarmed: BuiltWeapon = {
    name: "Unarmed Strike", attack: uaMod + pb, damage: uaDamage, mastery: "", proficient: true,
    notes: [`Uses ${ABILITY_NAMES[uaAbility].slice(0, 3)} · 5 ft reach · or Grapple / Shove (DC ${grappleDC})`,
      extra.rage && uaAbility === "str" && `Rage ${extra.rage}`, extra.crit < 20 && `Critical Hit on ${extra.crit}–20`].filter(Boolean).join(" · "),
    how: `Unarmed Strike: ${S(uaMod + pb)} = ${ABILITY_NAMES[uaAbility].slice(0, 3)} ${S(uaMod)}${monkOK ? " (Martial Arts: higher of Str or Dex)" : ""} + Prof ${S(pb)} (everyone is proficient).`,
    damageHow: `Damage ${uaDamage}${monkOK ? " (Martial Arts die + modifier)" : 1 + mods.str < 0 ? " (1 + Str, but never below 0)" : " (1 + Str)"}. Grapple or Shove instead: the target makes a Str or Dex save (its choice) against DC ${grappleDC} = 8 + ${ABILITY_NAMES[grappleAbility].slice(0, 3)} ${S(mods[grappleAbility])} + Prof ${S(pb)}.`
      + (extra.rage && uaAbility === "str" ? ` While raging: ${extra.rage} damage (Rage Damage).` : "") + (extra.crit < 20 ? ` Critical Hit on ${extra.crit}–20.` : ""),
  };

  // Resources, each by its class's level. Two classes with one of the same name keep their own
  // (2024: each class's Channel Divinity is "this class's", used for its own effects), so each
  // is named with its class.
  const resources: BuiltResource[] = [];
  const fromClasses = taken.flatMap((t) => [...(t.cls?.resources ?? []), ...(t.sub?.resources ?? [])].map((r) => ({ r, t })));
  // One that starts at a later level (Tireless at Ranger 10) isn't there before it.
  const started = (r: UseRules, level: number) => level >= (r.level ?? 1);
  for (const { r, t } of fromClasses) {
    const max = started(r, t.pick.level) ? resourceMax(r.max, t.pick.level, t.row, mods, pb) : 0;
    if (max <= 0) continue;
    const shared = fromClasses.filter((x) => x.r.name === r.name && started(x.r, x.t.pick.level) && resourceMax(x.r.max, x.t.pick.level, x.t.row, mods, pb) > 0).length > 1;
    const name = shared ? `${r.name} (${t.pick.name})` : r.name;
    resources.push({ name, max, reset: resetOf(r.short_rest, t.pick.level), how: resourceHow(r.max, name, max, t.pick.level, t.cls, pb, mods) });
  }
  for (const r of [species?.resource, ...(species?.resources ?? [])]) {
    if (!r || !started(r, b.level)) continue;
    const max = resourceMax(r.max, b.level, undefined, mods, pb);
    if (max > 0) resources.push({ name: r.name, max, reset: resetOf(r.short_rest, b.level), how: resourceHow(r.max, r.name, max, b.level, undefined, pb, mods) });
  }

  // Spells the classes, subclasses, species and lineage give, from the level each comes at (a
  // class's for a class or subclass, the character's for a species), with their free casts.
  const granted: GrantedSpell[] = [];
  const grant = (g: GrantRules, cls: string, ability: Ability | null, source: string, level: number, row?: LevelRow, owner?: ClassRules,
    how: { always?: boolean; atWill?: boolean; chosen?: boolean; noSlot?: boolean } = {}) => {
    const always = how.always ?? g.always_prepared;
    for (const sp of g.spells) {
      const same = granted.find((x) => x.class === cls && sameSpell(x, sp));
      if (!same) granted.push({ name: sp.name, level: sp.level, srd_id: sp.srd_id, class: cls, sources: [source], ability, always, atWill: !!how.atWill, chosen: !!how.chosen, noSlot: !!how.noSlot });
      else {
        if (!same.sources.includes(source)) same.sources.push(source);
        same.always ||= always;
        same.atWill ||= !!how.atWill;
        same.noSlot ||= !!how.noSlot;
        same.chosen ||= !!how.chosen;
      }
      const name = `${sp.name} (free cast)`;
      const max = g.free ? resourceMax(g.free.max, level, row, mods, pb) : 0;
      if (g.free && max > 0 && !resources.some((r) => r.name === name))
        resources.push({ name, max, reset: resetOf(g.free.short_rest, level), how: `${resourceHow(g.free.max, name, max, level, owner, pb, mods)} (${source}: cast without a spell slot)` });
    }
  };
  for (const t of taken) {
    if (!t.cls) continue;
    const where = (g: GrantRules) => `${g.feature} (${[g.option, `${t.pick.name} ${g.level}`].filter(Boolean).join(", ")})`;
    const option = b.spell_options[t.pick.name] ?? "";
    for (const g of [...(t.cls.granted_spells ?? []), ...(t.sub?.granted_spells ?? [])])
      if (t.pick.level >= g.level && (!g.option || g.option === option)) grant(g, t.pick.name, t.cls.spell_ability, where(g), t.pick.level, t.row, t.cls);
  }
  // An Eldritch Invocation's spells: cast without a slot (Gift of the Depths: once a Long Rest). The
  // SRD doesn't say which ability they use; as a Warlock feature's, they're listed as Warlock spells.
  for (const i of invocations?.list ?? []) {
    const r = i.rules, t = invocations!.taken;
    if (r?.spells.length) grant({ feature: r.name, level: r.level, spells: r.spells, option: "", always_prepared: false, free: r.free }, t.pick.name,
      t.cls!.spell_ability, `${r.name} (Eldritch Invocation)`, t.pick.level, t.row, t.cls, { noSlot: !r.free });
  }
  const speciesAbility = b.spell_ability && species?.spell_abilities?.includes(b.spell_ability) ? b.spell_ability : null;

  // Spells the player chooses for a feature (Spells you choose): each source's choices, with the
  // picks that fit (the first `count` of the right level), given like the fixed ones above.
  const choices: ChoiceSlot[] = [];
  const picksOf = (source: string, key: string) => b.choices[source]?.spells?.[key] ?? [];
  const choose = (source: string, from: string, rules: SpellChoiceRules[] | undefined, owner: string, ability: Ability | null,
    reached: (r: SpellChoiceRules) => boolean, at: { level: number; row?: LevelRow; cls?: ClassRules; caster?: number; abilities?: Ability[] }) => {
    // One that comes with a Fighting Style option is there only while that option is chosen.
    for (const r of (rules ?? []).filter((x) => !x.option || styleOf(b, owner) === x.option
      || (invocations?.taken.pick.name === owner && b.invocations.some((i) => i.name === x.option)))) {
      const maxLevel = r.up_to_slots ? Math.min(r.max_level, at.caster ?? 0) : r.max_level;
      const slot: ChoiceSlot = { source, key: r.key, from, rule: r, owner, ability, abilities: at.abilities ?? [], maxLevel, picks: picksOf(source, r.key), active: reached(r) };
      choices.push(slot);
      if (!slot.active) continue;
      const kept = keptPicks(slot);
      if (kept.length) {
        grant({ feature: choiceName(r), level: r.level, spells: kept, option: "", always_prepared: r.always_prepared, free: r.free }, owner, ability,
          `${choiceName(r)} (${from}, your choice)`, at.level, at.row, at.cls, { atWill: r.at_will, chosen: true });
      }
    }
  };
  for (const t of taken) {
    if (!t.cls) continue;
    const highest = casters.find((c) => c.name === t.pick.name)?.highest ?? 0;
    const at = { level: t.pick.level, row: t.row, cls: t.cls, caster: highest };
    choose(`class:${t.pick.name}`, t.pick.name, t.cls.spell_choices, t.pick.name, t.cls.spell_ability, (r) => t.pick.level >= r.level, at);
    if (t.sub) choose(`subclass:${t.sub.name}`, t.sub.name, t.sub.spell_choices, t.pick.name, t.cls.spell_ability, (r) => t.pick.level >= r.level, at);
  }
  for (const name of p.feats.filter((f, i, all) => all.indexOf(f) === i)) {
    const feat = find(rules.feats, name);
    if (!feat?.spell_choices?.length) continue;
    const abilities = feat.spell_abilities ?? [];
    const own = b.choices[`feat:${feat.name}`]?.ability;
    const ability = own && abilities.includes(own) ? own : null;
    const from = featFrom(feat.name, p).replace(/^Background \((.*)\)$/, "background, $1");
    choose(`feat:${feat.name}`, from, feat.spell_choices, FEATURE, ability, () => true, { level: b.level, abilities });
  }
  if (lineage) choose(`lineage:${lineage.name}`, lineage.name, lineage.spell_choices, FEATURE, speciesAbility, (r) => b.level >= r.level, { level: b.level });
  // A lineage's choice that stands in for a spell it gives (the High Elf's cantrip) replaces it once picked.
  const swapped = choices.filter((c) => c.active && c.rule.replaces && c.source === `lineage:${lineage?.name}` && keptPicks(c).length).map((c) => c.rule.replaces);

  const fromSpecies: [GrantRules, string][] = [
    ...(species?.granted_spells ?? []).map((g): [GrantRules, string] => [g, species!.name]),
    ...(lineage?.granted_spells ?? []).map((g): [GrantRules, string] => [{ ...g, spells: g.spells.filter((sp) => !swapped.some((n) => sameSpell(sp, { name: n, srd_id: "" }))) }, lineage!.name]),
  ];
  for (const [g, from] of fromSpecies)
    if (b.level >= g.level) grant(g, FEATURE, speciesAbility, `${g.feature} (${from}${g.level > 1 ? `, level ${g.level}` : ""})`, b.level);

  // The ability, DC and attack of each source whose spells use an ability of their own.
  const featureCasting: Sheet["featureCasting"] = [];
  const castingOf = (source: string, ability: Ability | null, spells: string[]) => {
    if (!spells.length) return;
    featureCasting.push({ source, ability, dc: ability ? 8 + pb + mods[ability] : 0, attack: ability ? pb + mods[ability] : 0, spells });
  };
  // A spell two features give is one row, cast with the ability of the first: listed under that one.
  const firstFrom = (names: string[]) => granted.filter((g) => g.class === FEATURE && names.some((n) => n && g.sources[0].includes(n)));
  for (const name of p.feats.filter((f, i, all) => all.indexOf(f) === i)) {
    const slots = choices.filter((c) => c.source === `feat:${name}` && c.active);
    castingOf(name, slots[0]?.ability ?? null, firstFrom([name]).map((g) => g.name));
  }
  if (species?.spell_abilities?.length)
    castingOf(lineage ? `${species.name} (${lineage.name})` : species.name, speciesAbility, firstFrom([species.name, lineage?.name ?? ""]).map((g) => g.name));
  const fromTwo = granted.filter((g) => g.sources.length > 1);

  const carryMult = species?.carry_multiplier ?? 1;
  const carry = sc.str * 15 * carryMult;
  const carryHow = `Carrying capacity ${carry} lb = Str ${sc.str} × 15${carryMult !== 1 ? ` × ${carryMult} (${species!.name})` : ""} (drag/lift ${carry * 2} lb)`;

  const features: Feature[] = [];
  // What an invocation comes to at the Warlock's level (Agonizing Blast, Eldritch Spear).
  const invocationNow = (name: string, pick?: string) => {
    const cantrip = pick || "the cantrip you chose";
    if (name === "Agonizing Blast") return `At your level: ${S(mods.cha)} (Charisma) to each damage roll of ${cantrip}.`;
    if (name === "Eldritch Spear") return `At your level: +${30 * (invocations?.taken.pick.level ?? 0)} ft range for ${cantrip}.`;
    return "";
  };
  // What a feature comes to at the character's level, before its SRD text.
  const rageDamage = column(takenOf(p, "Barbarian"), "Rage damage");
  const sneakDice = column(takenOf(p, "Rogue"), "Sneak Attack");
  const aura = has("Aura of Protection") ? Math.max(1, mods.cha) : 0;
  const now = (g: Gained): string => {
    switch (featureKey(g.name)) {
      case "rage": return `At your level: Rage Damage ${rageDamage}.`;
      case "bardic inspiration": return `At your level: your Bardic Inspiration die is a ${column(g.t, "Bardic Inspiration die").toLowerCase()}.`;
      case "martial arts": return `At your level: your Martial Arts die is a ${column(g.t, "Martial Arts die")}.`;
      case "sneak attack": return `At your level: ${sneakDice}.`;
      case "aura of protection": return `At your level: +${aura} to saving throws (Charisma modifier, at least +1), within ${has("Aura Expansion") ? 30 : 10} ft. It's in the sheet's save bonus: take it off while you're Incapacitated.`;
      default: return "";
    }
  };
  for (const t of taken) {
    if (!t.first && t.cls?.multiclass) features.push({ name: `Multiclassing: ${t.cls.name}`, source: `${t.cls.name} 1`, description: laterClassText(t.cls) });
    for (const g of gained.filter((x) => x.t === t))
      features.push({ name: g.name, source: `${t.cls!.name} ${g.level}${g.sub ? ` (${t.sub!.name})` : ""}`, description: [now(g), plain(g.text)].filter(Boolean).join("\n\n") });
  }
  // Features from two classes that don't add up stay listed, marked: Extra Attack from a second
  // class adds nothing, and Unarmored Defense isn't gained again.
  const extraAttacks = features.filter((f) => f.name === "Extra Attack");
  for (const f of extraAttacks.slice(1))
    f.description = `Redundant: Extra Attack from two classes doesn't add up (you have it from ${extraAttacks[0].source}).`;
  for (const f of features.filter((x) => x.name === "Unarmored Defense" && ud && !x.source.startsWith(`${ud.pick.name} `)))
    f.description = `Not gained: you have Unarmored Defense from ${ud!.pick.name} already, and it can't be gained twice.`;
  if (draconic) features.push({ name: "Draconic Resilience", source: "Sorcerer 3", description: "Hit Point maximum +3, and +1 for each Sorcerer level after 3. Without armor, base AC 10 + Dex + Cha (one unarmored way at a time: the highest is used)." });
  // Breath Weapon: 1d10, +1d10 at character levels 5, 11 and 17 (SRD 5.2.1, Dragonborn).
  const breath = species?.resource?.name === "Breath Weapon"
    ? `Breath Weapon at your level: Dexterity save DC ${8 + mods.con + pb} (8 + Con ${S(mods.con)} + Prof ${S(pb)}), ${1 + [5, 11, 17].filter((l) => b.level >= l).length}d10 ${lineage?.resistances?.[0] ? `${lineage.resistances[0]} ` : ""}damage, half on a success.`
    : "";
  if (species) features.push({ name: `${species.name} traits`, source: "Species", description: [breath, species.traits + (lineage ? `\n${lineage.name}: ${lineage.text}` : "")].filter(Boolean).join("\n") });
  // Resistances, other senses and speeds: the sheet has no place of its own for them.
  for (const [n, name] of p.feats.entries()) {
    const feat = find(rules.feats, name);
    features.push({ name, source: p.featSources[n], description: feat?.text ?? "" });
  }
  for (const i of invocations?.list ?? [])
    features.push({ name: i.pick ? `${i.name} (${i.pick})` : i.name, source: `${invocations!.taken.pick.name} invocation`,
      description: i.rules ? [invocationNow(i.name, i.pick), plain(i.rules.text)].filter(Boolean).join("\n\n") : "Not in the rules data." });
  // A role's feature says which was chosen (Divine Order: Protector).
  for (const r of roles.filter((x) => x.chosen)) {
    const f = features.find((x) => x.name === r.f.feature && x.source.startsWith(`${r.cls} `));
    if (f) f.description = `${r.chosen!.name}: ${r.chosen!.text}`;
  }
  for (const t of styleClasses(p)) {
    const chosen = styleOf(b, t.pick.name);
    if (chosen) features.push({ name: `Fighting Style: ${chosen}`, source: t.pick.name, description: STYLE_TEXT[chosen] ?? "" });
  }

  // Languages: Common and two of your choice (SRD 5.2.1, Character Creation), and what features
  // add: Thieves' Cant and one more (Rogue), Druidic (Druid), two more with Deft Explorer (Ranger 2).
  function languages() {
    const known = ["Common", has("Druidic") && "Druidic", has("Thieves' Cant") && "Thieves' Cant"].filter(Boolean);
    const more = 2 + (has("Thieves' Cant") ? 1 : 0) + (has("Deft Explorer") ? 2 : 0);
    return `${known.join(", ")} + ${more} of your choice`;
  }
  // Proficiencies: the starting class's in full; from each later class, what it gives a multiclass.
  const fromLater = (what: (m: MulticlassRules) => string) => added
    .map((t) => (t.cls?.multiclass ? [t.pick.name, what(t.cls.multiclass)] : null))
    .filter((x): x is string[] => !!x && !!x[1])
    .map(([n, text]) => `${text} (${n})`);
  const armorWords = (a: MulticlassRules["armor_training"]) => [a.light && "Light", a.medium && "Medium", a.heavy && "Heavy", a.shield && "Shields"].filter(Boolean).join(", ");
  const proficiencies: Character["proficiencies"] = {
    armor: [cls?.armor_text ?? "", ...fromLater((m) => armorWords(m.armor_training)),
      ...roles.filter((r) => r.chosen?.armor).map((r) => `${r.chosen!.armor[0].toUpperCase()}${r.chosen!.armor.slice(1)} armor (${r.chosen!.name})`)]
      .filter((x) => x && x !== "—" && x !== "None").join("; ") || (cls?.armor_text ?? ""),
    weapons: [cls?.weapons_text ?? "", ...fromLater((m) => (m.martial_weapons ? "Martial weapons" : "")),
      ...roles.filter((r) => r.chosen?.martial_weapons).map((r) => `Martial weapons (${r.chosen!.name})`)].filter(Boolean).join("; "),
    // Each tool once (a Rogue with the Wayfarer background has Thieves' Tools from both).
    tools: [...new Set([cls?.tools_text && cls.tools_text !== "—" ? cls.tools_text : "", ...fromLater((m) => m.tools_text), background?.tool ?? ""]
      .filter(Boolean))].join(", "),
    languages: languages(),
  };

  // The checks shown beside the ability table.
  const spent = pointsSpent(b, rules);
  const pbLimits = rules.point_buy;
  const abilitiesCheck = b.method === "point_buy"
    ? spent === null ? `Point buy: base scores must be ${pbLimits.min}–${pbLimits.max}` : spent > pbLimits.budget ? `Point buy: ${spent - pbLimits.budget} points over (${pbLimits.budget} max)` : "OK"
    : b.method === "standard_array" ? standardArrayOK(b, rules) ? "OK" : `Use ${rules.standard_array.join(", ")} once each` : "OK";
  const bgAbilities = background?.abilities ?? [];
  const bgValues = ABILITIES.map((a) => b.background_bonus[a] ?? 0);
  const onBg = ABILITIES.every((a) => !(b.background_bonus[a] ?? 0) || bgAbilities.includes(a));
  const bgNames = bgAbilities.map((a) => ABILITY_NAMES[a]);
  const backgroundCheck = !background ? "Pick a background"
    : bgValues.reduce((x, y) => x + y, 0) === 3 && bgValues.filter((v) => v === 2).length <= 1 && onBg ? "OK"
    : `Put +2/+1 or +1/+1/+1 on ${bgNames.slice(0, -1).join(", ")} or ${bgNames.at(-1)}`;
  const pointsText = spent === null ? "—" : `${spent} of ${pbLimits.budget}`;

  // Saving throws: the starting class's, and features that add them: Disciplined Survivor (all,
  // Monk 14), Slippery Mind (Wisdom and Charisma, Rogue 15).
  const saveFrom: [Ability[], string][] = [[cls?.saves ?? [], cls ? cls.name : ""]];
  if (has("Disciplined Survivor")) saveFrom.push([[...ABILITIES], "Disciplined Survivor"]);
  if (has("Slippery Mind")) saveFrom.push([["wis", "cha"], "Slippery Mind"]);
  const saves = ABILITIES.filter((a) => saveFrom.some(([list]) => list.includes(a)));
  const savesHow = saveFrom.filter(([list, from]) => list.length && from).map(([list, from]) =>
    `${list.length === 6 ? "all" : list.map((a) => ABILITY_NAMES[a]).join(" and ")} (${from})`).join("; ");

  // Warnings and notes.
  const warnings: string[] = [];
  for (const t of added) if (!t.cls) warnings.push(`${t.pick.name} isn't in the rules data any more: remove it, or add it back on the Rules data page.`);
  if (b.species && !species) warnings.push(`${b.species} isn't in the rules data any more: pick a species, or add it back on the Rules data page.`);
  if (b.background && !background) warnings.push(`${b.background} isn't in the rules data any more: pick a background, or add it back on the Rules data page.`);
  // Names the rules data doesn't have: the sheet works out nothing for them (except the few it
  // applies by name), so it says so rather than look complete. One hidden on the Rules data page is
  // in the SRD: it's called hidden, not "Not in the SRD".
  const hidden = (kind: string, name: string) => (rules.hidden?.[kind] ?? []).some((h) => h.toLowerCase() === name.trim().toLowerCase());
  const missing = (kind: string, what: string, name: string) => hidden(kind, name)
    ? `${what[0].toUpperCase()}${what.slice(1)} is hidden on the Rules data page`
    : `Not in the SRD: ${what} isn't in the 2024 SRD (5.2.1) or your rules data`;
  for (const t of taken.filter((x) => x.cls && x.pick.subclass.trim() && !x.sub)) {
    // From the level the class chooses its subclass (level 3 in the SRD).
    const at = t.cls!.levels.find((r) => r.features.some((f) => / Subclass$/.test(f)))?.level ?? 3;
    if (t.pick.level < at) continue;
    const srd = subclassesOf(rules, t.pick.name).map((x) => x.name);
    const name = t.pick.subclass.trim();
    const draconic = draconicSorcerer(p) === t ? " (except Draconic Resilience, which it works out from the name)" : "";
    warnings.push(`${missing("subclasses", `${name} (${t.pick.name} subclass)`, name)}, so the sheet adds none of its features or spells${draconic}. `
      + `Add them yourself (Features & Traits, Spellcasting), or add the subclass on the Rules data page.${srd.length ? ` The rules data's ${t.pick.name} subclass${srd.length > 1 ? "es are" : " is"} ${srd.join(", ")}.` : ""}`);
  }
  if (species && b.lineage && !lineage)
    warnings.push(`Not in the SRD: ${b.lineage} isn't a${/^[aeiou]/i.test(species.choice_label ?? "l") ? "n" : ""} ${(species.choice_label ?? "lineage").toLowerCase()} of the ${species.name} in the 2024 SRD (5.2.1) or your rules data, so the sheet adds none of its traits or spells. `
      + `Pick another in the ${species.choice_label ?? "Lineage"} list (or none), or add it on the Rules data page.`);
  // Feats and Fighting Styles the sheet applies by name, whatever the rules data has.
  const BY_NAME = ["Alert", "Skilled", "Tough", "Archery", "Defense", "Great Weapon Fighting", "Two-Weapon Fighting"];
  const effect = (name: string) => BY_NAME.includes(name)
    ? "; the sheet still applies it (it's built in), so don't add it again" : ", so the sheet works out none of it. Add what it gives yourself, or add it on the Rules data page";
  for (const [n, f] of p.feats.entries())
    if (!find(rules.feats, f) && p.feats.indexOf(f) === n) warnings.push(`${missing("feats", `the feat ${f} (${p.featSources[n]})`, f)}${effect(f)}.`);
  for (const t of styleClasses(p)) {
    const st = styleOf(b, t.pick.name);
    if (st && !rules.fighting_styles.includes(st) && !t.cls?.style_options?.includes(st))
      warnings.push(`Not in the SRD: the Fighting Style ${st} (${t.pick.name}) isn't in the 2024 SRD (5.2.1) or your rules data${effect(st)}.`);
  }
  if (b.armor && !find(rules.armor, b.armor))
    warnings.push(`${missing("armor", `the armor ${b.armor}`, b.armor)}, so your Armor Class is worked out without it. Pick armor from the list, or add it on the Rules data page.`);
  for (const w of [...new Set(b.weapons.filter((n) => !find(rules.weapons, n)))])
    warnings.push(`${missing("weapons", `the weapon ${w}`, w)}, so it has no attack on the sheet. Add it under Other attacks, or add it on the Rules data page.`);
  // Multiclassing needs 13 in the primary ability of every class (warned, not enforced).
  if (multi) {
    const short = taken.filter((t) => t.cls).map((t) => [t.pick.name, primaryShort(t.cls!, sc)]).filter(([, need]) => need);
    if (short.length) warnings.push(`Multiclassing needs 13 in each class's primary ability: ${short.map(([n, need]) => `${n} needs ${need}`).join("; ")}. Fine if your DM allows it.`);
    for (const t of taken.filter((x) => x.cls?.unarmored_defense && x !== ud))
      warnings.push(`${t.pick.name} doesn't give you Unarmored Defense: you have it from ${ud!.pick.name} already, and it can't be gained twice.`);
  }
  if (trained && ((cat === "Light" && !trained.light) || (cat === "Medium" && !trained.medium) || (cat === "Heavy" && !trained.heavy)))
    warnings.push("Not trained in this armor: Disadvantage on Str and Dex rolls, and no spellcasting.");
  if (b.shield && trained && !trained.shield) warnings.push("Not trained with shields: it gives no AC bonus (not counted).");
  if (strShort) warnings.push("Strength too low for this armor: Speed −10 ft (included).");
  if (armor?.stealth === "Disadvantage") warnings.push("This armor gives Disadvantage on Stealth.");
  if (has("Rage") && cat === "Heavy") warnings.push("You can't Rage in Heavy armor (and a Rage ends if you put it on).");
  if (monk && !monkOK) warnings.push("Monks lose Unarmored Defense, Unarmored Movement and Martial Arts in armor or with a shield.");
  // One Fighting Style per class that gives one, never the same one twice.
  const unstyled = styleClasses(p).filter((t) => !styleOf(b, t.pick.name)).map((t) => t.pick.name);
  if (unstyled.length) warnings.push(multi ? `Pick a Fighting Style for ${unstyled.length > 1 ? `each of ${unstyled.slice(0, -1).join(", ")} and ${unstyled.at(-1)}` : unstyled[0]}.` : "Pick your Fighting Style.");
  const twice = styles.filter((x, i) => styles.indexOf(x) !== i);
  if (twice.length) warnings.push(`${[...new Set(twice)].join(", ")} is taken twice: each class's Fighting Style must be a different one.`);
  if (species?.extra_origin_feat && !b.human_feat) warnings.push(`Pick the ${species.name}'s extra Origin feat.`);
  if (needsLineage(p) && !lineage && !b.lineage) warnings.push(`Pick your ${(species!.choice_label ?? "lineage").toLowerCase()}.`);
  for (const t of taken) {
    const sub = t.sub;
    const option = b.spell_options[t.pick.name] ?? "";
    if (sub?.options.length && !sub.options.includes(option) && (sub.granted_spells ?? []).some((g) => g.option && t.pick.level >= g.level))
      warnings.push(`Choose a ${sub.option_label.toLowerCase()} for ${sub.name}: it decides which of its spells you have prepared.`);
  }
  if (!speciesAbility && species?.spell_abilities?.length && featureCasting.some((f) => f.source.startsWith(species.name)))
    warnings.push(`Choose the ability your ${lineage?.name ?? species.name} spells use (${species.spell_abilities.map((a) => ABILITY_NAMES[a]).join(", ")}).`);
  // Magic Initiate can be taken again only with another list, which is another feat here.
  if (species?.extra_origin_feat && b.human_feat && b.human_feat === background?.feat && b.human_feat !== "Skilled")
    warnings.push(`Your background already gives ${b.human_feat}: pick a different extra feat (only Skilled can be taken twice; Magic Initiate again with another list).`);
  // A Fighting Style option whose spells the rules data doesn't have (an edit from before them).
  for (const t of styleClasses(p).filter((x) => x.cls?.style_options?.includes(styleOf(b, x.pick.name))))
    if (!(t.cls!.spell_choices ?? []).some((c) => c.option === styleOf(b, t.pick.name)))
      warnings.push(`${styleOf(b, t.pick.name)} (${t.pick.name}): the rules data has no spells for it to choose. Reset ${t.pick.name} on the Rules data page, or add them there.`);
  // Eldritch Invocations: how many, and each one's prerequisites (informed, not enforced).
  if (invocations) {
    const { allowed, list, taken: t } = invocations;
    const cls = t.pick.name;
    if (list.length !== allowed)
      warnings.push(`Eldritch Invocations: ${list.length} chosen, ${cls} ${t.pick.level} has ${allowed}${list.length < allowed ? `: choose ${allowed - list.length} more` : ": remove one"}.`);
    list.forEach((i, n) => {
      if (!i.rules) return warnings.push(`${i.name} isn't an invocation in the rules data.`);
      if (i.rules.level > t.pick.level) warnings.push(`${i.name} needs ${cls} level ${i.rules.level}.`);
      if (i.rules.requires && !list.some((x) => x.name === i.rules!.requires)) warnings.push(`${i.name} needs the ${i.rules.requires} invocation.`);
      const before = list.slice(0, n).filter((x) => x.name === i.name);
      if (before.length && !i.rules.repeatable) warnings.push(`${i.name} is taken twice: it can be taken only once.`);
      if (i.rules.pick && !i.pick) warnings.push(`${i.name}: choose ${i.rules.pick === "origin_feat" ? "its Origin feat" : "its cantrip"}.`);
      if (i.pick && before.some((x) => x.pick === i.pick)) warnings.push(`${i.name}: each one is for a different ${i.rules.pick === "origin_feat" ? "Origin feat" : "cantrip"} (${i.pick} is taken twice).`);
    });
    // A feat the background or species gives already (only Skilled can be taken twice).
    const others = p.feats.slice(0, p.feats.length - p.lessons.length);
    for (const f of p.lessons.filter((f) => f !== "Skilled" && others.includes(f)))
      warnings.push(`${LESSONS}: you have ${f} already: choose a different Origin feat.`);
  }
  for (const c of typeChoices.filter((x) => !x.chosen)) warnings.push(`Choose the damage type for ${c.feature} (${c.cls}).`);
  for (const r of roles.filter((x) => !x.chosen))
    warnings.push(`Choose your ${r.f.feature} (${r.cls}): ${r.f.options.map((o) => o.name).join(" or ")}.`);
  // Spells you choose: each choice in use that isn't full, and a feat's ability not chosen.
  // (One that stands in for a spell given, the High Elf's, is optional.)
  for (const c of choices.filter((x) => x.active && !x.rule.replaces)) {
    const have = keptPicks(c).length;
    if (have < c.rule.count) warnings.push(`${choiceName(c.rule)} (${c.from}): choose ${choiceWhat(c)}${have ? ` (${have} chosen)` : ""} (Spells you choose).`);
  }
  // A spell picked that another feature gives already: the pick adds nothing.
  for (const g of fromTwo.filter((x) => x.chosen && x.sources.some((src) => src.endsWith("your choice)"))))
    warnings.push(`${g.name} comes from ${g.sources.join(" and ")}: it's one spell on the sheet${g.class === FEATURE ? `, cast with ${g.ability ? ABILITY_NAMES[g.ability] : "the ability"} from the first` : ""}. Picking a different spell gives you both.`);
  for (const f of featureCasting.filter((x) => !x.ability && choices.some((c) => c.source === `feat:${x.source}` && c.abilities.length)))
    warnings.push(`Choose the ability ${f.source}'s spells use (Spells you choose).`);
  if (abilitiesCheck !== "OK") warnings.push(`Ability scores: ${abilitiesCheck}.`);
  if (backgroundCheck !== "OK") warnings.push(`Background bonuses: ${backgroundCheck}.`);
  if (!pickOK) warnings.push(`Skill picks: ${pickText}`);
  if (!expertiseOK) {
    warnings.push(!expertiseAllowed ? expertiseText
      : expertiseUsed > expertiseAllowed ? `Too much Expertise: ${expertiseUsed} of ${expertiseAllowed} at ${multi ? classText : `level ${b.level}`}.`
      : limitedBy.length ? `Expertise is limited: ${limitedBy.join("; ")}.` : `Expertise can only go on ${limitNames!.join(", ")}.`);
  }
  for (const w of weapons) if (!w.proficient) warnings.push(`Not proficient with the ${w.name}: no Proficiency Bonus on its attack.`);

  return {
    pb,
    scores: sc,
    mods,
    scoreHow,
    saves,
    savesHow,
    aura: { value: aura, how: aura ? `Aura of Protection: +${aura} to all your saving throws (and allies' within ${has("Aura Expansion") ? 30 : 10} ft) while you aren't Incapacitated. Charisma modifier, at least +1. Included in your saves: take it off while you're Incapacitated.` : "" },
    resistances: { value: resistances, how: resistHow },
    immunities: { value: immunities, how: immuneHow },
    resistanceChoices: typeChoices,
    senses: { value: sensesText, how: sensesHow },
    otherSpeeds: { value: otherSpeeds, how: otherSpeedsHow },
    skills,
    skillPicks: { used: picks.length, allowed, text: pickText, ok: pickOK },
    expertise: { used: expertiseUsed, allowed: expertiseAllowed, options: expertiseOptions, text: expertiseText, ok: expertiseOK },
    jack,
    ac: { value: acValue, how: `AC ${acValue} = ${acHow}` },
    initiative: { value: initiative, how: initHow },
    hp: { value: hpValue, how: hpHow },
    speed: { value: speedValue, how: speedHow },
    darkvision: { value: dark, how: darkHow },
    passivePerception: { value: 10 + perception, how: ppHow },
    spell,
    casters,
    attacksPerAction: { value: apa, how: apaHow },
    masteries: { value: masteries, how: masteryHow },
    weapons,
    unarmed,
    resources,
    slots,
    slotHow,
    pact,
    carry: { value: carry, how: carryHow },
    granted,
    choices,
    featureCasting,
    invocations,
    features,
    proficiencies,
    checks: { abilities: abilitiesCheck, background: backgroundCheck, points: pointsText },
    warnings,
    hitDie: die,
    hitDice,
  };
}

function resourceHow(max: ResourceMax, name: string, value: number, level: number, cls: ClassRules | undefined, pb: number, mods: Record<Ability, number>) {
  if ("ability_mod" in max) return `${name}: uses = ${ABILITY_NAMES[max.ability_mod]} modifier ${signed(mods[max.ability_mod])} (at least ${max.min})`;
  if ("per_level" in max) return `${name}: pool = ${max.per_level} × ${cls ? `${cls.name} ` : ""}level ${level}`;
  if ("proficiency_bonus" in max) return `${name}: uses = Proficiency Bonus ${signed(pb)}`;
  // Recovering slots after a Short Rest (Wizard, Circle of the Land): up to half the class level.
  if (/^(Arcane Recovery|Natural Recovery \(spell slots\))/.test(name)) {
    return `${name}: once per Long Rest, when you finish a Short Rest, recover expended spell slots with a combined level of up to ${Math.ceil(level / 2)} (half your ${cls?.name ?? "class"} level ${level}, rounded up), none of level 6 or higher`;
  }
  if (name.startsWith("Natural Recovery (free Circle spell)")) {
    return `${name}: once per Long Rest, cast one of your level 1+ Circle of the Land spells without a spell slot`;
  }
  if ("fixed" in max) return `${name}: ${value}`;
  if ("by_level" in max) return `${name}: ${value} at ${cls ? `${cls.name} ` : "character "}level ${level}`;
  return `${name}: ${value}, from the ${cls?.name ?? "class"} level table`;
}

// ------------------------------------------------------------------ writing it to the character

/** What the builder made, as opposed to what the player added: as saved, with anything of the
 *  wrong shape (a damaged or hand-edited build) left out. */
export function madeBy(ch: Character): Made {
  const m = ((ch.build as { made?: unknown }).made ?? {}) as Record<string, unknown>;
  const list = <T,>(v: unknown, ok: (x: unknown) => boolean) => (Array.isArray(v) ? (v.filter(ok) as T[]) : []);
  const text = (x: unknown) => typeof x === "string";
  const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";
  const optional = <T,>(v: T[]) => (v.length ? v : undefined);
  return {
    features: list(m.features, text), attacks: list(m.attacks, text), resources: list(m.resources, text),
    spells: optional(list<string>(m.spells, text)),
    adopted: optional(list<Adopted>(m.adopted, (a) => obj(a) && text(a.key) && text(a.name) && text(a.srd_id) && text(a.class)
      && obj(a.was) && text(a.was.class) && typeof a.was.prepared === "boolean")),
    removed: optional(list<string>(m.removed, text)),
    parked: optional(list<SheetSpell>(m.parked, (x) => obj(x) && text(x.name) && text(x.srd_id) && typeof x.level === "number")),
    texts: obj(m.texts) ? Object.fromEntries(Object.entries(m.texts).filter(([, v]) => text(v))) as Record<string, string> : undefined,
    written: obj(m.written) ? Object.fromEntries(WRITTEN.filter((k) => text((m.written as Record<string, unknown>)[k]))
      .map((k) => [k, (m.written as Record<string, string>)[k]]))
      // Before `written`, the builder kept only the languages it wrote, as `languages`.
      : text(m.languages) ? { languages: m.languages as string } : undefined,
    save_bonus: typeof m.save_bonus === "number" ? m.save_bonus : undefined,
  };
}

/**
 * Copy what the builder works out into the character's own fields, so everything else (the DM
 * screen, encounters, rests, exports) keeps reading the usual places. Current HP, used slots and
 * spent resources are kept, within the new maximums.
 */
export function apply(ch: Character, b: Build, rules: Rules): Character {
  const p = parts(b, rules);
  // A class missing from the rules data (hidden, or from another install): change nothing.
  if (!p.cls) return ch;
  const s = work(b, rules);
  const out: Character = structuredClone(ch);
  const before = madeBy(ch);
  out.classes = b.classes.map((c) => ({ name: c.name, subclass: c.subclass, level: c.level }));
  out.race = p.lineage ? `${b.species} (${p.lineage.name})` : b.species;
  out.background = b.background;
  out.abilities = s.scores;
  out.save_proficiencies = [...s.saves];
  out.skills = Object.fromEntries(Object.entries(s.skills).filter(([, v]) => v.prof === "proficient" || v.prof === "expertise").map(([k, v]) => [k, v.prof]));
  out.jack_of_all_trades = s.jack;
  out.ac = s.ac.value;
  out.initiative_misc = s.initiative.value - s.mods.dex;
  out.speed = s.speed.value;
  // Damage taken stays the same when the maximum changes (and 0 HP stays 0), so HP never
  // depends on the order of edits.
  const damage = Math.max(0, ch.hp.max - ch.hp.current);
  const current = ch.hp.max <= 0 ? s.hp.value : ch.hp.current <= 0 ? 0 : Math.max(0, s.hp.value - damage);
  out.hp = { ...ch.hp, max: s.hp.value, current: Math.min(s.hp.value, current) };
  // "5d10 + 3d8": one die per level of each class (Multiclassing, Hit Point Dice).
  // What's left of each size carries over; dice a level up adds come in unspent.
  const diceBefore = hitDicePools(ch.hit_dice);
  const total = s.hitDice.map((d) => `${d.count}d${d.die}`).join(" + ");
  out.hit_dice = hitDiceLeft(total, s.hitDice.map((d) => {
    const old = diceBefore.find((p) => p.sides === d.die);
    return { sides: d.die, count: d.count, left: old ? Math.min(d.count, old.left + Math.max(0, d.count - old.count)) : d.count };
  }));
  // Text fields: what the builder wrote last time (or nothing) is worked out again; what the
  // player wrote stays. (Before `made.written`, it wrote only "Common + 2 of your choice" there.)
  const writing: Record<WrittenField, string> = {
    languages: s.proficiencies.languages,
    resistances: s.resistances.value.map((r) => `${r.type} (${r.from})`).join(", "),
    immunities: s.immunities.value.map((r) => `${r.type} (${r.from})`).join(", "),
    senses: [s.darkvision.value && `Darkvision ${s.darkvision.value} ft`, s.senses.value].filter(Boolean).join(", "),
    other_speeds: s.otherSpeeds.value,
  };
  const now = (k: WrittenField) => (k === "languages" ? ch.proficiencies.languages : ch[k]) ?? "";
  const keep = (k: WrittenField) => {
    const mine = now(k);
    const wrote = before.written?.[k] ?? (k === "languages" ? "Common + 2 of your choice" : "");
    return !!mine && mine !== wrote && !(k === "languages" && mine === "Common");
  };
  const value = (k: WrittenField) => (keep(k) ? now(k) : writing[k]);
  out.proficiencies = { ...s.proficiencies, languages: value("languages") };
  out.resistances = value("resistances");
  out.immunities = value("immunities");
  out.senses = value("senses");
  out.other_speeds = value("other_speeds");
  // The save bonus: Aura of Protection's, plus whatever the player added on top of the builder's last.
  out.save_bonus = s.aura.value + ((Number(ch.save_bonus) || 0) - (before.save_bonus ?? 0));

  // Rows the builder makes replace the ones it made last time (and same-named ones); the
  // player's own rows stay.
  const attack = (w: BuiltWeapon): Attack => ({ name: w.name, bonus: signed(w.attack), damage: w.damage, notes: [w.mastery && `Mastery: ${w.mastery}`, w.notes].filter(Boolean).join(" · ") });
  const attacks = [...s.weapons.map(attack), attack(s.unarmed)];
  const attackNames = new Set([...before.attacks, ...attacks.map((a) => a.name)]);
  out.attacks = [...attacks, ...ch.attacks.filter((a) => !attackNames.has(a.name))];
  out.spellcasting.ability = s.spell?.ability ?? "";
  // Spells keep the class they were given; one without (from before spells had a class) is listed
  // for the player to give one (spellProblems).
  // A Warlock's Pact Magic slots are its spell slots, unless another class has Spellcasting too:
  // then they're a resource that comes back on a Short Rest (the sheet has one set of slots).
  const spellcasting = s.slots.some((n) => n > 0);
  const slots = s.pact.slots && !spellcasting ? Array.from({ length: 9 }, (_, i) => (i + 1 === s.pact.level ? s.pact.slots : 0)) : s.slots;
  for (let lvl = 1; lvl <= 9; lvl++) {
    const max = slots[lvl - 1] || 0;
    const used = Math.min(ch.spellcasting.slots[lvl]?.used || 0, max);
    if (max || ch.spellcasting.slots[lvl]) out.spellcasting.slots[lvl] = { max, used };
  }
  const placed = placeGranted(ch.spellcasting.spells, s, before);
  out.spellcasting.spells = placed.spells;
  const builtResources = s.pact.slots && spellcasting
    ? [...s.resources, { name: `Pact Magic slots (level ${s.pact.level})`, max: s.pact.slots, reset: "short" as const, how: "" }]
    : s.resources;
  const resourceNames = new Set([...before.resources, ...builtResources.map((r) => r.name)]);
  out.resources = [
    ...builtResources.map((r) => {
      // "Pact Magic slots (level 2)" becomes "(level 3)" on a level up: the same resource.
      const stem = (name: string) => name.replace(/ \(level \d+\)$/, "");
      const old = ch.resources.find((x) => x.name === r.name) ?? ch.resources.find((x) => before.resources.includes(x.name) && stem(x.name) === stem(r.name));
      return { name: r.name, max: r.max, reset: r.reset, current: old ? Math.min(old.current, r.max) : r.max };
    }),
    ...ch.resources.filter((r) => !resourceNames.has(r.name)),
  ];
  const key = (f: Feature) => `${f.name}|${f.source}`;
  // A description is the builder's until the player changes it: it's written again each time (a
  // feature's numbers change with level and choices); one the player wrote is kept. Saved before
  // the builder kept fingerprints, an old one is its own if the new one contains it (the same
  // text, or with the numbers added in front) or it was empty.
  const theirs = (k: string, old: string, now: string) => !!old && (before.texts
    ? before.texts[k] !== fingerprint(old) && old !== now
    : !now.includes(old));
  // The rows the class table's "Subclass feature" places used to make: a note the player wrote
  // there stays, as their own row.
  const notes = new Set(ch.features.filter((f) => f.name === "Subclass feature" && f.description.trim()).map(key));
  const featureKeys = new Set([...before.features.filter((k) => !notes.has(k)), ...s.features.map(key)]);
  out.features = [
    ...s.features.map((f) => {
      const old = ch.features.find((x) => key(x) === key(f))?.description ?? "";
      return { ...f, description: theirs(key(f), old, f.description) ? old : f.description };
    }),
    ...ch.features.filter((f) => !featureKeys.has(key(f))),
  ];
  const texts = Object.fromEntries(s.features.map((f) => [key(f), fingerprint(f.description)]));
  const made: Made = { features: s.features.map(key), attacks: attacks.map((a) => a.name), resources: builtResources.map((r) => r.name), ...placed.made,
    texts, written: writing, save_bonus: s.aura.value };
  out.build = { ...b, made } as unknown as Record<string, unknown>;
  return out;
}



// ------------------------------------------------------------------ level up

export interface LevelUp { build: Build; entry: LevelLogEntry }

/** The die a level in this class rolls for HP: its Hit Die. */
export const hitDieOf = (rules: Rules, name: string) => find(rules.classes, name)?.hit_die ?? 8;

/**
 * Level up by one in `className`: one of the character's classes, or a new one (Multiclassing).
 * HP is the class's average, or a rolled Hit Die (the difference goes into extra HP).
 */
export function levelUp(b: Build, rules: Rules, rolled: number | null, className = b.class): LevelUp | null {
  if (b.level >= 20 || !className) return null;
  const before = work(b, rules);
  const i = b.classes.findIndex((c) => c.name === className);
  const isNew = i < 0;
  const classes = isNew ? [...b.classes, { name: className, level: 1, subclass: "" }]
    : b.classes.map((c, j) => (j === i ? { ...c, level: c.level + 1 } : c));
  const next = withClasses({ ...b }, classes);
  const die = hitDieOf(rules, className);
  const con = before.mods.con;
  if (rolled !== null) next.extra_hp = b.extra_hp + (Math.max(1, rolled + con) - (die / 2 + 1 + con));
  const after = work(next, rules);
  const taken = parts(next, rules).taken.find((t) => t.pick.name === className);
  const cls = taken?.cls;
  const classNow = taken?.pick.level ?? 1;
  const feats = taken?.row?.features ?? [];
  const hp = after.hp.value - before.hp.value;
  const gained: string[] = [];
  if (isNew) gained.push(`A new class: ${className} 1${cls?.multiclass ? `. ${laterClassText(cls)}` : ""}`);
  gained.push(`New features: ${feats.join(", ") || "none"}`, `Hit Point maximum: ${before.hp.value} → ${after.hp.value} (+${hp}${rolled !== null ? `, you rolled ${rolled}` : ""})`);
  if (after.pb !== before.pb) gained.push(`Proficiency Bonus is now ${signed(after.pb)} (every proficient roll goes up)`);
  if (after.attacksPerAction.value !== before.attacksPerAction.value) gained.push(`Attacks per Attack action: ${after.attacksPerAction.value}`);
  const slotText = (s: Sheet) => [
    s.slots.map((n, k) => (n ? `${ordinal(k + 1)}: ${n}` : "")).filter(Boolean).join(", "),
    s.pact.slots ? `${s.pact.slots} pact slots, level ${s.pact.level}` : "",
  ].filter(Boolean).join("; ") || "none";
  if (slotText(after) !== slotText(before)) gained.push(`Spell slots: ${slotText(after)}`);
  for (const r of after.resources) {
    const old = before.resources.find((x) => x.name === r.name);
    if (!old || old.max !== r.max) gained.push(`${r.name}: ${r.max}`);
  }
  const newly = after.granted.filter((g) => !before.granted.some((x) => grantKey(x) === grantKey(g)));
  if (newly.length) gained.push(`Always prepared now (added to your spells, not counted): ${newly.map((g) => `${g.name} (${g.sources.join("; ")})`).join(", ")}`);
  const todo: string[] = [];
  const has = (text: string) => feats.some((f) => f.toLowerCase().includes(text.toLowerCase()));
  if (isNew && cls?.multiclass?.skill_picks) {
    const from = cls.multiclass.skill_options === "any" ? "any skill" : `the ${className} list`;
    todo.push(`Pick ${cls.multiclass.skill_picks} skill from ${from} (Skills).`);
  }
  if (has("Ability Score Improvement")) todo.push("Ability Score Improvement: +2 to one score or +1 to two (the Other + column), or take another feat you qualify for.");
  if (has("Epic Boon")) todo.push("Choose an Epic Boon feat.");
  if (has("Subclass") && !has("Subclass feature")) todo.push(`Choose your ${className} subclass.`);
  if (has("Subclass feature")) todo.push("Read your new subclass feature in the reference.");
  const sub = taken?.sub;
  if (sub?.options.length && !sub.options.includes(next.spell_options[className] ?? "") && (sub.granted_spells ?? []).some((g) => g.option && classNow >= g.level))
    todo.push(`Choose a ${sub.option_label.toLowerCase()} for ${sub.name} (Spells).`);
  const moreExpertise = after.expertise.allowed - before.expertise.allowed;
  if (moreExpertise > 0) todo.push(`Expertise: choose ${moreExpertise} more of your proficient skills${cls?.expertise_options ? ` (${cls.expertise_options.join(", ")})` : ""}.`);
  const invBefore = invocationsOf(b, parts(b, rules)), invAfter = invocationsOf(next, parts(next, rules));
  if (invAfter?.taken.pick.name === className) {
    // (A Warlock taken again keeps the invocations it had: they count.)
    const more = invAfter.allowed - (invBefore ? invBefore.allowed : next.invocations.length);
    if (more > 0) todo.push(`Choose ${more} more Eldritch Invocation${more > 1 ? "s" : ""} (${invAfter.allowed} in all).`);
    if (invBefore?.list.length) todo.push("You can replace one of your Eldritch Invocations with another you qualify for (not one another needs).");
  }
  for (const r of featureOptions(next, parts(next, rules)).filter((x) => x.cls === className && !x.chosen))
    todo.push(`Choose your ${r.f.feature}: ${r.f.options.map((o) => o.name).join(" or ")}.`);
  if (has("Fighting Style") && !styleOf(next, className)) todo.push(`Choose a Fighting Style for ${className}${cls?.style_options?.length ? ` (or ${cls.style_options.join(" or ")})` : ""}${chosenStyles(next, parts(next, rules)).length ? ": not one you already have" : ""}.`);
  const casterBefore = before.casters.find((c) => c.name === className);
  const casterAfter = after.casters.find((c) => c.name === className);
  if (casterAfter && casterAfter.cantrips > (casterBefore?.cantrips ?? 0)) todo.push(`Learn ${casterAfter.cantrips - (casterBefore?.cantrips ?? 0)} new ${className} cantrip(s).`);
  if (casterAfter && casterAfter.prepared > (casterBefore?.prepared ?? 0)) todo.push(`Prepare ${casterAfter.prepared - (casterBefore?.prepared ?? 0)} more ${className} spell(s) (${casterAfter.prepared} ${className} spells in all).`);
  if (after.masteries.value > before.masteries.value) todo.push(`Pick ${after.masteries.value - before.masteries.value} more weapon mastery.`);
  // Spells you choose: new choices, and those a new level lets the player swap one of.
  const was = (c: ChoiceSlot) => before.choices.find((x) => x.source === c.source && x.key === c.key);
  for (const c of after.choices.filter((x) => x.active && !was(x)?.active && !x.rule.replaces && keptPicks(x).length < x.rule.count))
    todo.push(`${choiceName(c.rule)}: choose ${choiceWhat(c)} (Spells you choose).`);
  const swaps = after.choices.filter((c) => c.active && was(c)?.active && c.rule.change === "level" && keptPicks(c).length
    && (c.owner === className || c.source.startsWith("feat:")));
  for (const f of [...new Set(swaps.map((c) => choiceName(c.rule)))])
    todo.push(`You can replace one of your ${f} spells with another that fits (Spells you choose).`);
  todo.push(`Read the details of each new feature in the reference (${className}${classNow > 1 || b.classes.length > 1 || isNew ? ` ${classNow}` : ""}).`);
  const entry: LevelLogEntry = { date: new Date().toISOString().slice(0, 10), level: next.level, hp, gained, todo, class: `${className} ${classNow}` };
  next.level_log = [...b.level_log, entry];
  return { build: next, entry };
}

export const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

// ------------------------------------------------------------------ starting gear

export interface GearFill { armor: string; shield: boolean; weapons: string[]; items: { name: string; qty: number; weight: number }[]; gp: number; sp: number; notes: string[] }

/** What a class option and a background option give, sorted into armor, weapons, items and coins. */
export function startingGear(b: Build, rules: Rules, classOption: string, backgroundOption: string): GearFill {
  const p = parts(b, rules);
  const lines = [...(p.cls?.starting_gear[classOption] ?? []), ...(p.background?.starting_gear[backgroundOption] ?? [])];
  const fill: GearFill = { armor: "None (unarmored)", shield: false, weapons: [], items: [], gp: 0, sp: 0, notes: [] };
  for (const { item, qty } of lines) {
    const base = baseName(item);
    if (item === "GP") fill.gp += qty;
    else if (item === "SP") fill.sp += qty;
    else if (item === "Shield") fill.shield = true;
    else if (rules.armor.some((a) => a.name === item)) fill.armor = item;
    else if (rules.weapons.some((w) => w.name === base)) {
      const w = rules.weapons.find((x) => x.name === base)!;
      for (let i = 0; i < qty; i++) fill.weapons.push(base);
      if (base !== item) fill.notes.push(`${base}: ${item.slice(base.length + 2, -1)}.`);
      const existing = fill.items.find((x) => x.name === base);
      if (existing) existing.qty += qty;
      else fill.items.push({ name: base, qty, weight: parseFloat(w.weight) || 0 });
    } else {
      const known = rules.items.find((x) => x.name === item) ?? rules.items.find((x) => x.name === base);
      const existing = fill.items.find((x) => x.name === item);
      if (existing) existing.qty += qty;
      else fill.items.push({ name: item, qty, weight: known?.weight ?? 0 });
    }
  }
  // A weapon carried several times (8 javelins) is one attack row.
  fill.weapons = [...new Set(fill.weapons)];
  return fill;
}

/** The weight of an item: its exact name, or the part before " (" ("Quarterstaff (your Arcane Focus)"). */
export function itemWeight(rules: Rules, name: string): number | null {
  const base = baseName(name);
  const item = rules.items.find((x) => x.name === name) ?? rules.items.find((x) => x.name === base);
  if (item) return item.weight;
  const w = rules.weapons.find((x) => x.name === name || x.name === base);
  return w ? parseFloat(w.weight) || 0 : null;
}

// ------------------------------------------------------------------ spells

/** How a class changes its spells. */
const SPELL_CHANGE: Record<string, string> = {
  Bard: "When you gain a level you can swap one prepared spell (and one cantrip).",
  Sorcerer: "When you gain a level you can swap one prepared spell (and one cantrip).",
  Warlock: "When you gain a level you can swap one prepared spell (and one cantrip).",
  Paladin: "After a Long Rest you can swap one prepared spell.",
  Ranger: "After a Long Rest you can swap one prepared spell.",
  Wizard: "After a Long Rest you can change any prepared spells, choosing from your spellbook.",
};

/** How to choose spells and how spells change, for each class that casts. */
export function spellGuide(b: Build, s: Sheet): string[] {
  if (!s.casters.length) return [
    `${noneOf(b, "cast")} spells. If a feat such as Magic Initiate gives you spells, add them with "+ From a feature": they don't count toward a class.`,
    "Magic Initiate: 2 cantrips + 1 level 1 spell from that list; the level 1 spell is always prepared and can be cast once per Long Rest without a slot.",
  ];
  const several = s.casters.length > 1;
  const lines: string[] = [];
  for (const c of s.casters) {
    const change = SPELL_CHANGE[c.name] ?? "After a Long Rest you can change any of your prepared spells.";
    const always = s.granted.filter((g) => g.class === c.name).map((g) => g.name);
    lines.push(
      c.cantrips ? `Cantrips: pick ${c.cantrips} level 0 spells from the ${c.name} list. Casting them costs nothing.` : "",
      `${several ? `${c.name}: p` : "P"}repared spells: pick ${c.prepared} spells of level 1${c.highest > 1 ? `–${c.highest}` : ""} from the ${c.name} list and mark them prepared${several ? `; they use ${ABILITY_NAMES[c.ability]} (DC ${c.dc}, attack ${signed(c.attack)})` : ""}. ${change}`,
      c.name === "Wizard" ? "Wizard: list every spell in your spellbook (6 level 1 spells at level 1, +2 each level); only the ones marked prepared count." : "",
      always.length ? `Always prepared${several ? ` for the ${c.name}` : ""}, not counted (added for you): ${always.join(", ")}.` : "",
    );
  }
  const fromSpecies = s.granted.filter((g) => g.class === FEATURE).map((g) => g.name);
  if (fromSpecies.length) lines.push(`From your species, added for you and not counted toward a class: ${fromSpecies.join(", ")}.`);
  const pact = s.casters.some((c) => c.name === "Warlock");
  const slotsToo = s.slots.some((n) => n > 0);
  lines.push(
    several ? "Each spell is for one class (its Class column): it counts toward that class's numbers and uses its ability. Each class prepares only from its own list, up to the level it reaches on its own." : "",
    slotsToo ? `Casting a level 1+ spell uses a slot of that level or higher; slots come back on a Long Rest${pact && !several ? " (Pact slots also on a Short Rest)" : ""}.` : "",
    pact && slotsToo && several ? "Pact Magic slots (\"Pact\" with your spell slots) come back on a Short Rest; they can cast your other classes' spells too, and your spell slots can cast Warlock spells." : "",
    pact && !slotsToo ? "Pact Magic: casting a level 1+ spell uses a Pact slot; they all come back on a Short or Long Rest." : "",
    s.slotHow && several ? s.slotHow : "",
  );
  return lines.filter(Boolean);
}

/** A spell's class when a feat, feature or species gives it ("+ From a feature"): it doesn't count
 *  toward any class's numbers. Only this tag says so: what the notes say never does. */
export const FEATURE = "feature";
export const extraSpell = (sp: { class?: string }) => sp.class === FEATURE;

type SheetSpell = Character["spellcasting"]["spells"][number];

/** Whether two spells are the same: by SRD id when both have one, else by name. */
export function sameSpell(a: { name: string; srd_id: string }, b: { name: string; srd_id: string }) {
  if (a.srd_id && b.srd_id) return a.srd_id === b.srd_id;
  const plain = (n: string) => n.trim().toLowerCase().replace(/[\u2018\u2019]/g, "'");
  return plain(a.name) === plain(b.name);
}
/** A granted spell's key: the spell and the class it counts as. */
export const grantKey = (g: { name: string; srd_id: string; class?: string }) =>
  `${g.srd_id || g.name.trim().toLowerCase()}|${g.class ?? ""}`;
/** The grant a spell on the list is, if it's one: the same spell, for the class it counts as. */
export const grantOf = (sp: SheetSpell, s: Sheet) => s.granted.find((g) => sameSpell(sp, g) && spellClassOf(sp, s) === g.class);

/**
 * The spell list with the granted spells on it, and what the builder remembers about them (Made).
 * - A granted spell is added once, always prepared. If the player has it already for that class (or
 *   from a feature, or with no class), theirs is taken as it, and given back its own class and
 *   prepared box when the grant goes.
 * - A row the builder added whose grant has gone (another subclass, or one half typed; a lowered
 *   level; another land type) is put aside with its notes, and comes back as it was with the grant.
 * - One the player removed isn't added again, whatever changes, until they add it back.
 * The player's own rows are never removed.
 */
export function placeGranted(spells: SheetSpell[], s: Sheet, before: Made): { spells: SheetSpell[]; made: Partial<Made> } {
  const wanted = new Map(s.granted.map((g) => [grantKey(g), g]));
  const removed = new Set(before.removed ?? []);
  let parked = [...(before.parked ?? [])];
  const out = [...spells];
  const at = (g: { name: string; srd_id: string; class: string }) => out.findIndex((sp) => sameSpell(sp, g) && (sp.class ?? "") === g.class);
  const made: string[] = [];
  for (const k of before.spells ?? []) {
    const i = out.findIndex((sp) => grantKey(sp) === k);
    if (i < 0) removed.add(k);
    else if (wanted.has(k)) made.push(k);
    else parked = [...parked.filter((x) => grantKey(x) !== k), ...out.splice(i, 1)];
  }
  const adopted: Adopted[] = [];
  for (const a of before.adopted ?? []) {
    const i = at(a);
    if (i < 0) removed.add(a.key);
    else if (wanted.has(a.key)) adopted.push(a);
    else out[i] = { ...out[i], class: a.was.class, prepared: a.was.prepared };
  }
  for (const [k, g] of wanted) {
    if (made.includes(k) || adopted.some((a) => a.key === k)) continue;
    const i = at(g);
    // A row of theirs for one they'd removed is their own now (only "Add it back", which marks
    // it, gives one back to the builder).
    if (i >= 0) removed.delete(k);
    const mine = i >= 0 ? i : out.findIndex((sp) => sameSpell(sp, g) && (!sp.class || sp.class === FEATURE));
    if (mine >= 0) {
      adopted.push({ key: k, name: g.name, srd_id: g.srd_id, class: g.class, was: { class: out[mine].class ?? "", prepared: out[mine].prepared } });
      out[mine] = { ...out[mine], class: g.class, prepared: out[mine].prepared || g.level > 0 };
    } else if (!removed.has(k)) {
      const old = parked.find((x) => grantKey(x) === k);
      parked = parked.filter((x) => x !== old);
      out.push(old ?? { name: g.name, level: g.level, prepared: g.level > 0, notes: "", srd_id: g.srd_id, class: g.class });
      made.push(k);
    }
  }
  const changed = JSON.stringify(out) !== JSON.stringify(spells);
  return {
    spells: changed ? out.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)) : spells,
    // Left out when empty, so a character with no granted spells is saved as it was.
    made: {
      spells: made.length ? made : undefined, adopted: adopted.length ? adopted : undefined,
      removed: removed.size ? [...removed] : undefined, parked: parked.length ? parked : undefined,
    },
  };
}

/** The character with a granted spell the player removed put back, in the builder's keeping again
 *  (a spell the player adds some other way stays theirs). */
export function addBack(ch: Character, g: GrantedSpell): Character {
  const made = madeBy(ch);
  const spells = [...ch.spellcasting.spells, { name: g.name, level: g.level, prepared: g.level > 0, notes: "", srd_id: g.srd_id, class: g.class }]
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const removed = made.removed?.filter((k) => k !== grantKey(g));
  return {
    ...ch,
    spellcasting: { ...ch.spellcasting, spells },
    build: { ...ch.build, made: { ...made, spells: [...(made.spells ?? []), grantKey(g)], removed: removed?.length ? removed : undefined } },
  };
}

/** A note about a granted spell, and the spell to add back if the player removed it. */
export interface GrantNote { text: string; restore?: GrantedSpell }

/** What the player should know about their granted spells: one they had already (now given by a
 *  feature, so not counted), one unticked though it's always prepared, one they removed. */
export function grantNotes(spells: SheetSpell[], s: Sheet, made: Made): GrantNote[] {
  const notes: GrantNote[] = [];
  for (const g of s.granted) {
    const by = g.sources.join(" and ");
    const k = grantKey(g);
    const row = spells.find((sp) => grantOf(sp, s) === g);
    if (!row) {
      if (made.removed?.includes(k)) notes.push({ text: `${g.name} isn't on your list, but ${by} gives it${g.always ? ", always prepared" : ""}.`, restore: g });
      continue;
    }
    // One the player chose from their own spells (Spell Mastery's, from the spellbook) is meant to be.
    if (made.adopted?.some((a) => a.key === k) && !g.chosen)
      notes.push({ text: `${g.name}: you already had this spell, and ${by} now gives it too. It's the same spell, so it's listed once: always prepared, and not counted toward ${g.class === FEATURE ? "a class's" : `your ${g.class}`} prepared spells.` });
    if (g.always && g.level > 0 && !row.prepared) notes.push({ text: `${g.name} is always prepared (${by}), though it's unticked here.` });
  }
  return notes;
}

/** The class a spell counts for: its own, or the only one that casts; FEATURE if it's from a
 *  feature; "" when it must be chosen (several casting classes and none given, or one the
 *  character doesn't have). */
export function spellClassOf(sp: SheetSpell, s: Sheet): string {
  if (extraSpell(sp)) return FEATURE;
  if (sp.class) return s.casters.some((c) => c.name === sp.class) ? sp.class : "";
  if (s.casters.length === 1) return s.casters[0].name;
  return s.casters.length ? "" : FEATURE;
}

/** Each casting class's spells against its own limits: as if single-classed, no sharing. */
export interface ClassSpells { name: string; cantrips: number; maxCantrips: number; prepared: number; maxPrepared: number; highest: number }

export function classSpells(spells: SheetSpell[], s: Sheet): ClassSpells[] {
  return s.casters.map((c) => {
    // Granted spells don't count (SRD 5.2.1, each class's Spellcasting).
    const mine = spells.filter((sp) => spellClassOf(sp, s) === c.name && !grantOf(sp, s));
    return {
      name: c.name, maxCantrips: c.cantrips, maxPrepared: c.prepared, highest: c.highest,
      cantrips: mine.filter((sp) => sp.level === 0).length,
      prepared: mine.filter((sp) => sp.level > 0 && sp.prepared).length,
    };
  });
}

/** Why a spell can't be prepared now, or "" if it can. */
export function cantPrepare(sp: SheetSpell, spells: SheetSpell[], s: Sheet): string {
  const cls = spellClassOf(sp, s);
  if (cls === FEATURE) return "";
  if (sp.level === 0) return "Cantrips are always ready: no need to prepare them";
  if (grantOf(sp, s)) return "";
  if (!cls) return "Choose which of your classes this spell is for first";
  const mine = classSpells(spells, s).find((c) => c.name === cls)!;
  const caster = s.casters.find((c) => c.name === cls)!;
  if (sp.level > mine.highest) return `${cls} ${caster.level} can prepare spells up to level ${mine.highest}${mine.highest ? "" : " (none yet)"}: this one is level ${sp.level}`;
  const others = spells.filter((x) => x !== sp && x.prepared && x.level > 0 && spellClassOf(x, s) === cls).length;
  if (others >= mine.maxPrepared) return `You've prepared ${mine.maxPrepared} ${cls} spells, ${cls}'s limit: unprepare one first`;
  return "";
}

/**
 * The player's edit to the spell list, held to the rules: each spell they added or changed that
 * is marked prepared but couldn't be prepared now (above the level its class can prepare, over
 * the class's number, or with no class chosen when there are several) is unprepared. Spells they
 * didn't touch are left as they are (what's wrong with those is shown, not changed), so an edit
 * can't sneak past a limit and nothing changes behind the player's back.
 */
export function enforceSpells(before: SheetSpell[], after: SheetSpell[], s: Sheet): SheetSpell[] {
  const untouched = new Set(before);
  const checked = (sp: SheetSpell) => !untouched.has(sp) && sp.prepared && spellClassOf(sp, s) !== FEATURE && !grantOf(sp, s);
  // The changed ones start unprepared and are let in one at a time, in list order, so a batch of
  // them can't each count the others and the first ones that fit are kept.
  const out = after.map((sp) => (checked(sp) ? { ...sp, prepared: false } : sp));
  after.forEach((sp, i) => {
    if (checked(sp) && !cantPrepare(out[i], out, s)) out[i] = { ...out[i], prepared: true };
  });
  return out;
}

/** Notes on features the player added that overlap the build's: they're kept, but don't add up.
 *  Thirsting Blade (a Warlock invocation) gives Extra Attack with a pact weapon, which adds nothing to
 *  Extra Attack from a class (SRD 5.2.1 rules/character-creation-multiclassing). */
export function overlapNotes(features: Feature[], s: Sheet): string[] {
  const notes: string[] = [];
  const blade = features.some((f) => /thirsting blade/i.test(f.name));
  if (blade && s.attacksPerAction.value >= 2 && s.features.some((f) => f.name === "Extra Attack"))
    notes.push(`Thirsting Blade gives Extra Attack with your pact weapon, but you have Extra Attack already: it doesn't add an attack (you make ${s.attacksPerAction.value}). Both stay on your sheet.`);
  return notes;
}

/** The lists a class's spell of this level may come from: a cantrip its own; a level 1+ spell any it prepares from. */
export const listsFor = (c: CasterClass, level: number) => (level > 0 ? c.lists : [c.name]);

/**
 * Spells on the list for a class whose lists they aren't on (by the SRD's spell lists,
 * `listsOf`): one added with Magical Secrets when the Bard is now below level 10, say, or typed in.
 * Spells a feature gives are left out: they count as the class's whatever their list.
 */
export function offListSpells(spells: SheetSpell[], s: Sheet, listsOf: (srdId: string) => string[] | undefined): string[] {
  const out: string[] = [];
  for (const sp of spells) {
    const c = s.casters.find((x) => x.name === spellClassOf(sp, s));
    const lists = sp.srd_id ? listsOf(sp.srd_id) : undefined;
    if (!c || !lists?.length || grantOf(sp, s)) continue;
    const allowed = listsFor(c, sp.level);
    if (lists.some((l) => allowed.includes(l))) continue;
    const why = sp.level === 0 && c.lists.length > 1 ? ` (${c.listsFrom.join(", ")} is for level 1+ spells; cantrips come from the ${c.name} list)` : "";
    out.push(`${sp.name} is a ${lists.join(", ")} spell, not on the ${allowed.join(", ")} list${allowed.length > 1 ? "s" : ""} ${c.name} ${c.level} prepares from${why}.`);
  }
  return out;
}

/** What's wrong with the spell list, class by class (cantrips over a class's number, spells
 *  above the level a class can prepare, spells with no class). */
export function spellProblems(spells: SheetSpell[], s: Sheet): string[] {
  const problems: string[] = [];
  const untagged = spells.filter((sp) => sp.name && spellClassOf(sp, s) === "");
  if (untagged.length) problems.push(`Choose the class for ${untagged.map((sp) => sp.name).join(", ")}: each spell is for one of your classes.`);
  for (const c of classSpells(spells, s)) {
    if (c.cantrips > c.maxCantrips) problems.push(`${c.name}: ${c.cantrips} cantrips, but ${c.name} knows ${c.maxCantrips}.`);
    const high = spells.filter((sp) => sp.level > c.highest && spellClassOf(sp, s) === c.name && !grantOf(sp, s));
    if (high.length) problems.push(`${c.name} can only have spells up to level ${c.highest}: ${high.map((sp) => `${sp.name} (${sp.level})`).join(", ")}.`);
  }
  return problems;
}
