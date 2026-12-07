"""Build the character-builder rules data: data/rules-2024.json.gz.

    python3 scripts/build_rules_2024.py path/to/dnd/tools/character-sheet
    python3 scripts/build_rules_2024.py --spells

The second form changes only what's set from SRD 5.2.1 here (add_grants below: granted and chosen
spells, uses, features' text, Resistances) in the file already built, so they can be updated
without the character sheet.

The data comes from the character sheet in the `dnd` repo: `origins.py` (backgrounds and
starting gear), `srd.json` (class level tables and weapons, from SRD 5.2.1) and `items.json`
(item weights and costs), plus the tables below, transcribed from that sheet's `build.py`
and its button macros. Most of it is from SRD 5.2.1 (CC BY 4.0). Backgrounds and origin
feats not in the SRD come from the 2024 Player's Handbook and are marked `"srd": false`.

Everything here can be edited inside the app (Characters → Rules data); this file is only the
starting point.
"""

from __future__ import annotations

import gzip
import json
import re
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "rules-2024.json.gz"
ABILITIES = ["str", "dex", "con", "int", "wis", "cha"]
FULL = {"Strength": "str", "Dexterity": "dex", "Constitution": "con", "Intelligence": "int", "Wisdom": "wis", "Charisma": "cha"}

# Backgrounds and origin feats in SRD 5.2.1; everything else is from the Player's Handbook.
SRD_BACKGROUNDS = {"Acolyte", "Criminal", "Sage", "Soldier"}
SRD_FEATS = {"Alert", "Magic Initiate (Cleric)", "Magic Initiate (Druid)", "Magic Initiate (Wizard)", "Savage Attacker", "Skilled"}

SKILLS = {
    "Acrobatics": "dex", "Animal Handling": "wis", "Arcana": "int", "Athletics": "str", "Deception": "cha",
    "History": "int", "Insight": "wis", "Intimidation": "cha", "Investigation": "int", "Medicine": "wis",
    "Nature": "int", "Perception": "wis", "Performance": "cha", "Persuasion": "cha", "Religion": "int",
    "Sleight of Hand": "dex", "Stealth": "dex", "Survival": "wis",
}

# name, hit die, saves, skill picks, skill options ("Any" = all), weapon rule, armor text, light, medium,
# heavy, shield, spellcasting ability, unarmored defense, level-table resource labels
CLASSES = [
    ("Barbarian", 12, "Strength", "Constitution", 2, "Animal Handling, Athletics, Intimidation, Nature, Perception, Survival", "All", "Light, Medium, Shields", 1, 1, 0, 1, None, "Barbarian", ("Rages", "Rage damage", "Weapon masteries")),
    ("Bard", 8, "Dexterity", "Charisma", 3, "Any", "Simple", "Light", 1, 0, 0, 0, "Charisma", None, ("Bardic Inspiration die", "", "")),
    ("Cleric", 8, "Wisdom", "Charisma", 2, "History, Insight, Medicine, Persuasion, Religion", "Simple", "Light, Medium, Shields", 1, 1, 0, 1, "Wisdom", None, ("Channel Divinity uses", "", "")),
    ("Druid", 8, "Intelligence", "Wisdom", 2, "Animal Handling, Arcana, Insight, Medicine, Nature, Perception, Religion, Survival", "Simple", "Light, Shields", 1, 0, 0, 1, "Wisdom", None, ("Wild Shape uses", "", "")),
    ("Fighter", 10, "Strength", "Constitution", 2, "Acrobatics, Animal Handling, Athletics, History, Insight, Intimidation, Perception, Survival", "All", "Light, Medium, Heavy, Shields", 1, 1, 1, 1, None, None, ("Second Wind uses", "Weapon masteries", "")),
    ("Monk", 8, "Strength", "Dexterity", 2, "Acrobatics, Athletics, History, Insight, Religion, Stealth", "Monk", "None", 0, 0, 0, 0, None, "Monk", ("Martial Arts die", "Focus Points", "Unarmored Movement")),
    ("Paladin", 10, "Wisdom", "Charisma", 2, "Athletics, Insight, Intimidation, Medicine, Persuasion, Religion", "All", "Light, Medium, Heavy, Shields", 1, 1, 1, 1, "Charisma", None, ("Channel Divinity uses", "", "")),
    ("Ranger", 10, "Strength", "Dexterity", 3, "Animal Handling, Athletics, Insight, Investigation, Nature, Perception, Stealth, Survival", "All", "Light, Medium, Shields", 1, 1, 0, 1, "Wisdom", None, ("Favored Enemy uses", "", "")),
    ("Rogue", 8, "Dexterity", "Intelligence", 4, "Acrobatics, Athletics, Deception, Insight, Intimidation, Investigation, Perception, Performance, Persuasion, Sleight of Hand, Stealth", "Rogue", "Light", 1, 0, 0, 0, None, None, ("Sneak Attack", "", "")),
    ("Sorcerer", 6, "Constitution", "Charisma", 2, "Arcana, Deception, Insight, Intimidation, Persuasion, Religion", "Simple", "None", 0, 0, 0, 0, "Charisma", None, ("Sorcery Points", "", "")),
    ("Warlock", 8, "Wisdom", "Charisma", 2, "Arcana, Deception, History, Intimidation, Investigation, Nature, Religion", "Simple", "Light", 1, 0, 0, 0, "Charisma", None, ("Eldritch Invocations", "", "")),
    ("Wizard", 6, "Intelligence", "Wisdom", 2, "Arcana, History, Insight, Investigation, Medicine, Religion", "Simple", "None", 0, 0, 0, 0, "Intelligence", None, ("", "", "")),
]
WEAPON_TEXT = {"All": "Simple and Martial weapons", "Simple": "Simple weapons",
               "Monk": "Simple weapons and Martial weapons with the Light property",
               "Rogue": "Simple weapons, Martial weapons with the Finesse or Light property, and Longswords"}
# Expertise: how many skills by class level (SRD 5.2.1: Rogue and Bard Expertise, Ranger Deft
# Explorer and Expertise, Wizard Scholar), and which skills, when it's limited.
EXPERTISE = {"Bard": {"2": 2, "9": 4}, "Ranger": {"2": 1, "9": 3}, "Rogue": {"1": 2, "6": 4}, "Wizard": {"2": 1}}
EXPERTISE_OPTIONS = {"Wizard": ["Arcana", "History", "Investigation", "Medicine", "Nature", "Religion"]}
# Martial weapons a class is trained with beyond its weapon rule.
EXTRA_WEAPONS = {"Rogue": ["Longsword"]}
TOOLS = {"Bard": "3 Musical Instruments", "Druid": "Herbalism Kit", "Monk": "1 Artisan's Tools or Musical Instrument", "Rogue": "Thieves' Tools"}

