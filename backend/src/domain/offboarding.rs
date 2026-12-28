use super::{field, schema::valid, Outcome, Problem, Value};
use std::collections::HashSet;
fn systems(row: &Value) -> &[Value] {
    row.get("systemAccess")
        .unwrap_or(&row["onboarding"]["lists"][1])
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
}
// Each pair stays in its own stage. Older plans use the default order.
fn valid_task_order(order: &Value) -> bool {
    let Some([a, b, c, d]) = order.as_array().map(Vec::as_slice) else {
        return false;
    };
    ((a == "work" && b == "knowledge") || (a == "knowledge" && b == "work"))
        && ((c == "equipment" && d == "exit") || (c == "exit" && d == "equipment"))
}

pub(super) fn validate(row: &Value) -> Outcome<()> {
    let Some(p) = row.get("offboarding") else {
        return Ok(());
    };
    let invalid =
        || Problem::invalid("Review the departure date, owner, handover and access checks.");
    let checks = ["work", "knowledge", "inventory", "equipment", "exit"];
    let closed = p["completed"] != "";
    let today = chrono::Local::now().date_naive().to_string();
    if row["kind"] != "person"
        || p.as_object()
            .is_none_or(|obj| obj.len() != 9 + usize::from(obj.contains_key("taskOrder")))
        || p.get("taskOrder")
            .is_some_and(|order| !valid_task_order(order))
        || !valid("projectId", &p["owner"])
        || p["owner"] == row["id"]
        || !valid("start", &p["lastDay"])
        || p["lastDay"] == ""
        || !valid("start", &p["completed"])
        || checks
            .iter()
            .any(|&k| !p[k].is_boolean() || (closed && p[k] != true))
        || closed
            && (field(p, "completed") < field(p, "lastDay")
                || field(p, "completed") > today.as_str())
    {
        return Err(invalid());
    }
    let mut names: HashSet<_> = systems(row).iter().map(|t| field(t, "title")).collect();
    for r in p["removals"].as_array().ok_or_else(invalid)? {
        let note = field(r, "note");
        if r.as_object().is_none_or(|o| o.len() != 4)
            || !names.remove(field(r, "system"))
            || !matches!(field(r, "outcome"), "Removed" | "No access")
            || !valid("start", &r["date"])
            || r["date"] == ""
            || field(r, "date") > today.as_str()
            || closed && field(r, "date") > field(p, "completed")
            || note.trim().is_empty()
            || note.encode_utf16().count() > 300
        {
            return Err(invalid());
        }
    }
    if closed && !names.is_empty() {
        return Err(invalid());
    }
    Ok(())
}

pub(super) fn check_change(row: &Value, prior: Option<&Value>) -> Outcome<()> {
    let Some(old) = prior else { return Ok(()) };
    if old.get("offboarding").is_none() && row.get("offboarding").is_none() {
        return Ok(());
    }
    let previous = &old["offboarding"];
    if !previous.is_null()
        && previous["completed"] != ""
        && (previous != &row["offboarding"] || systems(old) != systems(row))
    {
        return Err(Problem::invalid("Keep the completed departure record."));
    }
    let current = &row["offboarding"];
    let saved = previous["removals"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    let updated = current["removals"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    if !updated.starts_with(saved) {
        return Err(Problem::invalid("Keep the access review history."));
    }
    if old["onboarding"]["stage"] != row["onboarding"]["stage"] {
        return Err(Problem::invalid(
            "Keep onboarding progress during offboarding.",
        ));
    }
    let before = systems(old);
    let after = systems(row);
    if before != after {
        // Valid inventories have unique system names. Moving intact rows keeps the review valid.
        let reordered =
            before.len() == after.len() && before.iter().all(|task| after.contains(task));
        if previous.is_null()
            || current.is_null()
            || (!reordered && current["inventory"] != false)
            || saved != updated
        {
            return Err(Problem::invalid(
                "Save system changes separately and confirm the inventory again.",
            ));
        }
        for review in saved {
            let name = &review["system"];
            if before.iter().find(|t| t["title"] == *name)
                != after.iter().find(|t| t["title"] == *name)
            {
                return Err(Problem::invalid(
                    "Keep systems with recorded removal evidence.",
                ));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn task_order_stays_within_stages_and_preserves_all_checks() {
        let mut row = json!({"kind":"person","id":"employee","offboarding":{
            "owner":"","lastDay":"2026-01-01","work":true,"knowledge":false,"inventory":false,
            "equipment":false,"exit":false,"completed":"","removals":[]}});
        assert!(validate(&row).is_ok());
        row["offboarding"]["taskOrder"] = json!(["knowledge", "work", "exit", "equipment"]);
        assert!(validate(&row).is_ok());
        for invalid in [
            json!(["exit", "work", "knowledge", "equipment"]),
            json!(["work", "work", "equipment", "exit"]),
            json!(["work", "knowledge"]),
            Value::Null,
        ] {
            row["offboarding"]["taskOrder"] = invalid;
            assert!(validate(&row).is_err());
        }
    }

    #[test]
    fn only_unreviewed_systems_can_change_and_inventory_must_reopen() {
        let old = json!({"kind":"person","systemAccess":[{"title":"Wiki"},{"title":"Email"}],
            "offboarding":{"completed":"","inventory":true,"removals":[{"system":"Email","note":"Checked"}]}});
        let mut reordered = old.clone();
        reordered["systemAccess"].as_array_mut().unwrap().reverse();
        assert!(check_change(&reordered, Some(&old)).is_ok());
        reordered["systemAccess"][1]["owner"] = "other".into();
        assert!(check_change(&reordered, Some(&old)).is_err());

        let mut row = old.clone();
        row["systemAccess"][0]["title"] = "Docs".into();
        assert!(check_change(&row, Some(&old)).is_err());
        row["offboarding"]["inventory"] = false.into();
        assert!(check_change(&row, Some(&old)).is_ok());
        row["systemAccess"].as_array_mut().unwrap().remove(0);
        assert!(check_change(&row, Some(&old)).is_ok());
        row["systemAccess"][0]["owner"] = "other".into();
        assert!(check_change(&row, Some(&old)).is_err());
        row["systemAccess"] = json!([]);
        assert!(check_change(&row, Some(&old)).is_err());
        row["offboarding"]["removals"] = json!([]);
        assert!(check_change(&row, Some(&old)).is_err());
    }

    #[test]
    fn every_system_needs_dated_evidence() {
        let mut person = json!({"id":"employee","kind":"person","systemAccess":[{"title":"Slack"}],"offboarding":{"owner":"","lastDay":"2025-01-01","work":true,"knowledge":true,"inventory":true,"equipment":true,"exit":true,"completed":"2025-01-02","removals":[]}});
        assert!(validate(&person).is_err());
        person["offboarding"]["removals"] = json!([{"system":"Slack","outcome":"Removed","note":"Confirmed in console","date":"2025-01-01"}]);
        assert!(validate(&person).is_ok());
        let prior = person.clone();
        person["offboarding"]["removals"][0]["note"] = "".into();
        assert!(validate(&person).is_err());
        assert!(check_change(&person, Some(&prior)).is_err());
        person["offboarding"]["completed"] = "".into();
        person["systemAccess"] = json!([]);
        assert!(check_change(&person, Some(&prior)).is_err());
    }
}
