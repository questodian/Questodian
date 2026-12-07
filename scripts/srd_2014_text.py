"""The SRD 5.1's entries, read from its text: classes, races, spells, magic items, monsters,
conditions, equipment and the short lists, from a Markdown conversion of the official PDF
(srd_pdf.py, read with srd_markdown.py), with the numbers the app uses read from the same text.

Used by build_srd.py. Each builder returns entries in the format of build_srd.entry; `ids` maps a
lower-case name to the entry id an earlier build gave it, so links and encounters that point at an
entry keep working.
"""

from __future__ import annotations

import re

from build_srd import entry
from srd_markdown import (blocks, depth, entry_id, labelled_items, mend_page_breaks, norm, part, plain, sections,
                          shift, table_rows, tidy)
from srd_2024_text import ABILITY_NAMES, DURATION, _equipment, _slots, _title, abilities

MONSTER_LABELS = ("Armor Class", "Hit Points", "Speed", "Saving Throws", "Skills", "Damage Vulnerabilities",
                  "Damage Resistances", "Damage Immunities", "Condition Immunities", "Senses", "Languages",
                  "Challenge")
SPELL_LABELS = ("Casting Time", "Range", "Components", "Duration")


def one_per_line(block: str, labels: tuple[str, ...]) -> str:
    """A paragraph of bold labels ("**Casting Time:** 1 minute **Range:** 30 feet") as one line
    each."""
    alt = "|".join(re.escape(lab) for lab in labels)
    return re.sub(rf" (?=\*\*(?:{alt}):?\*\*)", "  \n", block)


def _texts(lines: list[str], heading: str, level: int) -> dict[str, tuple[str, list[str]]]:
    """The entries under `heading` ("## Spell Descriptions"), each headed at `level`: by name in
    lower case, their name and their paragraphs and tables."""
    return {norm(name): (name, blocks(mend_page_breaks(body)))
            for name, body in sections(part(lines, heading), level)}


def _whole_labels(block: str, labels: tuple[str, ...]) -> str:
    """Labels the PDF bolds only in part ("**Hit Point**s", "**Armor** Class") made whole."""
    for lab in labels:
        for i in range(1, len(lab)):
            block = block.replace(f"**{lab[:i]}**{lab[i:]}", f"**{lab}**")
    return block


def _labelled(bl: list[str], labels: tuple[str, ...]) -> list[str]:
    """Paragraphs of labelled lines one line each, and one block (a column break can split
    them)."""
    head = re.compile(r"^\*\*(?:%s):?\*\*" % "|".join(re.escape(lab) for lab in labels))
    out: list[str] = []
    for b in bl:
        b = _whole_labels(b, labels)
        if head.match(b):
            b = one_per_line(b, labels)
            if out and head.match(out[-1]):
                out[-1] += "  \n" + b
                continue
        out.append(b)
    return out


def _duration_apart(bl: list[str]) -> list[str]:
    """The Duration line apart from the description, which can come through on its line ("**Duration:**
    Instantaneous A beam of crackling energy...")."""
    out = []
    for b in bl:
        m = re.match(r"^(.*\*\*Duration:\*\* )(.*)$", b, re.S)
        rest = DURATION.match(m.group(2)) if m else None
        if rest and rest.group(2).strip():
            out += [m.group(1) + rest.group(1), rest.group(2).strip()]
        else:
            out.append(b)
    return out


def spell_texts(lines: list[str]) -> dict[str, tuple[str, str]]:
    """Each spell's name and text: the school line, the labelled lines, the description.
    (Contagion's "Component:" is the SRD's misprint.)"""
    out = {}
    for key, (name, bl) in _texts(lines, "## Spell Descriptions", 4).items():
        bl = _duration_apart([b.replace("**Component:**", "**Components:**") for b in bl])
        out[key] = (name, "\n\n".join(shift(b, -2) for b in _labelled(bl, SPELL_LABELS)))
    return out


