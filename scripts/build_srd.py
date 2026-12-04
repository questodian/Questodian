"""Build the bundled SRD 5.1 (D&D 2014 rules) reference data.

Usage:
    git clone --depth 1 https://github.com/5e-bits/5e-database.git
    python3 scripts/build_srd.py path/to/5e-database path/to/SRD-OGL_V5.1.pdf

Needs pdfminer.six (pip install pdfminer.six) to read the PDF. A Markdown conversion saved by
srd_pdf.py can be given instead of the PDF.

The text comes from the official SRD 5.1 PDF (srd_pdf.py turns it into Markdown; srd_markdown.py
and srd_2014_text.py read it): the rules chapters, classes, races, the background and feat,
spells, magic items and monsters, with the numbers the app uses read from that text (a monster's
AC, a spell's range). Spells' classes, the classes' and races' numbers (hit die, spell slots,
speed), equipment, conditions and the short lists (skills, languages, damage types...) come from
5e-bits/5e-database (src/2014/en), whose entry ids are kept.

Writes data/srd.json.gz: a flat list of searchable entries, each with a Markdown body plus a
small structured ``data`` dict for the features that need numbers (initiative tracker, spell
filters, inventory), and ``aliases``, ids of earlier builds that now find another entry.
"""

from __future__ import annotations

import gzip
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
OUT = Path(__file__).resolve().parent.parent / "data" / "srd.json.gz"

ATTRIBUTION = (
    "This work includes material taken from the System Reference Document 5.1 "
    '("SRD 5.1") by Wizards of the Coast LLC and available at '
    "https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is "
    "licensed under the Creative Commons Attribution 4.0 International License "
    "available at https://creativecommons.org/licenses/by/4.0/legalcode."
)


def paras(desc) -> str:
    if desc is None:
        return ""
    if isinstance(desc, str):
        return desc.strip()
    return "\n\n".join(str(p).strip() for p in desc)


def names(refs) -> str:
    return ", ".join(r["name"] for r in refs or [])


def entry(category, index, name, body, summary="", tags=(), data=None):
    return {
        "id": f"{category}/{index}",
        "category": category,
        "name": name,
        "summary": summary,
        "tags": [t for t in tags if t],
        "body": body.strip(),
        "data": data or {},
    }


SECTIONS = Path(__file__).resolve().parent / "srd_sections"


def build_sections(edition: str, slug_prefix: str = "", heading: bool = False):
    """Rules sections transcribed from the SRD PDF (srd_sections/README.md), for `edition`
    ("5.1" or "5.2.1"). `heading` puts the name at the top of the body, as the 2014 entries have."""
    out = []
    for path in sorted(SECTIONS.glob(f"{edition}-*.md")):
        head, body = path.read_text(encoding="utf-8").split("\n\n", 1)
        meta = dict(line.split(": ", 1) for line in head.splitlines())
        slug = re.sub(r"[^a-z0-9]+", "-", f"{slug_prefix} {meta['name']}".lower()).strip("-")
        text = f"## {meta['name']}\n\n{body}" if heading else body
        out.append(entry("rules", slug, meta["name"], text, meta["chapter"], [meta["chapter"]]))
    return out


def load(src: Path, name: str):
    return json.loads((src / f"5e-SRD-{name}.json").read_text(encoding="utf-8"))


# The rules chapters (srd_markdown.rules_entries), read from the SRD 5.1 PDF: the heading level
# each entry starts at, and the sections left out because they're entries of their own (races,
# classes, spells, monsters...). Multiclassing is transcribed from the PDF (srd_sections/).
CHAPTERS = {
    "Races": {"until": "##"},
    "Beyond 1st Level": {"whole": ("Multiclassing",), "skip": ("Acolyte",)},
    "Equipment": {},
    "Feats": {"level": "#", "skip": ("Grappler",)},
    "Using Ability Scores": {},
    "Spellcasting": {"skip": ("Spell Descriptions",)},
    "Magic Items": {"skip": ("Magic Items A-Z",)},
    "Monsters": {"whole": (r"Monsters \(\w\)",)},
    "Appendix PH-A: Conditions": {"until": "####", "name": "Conditions", "summary": "Appendix"},
    "Appendix PH-B: Fantasy-Historical Pantheons": {"level": "#", "name": "Fantasy-Historical Pantheons",
                                                     "summary": "Appendix"},
    "Appendix PH-C: The Planes of Existence": {"level": "#", "name": "The Planes of Existence",
                                               "summary": "Appendix"},
    "Appendix MM-A: Miscellaneous Creatures": {"until": "#####", "name": "Miscellaneous Creatures",
                                               "summary": "Appendix"},
    "Appendix MM-B: Nonplayer Characters": {"until": "#####", "name": "Nonplayer Characters",
                                            "summary": "Appendix"},
}


