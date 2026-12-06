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

Everything in them is read from the PDFs: each spell's classes from SRD 5.1's Spell Lists, the
classes' and races' numbers from their text and tables, the equipment from the PDFs' tables, and
the short lists (skills, languages, damage types and so on) from the chapters that set them out.

A few misprints in the PDFs are corrected, each by the SRD's own rule, before anything is read:
they're listed, with the reason for each, in `MISPRINTS` in `scripts/srd_markdown.py`, and the
build stops if one is no longer found exactly once. `TYPESETTING`, beside it, puts right the few
places where the PDFs' typesetting misleads the converter (a letter set in the wrong font, a
space glyph over a letter, a table header spanning columns, a table carried over a column or page
break, a word broken at a line's end inside italics), each checked against the PDF's own
characters and fonts. SRD 5.2.1's class spell lists leave out Phantasmal Force (Bard, Sorcerer,
Wizard) and Mind Spike (Sorcerer), though both spells' own descriptions name those classes;
`MISPRINTS` adds the rows.

`STANDARD`, after those, evens out wording the PDFs print two ways with no difference in meaning:
straight apostrophes inside words become ’ (as the rest of the text has them), "Concentration up
to" gets its comma, and SRD 5.2.1's four dragons that print "(N XP;" take the "(XP N;" form of
every other stat block. Each is a regular expression with the number of times it must match; the
build stops if the count changes, so a new PDF or converter change is checked by hand.

Layout the converter can't take at face value is handled by hand, with the PDF checked for each:
in SRD 5.1's tables of adventuring gear and tools, which items an indented group (Ammunition,
Artisan's tools, Saddle and so on) holds is set in `GROUPS` in `scripts/srd_2014_text.py`. (The
PDF also indents Disguise kit and Forgery kit under Artisan's tools, out of alphabetical order;
they're tools of their own, with their own descriptions, and kept so.)

The converter needs pdfminer.six:

```bash
pip install pdfminer.six
```

```bash
python3 scripts/build_srd.py path/to/SRD_CC_v5.1.pdf
```

```bash
python3 scripts/build_srd_2024.py path/to/SRD_CC_v5.2.1.pdf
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
SRD 5.2.1 describes a spellbook). `srd.rs` follows them.

An entry keeps the id the previous file gave it (read from `data/` by the build), so links,
encounters and sheets that point at it keep working; a new entry's id is made from its name. The
build stops if two entries would share an id, if an alias leads nowhere, or if an id or alias in
the previous file would no longer find anything: give that id an alias to the entry that now
covers it (for SRD 5.1, in `old_entries` in `build_srd.py`).

Names carry over the same way: an entry the previous file called otherwise keeps those names in
`data.former_names` ("Drow" on SRD 5.1's "Elf, Drow"). Search ranks a former name like the
entry's own, so a `[[Drow]]` link written in a campaign's notes still opens it.

After a rebuild, check what changed before committing: compare the entries and their `data` with
the previous file, and each change with the PDF. Fix conversion errors in the scripts and rebuild,
rather than editing the file by hand.

## The character builder's rules data

`rules-2024.json.gz` holds:
- classes with their level tables, and their subclasses;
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

The spells a class, subclass, species or lineage gives (`granted_spells`: the feature, the level
it comes at, the spells with their SRD ids and levels, a subclass option such as Circle of the
Land's land type, and any free casts) and the SRD's subclasses (`subclasses`) are in the same script
(`CLASS_GRANTS`, `SUBCLASSES`, `LINEAGE_GRANTS`; a subclass's uses, such as Natural Recovery, in
`SUBCLASS_RESOURCES`, checked against its class's text by `subclass_resources_are_srd_features`; the
other lists a class may prepare from, the Bard's Magical Secrets, in `CLASS_LISTS`, checked by
`spell_lists_match_the_srd`; and the spells the player chooses, `spell_choices` on classes,
subclasses, feats and lineages, in `CLASS_CHOICES`, `SUBCLASS_CHOICES`, `FEAT_CHOICES` and
`LINEAGE_CHOICES`, checked against each feature's words by `spell_choices_match_the_srd`; the
Cleric's and Druid's level 1 roles, Divine Order and Primal Order, as `feature_options` in
`FEATURE_OPTIONS`, and the Paladin's and Ranger's Fighting Style options besides the feats, Blessed
and Druidic Warrior, as `style_options` in `STYLE_OPTIONS`, both checked by
`feature_options_match_the_srd`; and the Warlock's Eldritch Invocation options, `invocations`,
read from the SRD's own section by `invocations()` and checked again by
`invocations_match_the_srd`), each spell looked up in `data/srd-2024.json.gz`
(the build stops on one it can't find). A test (`builder.rs`, `granted_spells_match_the_srd`) reads
them from the SRD's own words independently: each subclass's spell table row for row, each class
feature's text, each lineage's row of its table; and every spell a class's text says you "always
have" prepared must be granted. To change only these, without the character sheet:

```bash
python3 scripts/build_rules_2024.py --spells
```

It rewrites the classes', species', subclasses' and feats' granted and chosen spells, the classes',
subclasses' and species' uses (`RESOURCES`, `SUBCLASS_RESOURCES`, `SPECIES_RESOURCES`; a use counted
by an ability modifier that starts later has a `level`, such as the Ranger's Tireless at 10), each
class's and subclass's features with their SRD text (`feature_texts`, read from the class's own
page by `features()`), the species' and lineages' Damage Resistances (`resistances`, checked by
`species_resistances_and_uses_match_the_srd`), and the texts that describe them (the lineages',
Magic Initiate's) in the file already built, and stops if anything else would change. An edit saved
before these fields existed keeps the bundled entry's (`inherit` in `builder.rs`), so leaving the
field out of an edit keeps the bundled spells: to have none, give an empty list.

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