def spell_numbers(text: str) -> dict:
    """A spell's level, school and the rest, read from its text (spell_texts)."""
    head = re.match(r"^_(.+?)_", text).group(1)
    m = re.match(r"^(?:(\d)\w\w-level (\w+)|(\w+) cantrip)( \(ritual\))?$", head, re.I)
    values = {k: plain(v) for k, v in re.findall(r"\*\*(Casting Time|Range|Components|Duration):\*\* (.*?)\s*$", text, re.M)}
    duration = values["Duration"]
    return {
        "level": int(m.group(1)) if m.group(1) else 0,
        "school": (m.group(2) or m.group(3)).title(),
        "ritual": bool(m.group(4)),
        "concentration": duration.lower().startswith("concentration"),
        "casting_time": values["Casting Time"],
        "range": values["Range"],
        "duration": re.sub(r"^Concentration,? (\w)", lambda c: c.group(1).upper(), duration),
        "components": re.findall(r"\b[VSM]\b", values["Components"].split("(")[0]),
    }


def item_texts(lines: list[str]) -> dict[str, tuple[str, str]]:
    """Each magic item's name and text, its tables' captions ("Gray Bag of Tricks") as headings
    two levels up; the artifacts too. A creature it makes (the Deck's Avatar of Death) has its
    ability table as a monster's has."""
    found = _texts(lines, "## Magic Items A-Z", 4) | _texts(lines, "## Artifacts", 4)
    return {key: (name, "\n\n".join(shift(b, -2) for b in _abilities(bl))) for key, (name, bl) in found.items()}


def _abilities(bl: list[str]) -> list[str]:
    """The ability table, whose scores come through as the paragraph after its header row, made
    one table."""
    out = []
    for b in bl:
        if out and out[-1].startswith("| **STR**") and re.fullmatch(r"(\d+ \([+−-]\d+\) ?){6}", b.strip()):
            scores = re.findall(r"\d+ \([+−-]\d+\)", b)
            out[-1] += "\n| " + " | ".join(scores) + " |"
        else:
            out.append(b)
    return out


def monster_texts(lines: list[str]) -> dict[str, tuple[str, str]]:
    """Each monster's name, and its stat block and what follows it (a variant, "Diseased Giant
    Rats"), from the Monsters chapter and the two appendices of creatures. Its labelled lines go
    one to a line, and its Actions and the like are ### headings, as other entries have them."""
    out = {}
    for chapter in ("# Monsters", "# Appendix MM-A: Miscellaneous Creatures", "# Appendix MM-B: Nonplayer Characters"):
        for name, body in sections(part(lines, chapter), 5):
            bl = _labelled(_abilities(blocks(mend_page_breaks(body))), MONSTER_LABELS)
            out[norm(name)] = (name, "\n\n".join("### " + b[7:] if depth(b) == 6 else b for b in bl))
    return out


def _number(s: str) -> int:
    return int(s.replace("−", "-").replace("–", "-").replace(",", ""))


def monster_numbers(text: str) -> dict:
    """A monster's numbers, read from its stat block (monster_texts): AC, hit points, challenge,
    ability scores, size and type. (A lycanthrope's AC is per form: the first is its humanoid
    form's.)"""
    kind = re.match(r"^_(\w+) ((?:[^(,_]|\([^)]*\))+)", text)  # ("humanoid (human, shapechanger)")
    ac = re.search(r"\*\*Armor Class\*\* (\d+)", text)
    hp = re.search(r"\*\*Hit Points\*\* (\d+) \(([^)]+)\)", text)
    cr = re.search(r"\*\*Challenge\*\* (\S+) \(([\d,]+) XP\)", text)
    scores = re.search(r"^\| (\d+) \([^)]*\) \| (\d+) \(.*$", text, re.M)
    values = [int(v) for v in re.findall(r"(\d+) \([+−-]\d+\)", scores.group(0))]
    label = cr.group(1)
    a, _, b = label.partition("/")
    return {
        "cr": int(a) / int(b) if b else int(a),
        "cr_label": label,
        "xp": _number(cr.group(2)),
        "type": re.sub(r" \(.*\)$", "", kind.group(2).strip()).lower() if not kind.group(2).startswith("swarm")
        else kind.group(2).strip(),
        "size": kind.group(1),
        "ac": int(ac.group(1)),
        "hp": int(hp.group(1)),
        "hp_roll": hp.group(2).replace("−", "-").replace(" ", ""),
        "init_bonus": (values[1] - 10) // 2,
        "abilities": dict(zip(("str", "dex", "con", "int", "wis", "cha"), values)),
    }


