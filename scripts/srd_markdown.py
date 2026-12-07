"""Reading the SRDs' text: the Markdown srd_pdf.py makes from the official PDFs, split into
sections, paragraphs and tables, and the rules chapters made into entries.

Used by build_srd.py (SRD 5.1) and build_srd_2024.py (SRD 5.2.1, with srd_2024_text.py).
"""

from __future__ import annotations

import gzip
import json
import re
from collections import defaultdict
from pathlib import Path

from build_srd import entry


# Misprints in the PDFs, corrected, each by the SRD's own rule:
# - SRD 5.1's Grappled condition hyphenates "thunderwave" mid-line, which every other mention,
#   and the spell, spells whole.
# - SRD 5.2.1 gives the Archmage, CR 12, 8,000 XP; its Experience Points by Challenge Rating
#   table, and every other CR 12 stat block, give 8,400.
# - SRD 5.2.1 says an Initiative score is 10 plus the Initiative modifier (plus 5 with Advantage on
#   Initiative), but prints the Gray Ooze's −2 as −2 (13); D&D Beyond's Monster Manual gives −2 (8).
#   The Invisible Stalker's +7 (22) is right: it's always Invisible, which gives that Advantage.
# - SRD 5.2.1's spell lists leave out Phantasmal Force (Bard, Sorcerer, Wizard) and, for the
#   Sorcerer, Mind Spike, which the spells' own descriptions give those classes. D&D Beyond's
#   2024 rules list both spells for those classes too (in their descriptions, and Phantasmal
#   Force for the Bard and Sorcerer and Mind Spike for the Sorcerer in its spell lists).
MISPRINTS = {
    "5.1": [("_thunder-wave_", "_thunderwave_")],
    "5.2.1": [("**CR** 12 (XP 8,000; PB +4)", "**CR** 12 (XP 8,400; PB +4)"),
              ("**Initiative** −2 (13)", "**Initiative** −2 (8)"),
              ("| _Mirror Image_ | Illusion | — |\n| _See Invisibility_ | Divination | — |",
               "| _Mirror Image_ | Illusion | — |\n| _Phantasmal Force_ | Illusion | C |\n| _See Invisibility_ | Divination | — |"),
              ("| _Magic Weapon_ | Transmutation | — |\n| _Mirror Image_ | Illusion | — |\n| _Misty Step_ | Conjuration | — |\n| _Scorching Ray_ |",
               "| _Magic Weapon_ | Transmutation | — |\n| _Mind Spike_ | Divination | C |\n| _Mirror Image_ | Illusion | — |\n"
               "| _Misty Step_ | Conjuration | — |\n| _Phantasmal Force_ | Illusion | C |\n| _Scorching Ray_ |"),
              ("| _Misty Step_ | Conjuration | — |\n| _Ray of Enfeeblement_ | Necromancy | C |\n| _Rope Trick_ |",
               "| _Misty Step_ | Conjuration | — |\n| _Phantasmal Force_ | Illusion | C |\n| _Ray of Enfeeblement_ | Necromancy | C |\n"
               "| _Rope Trick_ |")],
}

# Wizards' text, standardised where it varies without meaning anything (each rule says how many
# times it applies, and the build stops if that changes):
# - apostrophes, curly as the SRDs mostly have them ("it's" in a few 5.1 paragraphs);
# - "Concentration, up to", with the comma every other spell has, and a number as a numeral;
# - the CR line's XP before its number ("CR 3 (XP 700; …)"), as all but four 5.2.1 stat blocks;
# - "Templar:" in italics, as the other purposes in its table.
STANDARD = {
    "5.1": [(r"(?<=[A-Za-z])'(?=[A-Za-z])", "’", 23),
            (r"Concentration up to", "Concentration, up to", 1),
            (r"Concentration, up to one minute", "Concentration, up to 1 minute", 1),
            (r"\| 5 \| Templar: ", "| 5 | _Templar:_ ", 1)],
    "5.2.1": [(r"Concentration up to", "Concentration, up to", 1),
              (r"(\*\*CR\*\* \S+) \(([\d,]+) XP;", r"\1 (XP \2;", 4)],
}


