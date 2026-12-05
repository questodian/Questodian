# Bundled data

[Documentation](../README.md) › Bundled data

`data/` holds what ships inside the app:

| File | What it is | Built by |
|---|---|---|
| `srd.json.gz` | SRD 5.1 (2014 rules) | `scripts/build_srd.py` |
| `srd-2024.json.gz` | SRD 5.2.1 (2024 rules) | `scripts/build_srd_2024.py` |
| `rules-2024.json.gz` | The character builder's rules data | `scripts/build_rules_2024.py` |

Rules, numbers and stat blocks in the app come from these files, for the campaign's edition,
never from memory. `crates/core/src/srd.rs` loads and searches the SRD files;
`crates/core/src/builder.rs` loads the rules data and lays the user's edits over it.

## The SRD files

Both are read from the official SRD PDFs, published by Wizards of the Coast under CC BY 4.0:

- SRD 5.1: https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf
- SRD 5.2.1: https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf

`scripts/srd_pdf.py` turns a PDF into Markdown (headings, paragraphs, lists, tables and the
sidebars, put back together across page and column breaks). `scripts/srd_markdown.py` splits that
into sections and makes the rules chapters into entries, and `scripts/srd_2014_text.py` and
`scripts/srd_2024_text.py` read the spells, magic items, monsters and the rest. The numbers the app
uses (a monster's AC and challenge, a spell's level and range) are read from the same text.

[5e-bits/5e-database](https://github.com/5e-bits/5e-database) (MIT) supplies:
- each entry's id, so links, encounters and sheets that point at an entry keep working;
- what the PDFs don't list with each entry: a spell's classes in SRD 5.1, and the 2014 classes'
  and races' numbers (hit die, spell slots, speed);
- the 2014 equipment and conditions, and the short lists (skills, languages, damage types and so
  on). The 2024 equipment is read from the PDF's tables.

The converter needs pdfminer.six:

```bash
pip install pdfminer.six
```

```bash
git clone --depth 1 https://github.com/5e-bits/5e-database.git
```

```bash
python3 scripts/build_srd.py path/to/5e-database path/to/SRD_CC_v5.1.pdf
```

```bash
python3 scripts/build_srd_2024.py path/to/5e-database path/to/SRD_CC_v5.2.1.pdf
```

Converting a PDF takes about half a minute. To try changes to a build script without waiting, save the
Markdown once and give the script that instead of the PDF:

```bash
python3 scripts/srd_pdf.py 5.1 path/to/SRD_CC_v5.1.pdf srd51.md
```

The PDFs' Multiclassing sections are laid out in a way the converter can't read reliably, so
they're transcribed by hand into `scripts/srd_sections/` (its README lists them), and both scripts
add them as rules entries.

Each file is a list of entries (category, name, summary, tags, a Markdown body, and a `data` object
with the numbers features need), plus the licence attribution and `aliases`: ids an earlier build
gave that now lead to another entry (`monsters/werewolf-wolf` to `monsters/werewolf` in 2024, where
the SRD prints one stat block for every form; `equipment/spellbook` to the Wizard, the only place
SRD 5.2.1 describes a spellbook). `srd.rs` follows them. The build stops if an id from
5e-database would no longer find anything.

After a rebuild, check what changed before committing: compare the entries and their `data` with
the previous file. Known conversion errors are listed in
[Troubleshooting](../guide/troubleshooting.md#known-issues). Fix them in the scripts and rebuild,
rather than editing the file by hand.

## The character builder's rules data

`rules-2024.json.gz` holds:
- classes with their level tables;
- species, backgrounds and feats;
- skills, point-buy costs, the standard array and starting gear.

Most of it is from SRD 5.2.1. It's built from a character sheet the project owner keeps
privately:

```bash
python3 scripts/build_rules_2024.py path/to/character-sheet
```

Each class also has its multiclassing facts from SRD 5.2.1: `primary_abilities` (with
`primary_any` for the Fighter's Strength or Dexterity) and `multiclass`, what it gives as a later
class. They're in `scripts/build_rules_2024.py` (`MULTICLASS`). Like every field, an edit
must have them: one saved without them (from before they existed) is passed over, and the class
needs editing again. A test (`builder.rs`) checks every class's against the SRD's own words. Edits
that arrive from another device without the shape the builder reads are passed over too.

Anyone can change it in the app instead (**Characters → Rules data**). Those edits are stored in
the database (`rule_overrides`), included in backups, and checked against the shape of the bundled
data before they're used.

Some backgrounds and origin feats in it aren't in the SRD. They're there by the project owner's
choice, marked `"srd": false`, and tagged "not SRD" on the Rules data page. Don't add other non-SRD
content without asking.

## Licence

The SRD 5.1 and 5.2.1 are © Wizards of the Coast LLC, under the Creative Commons Attribution 4.0
International License. The attribution is in the README and in each SRD file's `meta`. Don't add
Wizards of the Coast product identity (names, logos, settings that aren't in the SRD).
