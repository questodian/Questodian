"""The SRD 5.2.1's entries, read from its text: spells, monsters, magic items, classes, species,
backgrounds, feats, conditions and equipment, from a Markdown conversion of the official PDF (srd_pdf.py,
read with srd_markdown.py).

Used by build_srd_2024.py. Each builder returns entries in the format of build_srd.entry; `ids`
maps a lower-case name to the entry id an earlier build gave it, so links and encounters that
point at an entry keep working.
"""

from __future__ import annotations

import re
from pathlib import Path

from build_srd import entry
from srd_markdown import (blocks, depth, entry_id, labelled, labelled_items, norm, part, plain, pounds, sections,
                          shift, slug, table_rows, tidy)

ABILITY_NAMES = {"strength": "str", "dexterity": "dex", "constitution": "con",
                 "intelligence": "int", "wisdom": "wis", "charisma": "cha"}
SIZES = ("Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan")



def abilities(text: str) -> list[str]:
    return [ABILITY_NAMES[w.lower()] for w in re.findall(r"\b(" + "|".join(ABILITY_NAMES) + r")\b", text, re.I)]


# --------------------------------------------------------------------------- monsters


STAT_LABELS = ("AC", "HP", "Speed", "Initiative", "Skills", "Vulnerabilities", "Resistances",
               "Immunities", "Gear", "Senses", "Languages", "CR")


def _number(s: str) -> int:
    return int(s.replace("−", "-").replace("–", "-").replace(",", ""))


def _cr_value(label: str):
    if "/" in label:
        a, b = label.split("/")
        return int(a) / int(b)
    return int(label) if label.isdigit() else 0


def stat_block(name: str, lines: list[str], heading: str = "###") -> tuple[str, dict]:
    """A stat block's Markdown body and the numbers the app uses (AC, HP, initiative, CR...).
    `heading` is the level of its Traits, Actions... headings."""
    try:
        return _stat_block(lines, heading)
    except (ValueError, AttributeError, KeyError, IndexError) as e:
        raise ValueError(f"stat block {name}: {e!r}") from e


