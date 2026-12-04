"""Build the bundled SRD 5.2.1 (D&D 2024 rules) reference data.

Usage:
    git clone --depth 1 https://github.com/5e-bits/5e-database.git
    python3 scripts/build_srd_2024.py path/to/5e-database path/to/SRD_CC_v5.2.1.pdf

Needs pdfminer.six (pip install pdfminer.six) to read the PDF. A Markdown conversion saved by
srd_pdf.py can be given instead of the PDF.

The text comes from the official SRD 5.2.1 PDF (srd_pdf.py turns it into Markdown;
srd_2024_text.py reads the entries from that): the rules chapters, classes, species, backgrounds,
feats, spells, magic items, monsters and conditions. Equipment and the short lists (skills,
languages, damage types...) come from 5e-bits/5e-database (src/2024/en), whose entry ids the
PDF's entries keep where the names match.

Writes data/srd-2024.json.gz in the same format as build_srd.py.
"""

from __future__ import annotations

import gzip
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_srd import build_sections, entry, names  # noqa: E402
import srd_2024_text as srd_text  # noqa: E402
from srd_markdown import norm, rules_entries, srd_lines  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "data" / "srd-2024.json.gz"

ATTRIBUTION = (
    "This work includes material from the System Reference Document 5.2.1 "
    '("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. '
    "The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International "
    "License, available at https://creativecommons.org/licenses/by/4.0/legalcode."
)


def text(desc) -> str:
    """5e-bits 2024 uses `description` strings with "\\n  " paragraph breaks."""
    if desc is None:
        return ""
    if isinstance(desc, list):
        desc = "\n".join(desc)
    return re.sub(r"\n\s*", "\n\n", str(desc).strip())


def load(src: Path, name: str):
    return json.loads((src / f"5e-SRD-{name}.json").read_text(encoding="utf-8"))


# --------------------------------------------------------------------------- simple lists


def build_simple(src, file, category, summary_fn=None, name_fn=None):
    out = []
    for item in load(src, file):
        body = text(item.get("description") or item.get("desc"))
        name = name_fn(item) if name_fn else item.get("full_name") or item["name"]
        out.append(entry(category, item["index"], name, body, summary_fn(item) if summary_fn else ""))
    return out


def build_skills(src):
    out = []
    for s in load(src, "Skills"):
        ability = s["ability_score"]["name"]
        out.append(entry("skills", s["index"], s["name"], text(s.get("description")), ability, [ability],
                         {"ability": ability.lower()}))
    return out


def build_languages(src):
    out = []
    for lang in load(src, "Languages"):
        kind = "Rare language" if lang.get("is_rare") else "Standard language"
        body = f"*{kind}*" + (f"\n\n{lang['note']}" if lang.get("note") else "")
        out.append(entry("languages", lang["index"], lang["name"], body, kind))
    return out


# --------------------------------------------------------------------------- equipment


def build_equipment(src):
    out = []
    for e in load(src, "Equipment"):
        cats = [c["name"] for c in e.get("equipment_categories", [])]
        cat = cats[0] if cats else "Equipment"
        cost = f"{e['cost']['quantity']} {e['cost']['unit'].upper()}" if e.get("cost") else "—"
        lines = [f"*{cat}*", "", f"**Cost:** {cost}  "]
        if e.get("weight") is not None:
            lines.append(f"**Weight:** {e['weight']} lb.  ")
        summary = cost
        if e.get("damage"):
            dmg = f"{e['damage']['damage_dice']} {e['damage']['damage_type']['name']}"
            lines.append(f"**Damage:** {dmg}  ")
            summary = f"{dmg} · {cost}"
        if e.get("two_handed_damage"):
            lines.append(f"**Versatile:** {e['two_handed_damage']['damage_dice']}  ")
        if e.get("range", {}).get("long"):
            lines.append(f"**Range:** {e['range']['normal']}/{e['range']['long']} ft.  ")
        if e.get("throw_range"):
            lines.append(f"**Thrown:** {e['throw_range']['normal']}/{e['throw_range']['long']} ft.  ")
        if e.get("properties"):
            lines.append(f"**Properties:** {names(e['properties'])}  ")
        if e.get("mastery"):
            lines.append(f"**Mastery:** {e['mastery']['name']}  ")
        if e.get("armor_class"):
            ac = e["armor_class"]
            txt = f"+{ac['base']}" if e["index"] == "shield" else f"{ac['base']}"
            if ac.get("dex_bonus") and e["index"] != "shield":
                txt += " + Dex modifier" + (f" (max {ac['max_bonus']})" if ac.get("max_bonus") else "")
            lines.append(f"**Armor Class:** {txt}  ")
            summary = f"AC {txt} · {cost}"
            if e.get("str_minimum"):
                lines.append(f"**Strength:** {e['str_minimum']}  ")
            if e.get("stealth_disadvantage"):
                lines.append("**Stealth:** Disadvantage  ")
            if e.get("don_time"):
                lines.append(f"**Don/Doff:** {e['don_time']} / {e.get('doff_time', '')}  ")
        if e.get("contents"):
            lines.append("\n**Contents:** " + ", ".join(
                f"{c.get('quantity', 1)}× {(c.get('item') or {}).get('name', '')}" for c in e["contents"]))
        if e.get("description"):
            lines.append("\n" + text(e["description"]))
        out.append(
            entry("equipment", e["index"], e["name"], "\n".join(lines), summary,
                  [cat, *(e.get("mastery") or {}).get("name", "").split()],
                  {"category": cat, "weight": e.get("weight"), "cost": cost,
                   "damage": (e.get("damage") or {}).get("damage_dice"), "mastery": (e.get("mastery") or {}).get("name")})
        )
    return out