def _id(category: str, name: str, ids: dict[str, str], renamed: dict[str, str] = {}) -> str:
    """An entry's id: the one an earlier build gave it, under its name or the name it had then."""
    return (ids.get(norm(name)) or entry_id(renamed.get(norm(name), name), ids)).split("/")[-1]


def _mended(lines: list[str], heading: str) -> list[str]:
    """The paragraphs, lists and tables under a heading, put back together across page breaks."""
    return blocks(mend_page_breaks(part(lines, heading)))


# --------------------------------------------------------------------------- classes and races


def _labelled_lines(block: str) -> str:
    """A paragraph of bold labels ("**Hit Dice:** 1d8 per warlock level **Hit Points at 1st
    Level:** ...") as one line each."""
    return "  \n".join(p.strip() for p in re.split(r" (?=\*\*[^*]+:\*\*)", block))


def class_text(lines: list[str], name: str) -> str:
    """A class's section of the SRD 5.1 text, its headings a level down (the class's own is the
    entry's name). Its table goes under its caption ("The Warlock"), and the labelled lines of
    Hit Points and Proficiencies one to a line."""
    bl = blocks(mend_page_breaks(part(lines, f"# {name}")))
    caption = f"##### The {name}"
    if caption in bl:
        bl.remove(caption)
        table = next(i for i, b in enumerate(bl) if b.startswith("| **Level**"))
        bl.insert(table, caption)
    out: list[str] = []
    for b in bl:
        if re.match(r"^\*\*[^*_]+:\*\*", b):
            b = _labelled_lines(b)
            if out and re.match(r"^\*\*[^*_]+:\*\*", out[-1]):
                out[-1] += "  \n" + b  # (Armor, then Weapons... across a column break)
                continue
        out.append(shift(b, 1))
    return "\n\n".join(out)


def section_text(lines: list[str], heading: str, by: int = 0, until: int = 0) -> str:
    """The text under a heading of the SRD 5.1 text ("### Acolyte"), its headings moved `by`
    levels; up to the first heading at level `until`, if given (a stat block)."""
    body = part(lines, heading)
    if until:
        body = body[:next((i for i, l in enumerate(body) if depth(l) == until), len(body))]
    bl = blocks(mend_page_breaks(body))
    return "\n\n".join(_labelled_lines(b) if re.match(r"^\*\*[^*_]+:\*\*", b) else shift(b, by) for b in bl)


# Each class's one subclass in the SRD 5.1, a heading in its section.
SUBCLASSES = {"Barbarian": "Path of the Berserker", "Bard": "College of Lore", "Cleric": "Life Domain",
              "Druid": "Circle of the Land", "Fighter": "Champion", "Monk": "Way of the Open Hand",
              "Paladin": "Oath of Devotion", "Ranger": "Hunter", "Rogue": "Thief", "Sorcerer": "Draconic Bloodline",
              "Warlock": "The Fiend", "Wizard": "School of Evocation"}


def _ordinals(block: str) -> list[list[str]]:
    """A table's rows, its "1st", "2nd"... as numbers (a class's levels, its spell slot levels)."""
    return [[re.sub(r"^(\d+)(?:st|nd|rd|th)$", r"\1", plain(c)) for c in row] for row in table_rows(block)]


def build_classes(lines: list[str], ids: dict[str, str]) -> list[dict]:
    """The classes: their text, and the numbers the app uses (hit die, saving throws,
    spellcasting ability, spell slots by level) read from it."""
    start, end = lines.index("# Races"), lines.index("# Beyond 1st Level")
    names = [line[2:] for line in lines[start + 1:end] if depth(line) == 1]
    out = []
    for name in names:
        if f"### {SUBCLASSES[name]}" not in part(lines, f"# {name}"):
            raise SystemExit(f"{name}: no subclass heading {SUBCLASSES[name]!r}")
        text = class_text(lines, name)
        hit_die = int(re.search(r"\*\*Hit Dice:\*\* 1d(\d+) per", text).group(1))
        saves = abilities(re.search(r"\*\*Saving Throws:\*\* (.*?)\s*$", text, re.M).group(1))
        cast = re.search(r"(\w+) is your spellcasting ability for your \w+ spells", text)
        table = next(b for b in text.split("\n\n") if b.startswith("| **Level**"))
        out.append(entry(
            "classes", _id("classes", name, ids), name, text,
            f"d{hit_die} hit die · saves {', '.join(s.upper() for s in saves)}", [name],
            {
                "hit_die": hit_die, "saves": saves,
                "spellcasting_ability": ABILITY_NAMES[cast.group(1).lower()] if cast else None,
                "spell_slots": _slots(_ordinals(table), name == "Warlock"),
                "subclasses": [SUBCLASSES[name]],
            },
        ))
    return out