# Multiclassing, from SRD 5.2.1: each class's primary ability (a new class needs 13 in it, and in
# every current class's; Fighter: Strength or Dexterity, the others with two: both), and what a
# class gives when it isn't the first (its "As a Multiclass Character" list). Every class has
# Simple weapons, so only Martial weapons are listed. Skill options: "class" is the class's own list.
# name: (primary abilities, either one will do, martial weapons, light, medium, shield, skill picks,
#        skill options, tools, the SRD's words)
MULTICLASS = {
    "Barbarian": (["str"], False, True, 0, 0, 1, 0, "", "", "Hit Point Die, proficiency with Martial weapons, and training with Shields."),
    "Bard": (["cha"], False, False, 1, 0, 0, 1, "any", "One Musical Instrument of your choice",
             "Hit Point Die, proficiency in one skill of your choice, proficiency with one Musical Instrument of your choice, and training with Light armor."),
    "Cleric": (["wis"], False, False, 1, 1, 1, 0, "", "", "Hit Point Die and training with Light and Medium armor and Shields."),
    "Druid": (["wis"], False, False, 1, 0, 1, 0, "", "", "Hit Point Die and training with Light armor and Shields."),
    "Fighter": (["str", "dex"], True, True, 1, 1, 1, 0, "", "",
                "Hit Point Die, proficiency with Martial weapons, and training with Light and Medium armor and Shields."),
    "Monk": (["dex", "wis"], False, False, 0, 0, 0, 0, "", "", "Hit Point Die."),
    "Paladin": (["str", "cha"], False, True, 1, 1, 1, 0, "", "",
                "Hit Point Die, proficiency with Martial weapons, and training with Light and Medium armor and Shields."),
    "Ranger": (["dex", "wis"], False, True, 1, 1, 1, 1, "class", "",
               "Hit Point Die, proficiency with Martial weapons, proficiency in one skill of your choice from the Ranger's skill list, "
               "and training with Light and Medium armor and Shields."),
    "Rogue": (["dex"], False, False, 1, 0, 0, 1, "class", "Thieves' Tools",
              "Hit Point Die, proficiency in one skill of your choice from the Rogue's skill list, proficiency with Thieves' Tools, "
              "and training with Light armor."),
    "Sorcerer": (["cha"], False, False, 0, 0, 0, 0, "", "", "Hit Point Die."),
    "Warlock": (["cha"], False, False, 1, 0, 0, 0, "", "", "Hit Point Die and training with Light armor."),
    "Wizard": (["int"], False, False, 0, 0, 0, 0, "", "", "Hit Point Die."),
}


def multiclass_fields(name: str, skill_options) -> dict:
    """The class's multiclassing fields, as the builder reads them."""
    primary, either, martial, light, medium, shield, picks, options, tools, text = MULTICLASS[name]
    return {
        "primary_abilities": primary, "primary_any": either,
        "multiclass": {
            "martial_weapons": martial,
            "armor_training": {"light": bool(light), "medium": bool(medium), "heavy": False, "shield": bool(shield)},
            "skill_picks": picks,
            "skill_options": skill_options if options == "class" else "any" if options == "any" else [],
            "tools_text": tools, "text": text,
        },
    }
# SRD 5.2.1 "Standard Array by Class" (Str, Dex, Con, Int, Wis, Cha)
STANDARD_ARRAY_BY_CLASS = {
    "Barbarian": [15, 13, 14, 10, 12, 8], "Bard": [8, 14, 12, 13, 10, 15], "Cleric": [14, 8, 13, 10, 15, 12],
    "Druid": [8, 12, 14, 13, 15, 10], "Fighter": [15, 14, 13, 8, 10, 12], "Monk": [12, 15, 13, 10, 14, 8],
    "Paladin": [15, 10, 13, 8, 12, 14], "Ranger": [12, 15, 13, 8, 14, 10], "Rogue": [12, 15, 13, 14, 10, 8],
    "Sorcerer": [10, 13, 14, 8, 12, 15], "Warlock": [8, 14, 13, 12, 10, 15], "Wizard": [8, 12, 13, 15, 14, 10],
}
# Trackable class resources: max is a rule the sheet works out, recharge is what a Short Rest restores
# ("all", "one" = one use back, "none" = Long Rest only).
RESOURCES = {
    "Barbarian": [("Rage", {"column": 0}, "one")],
    "Bard": [("Bardic Inspiration", {"ability_mod": "cha", "min": 1}, {"from_level": 5, "then": "all", "else": "none"})],
    "Cleric": [("Channel Divinity", {"column": 0}, "one")],
    "Druid": [("Wild Shape", {"column": 0}, "one")],
    "Fighter": [("Second Wind", {"column": 0}, "one"), ("Action Surge", {"by_level": {"2": 1, "17": 2}}, "all"),
                ("Indomitable", {"by_level": {"9": 1, "13": 2, "17": 3}}, "none")],
    "Monk": [("Focus Points", {"column": 1}, "all")],
    "Paladin": [("Channel Divinity", {"column": 0}, "one"), ("Lay on Hands pool (HP)", {"per_level": 5}, "none")],
    "Ranger": [("Favored Enemy (free Hunter's Mark)", {"column": 0}, "none")],
    "Rogue": [], "Sorcerer": [("Sorcery Points", {"column": 0}, "none")], "Warlock": [],
    "Wizard": [("Arcane Recovery", {"fixed": 1}, "none")],
}
# Uses that start later than level 1 and aren't counted by level (an ability modifier's): the class
# level they start at. Others start when their count is above 0.
# (SRD 5.2.1: Innate Sorcery, Uncanny Metabolism, Magical Cunning, Sorcerous Restoration, Divine
# Intervention, Tireless, Nature's Veil and Stroke of Luck.)
RESOURCES["Cleric"] += [("Divine Intervention", {"by_level": {"10": 1}}, "none")]
RESOURCES["Monk"] += [("Uncanny Metabolism", {"by_level": {"2": 1}}, "none")]
RESOURCES["Ranger"] += [("Tireless", {"ability_mod": "wis", "min": 1}, "none", 10),
                        ("Nature's Veil", {"ability_mod": "wis", "min": 1}, "none", 14)]
RESOURCES["Rogue"] += [("Stroke of Luck", {"by_level": {"20": 1}}, "all")]
RESOURCES["Sorcerer"] += [("Innate Sorcery", {"fixed": 2}, "none"), ("Sorcerous Restoration", {"by_level": {"5": 1}}, "none")]
RESOURCES["Warlock"] += [("Magical Cunning", {"by_level": {"2": 1}}, "none")]


def uses(rows: list[tuple]) -> list[dict]:
    """Resources as the builder reads them: name, most, what a Short Rest gives back, and the level
    they start at (when it isn't 1 and the count doesn't say)."""
    return [{"name": r[0], "max": r[1], "short_rest": r[2], **({"level": r[3]} if len(r) > 3 else {})} for r in rows]

