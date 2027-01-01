use super::{field, schema};
use crate::model::{Outcome, Problem, Workspace};
use serde_json::Value;

fn validate(row: &Value) -> Outcome<()> {
    let invalid =
        || Problem::invalid("Invalid impact entry. Check the date, text and required fields.");
    let obj = row.as_object().ok_or_else(invalid)?;
    let text = |key: &str, max: usize| {
        row[key]
            .as_str()
            .is_some_and(|s| s.encode_utf16().count() <= max)
    };
    let date = |key: &str| schema::valid("start", &row[key]) && row[key] != "";
    let number = |key: &str, max: u64| row[key].as_u64().is_some_and(|n| n <= max);
    let title = text("title", 240) && !field(row, "title").trim().is_empty();
    let extra: &[&str] = match field(row, "kind") {
        "entry"
            if title
                && matches!(
                    field(row, "category"),
                    "Delivery" | "Review" | "Incident" | "Mentoring" | "Learning" | "Other"
                )
                && text("source", 320)
                && (row["goalId"] == "" || schema::valid("id", &row["goalId"])) =>
        {
            &["title", "category", "source", "goalId"]
        }
        "goal"
            if title
                && text("feedback", 4000)
                && matches!(
                    field(row, "stage"),
                    "Planned" | "Practicing" | "Demonstrated"
                ) =>
        {
            &["title", "feedback", "stage"]
        }
        "assessment"
            if title
                && date("start")
                && field(row, "start") <= field(row, "date")
                && !field(row, "note").trim().is_empty() =>
        {
            &["title", "start"]
        }
        "focus"
            if number("planned", 1440)
                && number("actual", 1440)
                && number("interruptions", 1440) =>
        {
            &["planned", "actual", "interruptions"]
        }
        _ => return Err(invalid()),
    };
    if !schema::valid("id", &row["id"])
        || !date("date")
        || !text("note", 32000)
        || obj.keys().any(|k| {
            !matches!(k.as_str(), "id" | "kind" | "date" | "note") && !extra.contains(&k.as_str())
        })
    {
        return Err(invalid());
    }
    Ok(())
}

pub fn change(data: &mut Workspace, id: Option<&str>, input: Option<Value>) -> Outcome<()> {
    let rows = &mut data.impact;
    let prior = id
        .map(|key| {
            rows.get(key)
                .ok_or_else(|| Problem(404, "Impact entry not found.".into()))
        })
        .transpose()?;
    let Some(row) = input else {
        let key = id.ok_or_else(|| Problem::invalid("Missing impact identifier."))?;
        if rows.values().any(|r| r["goalId"] == key) {
            return Err(Problem(
                409,
                "Unlink this goal from journal entries before deleting it.".into(),
            ));
        }
        rows.remove(key);
        return Ok(());
    };
    validate(&row)?;
    let key = field(&row, "id");
    if prior.is_some_and(|old| old["id"] != key || old["kind"] != row["kind"])
        || (id.is_none() && rows.contains_key(key))
    {
        return Err(Problem(
            409,
            "The impact identifier and type must be unique and cannot change.".into(),
        ));
    }
    let goal = field(&row, "goalId");
    if !goal.is_empty() && !rows.get(goal).is_some_and(|r| r["kind"] == "goal") {
        return Err(Problem::invalid("Choose an existing growth goal."));
    }
    let source = field(&row, "source");
    if rows.values().any(|r| {
        r["id"] != key
            && ((!source.is_empty() && r["source"] == source)
                || (row["kind"] == "focus" && r["kind"] == "focus" && r["date"] == row["date"]))
    }) {
        return Err(Problem(
            409,
            "This evidence or focus day is already saved.".into(),
        ));
    }
    rows.insert(key.to_owned(), row);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn private_evidence_and_focus_are_unique_and_validated() {
        let mut data = Workspace::default();
        let mut row = json!({"id":"log","kind":"focus","date":"2026-12-20","actual":40,"planned":60,"interruptions":1,"note":"private"});
        change(&mut data, None, Some(row.clone())).unwrap();
        assert!(!json!(data).to_string().contains("private"));
        row["id"] = json!("duplicate");
        assert!(change(&mut data, None, Some(row.clone())).is_err());
        row["date"] = json!("2026-12-21");
        row["actual"] = json!(-1);
        assert!(change(&mut data, None, Some(row)).is_err());
        let mut entry = json!({"kind":"entry","id":"entry","title":"Release","note":"","date":"2026-12-20","source":"task:test","goalId":"goal","category":"Delivery"});
        assert!(change(&mut data, None, Some(entry.clone())).is_err());
        change(&mut data,None,Some(json!({"id":"goal","kind":"goal","title":"Skill","date":"2027-01-02","stage":"Practicing","note":"","feedback":""}))).unwrap();
        change(&mut data, None, Some(entry.clone())).unwrap();
        entry["id"] = json!("other");
        assert!(change(&mut data, None, Some(entry)).is_err());
        assert!(change(&mut data, Some("goal"), None).is_err());
    }
}
