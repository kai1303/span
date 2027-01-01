use super::unavailable;
use crate::model::{Outcome, Problem, Snapshot, Workspace};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    cmp::Reverse,
    collections::{HashMap, HashSet},
};

#[derive(Deserialize)]
struct Row {
    id: String,
    version: u64,
    value: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Metadata {
    #[serde(default)]
    actions: Vec<crate::domain::actions::Action>,
    #[serde(default)]
    descriptions: std::collections::BTreeMap<String, String>,
    #[serde(default)]
    read_at: u64,
    #[serde(default)]
    notification_reads: std::collections::BTreeMap<String, crate::model::NotificationRead>,
}

pub(super) fn decode(bytes: &[u8]) -> Outcome<Snapshot> {
    let mut state = Snapshot::default();
    for row in serde_json::Deserializer::from_slice(bytes).into_iter::<Row>() {
        let row = row.map_err(|_| unavailable())?;
        state.revision = state.revision.max(row.version);
        if row.value.is_empty() {
            continue;
        }
        if let Some(key) = row.id.strip_prefix("@impact/") {
            let item: Value = serde_json::from_str(&row.value).map_err(|_| unavailable())?;
            if item["id"] != key {
                return Err(unavailable());
            }
            state.data.impact.insert(key.to_owned(), item);
        } else if row.id == "@meta" {
            let meta: Metadata = serde_json::from_str(&row.value).map_err(|_| unavailable())?;
            state.data.descriptions = meta.descriptions;
            state.data.actions = meta.actions;
            state.data.read_at = meta.read_at;
            state.data.notification_reads = meta.notification_reads;
        } else {
            let item: Value = serde_json::from_str(&row.value).map_err(|_| unavailable())?;
            if item["id"].as_str() != Some(row.id.as_str()) {
                return Err(unavailable());
            }
            state.data.items.push(item);
        }
    }
    state
        .data
        .items
        .sort_by_key(|item| Reverse(item["updated"].as_u64().unwrap_or_default()));
    Ok(state)
}

fn id(item: &Value) -> Outcome<&str> {
    item["id"]
        .as_str()
        .filter(|s| !s.is_empty() && *s != "@meta")
        .ok_or_else(|| Problem::invalid("Invalid record ID."))
}

pub(super) fn encode(old: &Workspace, new: &Workspace, revision: u64) -> Outcome<Vec<u8>> {
    let mut previous = HashMap::new();
    for item in &old.items {
        previous.insert(id(item)?, item);
    }
    let mut body = vec![];
    let mut count = 0;
    let mut push = |key: &str, item: &Value, payload: String| -> Outcome<()> {
        count += 1;
        if count > 10_000 {
            return Err(Problem::invalid("Too many changes in one save."));
        }
        let row = json!({
            "id":key, "revision":revision,
            "kind":item["kind"].as_str().unwrap_or("metadata"),
            "project_id":item["projectId"].as_str().unwrap_or_default(),
            "status":item["status"].as_str().unwrap_or_default(),
            "title":item["title"].as_str().unwrap_or_default(),
            "target":item["target"].as_str().unwrap_or_default(),
            "deleted":u8::from(payload.is_empty()), "payload":payload
        });
        serde_json::to_writer(&mut body, &row).map_err(|_| unavailable())?;
        body.push(b'\n');
        Ok(())
    };
    let mut seen = HashSet::new();
    for item in &new.items {
        let key = id(item)?;
        if !seen.insert(key) {
            return Err(Problem::invalid("Duplicate record ID."));
        }
        if previous.remove(key) != Some(item) {
            push(key, item, item.to_string())?;
        }
    }
    for key in previous.keys() {
        push(key, &Value::Null, String::new())?;
    }
    for (key, item) in &new.impact {
        if old.impact.get(key) != Some(item) {
            push(&format!("@impact/{key}"), &Value::Null, item.to_string())?;
        }
    }
    for key in old.impact.keys() {
        if !new.impact.contains_key(key) {
            push(&format!("@impact/{key}"), &Value::Null, String::new())?;
        }
    }
    if old.actions != new.actions
        || old.descriptions != new.descriptions
        || old.read_at != new.read_at
        || old.notification_reads != new.notification_reads
    {
        let meta = json!({
            "actions":new.actions,
            "descriptions":new.descriptions,
            "readAt":new.read_at,
            "notificationReads":new.notification_reads
        });
        push("@meta", &Value::Null, meta.to_string())?;
    }
    Ok(body)
}
