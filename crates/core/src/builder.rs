//! The character builder's rules data (2024 rules): classes, species, backgrounds, feats,
//! equipment and the ability score methods, bundled in `data/rules-2024.json.gz`, with the
//! user's own edits laid over the top.
//!
//! An edit is stored in `rule_overrides` as (kind, key, data):
//! - a named entry (`classes`, `subclasses`, `species`, `backgrounds`, `feats`, `armor`,
//!   `weapons`, `masteries`, `items`) keyed by its name. `data` replaces the bundled entry, or adds a
//!   new one; `null` hides the bundled entry.
//! - a setting (`settings`) keyed by its field (`point_buy`, `standard_array`, `skills`...).
//!   `data` replaces the bundled value.
//!
//! Removing an edit brings back the bundled entry.

use std::io::Read;
use std::sync::OnceLock;

use flate2::read::GzDecoder;
use serde_json::{Map, Value, json};

use crate::error::{Result, invalid};

const RULES_2024: &[u8] = include_bytes!("../../../data/rules-2024.json.gz");

/// The lists of named entries the user can edit, add to or hide.
pub const ENTRY_KINDS: [&str; 9] =
    ["classes", "subclasses", "species", "backgrounds", "feats", "armor", "weapons", "masteries", "items"];

/// The other values the user can change.
pub const SETTINGS: [&str; 8] =
    ["skills", "ability_uses", "point_buy", "standard_array", "rolled", "score_cap", "alignments", "fighting_styles"];

/// One stored edit.
#[derive(Debug, Clone, PartialEq)]
pub struct Override {
    pub kind: String,
    pub key: String,
    /// `None` hides a bundled entry.
    pub data: Option<Value>,
    pub updated: String,
}

/// The bundled data, loaded on first use.
pub fn bundled() -> &'static Value {
    static DATA: OnceLock<Value> = OnceLock::new();
    DATA.get_or_init(|| {
        let mut json = String::new();
        GzDecoder::new(RULES_2024).read_to_string(&mut json).expect("the bundled rules are valid gzip");
        serde_json::from_str(&json).expect("the bundled rules are valid JSON")
    })
}

fn name_of(entry: &Value) -> &str {
    entry.get("name").and_then(Value::as_str).unwrap_or("")
}

/// Check an edit before it's stored, and return it tidied (an entry's name is its key).
pub fn check(kind: &str, key: &str, data: Option<Value>) -> Result<Option<Value>> {
    let key = key.trim();
    if key.is_empty() {
        return Err(invalid("a name is needed"));
    }
    if ENTRY_KINDS.contains(&kind) {
        return match data {
            None => {
                let bundled_entry = bundled()[kind].as_array().into_iter().flatten().any(|e| name_of(e) == key);
                if bundled_entry {
                    Ok(None)
                } else {
                    Err(invalid(format!("{key} isn't bundled, so it can't be hidden")))
                }
            }
            Some(Value::Object(mut entry)) => {
                entry.insert("name".into(), json!(key));
                entry.remove("source"); // added by `merged`, not part of the entry
                let entry = Value::Object(entry);
                let examples: Vec<&Value> = bundled()[kind].as_array().into_iter().flatten().collect();
                fits(&entry, &examples, kind)
                    .and_then(|_| named_apart(&entry))
                    .map_err(|e| invalid(format!("{key}: {e}")))?;
                Ok(Some(entry))
            }
            Some(_) => Err(invalid(format!("{kind} entries are objects"))),
        };
    }
    if kind != "settings" || !SETTINGS.contains(&key) {
        return Err(invalid(format!("unknown rules data {kind}/{key}")));
    }
    let Some(value) = data else {
        return Err(invalid("settings can't be hidden; reset them instead"));
    };
    fits(&value, &[&bundled()[key]], key).map_err(|e| invalid(format!("{key}: {e}")))?;
    Ok(Some(value))
}

fn type_of(value: &Value) -> &'static str {
    match value {
        Value::Null => "nothing",
        Value::Bool(_) => "yes/no",
        Value::Number(n) if n.is_i64() || n.is_u64() => "a whole number",
        Value::Number(_) => "a number",
        Value::String(_) => "text",
        Value::Array(_) => "a list",
        Value::Object(_) => "a group of fields",
    }
}

/// Fields whose keys are data (point costs by score, uses by level, gear options, skill
/// names, Expertise by level): any keys will do, as long as the values have the right shape.
const LOOKUPS: [&str; 5] = ["costs", "by_level", "starting_gear", "skills", "expertise"];
/// Fields an entry may leave out.
const OPTIONAL: [&str; 13] = [
    "srd",
    "source",
    "granted_spells",
    "spell_abilities",
    "resources",
    "spell_lists",
    "spell_choices",
    "feature_options",
    "style_options",
    // A spell choice's Fighting Style option: added after spell choices could be edited.
    "option",
    "invocations",
    // Features' SRD text and Damage Resistances. (A use's starting `level` needs no entry: only
    // some uses have one.)
    "feature_texts",
    "resistances",
];
/// Fields added after edits could be saved: an edit made before them keeps the bundled entry's.
const INHERITED: [&str; 10] = [
    "granted_spells",
    "spell_abilities",
    "resources",
    "spell_lists",
    "spell_choices",
    "feature_options",
    "style_options",
    "invocations",
    "feature_texts",
    "resistances",
];
/// Uses and free casts: the same shape wherever they are (a class's, a subclass's, a species'),
/// so an edit may give any of them any form the bundled data uses anywhere.
const USES: [&str; 3] = ["max", "free", "short_rest"];
/// The forms a use's number takes (`ResourceMax` in the frontend): one of these keys each.
const MAX_FORMS: [&str; 6] = ["column", "ability_mod", "by_level", "per_level", "fixed", "proficiency_bonus"];

/// Every value the bundled data has for this field, at any depth.
fn everywhere(field: &str) -> Vec<&'static Value> {
    fn walk<'a>(v: &'a Value, field: &str, out: &mut Vec<&'a Value>) {
        match v {
            Value::Object(o) => {
                for (k, x) in o {
                    if k == field {
                        out.push(x);
                    }
                    walk(x, field, out);
                }
            }
            Value::Array(a) => a.iter().for_each(|x| walk(x, field, out)),
            _ => {}
        }
    }
    let mut out = vec![];
    walk(bundled(), field, &mut out);
    out
}

/// Give an edit made before the INHERITED fields existed the bundled entry's (and each of a
/// species' lineages the bundled lineage's of that name).
fn inherit(edit: &mut Value, bundled: &Value) {
    for field in INHERITED {
        if edit.get(field).is_none()
            && let Some(value) = bundled.get(field)
        {
            edit[field] = value.clone();
        }
    }
    let theirs = bundled.get("choices").and_then(Value::as_array);
    if let (Some(mine), Some(theirs)) = (edit.get_mut("choices").and_then(Value::as_array_mut), theirs) {
        for choice in mine {
            let name = name_of(choice).to_string();
            if let Some(b) = theirs.iter().find(|b| name_of(b) == name) {
                inherit(choice, b);
            }
        }
    }
}

/// A species' lineages (and an entry's spell choices) each have a name, and no two the same (ignoring case and spaces at the
/// ends): the builder finds the chosen one by name, and takes no name for none chosen.
fn named_apart(entry: &Value) -> std::result::Result<(), String> {
    // And its spell choices (and each lineage's) each have a key of their own: the player's picks
    // are kept by it.
    let lineages = entry.get("choices").and_then(Value::as_array).into_iter().flatten();
    for holder in std::iter::once(entry).chain(lineages) {
        let mut keys: Vec<&str> = vec![];
        for c in holder.get("spell_choices").and_then(Value::as_array).into_iter().flatten() {
            let key = c.get("key").and_then(Value::as_str).unwrap_or("").trim();
            if key.is_empty() || keys.contains(&key) {
                return Err(format!("each spell choice needs a key of its own ({key:?})"));
            }
            keys.push(key);
        }
    }
    let mut seen: Vec<String> = vec![];
    for choice in entry.get("choices").and_then(Value::as_array).into_iter().flatten() {
        let name = name_of(choice).trim().to_lowercase();
        if name.is_empty() {
            return Err("each lineage needs a name".into());
        }
        if seen.contains(&name) {
            return Err(format!("two lineages are called {}", name_of(choice).trim()));
        }
        seen.push(name);
    }
    Ok(())
}