def _stat_block(lines: list[str], heading: str) -> tuple[str, dict]:
    bl = blocks(lines)
    kind = plain(bl[0])
    # The top: everything before the first trait or action.
    n = next((i for i, b in enumerate(bl) if i and (b.startswith("#") or b.startswith("**_"))), len(bl))
    top = " ".join(bl[1:n])
    values: dict[str, str] = {}
    for label, value in re.findall(r"\*\*(" + "|".join(STAT_LABELS) + r")\*\*\s*((?:(?!\*\*)[^|])*)", top):
        values.setdefault(label, re.sub(r"\s+", " ", value).strip())
    flat = re.sub(r"[*|]", " ", top)
    # (Young White Dragon's Int save is printed "2", for "−2".)
    scores = {}
    for ab, score, m, save in re.findall(r"\b(str|dex|con|int|wis|cha)\s+(\d+)\s+([+−–-]\d+)\s+([+−–-]?\d+)", flat, re.I):
        scores[ab.lower()] = (int(score), m.replace("-", "−"), save.replace("-", "−"))
    if len(scores) != 6 or not {"AC", "HP", "CR"} <= values.keys():
        raise ValueError(f"couldn't read {sorted({'AC', 'HP', 'CR'} - values.keys())} {sorted(scores)}")

    # "Large Aberration, Lawful Evil"; "Medium or Small Humanoid (Wizard), Neutral"
    head, _, alignment = kind.rpartition(", ")
    words = head.split()
    k = 0
    while k < len(words) and (words[k] in SIZES or words[k] in ("or", "Smaller")):
        k += 1
    size = " ".join(words[:k])
    type_name = " ".join(words[k:])
    type_key = re.sub(r"\s*\(.*?\)", "", type_name).lower()

    # "10 (XP 5,900, or 7,200 in lair; PB +4)"; one has "3 (700 XP; PB +2)"
    cr = re.match(r"(\S+)\s*\((?:XP ([\d,]+)|([\d,]+) XP)(?:,? or ([\d,]+) in lair)?", values["CR"])
    cr_label = cr.group(1)
    xp = _number(cr.group(2) or cr.group(3))
    hp = re.match(r"(\d+)\s*(?:\((\d+d\d+(?:\s*[+−–-]\s*\d+)?)\))?", values["HP"])
    init = re.match(r"([+−–-]\d+)", values.get("Initiative", ""))
    init_bonus = _number(init.group(1)) if init else (scores["dex"][0] - 10) // 2

    out = [f"*{kind}*", ""]
    line = f"**AC** {values['AC']}"
    if "Initiative" in values:
        line += f" · **Initiative** {values['Initiative']}"
    line += f" · **HP** {values['HP']}"
    if "Speed" in values:
        line += f" · **Speed** {values['Speed']}"
    out += [line, "", "| | Score | Mod | Save |", "|---|:---:|:---:|:---:|"]
    for ab in ("str", "dex", "con", "int", "wis", "cha"):
        score, m, save = scores[ab]
        out.append(f"| **{ab.upper()}** | {score} | {m} | {save} |")
    out.append("")
    rest = [lab for lab in STAT_LABELS[4:] if lab in values]
    out += [f"**{lab}** {values[lab]}" + ("  " if i < len(rest) - 1 else "") for i, lab in enumerate(rest)]
    body = "\n".join(out)
    parts = [body]
    for b in bl[n:]:
        parts.append(f"{heading} {b.lstrip('#').strip()}" if b.startswith("#") else b)
    data = {
        "cr": _cr_value(cr_label), "cr_label": cr_label, "xp": xp,
        **({"xp_in_lair": _number(cr.group(4))} if cr.group(4) else {}),
        "type": type_key, "size": size,
        "ac": _number(re.match(r"\d+", values["AC"]).group()),
        "hp": int(hp.group(1)) if hp else 0, "hp_roll": re.sub(r"[−–]", "-", hp.group(2) or "") if hp else "",
        "init_bonus": init_bonus,
        "abilities": {ab: scores[ab][0] for ab in ("str", "dex", "con", "int", "wis", "cha")},
    }
    return tidy(parts), data


def monster_entry(name: str, lines: list[str], ids: dict[str, str]) -> dict:
    body, data = stat_block(name, lines)
    size = data["size"]
    summary = f"CR {data['cr_label']} {size.lower()} {data['type']}"
    return entry("monsters", entry_id(name, ids).split("/")[-1], name, body, summary,
                 [data["type"], size, f"CR {data['cr_label']}"], data)


def build_monsters(lines: list[str], ids: dict[str, str]) -> list[dict]:
    out = []
    for chapter in ("# Monsters A–Z", "# Animals"):
        for name, body in sections(part(lines, chapter), 3):
            out.append(monster_entry(name, body, ids))
    return out


def embedded_stat_blocks(bl: list[str]) -> tuple[list[str], list[tuple[str, list[str]]]]:
    """A spell's or item's own text, and the stat blocks printed with it ("### Animated Object")."""
    k = next((i for i, b in enumerate(bl) if depth(b) == 3), len(bl))
    found = sections("\n\n".join(bl[k:]).splitlines(), 3)
    return bl[:k], found


# --------------------------------------------------------------------------- spells


SPELL_TYPE = re.compile(r"^_(?:Level (\d) (\w+)|(\w+) Cantrip) \((.+)\)_$")
SPELL_LABELS = ("Casting Time", "Range", "Components", "Duration")
DURATION = re.compile(r"^((?:Concentration,? )?(?:[Uu]p to )?(?:\d+ (?:rounds?|minutes?|hours?|days?)|Instantaneous"
                      r"|Until dispelled(?: or triggered)?|Special))\s*(.*)$", re.S)