def build_rules(src, lines):
    """The rules chapters' sections, each an entry. Where 5e-database had one, its id and part
    of the book ("Combat", "Adventuring") are kept."""
    from srd_markdown import rules_entries
    summaries = {}
    for rule in load(src, "Rules"):
        for sub in rule.get("subsections", []):
            summaries[sub["index"]] = rule["name"]
    out = rules_entries(lines, CHAPTERS, prefix=False, heading=True, summaries=summaries)
    # (among the monsters, which are entries of their own)
    text = section_text(lines, "### Half-Dragon Template", -1, until=5)
    out.append(entry("rules", "half-dragon-template", "Half-Dragon Template",
                     f"## Half-Dragon Template\n\n{text}", "Monsters", ["Monsters"]))
    return out


def build_simple(src, file, category, summary_fn=None):
    out = []
    for item in load(src, file):
        body = paras(item.get("desc"))
        summary = summary_fn(item) if summary_fn else ""
        out.append(entry(category, item["index"], item.get("full_name") or item["name"], body, summary))
    return out


def build_skills(src):
    out = []
    for s in load(src, "Skills"):
        ability = s["ability_score"]["name"]
        out.append(
            entry("skills", s["index"], s["name"], paras(s["desc"]), ability, [ability], {"ability": ability.lower()})
        )
    return out


def build_languages(src):
    out = []
    for lang in load(src, "Languages"):
        body = (
            f"**Type:** {lang.get('type', '')}\n\n"
            f"**Typical speakers:** {', '.join(lang.get('typical_speakers', []))}\n\n"
            f"**Script:** {lang.get('script') or '—'}"
        )
        if lang.get("desc"):
            body += "\n\n" + paras(lang["desc"])
        out.append(entry("languages", lang["index"], lang["name"], body, lang.get("type", "")))
    return out


def build_spells(src, texts):
    """The spells: their text and numbers from the SRD, their classes from 5e-database (the SRD
    lists them by class, not with each spell)."""
    from srd_2014_text import spell_numbers

    out = []
    for s in load(src, "Spells"):
        text = pdf_text(texts, s["name"])
        data = spell_numbers(text)
        head = re.match(r"^_(.+?)_", text).group(1)
        classes = [c["name"] for c in s.get("classes", [])]
        out.append(
            entry(
                "spells",
                s["index"],
                s["name"],
                text + f"\n\n**Classes:** {', '.join(classes)}",
                head,
                [data["school"], *classes, "ritual" if data["ritual"] else "",
                 "concentration" if data["concentration"] else ""],
                {"level": data.pop("level"), "school": data.pop("school"), "classes": classes, **data},
            )
        )
    return out


def build_monsters(src, texts):
    """The monsters: their stat blocks and numbers from the SRD. 5e-database has a lycanthrope or
    a vampire in each of its forms ("Werewolf, Wolf Form"), which keep their ids, with its stat
    block and the AC of that form."""
    from srd_2014_text import monster_numbers

    out = []
    for m in load(src, "Monsters"):
        text = pdf_text(texts, m["name"], MONSTER_TEXT)
        data = monster_numbers(text)
        if re.search(r", [\w ]+ form$", m["name"], re.I) and m.get("armor_class"):
            data["ac"] = m["armor_class"][0]["value"]
        cr = data["cr_label"]
        out.append(
            entry(
                "monsters",
                m["index"],
                m["name"],
                text,
                f"CR {cr} {data['size'].lower()} {data['type']}",
                [data["type"], data["size"], f"CR {cr}"],
                data,
            )
        )
    return out