SPECIES = [  # name, size, speed, darkvision, HP per level, extra skill picks, carry multiplier, traits
    ("Dragonborn", "Medium", 30, 60, 0, 0, 1, "Draconic Ancestry (choose dragon colour) · Breath Weapon (replaces one attack; uses = Proficiency Bonus per Long Rest) · Damage Resistance (ancestry type) · Darkvision 60 ft · Draconic Flight at level 5"),
    ("Dwarf", "Medium", 30, 120, 1, 0, 1, "Darkvision 120 ft · Dwarven Resilience (Poison resistance, Advantage vs Poisoned) · Dwarven Toughness (+1 HP per level, included) · Stonecunning (Tremorsense 60 ft, PB uses)"),
    ("Elf", "Medium", 30, 60, 0, 1, 1, "Darkvision 60 ft (Drow 120) · Elven Lineage (Drow, High Elf or Wood Elf; Wood Elf speed 35) · Fey Ancestry (Advantage vs Charmed) · Keen Senses (Insight, Perception or Survival: mark it as a skill pick) · Trance"),
    ("Gnome", "Small", 30, 60, 0, 0, 1, "Darkvision 60 ft · Gnomish Cunning (Advantage on Int, Wis, Cha saves) · Gnomish Lineage (Forest or Rock Gnome)"),
    ("Goliath", "Medium", 35, 0, 0, 0, 2, "Giant Ancestry (choose a boon; PB uses per Long Rest) · Large Form at level 5 · Powerful Build (Advantage to escape Grappled; carry as one size larger, included)"),
    ("Halfling", "Small", 30, 0, 0, 0, 1, "Brave (Advantage vs Frightened) · Halfling Nimbleness · Luck (reroll natural 1s on D20 Tests) · Naturally Stealthy"),
    ("Human", "Medium", 30, 0, 0, 1, 1, "Resourceful (Heroic Inspiration after each Long Rest) · Skillful (one extra skill: mark it as a skill pick) · Versatile (an extra Origin feat: choose it above)"),
    ("Orc", "Medium", 30, 120, 0, 0, 1, "Adrenaline Rush (Dash as a Bonus Action + temp HP = PB; PB uses per Short or Long Rest) · Darkvision 120 ft · Relentless Endurance (drop to 1 HP instead of 0, once per Long Rest)"),
    ("Tiefling", "Medium (or Small)", 30, 60, 0, 0, 1, "Darkvision 60 ft · Fiendish Legacy (Abyssal, Chthonic or Infernal) · Otherworldly Presence (Thaumaturgy cantrip)"),
]
SPECIES_RESOURCE = {"Dragonborn": ("Breath Weapon", "none"), "Dwarf": ("Stonecunning", "none"),
                    "Goliath": ("Giant Ancestry boon", "none"), "Orc": ("Adrenaline Rush", "all")}
# A species' other uses, by character level (SRD 5.2.1: Draconic Flight and Large Form from level 5,
# Relentless Endurance), each once per Long Rest.
SPECIES_RESOURCES = {"Dragonborn": [("Draconic Flight", {"by_level": {"5": 1}}, "none")],
                     "Goliath": [("Large Form", {"by_level": {"5": 1}}, "none")],
                     "Orc": [("Relentless Endurance", {"fixed": 1}, "none")]}
# Damage Resistances a species gives, whatever its lineage, and each lineage's (SRD 5.2.1: Dwarven
# Resilience, Draconic Ancestry by dragon, Fiendish Legacy).
SPECIES_RESISTANCES = {"Dwarf": ["Poison"]}
LINEAGE_RESISTANCES = {"Abyssal": ["Poison"], "Chthonic": ["Necrotic"], "Infernal": ["Fire"]}
# Species whose extra skill comes from a list (Elf: Keen Senses); others choose any skill.
SPECIES_SKILLS = {"Elf": ["Insight", "Perception", "Survival"]}
CHOICE_LABEL = {"Dragonborn": "Dragon ancestor", "Elf": "Elven lineage", "Gnome": "Gnomish lineage", "Goliath": "Giant ancestry", "Tiefling": "Fiendish legacy"}
SPELLS_NOTE = " Spells from this use Intelligence, Wisdom or Charisma (your choice); they're added to your spells."
LATER = " At level 3 you learn {a} and at level 5 {b}: always prepared, each cast once per Long Rest without a slot (or with slots)."
GIANT = " Uses: your Proficiency Bonus per Long Rest."
LINEAGES = [  # species, choice, what it gives, darkvision (0 = species default), extra speed
    *[("Dragonborn", f"{c} ({d})", f"Your Breath Weapon deals {d} damage, and you have Resistance to {d} damage.", 0, 0) for c, d in
      [("Black", "Acid"), ("Blue", "Lightning"), ("Brass", "Fire"), ("Bronze", "Lightning"), ("Copper", "Acid"),
       ("Gold", "Fire"), ("Green", "Poison"), ("Red", "Fire"), ("Silver", "Cold"), ("White", "Cold")]],
    ("Elf", "Drow", "Darkvision 120 ft (included). You know the Dancing Lights cantrip." + LATER.format(a="Faerie Fire", b="Darkness") + SPELLS_NOTE, 120, 0),
    ("Elf", "High Elf", "You know the Prestidigitation cantrip; after a Long Rest you can swap it for another Wizard cantrip." + LATER.format(a="Detect Magic", b="Misty Step") + SPELLS_NOTE, 0, 0),
    ("Elf", "Wood Elf", "Speed 35 ft (included). You know the Druidcraft cantrip." + LATER.format(a="Longstrider", b="Pass without Trace") + SPELLS_NOTE, 0, 5),
    ("Gnome", "Forest Gnome", "You know the Minor Illusion cantrip, and always have Speak with Animals prepared: cast it without a slot a number of times equal to your Proficiency Bonus per Long Rest." + SPELLS_NOTE, 0, 0),
    ("Gnome", "Rock Gnome", "You know the Mending and Prestidigitation cantrips. Spend 10 minutes casting Prestidigitation to build a Tiny clockwork device (AC 5, 1 HP) that repeats one Prestidigitation effect when someone touches it as a Bonus Action. Up to three at a time; each falls apart after 8 hours." + SPELLS_NOTE, 0, 0),
    ("Goliath", "Cloud Giant", "Cloud's Jaunt: as a Bonus Action, teleport up to 30 ft to an unoccupied space you can see." + GIANT, 0, 0),
    ("Goliath", "Fire Giant", "Fire's Burn: when you hit with an attack roll and deal damage, add 1d10 Fire damage." + GIANT, 0, 0),
    ("Goliath", "Frost Giant", "Frost's Chill: when you hit with an attack roll and deal damage, add 1d6 Cold damage and reduce the target's Speed by 10 ft until the start of your next turn." + GIANT, 0, 0),
    ("Goliath", "Hill Giant", "Hill's Tumble: when you hit a Large or smaller creature with an attack roll and deal damage, you can knock it Prone." + GIANT, 0, 0),
    ("Goliath", "Stone Giant", "Stone's Endurance: when you take damage, use your Reaction to roll 1d12 + your Constitution modifier and reduce the damage by that much." + GIANT, 0, 0),
    ("Goliath", "Storm Giant", "Storm's Thunder: when a creature within 60 ft damages you, use your Reaction to deal 1d8 Thunder damage to it." + GIANT, 0, 0),
    ("Tiefling", "Abyssal", "Resistance to Poison damage. You know the Poison Spray cantrip." + LATER.format(a="Ray of Sickness", b="Hold Person") + SPELLS_NOTE, 0, 0),
    ("Tiefling", "Chthonic", "Resistance to Necrotic damage. You know the Chill Touch cantrip." + LATER.format(a="False Life", b="Ray of Enfeeblement") + SPELLS_NOTE, 0, 0),
    ("Tiefling", "Infernal", "Resistance to Fire damage. You know the Fire Bolt cantrip." + LATER.format(a="Hellish Rebuke", b="Darkness") + SPELLS_NOTE, 0, 0),
]