# Where the PDF's typesetting misleads the converter, put right by hand (each checked against the
# PDF's own characters and fonts):
# - a letter of a word set in the wrong font, in a run of italics ("s" roman in "suggestion",
#   "t" italic in "blast"), set as the same words are everywhere else;
# - a space glyph printed over a drop letter ("D etermine");
# - the Travel Pace tables, whose header spans three columns ("Distance Traveled per . . .",
#   over Minute, Hour and Day) and, in SRD 5.1, whose cells are two lines ("400" over "feet");
# - tables over a column or page break, their rows split or run together (Bag of Beans, Hat of
#   Many Spells, Wand of Wonder, Prismatic Wall, the Musical Instrument, Special Purpose), or a
#   list in two columns read across (Food, Drink, and Lodging) or wrapped in them (Abbreviations);
# - words broken at a line's end inside italics ("_Suc-_ _cessful Save:_") or at a slash.
_PACE = ("| **Pace** | **Distance Traveled per Minute** | **per Hour** | **per Day** |")
TYPESETTING = {
    "5.1": [
        ("_Prerequisite:_ eldritch blas_t cantrip_", "_Prerequisite:_ eldritch blast _cantrip_"),
        ("H_it:_ 10 (2d6 + 3) piercing damage plus 7 (2d6) poison", "_Hit:_ 10 (2d6 + 3) piercing damage plus 7 (2d6) poison"),
        ("_major image_, s_uggestion_", "_major image_, _suggestion_"),
        ("""| **Pace** | **Distance Traveled per . . . Minute Hour Day** | **Effect** |
|---|---|---|
| Fast | 400 4 30 feet miles miles | −5 penalty to passive Wisdom (Perception) scores |
| Normal | 300 3 24 feet miles miles | — |
| Slow | 200 2 18 feet miles miles | Able to use stealth |""", _PACE + """ **Effect** |
|---|---|---|---|---|
| Fast | 400 feet | 4 miles | 30 miles | −5 penalty to passive Wisdom (Perception) scores |
| Normal | 300 feet | 3 miles | 24 miles | — |
| Slow | 200 feet | 2 miles | 18 miles | Able to use stealth |"""),
        ("""| **Purpose** |
|---|
| _Aligned:_ The item seeks to defeat or destroy those of a diametrically opposed alignment. (Such an item is never neutral.) |
| _Bane:_ The item seeks to defeat or destroy creatures of a particular kind, such as fiends, shapechangers, trolls, or wizards. _Protector:_ The item seeks to defend a particular race or kind of creature, such as elves or druids. _Crusader:_ The item seeks to defeat, weaken, or destroy the servants of a particular deity. Templar: The item seeks to defend the servants and interests of a particular deity. _Destroyer:_ The item craves destruction and goads its user to fight arbitrarily. _Glory Seeker:_ The item seeks renown as the greatest |

**d10**

| 3 |  |
|---|---|
| 4 |  |
| 5 |  |
| 6 |  |
| 7 | magic item in the world, by establishing its user as a famous or notorious figure. |
| 8 | _Lore Seeker:_ The item craves knowledge or is determined to solve a mystery, learn a secret, or unravel a cryptic prophecy. |
| 9 | _Destiny Seeker:_ The item is convinced that it and its wielder have key roles to play in future events. |
| 10 | _Creator Seeker:_ The item seeks its creator and wants to understand why it was created. |

1

2""", """| **d10** | **Purpose** |
|---|---|
| 1 | _Aligned:_ The item seeks to defeat or destroy those of a diametrically opposed alignment. (Such an item is never neutral.) |
| 2 | _Bane:_ The item seeks to defeat or destroy creatures of a particular kind, such as fiends, shapechangers, trolls, or wizards. |
| 3 | _Protector:_ The item seeks to defend a particular race or kind of creature, such as elves or druids. |
| 4 | _Crusader:_ The item seeks to defeat, weaken, or destroy the servants of a particular deity. |
| 5 | Templar: The item seeks to defend the servants and interests of a particular deity. |
| 6 | _Destroyer:_ The item craves destruction and goads its user to fight arbitrarily. |
| 7 | _Glory Seeker:_ The item seeks renown as the greatest magic item in the world, by establishing its user as a famous or notorious figure. |
| 8 | _Lore Seeker:_ The item craves knowledge or is determined to solve a mystery, learn a secret, or unravel a cryptic prophecy. |
| 9 | _Destiny Seeker:_ The item is convinced that it and its wielder have key roles to play in future events. |
| 10 | _Creator Seeker:_ The item seeks its creator and wants to understand why it was created. |"""),
    ],
    "5.2.1": [
        ("_Cure Wound_s,", "_Cure Wounds_,"),
        ("**2: D etermine Origin.**", "**2: Determine Origin.**"),
        ("| **Pace** | **Distance Tr Minute** | **aveled Per … Hour** | **Day** |", _PACE.replace("per", "Per")),
        ('**1d100 Effect**\n\n| 01 | 5d4 toadstools', '| **1d100** | **Effect** |\n|---|---|\n| 01 | 5d4 toadstools'),
        ('Hit Points for 1 hour. |\n|---|---|\n\n02–10 A geyser', 'Hit Points for 1 hour. |\n| 02–10 | A geyser'),
        ("""for 1d4 minutes.

| **1d100** | **Effect** |
|---|---|
| 11–20 |""", """for 1d4 minutes. |
| 11–20 |"""),
        ('**1d100 Effect** 01–50 You cast', '| **1d100** | **Effect** |\n|---|---|\n| 01–50 | You cast'),
        ('on a **5**, _Gust of_\n\n| 51–55 | _Wind_; on a **6**,', 'on a **5**, _Gust of Wind_; on a **6**,'),
        ('_Stinking Cloud_. You have the Stunned condition until the end of your next turn, believing something awesome just happened. |\n|---|---|\n', '_Stinking Cloud_. |\n| 51–55 | You have the Stunned condition until the end of your next turn, believing something awesome just happened. |\n'),
        ("""on a **4**, a **Mule**. |

| **1d100** | **Effect** |
|---|---|
| 86–90 |""", """on a **4**, a **Mule**. |
| 86–90 |"""),
        ('a **Rhinoceros** appears; |\n\non a **2,** an **Elephant** appears; and on a **3–4,** a **Rat** appears. 61–64 Grass covers', 'a **Rhinoceros** appears; on a **2,** an **Elephant** appears; and on a **3–4,** a **Rat** appears. |\n| 61–64 | Grass covers'),
        ("""remains overgrown for 1 minute.

| **1d100** | **Effect** |
|---|---|
| 65–68 |""", """remains overgrown for 1 minute. |
| 65–68 |"""),
        ('had cast _Enlarge/_ _Reduce_ on it.', 'had cast _Enlarge/Reduce_ on it.'),
        ('had cast _Enlarge/_ _Reduce_ on yourself', 'had cast _Enlarge/Reduce_ on yourself'),
        ('12d6 Lightning damage. _Suc-_ _cessful Save:_', '12d6 Lightning damage. _Successful Save:_'),
        ('12d6 Poison damage. _Success-_ _ful Save:_', '12d6 Poison damage. _Successful Save:_'),
        ('12d6 Acid damage. _Suc-_ _cessful Save:_', '12d6 Acid damage. _Successful Save:_'),
        ('12d6 Poison damage. _Suc-_ _cessful Save:_', '12d6 Poison damage. _Successful Save:_'),
        ('12d6 Cold damage. _Success-_ _ful Save:_', '12d6 Cold damage. _Successful Save:_'),
        ('_Addi-_ _tional Effects:_', '_Additional Effects:_'),
        ('_Additional Ef-_ _fects:_', '_Additional Effects:_'),
        ('shed by the _Daylight_ spell. |\n\n| 7 | **Violet.**', 'shed by the _Daylight_ spell. |\n| 7 | **Violet.**'),
        ('This layer is destroyed by _Dispel Magic_. |\n|---|---|\n', 'This layer is destroyed by _Dispel Magic_. |\n'),
        (' dul- | **Weight:** Varies |\n|---|---|\n\ncimer (25 GP, 10 lb.)', ' dulcimer (25 GP, 10 lb.)'),
        ('viol (30 GP, 1 lb.)\n\n##### Navigator', 'viol (30 GP, 1 lb.) | **Weight:** Varies |\n|---|---|\n\n##### Navigator'),
        ("""| **Item** | **Cost** | **Item** | **Cost** |
|---|---|---|---|
| Ale (mug) | 4 CP | Comfortable | 8 SP |
| Bread (loaf) | 2 CP | Wealthy | 2 GP |
| Cheese (wedge) | 1 SP | Aristocratic | 4 GP |
| _Inn Stay per Day_ |  | _Meal_ |  |
| Squalid | 7 CP | Squalid | 1 CP |
| Poor | 1 SP | Poor | 2 CP |
| Modest | 5 SP | Modest | 1 SP |
| Comfortable | 2 SP | _Wine (bottle)_ |  |
| Wealthy | 3 SP | Common | 2 SP |
| Aristocratic | 6 SP | Fine | 10 GP |""", """| **Item** | **Cost** |
|---|---|
| Ale (mug) | 4 CP |
| Bread (loaf) | 2 CP |
| Cheese (wedge) | 1 SP |
| _Inn Stay per Day_ |  |
| Squalid | 7 CP |
| Poor | 1 SP |
| Modest | 5 SP |
| Comfortable | 8 SP |
| Wealthy | 2 GP |
| Aristocratic | 4 GP |
| _Meal_ |  |
| Squalid | 1 CP |
| Poor | 2 CP |
| Modest | 1 SP |
| Comfortable | 2 SP |
| Wealthy | 3 SP |
| Aristocratic | 6 SP |
| _Wine (bottle)_ |  |
| Common | 2 SP |
| Fine | 10 GP |"""),
        ("""| **AC** | Armor Class | **M** | Material |
|---|---|---|---|
| **C** | Concentration |  | component |
| **CE** | Chaotic Evil | **N** | Neutral |
| **CG** | Chaotic Good | **NE** | Neutral Evil |
| **Cha.** | Charisma | **NG** | Neutral Good |
| **CN** | Chaotic Neutral | **NPC** | Nonplayer character |
| **Con.** | Constitution |  |  |
| **CP** | Copper Piece(s) | **PB** | Proficiency Bonus |
| **CR** | Challenge Rating | **PP** | Platinum Piece(s) |
| **DC** | Difficulty Class | **R** | Ritual |
| **Dex.** | Dexterity | **S** | Somatic component |
| **EP** | Electrum Piece(s) | **SP** | Silver Piece(s) |
| **GM** | Game Master | **Str.** | Strength |
| **GP** | Gold Piece(s) | **V** | Verbal |
| **HP** | Hit Point(s) |  | component |
| **Int.** | Intelligence | **Wis.** | Wisdom |
| **LE** | Lawful Evil | **XP** | Experience |
| **LG** | Lawful Good |  | Point(s) |
| **LN** | Lawful Neutral |  |  |""", """| **AC** | Armor Class | **M** | Material component |
|---|---|---|---|
| **C** | Concentration | **N** | Neutral |
| **CE** | Chaotic Evil | **NE** | Neutral Evil |
| **CG** | Chaotic Good | **NG** | Neutral Good |
| **Cha.** | Charisma | **NPC** | Nonplayer character |
| **CN** | Chaotic Neutral | **PB** | Proficiency Bonus |
| **Con.** | Constitution | **PP** | Platinum Piece(s) |
| **CP** | Copper Piece(s) | **R** | Ritual |
| **CR** | Challenge Rating | **S** | Somatic component |
| **DC** | Difficulty Class | **SP** | Silver Piece(s) |
| **Dex.** | Dexterity | **Str.** | Strength |
| **EP** | Electrum Piece(s) | **V** | Verbal component |
| **GM** | Game Master | **Wis.** | Wisdom |
| **GP** | Gold Piece(s) | **XP** | Experience Point(s) |
| **HP** | Hit Point(s) |  |  |
| **Int.** | Intelligence |  |  |
| **LE** | Lawful Evil |  |  |
| **LG** | Lawful Good |  |  |
| **LN** | Lawful Neutral |  |  |"""),
    ],
}


