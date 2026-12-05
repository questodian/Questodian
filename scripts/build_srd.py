"""Build the bundled SRD 5.1 (D&D 2014 rules) reference data.

Usage:
    python3 scripts/build_srd.py path/to/SRD_CC_v5.1.pdf

Needs pdfminer.six (pip install pdfminer.six) to read the PDF. A Markdown conversion saved by
srd_pdf.py can be given instead of the PDF.

Everything comes from the official SRD 5.1 PDF: srd_pdf.py turns it into Markdown, and
srd_markdown.py and srd_2014_text.py read the entries from that, with the numbers the app uses (a
monster's AC, a spell's range, a class's spell slots) read from the same text. Each entry keeps
the id the data file it replaces gave it (srd_markdown.keep_ids).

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


# Where the sections of a chapter belong to a part the SRD 5.1 names without a heading ("how far you
# can move when traveling ("Adventuring") and fighting ("Combat")"), each run's first section and
# its part; the sections after the spells (Traps to Poisons) belong to no chapter.
PARTS = {"time": "Adventuring", "the-order-of-combat": "Combat", "traps": ""}


def build_rules(lines):
    """The rules chapters' sections, each an entry, and the Half-Dragon Template (among the
    monsters, which are entries of their own)."""
    from srd_2014_text import section_text
    from srd_markdown import rules_entries

    out = rules_entries(lines, CHAPTERS, prefix=False, heading=True, summaries=PARTS)
    text = section_text(lines, "### Half-Dragon Template", -1, until=5)
    out.append(entry("rules", "half-dragon-template", "Half-Dragon Template",
                     f"## Half-Dragon Template\n\n{text}", "Monsters", ["Monsters"]))
    return out


# Ids an earlier build gave to entries the SRD 5.1 doesn't have, and the entry each now leads to:
# 5e-database's (whose ids the first builds used) for a lycanthrope or vampire in each of its forms
# ("Werewolf, Wolf Form"), the four swarms of insects, the diseased giant rat, barding of each
# armor, the mule (the SRD's "Donkey or mule"), the items it made of a pack's contents, and a
# "Monk" weapon property (the Monk's own weapons).
def old_entries(ids: dict[str, dict[str, str]]) -> dict[str, str]:
    from srd_markdown import entry_id

    out = {}
    for name, index in ids["monsters"].items():
        form = re.match(r"^(.+), [\w ]+ form$", name)
        if form:
            out[f"monsters/{index}"] = f"monsters/{entry_id(form.group(1), ids['monsters'])}"
    for index in ("swarm-of-beetles", "swarm-of-centipedes", "swarm-of-spiders", "swarm-of-wasps"):
        out[f"monsters/{index}"] = "monsters/swarm-of-insects"
    out["monsters/giant-rat-diseased"] = "monsters/giant-rat"
    for name, index in ids["equipment"].items():
        if name.startswith("barding: "):
            out[f"equipment/{index}"] = "equipment/barding"
    pack = {p: f"equipment/{entry_id(p, ids['equipment'])}" for p in ("burglar’s pack", "priest’s pack", "scholar’s pack")}
    out |= {"equipment/mule": f"equipment/{entry_id('donkey', ids['equipment'])}",
            "equipment/string-10-feet": pack["burglar’s pack"],
            **{f"equipment/{i}": pack["priest’s pack"] for i in ("alms-box", "block-of-incense", "censer", "vestments")},
            **{f"equipment/{i}": pack["scholar’s pack"] for i in ("little-bag-of-sand", "small-knife")},
            "weapon-properties/monk": "classes/monk"}
    return out


def main(argv):
    if len(argv) != 2:
        print(__doc__)
        return 2
    import srd_2014_text as srd_text  # (they use entry(), from here)
    from srd_markdown import keep_ids, keep_names, previous_ids, srd_lines

    lines = srd_lines(Path(argv[1]), "5.1")
    ids, _ = previous_ids(OUT)
    entries = []
    entries += build_rules(lines)
    entries += build_sections("5.1", heading=True)
    entries += srd_text.build_conditions(lines, ids["conditions"])
    entries += srd_text.build_abilities(lines, ids)
    entries += srd_text.build_classes(lines, ids["classes"])
    entries += srd_text.build_races(lines, ids["races"])
    entries += srd_text.build_backgrounds(lines, ids["backgrounds"])
    entries += srd_text.build_feats(lines, ids["feats"])
    entries += srd_text.build_spells(lines, ids["spells"])
    entries += srd_text.build_monsters(lines, ids["monsters"])
    entries += srd_text.build_equipment(lines, ids["equipment"])
    entries += srd_text.build_magic_items(lines, ids["magic-items"])
    entries += srd_text.build_lists(lines, ids)
    aliases = keep_ids(OUT, entries, {**RULE_ALIASES, **old_entries(ids)})
    keep_names(OUT, entries, aliases)
    payload = {
        "meta": {
            "title": "System Reference Document 5.1",
            "license": "CC-BY-4.0",
            "attribution": ATTRIBUTION,
            "source": "Converted from the SRD 5.1 by scripts/build_srd.py",
        },
        "aliases": aliases,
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


# Rules entries an earlier build had that are now part of a larger one.
RULE_ALIASES = {"rules/standard-exchange-rates": "rules/equipment"}


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