def _labelled_lines(block: str) -> str:
    """A paragraph of bold labels ("**Hit Dice:** 1d8 per warlock level **Hit Points at 1st
    Level:** ...") as one line each."""
    return "  \n".join(p.strip() for p in re.split(r" (?=\*\*[^*]+:\*\*)", block))


def class_text(lines: list[str], name: str) -> str:
    """A class's section of the SRD 5.1 text, its headings a level down (the class's own is the
    entry's name). Its table goes under its caption ("The Warlock"), and the labelled lines of
    Hit Points and Proficiencies one to a line."""
    from srd_markdown import blocks, mend_page_breaks, part, shift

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


def build_classes(src, lines):
    """The classes: the text from the SRD, the numbers the app uses (hit die, saves, spell
    slots...) from 5e-database."""
    levels = defaultdict(list)
    for lv in load(src, "Levels"):
        if "subclass" not in lv:
            levels[lv["class"]["index"]].append(lv)
    subclasses = defaultdict(list)
    for sc in load(src, "Subclasses"):
        subclasses[sc["class"]["index"]].append(sc)

    out = []
    for c in load(src, "Classes"):
        idx = c["index"]
        saves = [s["name"] for s in c.get("saving_throws", [])]
        slots = {}
        for lv in sorted(levels[idx], key=lambda lv: lv["level"]):
            sp = lv.get("spellcasting")
            if sp:
                slots[lv["level"]] = [sp.get(f"spell_slots_level_{i}", 0) for i in range(1, 10)]
        out.append(
            entry(
                "classes",
                idx,
                c["name"],
                class_text(lines, c["name"]),
                f"d{c['hit_die']} hit die · saves {', '.join(saves)}",
                [c["name"]],
                {
                    "hit_die": c["hit_die"],
                    "saves": [s.lower() for s in saves],
                    "spellcasting_ability": (c.get("spellcasting") or {}).get("spellcasting_ability", {}).get("index"),
                    "spell_slots": slots,
                    "subclasses": [sc["name"] for sc in subclasses.get(idx, [])],
                },
            )
        )
    return out


def build_races(src, lines):
    """The races: the text from the SRD, the numbers the app uses (speed, size) from
    5e-database."""
    from srd_markdown import mend_page_breaks, part

    races = part(lines, "# Races")
    subraces = defaultdict(list)
    for sr in load(src, "Subraces"):
        subraces[sr["race"]["index"]].append(sr)
    out = []
    for r in load(src, "Races"):
        bonuses = ", ".join(f"{b['ability_score']['name']} +{b['bonus']}" for b in r.get("ability_bonuses", []))
        text = "\n".join(mend_page_breaks(part(races, f"## {r['name']}"))).strip()
        out.append(
            entry(
                "races",
                r["index"],
                r["name"],
                text,
                f"{r['size']} · {r['speed']} ft. · {bonuses}",
                [r["size"]],
                {"speed": r["speed"], "size": r["size"], "subraces": [s["name"] for s in subraces.get(r["index"], [])]},
            )
        )
    return out


def section_text(lines: list[str], heading: str, by: int = 0, until: int = 0) -> str:
    """The text under a heading of the SRD 5.1 text ("### Acolyte"), its headings moved `by`
    levels; up to the first heading at level `until`, if given (a stat block)."""
    from srd_markdown import blocks, depth, mend_page_breaks, part, shift

    body = part(lines, heading)
    if until:
        body = body[:next((i for i, l in enumerate(body) if depth(l) == until), len(body))]
    bl = blocks(mend_page_breaks(body))
    return "\n\n".join(_labelled_lines(b) if re.match(r"^\*\*[^*_]+:\*\*", b) else shift(b, by) for b in bl)


def build_backgrounds(src, lines):
    """The SRD's one background (Acolyte), from its text."""
    return [entry("backgrounds", b["index"], b["name"], section_text(lines, f"### {b['name']}", -1))
            for b in load(src, "Backgrounds")]


def build_feats(src, lines):
    """The SRD's one feat (Grappler), from its text; its summary the prerequisite in short."""
    out = []
    for f in load(src, "Feats"):
        pre = ", ".join(
            f"{p['ability_score']['name']} {p['minimum_score']}+" for p in f.get("prerequisites", []) if "ability_score" in p
        )
        out.append(entry("feats", f["index"], f["name"], section_text(lines, f"### {f['name']}"), pre))
    return out


