// Approved recommendation receipts share the revision and INSERT of the affected record.
use super::{change, field};
use crate::model::{Outcome, Problem, Workspace};
use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Action {
    pub id: u64,
    pub at: i64,
    pub key: String,
    pub record: String,
    pub field: String,
    pub before: Value,
    pub after: Value,
    pub updated: Value,
    pub completed: Value,
    pub fingerprint: String,
    pub undone: Option<i64>,
}

pub fn key(value: &str) -> Outcome<String> {
    let (category, digest) = value.split_once('/').unwrap_or_default();
    if !matches!(
        category,
        "Risk" | "Ownership" | "Decision" | "Commitment" | "Age" | "Conflicts" | "Duplicates"
    ) || digest.len() != 32
        || !digest.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err(Problem::invalid("Invalid action reference."));
    }
    Ok(value.into())
}

pub(super) fn fingerprint(row: &Value) -> String {
    format!("{:x}", Sha256::digest(row.to_string()))
}
fn conflict() -> Problem {
    Problem(
        409,
        "The record changed or is in use. Undo is unavailable.".into(),
    )
}

pub fn record(
    data: &mut Workspace,
    revision: u64,
    key: String,
    prior: Option<&Value>,
    input: &Value,
) -> Outcome<()> {
    let row = &data.items[0];
    let name = if let Some(old) = prior {
        let name = input
            .as_object()
            .filter(|m| m.len() == 1)
            .and_then(|m| m.keys().next())
            .ok_or_else(conflict)?;
        let kind = field(row, "kind");
        let allowed = match name.as_str() {
            "owner" => {
                matches!(
                    kind,
                    "project"
                        | "service"
                        | "risk"
                        | "commitment"
                        | "issue"
                        | "incident"
                        | "strategy"
                        | "objective"
                        | "decision"
                ) && field(old, name).is_empty()
                    && !field(row, name).is_empty()
            }
            "target" => matches!(kind, "risk" | "commitment") && !field(row, name).is_empty(),
            "status" => kind == "decision" && row["status"] == "Canceled",
            _ => false,
        };
        if !allowed || old[name] == row[name] {
            return Err(conflict());
        }
        name.as_str()
    } else {
        if !matches!(field(row, "kind"), "risk" | "meeting") {
            return Err(conflict());
        }
        "created"
    };
    let entry = Action {
        id: revision,
        at: Local::now().timestamp_millis(),
        key,
        record: field(row, "id").into(),
        field: name.into(),
        before: prior.map(|p| p[name].clone()).unwrap_or_default(),
        after: if name == "created" {
            row["kind"].clone()
        } else {
            row[name].clone()
        },
        updated: row["updated"].clone(),
        completed: prior.map(|p| p["completedAt"].clone()).unwrap_or_default(),
        fingerprint: fingerprint(row),
        undone: None,
    };
    data.actions.push(entry);
    Ok(())
}

pub fn compare(data: &mut Workspace, revision: u64, input: &Value) -> Outcome<()> {
    let key = key(field(input, "key"))?;
    if !key.starts_with("Duplicates/") {
        return Err(Problem::invalid("Expected a duplicate comparison."));
    }
    data.actions.push(Action {
        id: revision,
        at: Local::now().timestamp_millis(),
        key,
        record: String::new(),
        field: "comparison".into(),
        before: Value::Null,
        after: Value::Null,
        updated: Value::Null,
        completed: Value::Null,
        fingerprint: String::new(),
        undone: None,
    });
    Ok(())
}

// Feedback never carries content, arbitrary patches or commands.
pub fn reject(data: &mut Workspace, revision: u64, input: Value) -> Outcome<()> {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Rejection {
        key: String,
        kind: String,
    }
    let feedback: Rejection = serde_json::from_value(input)
        .map_err(|_| Problem::invalid("Invalid recommendation feedback."))?;
    let key = key(&feedback.key)?;
    let category = key.split_once('/').unwrap().0;
    if !matches!(
        (category, feedback.kind.as_str()),
        ("Risk", "date" | "calendar" | "assign" | "register")
            | ("Commitment", "date" | "calendar" | "assign")
            | ("Ownership", "assign" | "calendar")
            | ("Decision", "retire" | "dismiss")
            | ("Duplicates", "compare")
            | ("Conflicts" | "Age", "dismiss")
    ) {
        return Err(Problem::invalid("Unsupported recommendation."));
    }
    // Reviewing again can produce a newer approval. Only the latest active
    // decision for this action kind determines whether this is a duplicate.
    let last = data
        .actions
        .iter()
        .filter(|a| {
            a.key == key
                && a.undone.is_none()
                && match a.field.as_str() {
                    "rejected" => a.after == feedback.kind,
                    "created" if a.after == "meeting" => feedback.kind == "calendar",
                    "created" => feedback.kind == "register",
                    "target" => feedback.kind == "date",
                    "owner" => feedback.kind == "assign",
                    "status" => feedback.kind == "retire",
                    "comparison" => feedback.kind == "compare",
                    _ => false,
                }
        })
        .max_by_key(|a| a.id);
    if last.is_some_and(|a| a.field == "rejected") {
        return Err(Problem(409, "This rejection is already recorded.".into()));
    }
    data.actions.push(Action {
        id: revision,
        at: Local::now().timestamp_millis(),
        key,
        record: String::new(),
        field: "rejected".into(),
        before: Value::Null,
        after: Value::String(feedback.kind),
        updated: Value::Null,
        completed: Value::Null,
        fingerprint: String::new(),
        undone: None,
    });
    Ok(())
}

pub fn undo(data: &mut Workspace, input: &Value) -> Outcome<()> {
    let id = input["id"]
        .as_u64()
        .ok_or_else(|| Problem::invalid("Choose an action."))?;
    let index = data
        .actions
        .iter()
        .position(|a| a.id == id && a.undone.is_none())
        .ok_or_else(conflict)?;
    let entry = data.actions[index].clone();
    if entry.field == "rejected" {
        data.actions[index].undone = Some(Local::now().timestamp_millis());
        return Ok(());
    }
    if entry.field == "scenario" {
        super::scenario::undo(data, &entry)?;
        data.actions[index].undone = Some(Local::now().timestamp_millis());
        return Ok(());
    }
    let record = &entry.record;
    let row = data
        .items
        .iter()
        .find(|r| r["id"] == *record)
        .ok_or_else(conflict)?;
    if fingerprint(row) != entry.fingerprint {
        return Err(conflict());
    }
    let kind = field(row, "kind").to_owned();
    if entry.field == "created" {
        let others: Vec<_> = data
            .items
            .iter()
            .filter(|r| r["id"] != *record)
            .cloned()
            .collect();
        change(data, &kind, Some(record), "DELETE", Value::Null)?;
        // Ordinary delete unlinks references. Undo must never edit another record.
        if others != data.items {
            return Err(conflict());
        }
    } else {
        let mut restored = row.clone();
        let name = entry.field.as_str();
        if entry.before.is_null() {
            restored.as_object_mut().unwrap().remove(name);
        } else {
            restored[name] = entry.before;
        }
        change(data, &kind, Some(record), "PUT", restored)?;
        if !entry.completed.is_null() {
            data.items[0]["completedAt"] = entry.completed;
        }
    }
    data.actions[index].undone = Some(Local::now().timestamp_millis());
    Ok(())
}