def _increases(text: str) -> str:
    """A race's Ability Score Increase in short: "CON +2", "STR +2, CHA +1"."""
    if re.search(r"ability scores each increase by 1", text):
        return ", ".join(f"{a.upper()} +1" for a in ABILITY_NAMES.values())
    out = [f"{ABILITY_NAMES[a.lower()].upper()} +{n}" for a, n in re.findall(r"[Yy]our (\w+) score increases by (\d)", text)]
    out += [f"two others +{n}" for n in re.findall(r"two other ability scores of your choice increase by (\d)", text)]
    return ", ".join(out)


def build_races(lines: list[str], ids: dict[str, str]) -> list[dict]:
    """The races: their text, and their speed, size and subraces read from it."""
    out = []
    for name, body in sections(part(lines, "# Races"), 2):
        text = "\n".join(mend_page_breaks(body)).strip()
        speed = int(re.search(r"base walking speed is (\d+) feet", text).group(1))
        size = re.search(r"[Yy]our size is (\w+)", text).group(1)  # ("Regardless of ..., your size is Medium")
        increase = re.search(r"\*\*_Ability Score Increase\._\*\* (.*)", text).group(1)
        subraces = [t if name.split()[-1] in t else f"{t} {name}" for t, _ in sections(body, 4)]
        out.append(entry(
            "races", _id("races", name, ids), name, text, f"{size} · {speed} ft. · {_increases(increase)}", [size],
            {"speed": speed, "size": size, "subraces": subraces},
        ))
    return out


def build_backgrounds(lines: list[str], ids: dict[str, str]) -> list[dict]:
    """The SRD's one background (Acolyte)."""
    return [entry("backgrounds", _id("backgrounds", name, ids), name, section_text(lines, f"### {name}", -1))
            for name, _ in sections(part(lines, "## Backgrounds"), 3)]


def build_feats(lines: list[str], ids: dict[str, str]) -> list[dict]:
    """The SRD's one feat (Grappler); its summary, the prerequisite."""
    out = []
    for name, _ in sections(part(lines, "# Feats"), 3):
        text = section_text(lines, f"### {name}")
        pre = re.match(r"^_Prerequisite: (.+?)_", text)
        out.append(entry("feats", _id("feats", name, ids), name, text, pre.group(1) if pre else ""))
    return out


# --------------------------------------------------------------------------- spells, items, monsters


def spell_classes(lines: list[str], levels: dict[str, int]) -> dict[str, list[str]]:
    """Each spell's classes, by its name in lower case, from the Spell Lists: each class's spells
    by level, their names run together ("Dancing Lights Light Mage Hand"). They're told apart by
    the names of the spells of that level, the longest first; the build stops at one it doesn't
    know."""
    out: dict[str, list[str]] = {}
    for title, body in sections(part(lines, "## Spell Lists"), 3):
        cls = re.match(r"^(\w+) Spells$", title).group(1)
        for heading, names in sections(body, 4):
            level = 0 if heading.startswith("Cantrips") else int(heading[0])
            known = sorted((n for n, lv in levels.items() if lv == level), key=len, reverse=True)
            rest = norm(" ".join(blocks(names)))
            while rest:
                found = next((n for n in known if rest == n or rest.startswith(n + " ")), None)
                if not found:
                    raise SystemExit(f"{cls} spells, {heading}: not a spell of that level: {rest[:60]!r}")
                out.setdefault(found, []).append(cls)
                rest = rest[len(found):].strip()
    return out