def build_equipment(src):
    out = []
    for e in load(src, "Equipment"):
        cat = e["equipment_category"]["name"]
        cost = f"{e['cost']['quantity']} {e['cost']['unit']}" if e.get("cost") else "—"
        lines = [f"*{e.get('category_range') or (e.get('armor_category', '') + ' Armor' if e.get('armor_category') else cat)}*", ""]
        lines.append(f"**Cost:** {cost}  ")
        if e.get("weight") is not None:
            lines.append(f"**Weight:** {e['weight']} lb.  ")
        summary = cost
        if e.get("damage"):
            dmg = f"{e['damage']['damage_dice']} {e['damage']['damage_type']['name'].lower()}"
            lines.append(f"**Damage:** {dmg}  ")
            summary = f"{dmg} · {cost}"
        if e.get("two_handed_damage"):
            lines.append(f"**Two-Handed Damage:** {e['two_handed_damage']['damage_dice']}  ")
        if e.get("range") and e.get("weapon_range") == "Ranged":
            r = e["range"]
            lines.append(f"**Range:** {r.get('normal')}/{r.get('long')} ft.  ")
        if e.get("throw_range"):
            lines.append(f"**Thrown Range:** {e['throw_range']['normal']}/{e['throw_range']['long']} ft.  ")
        if e.get("properties"):
            lines.append(f"**Properties:** {names(e['properties'])}  ")
        if e.get("armor_class"):
            ac = e["armor_class"]
            txt = f"{ac['base']}"
            if ac.get("dex_bonus"):
                txt += " + Dex modifier" + (f" (max {ac['max_bonus']})" if ac.get("max_bonus") else "")
            if e["index"] == "shield":
                txt = f"+{ac['base']}"
            lines.append(f"**Armor Class:** {txt}  ")
            summary = f"AC {txt} · {cost}"
            if e.get("str_minimum"):
                lines.append(f"**Strength:** {e['str_minimum']}  ")
            if e.get("stealth_disadvantage"):
                lines.append("**Stealth:** Disadvantage  ")
        if e.get("speed"):
            lines.append(f"**Speed:** {e['speed']['quantity']} {e['speed']['unit']}  ")
        if e.get("contents"):
            lines.append("\n**Contents:** " + ", ".join(f"{c['quantity']}× {c['item']['name']}" for c in e["contents"]))
        if e.get("desc"):
            lines.append("\n" + paras(e["desc"]))
        if e.get("special"):
            lines.append("\n" + paras(e["special"]))
        out.append(
            entry(
                "equipment",
                e["index"],
                e["name"],
                "\n".join(lines),
                summary,
                [cat, e.get("weapon_category", ""), e.get("armor_category", "")],
                {"category": cat, "weight": e.get("weight"), "cost": cost, "damage": (e.get("damage") or {}).get("damage_dice")},
            )
        )
    return out


def build_magic_items(src, texts):
    """The magic items: their text from the SRD, their rarity from 5e-database (a variant, "Gray
    Bag of Tricks", is part of its item). An item 5e-database lacks ("Shield, +1, +2, or +3")
    takes its rarity from its text."""
    out, seen = [], set()
    for m in load(src, "Magic-Items"):
        if m.get("variant"):
            continue
        name = ITEM_TEXT.get(norm(m["name"]), norm(m["name"]))
        seen.add(name)
        head = (m.get("desc") or [""])[0]
        rarity = m["rarity"]["name"]
        out.append(
            entry(
                "magic-items",
                m["index"],
                m["name"],
                pdf_text(texts, m["name"], ITEM_TEXT),
                head,
                [rarity, m["equipment_category"]["name"], "attunement" if "attunement" in head else ""],
                {"rarity": rarity},
            )
        )
    for key, (name, body) in texts.items():
        if key in seen:
            continue
        head = re.match(r"^_(.+?)_", body).group(1)
        kind = head.split(",")[0].split(" (")[0]
        rarities = re.findall(r"\b(common|uncommon|rare|very rare|legendary|artifact)\b", head.lower())
        rarity = rarities[0].title() if len(set(rarities)) == 1 else "Varies"
        out.append(entry("magic-items", re.sub(r"[^a-z0-9]+", "-", re.sub(r",\s*\+1.*$", "", key)).strip("-"),
                         name, body, head, [rarity, kind, "attunement" if "attunement" in head else ""],
                         {"rarity": rarity}))
    return out