# SRD 5.2.1's Magic Initiate, for each list it can be taken with.
MAGIC_INITIATE = ("You learn two {x} cantrips, and choose one level 1 {x} spell, which you always have prepared: "
                  "you can cast it once without a spell slot (again after a Long Rest), and with any spell slots you have. "
                  "Intelligence, Wisdom or Charisma is your spellcasting ability for them (choose with the feat). "
                  "Whenever you gain a level, you can replace one of these spells with another of the same level from the {x} list. "
                  "You can take this feat again, with a different list each time.")
FEATS = [  # origin feats
    ("Alert", "Add your Proficiency Bonus to Initiative (included). Swap Initiative with a willing ally after rolling."),
    ("Magic Initiate (Cleric)", MAGIC_INITIATE.format(x="Cleric")),
    ("Magic Initiate (Druid)", MAGIC_INITIATE.format(x="Druid")),
    ("Magic Initiate (Wizard)", MAGIC_INITIATE.format(x="Wizard")),
    ("Savage Attacker", "Once per turn when you hit with a weapon, roll its damage dice twice and use either roll."),
    ("Skilled", "Proficiency in any three skills or tools (skills: mark them as skill picks)."),
    ("Crafter", "Proficiency with three kinds of Artisan's Tools. 20% off nonmagical items you buy. After a Long Rest you can make one simple item (e.g. a ladder, torch or rope) with tools you're proficient with; it lasts until your next Long Rest."),
    ("Healer", "With a Healer's Kit, use an action to let a creature within 5 ft spend one of its Hit Point Dice: it heals that roll + your Proficiency Bonus. When you roll dice to restore HP (this or a spell), reroll any 1s."),
    ("Lucky", "Luck Points equal to your Proficiency Bonus, back after a Long Rest. Spend one to give yourself Advantage on a d20 roll, or to give Disadvantage to an attack roll against you."),
    ("Musician", "Proficiency with three Musical Instruments. When you finish a Short or Long Rest, play a song: up to your Proficiency Bonus of allies who hear it gain Heroic Inspiration."),
    ("Tavern Brawler", "Unarmed strikes deal 1d4 + Str Bludgeoning damage, and you reroll 1s on that damage. You're proficient with improvised weapons. Once per turn when you hit with an unarmed strike, you can also push the target 5 ft away."),
    ("Tough", "Your Hit Point maximum goes up by 2 for every level you have (included in your HP)."),
]
FIGHTING_STYLES = ["Archery", "Defense", "Great Weapon Fighting", "Two-Weapon Fighting"]

ARMOR = [  # name, category, base AC, max Dex bonus, Str required, stealth
    ("None (unarmored)", "None", 10, 99, 0, ""), ("Padded Armor", "Light", 11, 99, 0, "Disadvantage"),
    ("Leather Armor", "Light", 11, 99, 0, ""), ("Studded Leather Armor", "Light", 12, 99, 0, ""),
    ("Hide Armor", "Medium", 12, 2, 0, ""), ("Chain Shirt", "Medium", 13, 2, 0, ""), ("Scale Mail", "Medium", 14, 2, 0, "Disadvantage"),
    ("Breastplate", "Medium", 14, 2, 0, ""), ("Half Plate Armor", "Medium", 15, 2, 0, "Disadvantage"),
    ("Ring Mail", "Heavy", 14, 0, 0, "Disadvantage"), ("Chain Mail", "Heavy", 16, 0, 13, "Disadvantage"),
    ("Splint Armor", "Heavy", 17, 0, 15, "Disadvantage"), ("Plate Armor", "Heavy", 18, 0, 15, "Disadvantage"),
]
MASTERY = [  # SRD 5.2.1, paraphrased
    ("Cleave", "On a melee hit, make one more attack against a second creature within 5 ft of the first and in your reach; no ability modifier on its damage unless that modifier is negative (once per turn)."),
    ("Graze", "On a miss, the target still takes damage equal to the ability modifier you attacked with."),
    ("Nick", "The extra attack from the Light property can be part of the Attack action instead of a Bonus Action (once per turn)."),
    ("Push", "On a hit, push a Large or smaller creature up to 10 ft straight away from you."),
    ("Sap", "On a hit, the target has Disadvantage on its next attack roll before the start of your next turn."),
    ("Slow", "On a hit that deals damage, cut the target's Speed by 10 ft until the start of your next turn."),
    ("Topple", "On a hit, the target makes a Con save (DC 8 + the ability modifier you attacked with + Proficiency Bonus) or falls Prone."),
    ("Vex", "On a hit that deals damage, you have Advantage on your next attack roll against that creature before the end of your next turn."),
]
ABILITY_USES = {
    "str": "Athletics · melee weapon attacks and damage (non-finesse) · thrown melee weapons like javelins · Grapple/Shove DC · carrying (Str × 15 lb) · long jump Str score ft, high jump 3 + mod ft · heavy armor's minimum Str",
    "dex": "Acrobatics, Sleight of Hand, Stealth · AC in light, medium (up to +2) or no armor · Initiative · ranged weapons · finesse weapons when higher than Str",
    "con": "Hit Points every level · healing from Hit Point Dice · keeping Concentration (Con save, DC 10 or half the damage, whichever is higher)",
    "int": "Arcana, History, Investigation, Nature, Religion · Wizard spellcasting",
    "wis": "Animal Handling, Insight, Medicine, Perception, Survival · Passive Perception · Cleric, Druid and Ranger spellcasting · Monk AC",
    "cha": "Deception, Intimidation, Performance, Persuasion · Bard, Paladin, Sorcerer and Warlock spellcasting · Bardic Inspiration uses",
}
ALIGNMENTS = ["Lawful Good", "Neutral Good", "Chaotic Good", "Lawful Neutral", "Neutral", "Chaotic Neutral", "Lawful Evil", "Neutral Evil", "Chaotic Evil"]