def build_spells(lines: list[str], ids: dict[str, str], monster_ids: dict[str, str]) -> tuple[list[dict], list[dict]]:
    """Spells, and the creatures some of them make (whose stat blocks are printed with them)."""
    spells, creatures = [], []
    for name, body in sections(part(lines, "## Spell Descriptions"), 5, within=2):
        bl = blocks(body)
        m = SPELL_TYPE.match(bl[0])
        if not m:
            raise ValueError(f"spell {name}: no level and school line: {bl[0][:80]}")
        level = int(m.group(1) or 0)
        school = m.group(2) or m.group(3)
        classes = [c.strip() for c in m.group(4).split(",")]
        head, k = [], 1
        while k < len(bl):
            head.append(bl[k])
            k += 1
            if "**Duration:**" in head[-1]:
                break
        # (Barkskin's says "Component:")
        fields = labelled(" ".join(head).replace("**Component:**", "**Components:**"), SPELL_LABELS)
        if set(fields) != set(SPELL_LABELS):
            raise ValueError(f"spell {name}: header {fields}")
        # The body's first line can run on from the Duration line (it isn't indented).
        m = DURATION.match(fields["Duration"])
        if not m:
            raise ValueError(f"spell {name}: duration {fields['Duration'][:60]}")
        fields["Duration"] = m.group(1)
        rest = ([m.group(2)] if m.group(2) else []) + bl[k:]
        own, blocks_ = embedded_stat_blocks(rest)
        parts = [f"*{plain(bl[0])}*",
                 "  \n".join(f"**{lab}:** {fields[lab]}" for lab in SPELL_LABELS), *own]
        for cname, clines in blocks_:
            text, data = stat_block(cname, clines, "#####")
            parts += [f"#### {cname}", text]
            creatures.append(monster_entry(cname, clines, monster_ids))
        casting = fields["Casting Time"]
        ritual = bool(re.search(r"\bor Ritual\b", casting))
        duration = fields["Duration"]
        concentration = duration.startswith("Concentration")
        components = re.findall(r"\b[VSM]\b", fields["Components"].split("(")[0])
        summary = f"{school} cantrip" if level == 0 else f"Level {level} {school.lower()}"
        spells.append(entry(
            "spells", entry_id(name, ids).split("/")[-1], name, tidy(parts), summary,
            [school, *classes, "ritual" if ritual else "", "concentration" if concentration else ""],
            {
                "level": level, "school": school, "classes": classes, "ritual": ritual,
                "concentration": concentration,
                "casting_time": plain(re.sub(r"\s+or Ritual\b", "", casting)),
                "range": plain(fields["Range"]),
                "duration": plain(re.sub(r"^Concentration,?\s*(?=[Uu]p to|\d)", "", duration)),  # (",": one misprint lacks it)
                "components": components,
            },
        ))
    return spells, creatures


# --------------------------------------------------------------------------- magic items


RARITIES = ("Common", "Uncommon", "Rare", "Very Rare", "Legendary", "Artifact")


def build_magic_items(lines: list[str], ids: dict[str, str], monster_ids: dict[str, str]) -> tuple[list[dict], list[dict]]:
    items, creatures = [], []
    for name, body in sections(part(lines, "## Magic Items A–Z"), 5, within=2):
        bl = blocks(body)
        kind = plain(bl[0])
        if not bl[0].startswith("_"):
            raise ValueError(f"magic item {name}: no type line: {bl[0][:80]}")
        attunement = "Requires Attunement" in kind
        base = re.sub(r"\s*\(Requires Attunement[^)]*\)", "", kind)
        category = re.split(r"[ ,(]", base.replace("Wondrous Item", "Wondrous_Item"), maxsplit=1)[0].replace("_", " ")
        # The rarity follows the category and its parenthesis: "Armor (Any Medium or Heavy), Uncommon"
        found = [r for r in RARITIES if re.search(rf"(?<!Very ){r}\b" if r == "Rare" else rf"\b{r}\b", base)]
        rarity = found[0] if len(found) == 1 else "Varies"
        own, blocks_ = embedded_stat_blocks(bl[1:])
        parts = [f"*{kind}*", *own]
        for cname, clines in blocks_:
            text, _ = stat_block(cname, clines, "#####")
            parts += [f"#### {cname}", text]
            creatures.append(monster_entry(cname, clines, monster_ids))
        items.append(entry(
            "magic-items", entry_id(name, ids).split("/")[-1], name, tidy(parts), kind,
            [rarity, category, "attunement" if attunement else ""],
            {"rarity": rarity, "attunement": attunement},
        ))
    return items, creatures


