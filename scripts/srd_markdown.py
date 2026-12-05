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
MISPRINTS = {
    "5.1": [("_thunder-wave_", "_thunderwave_")],
    "5.2.1": [("**CR** 12 (XP 8,000; PB +4)", "**CR** 12 (XP 8,400; PB +4)"),
              ("**Initiative** −2 (13)", "**Initiative** −2 (8)")],
}


# Where the PDF's typesetting misleads the converter, put right by hand (each checked against the
# PDF's own characters and fonts):
# - a letter of a word set in the wrong font, in a run of italics ("s" roman in "suggestion",
#   "t" italic in "blast"), set as the same words are everywhere else;
# - a space glyph printed over a drop letter ("D etermine");
# - the Travel Pace tables, whose header spans three columns ("Distance Traveled per . . .",
#   over Minute, Hour and Day) and, in SRD 5.1, whose cells are two lines ("400" over "feet").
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
    ],
    "5.2.1": [
        ("_Cure Wound_s,", "_Cure Wounds_,"),
        ("**2: D etermine Origin.**", "**2: Determine Origin.**"),
        ("| **Pace** | **Distance Tr Minute** | **aveled Per … Hour** | **Day** |", _PACE.replace("per", "Per")),
    ],
}


def srd_lines(path: Path, edition: str) -> list[str]:
    """An SRD as Markdown lines: converted from its PDF ("5.1" or "5.2.1"), or from a conversion
    saved earlier (srd_pdf.py writes one); its misprints and typesetting slips put right."""
    if path.suffix.lower() == ".pdf":
        from srd_pdf import to_markdown
        text = to_markdown(path, edition)
    else:
        text = path.read_text(encoding="utf-8")
    for wrong, right in MISPRINTS[edition] + TYPESETTING[edition]:
        if text.count(wrong) != 1:
            raise SystemExit(f"{wrong!r} found {text.count(wrong)} times: check MISPRINTS and TYPESETTING")
        text = text.replace(wrong, right)
    return text.splitlines()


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