# Spells a class, subclass, species or lineage gives, from SRD 5.2.1: always prepared (they don't
# count toward the number a class prepares; a class's count as that class's spells). Each grant:
# (feature, level, spells, option, free casts). The level is the class's for a class or subclass,
# the character's for a species. `option` is the subclass option it belongs to ("Arid": Circle of
# the Land's land type), or "". Free casts: (most, what a Short Rest gives back), as for resources;
# None when the spell has none (or a class resource counts them: the Ranger's Favored Enemy).
# Checked against the SRD's own text and tables by a test (crates/core/src/builder.rs).
ONCE = ({"fixed": 1}, "none")
# Other classes' lists a class may prepare its own spells from, from a class level (each chosen
# spell counts as the class's): the Bard's Magical Secrets.
CLASS_LISTS = {"Bard": [("Magical Secrets", 10, ["Cleric", "Druid", "Wizard"])]}
CLASS_GRANTS = {
    "Bard": [("Words of Creation", 20, ["Power Word Heal", "Power Word Kill"], "", None)],
    "Druid": [("Druidic", 1, ["Speak with Animals"], "", None)],
    "Paladin": [("Paladin's Smite", 2, ["Divine Smite"], "", ONCE), ("Faithful Steed", 5, ["Find Steed"], "", ONCE)],
    "Ranger": [("Favored Enemy", 1, ["Hunter's Mark"], "", None)],
    "Warlock": [("Contact Patron", 9, ["Contact Other Plane"], "", ONCE)],
}
LANDS = {
    "Arid": [["Blur", "Burning Hands", "Fire Bolt"], ["Fireball"], ["Blight"], ["Wall of Stone"]],
    "Polar": [["Fog Cloud", "Hold Person", "Ray of Frost"], ["Sleet Storm"], ["Ice Storm"], ["Cone of Cold"]],
    "Temperate": [["Misty Step", "Shocking Grasp", "Sleep"], ["Lightning Bolt"], ["Freedom of Movement"], ["Tree Stride"]],
    "Tropical": [["Acid Splash", "Ray of Sickness", "Web"], ["Stinking Cloud"], ["Polymorph"], ["Insect Plague"]],
}


def table(feature: str, rows: list[tuple[int, list[str]]], option: str = "") -> list[tuple]:
    return [(feature, level, spells, option, None) for level, spells in rows]


# class, subclass, the option's label and options (or None), grants
SUBCLASSES = [
    ("Barbarian", "Path of the Berserker", None, []),
    ("Bard", "College of Lore", None, []),
    ("Cleric", "Life Domain", None, table("Life Domain Spells", [
        (3, ["Aid", "Bless", "Cure Wounds", "Lesser Restoration"]), (5, ["Mass Healing Word", "Revivify"]),
        (7, ["Aura of Life", "Death Ward"]), (9, ["Greater Restoration", "Mass Cure Wounds"])])),
    ("Druid", "Circle of the Land", ("Land type", list(LANDS)),
     [g for land, rows in LANDS.items() for g in table("Circle of the Land Spells", list(zip((3, 5, 7, 9), rows)), land)]),
    ("Fighter", "Champion", None, []),
    ("Monk", "Warrior of the Open Hand", None, []),
    ("Paladin", "Oath of Devotion", None, table("Oath of Devotion Spells", [
        (3, ["Protection from Evil and Good", "Shield of Faith"]), (5, ["Aid", "Zone of Truth"]),
        (9, ["Beacon of Hope", "Dispel Magic"]), (13, ["Freedom of Movement", "Guardian of Faith"]),
        (17, ["Commune", "Flame Strike"])])),
    ("Ranger", "Hunter", None, []),
    ("Rogue", "Thief", None, []),
    ("Sorcerer", "Draconic Sorcery", None, table("Draconic Spells", [
        (3, ["Alter Self", "Chromatic Orb", "Command", "Dragon's Breath"]), (5, ["Fear", "Fly"]),
        (7, ["Arcane Eye", "Charm Monster"]), (9, ["Legend Lore", "Summon Dragon"])])
     + [("Dragon Companion", 18, ["Summon Dragon"], "", ONCE)]),
    ("Warlock", "Fiend Patron", None, table("Fiend Spells", [
        (3, ["Burning Hands", "Command", "Scorching Ray", "Suggestion"]), (5, ["Fireball", "Stinking Cloud"]),
        (7, ["Fire Shield", "Wall of Fire"]), (9, ["Geas", "Insect Plague"])])),
    ("Wizard", "Evoker", None, []),
]

# Uses a subclass gives, like RESOURCES (by the class's level). Natural Recovery's two parts
# each come back on a Long Rest: a level 1+ Circle spell cast without a slot, and slots recovered
# after a Short Rest (SRD 5.2.1, Druid level 6).
SUBCLASS_RESOURCES = {
    "Circle of the Land": [("Natural Recovery (free Circle spell)", {"by_level": {"6": 1}}, "none"),
                           ("Natural Recovery (spell slots)", {"by_level": {"6": 1}}, "none")],
    # Each once per Long Rest (or by spending a resource the sheet already counts).
    "Warrior of the Open Hand": [("Wholeness of Body", {"ability_mod": "wis", "min": 1}, "none", 6)],
    "Fiend Patron": [("Dark One's Own Luck", {"ability_mod": "cha", "min": 1}, "none", 6),
                     ("Hurl Through Hell", {"by_level": {"14": 1}}, "none")],
    "Draconic Sorcery": [("Dragon Wings", {"by_level": {"14": 1}}, "none")],
    "Oath of Devotion": [("Holy Nimbus", {"by_level": {"20": 1}}, "none")],
}


def lineage(feature: str, cantrips: list[str], third: str | None = None, fifth: str | None = None) -> list[tuple]:
    """A lineage's spells: its cantrips from level 1, and (Elf, Tiefling) a spell at character
    levels 3 and 5, each cast once without a slot per Long Rest."""
    later = [(feature, lv, [name], "", ONCE) for lv, name in ((3, third), (5, fifth)) if name]
    return [(feature, 1, cantrips, "", None)] + later


SPECIES_GRANTS = {"Tiefling": [("Otherworldly Presence", 1, ["Thaumaturgy"], "", None)]}
LINEAGE_GRANTS = {
    "Drow": lineage("Elven Lineage", ["Dancing Lights"], "Faerie Fire", "Darkness"),
    "High Elf": lineage("Elven Lineage", ["Prestidigitation"], "Detect Magic", "Misty Step"),
    "Wood Elf": lineage("Elven Lineage", ["Druidcraft"], "Longstrider", "Pass without Trace"),
    "Forest Gnome": lineage("Gnomish Lineage", ["Minor Illusion"])
    + [("Gnomish Lineage", 1, ["Speak with Animals"], "", ({"proficiency_bonus": True}, "none"))],
    "Rock Gnome": lineage("Gnomish Lineage", ["Mending", "Prestidigitation"]),
    "Abyssal": lineage("Fiendish Legacy", ["Poison Spray"], "Ray of Sickness", "Hold Person"),
    "Chthonic": lineage("Fiendish Legacy", ["Chill Touch"], "False Life", "Ray of Enfeeblement"),
    "Infernal": lineage("Fiendish Legacy", ["Fire Bolt"], "Hellish Rebuke", "Darkness"),
}
# Species whose spells use an ability the player chooses (with the lineage).
SPELL_ABILITY_CHOICE = {"Elf", "Gnome", "Tiefling"}