/// Whether an edited value has the shape of the bundled ones it stands in for, so the
/// builder can read it: the same kinds of value, and every field the bundled ones all have.
/// Extra fields are fine. A whole number can stand in for a number.
fn fits(value: &Value, examples: &[&Value], field: &str) -> std::result::Result<(), String> {
    if USES.contains(&field) {
        let all = everywhere(field);
        if field == "max"
            && let Value::Object(fields) = value
        {
            // Checked against the bundled ones of the same form.
            let Some(form) = MAX_FORMS.iter().find(|f| fields.contains_key(**f)) else {
                return Err(format!("should have one of {}", MAX_FORMS.join(", ")));
            };
            let same: Vec<&Value> = all.into_iter().filter(|e| e.get(*form).is_some()).collect();
            return fits_here(value, &same, field);
        }
        return fits_here(value, &all, field);
    }
    fits_here(value, examples, field)
}

fn fits_here(value: &Value, examples: &[&Value], field: &str) -> std::result::Result<(), String> {
    if examples.is_empty() {
        return Ok(());
    }
    let mut allowed: Vec<&str> = examples.iter().map(|e| type_of(e)).collect();
    if allowed.contains(&"a number") {
        allowed.push("a whole number");
    }
    let found = type_of(value);
    if !allowed.contains(&found) {
        allowed.sort();
        allowed.dedup();
        return Err(format!("should be {}, not {found}", allowed.join(" or ")));
    }
    match value {
        Value::Object(fields) => {
            let objects: Vec<&Map<String, Value>> = examples.iter().filter_map(|e| e.as_object()).collect();
            if LOOKUPS.contains(&field) {
                let inner: Vec<&Value> = objects.iter().flat_map(|o| o.values()).collect();
                for (name, item) in fields {
                    fits(item, &inner, name).map_err(|e| format!("{name} {e}"))?;
                }
                return Ok(());
            }
            let Some(first) = objects.first() else { return Ok(()) };
            for name in first.keys().filter(|k| objects.iter().all(|o| o.contains_key(*k))) {
                let Some(item) = fields.get(name) else {
                    if OPTIONAL.contains(&name.as_str()) {
                        continue;
                    }
                    return Err(format!("{name} is missing"));
                };
                let inner: Vec<&Value> = objects.iter().map(|o| &o[name]).collect();
                fits(item, &inner, name).map_err(|e| format!("{name} {e}"))?;
            }
            Ok(())
        }
        Value::Array(items) => {
            let inner: Vec<&Value> = examples.iter().filter_map(|e| e.as_array()).flatten().collect();
            for (i, item) in items.iter().enumerate() {
                fits(item, &inner, field).map_err(|e| format!("item {}: {e}", i + 1))?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

/// Whether the character builder works out this character: it has a class from the rules data
/// (with the edits) and isn't edited by hand. Such a character follows the 2024 rules.
pub fn builds(build: &indexmap::IndexMap<String, Value>, overrides: &[Override]) -> bool {
    let Some(class) = starting_class(build) else { return false };
    if build.get("manual").and_then(Value::as_bool) == Some(true) {
        return false;
    }
    merged(overrides)["classes"].as_array().into_iter().flatten().any(|c| name_of(c) == class)
}

/// The class a build starts with: the first of `classes`.
fn starting_class(build: &indexmap::IndexMap<String, Value>) -> Option<&str> {
    let first = build.get("classes").and_then(Value::as_array).and_then(|c| c.first()).and_then(|c| c.get("name"));
    first.and_then(Value::as_str).filter(|c| !c.is_empty())
}

/// Whether two values are the same kind: both objects, lists, numbers, text or true/false.
fn same_kind(a: &Value, b: &Value) -> bool {
    std::mem::discriminant(a) == std::mem::discriminant(b)
}

/// The bundled data with the edits applied. Each named entry gets `"source"`:
/// `"bundled"`, `"edited"` or `"added"`; `"hidden"` lists hidden entries and
/// `"edited_settings"` the changed settings, so the UI can offer to restore them. A setting edit
/// that isn't the same kind of value as the bundled one (a damaged edit: text for a list, say) is
/// passed over, so the page always gets the shape it expects.
pub fn merged(overrides: &[Override]) -> Value {
    let mut out = bundled().as_object().cloned().unwrap_or_default();
    let mut hidden: Map<String, Value> = Map::new();
    let mut edited_settings = Vec::new();
    for kind in ENTRY_KINDS {
        let mut entries: Vec<Value> = out
            .get(kind)
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .map(|mut e| {
                e["source"] = json!("bundled");
                e
            })
            .collect();
        let mut hidden_here = Vec::new();
        for o in overrides.iter().filter(|o| o.kind == kind) {
            // An entry that isn't an object, or doesn't have the shape the builder reads (a damaged
            // edit, or one from another device: sync stores them as they come), is passed over.
            if let Some(data) = &o.data {
                let examples: Vec<&Value> = bundled()[kind].as_array().into_iter().flatten().collect();
                if !data.is_object() || fits(data, &examples, kind).is_err() || named_apart(data).is_err() {
                    continue;
                }
            }
            let at = entries.iter().position(|e| name_of(e) == o.key);
            match (&o.data, at) {
                (None, Some(i)) => {
                    entries.remove(i);
                    hidden_here.push(json!(o.key));
                }
                (None, None) => {}
                (Some(data), Some(i)) => {
                    let mut data = data.clone();
                    inherit(&mut data, &entries[i]);
                    entries[i] = data;
                    entries[i]["source"] = json!("edited");
                }
                (Some(data), None) => {
                    let mut entry = data.clone();
                    entry["source"] = json!("added");
                    entries.push(entry);
                }
            }
        }
        entries.sort_by_key(|e| name_of(e).to_lowercase());
        out.insert(kind.into(), Value::Array(entries));
        if !hidden_here.is_empty() {
            hidden.insert(kind.into(), Value::Array(hidden_here));
        }
    }
    for o in overrides.iter().filter(|o| o.kind == "settings") {
        if let Some(data) = &o.data
            && SETTINGS.contains(&o.key.as_str())
            && same_kind(data, &bundled()[o.key.as_str()])
        {
            out.insert(o.key.clone(), data.clone());
            edited_settings.push(json!(o.key));
        }
    }
    out.insert("hidden".into(), Value::Object(hidden));
    out.insert("edited_settings".into(), Value::Array(edited_settings));
    Value::Object(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn edit(kind: &str, key: &str, data: Option<Value>) -> Override {
        Override { kind: kind.into(), key: key.into(), data, updated: String::new() }
    }

    #[test]
    fn bundled_data_has_every_kind() {
        let data = bundled();
        for kind in ENTRY_KINDS {
            assert!(!data[kind].as_array().unwrap().is_empty(), "{kind}");
        }
        for key in SETTINGS {
            assert!(!data[key].is_null(), "{key}");
        }
    }

    #[test]
    fn every_bundled_entry_and_setting_passes_its_own_check() {
        for kind in ENTRY_KINDS {
            for entry in bundled()[kind].as_array().unwrap() {
                let name = entry["name"].as_str().unwrap();
                check(kind, name, Some(entry.clone())).unwrap_or_else(|e| panic!("{kind}/{name}: {e}"));
            }
        }
        for key in SETTINGS {
            check("settings", key, Some(bundled()[key].clone())).unwrap_or_else(|e| panic!("{key}: {e}"));
        }
    }

    #[test]
    fn edits_must_keep_the_shape_the_builder_reads() {
        let fighter = bundled()["classes"].as_array().unwrap().iter().find(|c| c["name"] == "Fighter").unwrap().clone();
        assert!(check("classes", "Fighter", Some(fighter.clone())).is_ok(), "the bundled entry itself");
        let with = |change: &dyn Fn(&mut Value)| {
            let mut entry = fighter.clone();
            change(&mut entry);
            check("classes", "Fighter", Some(entry))
        };
        assert!(with(&|e| e["hit_die"] = json!(12)).is_ok());
        assert!(with(&|e| e["spell_ability"] = json!("int")).is_ok(), "other classes have one");
        let error = with(&|e| e["levels"] = json!({})).unwrap_err().to_string();
        assert!(error.contains("levels should be a list"), "{error}");
        assert!(with(&|e| e.as_object_mut().unwrap().remove("levels").map(|_| ()).unwrap()).is_err());
        assert!(with(&|e| e["levels"][0]["slots"] = json!("none")).is_err());
        assert!(check("settings", "standard_array", Some(json!(["a"]))).is_err());
        assert!(
            check("settings", "point_buy", Some(json!({"budget": 30, "min": 8, "max": 15}))).is_err(),
            "costs missing"
        );
        assert!(
            check("settings", "point_buy", Some(json!({"budget": 30, "min": 8, "max": 15, "costs": {"8": 0}}))).is_ok()
        );
        // A class's multiclassing fields are needed like the rest, in their shape.
        assert!(with(&|e| e.as_object_mut().unwrap().remove("multiclass").map(|_| ()).unwrap()).is_err());
        assert!(with(&|e| e["multiclass"]["skill_picks"] = json!("one")).is_err());
        let pack = json!({"weight": 30, "cost": "5 GP", "kind": "Gear", "note": ""});
        assert!(check("items", "Big Pack", Some(pack)).is_ok(), "a whole number for a weight");
    }

    /// Each class's multiclassing proficiencies are the SRD's own words: its "As a Multiclass
    /// Character" list in the class's reference entry (SRD 5.2.1), and its primary ability.
    #[test]
    fn multiclass_proficiencies_match_the_srd() {
        let tidy = |t: &str| t.replace(['\u{2019}', '\u{2018}'], "'").split_whitespace().collect::<Vec<_>>().join(" ");
        for class in bundled()["classes"].as_array().unwrap() {
            let name = name_of(class);
            let entry =
                crate::srd::get(crate::schemas::Edition::E2024, &format!("classes/{}", name.to_lowercase())).unwrap();
            let body = tidy(&entry.body.unwrap_or_default());
            let start = body.find("As a Multiclass Character").unwrap_or_else(|| panic!("{name}: no multiclass list"));
            let list = &body[start..(start + 600).min(body.len())];
            // Ours is the SRD's list from "Hit Point Die" on.
            let ours = tidy(class["multiclass"]["text"].as_str().unwrap());
            let ours = ours.trim_end_matches('.');
            assert!(list.contains(ours), "{name}: {ours:?} not in {list:?}");
            // And what the builder reads agrees with those words.
            let mc = &class["multiclass"];
            let says = |w: &str| ours.contains(w);
            assert_eq!(mc["martial_weapons"].as_bool(), Some(says("Martial weapons")), "{name}");
            let armor = &mc["armor_training"];
            assert_eq!(armor["light"].as_bool(), Some(says("Light")), "{name}");
            assert_eq!(armor["medium"].as_bool(), Some(says("Medium")), "{name}");
            assert_eq!(armor["shield"].as_bool(), Some(says("Shields")), "{name}");
            assert_eq!(mc["skill_picks"].as_i64(), Some(i64::from(says("one skill"))), "{name}");
            let any_skill = says("one skill of your choice,") || ours.ends_with("one skill of your choice");
            assert_eq!(
                mc["skill_options"] == json!("any"),
                any_skill || says("skill of your choice, proficiency with one Musical"),
                "{name}"
            );
            assert_eq!(
                mc["tools_text"].as_str().is_some_and(|t| !t.is_empty()),
                says("Tools") || says("Instrument"),
                "{name}"
            );
            let line =
                body.split("Primary Ability:**").nth(1).unwrap_or("").split("**").next().unwrap_or("").to_lowercase();
            for a in class["primary_abilities"].as_array().unwrap() {
                assert!(line.contains(a.as_str().unwrap()), "{name}: primary {a} not in {line:?}");
            }
            assert_eq!(class["primary_any"].as_bool(), Some(line.contains(" or ")), "{name}: {line:?}");
        }
    }

    #[test]
    fn a_build_with_several_classes_is_built_by_its_first() {
        let build =
            |v: Value| v.as_object().unwrap().clone().into_iter().collect::<indexmap::IndexMap<String, Value>>();
        assert!(builds(&build(json!({"classes": [{"name": "Fighter", "level": 3}]})), &[]));
        assert!(!builds(&build(json!({"class": "Fighter", "level": 3})), &[]), "the old one-class form isn't read");
        let several = json!({"class": "", "level": 5, "classes": [{"name": "Fighter", "level": 3}, {"name": "Wizard", "level": 2}]});
        assert!(builds(&build(several), &[]));
        assert!(!builds(&build(json!({"class": "", "classes": []})), &[]));
        assert!(!builds(&build(json!({"class": "Fighter", "manual": true})), &[]));
    }

    #[test]
    fn edits_replace_add_and_hide() {
        let bundled_class =
            |name: &str| bundled()["classes"].as_array().unwrap().iter().find(|c| c["name"] == name).unwrap().clone();
        let mut fighter = bundled_class("Fighter");
        fighter["hit_die"] = json!(12);
        let mut gunslinger = bundled_class("Rogue");
        gunslinger["name"] = json!("Gunslinger");
        // From another device by sync (not checked as it's stored): not the shape the builder reads.
        let mut broken = bundled_class("Barbarian");
        broken["primary_abilities"] = json!("str");
        let merged = merged(&[
            edit("classes", "Fighter", Some(fighter)),
            edit("classes", "Gunslinger", Some(gunslinger)),
            edit("classes", "Barbarian", Some(broken)),
            edit("classes", "Wizard", None),
            edit("settings", "score_cap", Some(json!(22))),
        ]);
        let classes = merged["classes"].as_array().unwrap();
        let find = |name: &str| classes.iter().find(|c| c["name"] == name).cloned();
        let fighter = find("Fighter").unwrap();
        assert_eq!((fighter["hit_die"].clone(), fighter["source"].clone()), (json!(12), json!("edited")));
        assert_eq!(find("Gunslinger").unwrap()["source"], "added");
        assert_eq!(find("Barbarian").unwrap()["source"], "bundled", "the broken edit is passed over");
        assert_eq!(find("Bard").unwrap()["source"], "bundled");
        assert!(find("Wizard").is_none());
        assert_eq!(merged["hidden"], json!({"classes": ["Wizard"]}));
        assert_eq!(merged["score_cap"], 22);
        assert_eq!(merged["edited_settings"], json!(["score_cap"]));
    }

    /// A setting edit of the wrong kind (a damaged one, arriving by sync) isn't used: the page
    /// always gets the shape it expects.
    #[test]
    fn a_setting_of_the_wrong_kind_is_passed_over() {
        let merged = merged(&[edit("settings", "skills", Some(json!("not a list")))]);
        assert_eq!(merged["skills"], bundled()["skills"]);
        assert_eq!(merged["edited_settings"], json!([]));
    }

    #[test]
    fn checks_refuse_nonsense() {
        assert!(check("classes", " ", Some(json!({}))).is_err());
        assert!(check("classes", "Fighter", Some(json!("text"))).is_err());
        assert!(check("classes", "Gunslinger", None).is_err(), "only bundled entries hide");
        assert!(check("settings", "score_cap", Some(json!("high"))).is_err());
        assert!(check("settings", "score_cap", Some(json!(20.5))).is_err(), "a whole number");
        assert!(check("settings", "nonsense", Some(json!(1))).is_err());
        assert!(check("spells", "Fireball", Some(json!({}))).is_err());
        let lucky = json!({"name": "x", "type": "Origin", "text": "Reroll.", "srd": false});
        assert_eq!(check("feats", "Lucky", Some(lucky)).unwrap().unwrap()["name"], "Lucky");
        assert_eq!(check("classes", "Wizard", None).unwrap(), None);
        let sent_back = json!({"name": "Lucky", "type": "Origin", "text": "Reroll.", "source": "edited"});
        assert!(check("feats", "Lucky", Some(sent_back)).unwrap().unwrap().get("source").is_none());
    }

    /// A class or species edited before granted spells existed still loads, with the bundled
    /// entry's granted spells (and its lineages' by name).
    #[test]
    fn an_edit_from_before_granted_spells_keeps_the_bundled_ones() {
        let find = |kind: &str, name: &str| {
            bundled()[kind].as_array().unwrap().iter().find(|e| e["name"] == name).unwrap().clone()
        };
        let mut paladin = find("classes", "Paladin");
        paladin.as_object_mut().unwrap().remove("granted_spells");
        let mut elf = find("species", "Elf");
        elf.as_object_mut().unwrap().remove("granted_spells");
        elf.as_object_mut().unwrap().remove("spell_abilities");
        for c in elf["choices"].as_array_mut().unwrap() {
            c.as_object_mut().unwrap().remove("granted_spells");
        }
        let paladin = check("classes", "Paladin", Some(paladin)).unwrap();
        let elf = check("species", "Elf", Some(elf)).unwrap();
        let data = merged(&[edit("classes", "Paladin", paladin), edit("species", "Elf", elf)]);
        let got =
            |kind: &str, name: &str| data[kind].as_array().unwrap().iter().find(|e| e["name"] == name).unwrap().clone();
        assert_eq!(got("classes", "Paladin")["source"], "edited");
        assert_eq!(got("classes", "Paladin")["granted_spells"], find("classes", "Paladin")["granted_spells"]);
        assert_eq!(got("species", "Elf")["spell_abilities"], json!(["int", "wis", "cha"]));
        assert_eq!(got("species", "Elf")["choices"], find("species", "Elf")["choices"]);
    }

    /// A species or class edited before resistances, species uses and feature texts existed gets
    /// the bundled ones (a lineage's by name).
    #[test]
    fn an_edit_from_before_resistances_and_feature_texts_keeps_the_bundled_ones() {
        let find = |kind: &str, name: &str| {
            bundled()[kind].as_array().unwrap().iter().find(|e| e["name"] == name).unwrap().clone()
        };
        let mut tiefling = find("species", "Tiefling");
        for field in ["resistances", "resources"] {
            tiefling.as_object_mut().unwrap().remove(field);
        }
        for c in tiefling["choices"].as_array_mut().unwrap() {
            c.as_object_mut().unwrap().remove("resistances");
        }
        let mut monk = find("classes", "Monk");
        monk.as_object_mut().unwrap().remove("feature_texts");
        let tiefling = check("species", "Tiefling", Some(tiefling)).unwrap();
        let monk = check("classes", "Monk", Some(monk)).unwrap();
        let data = merged(&[edit("species", "Tiefling", tiefling), edit("classes", "Monk", monk)]);
        let got =
            |kind: &str, name: &str| data[kind].as_array().unwrap().iter().find(|e| e["name"] == name).unwrap().clone();
        assert_eq!(got("species", "Tiefling")["choices"], find("species", "Tiefling")["choices"]);
        assert_eq!(got("species", "Tiefling")["resistances"], json!([]));
        assert_eq!(got("classes", "Monk")["feature_texts"], find("classes", "Monk")["feature_texts"]);
    }

    #[test]
    fn a_subclass_edit_from_before_resources_keeps_the_bundled_ones() {
        let mut land = bundled()["subclasses"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["name"] == "Circle of the Land")
            .unwrap()
            .clone();
        let bundled_uses = land["resources"].clone();
        land.as_object_mut().unwrap().remove("resources");
        land["option_label"] = json!("Terrain");
        let land = check("subclasses", "Circle of the Land", Some(land)).unwrap();
        let data = merged(&[edit("subclasses", "Circle of the Land", land)]);
        let got = data["subclasses"].as_array().unwrap().iter().find(|e| e["name"] == "Circle of the Land").unwrap();
        assert_eq!(got["option_label"], "Terrain");
        assert_eq!(got["resources"], bundled_uses);
    }

    #[test]
    fn lineages_need_names_of_their_own() {
        let elf = || bundled()["species"].as_array().unwrap().iter().find(|e| e["name"] == "Elf").unwrap().clone();
        let with = |name: &str| {
            let mut e = elf();
            e["choices"]
                .as_array_mut()
                .unwrap()
                .push(json!({"name": name, "text": "", "darkvision": 0, "extra_speed": 0, "granted_spells": []}));
            e
        };
        let refused = |e: Value| check("species", "Elf", Some(e)).unwrap_err().to_string();
        assert!(refused(with("  ")).contains("each lineage needs a name"));
        assert!(refused(with(" drow ")).contains("two lineages are called drow"));
        check("species", "Elf", Some(with("Sea Elf"))).unwrap();
        // One stored anyway (from another device, or by hand) is passed over.
        let data = merged(&[edit("species", "Elf", Some(with("")))]);
        let got = data["species"].as_array().unwrap().iter().find(|e| e["name"] == "Elf").unwrap();
        assert_eq!(got["source"], "bundled");
    }

    #[test]
    fn uses_and_free_casts_take_any_form_the_data_uses() {
        let entry = |kind: &str, name: &str| {
            bundled()[kind].as_array().unwrap().iter().find(|e| e["name"] == name).unwrap().clone()
        };
        // Free casts as a Forest Gnome's (Proficiency Bonus) on a subclass, once a Long Rest on a species.
        let mut fiend = entry("subclasses", "Fiend Patron");
        fiend["granted_spells"][0]["free"] = json!({"max": {"proficiency_bonus": true}, "short_rest": "none"});
        // A use counted like Bardic Inspiration, back on a Short Rest from level 5.
        fiend["resources"] = json!([{"name": "Dark Luck", "max": {"ability_mod": "cha", "min": 1},
            "short_rest": {"from_level": 5, "then": "all", "else": "none"}}]);
        check("subclasses", "Fiend Patron", Some(fiend.clone())).unwrap();
        let mut tiefling = entry("species", "Tiefling");
        tiefling["granted_spells"][0]["free"] = json!({"max": {"fixed": 1}, "short_rest": "none"});
        check("species", "Tiefling", Some(tiefling)).unwrap();
        // What the Rules data page's editors start a new use, free casts and lineage with.
        let mut elf = entry("species", "Elf");
        elf["resource"] = json!({"name": "", "max": {"fixed": 1}, "short_rest": "none"});
        elf["granted_spells"] = json!([{"feature": "", "level": 1, "spells": [{"name": "", "level": 1, "srd_id": ""}],
            "option": "", "always_prepared": true, "free": {"max": {"fixed": 2}, "short_rest": "none"}}]);
        elf["choices"]
            .as_array_mut()
            .unwrap()
            .push(json!({"name": "Sea Elf", "text": "", "darkvision": 0, "extra_speed": 0, "granted_spells": []}));
        check("species", "Elf", Some(elf)).unwrap();
        let mut land = entry("subclasses", "Circle of the Land");
        land["resources"][0]["max"] = json!({"by_level": {}});
        check("subclasses", "Circle of the Land", Some(land)).unwrap();
        // But each form must be whole, and one of the forms.
        fiend["resources"][0]["max"] = json!({"ability_mod": "cha"});
        assert!(
            check("subclasses", "Fiend Patron", Some(fiend.clone()))
                .unwrap_err()
                .to_string()
                .contains("min is missing")
        );
        fiend["resources"][0]["max"] = json!({"uses": 2});
        assert!(
            check("subclasses", "Fiend Patron", Some(fiend.clone()))
                .unwrap_err()
                .to_string()
                .contains("should have one of")
        );
        fiend["resources"][0]["max"] = json!({"fixed": 1});
        fiend["resources"][0]["short_rest"] = json!({"from_level": 5});
        assert!(check("subclasses", "Fiend Patron", Some(fiend)).unwrap_err().to_string().contains("then is missing"));
    }

    /// Every spell a class, subclass, species or lineage grants is the SRD's (SRD 5.2.1), read from
    /// the SRD's own words independently of the build script: each subclass's spell table row for
    /// row, each class feature's text, each lineage's row of its table (or its paragraph). And the
    /// other way round: every spell a class's text says you "always have" prepared is granted.
    #[test]
    fn granted_spells_match_the_srd() {
        use crate::schemas::Edition;
        /// A spell table's rows: the level, and the spells.
        type Rows = Vec<(i64, Vec<String>)>;
        let tidy = |t: &str| t.replace(['\u{2019}', '\u{2018}'], "'");
        let body = |id: &str| {
            tidy(&crate::srd::get(Edition::E2024, id).unwrap_or_else(|| panic!("{id}")).body.unwrap_or_default())
        };
        let italics = |text: &str| -> Vec<String> { text.split('_').skip(1).step_by(2).map(str::to_string).collect() };
        let names = |g: &Value| -> Vec<String> {
            g["spells"].as_array().unwrap().iter().map(|s| tidy(s["name"].as_str().unwrap())).collect()
        };
        // From a heading to the next heading.
        let section = |text: &str, heading: &str| -> String {
            let start = text.find(heading).unwrap_or_else(|| panic!("no {heading:?}"));
            let rest = &text[start + heading.len()..];
            rest[..rest.find("\n#").unwrap_or(rest.len())].to_string()
        };
        let data = bundled();
        let mut granted = 0;
        let every = |entry: &Value| entry["granted_spells"].as_array().cloned().unwrap_or_default();

        // Each spell is the SRD's, with its id and level.
        let mut sources: Vec<Value> = vec![];
        for kind in ["classes", "subclasses", "species"] {
            for e in data[kind].as_array().unwrap() {
                sources.extend(every(e));
                for c in e["choices"].as_array().into_iter().flatten() {
                    sources.extend(every(c));
                }
            }
        }
        for g in &sources {
            for sp in g["spells"].as_array().unwrap() {
                let entry = crate::srd::get(Edition::E2024, sp["srd_id"].as_str().unwrap()).expect("a spell");
                assert_eq!(entry.name, sp["name"].as_str().unwrap());
                assert_eq!(entry.data["level"], sp["level"], "{}", entry.name);
                granted += 1;
            }
        }
        assert!(granted > 0);

        // Subclasses: the SRD's, one per class; each spell table row for row (Circle of the Land's
        // one per land type); grants with free casts by their feature's text.
        let mut srd_subclasses = vec![];
        for class in data["classes"].as_array().unwrap() {
            let cname = name_of(class);
            let text = body(&format!("classes/{}", cname.to_lowercase()));
            srd_subclasses.extend(text.match_indices(&format!("### {cname} Subclass: ")).map(|(i, h)| {
                let rest = &text[i + h.len()..];
                (cname.to_string(), rest[..rest.find('\n').unwrap()].to_string())
            }));
        }
        let ours: Vec<(String, String)> = data["subclasses"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| (s["class"].as_str().unwrap().to_string(), name_of(s).to_string()))
            .collect();
        let mut sorted = srd_subclasses.clone();
        sorted.sort();
        let mut ours_sorted = ours.clone();
        ours_sorted.sort();
        assert_eq!(ours_sorted, sorted);
        for sub in data["subclasses"].as_array().unwrap() {
            let text = body(&format!("classes/{}", sub["class"].as_str().unwrap().to_lowercase()));
            let mut tables: Vec<(String, Rows)> = vec![];
            for g in every(sub) {
                if !g["free"].is_null() {
                    let words = section(&text, &format!(": {}\n", g["feature"].as_str().unwrap()));
                    for n in names(&g) {
                        assert!(words.contains(&format!("_{n}_")) && words.contains("without"), "{n}: {words}");
                    }
                    continue;
                }
                let option = g["option"].as_str().unwrap();
                let heading = if option.is_empty() {
                    format!("##### {}\n", g["feature"].as_str().unwrap())
                } else {
                    format!("##### {option} Land\n")
                };
                let row = (g["level"].as_i64().unwrap(), names(&g));
                match tables.iter_mut().find(|(h, _)| *h == heading) {
                    Some((_, rows)) => rows.push(row),
                    None => tables.push((heading, vec![row])),
                }
            }
            for (heading, rows) in tables {
                let srd_rows: Rows = section(&text, &heading)
                    .lines()
                    .filter_map(|l| {
                        let cells: Vec<&str> = l.split('|').map(str::trim).collect();
                        let level = cells.get(1)?.parse().ok()?;
                        Some((level, italics(cells[2])))
                    })
                    .collect();
                assert_eq!(rows, srd_rows, "{heading}");
            }
        }

        // Class features: each in its own words; and every "always have … prepared" spell is granted.
        for class in data["classes"].as_array().unwrap() {
            let cname = name_of(class);
            let text = body(&format!("classes/{}", cname.to_lowercase()));
            let mut all: Vec<String> = every(class).iter().flat_map(&names).collect();
            for sub in data["subclasses"].as_array().unwrap().iter().filter(|s| s["class"] == cname) {
                all.extend(every(sub).iter().flat_map(&names));
            }
            for g in every(class) {
                let words = section(&text, &format!("#### Level {}: {}\n", g["level"], g["feature"].as_str().unwrap()));
                assert!(words.contains("always have"), "{cname} {}", g["feature"]);
                assert_eq!(
                    g["free"].is_null(),
                    !words.contains("without expending a spell slot") || cname == "Ranger",
                    "{}",
                    g["feature"]
                );
                for n in names(&g) {
                    assert!(words.contains(&format!("_{n}_")), "{n}");
                }
            }
            for sentence in text.split(". ").filter(|s| s.contains("always have") && s.contains("prepared")) {
                for n in italics(sentence).into_iter().filter(|n| !n.ends_with('.')) {
                    assert!(all.contains(&n), "{cname}: {n} is always prepared but not granted");
                }
            }
        }

        // Species: each lineage's spells are those in its row of the species' table (level 1, 3, 5)
        // or in its paragraph; a species' own grant in its trait's paragraph.
        for species in data["species"].as_array().unwrap() {
            let text = body(&format!("species/{}", name_of(species).to_lowercase()));
            let sname = name_of(species);
            // The other way round: every spell the species' text says you know or always have
            // prepared is granted, by the species or one of its lineages.
            let mut all: Vec<String> = every(species).iter().flat_map(&names).collect();
            for c in species["choices"].as_array().unwrap() {
                all.extend(every(c).iter().flat_map(&names));
            }
            for sentence in text
                .split(". ")
                .filter(|s| (s.contains("know the") && s.contains("cantrip")) || s.contains("always have"))
            {
                for n in italics(sentence).into_iter().filter(|n| !n.ends_with('.')) {
                    assert!(all.contains(&n), "{sname}: {n} isn't granted");
                }
            }
            // The ability its spells use is the player's choice exactly when the SRD says so.
            let choose = text.contains("Intelligence, Wisdom, or Charisma is your spellcasting ability");
            assert_eq!(choose, species["spell_abilities"] == json!(["int", "wis", "cha"]), "{sname}");
            assert_eq!(choose, !all.is_empty(), "{sname}");
            // Free casts: once per Long Rest for the level 3 and 5 spells, or (the Forest Gnome) as many
            // times as the Proficiency Bonus, as the text says.
            for c in species["choices"].as_array().unwrap() {
                for g in every(c) {
                    let free = &g["free"]["max"];
                    if g["level"].as_i64() > Some(1) {
                        assert!(
                            text.contains("You can cast it once without a spell slot") && free == &json!({"fixed": 1}),
                            "{}",
                            name_of(c)
                        );
                    } else if !free.is_null() {
                        let line = text.lines().find(|l| l.starts_with(&format!("**{}.**", name_of(c)))).unwrap();
                        assert!(
                            line.contains("equal to your Proficiency Bonus")
                                && free == &json!({"proficiency_bonus": true}),
                            "{}",
                            name_of(c)
                        );
                    }
                }
            }
            for g in every(species) {
                let line =
                    text.lines().find(|l| l.contains(&format!("_{}._**", g["feature"].as_str().unwrap()))).unwrap();
                assert_eq!(italics(line).iter().filter(|n| !n.ends_with('.')).cloned().collect::<Vec<_>>(), names(&g));
            }
            for choice in species["choices"].as_array().unwrap() {
                let grants = every(choice);
                let at = |level: i64| -> Vec<String> {
                    grants.iter().filter(|g| g["level"] == level).flat_map(&names).collect()
                };
                let cname = name_of(choice);
                if let Some(row) = text.lines().find(|l| l.starts_with(&format!("| {cname} |"))) {
                    let cells: Vec<&str> = row.split('|').map(str::trim).collect();
                    assert_eq!(
                        (italics(cells[2]), italics(cells[3]), italics(cells[4])),
                        (at(1), at(3), at(5)),
                        "{cname}"
                    );
                } else if let Some(paragraph) = text.lines().find(|l| l.starts_with(&format!("**{cname}.**"))) {
                    let mut expected = at(1);
                    expected.sort();
                    let mut unique: Vec<String> = italics(paragraph);
                    unique.sort();
                    unique.dedup();
                    assert_eq!(unique, expected, "{cname}");
                } else {
                    assert!(grants.is_empty(), "{cname}: granted spells but nothing in the SRD");
                }
            }
        }
    }

    /// Every spell choice says what its feature's own words say (SRD 5.2.1): the lists, the level,
    /// how many, whether always prepared, free or at will, the casting time, from the spellbook, up
    /// to the class's slots, when it can be changed, and the spell it stands in for.
    #[test]
    fn spell_choices_match_the_srd() {
        use crate::schemas::Edition;
        let body =
            |id: &str| crate::srd::get(Edition::E2024, id).unwrap_or_else(|| panic!("{id}")).body.unwrap_or_default();
        // A feature's passage: from its first "#### Level N: Feature" to the next heading.
        let feature = |text: &str, name: &str| -> (u64, String) {
            let at = text.find(&format!(": {name}\n")).unwrap_or_else(|| panic!("no {name}"));
            let head = &text[text[..at].rfind("#### Level ").unwrap()..at];
            let level = head.trim_start_matches("#### Level ").parse().unwrap();
            let rest = &text[at..];
            (level, rest[..rest[1..].find("\n#").map_or(rest.len(), |i| i + 1)].to_string())
        };
        let mut checked = 0;
        let mut check = |c: &Value, passage: &str, owner: &str| {
            let has = |words: &str| passage.contains(words);
            let key = format!("{owner} {}", c["key"]);
            // A spellbook's spells are the class's own list.
            if owner.is_empty() {
                // A feat's list is checked against its name (below).
            } else if c["spellbook"] == true {
                assert_eq!(c["lists"], json!([owner]), "{key}: the spellbook's list");
            } else {
                for list in c["lists"].as_array().unwrap() {
                    assert!(has(list.as_str().unwrap()), "{key}: {list}");
                }
            }
            let (low, high) = (c["min_level"].as_u64().unwrap(), c["max_level"].as_u64().unwrap());
            if low == high {
                assert!(if low == 0 { has("cantrip") } else { has(&format!("level {low}")) }, "{key}: level {low}");
            }
            if c["count"] == 2 {
                assert!(has("two"), "{key}: two");
            }
            assert_eq!(c["always_prepared"] == true, has("always have"), "{key}: always prepared");
            let free = !c["free"].is_null() || c["at_will"] == true;
            assert_eq!(free, has("without expending a spell slot") || has("without a spell slot"), "{key}: free");
            assert_eq!(c["at_will"] == true, has("at will"), "{key}: at will");
            if !c["free"].is_null() {
                assert_eq!(c["free"]["short_rest"] == "all", has("Short or Long Rest"), "{key}: back on a Short Rest");
            }
            assert_eq!(c["casting_time"] == "Action", has("casting time of an action"), "{key}: casting time");
            assert_eq!(c["spellbook"] == true, has("spellbook"), "{key}: spellbook");
            assert_eq!(c["up_to_slots"] == true, has("spell for which you have spell slots"), "{key}: up to slots");
            // (Cantrips have no Ritual tag: Pact of the Tome's one sentence asks for both.)
            assert_eq!(c["ritual"] == true, has("Ritual tag") && c["min_level"] != 0, "{key}: ritual");
            match c["change"].as_str().unwrap() {
                "level" => assert!(
                    has("replace") && (has("gain a new level") || has(&format!("gain a {owner} level"))),
                    "{key}: change"
                ),
                "long_rest" => assert!(has("replace") && has("finish a Long Rest"), "{key}: change"),
                "never" => assert!(!has("replace"), "{key}: change"),
                "rest" => assert!(has("at the end of a Short or Long Rest"), "{key}: change"),
                other => panic!("{key}: change {other}"),
            }
            // One that comes with a Fighting Style option (Blessed Warrior) is that option's.
            if let Some(option) = c["option"].as_str().filter(|s| !s.is_empty()) {
                assert!(
                    has(&format!("**_{option}._**")) || passage.starts_with(&format!("#### {option}\n")),
                    "{key}: option {option}"
                );
            }
            if let Some(spell) = c["replaces"].as_str().filter(|s| !s.is_empty()) {
                assert!(has(&format!("_{spell}_")), "{key}: replaces {spell}");
            }
            checked += 1;
        };
        let data = bundled();
        for class in data["classes"].as_array().unwrap() {
            let cname = name_of(class);
            let text = body(&format!("classes/{}", cname.to_lowercase()));
            for c in class["spell_choices"].as_array().unwrap() {
                // An invocation's (Pact of the Tome): its own section, from Warlock level 1.
                let option = c["option"].as_str().unwrap_or("");
                if let Some(at) = text.find(&format!("\n#### {option}\n")).filter(|_| !option.is_empty()) {
                    let rest = &text[at + 1..];
                    let passage = &rest[..rest[1..].find("\n#").map_or(rest.len(), |i| i + 1)];
                    assert_eq!(c["level"], 1, "{cname} {}", c["key"]);
                    assert_eq!(c["lists"], json!([]), "{cname} {}: any class's list", c["key"]);
                    assert!(passage.contains("from any class’s spell list"));
                    check(c, passage, cname);
                    continue;
                }
                let (from, passage) = feature(&text, c["feature"].as_str().unwrap());
                // The level it comes at: its heading's, or a later one the passage gives
                // ("Warlock levels 13 (level 7 spell)").
                let level = c["level"].as_u64().unwrap();
                assert!(
                    level == from || passage.contains(&format!("{level} (level {} spell)", c["min_level"])),
                    "{cname} {}",
                    c["key"]
                );
                check(c, &passage, cname);
            }
        }
        for sub in data["subclasses"].as_array().unwrap() {
            let cname = sub["class"].as_str().unwrap();
            let text = body(&format!("classes/{}", cname.to_lowercase()));
            for c in sub["spell_choices"].as_array().unwrap() {
                let (from, passage) = feature(&text, c["feature"].as_str().unwrap());
                assert_eq!(c["level"].as_u64().unwrap(), from, "{} {}", name_of(sub), c["key"]);
                check(c, &passage, cname);
            }
        }
        for feat in data["feats"].as_array().unwrap() {
            let choices = feat["spell_choices"].as_array().unwrap();
            if choices.is_empty() {
                continue;
            }
            // "Magic Initiate (Wizard)" is SRD 5.2.1's Magic Initiate taken with that list.
            let (name, list) = name_of(feat).split_once(" (").unwrap();
            let text = body(&format!("feats/{}", name.to_lowercase().replace(' ', "-")));
            assert!(text.contains("from the Cleric, Druid, or Wizard spell list"));
            assert_eq!(feat["spell_abilities"], json!(["int", "wis", "cha"]));
            for c in choices {
                assert_eq!(c["lists"], json!([list.trim_end_matches(')')]), "{}", name_of(feat));
                // Each part's paragraph, with the Spell Change one after it.
                let part = if c["min_level"] == 0 { "**_Two Cantrips._**" } else { "**_Level 1 Spell._**" };
                let start = text.find(part).unwrap();
                let end = text[start + 2..].find("**_").map_or(text.len(), |i| i + start + 2);
                let change = &text[text.find("**_Spell Change._**").unwrap()..];
                check(
                    c,
                    &format!("{}\n{}", &text[start..end], &change[..change.find("\n").unwrap_or(change.len())]),
                    "",
                );
            }
        }
        for species in data["species"].as_array().unwrap() {
            let text = body(&format!("species/{}", name_of(species).to_lowercase()));
            for lineage in species["choices"].as_array().unwrap() {
                for c in lineage["spell_choices"].as_array().unwrap() {
                    let row =
                        text.lines().find(|l| l.starts_with(&format!("| {} |", name_of(lineage)))).expect("its row");
                    // The row's level 1 cell.
                    let cell = row.split(" | ").nth(1).unwrap();
                    assert_eq!(c["level"], 1);
                    check(c, cell, name_of(species));
                }
            }
        }
        assert_eq!(checked, 19);
    }

    #[test]
    fn a_spell_choice_edit_from_before_options_is_kept() {
        let mut warlock =
            bundled()["classes"].as_array().unwrap().iter().find(|e| e["name"] == "Warlock").unwrap().clone();
        for c in warlock["spell_choices"].as_array_mut().unwrap() {
            c.as_object_mut().unwrap().remove("option");
        }
        warlock["hit_die"] = json!(12);
        check("classes", "Warlock", Some(warlock)).unwrap();
    }

    #[test]
    fn invocations_match_the_srd() {
        use crate::schemas::Edition;
        let text = crate::srd::get(Edition::E2024, "classes/warlock").unwrap().body.unwrap();
        let options =
            &text[text.find("### Eldritch Invocation Options").unwrap()..text.find("### Warlock Spell List").unwrap()];
        let data = bundled();
        let warlock = data["classes"].as_array().unwrap().iter().find(|c| c["name"] == "Warlock").unwrap();
        let list = warlock["invocations"].as_array().unwrap();
        // Every one in the SRD, and nothing else.
        assert_eq!(list.len(), options.matches("\n#### ").count());
        for inv in list {
            let name = inv["name"].as_str().unwrap();
            let body = inv["text"].as_str().unwrap();
            assert!(options.contains(&format!("#### {name}\n\n{body}")), "{name}: text");
            let need = body.lines().next().filter(|l| l.starts_with("_Prerequisite:")).unwrap_or("");
            let level = inv["level"].as_u64().unwrap();
            assert_eq!(level > 1, need.contains(&format!("Level {level}+ Warlock")), "{name}: level");
            let requires = inv["requires"].as_str().unwrap();
            assert_eq!(!requires.is_empty(), need.contains(&format!("{requires} Invocation")), "{name}: requires");
            assert_eq!(
                inv["repeatable"] == true,
                body.contains("You can gain this invocation more than once"),
                "{name}"
            );
            // Its spells: each one it casts without a slot, by the SRD's name, once a Long Rest if it says so.
            let spells = inv["spells"].as_array().unwrap();
            assert_eq!(!spells.is_empty(), body.contains("without expending a spell slot"), "{name}: spells");
            for sp in spells {
                assert!(body.contains(&format!("_{}_", sp["name"].as_str().unwrap())), "{name}: {sp}");
            }
            assert_eq!(!inv["free"].is_null(), body.contains("once without expending"), "{name}: once");
        }
        assert_eq!(list.len(), 28);
    }

    #[test]
    fn feature_options_match_the_srd() {
        use crate::schemas::Edition;
        let data = bundled();
        let mut checked = 0;
        for class in data["classes"].as_array().unwrap() {
            let cname = name_of(class);
            let text =
                crate::srd::get(Edition::E2024, &format!("classes/{}", cname.to_lowercase())).unwrap().body.unwrap();
            for f in class["feature_options"].as_array().unwrap() {
                let heading = format!("#### Level {}: {}\n", f["level"], f["feature"].as_str().unwrap());
                let at = text.find(&heading).unwrap_or_else(|| panic!("{cname}: {heading}"));
                let rest = &text[at + heading.len()..];
                let passage = &rest[..rest.find("\n#").unwrap_or(rest.len())];
                for o in f["options"].as_array().unwrap() {
                    let name = o["name"].as_str().unwrap();
                    let start = passage.find(&format!("**_{name}._** ")).unwrap_or_else(|| panic!("{cname}: {name}"));
                    let para = &passage[start..];
                    let para = &para[..para.find('\n').unwrap_or(para.len())];
                    // The text is the SRD's, word for word, and each number is read from it.
                    assert!(para.ends_with(o["text"].as_str().unwrap()), "{cname} {name}: text");
                    assert_eq!(
                        o["martial_weapons"] == true,
                        para.contains("proficiency with Martial weapons"),
                        "{name}"
                    );
                    let armor = o["armor"].as_str().unwrap();
                    assert_eq!(!armor.is_empty(), para.contains("armor"), "{name}: armor");
                    if !armor.is_empty() {
                        let word = format!("{}{}", armor[..1].to_uppercase(), &armor[1..]);
                        assert!(para.contains(&format!("training with {word} armor")), "{name}: {armor}");
                    }
                    assert_eq!(o["extra_cantrips"] == 1, para.contains("one extra cantrip"), "{name}: cantrip");
                    let bonus = &o["check_bonus"];
                    assert_eq!(!bonus.is_null(), para.contains("bonus to your"), "{name}: check bonus");
                    if !bonus.is_null() {
                        let skills: Vec<&str> =
                            bonus["skills"].as_array().unwrap().iter().map(|x| x.as_str().unwrap()).collect();
                        assert!(
                            para.contains(&format!("Intelligence ({}) checks", skills.join(" or "))),
                            "{name}: skills"
                        );
                        assert_eq!(bonus["ability"], "wis");
                        assert!(
                            para.contains("equals your Wisdom modifier (minimum") && para.contains("of +1)"),
                            "{name}"
                        );
                        assert_eq!(bonus["min"], 1);
                    }
                    checked += 1;
                }
            }
            // Fighting Style options other than the feats: each is named in the class's Fighting Style.
            for option in class["style_options"].as_array().unwrap() {
                assert!(
                    text.contains(&format!("**_{}._** You learn two", option.as_str().unwrap())),
                    "{cname}: {option}"
                );
                assert!(
                    class["spell_choices"].as_array().unwrap().iter().any(|c| c["option"] == *option),
                    "{cname}: {option}'s spells"
                );
                checked += 1;
            }
        }
        assert_eq!(checked, 6);
    }

    #[test]
    fn an_edit_from_before_spell_choices_keeps_the_bundled_ones() {
        let find = |kind: &str, name: &str| {
            bundled()[kind].as_array().unwrap().iter().find(|e| e["name"] == name).unwrap().clone()
        };
        let mut warlock = find("classes", "Warlock");
        warlock.as_object_mut().unwrap().remove("spell_choices");
        let mut feat = find("feats", "Magic Initiate (Wizard)");
        feat.as_object_mut().unwrap().remove("spell_choices");
        feat.as_object_mut().unwrap().remove("spell_abilities");
        let mut elf = find("species", "Elf");
        for c in elf["choices"].as_array_mut().unwrap() {
            c.as_object_mut().unwrap().remove("spell_choices");
        }
        let edits = [
            edit("classes", "Warlock", check("classes", "Warlock", Some(warlock)).unwrap()),
            edit("feats", "Magic Initiate (Wizard)", check("feats", "Magic Initiate (Wizard)", Some(feat)).unwrap()),
            edit("species", "Elf", check("species", "Elf", Some(elf)).unwrap()),
        ];
        let data = merged(&edits);
        let got =
            |kind: &str, name: &str| data[kind].as_array().unwrap().iter().find(|e| e["name"] == name).unwrap().clone();
        assert_eq!(got("classes", "Warlock")["spell_choices"], find("classes", "Warlock")["spell_choices"]);
        let mi = got("feats", "Magic Initiate (Wizard)");
        assert_eq!(mi["source"], "edited");
        assert_eq!(mi["spell_choices"], find("feats", "Magic Initiate (Wizard)")["spell_choices"]);
        assert_eq!(mi["spell_abilities"], json!(["int", "wis", "cha"]));
        assert_eq!(got("species", "Elf")["choices"], find("species", "Elf")["choices"]);
    }

    #[test]
    fn spell_choices_need_keys_of_their_own() {
        let mut warlock =
            bundled()["classes"].as_array().unwrap().iter().find(|e| e["name"] == "Warlock").unwrap().clone();
        let first = warlock["spell_choices"][0].clone();
        warlock["spell_choices"].as_array_mut().unwrap().push(first);
        assert!(check("classes", "Warlock", Some(warlock)).unwrap_err().to_string().contains("a key of its own"));
        let mut elf = bundled()["species"].as_array().unwrap().iter().find(|e| e["name"] == "Elf").unwrap().clone();
        let high = elf["choices"].as_array_mut().unwrap().iter_mut().find(|l| l["name"] == "High Elf").unwrap();
        let mut again = high["spell_choices"][0].clone();
        again["key"] = json!(" cantrip ");
        high["spell_choices"].as_array_mut().unwrap().push(again);
        assert!(check("species", "Elf", Some(elf)).unwrap_err().to_string().contains("a key of its own"));
    }

    #[test]
    fn spell_lists_match_the_srd() {
        use crate::schemas::Edition;
        // Each other list a class may prepare from is its feature's, at its level: the feature's
        // text names the class's own list and each of the others.
        let mut found = 0;
        for class in bundled()["classes"].as_array().unwrap() {
            let cname = name_of(class);
            let text =
                crate::srd::get(Edition::E2024, &format!("classes/{}", cname.to_lowercase())).unwrap().body.unwrap();
            for l in class["spell_lists"].as_array().unwrap() {
                let heading = format!("#### Level {}: {}\n", l["level"], l["feature"].as_str().unwrap());
                let start = text.find(&heading).unwrap_or_else(|| panic!("{cname}: no {heading:?}"));
                let rest = &text[start + heading.len()..];
                let body = &rest[..rest.find("\n#").unwrap_or(rest.len())];
                let named: Vec<&str> = l["lists"].as_array().unwrap().iter().map(|x| x.as_str().unwrap()).collect();
                let all = format!(
                    "{cname}, {}, and {} spell lists",
                    named[..named.len() - 1].join(", "),
                    named[named.len() - 1]
                );
                assert!(body.contains(&all), "{cname}: {all:?} not in {body}");
                assert!(body.contains(&format!("count as {cname} spells")), "{cname}");
                found += 1;
            }
        }
        assert!(found > 0);
    }

    #[test]
    fn subclass_resources_are_srd_features() {
        use crate::schemas::Edition;
        // Each use a class or subclass gives that starts at a level (by its count, its `level`, or
        // a fixed number from level 1) is a feature of its class's text at that level, back on a
        // Long Rest only (short_rest "none") when the feature says so. Uses counted by the class
        // table or an ability modifier from level 1 have no level of their own to check.
        let mut found = 0;
        let classes = bundled()["classes"].as_array().unwrap().iter().map(|c| (name_of(c), c, false));
        let subclasses =
            bundled()["subclasses"].as_array().unwrap().iter().map(|s| (s["class"].as_str().unwrap(), s, true));
        for (class, entry, sub) in classes.chain(subclasses) {
            let text =
                crate::srd::get(Edition::E2024, &format!("classes/{}", class.to_lowercase())).unwrap().body.unwrap();
            for r in entry["resources"].as_array().unwrap() {
                let name = r["name"].as_str().unwrap();
                let feature = name.split(" (").next().unwrap().replace('\'', "’");
                let by_level = r["max"]["by_level"]
                    .as_object()
                    .map(|l| l.keys().map(|k| k.parse::<u64>().unwrap()).min().unwrap());
                let fixed = r["max"].get("fixed").map(|_| 1);
                let Some(from) = r["level"].as_u64().or(by_level).or(fixed) else {
                    assert!(!sub, "{name}: a subclass's use starts at a level");
                    continue;
                };
                let heading = format!("#### Level {from}: {feature}\n");
                let start = text.find(&heading).unwrap_or_else(|| panic!("{name}: no {heading:?} in {class}"));
                let rest = &text[start + heading.len()..];
                let body = &rest[..rest.find("\n#").unwrap_or(rest.len())];
                if r["short_rest"] == "none" {
                    assert!(
                        body.contains("until you finish a Long Rest")
                            || body.contains("finish a Long Rest before")
                            || body.contains("when you finish a Long Rest"),
                        "{name}"
                    );
                } else {
                    assert!(body.contains("Short or Long Rest"), "{name}");
                }
                found += 1;
            }
        }
        assert!(found > 0);
    }

    #[test]
    fn species_resistances_and_uses_match_the_srd() {
        use crate::schemas::Edition;
        // A species' Resistances are in its text ("Resistance to Poison"), a lineage's on its row
        // (a Tiefling legacy's) or in the Draconic Ancestors table (a Dragonborn's: "| Black | Acid |").
        // Its other uses are traits of its text, once per Long Rest.
        let mut found = 0;
        for sp in bundled()["species"].as_array().unwrap() {
            let name = name_of(sp);
            let text =
                crate::srd::get(Edition::E2024, &format!("species/{}", name.to_lowercase())).unwrap().body.unwrap();
            for d in sp["resistances"].as_array().unwrap() {
                assert!(text.contains(&format!("Resistance to {}", d.as_str().unwrap())), "{name}: {d}");
                found += 1;
            }
            for l in sp["choices"].as_array().unwrap() {
                for d in l["resistances"].as_array().unwrap() {
                    let d = d.as_str().unwrap();
                    let lineage = name_of(l).split(" (").next().unwrap();
                    let row = text.lines().find(|r| r.starts_with(&format!("| {lineage} |"))).unwrap_or("");
                    assert!(
                        row.contains(&format!("Resistance to {d}")) || row == format!("| {lineage} | {d} |"),
                        "{name} {lineage}: {d} not in {row:?}"
                    );
                    found += 1;
                }
            }
            for r in sp["resources"].as_array().unwrap() {
                let trait_name = r["name"].as_str().unwrap();
                let start =
                    text.find(&format!("**_{trait_name}._**")).unwrap_or_else(|| panic!("{name}: no {trait_name}"));
                let body = &text[start..text[start..].find("\n\n").map_or(text.len(), |e| start + e)];
                assert!(body.contains("Long Rest"), "{name}: {trait_name}");
                if let Some(from) = r["max"]["by_level"].as_object().and_then(|l| l.keys().next()) {
                    assert!(
                        text[start..].contains(&format!("character level {from}")),
                        "{name}: {trait_name} from {from}"
                    );
                }
                found += 1;
            }
        }
        assert_eq!(found, 17, "1 species and 13 lineage resistances, 3 uses");
    }
}