def srd_lines(path: Path, edition: str) -> list[str]:
    """An SRD as Markdown lines: converted from its PDF ("5.1" or "5.2.1"), or from a conversion
    saved earlier (srd_pdf.py writes one); its misprints and typesetting slips put right, and its
    text standardised (STANDARD)."""
    if path.suffix.lower() == ".pdf":
        from srd_pdf import to_markdown
        text = to_markdown(path, edition)
    else:
        text = path.read_text(encoding="utf-8")
    return standardise(put_right(text, edition), edition).splitlines()


def put_right(text: str, edition: str) -> str:
    """`text` with each of MISPRINTS and TYPESETTING put right; each must be found exactly once."""
    for wrong, right in MISPRINTS[edition] + TYPESETTING[edition]:
        if text.count(wrong) != 1:
            raise SystemExit(f"{wrong!r} found {text.count(wrong)} times: check MISPRINTS and TYPESETTING")
        text = text.replace(wrong, right)
    return text


def standardise(text: str, edition: str) -> str:
    """`text` with STANDARD applied; each pattern must match the number of times it gives."""
    for pattern, replacement, times in STANDARD[edition]:
        text, n = re.subn(pattern, replacement, text)
        if n != times:
            raise SystemExit(f"{pattern!r} found {n} times, not {times}: check STANDARD")
    return text