# --------------------------------------------------------------------------- classes


FEATURES_TABLE = re.compile(r"^\| \*\*Level\*\* \| \*\*Proficiency Bonus\*\* \|")


def _slots(table: list[list[str]], warlock: bool) -> dict[str, list[int]]:
    """Spell slots by class level, from the class's features table: columns 1 to 9, or the
    Warlock's Spell Slots and Slot Level."""
    head = [plain(h) for h in table[0]]

    def num(cell: str) -> int:
        cell = plain(cell)
        return int(cell) if cell.isdigit() else 0

    out = {}
    for row in table[1:]:
        if not plain(row[0]).isdigit():
            continue
        slots = [0] * 9
        if warlock:
            count = num(row[head.index("Spell Slots")])
            at = num(row[head.index("Slot Level")])
            if count and at:
                slots[at - 1] = count
        else:
            for lv in range(1, 10):
                if str(lv) in head:
                    slots[lv - 1] = num(row[head.index(str(lv))])
        if any(slots):
            out[plain(row[0])] = slots
    return out


def build_classes(lines: list[str], ids: dict[str, str]) -> list[dict]:
    out = []
    for name, body in sections(part(lines, "# Classes"), 2):
        bl = blocks(body)
        core = next(i for i, b in enumerate(bl) if b.startswith(f"###### Core {name} Traits"))
        traits = {plain(r[0]): r[1] for r in table_rows(bl[core + 1])}
        features = next(i for i, b in enumerate(bl) if FEATURES_TABLE.match(b))
        table = bl[features]
        caption = features - 1 if bl[features - 1].startswith("###### ") else None
        rest = [b for i, b in enumerate(bl) if i not in (core, core + 1, features, caption)]
        parts = ["  \n".join(f"**{k}:** {v}" for k, v in traits.items())]
        for b in rest:
            parts.append(shift(b, -1).replace(" …", ""))  # "Becoming a Barbarian …"
            if re.match(rf"^#### {name} Class Features", b):
                parts.append(table)  # the table where its heading is, not where the page put it
        text = tidy(parts)
        hit_die = int(re.search(r"\d+", traits["Hit Point Die"]).group())
        saves = abilities(traits["Saving Throw Proficiencies"])
        cast = re.search(r"(\w+) is (?:your|the) spellcasting ability for your \w+ spells", text)
        subclasses = [re.sub(rf"^{name} Subclass:\s*", "", plain(b[5:])) for b in rest
                      if re.match(rf"^#### {name} Subclass:", b)]
        out.append(entry(
            "classes", entry_id(name, ids).split("/")[-1], name, text,
            f"d{hit_die} hit die · saves {', '.join(s.upper() for s in saves)}", [name],
            {
                "hit_die": hit_die, "saves": saves,
                "spellcasting_ability": ABILITY_NAMES[cast.group(1).lower()] if cast else None,
                "spell_slots": _slots(table_rows(table), name == "Warlock"),
                "subclasses": subclasses,
            },
        ))
    return out


# --------------------------------------------------------------------------- origins and feats