# 5e-database's names for entries the SRD names otherwise, or prints as one.
ITEM_TEXT = {"glamoured studded leather armor": "glamoured studded leather"}
MONSTER_TEXT = {"drow": "elf, drow", "deep gnome (svirfneblin)": "gnome, deep (svirfneblin)",
                "giant rat (diseased)": "giant rat", "swarm of beetles": "swarm of insects",
                "swarm of centipedes": "swarm of insects", "swarm of spiders": "swarm of insects",
                "swarm of wasps": "swarm of insects"}


def norm(name: str) -> str:
    return re.sub(r"\s+", " ", name.replace("’", "'").lower()).strip()


def pdf_text(texts: dict[str, tuple[str, str]], name: str, renamed: dict[str, str] = {}) -> str:
    """An entry's text from the SRD, by its 5e-database name (a lycanthrope's or a vampire's
    form, "Werewolf, Wolf Form", has its creature's)."""
    key = norm(name)
    key = renamed.get(key) or (key if key in texts else re.sub(r", [\w ]+ form$", "", key))
    if key not in texts:
        raise SystemExit(f"not in the SRD text: {name}")
    return texts[key][1]


# Rules entries 5e-database had that are now part of a larger one.
RULE_ALIASES = {"rules/standard-exchange-rates": "rules/equipment"}


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    import srd_2014_text as srd_text  # (they use entry(), from here)
    from srd_markdown import srd_lines

    src = Path(argv[1]) / "src" / "2014" / "en"
    lines = srd_lines(Path(argv[2]), "5.1")
    entries = []
    entries += build_rules(src, lines)
    entries += build_sections("5.1", heading=True)
    entries += build_simple(src, "Conditions", "conditions")
    entries += build_simple(src, "Ability-Scores", "abilities", lambda a: a["name"])
    entries += build_skills(src)
    entries += build_classes(src, lines)
    entries += build_races(src, lines)
    entries += build_backgrounds(src, lines)
    entries += build_feats(src, lines)
    entries += build_spells(src, srd_text.spell_texts(lines))
    entries += build_monsters(src, srd_text.monster_texts(lines))
    entries += build_equipment(src)
    entries += build_magic_items(src, srd_text.item_texts(lines))
    entries += build_simple(src, "Weapon-Properties", "weapon-properties")
    entries += build_simple(src, "Damage-Types", "damage-types")
    entries += build_simple(src, "Magic-Schools", "magic-schools")
    entries += build_simple(src, "Alignments", "alignments", lambda a: a["abbreviation"])
    entries += build_languages(src)
    ids = [e["id"] for e in entries]
    dupes = {i for i in ids if ids.count(i) > 1}
    if dupes:
        raise SystemExit(f"duplicate ids: {sorted(dupes)[:10]}")
    have = set(ids)
    lost = sorted(f"rules/{s['index']}" for s in load(src, "Rule-Sections")
                  if f"rules/{s['index']}" not in have and f"rules/{s['index']}" not in RULE_ALIASES)
    if lost:
        raise SystemExit(f"rules that would lose their id: {lost}")
    payload = {
        "meta": {
            "title": "System Reference Document 5.1",
            "license": "CC-BY-4.0",
            "attribution": ATTRIBUTION,
            "source": "Converted from the SRD 5.1 and https://github.com/5e-bits/5e-database (MIT) by scripts/build_srd.py",
        },
        "aliases": RULE_ALIASES,
        "entries": entries,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    OUT.write_bytes(gzip.compress(raw, compresslevel=9, mtime=0))
    counts = defaultdict(int)
    for e in entries:
        counts[e["category"]] += 1
    print(f"wrote {OUT} ({len(entries)} entries, {OUT.stat().st_size // 1024} KiB)")
    for k, v in counts.items():
        print(f"  {k}: {v}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
