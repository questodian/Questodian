//! The bundled System Reference Document, per rules edition: loading and search.
//!
//! `2014` is SRD 5.1 and `2024` is SRD 5.2.1. Both are compiled into the binary and
//! decompressed the first time they're used.

use std::collections::HashMap;
use std::io::Read;
use std::sync::OnceLock;

use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::schemas::Edition;

const SRD_2014: &[u8] = include_bytes!("../../../data/srd.json.gz");
const SRD_2024: &[u8] = include_bytes!("../../../data/srd-2024.json.gz");

/// Categories in display order, with their labels.
const CATEGORY_LABELS: [(&str, &str); 20] = [
    ("rules", "Rules"),
    ("conditions", "Conditions"),
    ("abilities", "Ability Scores"),
    ("skills", "Skills"),
    ("classes", "Classes"),
    ("races", "Races"),
    ("species", "Species"),
    ("backgrounds", "Backgrounds"),
    ("feats", "Feats"),
    ("spells", "Spells"),
    ("monsters", "Monsters"),
    ("equipment", "Equipment"),
    ("magic-items", "Magic Items"),
    ("weapon-mastery", "Weapon Mastery"),
    ("weapon-properties", "Weapon Properties"),
    ("poisons", "Poisons"),
    ("damage-types", "Damage Types"),
    ("magic-schools", "Schools of Magic"),
    ("alignments", "Alignments"),
    ("languages", "Languages"),
];

pub fn edition_label(edition: Edition) -> &'static str {
    match edition {
        Edition::E2014 => "5e (2014)",
        Edition::E2024 => "5.5e (2024)",
    }
}

/// An edition named in a request: empty means the default (2014).
pub fn parse_edition(text: &str) -> Result<Edition, String> {
    match text {
        "" | "2014" => Ok(Edition::E2014),
        "2024" => Ok(Edition::E2024),
        other => Err(format!("unknown rules edition '{other}' (use 2014 or 2024)")),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    pub category: String,
    pub name: String,
    pub summary: String,
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    /// Structured fields, e.g. a spell's level or a monster's AC.
    pub data: Map<String, Value>,
}

/// One edition's reference, with what search needs worked out in advance.
pub struct Srd {
    pub meta: Map<String, Value>,
    pub entries: Vec<Entry>,
    by_id: HashMap<String, usize>,
    /// Lowercased name, and name + summary + tags + body, for each entry.
    search_text: Vec<(String, String)>,
    /// Lowercased names an earlier file gave each entry (`data.former_names`): "drow" for
    /// "Elf, Drow". A search for one finds the entry as if it were its name.
    former_names: Vec<Vec<String>>,
}

#[derive(Deserialize)]
struct File {
    meta: Map<String, Value>,
    entries: Vec<Entry>,
    /// Ids that earlier versions of the file used, and the entry each is now: links, encounters
    /// and sheets that saved one still find it.
    #[serde(default)]
    aliases: HashMap<String, String>,
}

impl Srd {
    fn load(compressed: &[u8]) -> Srd {
        let mut json = String::new();
        GzDecoder::new(compressed).read_to_string(&mut json).expect("the bundled SRD is valid gzip");
        let file: File = serde_json::from_str(&json).expect("the bundled SRD is valid JSON");
        let mut by_id: HashMap<String, usize> =
            file.entries.iter().enumerate().map(|(i, e)| (e.id.clone(), i)).collect();
        for (old, new) in &file.aliases {
            if let Some(&i) = by_id.get(new) {
                by_id.entry(old.clone()).or_insert(i);
            }
        }
        let search_text = file
            .entries
            .iter()
            .map(|e| {
                let all = [e.name.as_str(), &e.summary, &e.tags.join(" "), e.body.as_deref().unwrap_or("")].join(" ");
                (fold(&e.name), fold(&all))
            })
            .collect();
        let former_names = file
            .entries
            .iter()
            .map(|e| {
                let names = e.data.get("former_names").and_then(Value::as_array);
                names.into_iter().flatten().filter_map(Value::as_str).map(fold).collect()
            })
            .collect();
        Srd { meta: file.meta, entries: file.entries, by_id, search_text, former_names }
    }

    pub fn get(&self, id: &str) -> Option<&Entry> {
        self.by_id.get(id).map(|&i| &self.entries[i])
    }
}

/// Text as search compares it: lower case, with the SRD's curly apostrophes ("Hunter’s Mark")
/// as typed ones.
fn fold(text: &str) -> String {
    text.to_lowercase().replace(['’', '‘'], "'")
}

/// The reference for an edition, loaded on first use.
pub fn srd(edition: Edition) -> &'static Srd {
    static E2014: OnceLock<Srd> = OnceLock::new();
    static E2024: OnceLock<Srd> = OnceLock::new();
    match edition {
        Edition::E2014 => E2014.get_or_init(|| Srd::load(SRD_2014)),
        Edition::E2024 => E2024.get_or_init(|| Srd::load(SRD_2024)),
    }
}