def choice(key: str, feature: str, level: int, count: int, lists: list[str], low: int, high: int, *, up_to_slots=False,
           ritual=False, casting_time="", spellbook=False, always_prepared=True, free=None, at_will=False,
           change="level", replaces="", option="") -> dict:
    """Spells the player chooses: `count` of them, from `lists` ([] any), of level `low` to `high`.
    `up_to_slots`: no higher than the class has slots for; `spellbook`: from the Wizard's own
    spells; `change`: when the rules let a choice be swapped ("level", "long_rest", "rest" or
    "never"); `replaces`: a spell the same entry gives that the choice stands in for; `option`: the
    Fighting Style option it comes with ("" for none)."""
    return {"key": key, "feature": feature, "level": level, "count": count, "lists": lists, "min_level": low,
            "max_level": high, "up_to_slots": up_to_slots, "ritual": ritual, "casting_time": casting_time,
            "spellbook": spellbook, "always_prepared": always_prepared,
            "free": {"max": free[0], "short_rest": free[1]} if free else None, "at_will": at_will, "change": change,
            "replaces": replaces, "option": option}


# Spells a class, subclass, feat or lineage lets the player choose. Checked against the SRD by a
# test (crates/core/src/builder.rs, spell_choices_match_the_srd).
CLASS_CHOICES = {
    "Warlock": [choice(f"arcanum-{n}", "Mystic Arcanum", lv, 1, ["Warlock"], n, n, always_prepared=False, free=ONCE)
                for n, lv in ((6, 11), (7, 13), (8, 15), (9, 17))],
    "Wizard": [choice("mastery-1", "Spell Mastery", 18, 1, ["Wizard"], 1, 1, casting_time="Action", spellbook=True,
                      at_will=True, change="long_rest"),
               choice("mastery-2", "Spell Mastery", 18, 1, ["Wizard"], 2, 2, casting_time="Action", spellbook=True,
                      at_will=True, change="long_rest"),
               choice("signature", "Signature Spells", 20, 2, ["Wizard"], 3, 3, spellbook=True,
                      free=({"fixed": 1}, "all"), change="never")],
    "Paladin": [choice("blessed-warrior", "Fighting Style", 2, 2, ["Cleric"], 0, 0, always_prepared=False,
                       option="Blessed Warrior")],
    "Ranger": [choice("druidic-warrior", "Fighting Style", 2, 2, ["Druid"], 0, 0, always_prepared=False,
                      option="Druidic Warrior")],
}
# Pact of the Tome's Book of Shadows (an Eldritch Invocation): chosen again each time the book
# appears, at the end of a Short or Long Rest; they function as Warlock spells.
CLASS_CHOICES["Warlock"] += [
    choice("tome-cantrips", "Pact of the Tome", 1, 3, [], 0, 0, always_prepared=False, change="rest",
           option="Pact of the Tome"),
    choice("tome-rituals", "Pact of the Tome", 1, 2, [], 1, 1, ritual=True, always_prepared=False, change="rest",
           option="Pact of the Tome"),
]
# A class's Fighting Style options besides the Fighting Style feats (SRD 5.2.1, Paladin and Ranger
# level 2): chosen in the same place, with the spells above.
STYLE_OPTIONS = {"Paladin": ["Blessed Warrior"], "Ranger": ["Druidic Warrior"]}


def order(name: str, text: str, *, martial=False, armor="", extra_cantrips=0, check=None) -> dict:
    """One option of a level 1 role (Divine Order, Primal Order): its training, extra cantrips and
    check bonus (`check`: the skills, and the ability whose modifier, at least `min`, is added)."""
    return {"name": name, "text": text, "martial_weapons": martial, "armor": armor, "extra_cantrips": extra_cantrips,
            "check_bonus": {"skills": check[0], "ability": check[1], "min": check[2]} if check else None}


# Roles a class chooses one of (SRD 5.2.1, Cleric and Druid level 1). Checked against the SRD by a
# test (crates/core/src/builder.rs, feature_options_match_the_srd).
FEATURE_OPTIONS = {
    "Cleric": [{"feature": "Divine Order", "level": 1, "options": [
        order("Protector", "Trained for battle, you gain proficiency with Martial weapons and training with Heavy armor.",
              martial=True, armor="heavy"),
        order("Thaumaturge", "You know one extra cantrip from the Cleric spell list. In addition, your mystical connection"
              " to the divine gives you a bonus to your Intelligence (Arcana or Religion) checks. The bonus equals your"
              " Wisdom modifier (minimum of +1).", extra_cantrips=1, check=(["Arcana", "Religion"], "wis", 1)),
    ]}],
    "Druid": [{"feature": "Primal Order", "level": 1, "options": [
        order("Magician", "You know one extra cantrip from the Druid spell list. In addition, your mystical connection"
              " to nature gives you a bonus to your Intelligence (Arcana or Nature) checks. The bonus equals your Wisdom"
              " modifier (minimum bonus of +1).", extra_cantrips=1, check=(["Arcana", "Nature"], "wis", 1)),
        order("Warden", "Trained for battle, you gain proficiency with Martial weapons and training with Medium armor.",
              martial=True, armor="medium"),
    ]}],
}
SUBCLASS_CHOICES = {
    "College of Lore": [choice("discoveries", "Magical Discoveries", 6, 2, ["Cleric", "Druid", "Wizard"], 0, 9,
                               up_to_slots=True)],
}
FEAT_CHOICES = {
    f"Magic Initiate ({x})": [choice("cantrips", f"Magic Initiate ({x})", 1, 2, [x], 0, 0, always_prepared=False),
                               choice("spell", f"Magic Initiate ({x})", 1, 1, [x], 1, 1, free=ONCE)]
    for x in ("Cleric", "Druid", "Wizard")
}
LINEAGE_CHOICES = {
    "High Elf": [choice("cantrip", "Elven Lineage", 1, 1, ["Wizard"], 0, 0, always_prepared=False, change="long_rest",
                         replaces="Prestidigitation")],
}
SRD_2024 = OUT.parent / "srd-2024.json.gz"