def build_species(lines: list[str], ids: dict[str, str]) -> list[dict]:
    out = []
    for name, body in sections(part(lines, "#### Species Descriptions"), 5):
        bl = blocks(body)
        head = []
        while bl and bl[0].startswith("**") and not bl[0].startswith("**_"):
            head.append(bl.pop(0))
        fields = labelled(" ".join(head), ("Creature Type", "Size", "Speed"))
        size = re.sub(r"\s*\([^)]*\)|,\s*chosen.*$", "", fields["Size"]).strip()
        speed = int(re.search(r"\d+", fields["Speed"]).group())
        # The choices a trait offers ("Elven Lineage: Drow"): the first column of the table it
        # refers to, or the options in bold that follow it.
        options, trait, table_trait = [], "", ""
        for b in bl:
            m = re.match(r"^\*\*_(.+?)\._\*\*", b)
            if m:
                trait = m.group(1)
                if "table" in b:
                    table_trait = trait
            elif b.startswith("|"):
                options += [f"{table_trait or trait}: {plain(r[0])}" for r in table_rows(b)[1:]]
            elif re.match(r"^\*\*[^_*]", b):
                label = re.match(r"^\*\*(.+?)\.?\*\*", b).group(1)
                options.append(f"{trait}: {re.sub(r'\s*\(.*?\)', '', label).rstrip('.')}")
        parts = ["  \n".join(f"**{k}:** {v}" for k, v in fields.items()), *(shift(b, -1) for b in bl)]
        out.append(entry(
            "species", entry_id(name, ids).split("/")[-1], name, tidy(parts), f"{size} · {speed} ft.", [size],
            {"speed": speed, "size": size, "subraces": options},
        ))
    return out


def build_backgrounds(lines: list[str], ids: dict[str, str]) -> list[dict]:
    out = []
    labels = ("Ability Scores", "Feat", "Skill Proficiencies", "Tool Proficiency", "Equipment")
    for name, body in sections(part(lines, "#### Background Descriptions"), 5):
        bl = blocks(body)
        fields = labelled(" ".join(bl), labels)
        abil = abilities(fields["Ability Scores"])
        feat_text = re.sub(r"\s*\(see “Feats”\)", "", fields["Feat"])
        feat = re.sub(r"\s*\(.*\)$", "", feat_text)
        skills = [s.strip() for s in re.split(r",\s*|\s+and\s+", fields["Skill Proficiencies"]) if s.strip()]
        text = "  \n".join(f"**{k}:** {fields[k] if k != 'Feat' else feat_text}" for k in labels if k in fields)
        out.append(entry(
            "backgrounds", entry_id(name, ids).split("/")[-1], name, text, f"{feat_text} · {', '.join(skills)}",
            [a.upper() for a in abil], {"abilities": abil, "feat": feat, "skills": skills},
        ))
    return out


def build_feats(lines: list[str], ids: dict[str, str]) -> list[dict]:
    out = []
    for name, body in sections(part(lines, "## Feat Descriptions"), 5):
        bl = blocks(body)
        kind = plain(bl[0])
        m = re.match(r"^(.+?) Feat\b", kind)
        if not m:
            raise ValueError(f"feat {name}: no category line: {bl[0][:80]}")
        out.append(entry(
            "feats", entry_id(name, ids).split("/")[-1], name, tidy([f"*{kind}*", *bl[1:]]),
            f"{m.group(1)} Feat", [m.group(1)], {"type": slug(m.group(1))},
        ))
    return out


def build_conditions(lines: list[str], ids: dict[str, str]) -> list[dict]:
    """The conditions, from their Rules Glossary entries ("Blinded [Condition]")."""
    out = []
    for title, body in sections(part(lines, "# Rules Glossary"), 5):
        m = re.match(r"^(.+?) \[Condition\]$", title)
        if m:
            out.append(entry("conditions", entry_id(m.group(1), ids).split("/")[-1], m.group(1), tidy(blocks(body))))
    return out


# --------------------------------------------------------------------------- equipment




def _table(lines: list[str], caption: str) -> list[list[str]]:
    """The rows of the table under a caption ("###### Weapons"), its header first."""
    i = lines.index(caption)
    block = next(b for b in blocks(lines[i + 1:]) if b.startswith("|"))
    return table_rows(block)


