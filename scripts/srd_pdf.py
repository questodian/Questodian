"""Turn an official SRD PDF into Markdown, for the build scripts to split into entries.

Usage:
    pip install pdfminer.six
    python3 scripts/srd_pdf.py 5.2.1 path/to/SRD_CC_v5.2.1.pdf srd-5.2.1.md
    python3 scripts/srd_pdf.py 5.1 path/to/SRD_CC_v5.1.pdf srd-5.1.md

The PDFs are the sources of record (scripts/srd_sections/README.md has the links). Their layout
says what each piece of text is: the font and size tell a heading from a paragraph, a run-in
label ("Cantrip Upgrade.") from the text after it, and a table cell from body text. Each SRD has
its own fonts, so each has a style table (STYLES) mapping them to Markdown.

Reading order is worked out from where each character sits, not from the PDF's own text boxes,
whose positions are unreliable: the pages are two columns, read top to bottom, left column first,
with anything spanning both columns (a chapter title, a wide table) read where it falls.
"""

from __future__ import annotations

import re
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

# Font roles: (font name, size) -> role. Sizes are rounded to one decimal place.
# Roles: h1..h6 (headings), body, bold, italic, bolditalic (inline styles of body text),
# cell / cellhead (table text), skip (page furniture: running footers, page numbers).
STYLES = {
    "5.2.1": {
        "GillSans-SemiBold@26.0": "h1",
        "GillSans-SemiBold@18.0": "h2",
        "GillSans-SemiBold@15.0": "h3",
        "GillSans-SemiBold@14.0": "h4",
        "GillSans-SemiBold@12.0": "h5",
        "GillSans-SemiBold@10.5": "h6",
        "GillSans@12.0": "h6",
        "GillSans-SemiBold@11.0": "skip",
        "GillSans@11.0": "skip",
        "GillSans-Bold-SC700@7.7": "h6",  # a sidebar's title, in small capitals
        "GillSans-SemiBold-SC700@12.0": "h5",  # one spell's name (Acid Splash), in small capitals
        "GillSans-SemiBold-SC700@8.4": "h5",
    },
    "5.1": {
        "GillSans-SemiBold@25.9": "h1",
        "Calibri@18.0": "h1",
        "GillSans-SemiBold@18.0": "h2",
        "GillSans-SemiBold@13.9": "h3",
        "GillSans-SemiBold@12.0": "h4",
        "Calibri-Bold@12.0": "h5",
        "Calibri-Bold@10.8": "h6",
        "GillSans-SemiBold@10.8": "h6",
        "Calibri@10.8": "skip",
        "Calibri@11.0": "skip",
    },
}


def role_of(edition: str, font: str, size: float) -> str:
    """A character's role, from its font: the style table first, then the font's own weight and
    slant (anything bold or italic in a body or table font is inline emphasis)."""
    key = f"{font}@{size:.1f}"
    table = STYLES[edition]
    if key in table:
        return table[key]
    bold = "Bold" in font or "SemiBold" in font
    italic = "Italic" in font
    if bold and italic:
        return "bolditalic"
    if bold:
        return "bold"
    if italic:
        return "italic"
    return "body"


@dataclass
class Span:
    role: str
    text: str
    x0: float
    x1: float


@dataclass
class Line:
    page: int
    base: float  # baseline, in PDF units (higher is further up the page)
    x0: float
    x1: float
    spans: list[Span] = field(default_factory=list)
    col: int = 0  # 0 left, 1 right, 2 across both
    boxed: bool = False  # in a shaded sidebar
    margin: float = 0.0  # the column's right edge

    @property
    def text(self) -> str:
        return "".join(s.text for s in self.spans)

    @property
    def role(self) -> str:
        """The line's main role: a heading if any of it is one, else the one with the most text
        (plain text on a tie)."""
        if self.spans and self.spans[0].role == "table":
            return "table"
        heads = [s.role for s in self.spans if s.role.startswith("h") and s.text.strip()]
        if heads:
            return min(heads)
        size: dict[str, int] = {}
        for s in self.spans:
            if s.text.strip():
                size[s.role] = size.get(s.role, 0) + len(s.text.strip())
        return max(size, key=lambda r: (size[r], r == "body")) if size else "body"


def clean(text: str) -> str:
    """Normalise the PDF's spaces: the SRD 5.1 puts tab/CR/no-break-space runs between words."""
    text = text.replace("\t", " ").replace("\r", " ").replace("\xa0", " ")
    text = unicodedata.normalize("NFC", text)
    text = text.replace("­", "-")  # soft hyphens the PDF breaks words at
    text = text.replace("‐", "-").replace("‑", "-")
    text = re.sub(r"-{2,}", "-", text)  # the SRD 5.1 sets each hyphen as several overlaid characters
    text = re.sub(r"\u0336[\u0336 ]*", "—", text)  # and some dashes as struck-through spaces
    return re.sub(r" {2,}", " ", text)


# Fonts tables are set in (body text is Cambria in both SRDs).
TABLE_FONTS = {"5.2.1": ("GillSans",), "5.1": ("Calibri", "GillSans")}


def spans_of(chars, edition: str) -> list[Span]:
    """Characters on one line, left to right, as runs of one role. A space goes in where two
    characters sit apart without one (the PDFs position words rather than spacing them)."""
    spans: list[Span] = []
    for ch in chars:
        role = role_of(edition, ch.fontname.split("+")[-1], round(ch.size, 1))
        t = ch.get_text()
        if spans and ch.x0 - spans[-1].x1 > ch.size * 0.18 and not spans[-1].text.endswith(" ") \
                and not t.startswith(" "):
            spans[-1].text += " "
        if spans and spans[-1].role == role:
            spans[-1].text += t
            spans[-1].x1 = ch.x1
        else:
            spans.append(Span(role, t, ch.x0, ch.x1))
    for sp in spans:
        sp.text = clean(sp.text)
    return spans