def invocations(spells: dict[str, dict]) -> list[dict]:
    """The Warlock's Eldritch Invocation options, read from SRD 5.2.1's own words: each one's text,
    the Warlock level and invocation it needs, whether it can be taken again (and what each one is
    for: a cantrip, or an Origin feat), and the spells it lets you cast without a spell slot."""
    srd = json.loads(gzip.decompress(SRD_2024.read_bytes()))
    body = next(e["body"] for e in srd["entries"] if e["id"] == "classes/warlock")
    section = body[body.index("### Eldritch Invocation Options"):body.index("### Warlock Spell List")]
    out = []
    for part in section.split("\n#### ")[1:]:
        name, text = part.split("\n", 1)
        text = text.strip()
        need = re.match(r"_Prerequisite: (.*)_", text)
        level = re.search(r"Level (\d+)\+ Warlock", need[1]) if need else None
        requires = re.search(r"([A-Z][\w ]+?) Invocation", need[1]) if need else None
        cast = re.findall(r"(?:cast|learn the) _([^_]+)_[^.]*?(once )?without expending a spell slot", text)
        missing = [n for n, _ in cast if n.lower() not in spells]
        if missing:
            raise SystemExit(f"{name}: {', '.join(missing)} isn't a spell in SRD 5.2.1")
        repeatable = "**_Repeatable._**" in text
        out.append({
            "name": name, "text": text, "level": int(level[1]) if level else 1,
            "requires": requires[1] if requires else "", "repeatable": repeatable,
            "pick": ("origin_feat" if "Origin feat" in text else "cantrip") if repeatable else "",
            "spells": [spells[n.lower()] for n, _ in cast],
            "free": {"max": ONCE[0], "short_rest": ONCE[1]} if any(once for _, once in cast) else None,
        })
    return out


def features(body: str, start: str) -> list[dict]:
    """The features under one heading of a class's SRD 5.2.1 text ("### Monk Class Features", or a
    subclass's): each one's name, the class level it comes at, and its text."""
    i = body.index(start)
    end = body.find("\n### ", i + len(start))
    section = body[i:end if end >= 0 else len(body)]
    out = []
    for part in section.split("\n#### ")[1:]:
        head, text = part.split("\n", 1)
        m = re.fullmatch(r"Level (\d+): (.+)", head.strip())
        if m:
            out.append({"name": m[2].replace("’", "'"), "level": int(m[1]), "text": text.strip()})
    return out


def srd_body(cls: str) -> str:
    srd = json.loads(gzip.decompress(SRD_2024.read_bytes()))
    return next(e["body"] for e in srd["entries"] if e["id"] == f"classes/{cls.lower()}")


def spell_index() -> dict[str, dict]:
    """SRD 5.2.1's spells by name (lower case, ’ as '): id and level."""
    srd = json.loads(gzip.decompress(SRD_2024.read_bytes()))
    return {e["name"].lower().replace("’", "'"): {"name": e["name"], "level": e["data"]["level"], "srd_id": e["id"]}
            for e in srd["entries"] if e["category"] == "spells"}


def grants(rows: list[tuple], spells: dict[str, dict]) -> list[dict]:
    out = []
    for feature, level, names, option, free in rows:
        missing = [n for n in names if n.lower() not in spells]
        if missing:
            raise SystemExit(f"{feature}: {', '.join(missing)} isn't a spell in SRD 5.2.1")
        out.append({"feature": feature, "level": level, "spells": [spells[n.lower()] for n in names], "option": option,
                    "always_prepared": True, "free": {"max": free[0], "short_rest": free[1]} if free else None})
    return out


def add_grants(rules: dict) -> None:
    """Set the spells each class, subclass, species and lineage grants (GRANTS above)."""
    spells = spell_index()
    for c in rules["classes"]:
        c["granted_spells"] = grants(CLASS_GRANTS.get(c["name"], []), spells)
        c["spell_lists"] = [{"feature": f, "level": lv, "lists": lists} for f, lv, lists in CLASS_LISTS.get(c["name"], [])]
        c["spell_choices"] = CLASS_CHOICES.get(c["name"], [])
        c["feature_options"] = FEATURE_OPTIONS.get(c["name"], [])
        c["style_options"] = STYLE_OPTIONS.get(c["name"], [])
        c["invocations"] = invocations(spells) if c["name"] == "Warlock" else []
        c["resources"] = uses(RESOURCES[c["name"]])
        c["feature_texts"] = features(srd_body(c["name"]), f"### {c['name']} Class Features")
    for s in rules["species"]:
        s["granted_spells"] = grants(SPECIES_GRANTS.get(s["name"], []), spells)
        s["spell_abilities"] = ["int", "wis", "cha"] if s["name"] in SPELL_ABILITY_CHOICE else []
        s["resources"] = uses(SPECIES_RESOURCES.get(s["name"], []))
        s["resistances"] = SPECIES_RESISTANCES.get(s["name"], [])
        for choice in s["choices"]:
            # Dragonborn: the damage type is in the lineage's name ("Black (Acid)").
            dragon = re.fullmatch(r".+ \((\w+)\)", choice["name"]) if s["name"] == "Dragonborn" else None
            choice["resistances"] = [dragon[1]] if dragon else LINEAGE_RESISTANCES.get(choice["name"], [])
            choice["granted_spells"] = grants(LINEAGE_GRANTS.get(choice["name"], []), spells)
            choice["spell_choices"] = LINEAGE_CHOICES.get(choice["name"], [])
    for f in rules["feats"]:
        f["spell_choices"] = FEAT_CHOICES.get(f["name"], [])
        f["spell_abilities"] = ["int", "wis", "cha"] if f["spell_choices"] else []
        if f["spell_choices"]:  # Magic Initiate's text says what its choices are
            f["text"] = dict(FEATS)[f["name"]]
    rules["subclasses"] = [
        {"name": name, "class": cls, "option_label": option[0] if option else "", "options": option[1] if option else [],
         "granted_spells": grants(rows, spells),
         "resources": uses(SUBCLASS_RESOURCES.get(name, [])),
         "spell_choices": SUBCLASS_CHOICES.get(name, []),
         "feature_texts": features(srd_body(cls), f"### {cls} Subclass: {name}"), "srd": True}
        for cls, name, option, rows in SUBCLASSES
    ]