/// The SRD's title and licence, plus which edition it is.
pub fn meta(edition: Edition) -> Value {
    let mut meta = srd(edition).meta.clone();
    meta.insert("edition".into(), json!(edition.as_str()));
    meta.insert("edition_label".into(), json!(edition_label(edition)));
    Value::Object(meta)
}

/// Categories present in this edition, in display order, with entry counts.
pub fn categories(edition: Edition) -> Vec<Value> {
    let entries = &srd(edition).entries;
    CATEGORY_LABELS
        .iter()
        .filter_map(|&(id, label)| {
            let count = entries.iter().filter(|e| e.category == id).count();
            (count > 0).then(|| json!({"id": id, "label": label, "count": count}))
        })
        .collect()
}

#[derive(Debug, Serialize)]
pub struct SearchResults {
    pub total: usize,
    pub results: Vec<Entry>,
}

/// Search one edition. Results rank by where the words match: exact name (or a former name),
/// name prefix,
/// name contains, all words in the name, then all words anywhere; ties sort by name.
///
/// `filters` match an entry's structured `data`, e.g. `level=3` for spells or
/// `cr_label=1/4` for monsters. Comparison ignores case, and a list field matches if
/// any item does. A value with `|` matches any of its parts: `classes=Cleric|Druid|Wizard`. A key
/// ending in `_max` is an upper limit on a number: `level_max=3` is spells of level 3 or lower.
pub fn search(
    edition: Edition,
    query: &str,
    category: &str,
    filters: &[(String, String)],
    limit: usize,
    offset: usize,
) -> SearchResults {
    let srd = srd(edition);
    let query = fold(query.trim());
    let words: Vec<&str> = query.split_whitespace().collect();
    let mut ranked: Vec<(u8, &str, &Entry)> = Vec::new();
    for ((entry, (name, text)), former) in srd.entries.iter().zip(&srd.search_text).zip(&srd.former_names) {
        if !category.is_empty() && entry.category != category {
            continue;
        }
        if !matches_filters(&entry.data, filters) {
            continue;
        }
        let rank = if words.is_empty() {
            9
        } else if *name == query || former.contains(&query) {
            0
        } else if name.starts_with(&query) {
            1
        } else if name.contains(&query) {
            2
        } else if words.iter().all(|w| name.contains(w)) {
            3
        } else if words.iter().all(|w| text.contains(w)) {
            5
        } else {
            continue;
        };
        ranked.push((rank, name, entry));
    }
    ranked.sort_by(|a, b| (a.0, a.1).cmp(&(b.0, b.1))); // stable: equal names keep file order
    let total = ranked.len();
    let results =
        ranked.into_iter().skip(offset).take(limit).map(|(_, _, e)| Entry { body: None, ..e.clone() }).collect();
    SearchResults { total, results }
}

fn matches_filters(data: &Map<String, Value>, filters: &[(String, String)]) -> bool {
    filters.iter().filter(|(_, want)| !want.is_empty()).all(|(key, want)| {
        if let Some(field) = key.strip_suffix("_max")
            && let Ok(limit) = want.trim().parse::<f64>()
        {
            return data.get(field).and_then(Value::as_f64).is_some_and(|n| n <= limit);
        }
        let want = want.to_lowercase();
        let wanted = |v: &Value| want.split('|').any(|w| python_str(v).to_lowercase() == w.trim());
        match data.get(key) {
            Some(Value::Array(items)) => items.iter().any(wanted),
            have => wanted(have.unwrap_or(&Value::Null)),
        }
    })
}

/// A value as Python's `str()` writes it, so filters compare the same as before
/// (`True`, `None`, `0.5`).
fn python_str(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Bool(true) => "True".into(),
        Value::Bool(false) => "False".into(),
        Value::Null => "None".into(),
        other => other.to_string(),
    }
}

