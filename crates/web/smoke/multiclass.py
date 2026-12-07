"""The character builder's multiclassing screens in a real (headless) Chromium, on the app as
`questodian serve` runs it: levelling up into a second class, each class's spells held to its
own limits, and one Fighting Style per class.

    npm run build --prefix frontend && cargo build --release -p questodian-cli
    uv run --with playwright python crates/web/smoke/multiclass.py

The rules themselves are unit-tested (frontend/src/lib/builder.test.ts); this checks the sheet
shows them and can't be clicked or typed past them. It starts its own server on an empty data
folder: QUESTODIAN_BIN (default target/release/questodian), PORT (default a free one) and
WEB_DIR (default the server's own, frontend/dist). Uses Playwright's Chromium (`playwright
install chromium` once, or set CHROMIUM to a browser). Exits non-zero if a check fails.
"""

import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[3]
failures = []


def check(what, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + what + (f": {detail}" if detail else ""))
    if not ok:
        failures.append(what)


def expecting(what, assertion):
    """A check made with Playwright's expect, which waits for the page to catch up."""
    try:
        assertion()
        check(what, True)
    except AssertionError as e:
        check(what, False, str(e).strip().splitlines()[0])


def build(classes, base, **more):
    return {
        "classes": [{"name": n, "level": lvl, "subclass": ""} for n, lvl in classes],
        "method": "point_buy",
        "base": base,
        **more,
    }


def main():
    binary = Path(os.environ.get("QUESTODIAN_BIN") or ROOT / "target" / "release" / "questodian")
    if not binary.exists():
        sys.exit("Build it first: npm run build --prefix frontend && cargo build --release -p questodian-cli")
    port = int(os.environ.get("PORT") or 0)
    if not port:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
    data = tempfile.mkdtemp()
    args = [str(binary), "--data-dir", data, "serve", "--port", str(port), "--no-browser"]
    if os.environ.get("WEB_DIR"):
        args += ["--web-dir", os.environ["WEB_DIR"]]
    server = subprocess.Popen(args, stdout=subprocess.DEVNULL)
    url = f"http://127.0.0.1:{port}/"
    try:
        for _ in range(60):
            try:
                urllib.request.urlopen(url + "api/meta", timeout=1)
                break
            except OSError:
                time.sleep(0.5)
        else:
            sys.exit("The server didn't start")
        run(url)
    finally:
        server.terminate()
        server.wait(timeout=10)