def write(rules: dict) -> None:
    OUT.write_bytes(gzip.compress(json.dumps(rules, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))


def spells_only() -> None:
    """Update only the granted spells in the file already built (no character sheet needed)."""
    rules = json.loads(gzip.decompress(OUT.read_bytes()))
    # Feats change only in their spells (and Magic Initiate's text, which describes them).
    def rest(r: dict) -> str:
        feats = [{k: v for k, v in f.items() if k not in ("spell_choices", "spell_abilities")
                  and not (k == "text" and f["name"] in FEAT_CHOICES)} for f in r["feats"]]
        return json.dumps([{k: v for k, v in r.items() if k not in ("classes", "species", "subclasses", "feats")}, feats],
                          sort_keys=True)
    before = rest(rules)
    add_grants(rules)
    texts = {(l[0], l[1]): l[2] for l in LINEAGES}  # what they say about spells changes with them
    for sp in rules["species"]:
        for choice in sp["choices"]:
            choice["text"] = texts[(sp["name"], choice["name"])]
    assert rest(rules) == before
    write(rules)
    print(f"wrote {OUT}: granted spells for {len(rules['classes'])} classes, {len(rules['subclasses'])} subclasses, "
          f"{len(rules['species'])} species")


def num(x: str):
    x = x.strip().replace("<br>", "")
    if x in ("—", ""):
        return 0
    try:
        return int(x)
    except ValueError:
        return x


def level_rows(cname: str, rows: list[list[str]]) -> list[dict]:
    """One class's level table, as the sheet reads it (build.py's "class level table")."""
    out = []
    for cells in rows:
        lv, feats, d = int(cells[0]), cells[2], cells[3:]
        res, cant, prep, slots, pact, pactlv, mast = ["", "", ""], 0, 0, [0] * 9, 0, 0, 0
        if cname == "Barbarian":
            res = [num(d[0]), d[1], num(d[2])]; mast = num(d[2])
        elif cname in ("Bard", "Cleric", "Druid", "Sorcerer"):
            res[0] = d[0] if cname == "Bard" else num(d[0]); cant = num(d[1]); prep = num(d[2]); slots = [num(x) for x in d[3:12]]
        elif cname == "Fighter":
            res = [num(d[0]), num(d[1]), ""]; mast = num(d[1])
        elif cname == "Monk":
            res = [d[0], num(d[1]), d[2] if d[2] != "—" else "+0 ft."]
        elif cname in ("Paladin", "Ranger"):
            res[0] = num(d[0]); prep = num(d[1]); slots = [num(x) for x in d[2:7]] + [0] * 4; mast = 2
        elif cname == "Rogue":
            res[0] = d[0]; mast = 2
        elif cname == "Warlock":
            res[0] = num(d[0]); cant = num(d[1]); prep = num(d[2]); pact = num(d[3]); pactlv = num(d[4])
        elif cname == "Wizard":
            cant = num(d[0]); prep = num(d[1]); slots = [num(x) for x in d[2:11]]
        out.append({"level": lv, "features": [] if feats.strip() in ("—", "") else [f.strip() for f in feats.split(",")],
                    "columns": res, "cantrips": cant, "prepared": prep, "slots": slots, "pact_slots": pact,
                    "pact_level": pactlv, "masteries": mast})
    return out


def gear(opts: dict) -> dict:
    return {k: [{"item": n, "qty": q} for n, q in items] for k, items in opts.items()}


def main(tools: Path) -> None:
    sys.path.insert(0, str(tools))
    from origins import BACKGROUNDS, BG_GEAR, CLASS_GEAR  # noqa: E402

    srd = json.loads((tools / "srd.json").read_text())
    items = json.loads((tools / "items.json").read_text())
    rules = {
        "meta": {
            "title": "Character builder rules (2024)",
            "source": "SRD 5.2.1 (CC BY 4.0), with some backgrounds and origin feats from outside the SRD (marked srd: false)",
        },
        "abilities": ABILITIES,
        "skills": SKILLS,
        "ability_uses": ABILITY_USES,
        "point_buy": {"budget": 27, "min": 8, "max": 15, "costs": {"8": 0, "9": 1, "10": 2, "11": 3, "12": 4, "13": 5, "14": 7, "15": 9}},
        "standard_array": [15, 14, 13, 12, 10, 8],
        "rolled": {"min": 3, "max": 18},
        "score_cap": 20,
        "alignments": ALIGNMENTS,
        "classes": [
            {"name": c[0], "hit_die": c[1], "saves": [FULL[c[2]], FULL[c[3]]], "skill_picks": c[4],
             "skill_options": "any" if c[5] == "Any" else [s.strip() for s in c[5].split(",")],
             "expertise": EXPERTISE.get(c[0], {}), "expertise_options": EXPERTISE_OPTIONS.get(c[0]),
             "weapon_rule": c[6], "weapons_text": WEAPON_TEXT[c[6]], "extra_weapons": EXTRA_WEAPONS.get(c[0], []), "armor_text": c[7],
             "armor_training": {"light": bool(c[8]), "medium": bool(c[9]), "heavy": bool(c[10]), "shield": bool(c[11])},
             "spell_ability": FULL[c[12]] if c[12] else None, "unarmored_defense": c[13], "tools_text": TOOLS.get(c[0], ""),
             "column_labels": list(c[14]), "standard_array": STANDARD_ARRAY_BY_CLASS[c[0]],
             "resources": [{"name": n, "max": m, "short_rest": r} for n, m, r in RESOURCES[c[0]]],
             "fighting_style_level": 1 if c[0] == "Fighter" else 2 if c[0] in ("Paladin", "Ranger") else None,
             "starting_gear": gear(CLASS_GEAR[c[0]]), "levels": level_rows(c[0], srd[c[0]]),
             **multiclass_fields(c[0], [s.strip() for s in c[5].split(",")]), "srd": True}
            for c in CLASSES
        ],
        "species": [
            {"name": s[0], "size": s[1], "speed": s[2], "darkvision": s[3], "hp_per_level": s[4], "extra_skill_picks": s[5],
             "extra_skill_options": SPECIES_SKILLS.get(s[0]),
             "carry_multiplier": s[6], "traits": s[7], "choice_label": CHOICE_LABEL.get(s[0]),
             "choices": [{"name": l[1], "text": l[2], "darkvision": l[3], "extra_speed": l[4]} for l in LINEAGES if l[0] == s[0]],
             "resource": ({"name": SPECIES_RESOURCE[s[0]][0], "max": {"proficiency_bonus": True}, "short_rest": SPECIES_RESOURCE[s[0]][1]}
                          if s[0] in SPECIES_RESOURCE else None),
             "heroic_inspiration_on_long_rest": s[0] == "Human", "extra_origin_feat": s[0] == "Human", "srd": True}
            for s in SPECIES
        ],
        "backgrounds": [
            {"name": b[0], "abilities": [FULL[b[1]], FULL[b[2]], FULL[b[3]]], "feat": b[4], "skills": [b[5], b[6]], "tool": b[7],
             "starting_gear": gear(BG_GEAR[b[0]]), "srd": b[0] in SRD_BACKGROUNDS}
            for b in BACKGROUNDS
        ],
        "feats": [{"name": n, "type": "Origin", "text": t, "srd": n in SRD_FEATS} for n, t in FEATS],
        "fighting_styles": FIGHTING_STYLES,
        "armor": [{"name": a[0], "category": a[1], "base_ac": a[2], "max_dex": a[3], "str_required": a[4], "stealth": a[5]} for a in ARMOR],
        "weapons": [{"name": w["name"], "damage": w["dmg"], "properties": w["props"], "mastery": w["mastery"], "category": w["cat"],
                     "kind": w["kind"], "weight": w["weight"], "cost": w["cost"]} for w in srd["weapons"]],
        "masteries": [{"name": n, "text": t} for n, t in MASTERY],
        "items": items,
    }
    add_grants(rules)
    write(rules)
    print(f"wrote {OUT}: {len(rules['classes'])} classes, {len(rules['species'])} species, {len(rules['backgrounds'])} backgrounds, "
          f"{len(rules['feats'])} feats, {len(rules['weapons'])} weapons, {len(rules['items'])} items")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    if sys.argv[1] == "--spells":
        spells_only()
    else:
        main(Path(sys.argv[1]))