/// The full entry, body included.
pub fn get(edition: Edition, id: &str) -> Option<Entry> {
    srd(edition).get(id).cloned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(results: &SearchResults) -> Vec<&str> {
        results.results.iter().map(|e| e.name.as_str()).collect()
    }

    #[test]
    fn loads_both_editions() {
        assert_eq!(srd(Edition::E2014).meta["title"], "System Reference Document 5.1");
        assert!(srd(Edition::E2024).entries.len() > 100);
        assert_eq!(meta(Edition::E2024)["edition_label"], "5.5e (2024)");
    }

    #[test]
    fn old_ids_find_the_entry_now() {
        // An earlier build had a stat block per form; SRD 5.2.1 prints one (monsters/werewolf).
        let entry = get(Edition::E2024, "monsters/werewolf-wolf").expect("the old id still works");
        assert_eq!(entry.id, "monsters/werewolf");
        assert!(get(Edition::E2024, "monsters/no-such-thing").is_none());
        // Standard Exchange Rates is part of the Equipment chapter's introduction now.
        let entry = get(Edition::E2014, "rules/standard-exchange-rates").expect("the old id still works");
        assert_eq!(entry.id, "rules/equipment");
        assert!(entry.body.unwrap_or_default().contains("Standard Exchange Rates"));
    }

    /// A [[link]] written with an entry's former name finds it: the frontend looks for the name
    /// among the first results' names and `former_names`.
    #[test]
    fn former_names_find_the_entry_first() {
        for (query, id) in
            [("Drow", "monsters/drow"), ("plate armor", "equipment/plate-armor"), ("Mule", "equipment/donkey")]
        {
            let found = search(Edition::E2014, query, "", &[], 5, 0);
            let first = found.results.first().expect(query);
            let formers = first.data["former_names"].as_array().cloned().unwrap_or_default();
            assert_eq!(first.id, id, "{query}");
            assert!(formers.iter().any(|n| n.as_str().is_some_and(|n| n.eq_ignore_ascii_case(query))), "{query}");
        }
    }

    #[test]
    fn apostrophes_match_either_way() {
        for query in ["hunter's mark", "Hunter’s Mark"] {
            let found = search(Edition::E2024, query, "spells", &[], 5, 0);
            assert_eq!(found.results.first().map(|e| e.id.as_str()), Some("spells/hunters-mark"), "{query}");
        }
    }

    /// The 2024 equipment is the SRD 5.2.1's tables, where an earlier source strayed.
    #[test]
    fn srd_5_2_1_equipment() {
        let data = |id: &str| get(Edition::E2024, id).map(|e| e.data).unwrap_or_default();
        assert_eq!(data("equipment/pike")["weight"], 18);
        assert_eq!(data("equipment/trident")["damage"], "1d8");
        assert_eq!(data("equipment/javelin")["cost"], "5 SP");
        assert_eq!(data("equipment/bolts")["weight"], 1.5);
        // The short lists too: Druidic is in the Rare Languages table.
        assert_eq!(get(Edition::E2024, "languages/druidic").map(|e| e.summary).as_deref(), Some("Rare language"));
        assert_eq!(data("equipment/warhorse")["cost"], "400 GP");
        // 5e-database had a Spellbook item; the SRD describes one only in the Wizard's text.
        let entry = get(Edition::E2024, "equipment/spellbook").expect("the old id still works");
        assert_eq!(entry.id, "classes/wizard");
    }

    /// The 2014 entries' text and numbers are the SRD 5.1's, where an earlier source strayed.
    #[test]
    fn srd_5_1_text_and_numbers() {
        let text = |id: &str| get(Edition::E2014, id).and_then(|e| e.body).unwrap_or_default();
        let data = |id: &str| get(Edition::E2014, id).map(|e| e.data).unwrap_or_default();
        assert!(text("spells/magic-mouth").contains("You implant a message within an object in range"));
        assert_eq!(data("spells/revivify")["school"], "Necromancy");
        assert_eq!(data("spells/burning-hands")["range"], "Self (15-foot cone)");
        assert_eq!(
            (data("monsters/cult-fanatic")["hp"].clone(), data("monsters/dretch")["xp"].clone()),
            (33.into(), 50.into())
        );
        assert!(text("monsters/giant-rat").contains("Variant: Diseased Giant Rats"));
        assert!(text("magic-items/deck-of-many-things").contains("Your soul is drawn from your body"));
        assert!(text("classes/paladin").contains("Breaking Your Oath"));
        assert!(text("rules/half-dragon-template").contains("The half-dragon gains blindsight"));
        // A spell's classes are the Spell Lists'; a magic item's rarity is its first line's.
        assert_eq!(data("spells/divination")["classes"], serde_json::json!(["Cleric"]));
        assert_eq!(data("spells/arcane-eye")["classes"], serde_json::json!(["Wizard"]));
        assert_eq!(data("magic-items/staff-of-the-python")["rarity"], "Uncommon");
        assert_eq!(data("magic-items/staff-of-swarming-insects")["rarity"], "Rare");
        // The equipment is the PDF's tables.
        assert_eq!(data("equipment/caltrops")["cost"], "1 gp");
        assert_eq!(data("equipment/spike-iron")["cost"], "1 gp");
        assert_eq!(data("equipment/saddle-exotic")["weight"], 40);
        // Entries an earlier source made up, or split by form, lead to the SRD's own.
        for (old, now) in [("equipment/mule", "equipment/donkey"), ("monsters/werewolf-wolf", "monsters/werewolf")] {
            assert_eq!(get(Edition::E2014, old).map(|e| e.id).as_deref(), Some(now), "{old}");
        }
    }

    /// Misprints in SRD 5.2.1, corrected by its own rules (scripts/srd_markdown.py, MISPRINTS).
    #[test]
    fn srd_5_2_1_misprints_corrected() {
        let entry = |id: &str| get(Edition::E2024, id).expect(id);
        assert_eq!(entry("monsters/archmage").data["xp"], 8400);
        assert!(entry("monsters/gray-ooze").body.unwrap_or_default().contains("**Initiative** −2 (8)"));
        assert!(
            entry("monsters/invisible-stalker").body.unwrap_or_default().contains("**Initiative** +7 (22)"),
            "Invisible: Advantage on Initiative"
        );
        // The class spell lists give each spell to the classes its description does.
        let classes = ["bard", "sorcerer", "wizard"];
        for class in classes {
            let body = entry(&format!("classes/{class}")).body.unwrap_or_default();
            assert!(body.contains("| _Phantasmal Force_ | Illusion | C |"), "{class}");
        }
        assert!(entry("classes/sorcerer").body.unwrap_or_default().contains("| _Mind Spike_ | Divination | C |"));
    }

    /// Wizards' text standardised where it varies without meaning anything (STANDARD in
    /// scripts/srd_markdown.py): curly apostrophes, the CR line, durations.
    #[test]
    fn text_standardised() {
        for edition in [Edition::E2014, Edition::E2024] {
            for entry in &srd(edition).entries {
                let body = entry.body.as_deref().unwrap_or("");
                // Including the hand-transcribed sections (scripts/srd_sections/), which STANDARD
                // doesn't reach.
                let text = format!("{} {} {body}", entry.name, entry.summary);
                assert!(!text.contains('\''), "{}: a straight apostrophe", entry.id);
                assert!(!body.contains("Concentration up to"), "{}", entry.id);
                if let Some(duration) = entry.data.get("duration").and_then(Value::as_str) {
                    let capital = duration.chars().next().is_some_and(|c| !c.is_lowercase());
                    assert!(capital && !duration.starts_with("Concentration"), "{}: {duration}", entry.id);
                }
            }
        }
        for entry in srd(Edition::E2024).entries.iter().filter(|e| e.category == "monsters") {
            let body = entry.body.as_deref().unwrap_or("");
            for (i, _) in body.match_indices("**CR** ") {
                let rest = body[i..].split('(').nth(1).unwrap_or("");
                assert!(rest.starts_with("XP "), "{}", entry.id);
            }
        }
    }

    /// Where the PDFs' typesetting misled the converter: words broken at a line's end, a letter in
    /// the wrong font, a table cell over two lines.
    #[test]
    fn typesetting_put_right() {
        let text = |edition, id: &str| get(edition, id).and_then(|e| e.body).unwrap_or_default();
        assert!(text(Edition::E2014, "spells/web").contains("fill a 20-foot cube"));
        assert!(text(Edition::E2014, "monsters/rakshasa").contains("_major image_, _suggestion_"));
        assert!(text(Edition::E2014, "rules/movement").contains("| Fast | 400 feet | 4 miles | 30 miles |"));
        assert!(text(Edition::E2024, "rules/equipment-tools").contains("identify alcohol (DC 10)"));
        assert!(
            text(Edition::E2024, "rules/character-creation-level-advancement")
                .contains("| Bard, Cleric, Druid, Monk, Rogue, or Warlock | 5 + Con. modifier |")
        );
        assert!(text(Edition::E2024, "spells/wall-of-stone").contains("ten 10-foot-by-10-foot panels"));
    }

    /// Tables the PDFs carry over a column or page break, whole again: each row its own, in order.
    #[test]
    fn tables_over_breaks_put_right() {
        let text = |edition, id: &str| get(edition, id).and_then(|e| e.body).unwrap_or_default();
        let hat = text(Edition::E2024, "magic-items/hat-of-many-spells");
        assert!(hat.contains("on a **5**, _Gust of Wind_; on a **6**,"));
        assert!(hat.contains("_Stinking Cloud_. |\n| 51–55 | You have the Stunned condition"));
        assert!(hat.contains("a **Mule**. |\n| 86–90 |"));
        let beans = text(Edition::E2024, "magic-items/bag-of-beans");
        assert!(beans.contains("| **1d100** | **Effect** |\n|---|---|\n| 01 | 5d4 toadstools"));
        assert!(beans.contains("for 1 hour. |\n| 02–10 | A geyser"));
        let wand = text(Edition::E2024, "magic-items/wand-of-wonder");
        assert!(wand.contains("a **Rat** appears. |\n| 61–64 | Grass covers"));
        assert!(wand.contains("_Enlarge/Reduce_ on it") && !wand.contains("_Enlarge/_ _Reduce_"));
        let wall = text(Edition::E2024, "spells/prismatic-wall");
        assert!(wall.contains("_Daylight_ spell. |\n| 7 | **Violet.**"));
        for id in ["spells/prismatic-wall", "spells/prismatic-spray"] {
            assert!(!text(Edition::E2024, id).contains("-_ _"), "{id}");
        }
        assert!(text(Edition::E2024, "rules/equipment-tools").contains("drum (6 GP, 3 lb.), dulcimer (25 GP, 10 lb.)"));
        let food = text(Edition::E2024, "rules/equipment-food-drink-and-lodging");
        assert!(food.contains(
            "| Modest | 5 SP |\n| Comfortable | 8 SP |\n| Wealthy | 2 GP |\n| Aristocratic | 4 GP |\n| _Meal_ |"
        ));
        let glossary = text(Edition::E2024, "rules/rules-glossary-glossary-conventions");
        for abbreviation in ["**M** | Material component", "**V** | Verbal component", "**XP** | Experience Point(s)"] {
            assert!(glossary.contains(abbreviation), "{abbreviation}");
        }
        let purpose = text(Edition::E2014, "rules/sentient-magic-items");
        assert!(purpose.contains("| 3 | _Protector:_ The item seeks to defend"));
        assert!(
            purpose.contains("| 7 | _Glory Seeker:_ The item seeks renown as the greatest magic item in the world")
        );
        assert!(
            text(Edition::E2014, "magic-items/deck-of-many-things")
                .contains("| 16 (+3) | 16 (+3) | 16 (+3) | 16 (+3) | 16 (+3) | 16 (+3) |")
        );
        assert!(
            text(Edition::E2014, "magic-items/figurine-of-wondrous-power")
                .contains("| 14 (+2) | 13 (+1) | 13 (+1) | 2 (−4) | 10 (+0) | 3 (−4) |")
        );
    }

    /// The shapes a table broken over a page leaves: its dice header as a paragraph ("**1d100
    /// Effect**"), or an SRD 5.1 ability table with no scores (its header is the STR | DEX | …
    /// row; SRD 5.2.1 stat blocks have a row per ability instead, which this doesn't look at).
    #[test]
    fn no_table_left_broken() {
        for edition in [Edition::E2014, Edition::E2024] {
            for entry in &srd(edition).entries {
                let lines: Vec<&str> = entry.body.as_deref().unwrap_or("").lines().collect();
                for (i, line) in lines.iter().enumerate() {
                    let dice_header = line.starts_with("**")
                        && line.split("**").nth(1).is_some_and(|h| {
                            let first = h.split(' ').next().unwrap_or("");
                            first.trim_start_matches(char::is_numeric).starts_with('d')
                                && first.len() > 1
                                && first.trim_start_matches(|c: char| c.is_numeric() || c == 'd').is_empty()
                        });
                    assert!(!dice_header, "{}: {line}", entry.id);
                    if line.starts_with("| **STR** |") {
                        let row = lines.get(i + 2).copied().unwrap_or("");
                        assert!(row.starts_with("| "), "{}: ability table with no scores", entry.id);
                    }
                }
            }
        }
    }

    /// Text joined a letter at a time ("P, i, s, t, o, l") by the build scripts: four or more
    /// single letters in a row, between commas.
    #[test]
    fn no_text_is_spelled_out_letter_by_letter() {
        for edition in [Edition::E2014, Edition::E2024] {
            for entry in &srd(edition).entries {
                let body = entry.body.as_deref().unwrap_or("");
                let parts: Vec<&str> = body.split(", ").collect();
                for (i, window) in parts.windows(4).enumerate() {
                    let letters = window.iter().all(|p| p.chars().count() == 1 && p.chars().all(char::is_alphabetic));
                    assert!(!letters, "{}: …{}…", entry.id, parts[i.saturating_sub(1)..i + 4].join(", "));
                }
            }
        }
    }

    /// Sections transcribed from the SRD PDFs (scripts/srd_sections), with their tables.
    #[test]
    fn multiclassing_rules_in_both_editions() {
        for (edition, id, rounding) in [
            (Edition::E2014, "rules/multiclassing", "half your levels (rounded down)"),
            (Edition::E2024, "rules/character-creation-multiclassing", "Half your levels (round up)"),
        ] {
            let body = get(edition, id).and_then(|e| e.body).unwrap_or_default();
            assert!(body.contains(rounding), "{id}");
            assert!(
                body.contains("| 20 | 4 | 3 | 3 | 3 | 3 | 2 | 2 | 1 | 1 |")
                    || body.contains("| 20th | 4 | 3 | 3 | 3 | 3 | 2 | 2 | 1 | 1 |"),
                "{id}"
            );
        }
    }

    #[test]
    fn exact_name_ranks_first() {
        let found = search(Edition::E2014, "Fireball", "", &[], 5, 0);
        assert_eq!(names(&found)[0], "Fireball");
        assert!(found.results[0].body.is_none());
        assert!(get(Edition::E2014, &found.results[0].id).unwrap().body.is_some());
    }

    #[test]
    fn filters_match_structured_data() {
        let filters = [("level".to_string(), "3".to_string())];
        let found = search(Edition::E2014, "", "spells", &filters, 500, 0);
        assert!(found.total > 10);
        assert!(found.results.iter().all(|e| e.data["level"] == 3));

        let up_to_two = [("level_max".to_string(), "2".to_string()), ("classes".to_string(), "Wizard".to_string())];
        let found = search(Edition::E2024, "", "spells", &up_to_two, 500, 0);
        assert!(found.total > 20, "{}", found.total);
        assert!(found.results.iter().all(|e| e.data["level"].as_i64().is_some_and(|l| l <= 2)));
        assert!(found.results.iter().any(|e| e.data["level"] == 0), "cantrips count as level 0");

        // Any of several lists (Magical Secrets: Bard, Cleric, Druid and Wizard).
        let lists = |v: &str| [("classes".to_string(), v.to_string()), ("level".to_string(), "3".to_string())];
        let either = search(Edition::E2024, "", "spells", &lists("Cleric | Wizard"), 500, 0);
        let cleric = search(Edition::E2024, "", "spells", &lists("Cleric"), 500, 0);
        let wizard = search(Edition::E2024, "", "spells", &lists("Wizard"), 500, 0);
        let mut union: Vec<&str> = names(&cleric).into_iter().chain(names(&wizard)).collect();
        union.sort();
        union.dedup();
        let mut got = names(&either);
        got.sort();
        assert_eq!(got, union);
        assert!(got.contains(&"Fireball") && got.contains(&"Revivify"));
    }

    #[test]
    fn paging() {
        let all = search(Edition::E2014, "", "conditions", &[], 500, 0);
        let page = search(Edition::E2014, "", "conditions", &[], 2, 1);
        assert_eq!(page.total, all.total);
        assert_eq!(names(&page), names(&all)[1..3]);
    }

    #[test]
    fn editions() {
        assert_eq!(parse_edition(""), Ok(Edition::E2014));
        assert!(parse_edition("2015").unwrap_err().contains("'2015'"));
        let cats: Vec<String> =
            categories(Edition::E2024).iter().map(|c| c["id"].as_str().unwrap().to_string()).collect();
        assert!(cats.contains(&"species".to_string()) && !cats.contains(&"races".to_string()));
    }
}
