"""Reading the SRDs' text: the Markdown srd_pdf.py makes from the official PDFs, split into
sections, paragraphs and tables, and the rules chapters made into entries.

Used by build_srd.py (SRD 5.1) and build_srd_2024.py (SRD 5.2.1, with srd_2024_text.py).
"""

from __future__ import annotations

import re
from pathlib import Path

from build_srd import entry


def srd_lines(path: Path, edition: str) -> list[str]:
    """An SRD as Markdown lines: converted from its PDF ("5.1" or "5.2.1"), or from a conversion
    saved earlier (srd_pdf.py writes one)."""
    if path.suffix.lower() == ".pdf":
        from srd_pdf import to_markdown
        return to_markdown(path, edition).splitlines()
    return path.read_text(encoding="utf-8").splitlines()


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
