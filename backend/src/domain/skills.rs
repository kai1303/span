use super::{field, Value};
use std::collections::HashMap;

pub(crate) const SKILLS: &[&str] = &[
    "technical",
    "design",
    "quality",
    "solving",
    "ownership",
    "delivery",
    "communication",
    "leadership",
    "impact",
    "operations",
];

fn score(value: &Value) -> bool {
    matches!(value.as_u64(), Some(1..=5))
}

fn rating(value: &Value, imported: bool) -> bool {
    let Some(fields) = value.as_object() else {
        return false;
    };
    let has_self = fields.contains_key("self");
    let separate = imported && has_self;
    (fields.contains_key("selfNote") == separate)
        && (fields.contains_key("manager") || fields.contains_key("self"))
        && fields.get("note").and_then(Value::as_str).is_some_and(|s| {
            ((separate && !fields.contains_key("manager") && s.is_empty()) || !s.trim().is_empty())
                && s.encode_utf16().count() <= 2000
        })
        && fields.iter().all(|(key, v)| match key.as_str() {
            "self" | "manager" => score(v),
            "selfNote" => v
                .as_str()
                .is_some_and(|s| !s.trim().is_empty() && s.encode_utf16().count() <= 2000),
            "note" => true,
            "record" => v.is_string(),
            _ => false,
        })
}

pub fn valid(history: &Value) -> bool {
    let Some(rows) = history.as_array() else {
        return false;
    };
    let mut seen = std::collections::HashSet::new();
    rows.iter().all(|row| {
        let quarter = field(row, "quarter");
        let imported = row.get("submission").is_some();
        if imported
            && (field(row, "submission").len() != 32
                || !field(row, "submission")
                    .bytes()
                    .all(|b| b.is_ascii_hexdigit()))
        {
            return false;
        }
        matches!(
            quarter.as_bytes(),
            [
                b'1'..=b'9',
                b'0'..=b'9',
                b'0'..=b'9',
                b'0'..=b'9',
                b'-',
                b'Q',
                b'1'..=b'4'
            ]
        ) && seen.insert(quarter)
            && row
                .as_object()
                .is_some_and(|obj| obj.len() == 3 + usize::from(imported))
            && score(&row["target"])
            && row["ratings"].as_object().is_some_and(|ratings| {
                !ratings.is_empty()
                    && ratings
                        .iter()
                        .all(|(k, v)| SKILLS.contains(&k.as_str()) && rating(v, imported))
            })
    })
}

pub fn linked(person: &Value, records: &HashMap<&str, &Value>) -> bool {
    person["skillReviews"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| row["ratings"].as_object())
        .flat_map(|ratings| ratings.values())
        .filter_map(|v| v["record"].as_str())
        .all(|id| {
            records
                .get(id)
                .is_some_and(|item| match field(item, "kind") {
                    "meeting" | "growth" => item["people"]
                        .as_array()
                        .is_some_and(|p| p.contains(&person["id"])),
                    "project" | "incident" | "decision" | "document" | "issue" | "commitment" => {
                        true
                    }
                    _ => false,
                })
        })
}

// If a private note is reassigned, retain the observation but detach the original link.
pub fn remove_unrelated(items: &mut [Value], note: &Value) {
    let people = note["people"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    for person in items {
        if person.get("skillReviews").is_some() && !people.contains(&person["id"]) {
            unlink(person, field(note, "id"));
        }
    }
}

pub fn unlink(person: &mut Value, id: &str) {
    for row in person
        .get_mut("skillReviews")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        if let Some(ratings) = row["ratings"].as_object_mut() {
            for rating in ratings.values_mut() {
                if rating["record"] == id {
                    rating.as_object_mut().unwrap().remove("record");
                }
            }
        }
    }
}

#[cfg(test)]
#[path = "skill_tests.rs"]
mod tests;