def run(url):
    def api(method, path, body=None):
        req = urllib.request.Request(url + "api/" + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                     headers={"content-type": "application/json"} if body is not None else {})
        with urllib.request.urlopen(req) as r:
            return json.loads(r.read())

    def character(name, b, spells=()):
        return api("POST", "characters", {"name": name, "build": b,
                                          "spellcasting": {"spells": list(spells)}})["id"]

    def saved(what, cid, part, want):
        """Waits (up to 10 s) for the sheet's autosave to reach the server with `part` of the
        character as wanted."""
        for _ in range(50):
            got = part(api("GET", f"characters/{cid}"))
            if got == want:
                return check(what, True)
            time.sleep(0.2)
        check(what, False, f"{got!r}, wanted {want!r}")

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None)
        page = browser.new_page(viewport={"width": 1400, "height": 1000})
        errors = []
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append(str(e)))

        def toast(text):
            return page.locator("#toasts").get_by_text(text, exact=True)

        def open_sheet(cid):
            page.goto(url + f"characters/{cid}")
            page.get_by_role("button", name="Level up", exact=True).wait_for(timeout=30000)

        # ---------------------------------------------------------------- level up into a second class
        fighter = character("Fighter to Wizard", build([("Fighter", 1)], {"str": 15, "dex": 8, "con": 14, "int": 13, "wis": 8, "cha": 8}))
        open_sheet(fighter)
        saved("a Fighter 1 opens worked out: 1d10, 12 HP", fighter, lambda c: (c["hit_dice"]["total"], c["hp"]["max"]), ("1d10", 12))
        page.get_by_role("button", name="Level up", exact=True).click()
        dialog = page.locator("dialog[open]")
        expecting("the level-up dialog opens on the class you have", lambda: expect(dialog.get_by_text("Fighter 1 → 2", exact=True)).to_be_visible())
        dialog.get_by_role("button", name="+ Add a class").click()
        level_up = dialog.get_by_role("button", name="Level up", exact=True)
        expecting("Level up waits for a new class to be picked", lambda: expect(level_up).to_be_disabled())
        new_class = dialog.get_by_role("group", name="New class")
        expecting("the classes you have aren't offered again", lambda: expect(new_class.get_by_role("button", name=re.compile(r"^Fighter\b"))).to_have_count(0))
        new_class.get_by_role("button", name=re.compile(r"^Wizard\b")).click()
        expecting("the new class's Hit Die is offered: d6, 4 + 2", lambda: expect(dialog.get_by_text("Take the fixed value: 4 +2 = 6 HP")).to_be_visible())
        expecting("what a later class gives is said", lambda: expect(dialog.get_by_text("As a later class, Wizard gives only its Hit Point Die", exact=False)).to_be_visible())
        level_up.click()
        dialog.get_by_role("heading", name="Welcome to level 2!").wait_for(timeout=10000)
        dialog.get_by_role("button", name="Done").click()
        classes = page.get_by_role("group", name="Classes")
        expecting("the sheet lists both classes, the first one first",
                  lambda: (expect(classes.get_by_label("Class 1")).to_have_value("Fighter"), expect(classes.get_by_label("Class 2")).to_have_value("Wizard")))
        expecting("the level line reads Fighter 1 / Wizard 1", lambda: expect(page.locator(".level-line").get_by_text("Fighter 1 / Wizard 1", exact=True)).to_be_visible())
        hit_dice = page.locator(".field", has=page.locator("span", has_text=re.compile("^Hit dice$"))).locator("strong")
        expecting("Hit Dice are kept apart by size: 1d10 + 1d6", lambda: expect(hit_dice).to_have_text("1d10 + 1d6"))
        expecting("a Hit Die of each size can be spent",
                  lambda: (expect(page.get_by_role("button", name="Roll d10")).to_be_visible(), expect(page.get_by_role("button", name="Roll d6")).to_be_visible()))
        saved("it's saved: Fighter 1 / Wizard 1, 1d10 + 1d6 (2 left), 18 HP", fighter,
              lambda c: ([(k["name"], k["level"]) for k in c["classes"]], c["hit_dice"], c["hp"]["max"]),
              ([("Fighter", 1), ("Wizard", 1)], {"total": "1d10 + 1d6", "remaining": 2, "by_die": {"d10": 1, "d6": 1}}, 18))

        # Levelling a class you have: the dialog offers each, and the Hit Dice follow.
        page.get_by_role("button", name="Level up", exact=True).click()
        pick = dialog.get_by_role("group", name="Class to level up")
        expecting("with two classes, it opens on the last one taken",
                  lambda: expect(pick.get_by_role("button", name="Wizard 1 → 2")).to_have_attribute("aria-pressed", "true"))
        pick.get_by_role("button", name="Fighter 1 → 2").click()
        expecting("the Fighter's Hit Die is offered: d10, 6 + 2", lambda: expect(dialog.get_by_text("Take the fixed value: 6 +2 = 8 HP")).to_be_visible())
        dialog.get_by_role("button", name="Level up", exact=True).click()
        dialog.get_by_role("button", name="Done").click()
        expecting("Fighter 2 / Wizard 1, 2d10 + 1d6",
                  lambda: (expect(page.locator(".level-line").get_by_text("Fighter 2 / Wizard 1", exact=True)).to_be_visible(), expect(hit_dice).to_have_text("2d10 + 1d6")))
        saved("it's saved: 2d10 + 1d6, 26 HP", fighter, lambda c: (c["hit_dice"]["total"], c["hp"]["max"]), ("2d10 + 1d6", 26))

        # ---------------------------------------------------------------- spells: each class to its own level
        # Ranger 4 prepares up to level 1 and Sorcerer 3 up to level 2 (as if single-classed), though
        # their combined slots go higher. Darkvision is a level 2 spell on both lists. One comes in
        # already prepared for the Ranger, as an import or an old save could have it.
        # Point buy, with 13 in each class's primary ability (Multiclassing) and Constitution 14.
        scores = {"str": 8, "dex": 13, "con": 14, "int": 8, "wis": 13, "cha": 13}
        darkvision = {"name": "Darkvision", "level": 2, "prepared": True, "notes": "", "srd_id": "spells/darkvision", "class": "Ranger"}
        rs = character("Ranger and Sorcerer", build([("Ranger", 4), ("Sorcerer", 3)], scores), [darkvision])
        open_sheet(rs)
        rows = page.locator("section.panel", has=page.get_by_role("heading", name="Spells", exact=True)).locator("tbody tr")
        expecting("a Ranger spell above Ranger 4's level is named as a problem",
                  lambda: expect(page.get_by_text("Ranger can only have spells up to level 1: Darkvision (2).", exact=True)).to_be_visible())
        def of_class(cls):  # the rows whose spell is for this class
            return rows.filter(has=page.locator(f"select[aria-label=\"Spell's class\"]:has(option[value={cls}]:checked)"))
        # Darkvision's row: the Ranger also has Favored Enemy's spell, always prepared.
        panel = page.locator("section.panel", has=page.get_by_role("heading", name="Spells", exact=True))
        ranger_dv = panel.get_by_role("row", name=re.compile(r"\bDarkvision\b")).filter(
            has=page.locator("select[aria-label=\"Spell's class\"]:has(option[value=Ranger]:checked)"))
        prepared = ranger_dv.get_by_label("Prepared", exact=True)
        # Opening a sheet changes nothing behind the player's back: it stays prepared, and is listed.
        expecting("one that came in prepared stays prepared, listed as a problem", lambda: expect(prepared).to_be_checked())
        saved("and opening the sheet didn't change it", rs, lambda c: [(s["class"], s["prepared"]) for s in c["spellcasting"]["spells"] if s["name"] == "Darkvision"], [("Ranger", True)])
        prepared.uncheck()
        expecting("unprepared, it can't be prepared again",
                  lambda: (expect(prepared).not_to_be_checked(), expect(prepared).to_be_disabled(),
                           expect(prepared).to_have_attribute("title", "Ranger 4 can prepare spells up to level 1: this one is level 2")))
        saved("and that's saved", rs, lambda c: [(s["class"], s["prepared"]) for s in c["spellcasting"]["spells"] if s["name"] == "Darkvision"], [("Ranger", False)])
        expecting("its level and class can't be changed on the sheet",
                  lambda: (expect(ranger_dv.get_by_label("Spell level")).to_be_disabled(), expect(ranger_dv.get_by_label("Spell's class")).to_be_disabled()))

        # The picker opens on the class's whole list up to the level it can have (summaries read
        # "Level 1 abjuration"); waiting for a spell on it means the search has answered.
        picker = page.locator("dialog[open]")
        found = picker.locator(".pick-list")
        above = re.compile(r"^Level [2-9] ")
        page.get_by_role("button", name="+ Ranger spell").click()
        found.get_by_text("Cure Wounds", exact=True).wait_for(timeout=10000)
        expecting("the Ranger's list offers only spells up to level 1",
                  lambda: (expect(found.get_by_text(above)).to_have_count(0), expect(found.get_by_text("Darkvision", exact=True)).to_have_count(0)))
        expecting("it's the Ranger's list, with no switch to show other classes' spells",
                  lambda: (expect(picker.get_by_role("heading", name="Add a Ranger spell")).to_be_visible(),
                           expect(picker.get_by_label("Only Ranger spells")).to_have_count(0)))
        picker.get_by_placeholder("Search spells…").fill("Chromatic Orb")
        expecting("another class's spell isn't on it", lambda: expect(found.get_by_text("Chromatic Orb", exact=True)).to_have_count(0))
        picker.get_by_role("button", name="Close").click()
        # (Hunter's Mark is Favored Enemy's, on the sheet from the start.)
        check("and nothing is added", sorted(rows.locator("input[aria-label='Spell name']").evaluate_all("l => l.map(i => i.value)")) == ["Darkvision", "Hunter’s Mark"])

        page.get_by_role("button", name="+ Sorcerer spell").click()
        found.get_by_text("Darkvision", exact=True).wait_for(timeout=10000)
        expecting("the Sorcerer's list goes up to level 2", lambda: expect(found.get_by_text(above).first).to_have_text(re.compile("^Level 2 ")))
        found.get_by_text("Darkvision", exact=True).click()
        expecting("and adds Darkvision", lambda: expect(toast("Added Darkvision")).to_be_visible())
        picker.get_by_role("button", name="Close").click()
        sorc_dv = of_class("Sorcerer")
        expect(sorc_dv).to_have_count(1)
        sorc_dv.get_by_label("Prepared", exact=True).check()
        expecting("and a Sorcerer 3 can prepare it", lambda: expect(sorc_dv.get_by_label("Prepared", exact=True)).to_be_checked())
        saved("it's saved: Darkvision unprepared for the Ranger, prepared for the Sorcerer", rs,
              lambda c: [(s["name"], s["class"], s["prepared"]) for s in c["spellcasting"]["spells"]],
              [("Hunter’s Mark", "Ranger", True), ("Darkvision", "Ranger", False), ("Darkvision", "Sorcerer", True)])

        # Typed by hand: a spell with no SRD entry is held to the same limits.
        page.locator("section.panel", has=page.get_by_role("heading", name="Spells", exact=True)).get_by_role("button", name="+ Add", exact=True).click()
        typed = rows.filter(has=page.locator("input[aria-label='Spell name'][value='']"))
        typed.get_by_label("Spell name").fill("Homebrew Hex")
        typed = rows.filter(has=page.locator("input[aria-label='Spell name'][value='Homebrew Hex']"))
        typed.get_by_label("Spell level").fill("2")
        typed.get_by_label("Spell's class").select_option("Sorcerer")
        typed.get_by_label("Prepared", exact=True).check()
        expecting("a typed level 2 Sorcerer spell can be prepared", lambda: expect(typed.get_by_label("Prepared", exact=True)).to_be_checked())
        typed.get_by_label("Spell's class").select_option("Ranger")
        expecting("moved to the Ranger, it's unprepared and can't be prepared",
                  lambda: (expect(typed.get_by_label("Prepared", exact=True)).not_to_be_checked(), expect(typed.get_by_label("Prepared", exact=True)).to_be_disabled()))
        typed.get_by_label("Spell's class").select_option("Sorcerer")
        typed.get_by_label("Prepared", exact=True).check()
        typed.get_by_label("Spell level").fill("3")
        expecting("typed up to level 3, the Sorcerer's is unprepared too",
                  lambda: (expect(typed.get_by_label("Prepared", exact=True)).not_to_be_checked(), expect(typed.get_by_label("Prepared", exact=True)).to_be_disabled()))
        saved("it's saved unprepared", rs,
              lambda c: [(s["class"], s["level"], s["prepared"]) for s in c["spellcasting"]["spells"] if s["name"] == "Homebrew Hex"], [("Sorcerer", 3, False)])

        # ---------------------------------------------------------------- a Fighting Style per class
        pf = character("Paladin and Fighter", build([("Paladin", 2), ("Fighter", 1)], {"str": 15, "dex": 8, "con": 14, "int": 8, "wis": 8, "cha": 13}))
        open_sheet(pf)
        paladin_style = page.get_by_label("Fighting style (Paladin)")
        fighter_style = page.get_by_label("Fighting style (Fighter)")
        expecting("each class has its own Fighting Style to pick",
                  lambda: (expect(paladin_style).to_have_value(""), expect(fighter_style).to_have_value(""),
                           expect(page.locator(".warnings").get_by_text("Pick a Fighting Style for each of Paladin and Fighter.", exact=True)).to_be_visible()))
        paladin_style.select_option("Defense")
        expecting("the Paladin's is greyed out for the Fighter",
                  lambda: (expect(fighter_style.locator("option[value='Defense']")).to_be_disabled(),
                           expect(fighter_style.locator("option[value='Archery']")).to_be_enabled(),
                           expect(page.get_by_text("Not Defense: taken already", exact=True)).to_be_visible()))
        fighter_style.select_option("Archery")
        expecting("and the Fighter's for the Paladin", lambda: expect(paladin_style.locator("option[value='Archery']")).to_be_disabled())
        saved("it's saved: Defense for the Paladin, Archery for the Fighter, each as that class's feature", pf,
              lambda c: (c["build"].get("fighting_styles"), sorted((f["name"], f["source"]) for f in c["features"] if f["name"].startswith("Fighting Style:"))),
              ({"Paladin": "Defense", "Fighter": "Archery"}, [("Fighting Style: Archery", "Fighter"), ("Fighting Style: Defense", "Paladin")]))

        # The same style twice, as an import or a hand-edited file could have it, is called out.
        twice = character("Twice", build([("Paladin", 2), ("Fighter", 1)], {"str": 15, "dex": 8, "con": 14, "int": 8, "wis": 8, "cha": 13},
                                         fighting_style="Defense", fighting_styles={"Paladin": "Defense", "Fighter": "Defense"}))
        open_sheet(twice)
        expecting("the same Fighting Style for both classes is a warning",
                  lambda: expect(page.locator(".warnings").get_by_text("Defense is taken twice: each class's Fighting Style must be a different one.", exact=True)).to_be_visible())

        check("no errors in the console", not errors, "; ".join(errors[:5]))
        browser.close()


if __name__ == "__main__":
    main()
    if failures:
        sys.exit(f"{len(failures)} check(s) failed")
    print("All checks passed")
