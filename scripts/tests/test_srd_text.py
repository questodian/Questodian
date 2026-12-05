"""Tests for the SRD builds' text handling: the PDF converter's repairs (srd_pdf.py), the rules
chapters (srd_markdown.py) and the numbers read from the text (srd_2014_text.py).

    python3 -m unittest discover scripts/tests

They need no PDF and no pdfminer.six.
"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import srd_pdf  # noqa: E402
from srd_2014_text import monster_numbers, spell_numbers  # noqa: E402
from srd_2024_text import _tool_fields, _weight  # noqa: E402
from srd_markdown import rules_entries, without  # noqa: E402


class Hyphens(unittest.TestCase):
    words = {"half-orc", "ability", "cube", "fog"}

    def test_a_word_broken_into_syllables_is_joined(self):
        self.assertFalse(srd_pdf.keeps_hyphen("your abil-", "ity score", self.words))

    def test_a_word_seen_whole_is_joined(self):
        self.assertFalse(srd_pdf.keeps_hyphen("the abil-", "ity", self.words | {"abil-ity"}))

    def test_compounds_keep_the_hyphen(self):
        self.assertTrue(srd_pdf.keeps_hyphen("a half-", "orc", self.words))  # seen hyphenated
        self.assertTrue(srd_pdf.keeps_hyphen("is self-", "destructive", self.words))
        self.assertTrue(srd_pdf.keeps_hyphen("a 10-foot-", "cube portion", self.words))
        self.assertTrue(srd_pdf.keeps_hyphen("in hand-", "to-hand combat", self.words))
        self.assertTrue(srd_pdf.keeps_hyphen("with white-", "hot embers", self.words))  # COMPOUNDS

    def test_fractions(self):
        self.assertEqual(srd_pdf.fractions("holds up to 11/2 pints, 1/2 a cup or 211/2 feet"),
                         "holds up to 1½ pints, 1/2 a cup or 211/2 feet")

    def test_a_chain_ending_in_a_suffix_is_joined(self):
        self.assertFalse(srd_pdf.keeps_hyphen("a foul-smell-", "ing cloud", self.words))


class Tables(unittest.TestCase):
    def test_a_wrapped_row_goes_back_on_its_row(self):
        rows = [["d8", "Trait"], ["1", "I idolize a hero, and constantly"], ["", "refer to their deeds."]]
        self.assertEqual(srd_pdf.merge_wrapped(rows),
                         [["d8", "Trait"], ["1", "I idolize a hero, and constantly refer to their deeds."]])
        rows = [["Size", "Breath"], ["Large or", "As a wyrmling"], ["smaller", ""]]
        self.assertEqual(srd_pdf.merge_wrapped(rows)[1], ["Large or smaller", "As a wyrmling"])

    def test_a_row_after_the_header_is_not_merged(self):
        rows = [["**Level**", "**Effect**"], ["", "1"], ["2", "Speed halved"]]
        self.assertEqual(srd_pdf.merge_wrapped(rows), rows)

    def test_a_sidebar_cut_mid_word_is_found(self):
        rows = [["Tiny", "Imp, sprite"], ["Huge", "Fire giant"], ["Despite the collection of mo", "nsters in this"],
                ["book, you might be at a loss fi", "nding the"], ["perfect creature. Fe", "el free"],
                ["to tweak it, ", "Keep in mind."]]
        self.assertEqual(srd_pdf._cut_prose(rows), 2)
        self.assertIsNone(srd_pdf._cut_prose([["1", "Acid"], ["2", "cold damage"], ["3", "fire"], ["4", "force"]]))

    def test_side_by_side_tables_are_parted(self):
        block = ("| Temperature | Wind |\n|---|---|\n| | **Stage** | **Condition** |\n|---|---|\n"
                 "| 1 | Heat wave |\n| 2 | Hot | | | **Stage** | **Condition** |\n|---|---|\n"
                 "| 1 | Calm |\n| 2 | Gale | |")
        self.assertEqual(srd_pdf.side_by_side(block),
                         "###### Temperature\n\n| **Stage** | **Condition** |\n|---|---|\n| 1 | Heat wave |\n| 2 | Hot |"
                         "\n\n###### Wind\n\n| **Stage** | **Condition** |\n|---|---|\n| 1 | Calm |\n| 2 | Gale |")
        plain = "| **d4** | **Effect** |\n|---|---|\n| 1 | Fire |"
        self.assertEqual(srd_pdf.side_by_side(plain), plain)


class Rules(unittest.TestCase):
    lines = ["# Monsters", "Monsters are statted here in a way that's set out below for you to read.",
             "### Size", "Size matters.", "## Monsters (A)", "##### Aboleth", "A stat block.",
             "## Legendary Creatures", "A legendary creature can do things others can't do."]

    def test_whole_sections_go(self):
        self.assertEqual(without(self.lines, whole=(r"Monsters \(\w\)",)),
                         [line for line in self.lines if line not in ("## Monsters (A)", "##### Aboleth", "A stat block.")])

    def test_until_stops_at_that_level_only(self):
        lines = ["# Appendix", "This appendix has the stat blocks of creatures of many kinds.", "### Customizing",
                 "Change them as you like.", "##### Ape", "Stats."]
        [entry] = rules_entries(lines, {"Appendix": {"until": "#####"}}, prefix=False, heading=True)
        self.assertIn("### Customizing", entry["body"])
        self.assertNotIn("Ape", entry["body"])


class Numbers(unittest.TestCase):
    def test_spell(self):
        text = ("_2nd-level illusion (ritual)_\n\n**Casting Time:** 1 reaction, which you take when _you_ fall  \n"
                "**Range:** Self (15-foot cone)  \n**Components:** V, S, M (a bit of honeycomb)  \n"
                "**Duration:** Concentration, up to 1 minute\n\nYou implant a message.")
        self.assertEqual(spell_numbers(text), {
            "level": 2, "school": "Illusion", "ritual": True, "concentration": True,
            "casting_time": "1 reaction, which you take when you fall", "range": "Self (15-foot cone)",
            "duration": "Up to 1 minute", "components": ["V", "S", "M"]})

    def test_monster(self):
        text = ("_Medium humanoid (human, shapechanger), chaotic evil_\n\n**Armor Class** 11 in humanoid form  \n"
                "**Hit Points** 33 (6d8 + 6)  \n**Speed** 30 ft.\n\n"
                "| **STR** | **DEX** | **CON** | **INT** | **WIS** | **CHA** |\n|---|---|---|---|---|---|\n"
                "| 15 (+2) | 8 (−1) | 14 (+2) | 10 (+0) | 11 (+0) | 10 (+0) |\n\n**Challenge** 1/4 (50 XP)")
        self.assertEqual(monster_numbers(text), {
            "cr": 0.25, "cr_label": "1/4", "xp": 50, "type": "humanoid", "size": "Medium", "ac": 11, "hp": 33,
            "hp_roll": "6d8+6", "init_bonus": -1,
            "abilities": {"str": 15, "dex": 8, "con": 14, "int": 10, "wis": 11, "cha": 10}})


class Equipment(unittest.TestCase):
    def test_weight(self):
        self.assertEqual([_weight(w) for w in ("18 lb.", "1½ lb.", "½ lb.", "1/4 lb.", "5 lb. (full)", "—", "Varies")],
                         [18, 1.5, 0.5, 0.25, 5, 0, 0])

    def test_a_tool_box_and_its_overflow(self):
        text = ("| **Ability:** Charisma **Utilize:** Play a known tune (DC 10) **Variants:** Bagpipes (30 GP), dul- | "
                "**Weight:** Varies |\n|---|---|\n\ncimer (25 GP), lute (35 GP)\n\nA tool for music.")
        self.assertEqual(_tool_fields(text), ([("Ability", "Charisma"), ("Utilize", "Play a known tune (DC 10)"),
                                               ("Variants", "Bagpipes (30 GP), dulcimer (25 GP), lute (35 GP)"),
                                               ("Weight", "Varies")], "A tool for music."))


if __name__ == "__main__":
    unittest.main()