def depth(line: str) -> int:
    m = re.match(r"^(#+) ", line)
    return len(m.group(1)) if m else 0


def part(lines: list[str], heading: str) -> list[str]:
    """The lines under `heading` (a whole line, "## Spell Descriptions"), up to the next heading
    at its level or above."""
    i = lines.index(heading)
    level = depth(heading)
    end = next((j for j in range(i + 1, len(lines)) if 0 < depth(lines[j]) <= level), len(lines))
    return lines[i + 1:end]


def sections(lines: list[str], level: int, within: int = 0) -> list[tuple[str, list[str]]]:
    """The sections headed at `level`: (title, lines). A heading above that level ends one,
    except those below `within` (a spell's own stat block, "### Animated Object")."""
    out: list[tuple[str, list[str]]] = []
    current = None
    for line in lines:
        d = depth(line)
        if d == level:
            current = (line[level + 1:].strip(), [])
            out.append(current)
        elif 0 < d < level and (not within or d <= within):
            current = None
        elif current is not None:
            current[1].append(line)
    return out


def blocks(lines: list[str]) -> list[str]:
    """Paragraphs, tables and headings: the runs of lines between blank ones."""
    out, buf = [], []
    for line in lines:
        if line.strip():
            buf.append(line)
        elif buf:
            out.append("\n".join(buf))
            buf = []
    if buf:
        out.append("\n".join(buf))
    return out