# --------------------------------------------------------------------------- rules prose

# The chapters taken whole (srd_markdown.rules_entries): the heading level each entry starts at,
# and the sections left out because they're entries of their own (spells, magic items,
# backgrounds...). Multiclassing is transcribed from the PDF (srd_sections/).
CHAPTERS = {
    "Playing the Game": {},
    "Character Creation": {"whole": ("Multiclassing",)},
    "Character Origins": {"skip": ("Background Descriptions", "Species Descriptions")},
    "Feats": {"skip": ("Origin Feats", "General Feats", "Fighting Style Feats", "Epic Boon Feats")},
    "Equipment": {},
    "Spells": {"skip": ("Spell Descriptions",)},
    "Rules Glossary": {"level": "#####"},
    "Gameplay Toolbox": {},
    "Magic Items": {"skip": ("Magic Items A–Z",)},
    "Monsters": {},
}


# --------------------------------------------------------------------------- main


def known_ids(src: Path, file: str) -> dict[str, str]:
    """5e-database's ids by name, for the entries read from the PDF to keep."""
    return {norm(item["name"]): item["index"] for item in load(src, file)}


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    src = Path(argv[1]) / "src" / "2024" / "en"
    lines = srd_lines(Path(argv[2]), "5.2.1")
    monster_ids = known_ids(src, "Monsters")
    monsters = srd_text.build_monsters(lines, monster_ids)
    spells, summoned = srd_text.build_spells(lines, known_ids(src, "Spells"), monster_ids)
    items, item_creatures = srd_text.build_magic_items(lines, known_ids(src, "Magic-Items"), monster_ids)
    entries = []
    entries += rules_entries(lines, CHAPTERS, prefix=True, heading=False)
    entries += build_sections("5.2.1", slug_prefix="Character Creation")
    entries += srd_text.build_conditions(lines, known_ids(src, "Conditions"))
    entries += build_simple(src, "Ability-Scores", "abilities", lambda a: a["name"], lambda a: a["full_name"])
    entries += build_skills(src)
    entries += srd_text.build_classes(lines, known_ids(src, "Classes"))
    entries += srd_text.build_species(lines, known_ids(src, "Species"))
    entries += srd_text.build_backgrounds(lines, known_ids(src, "Backgrounds"))
    entries += srd_text.build_feats(lines, known_ids(src, "Feats"))
    entries += spells
    entries += monsters + summoned + item_creatures
    entries += build_equipment(src)
    entries += items
    entries += build_simple(src, "Weapon-Mastery-Properties", "weapon-mastery")
    entries += build_simple(src, "Weapon-Properties", "weapon-properties")
    entries += build_simple(src, "Damage-Types", "damage-types")
    entries += build_simple(src, "Magic-Schools", "magic-schools")
    entries += build_simple(src, "Alignments", "alignments", lambda a: a["abbreviation"])
    entries += build_simple(src, "Poisons", "poisons", lambda p: f"{p['type'].title()} · {p['cost']} GP")
    entries += build_languages(src)
    ids = [e["id"] for e in entries]
    dupes = {i for i in ids if ids.count(i) > 1}
    if dupes:
        raise SystemExit(f"duplicate ids: {sorted(dupes)[:10]}")
    # 5e-database has a stat block for each of a lycanthrope's or a vampire's forms ("werewolf-
    # wolf"); the SRD has one with all of them. Old ids still find it.
    have = set(ids)
    aliases = {f"monsters/{index}": f"monsters/{index.rsplit('-', 1)[0]}" for index in monster_ids.values()
               if f"monsters/{index}" not in have and f"monsters/{index.rsplit('-', 1)[0]}" in have}
    aliases["rules/gameplay-toolbox-magical-contagions"] = "rules/gameplay-toolbox-curses-and-magical-contagions"
    lost = sorted(f"monsters/{i}" for i in monster_ids.values() if f"monsters/{i}" not in have and f"monsters/{i}" not in aliases)
    if lost:
        raise SystemExit(f"monsters that would lose their id: {lost}")
    payload = {
        "meta": {
            "title": "System Reference Document 5.2.1",
            "edition": "2024",
            "license": "CC-BY-4.0",
            "attribution": ATTRIBUTION,
            "source": "Converted from the SRD 5.2.1 and https://github.com/5e-bits/5e-database (MIT) by scripts/build_srd_2024.py",
        },
        "aliases": aliases,
        "entries": entries,
    }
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
