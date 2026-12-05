"""Build the bundled SRD 5.2.1 (D&D 2024 rules) reference data.

Usage:
    python3 scripts/build_srd_2024.py path/to/SRD_CC_v5.2.1.pdf

Needs pdfminer.six (pip install pdfminer.six) to read the PDF. A Markdown conversion saved by
srd_pdf.py can be given instead of the PDF.

Everything comes from the official SRD 5.2.1 PDF: srd_pdf.py turns it into Markdown, and
srd_markdown.py and srd_2024_text.py read the entries from that. Each entry keeps the id the
data file it replaces gave it (srd_markdown.keep_ids).

Writes data/srd-2024.json.gz in the same format as build_srd.py.
"""

from __future__ import annotations

import gzip
import json
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_srd import build_sections  # noqa: E402
import srd_2024_text as srd_text  # noqa: E402
from srd_markdown import keep_ids, keep_names, previous_ids, rules_entries, srd_lines  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "data" / "srd-2024.json.gz"

ATTRIBUTION = (
    "This work includes material from the System Reference Document 5.2.1 "
    '("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. '
    "The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International "
    "License, available at https://creativecommons.org/licenses/by/4.0/legalcode."
)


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


def main(argv):
    if len(argv) != 2:
        print(__doc__)
        return 2
    lines = srd_lines(Path(argv[1]), "5.2.1")
    ids, _ = previous_ids(OUT)
    monsters = srd_text.build_monsters(lines, ids["monsters"])
    spells, summoned = srd_text.build_spells(lines, ids["spells"], ids["monsters"])
    items, item_creatures = srd_text.build_magic_items(lines, ids["magic-items"], ids["monsters"])
    entries = []
    entries += rules_entries(lines, CHAPTERS, prefix=True, heading=False)
    entries += build_sections("5.2.1", slug_prefix="Character Creation")
    entries += srd_text.build_conditions(lines, ids["conditions"])
    entries += srd_text.build_classes(lines, ids["classes"])
    entries += srd_text.build_species(lines, ids["species"])
    entries += srd_text.build_backgrounds(lines, ids["backgrounds"])
    entries += srd_text.build_feats(lines, ids["feats"])
    entries += spells
    entries += monsters + summoned + item_creatures
    entries += srd_text.build_equipment(lines, ids["equipment"])
    entries += items
    entries += srd_text.build_lists(lines, ids)
    aliases = keep_ids(OUT, entries, {})
    keep_names(OUT, entries, aliases)
    payload = {
        "meta": {
            "title": "System Reference Document 5.2.1",
            "edition": "2024",
            "license": "CC-BY-4.0",
            "attribution": ATTRIBUTION,
            "source": "Converted from the SRD 5.2.1 by scripts/build_srd_2024.py",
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
