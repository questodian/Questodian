"""The SRD 5.1's spells, magic items and monsters as they read in the official PDF (a Markdown
conversion by srd_pdf.py, read with srd_markdown.py).

Used by build_srd.py, which keeps 5e-database's numbers (a spell's level and classes, a monster's
AC and hit points) and takes each entry's text from here: 5e-database's text strays from the
SRD's in places (its Magic Mouth is a paraphrase).
"""

from __future__ import annotations

import re

from srd_markdown import blocks, depth, mend_page_breaks, norm, part, plain, sections, shift
from srd_2024_text import DURATION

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
    two levels up; the artifacts too."""
    found = _texts(lines, "## Magic Items A-Z", 4) | _texts(lines, "## Artifacts", 4)
    return {key: (name, "\n\n".join(shift(b, -2) for b in bl)) for key, (name, bl) in found.items()}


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