def baseline(ch) -> float:
    return round(ch.matrix[5] * 2) / 2


@dataclass
class Table:
    x0: float
    x1: float
    top: float
    bottom: float
    xs: list[float]  # column edges
    bands: list[tuple[float, float]]  # shaded rows, (bottom, top)


def find_tables(rects, width: float) -> list[Table]:
    """Tables, from the shaded rectangles the SRDs draw behind every other row: rectangles that
    touch belong to one table, and their edges give its columns."""
    cells = [r for r in rects if 4 < r.height < 80 and r.width < width * 0.95 and r.fill]
    groups: list[list] = []
    for r in sorted(cells, key=lambda r: (-r.y1, r.x0)):
        for g in groups:
            if any(r.x0 <= o.x1 + 6 and o.x0 <= r.x1 + 6 and r.y0 <= o.y1 + 30 and o.y0 <= r.y1 + 30
                   for o in g):
                g.append(r)
                break
        else:
            groups.append([r])
    tables = []
    for g in groups:
        edges = sorted({round(r.x0, 1) for r in g} | {round(r.x1, 1) for r in g})
        xs = [edges[0]]
        for x in edges[1:]:
            if x - xs[-1] > 3:
                xs.append(x)
        bands = sorted({(round(r.y0, 1), round(r.y1, 1)) for r in g}, key=lambda b: -b[1])
        merged = []
        for b in bands:
            if merged and abs(merged[-1][0] - b[0]) < 1 and abs(merged[-1][1] - b[1]) < 1:
                continue
            merged.append(b)
        tables.append(Table(xs[0], xs[-1], merged[0][1], merged[-1][0], xs, merged))
    return tables


def column_edges(table: Table, chars) -> list[float]:
    """A table's column boundaries: the upright strips no row's text crosses. (The shaded
    rectangles' edges don't always match: a long name can run past its cell's shading.) A row
    whose text runs most of the way across (a caption, a note) doesn't count."""
    width = table.x1 - table.x0
    by_line: dict[float, list] = {}
    for ch in chars:
        if ch.get_text().strip():
            by_line.setdefault(baseline(ch), []).append(ch)
    extents = []
    for row in by_line.values():
        row.sort(key=lambda c: c.x0)
        runs = [[row[0].x0, row[0].x1]]
        for prev, ch in zip(row, row[1:]):
            if ch.x0 - prev.x1 > ch.size * 0.45:
                runs.append([ch.x0, ch.x1])
            else:
                runs[-1][1] = ch.x1
        extents += [r for r in runs if len(runs) > 1 or r[1] - r[0] < width * 0.4]
    extents.sort()
    edges, end = [table.x0], None
    for a, b in extents:
        if end is not None and a - end > 6:
            edges.append((end + a) / 2)
        end = b if end is None else max(end, b)
    return edges + [max(table.x1, end or table.x1)]