def build_spells(lines: list[str], ids: dict[str, str]) -> list[dict]:
    """The spells: their text, the numbers read from it, and their classes from the Spell Lists."""
    texts = spell_texts(lines)
    numbers = {key: spell_numbers(text) for key, (_, text) in texts.items()}
    classes = spell_classes(lines, {key: n["level"] for key, n in numbers.items()})
    out = []
    for key, (name, text) in texts.items():
        n = numbers[key]
        data = {"level": n["level"], "school": n["school"], "classes": classes.get(key, []),
                **{k: v for k, v in n.items() if k not in ("level", "school")}}
        head = re.match(r"^_(.+?)_", text).group(1)
        out.append(entry(
            "spells", _id("spells", name, ids), name, text + f"\n\n**Classes:** {', '.join(data['classes'])}",
            head, [data["school"], *data["classes"], "ritual" if data["ritual"] else "",
                   "concentration" if data["concentration"] else ""], data,
        ))
    return out


# Monsters and magic items 5e-database named otherwise; their entries keep the id it gave.
MONSTERS_RENAMED = {"elf, drow": "drow", "gnome, deep (svirfneblin)": "deep gnome (svirfneblin)"}
ITEMS_RENAMED = {"glamoured studded leather": "glamoured studded leather armor"}


def build_monsters(lines: list[str], ids: dict[str, str]) -> list[dict]:
    """The monsters: each stat block and the numbers read from it."""
    out = []
    for name, text in monster_texts(lines).values():
        if not re.search(r"^\*\*Challenge\*\* ", text, re.M):
            continue  # (a table among the monsters: "Hit Dice by Size")
        data = monster_numbers(text)
        cr = data["cr_label"]
        out.append(entry(
            "monsters", _id("monsters", name, ids, MONSTERS_RENAMED), name, text,
            f"CR {cr} {data['size'].lower()} {data['type']}", [data["type"], data["size"], f"CR {cr}"], data,
        ))
    return out


def build_magic_items(lines: list[str], ids: dict[str, str]) -> list[dict]:
    """The magic items: their text, and their rarity read from its first line ("Varies" where it
    depends on the item's bonus or kind)."""
    out = []
    for name, body in item_texts(lines).values():
        head = re.match(r"^_(.+?)_", body).group(1)
        kind = head.split(",")[0].split(" (")[0]
        rarities = re.findall(r"\b(common|uncommon|rare|very rare|legendary|artifact)\b", head.lower())
        rarity = rarities[0].title() if len(set(rarities)) == 1 else "Varies"
        out.append(entry("magic-items", _id("magic-items", name, ids, ITEMS_RENAMED), name, body, head,
                         [rarity, kind, "attunement" if "attunement" in head else ""], {"rarity": rarity}))
    return out


# --------------------------------------------------------------------------- conditions and short lists


def build_conditions(lines: list[str], ids: dict[str, str]) -> list[dict]:
    """The conditions, each a section of Appendix PH-A. (The PDF sets Exhaustion's heading in a
    table caption's style.)"""
    appendix = ["#### Exhaustion" if line == "###### Exhaustion" else line
                for line in part(lines, "# Appendix PH-A: Conditions")]
    return [entry("conditions", _id("conditions", name, ids), name, tidy(blocks(mend_page_breaks(body))))
            for name, body in sections(appendix, 4)]


def build_abilities(lines: list[str], ids: dict[str, dict[str, str]]) -> list[dict]:
    """The six abilities, each its section of Using Each Ability, and the skills: each one's
    ability from the Skills list, its text from that ability's section."""
    out, skills = [], {}
    for ability, body in sections(part(lines, "### Skills"), 4):
        for line in body:
            if line.startswith("- "):
                skills[norm(line[2:])] = ability
    found = set()
    for name, body in sections(part(lines, "## Using Each Ability"), 3):
        short = ABILITY_NAMES[name.lower()]
        text = tidy([shift(b, -1) for b in blocks(mend_page_breaks(body))])
        out.append(entry("abilities", _id("abilities", name, ids["abilities"]), name, text, short.upper()))
        for label, skill_text in labelled_items(blocks(mend_page_breaks(body))):
            if norm(label) in skills:
                if skills[norm(label)] != name:
                    raise SystemExit(f"skill {label} described under {name}, listed under {skills[norm(label)]}")
                found.add(norm(label))
                out.append(entry("skills", _id("skills", label, ids["skills"]), label, skill_text, short.upper(),
                                 [short.upper()], {"ability": short}))
    if found != set(skills):
        raise SystemExit(f"skills without a description: {sorted(set(skills) - found)}")
    return out