def shift(block: str, by: int) -> str:
    """A heading moved `by` levels (negative is up), kept between ## and ######."""
    d = depth(block)
    if not d:
        return block
    return "#" * max(2, min(6, d + by)) + block[d:]


def norm(name: str) -> str:
    return re.sub(r"\s+", " ", name.replace("’", "'").lower()).strip()


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower().replace("’", "").replace("'", "")).strip("-")


def labelled(text: str, labels: tuple[str, ...]) -> dict[str, str]:
    """Values after bold labels on one line: "**Casting Time:** Action **Range:** 90 feet"."""
    alt = "|".join(re.escape(lab) for lab in labels)
    pairs = re.findall(rf"\*\*({alt}):?\*\*:?\s*(.*?)\s*(?=\*\*(?:{alt}):?\*\*|$)", text, re.S)
    return {k: v.strip() for k, v in pairs}


def table_rows(block: str) -> list[list[str]]:
    """A Markdown table's rows (the header first), as lists of cell text."""
    rows = []
    for line in block.splitlines():
        if re.match(r"^\|[-|\s:]+\|$", line):
            continue
        rows.append([c.strip() for c in line.strip().strip("|").split("|")])
    return rows


def plain(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[*_]", "", text)).strip()


def tidy(parts: list[str]) -> str:
    return re.sub(r"\n{3,}", "\n\n", "\n\n".join(p for p in parts if p.strip())).strip()


def pounds(text: str) -> float:
    """Pounds, from "1½ lb.", "1/4 lb.", "5 lb. (full)", "—" or "Varies" (0: not one number)."""
    m = re.match(r"^([\d,]+)?(?:\s*(½)|/(\d+))?\s*lb\.", text.strip())
    if not m or not (m.group(1) or m.group(2)):
        return 0
    whole = int(m.group(1).replace(",", "")) if m.group(1) else 0
    if m.group(3):
        return whole / int(m.group(3))
    value = whole + (0.5 if m.group(2) else 0)
    return int(value) if value == int(value) else value


def labelled_items(bl: list[str]) -> list[tuple[str, str]]:
    """The items of a section that names each in bold at the start of its paragraph ("**_Acid._**
    The corrosive spray..."): (name, its text), the text running on over the paragraphs and lists
    after it, up to the next item or heading."""
    out: list[tuple[str, list[str]]] = []
    for b in bl:
        m = re.match(r"^\*\*_(.+?)\._\*\*\s*(.*)$", b, re.S)
        if m:
            out.append((m.group(1), [m.group(2)]))
        elif depth(b):
            out.append(("", []))  # (a heading ends the item before it)
        elif out and out[-1][0]:
            out[-1][1].append(b)
    return [(name, tidy(parts)) for name, parts in out if name]


# --------------------------------------------------------------------------- entry ids


def entry_id(name: str, ids: dict[str, str]) -> str:
    """The id an earlier build gave this name, else one made from it. ("Weapon, +1, +2, or +3"
    was "weapon".)"""
    return ids.get(norm(name)) or ids.get(norm(re.sub(r",\s*\+1, \+2, or \+3$", "", name))) or slug(name)


def previous_ids(path: Path) -> tuple[dict[str, dict[str, str]], dict[str, str]]:
    """The ids the data file an earlier build wrote gives its entries, by category and name in
    lower case ("equipment" > "pike" > "pike"), and its aliases. A build keeps them, so the links,
    encounters and sheets that point at an entry keep working; none for a first build."""
    ids: dict[str, dict[str, str]] = defaultdict(dict)
    if not path.exists():
        return ids, {}
    data = json.loads(gzip.decompress(path.read_bytes()))
    for e in data["entries"]:
        ids[e["category"]][norm(e["name"])] = e["id"].split("/", 1)[1]
    return ids, data.get("aliases", {})


def keep_ids(path: Path, entries: list[dict], aliases: dict[str, str]) -> dict[str, str]:
    """The aliases to write: the earlier file's, those given, and none that an entry now has
    as its id. Stops the build if an entry's id is taken twice, an alias leads nowhere, or an
    id or alias in the earlier file would no longer find anything."""
    ids = [e["id"] for e in entries]
    dupes = sorted({i for i in ids if ids.count(i) > 1})
    if dupes:
        raise SystemExit(f"duplicate ids: {dupes[:10]}")
    have = set(ids)
    old_ids = set()
    old_aliases: dict[str, str] = {}
    if path.exists():
        data = json.loads(gzip.decompress(path.read_bytes()))
        old_ids = {e["id"] for e in data["entries"]}
        old_aliases = data.get("aliases", {})
    out = {k: v for k, v in {**old_aliases, **aliases}.items() if k not in have}
    nowhere = sorted(k for k, v in out.items() if v not in have)
    if nowhere:
        raise SystemExit(f"aliases that lead nowhere: {[(k, out[k]) for k in nowhere][:20]}")
    old = old_ids | set(old_aliases)
    lost = sorted(i for i in old if i not in have and i not in out)
    if lost:
        raise SystemExit(f"ids an earlier build gave that would no longer find anything: {lost}")
    return dict(sorted(out.items()))


def keep_names(path: Path, entries: list[dict], aliases: dict[str, str]) -> None:
    """Give each entry the names the earlier file knew it by, where it's now called otherwise
    ("Drow" is "Elf, Drow"), in `data.former_names`: search finds it by them, so a [[Drow]] link
    written in a note still does. Not a name another entry in its category now has."""
    if not path.exists():
        return
    data = json.loads(gzip.decompress(path.read_bytes()))
    by_id = {e["id"]: e for e in entries}
    taken = {(e["category"], norm(e["name"])) for e in entries}
    for old in data["entries"]:
        now = by_id.get(old["id"]) or by_id.get(aliases.get(old["id"], ""))
        if not now:
            continue
        names = now["data"].setdefault("former_names", [])
        for name in [old["name"], *old["data"].get("former_names", [])]:
            if (now["category"], norm(name)) not in taken and norm(name) not in map(norm, names):
                names.append(name)
    for e in entries:
        if not e["data"].get("former_names", True):
            del e["data"]["former_names"]


# --------------------------------------------------------------------------- page breaks

_SENTENCE_END = re.compile(r"[.!?:”\")*_]\s*$")


def _is_prose(block: str) -> bool:
    """A paragraph of running text: not a heading, table or list, and not a line of labelled
    values such as a trap's "**Trigger:** … **Duration:** Instantaneous"."""
    return (bool(block) and not block.startswith(("#", "|", "- ", "* "))
            and not re.match(r"^\d+\. |^\*\*[^*_]+:\*\*", block))


def mend_page_breaks(lines: list[str]) -> list[str]:
    """Put back paragraphs the PDF's page and column breaks split. A paragraph can be left cut
    off mid-sentence, then whatever sat in between on the page (a table, a sidebar), then the
    rest of the sentence starting in lower case. Join the two halves and move what was between
    them after the paragraph; a word hyphenated across the break ("abil-", "ity") is joined back
    up."""
    bl = blocks(lines)
    out, i = [], 0
    while i < len(bl):
        block = bl[i]
        if _is_prose(block) and not _SENTENCE_END.search(block):
            for j in range(i + 1, min(i + 8, len(bl))):
                nxt = bl[j]
                if re.match(r"^#{1,4} ", nxt):
                    break
                if _is_prose(nxt) and re.match(r"^[a-z(]", nxt):
                    joined = block[:-1] + nxt if block.endswith("-") else block.rstrip() + " " + nxt
                    bl[i:j + 1] = [joined] + bl[i + 1:j]
                    break
            if bl[i] != block:
                continue  # look at the joined paragraph again: it may run across another break
        out.append(block)
        i += 1
    return "\n\n".join(out).splitlines()


# --------------------------------------------------------------------------- rules chapters


def without(lines: list[str], skip=(), whole=()) -> list[str]:
    """`lines` less the sections headed by a name in `skip` or `whole` (each up to the next
    heading at its level or above; a name can be a pattern, "Monsters \\(\\w\\)"). A skipped
    section's introduction, before its first heading, stays ("Magic items are presented in
    alphabetical order"); a `whole` one goes entirely."""
    def named(title: str, names) -> bool:
        return any(re.fullmatch(n, title) for n in names)

    out, cut, intro = [], None, False
    for line in lines:
        m = re.match(r"^(#+) (.*)$", line)
        if m:
            d = len(m.group(1))
            if cut is not None and d <= cut:
                cut = None
            if cut is not None:
                intro = False
            title = m.group(2).strip()
            if cut is None and (named(title, skip) or named(title, whole)):
                cut, intro = d, not named(title, whole)
        if cut is None or intro:
            out.append(line)
    return out


def rules_entries(lines: list[str], chapters: dict[str, dict], *, prefix: bool, heading: bool,
                  summaries: dict[str, str] | None = None) -> list[dict]:
    """Rules entries from whole chapters. Each chapter's settings:
      level: the heading level each entry starts at ("##"); a heading above it starts one too;
      skip / whole: sections left out (see `without`), being entries of their own already;
      until: the heading level the chapter's entries stop at, the first heading there (the
        stat blocks after an introduction);
      name: what the chapter's introduction is called, if not the chapter's own title.
    `prefix` puts the chapter in each id ("rules/playing-the-game-combat"); `heading` puts the
    name at the top of each body, as the 2014 entries have. `summaries` gives an entry's summary
    (and tag) by id, where it isn't its chapter ("Combat", for SRD 5.1's chapters without a
    title page); an entry after one with a summary there shares it."""
    starts = {}
    for i, line in enumerate(lines):
        if depth(line) == 1:
            starts.setdefault(line[2:].strip(), i)
    order = sorted(starts.values())
    out = []
    for chapter, opts in chapters.items():
        level = opts.get("level", "##")
        begin = starts[chapter]
        end = next((i for i in order if i > begin), len(lines))
        body = mend_page_breaks(lines[begin + 1:end])
        if opts.get("until"):
            stop = len(opts["until"])
            body = body[:next((i for i, l in enumerate(body) if depth(l) == stop), len(body))]
        body = without(body, opts.get("skip", ()), opts.get("whole", ()))
        # The text before the chapter's first section is an entry named after the chapter; so is
        # each section above the entries' level ("Glossary Conventions").
        current, buf, intro = opts.get("name", chapter), [], True
        label = [opts.get("summary", chapter)]

        def flush():
            content = re.sub(r"\n{3,}", "\n\n", "\n".join(buf)).strip()
            # (an introduction of a line, "Here are definitions of various rules.", isn't one)
            if content and (not intro or len(content.split()) >= 12):
                name = current
                key = current if not prefix else chapter if current == chapter else f"{chapter} {current}"
                index = re.sub(r"[^a-z0-9]+", "-", key.lower()).strip("-")
                label[0] = (summaries or {}).get(index, label[0])
                tags = [label[0]]
                tag = re.search(r"\[(.+?)\]$", name)
                if tag:
                    tags.append(tag.group(1))
                    name = name[: tag.start()].strip()
                text = f"## {name}\n\n{content}" if heading else content
                out.append(entry("rules", index, name, text, label[0], tags))

        for line in body:
            d = depth(line)
            if d and d <= len(level):
                flush()
                current, buf, intro = line[d + 1:].strip(), [], d < len(level)
            else:
                buf.append(line)
        flush()
    return out