def _equipment(name: str, category: str, ids: dict[str, str], fields: list[tuple[str, str]], text: str = "",
               summary: str = "", tags=(), **data) -> dict:
    """An equipment entry: its category, labelled lines (Cost, Weight...) and description."""
    lines = [f"*{category}*", ""] + [f"**{k}:** {v}  " for k, v in fields if v]
    body = "\n".join(lines).rstrip() + (f"\n\n{text}" if text else "")
    cost = dict(fields).get("Cost", "—")
    return entry("equipment", entry_id(name, ids).split("/")[-1], name, body, summary or cost, [category, *tags],
                 {"category": category, "weight": pounds(dict(fields).get("Weight", "")), "cost": cost, **data})


def _gear_texts(lines: list[str]) -> dict[str, tuple[str, str, str]]:
    """Each item described under a heading with its price ("##### Rope (1 GP)"), by name in lower
    case: its name, price and text."""
    out = {}
    for heading in ("## Tools", "## Adventuring Gear"):
        for title, body in sections(part(lines, heading), 5):
            m = re.match(r"^(.+?) \((.+)\)$", title)
            if m:
                bl = blocks(body)
                if "###### Adventuring Gear" in bl:  # (the PDF prints the whole table inside Ammunition)
                    i = bl.index("###### Adventuring Gear")
                    del bl[i:i + 2]
                out[norm(m.group(1))] = (m.group(1), m.group(2), tidy(bl))
    return out


def _tool_fields(text: str) -> tuple[list[tuple[str, str]], str]:
    """A tool's box ("| **Ability:** Wisdom **Utilize:** ... | **Weight:** 2 lb. |") and what
    ran on past it, as labelled lines, and the text after them."""
    bl = blocks(text.splitlines())
    cells = [c for row in table_rows(bl[0]) for c in row if c] if bl and bl[0].startswith("|") else []
    rest = bl[1:] if cells else bl
    main, weight = (cells[0], " ".join(cells[1:])) if cells else ("", "")
    while rest and (re.match(r"^[a-z]", rest[0]) or rest[0].startswith("**Craft:**")):
        main += " " + rest.pop(0)  # (a box's last line printed below it: "cimer (25 GP, 10 lb.)...")
    box = re.sub(r"([a-z])- ([a-z])", r"\1\2", f"{main} {weight}")  # ("alco- hol", "dul- cimer")
    fields = [(k, v.strip()) for k, v in re.findall(r"\*\*(\w+):\*\*\s*(.*?)(?=\s*\*\*\w+:\*\*|$)", box)]
    return fields, tidy(rest)


def _title(name: str) -> str:
    """A name from a table's sentence case ("Sprig of mistletoe") in the title case the other
    items' names have."""
    small = {"a", "an", "and", "of", "or", "per", "the"}
    return " ".join(w if i and w in small else w[:1].upper() + w[1:] for i, w in enumerate(name.split(" ")))