def build_lists(lines: list[str], ids: dict[str, dict[str, str]]) -> list[dict]:
    """Weapon properties, damage types, schools of magic, alignments and languages, from the
    sections that describe them."""
    out = []
    properties = _mended(lines, "### Weapon Properties")
    properties = properties[:next(i for i, b in enumerate(properties) if depth(b))]  # (not Special Weapons)
    for name, text in labelled_items(properties):
        out.append(entry("weapon-properties", _id("weapon-properties", name, ids["weapon-properties"]), name, text))
    for name, text in labelled_items(_mended(lines, "#### Damage Types")):
        out.append(entry("damage-types", _id("damage-types", name, ids["damage-types"]), name, text))
    for b in _mended(lines, "###### The Schools of Magic"):
        m = re.match(r"^\*\*(\w+)\*\* spells", b)
        if m:
            out.append(entry("magic-schools", _id("magic-schools", m.group(1), ids["magic-schools"]), m.group(1), b))
    for b in _mended(lines, "## Alignment"):
        m = re.match(r"^\*\*(.+?)\*\* \((\w+)\)", b)
        if m:
            name = _title(m.group(1))
            out.append(entry("alignments", _id("alignments", name, ids["alignments"]), name, b, m.group(2)))
    section = part(lines, "## Languages")
    for kind in ("Standard", "Exotic"):
        i = section.index(f"##### {kind} Languages")
        rows = table_rows(next(b for b in blocks(section[i + 1:]) if b.startswith("|")))[1:]
        for name, speakers, script in rows:
            body = f"**Type:** {kind}  \n**Typical speakers:** {speakers}  \n**Script:** {script}"
            out.append(entry("languages", _id("languages", name, ids["languages"]), name, body, kind))
    return out


# --------------------------------------------------------------------------- equipment


def _rows(chapter: list[str], header: str) -> list[list[str]]:
    """The rows of the table whose header starts `header` ("| **Armor** | **Cost**"), less the
    header."""
    block = next(b for b in blocks(chapter) if b.startswith(header))
    return table_rows(block)[1:]


# Items 5e-database (whose ids the first builds used) named otherwise; they keep the id it gave.
EQUIPMENT_RENAMED = {"padded": "padded armor", "leather": "leather armor", "studded leather": "studded leather armor",
                     "hide": "hide armor", "half plate": "half plate armor", "splint": "splint armor",
                     "plate": "plate armor", "arrows (20)": "arrow", "blowgun needles (50)": "blowgun needle",
                     "crossbow bolts (20)": "crossbow bolt", "sling bullets (20)": "sling bullet",
                     "caltrops (bag of 20)": "caltrops", "spikes, iron (10)": "spike, iron",
                     "feed (per day)": "animal feed (1 day)", "stabling (per day)": "stabling (1 day)",
                     "donkey or mule": "donkey"}
# How many rows each group in the Adventuring Gear, Tools and Tack tables has: the PDF shows them by
# indenting them, which the Markdown doesn't keep.
GROUPS = {"Ammunition": 4, "Arcane focus": 5, "Druidic focus": 4, "Holy symbol": 3, "Artisan’s tools": 17,
          "Gaming set": 2, "Musical instrument": 10, "Saddle": 4}
# Descriptions that aren't one item's own: of a group in a table ("Arcane Focus"), or of several.
DESCRIBES = {"rowed vessels": ("keelboat", "rowboat")}
# Paragraphs among the descriptions that describe no item.
NOT_ITEMS = {"vehicle proficiency"}