def split_rows(rows, xs, chars, shaded=()):
    """Several unshaded rows in a row can read as one band (the shading only marks every other
    row, or none after the header). An unshaded stretch, or a band much taller than the usual
    row, whose first column starts more than one line is split at each: a line there starting in
    lower case is a wrapped cell, not a new row."""
    heights = sorted(hi - lo for lo, hi in rows)
    usual = heights[len(heights) // 2] if heights else 0
    out = []
    for lo, hi in rows:
        if ((lo, hi) in shaded and hi - lo < usual * 1.7) or len(xs) < 3:
            out.append((lo, hi))
            continue
        firsts: dict[float, list] = {}
        for ch in chars:
            y = baseline(ch) + ch.size * 0.3
            if lo - 1 <= y <= hi + 1 and xs[0] - 2 <= (ch.x0 + ch.x1) / 2 <= xs[1] and ch.get_text().strip():
                firsts.setdefault(baseline(ch), []).append(ch)
        # A line starting in lower case or with "(", or after one ending in a hyphen, is wrapped.
        order = sorted(firsts, reverse=True)
        text = {b: "".join(c.get_text() for c in sorted(firsts[b], key=lambda c: c.x0)).strip() for b in order}
        starts = [b for k, b in enumerate(order)
                  if k == 0 or not (text[b][:1].islower() or text[b].startswith("(") or text[order[k - 1]].endswith("-"))]
        if len(starts) < 2:
            out.append((lo, hi))
            continue
        cuts = [hi] + [b + max(c.size for c in firsts[b]) * 0.85 for b in starts[1:]] + [lo]
        out += [(cuts[i + 1], cuts[i]) for i in range(len(cuts) - 1)]
    return out


def join_lines(a: str, b: str) -> str:
    """A table cell's line and the next: a word broken at the line's end mended ("alco-" "hol"),
    a compound kept whole ("Three-" "Quarters"), otherwise a space between."""
    if re.search(r"[A-Za-z0-9]-$", a) and b[:1].islower():
        return (a if keeps_hyphen(a, b, set()) else a[:-1]) + b
    if re.search(r"[A-Za-z0-9]-$", a) and b[:1].isalnum():
        return a + b
    return f"{a} {b}".strip()


def merge_wrapped(rows: list[list[str]]) -> list[list[str]]:
    """A row with nothing in its first column, after a row of the table's body, is the end of
    that row's cells, wrapped ("I idolize a particular hero of my faith, and constantly" /
    "refer to that person's deeds and example."), or a first cell that ends in a comma and goes on
    in the next row's, alone."""
    out: list[list[str]] = []
    for row in rows:
        wrapped = not row[0] or (row[0][:1].islower() or len(row) > 1 and out and out[-1][0].endswith(",")) \
            and not any(row[1:])
        # ("Large or" / "smaller", "Bard, Cleric, Druid, Monk," / "Rogue, or Warlock")
        if len(out) > 1 and wrapped and out[-1][0] and len(row) == len(out[-1]):
            out[-1] = [join_lines(a, b) for a, b in zip(out[-1], row)]
        else:
            out.append(row)
    return out


def _all_bold(row: list[str]) -> bool:
    return any(row) and all(re.fullmatch(r"\*\*[^*]+\*\*", c) for c in row if c)


WHOLE_WORDS = {"a", "an", "and", "as", "at", "by", "for", "in", "is", "it", "of", "on", "or", "the", "to", "with"}


def _cut_prose(rows: list[list[str]]) -> int | None:
    """Where the rows turn into two columns of text cut mid-word ("collection of mo" | "nsters in
    this book"), if they end that way: four or more rows from a cut one, most of them cut."""
    def cut(row):
        return bool(re.search(r"[a-z]$", row[0]) and re.match(r"^[a-z]", row[1]))

    if len(rows[0]) != 2:
        return None
    for k in range(len(rows) - 3):
        tail = rows[k:]
        if cut(rows[k]) and sum(map(cut, tail)) >= len(tail) * 0.6:
            return k
    return None


def side_by_side(block: str) -> str:
    """Tables printed side by side under captions in one frame (Control Weather's Temperature
    and Wind) come through as one table: the captions its header, the tables' own header after
    an empty cell, their rows run together. Each made a table of its own under its caption."""
    lines = block.split("\n")
    if len(lines) < 4 or not re.match(r"^\|\s*\|\s*\*\*", lines[2]):
        return block
    captions = _cells(lines[0])
    if any("**" in c for c in captions):
        return block
    cells = [c for line in lines[2:] if not re.fullmatch(r"\|(?:---\|)+", line) for c in _cells(line) if c]
    width = next(i for i, c in enumerate(cells) if "**" not in c)
    header = cells[:width]
    chunks, cur = [], []
    i = 0
    while i < len(cells):
        if cells[i:i + width] == header:
            cur = []
            chunks.append(cur)
            i += width
            continue
        cur.append(cells[i])
        i += 1
    if len(chunks) != len(captions) or any(len(c) % width for c in chunks):
        return block
    out = []
    for caption, chunk in zip(captions, chunks):
        rows = ["| " + " | ".join(chunk[k:k + width]) + " |" for k in range(0, len(chunk), width)]
        out.append(f"###### {caption}\n\n| " + " | ".join(header) + " |\n|" + "---|" * width + "\n" + "\n".join(rows))
    return "\n\n".join(out)


def _cells(line: str) -> list[str]:
    return [c.strip() for c in re.split(r"(?<!\\)\|", line.strip())[1:-1]]


def compact(rows: list[list[str]]) -> list[list[str]]:
    """A table whose text isn't lined up with its columns comes out in more columns than it has
    (Exhaustion's "| | 1 | Disadvantage on ability checks | |"): where the header and every row
    fill as many cells as each other, fewer than there are, those cells in order. (Not always the
    same columns: Exhaustion's last row is set further right.)"""
    filled = {sum(1 for c in row if c) for row in rows}
    if rows and len(filled) == 1 and 0 < min(filled) < len(rows[0]):
        return [[c for c in row if c] for row in rows]
    return rows


def table_markdown(table: Table, chars, edition: str) -> str:
    """The table's characters, sorted into its rows and columns, as a Markdown table. The rows
    between shaded ones are the gaps between their bands; a cell's lines are joined up."""
    bands = list(table.bands)
    rows: list[tuple[float, float]] = []
    for i, b in enumerate(bands):
        rows.append(b)
        if i + 1 < len(bands) and b[0] - bands[i + 1][1] > 4:
            rows.append((bands[i + 1][1], b[0]))
    keep = set(bands)  # rows not to split: the shaded ones, and the header
    if rows and rows[0][1] < table.top - 1:
        rows.insert(0, (rows[0][1], table.top))
        keep.add(rows[0])
    if table.bottom < rows[-1][0] - 1:
        rows.append((table.bottom, rows[-1][0]))
    xs = column_edges(table, chars)
    rows = split_rows(rows, xs, chars, keep)
    table = Table(table.x0, table.x1, table.top, table.bottom, xs, table.bands)
    grid: dict[tuple[int, int], list] = {}
    for ch in chars:
        y = baseline(ch) + ch.size * 0.3
        x = (ch.x0 + ch.x1) / 2
        r = next((i for i, (lo, hi) in enumerate(rows) if lo - 1 <= y <= hi + 1), None)
        c = next((i for i in range(len(table.xs) - 1) if table.xs[i] - 2 <= x <= table.xs[i + 1] + 2), None)
        if r is not None and c is not None:
            grid.setdefault((r, c), []).append(ch)
    ncols = len(table.xs) - 1
    out_rows = []
    for r in range(len(rows)):
        cells = []
        for c in range(ncols):
            chars_ = grid.get((r, c), [])
            lines: dict[float, list] = {}
            for ch in chars_:
                lines.setdefault(baseline(ch), []).append(ch)
            text = ""
            for base in sorted(lines, reverse=True):
                part = render([(sp.role, sp.text) for sp in spans_of(sorted(lines[base], key=lambda c: c.x0), edition)])
                text = join_lines(text, part)
            cells.append(re.sub(r"\*\* \*\*", " ", text).replace("|", "\\|"))
        if any(cells):
            out_rows.append(cells)
    # Columns no row uses (a rectangle edge with nothing in it) are dropped.
    used = [c for c in range(ncols) if any(row[c] for row in out_rows)]
    out_rows = [[row[c] for c in used] for row in out_rows]
    out_rows = compact(out_rows)
    used = used[:len(out_rows[0])] if out_rows else used
    if not out_rows:
        return ""
    prose = ""
    k = _cut_prose(out_rows)
    if k is not None:
        # A shaded sidebar read as two columns, cut mid-word where a rule crosses it (on its own,
        # or run on from the table above it): text, after the table.
        # (a word on its own after the cut, "template | to it", isn't the end of a broken one)
        text = " ".join(a + ("" if (a[-1:].isalpha() and b[:1].isalpha() or a.endswith("**") and b.startswith("**"))
                              and b.split(" ")[0] not in WHOLE_WORDS else " ") + b for a, b in out_rows[k:])
        prose = re.sub(r"\*\*\*\*", "", re.sub(r"\s+", " ", text)).strip()
        out_rows = out_rows[:k]
        if not out_rows:
            return prose
    rows = merge_wrapped(out_rows)
    if len(rows) > 2 and _all_bold(rows[1]) and not _all_bold(rows[2]):
        # A header on two lines ("**Spell Slot**" over "**Level**").
        rows[0:2] = [[re.sub(r"\*\* \*\*", " ", f"{a} {b}".strip()) for a, b in zip(rows[0], rows[1])]]
    # Tables one under another can read as one, the next one's header ("**d6** | **Ideal**")
    # run into the last row of the one before ("6 **d6** | Aspiration. ... **Ideal**").
    tables = [[rows[0]]]
    for row in rows[1:]:
        m = re.fullmatch(r"(.*?) ?(\*\*d\d+\*\*)", row[0])
        if m and all(re.search(r"\*\*[^*]+\*\*$", c) for c in row[1:] if c):
            heads = [re.search(r"(\*\*[^*]+\*\*)$", c).group(1) if c else "" for c in row[1:]]
            tables[-1].append([m.group(1)] + [re.sub(r"\s*\*\*[^*]+\*\*$", "", c) for c in row[1:]])
            tables.append([[m.group(2)] + heads])
        else:
            tables[-1].append(row)
    out = []
    for t in tables:
        md = ["| " + " | ".join(t[0]) + " |", "|" + "---|" * len(used)]
        md += ["| " + " | ".join(row) + " |" for row in t[1:]]
        out.append("\n".join(md))
    return "\n\n".join(out + ([prose] if prose else []))


def read_lines(pdf: Path, edition: str, pages: list[int] | None = None) -> list[Line]:
    """Every line of text in the PDF, in reading order. A table comes through as one line whose
    role is "table" and whose text is the table in Markdown."""
    from pdfminer.high_level import extract_pages
    from pdfminer.layout import LTChar, LTRect

    def objects(obj):
        if isinstance(obj, (LTChar, LTRect)):
            yield obj
        elif hasattr(obj, "__iter__"):
            for o in obj:
                yield from objects(o)

    out: list[Line] = []
    numbers = [p - 1 for p in pages] if pages else None
    pairs = zip(pages, extract_pages(str(pdf), page_numbers=numbers)) if pages \
        else enumerate(extract_pages(str(pdf)), 1)
    for pno, page in pairs:
        width = page.width
        mid = width / 2
        objs = list(objects(page))
        chars = [o for o in objs if isinstance(o, LTChar) and o.get_text()]
        rects = [o for o in objs if isinstance(o, LTRect)]
        lines: list[Line] = []
        boxed: set[int] = set()
        # Sidebars: tall shaded boxes of running text (rows of one piece of text, not cells).
        sidebars = []
        for r in rects:
            if not (r.fill and r.height >= 30 and r.width < width * 0.95):
                continue
            if any(o is not r and o.fill and o.y0 < r.y1 and r.y0 < o.y1
                   and (abs(o.x0 - r.x1) < 6 or abs(r.x0 - o.x1) < 6) for o in rects):
                continue  # a cell beside other cells: part of a table
            inside = [c for c in chars if r.x0 - 2 <= (c.x0 + c.x1) / 2 <= r.x1 + 2
                      and r.y0 - 1 <= baseline(c) <= r.y1 + 1]
            rows_: dict[float, list] = {}
            for c in inside:
                if c.get_text().strip():
                    rows_.setdefault(baseline(c), []).append(c)
            single = 0
            for row in rows_.values():
                row.sort(key=lambda c: c.x0)
                if all(b.x0 - a.x1 < max(a.size, b.size) * 1.6 for a, b in zip(row, row[1:])):
                    single += 1
            if rows_ and single >= len(rows_) * 0.7 and len(inside) / len(rows_) > 25:
                boxed.update(id(c) for c in inside)
                sidebars.append(r)
        tables = find_tables([r for r in rects if r not in sidebars], width)
        fonts = TABLE_FONTS[edition]

        def table_text(c) -> bool:
            font = c.fontname.split("+")[-1]
            if c.get_text() == "\u0336":
                return True  # 5.1's dashes, struck through spaces in a font of their own
            return font.startswith(fonts) and not role_of(edition, font, round(c.size, 1)).startswith("h")

        # Unshaded rows can leave a gap between shaded ones wide enough to read as two tables:
        # one table runs into the next when all that's between them is table text.
        tables.sort(key=lambda t: -t.top)
        i = 0
        while i < len(tables):
            t = tables[i]
            nxt = next((o for o in tables[i + 1:] if abs(o.x0 - t.x0) < 6 and abs(o.x1 - t.x1) < 6
                        and o.top <= t.bottom and t.bottom - o.top < 80), None)
            between = [c for c in chars if t.x0 - 2 <= (c.x0 + c.x1) / 2 <= t.x1 + 2
                       and nxt and nxt.top < baseline(c) < t.bottom and c.get_text().strip()]
            if nxt and all(table_text(c) for c in between):
                t.bands += nxt.bands
                t.bottom = nxt.bottom
                tables.remove(nxt)
            else:
                i += 1
        for t in tables:
            if len(t.xs) == 2 and edition == "5.1":
                # One column of shaded rows: the SRD 5.1 draws a sidebar a line at a time.
                boxed.update(id(c) for c in chars if t.x0 - 2 <= (c.x0 + c.x1) / 2 <= t.x1 + 2
                             and t.bottom - 1 <= baseline(c) <= t.top + 1)
                continue
            # A last (or first) row with no shading: table text just below (or above) the shading.
            near = [c for c in chars if t.x0 - 2 <= (c.x0 + c.x1) / 2 <= t.x1 + 2 and table_text(c)]
            # Taken a line at a time, so a gap (before the next heading or paragraph) ends it.
            row = min((t.bands[0][1] - t.bands[0][0]) if t.bands else 12, 16)
            for _ in range(12):
                below = [c for c in near if t.bottom - row - 2 < baseline(c) + c.size * 0.3 < t.bottom]
                if not below:
                    break
                first = max(baseline(c) for c in below)
                below = [c for c in below if baseline(c) == first]
                if min(below, key=lambda c: c.x0).get_text() in "*†‡":
                    break  # a footnote under the table isn't a row of it
                t.bottom = first - 3
            # The header row is usually unshaded, above the first band: its lines are table text
            # close above. A group label over several columns ("——Spell Slots per Spell Level——")
            # is left out: the columns' own headings say it.
            for _ in range(4):
                above = [c for c in near if t.top < baseline(c) < t.top + 16]
                if not above:
                    break
                t.top = max(baseline(c) + c.size for c in above)
            heads: dict[float, list] = {}
            for c in near:
                if t.bands and baseline(c) > t.bands[0][0] and c.get_text().strip():
                    # (5.1's dashes sit a little off the line)
                    key = next((k for k in heads if abs(k - baseline(c)) <= 1), baseline(c))
                    heads.setdefault(key, []).append(c)
            for base, cs in heads.items():
                cs.sort(key=lambda c: c.x0)
                runs = [[cs[0]]]  # the line's pieces, split at gaps between headings
                for a, b in zip(cs, cs[1:]):
                    if b.x0 - a.x1 > a.size:
                        runs.append([])
                    runs[-1].append(b)
                # A label between dashes: "——Spell Slots per Spell Level——" in one piece, or
                # dashes, label and dashes apart (5.1 draws the dashes as struck-through spaces).
                texts = ["".join(c.get_text() for c in run).replace(" ", "") for run in runs]
                dash = [bool(x) and all(ch in "—\u0336" for ch in x) for x in texts]

                def words(x: str) -> bool:  # a label, not cells ("— 2 —")
                    return re.fullmatch(r"[A-Za-z]{8,}", x) is not None

                label = set()
                for i, x in enumerate(texts):
                    if len(x) > 2 and x[0] in "—\u0336" and x[-1] in "—\u0336" and words(x.strip("—\u0336")):
                        label.add(i)
                    elif dash[i]:
                        j = next((j for j in range(i + 2, len(runs)) if dash[j]), None)
                        if j is not None and words("".join(texts[i + 1:j])):
                            label.update(range(i, j + 1))
                for i in label:
                    ids = {id(c) for c in runs[i]}
                    chars = [c for c in chars if id(c) not in ids]
                    near = [c for c in near if id(c) not in ids]
            # Headings drawn on a shaded bar (a monster's name) aren't table text.
            inside = [c for c in chars if t.x0 - 2 <= (c.x0 + c.x1) / 2 <= t.x1 + 2
                      and t.bottom - 1 <= baseline(c) + c.size * 0.3 <= t.top + 1
                      and not role_of(edition, c.fontname.split("+")[-1], round(c.size, 1)).startswith("h")]
            # A shaded box of running text is a sidebar, not a table: leave it to the text.
            body = sum(1 for c in inside if c.fontname.split("+")[-1].startswith("Cambria"))
            if inside and body > len(inside) / 2:
                continue
            md = table_markdown(t, inside, edition)
            ids = {id(c) for c in inside}
            chars = [c for c in chars if id(c) not in ids]
            if md:
                line = Line(pno, t.top, t.x0, t.x1, [Span("table", md, t.x0, t.x1)])
                lines.append(line)
        rows: dict[float, list] = {}
        for ch in chars:
            rows.setdefault(baseline(ch), []).append(ch)
        for base, row in rows.items():
            row.sort(key=lambda c: c.x0)
            # Split the row where there's a wide gap: the two columns, or the cells of a table.
            groups, cur = [], [row[0]]
            for prev, ch in zip(row, row[1:]):
                gap = ch.x0 - prev.x1
                gutter = prev.x1 <= mid + 2 and ch.x0 >= mid - 2 and gap > 4
                if gutter or gap > max(prev.size, ch.size) * 1.6:
                    groups.append(cur)
                    cur = [ch]
                else:
                    cur.append(ch)
            groups.append(cur)
            for g in groups:
                line = Line(pno, base, g[0].x0, g[-1].x1, spans_of(g, edition))
                line.boxed = any(id(c) in boxed for c in g)
                if re.fullmatch(r"\d+", line.text.strip()) and base < 60:
                    continue  # a page number
                if line.text.strip() and line.role != "skip":
                    lines.append(line)
        out += order_page(lines, mid)
    return out


def order_page(lines: list[Line], mid: float) -> list[Line]:
    """Reading order for one page: bands separated by lines spanning both columns; in each band
    the left column, then the right. Each line learns its column and that column's right margin
    (to tell a paragraph's last, short line from a full one)."""
    lines.sort(key=lambda l: -l.base)
    wide = [l for l in lines if l.x0 < mid - 30 and l.x1 > mid + 30]
    out, band = [], []
    margins = {}
    for col, part in ((0, [l for l in lines if l.x1 <= mid + 10]), (1, [l for l in lines if l.x0 >= mid - 10])):
        ends = sorted(l.x1 for l in part)
        margins[col] = ends[int(len(ends) * 0.9)] if ends else mid
    margins[2] = max(margins.values())

    def flush():
        left = [l for l in band if l.x0 < mid - 10]
        right = [l for l in band if l.x0 >= mid - 10]
        for col, part in ((0, left), (1, right)):
            for l in sorted(part, key=lambda l: (-l.base, l.x0)):
                l.col, l.margin = col, margins[col]
                out.append(l)

    for line in lines:
        if line in wide:
            flush()
            band = []
            line.col, line.margin = 2, margins[2]
            out.append(line)
        else:
            band.append(line)
    flush()
    return out


# --------------------------------------------------------------------------- Markdown


MARK = {"bold": "**", "italic": "_", "bolditalic": "**_"}
CLOSE = {"bold": "**", "italic": "_", "bolditalic": "_**"}


def render(spans: list[tuple[str, str]]) -> str:
    """Spans of (role, text) as Markdown, the emphasis markers kept off the surrounding spaces."""
    merged: list[list[str]] = []
    for role, text in spans:
        role = role if role in MARK else "body"
        if merged and merged[-1][0] == role:
            merged[-1][1] += text
        elif merged and not text.strip():
            merged[-1][1] += text
        else:
            merged.append([role, text])
    out = []
    for role, text in merged:
        if role == "body" or not text.strip():
            out.append(text)
            continue
        lead = text[: len(text) - len(text.lstrip())]
        trail = text[len(text.rstrip()):]
        out.append(f"{lead}{MARK[role]}{text.strip()}{CLOSE[role]}{trail}")
    return re.sub(r" {2,}", " ", "".join(out)).strip()


# Compounds the SRDs hyphenate that only ever come at a line's end, so the text alone can't tell
# them from a word broken into syllables ("battle-field" is "battlefield").
COMPOUNDS = {"all-night", "briar-choked", "fast-talk", "fog-shrouded", "life-threatening", "long-dead",
             "mud-filled", "nine-course", "real-world", "single-use", "white-hot"}


def keeps_hyphen(before: str, after: str, words: set[str]) -> bool:
    """Whether a line ending in a hyphen (`before`) and the next line (`after`) are a compound
    broken at its hyphen, to keep it, rather than a word broken into syllables ("abil-", "ity").
    It is when it follows a number ("15-foot"), when the word is seen hyphenated elsewhere
    ("half-orc") and never whole, starts with
    "self-", is one of a longer chain ("10-foot-cube", "hand-to-hand"; not "foul-smell-ing"), or is in
    COMPOUNDS. (In a table, with no `words`, a chain's next piece is a word if it's over three
    letters.)"""
    if re.search(r"\d-\s*$", before):
        return True  # ("15-" "foot radius")
    m = re.search(r"(-?)([A-Za-z]+)-\s*$", before)
    n = re.match(r"^\s*([a-z]+)(-?)", after)
    if not m or not n:
        return False
    whole, hyphenated = f"{m.group(2)}{n.group(1)}".lower(), f"{m.group(2)}-{n.group(1)}".lower()
    if whole in words:
        return False
    return (hyphenated in words or hyphenated in COMPOUNDS or m.group(2).lower() == "self"
            or bool(m.group(1)) and (n.group(1) in words if words else len(n.group(1)) > 3)
            or bool(n.group(2)))


class Writer:
    """Lines to Markdown blocks: headings, paragraphs, lists and tables."""

    def __init__(self, lines: list[Line], in_box: bool = False):
        self.lines = lines
        self.in_box = in_box
        self.words = self._words(lines)
        self.blocks: list[str] = []
        self.para: list[tuple[str, str]] = []
        self.prev: Line | None = None
        self.after_para: list[str] = []  # tables met mid-paragraph, to follow it
        self.after_section: list[str] = []  # sidebars met mid-section, to follow it

    @staticmethod
    def _words(lines):
        """The words of the text, less the pieces of words broken at a line's end."""
        words, broken = set(), False
        for l in lines:
            if l.text.startswith("|"):
                continue  # (a table, its words already joined up)
            found = re.findall(r"[A-Za-z][A-Za-z'’-]*[A-Za-z]-?", l.text.strip())
            if broken and found:
                found = found[1:]
            broken = l.text.rstrip().endswith("-")
            words.update(w.lower() for w in found if not w.endswith("-"))
        return words

    def _join(self, text: str) -> None:
        """Add a line's text to the paragraph, mending a word hyphenated at the line break."""
        spans = self.cur_spans
        broken = self.para and re.search(r"\w-$", self.para[-1][1].rstrip())
        if broken and re.match(r"^[a-z]", text.lstrip()):
            role, last = self.para[-1]
            keep = keeps_hyphen(last, text, self.words)
            self.para[-1] = (role, last.rstrip() if keep else last.rstrip()[:-1])
            spans = [(spans[0][0], spans[0][1].lstrip())] + spans[1:] if spans else spans
        elif broken and re.match(r"^[A-Z0-9]", text.lstrip()):  # ("Shape-" "Shift", "10-foot-by-" "10-foot")
            self.para[-1] = (self.para[-1][0], self.para[-1][1].rstrip())
            spans = [(spans[0][0], spans[0][1].lstrip())] + spans[1:] if spans else spans
        elif self.para and not self.para[-1][1].endswith(" "):
            self.para.append(("body", " "))
        self.para.extend(spans)

    def flush(self):
        if self.para:
            text = render(self.para)
            if text:
                self.blocks.append(text)
        self.para = []
        self.blocks += self.after_para
        self.after_para = []

    def end_section(self):
        self.flush()
        self.blocks += self.after_section
        self.after_section = []

    def new_paragraph(self, line: Line) -> bool:
        prev = self.prev
        if prev is None or not self.para:
            return True
        if prev.role.startswith("h"):
            return True
        text = line.text
        if text.startswith(" ") or text.lstrip().startswith("•"):
            return True
        same_column = prev.page == line.page and prev.col == line.col
        if same_column and prev.base - line.base > 17:
            return True
        # The SRDs' text is ragged, not justified, and each paragraph after the first in a
        # section starts indented (which reads as a leading space): a short line isn't a sign.
        ended = re.search(r"[.:!?)”\]]\s*$", prev.text) is not None
        first = next((s for s in line.spans if s.text.strip()), None)
        # A label in bold starts a paragraph after a sentence; one in bold italics (a trait's or
        # an action's name) always does.
        if first is not None and (first.role == "bolditalic" or (first.role == "bold" and ended)):
            return True
        # A stat block's spell list: a line for each level or use ("3rd level (3 slots):", "At will:").
        if re.match(r"\s*(Cantrips \(at will\)|At will:|\d+/day( each)?:|\d+(st|nd|rd|th) level \()", text, re.I):
            return True
        # After a line all in italics (a spell's level and school, an item's type): a new one.
        def italic(l: Line) -> bool:
            return all(s.role == "italic" for s in l.spans if s.text.strip())
        return italic(prev) and not italic(line)

    def run(self) -> str:
        lines = self.lines
        i = 0
        while i < len(lines):
            line = lines[i]
            if line.boxed and not self.in_box:
                # A sidebar: written on its own, and put after the section it interrupts, so a
                # paragraph it splits (across a column break) joins back up.
                j = i
                while j < len(lines) and lines[j].boxed and lines[j].page == line.page:
                    j += 1
                sub = Writer(lines[i:j], in_box=True)
                sub.words = self.words
                self.after_section.append(sub.run().strip())
                i = j
                continue
            if line.role == "table" and self.para and not re.search(r"[.:!?)”]\s*$", render(self.para)):
                # A table that splits a sentence goes after the paragraph.
                self.after_para.append(line.text)
                i += 1
                continue
            if line.role == "table":
                self.flush()
                last = self.blocks[-1] if self.blocks else ""
                width = line.text.split("\n")[1].count("---")
                if (self.prev is not None and self.prev.role == "table" and last.startswith("|")
                        and last.split("\n")[1].count("---") == width):
                    # The same table carried on (past a column or page break, or a gap in the
                    # shading): its first row is a row of the table, not a header.
                    rows = line.text.split("\n")
                    repeated = rows[0] == last.split("\n")[0]  # the header again, atop the next column
                    joined = (last + "\n" + "\n".join(([] if repeated else [rows[0]]) + rows[2:])).split("\n")
                    # (a row wrapped past the break goes back on the end of its row)
                    start = max(i for i, l in enumerate(joined) if not l.startswith("|")) + 1 if "" in joined else 0
                    body = merge_wrapped([_cells(l) for l in joined[start:start + 1] + joined[start + 2:]])
                    self.blocks[-1] = "\n".join(joined[:start] + ["| " + " | ".join(body[0]) + " |", joined[start + 1]]
                                                 + ["| " + " | ".join(r) + " |" for r in body[1:]])
                else:
                    self.blocks.append(line.text)
                self.prev = line
                i += 1
                continue
            row = self._row_at(i)
            if row > 1:
                i = self._table(i)
                continue
            role = line.role
            if role.startswith("h"):
                level = int(role[1])
                text = line.text.strip()
                if re.search(r"[a-z][A-Z]", text):
                    text = text.title()  # small capitals that come through as "ExcEptions supErsEdE"
                if level == 6 and self.para and not re.search(r"[.:!?)”]\s*$", render(self.para)):
                    # A table's caption at the foot of a column, mid-sentence: after the paragraph
                    # (which goes on as if the caption weren't there).
                    self.after_para.append(f"###### {text}")
                    i += 1
                    continue
                prev = self.prev
                if (prev is not None and prev.role == role and not self.para and self.blocks
                        and self.blocks[-1].startswith("#" * level + " ") and prev.page == line.page
                        and prev.col == line.col and prev.base - line.base < (45 if level <= 2 else 30)):
                    self.blocks[-1] += " " + text  # a heading wrapped onto a second line
                else:
                    self.end_section()
                    self.blocks.append(f"{'#' * level} {text}")
                self.prev = line
                i += 1
                continue
            if self.new_paragraph(line):
                self.flush()
            self.cur_spans = [(s.role, s.text) for s in line.spans]
            if line.text.lstrip().startswith("•"):
                self.cur_spans[0] = (self.cur_spans[0][0], "- " + self.cur_spans[0][1].lstrip().lstrip("•").lstrip())
            self._join(self.cur_spans[0][1] if self.cur_spans else "")
            self.prev = line
            i += 1
        self.end_section()
        return "\n\n".join(place_captions([side_by_side(b) for b in self.blocks if b])) + "\n"

    # Tables: two or more pieces of text on one baseline in one column are a table row.

    def _row_at(self, i: int) -> int:
        line = self.lines[i]
        n = 1
        for other in self.lines[i + 1:i + 12]:
            if other.page == line.page and other.col == line.col and abs(other.base - line.base) < 1:
                n += 1
            else:
                break
        return n

    def _table(self, i: int) -> int:
        self.flush()
        lines = self.lines
        rows: list[list[Line]] = []
        j = i
        while j < len(lines):
            n = self._row_at(j)
            line = lines[j]
            if n > 1:
                rows.append(lines[j:j + n])
                j += n
                continue
            # One piece of text between rows: a cell wrapped onto a second line, if it's close below.
            if rows and line.page == rows[-1][0].page and line.col == rows[-1][0].col \
                    and 0 < rows[-1][0].base - line.base < 13 and not line.role.startswith("h") \
                    and j + 1 < len(lines):
                rows.append([line])
                j += 1
                continue
            break
        starts: list[float] = []
        for x in sorted(c.x0 for r in rows if len(r) > 1 for c in r):
            if not starts or x - starts[-1] > 8:
                starts.append(x)
        table: list[list[str]] = []
        for r in rows:
            cells = [""] * len(starts)
            for c in r:
                k = max((k for k, x in enumerate(starts) if x <= c.x0 + 4), default=0)
                cells[k] = join_lines(cells[k], render([(s.role, s.text) for s in c.spans]))
            if len(r) == 1 and table:
                k = cells.index(next(c for c in cells if c)) if any(cells) else 0
                table[-1][k] = join_lines(table[-1][k], cells[k])
            else:
                table.append(cells)
        table = compact(table)
        width = len(table[0])
        out = ["| " + " | ".join(table[0]) + " |", "|" + "---|" * width]
        out += ["| " + " | ".join(r) + " |" for r in table[1:]]
        self.blocks.append("\n".join(out))
        self.prev = lines[j - 1]
        return j


def place_captions(blocks: list[str]) -> list[str]:
    """Put a table's caption back with it. A caption at the foot of a column whose table starts
    the next one comes through on its own, followed by a heading or a list rather than its table.
    It goes with the next table that has no caption of its own (and no other caption between);
    the two go after the paragraph that refers to "the <caption> table", if one does before the
    table, or else the caption goes above the table."""

    def caption(b: str) -> bool:
        return b.startswith("###### ") and "\n" not in b  # (a sidebar, with its text, doesn't count)

    blocks = list(blocks)
    i = 0
    while i < len(blocks):
        block = blocks[i]
        nxt = blocks[i + 1] if i + 1 < len(blocks) else ""
        if caption(block) and (nxt.startswith(("#", "- ")) or not nxt):
            table = None
            for j in range(i + 1, min(i + 20, len(blocks))):
                if caption(blocks[j]):
                    break
                if blocks[j].startswith("|") and not re.search(r"table below|following table", blocks[j - 1]):
                    table = j  # (a table its paragraph introduces is that paragraph's own)
                    break
            if table is not None:
                name = block[7:].strip().lower()
                mentions = [k for k in range(max(0, i - 6), table) if k != i
                            and not blocks[k].startswith(("#", "|")) and f"{name} table" in blocks[k].lower()]
                mention = mentions[-1] if mentions else None
                if mention is None:
                    blocks.insert(table, block)
                    del blocks[i]
                else:
                    moved = [block, blocks[table]]
                    for k in sorted((i, table), reverse=True):
                        del blocks[k]
                    at = mention + 1 - sum(1 for k in (i, table) if k < mention)
                    blocks[at:at] = moved
                    if mention > i:
                        continue  # what's now at i hasn't been looked at
                    i += 1
                    continue
        i += 1
    return blocks


def fractions(text: str) -> str:
    """"1½" as the SRD 5.2.1 sets it, a 1 and a small "1/2", which come through as "11/2"."""
    return re.sub(r"\b11/2\b", "1½", text)


def to_markdown(pdf: Path, edition: str, pages: list[int] | None = None) -> str:
    return fractions(Writer(read_lines(pdf, edition, pages)).run())


if __name__ == "__main__":
    args = sys.argv[1:]
    debug = "--lines" in args
    args = [a for a in args if a != "--lines"]
    if len(args) not in (3, 4):
        print(__doc__)
        raise SystemExit(2)
    edition, pdf, out = args[0], Path(args[1]), Path(args[2])
    pages = [int(p) for p in args[3].split(",")] if len(args) > 3 else None
    if debug:
        for line in read_lines(pdf, edition, pages):
            print(line.page, f"{line.base:6.1f} {line.x0:5.1f}-{line.x1:5.1f}", line.role, "|",
                  " ‖ ".join(f"{s.role}:{s.text}" for s in line.spans))
    else:
        out.write_text(to_markdown(pdf, edition, pages), encoding="utf-8")
        print(f"wrote {out}")