def build_equipment(lines: list[str], ids: dict[str, str]) -> list[dict]:
    """The Equipment chapter's items: weapons and armor from their tables, tools from their
    descriptions, adventuring gear from its table and descriptions, ammunition, spellcasting
    focuses, mounts and vehicles from theirs."""
    chapter = part(lines, "# Equipment")
    texts = _gear_texts(chapter)
    out = []

    category = ""
    for row in _table(chapter, "###### Weapons")[1:]:
        if row[0].startswith("_"):
            category = plain(row[0])
            continue
        name, dice, kind = re.match(r"^(.+?) (\d+d\d+|\d+) (\w+)$", row[0]).groups()
        props, mastery, weight, cost = row[1:]
        out.append(_equipment(name, category, ids, [("Cost", cost), ("Weight", weight), ("Damage", f"{dice} {kind}"),
                                                     ("Properties", props), ("Mastery", mastery)],
                              summary=f"{dice} {kind} · {cost}", tags=[mastery], damage=dice, mastery=mastery))

    for row in _table(chapter, "###### Armor")[1:]:
        if row[0].startswith("_"):
            category, don = re.match(r"^(.+?) \((.+)\)$", plain(row[0])).groups()
            continue
        name, ac = re.match(r"^(.+?) ([+\d].*)$", row[0]).groups()
        strength, stealth, weight, cost = row[1:]
        out.append(_equipment(name, category, ids, [("Cost", cost), ("Weight", weight), ("Armor Class", ac),
                                                     ("Strength", strength), ("Stealth", stealth), ("Don and doff", don)],
                              summary=f"AC {ac} · {cost}"))

    # Tools: each Artisan's Tool, and each variant of a Gaming Set or Musical Instrument.
    for group, members in (("Artisan’s Tools", "#### Artisan’s Tools"), ("Other Tools", "#### Other Tools")):
        for title, body in sections(part(chapter, members), 5):
            name, cost = re.match(r"^(.+?) \((.+)\)$", title).groups()
            fields, text = _tool_fields("\n".join(body))
            fields = [("Cost", cost)] + fields
            out.append(_equipment(name, group, ids, fields, text))
            variants = dict(fields).get("Variants")
            if variants:
                kind = {"Gaming Set": "Gaming Sets", "Musical Instrument": "Musical Instruments"}[name]
                for v, price in re.findall(r"([\w’' -]+?) \(([^)]+)\)(?:,|$)", variants):
                    vcost, _, vweight = price.partition(", ")
                    vname = _title(re.sub(r"-(\w)", lambda c: "-" + c.group(1).upper(), v.strip()))  # ("Three-Dragon Ante")
                    vfields = [("Cost", vcost), ("Weight", vweight or "—")]
                    vfields += [(k, x) for k, x in fields if k in ("Ability", "Utilize")]
                    out.append(_equipment(vname, kind, ids, vfields, text))  # (the description of the kind, if any)

    # Adventuring gear: its table, with each item's description (a pack's contents, a focus's
    # forms...). Ammunition and the focuses are tables of their own.
    tables = {caption: _table(chapter, f"###### {caption}") for caption in
              ("Adventuring Gear", "Ammunition", "Arcane Focuses", "Druidic Focuses", "Holy Symbols")}
    parts = {"Ammunition": ("Ammunition", "Ammunition"), "Arcane Focus": ("Arcane Focuses", "Arcane Focuses"),
             "Druidic Focus": ("Druidic Focuses", "Druidic Focuses"), "Holy Symbol": ("Holy Symbols", "Holy Symbols")}
    for name, weight, cost in tables["Adventuring Gear"][1:]:
        name = plain(name)
        scroll = re.match(r"^Spell Scroll \((Cantrip|Level 1)\)$", name)
        if scroll:
            name = f"Spell Scroll, {scroll.group(1)}"  # (one description for both)
        _, price, text = texts.get(norm(name.split(",")[0] if scroll else name), (name, cost, ""))
        if name in parts:
            caption, kind = parts[name]
            header = tables[caption][0]
            for row in tables[caption][1:]:
                values = dict(zip((plain(h) for h in header), row))
                full = row[0]
                base = re.sub(r"\s*\(.*\)$", "", full)
                note = re.search(r"\((.+)\)$", full)
                vfields = [("Cost", values["Cost"]), ("Weight", values["Weight"])]
                vfields += [(k, values[k]) for k in ("Amount", "Storage") if k in values]
                vtext = (note.group(1)[:1].upper() + note.group(1)[1:] + ".\n\n" if note else "") + text
                out.append(_equipment(_title(base), kind, ids, vfields, vtext.strip()))
        else:
            out.append(_equipment(name, "Adventuring Gear", ids, [("Cost", cost), ("Weight", weight)], text))

    # Mounts, tack and vehicles: their tables only.
    for row in _table(chapter, "###### Mounts and Other Animals")[1:]:
        out.append(_equipment(_title(row[0]), "Mounts and Other Animals", ids,
                              [("Cost", row[2]), ("Carrying Capacity", row[1])]))
    sub = ""
    for row in _table(chapter, "###### Tack, Harness, and Drawn Vehicles")[1:]:
        if row[0].startswith("_"):
            sub = plain(row[0])
            continue
        name = f"{sub}, {row[0]}" if sub and row[0] in ("Exotic", "Military", "Riding") else _title(row[0])
        out.append(_equipment(name, "Tack, Harness, and Drawn Vehicles", ids, [("Cost", row[2]), ("Weight", row[1])]))
    header = [plain(h) for h in _table(chapter, "###### Airborne and Waterborne Vehicles")[0]]
    for row in _table(chapter, "###### Airborne and Waterborne Vehicles")[1:]:
        values = dict(zip(header, row))
        fields = [("Cost", values["Cost"])] + [(k, values[k]) for k in header[1:-1]]
        out.append(_equipment(row[0], "Airborne and Waterborne Vehicles", ids, fields))
    return out