def build_equipment(lines: list[str], ids: dict[str, str]) -> list[dict]:
    """The Equipment chapter's items, from its tables (Armor, Weapons, Adventuring Gear, Tools,
    Mounts and Vehicles), each with its description, if it has one; and the equipment packs."""
    chapter = part(lines, "# Equipment")
    ids = ids | {new: ids[old] for new, old in EQUIPMENT_RENAMED.items() if old in ids}
    texts: dict[str, str] = {}
    packs = []
    for heading in ("### Light Armor", "### Medium Armor", "### Heavy Armor", "#### Special Weapons",
                    "## Adventuring Gear", "## Tools", "## Mounts and Vehicles"):
        prose = [b for b in _mended(chapter, heading) if not b.startswith("|")]  # (not the tables)
        for label, text in labelled_items(prose):
            pack = re.match(r"^(.+ Pack) \((.+)\)$", label)
            if pack:
                packs.append((pack.group(1), pack.group(2), text))
            else:
                texts[norm(label)] = text
    texts["shield"] = dict(labelled_items(_mended(chapter, "## Armor")))["Shields"]
    used = set()

    def text_of(name: str, group: str = "") -> str:
        base = norm(re.sub(r"\s*\(.*\)$", "", name))
        keys = [base, base.split(",")[0], norm(group), norm(group) + "s"]
        keys += [k for k, items in DESCRIBES.items() if base in items]
        key = next((k for k in keys if k and k in texts), None)
        used.add(key)
        return texts.get(key, "")

    out = []
    group = ""
    for name, cost, ac, strength, stealth, weight in _rows(chapter, "| **Armor** | **Cost**"):
        if name.startswith("_"):
            group = plain(name)
            continue
        out.append(_equipment(name, group, ids, [("Cost", cost), ("Weight", weight), ("Armor Class", ac),
                                                 ("Strength", strength), ("Stealth", stealth)],
                              text_of(name), summary=f"AC {ac} · {cost}"))

    for name, cost, damage, weight, props in _rows(chapter, "| **Name** | **Cost** | **Damage**"):
        if name.startswith("_"):
            group = plain(name)
            continue
        dice = re.match(r"^(\d+d\d+|\d+) ", damage)
        out.append(_equipment(name, group, ids, [("Cost", cost), ("Weight", weight), ("Damage", damage),
                                                 ("Properties", props)], text_of(name),
                              summary=f"{damage} · {cost}" if dice else cost, damage=dice.group(1) if dice else None))

    for header, default in (("| **Item** | **Cost** | **Weight** |\n|---|---|---|\n| Abacus", "Adventuring Gear"),
                            ("| **Item** | **Cost** | **Weight** |\n|---|---|---|\n| _Artisan", "Tools"),
                            ("| **Item** | **Cost** | **Weight** |\n|---|---|---|\n| Barding", "Tack, Harness, and Drawn Vehicles")):
        group, left = "", 0
        for name, cost, weight in _rows(chapter, header):
            if name.startswith("_"):
                group, left = plain(name), GROUPS[plain(name)]
                continue
            if not left:
                group = ""
            left -= 1
            if cost == "*":
                continue  # ("Vehicles (land or water)", a proficiency the Mounts and Vehicles section explains)
            item = f"Saddle, {name}" if group == "Saddle" else name  # ("Exotic", under "Saddle")
            out.append(_equipment(item, _title(group) if group else default, ids, [("Cost", cost), ("Weight", weight)],
                                  text_of(name, group)))
    for name, cost, text in packs:
        out.append(_equipment(name, "Equipment Packs", ids, [("Cost", cost)], text))

    for name, cost, speed, capacity in _rows(chapter, "| **Item** | **Cost** | **Speed** | **Carrying Capacity**"):
        out.append(_equipment(name, "Mounts and Other Animals", ids,
                              [("Cost", cost), ("Speed", speed), ("Carrying Capacity", capacity)], text_of(name)))
    for name, cost, speed in _rows(chapter, "| **Item** | **Cost** | **Speed** |\n"):
        out.append(_equipment(name, "Waterborne Vehicles", ids, [("Cost", cost), ("Speed", speed)], text_of(name)))

    unused = sorted(set(texts) - used - NOT_ITEMS)
    if unused:
        raise SystemExit(f"equipment descriptions that found no item: {unused}")
    return out