# --------------------------------------------------------------------------- short lists


def _named(category: str, name: str, ids: dict[str, str], body: str, summary: str = "", tags=(), **data) -> dict:
    return entry(category, entry_id(name, ids).split("/")[-1], name, body, summary, list(tags), data)


def build_lists(lines: list[str], ids: dict[str, dict[str, str]]) -> list[dict]:
    """The abilities, skills, damage types, schools of magic, alignments, languages, poisons,
    weapon properties and weapon masteries, from the tables and sections that list them."""
    play, creation = part(lines, "# Playing the Game"), part(lines, "# Character Creation")
    equipment = part(lines, "# Equipment")
    out = []
    for name, measures in _table(play, "###### Ability Descriptions")[1:]:
        out.append(_named("abilities", name, ids["abilities"], measures, name[:3].upper()))
    for name, ability, uses in _table(play, "###### Skills")[1:]:
        short = ABILITY_NAMES[ability.lower()]
        out.append(_named("skills", name, ids["skills"], uses, short.upper(), [short.upper()], ability=short))
    for name, examples in _table(part(lines, "# Rules Glossary"), "###### Damage Types")[1:]:
        out.append(_named("damage-types", name, ids["damage-types"], examples))
    for name, effects in _table(part(lines, "# Spells"), "###### Schools of Magic")[1:]:
        out.append(_named("magic-schools", name, ids["magic-schools"], effects))

    nine = part(creation, "##### The Nine Alignments")
    for label, text in labelled_items(blocks(nine)):
        name, short = re.match(r"^(.+) \((\w+)\)$", label).groups()
        out.append(_named("alignments", name, ids["alignments"], text, short))
    out.append(_named("alignments", "Unaligned", ids["alignments"], tidy(blocks(part(nine, "###### Unaligned Creatures")))))

    languages = part(creation, "##### Choose Languages")
    notes = {norm(m.group(1)): m.group(0)[1:] for b in blocks(languages) for m in [re.match(r"^\*(\w+) includes .*", b)] if m}
    for caption, kind in (("###### Standard Languages", "Standard language"), ("###### Rare Languages", "Rare language")):
        rows = _table(languages, caption)[1:]
        cells = [r[-1] for r in rows] if kind.startswith("Standard") else [c for r in rows for c in r]
        for cell in filter(None, cells):
            name = cell.rstrip("*")
            out.append(_named("languages", name, ids["languages"], tidy([f"*{kind}*", notes.get(norm(name), "")]), kind))

    for title, body in sections(part(part(lines, "# Gameplay Toolbox"), "#### Sample Poisons"), 5):
        name, price = re.match(r"^(.+?) \((.+)\)$", title).groups()
        bl = blocks(body)
        kind = re.match(r"^_(\w+) Poison_$", bl[0]).group(1)
        out.append(_named("poisons", name, ids["poisons"], tidy(bl), f"{kind} · {price}", [kind]))

    for heading, category in (("#### Properties", "weapon-properties"), ("#### Mastery Properties", "weapon-mastery")):
        for name, body in sections(part(equipment, heading), 5):
            prose = [b for b in blocks(body) if not b.startswith(("#", "|"))]  # (not the Weapons table after)
            out.append(_named(category, name, ids[category], tidy(prose)))
    return out
