use super::{field, Value};
use chrono::{DateTime, Local};
use serde_json::json;

pub fn draft(kind: &str, id: Option<&str>) -> Value {
    json!({
        "id":id.map(str::to_owned).unwrap_or_else(||uuid::Uuid::new_v4().to_string()),
        "kind":kind,"title":"","body":"","projectId":"","status":"Backlog",
        "start":"","target":"","team":false,"updated":0,"pinned":false
    })
}

pub fn stamp(row: &mut Value, prior: Option<&Value>, now: DateTime<Local>) {
    let timestamp = now.timestamp_millis();
    row["updated"] = timestamp.into();
    let map = row.as_object_mut().unwrap();
    map.remove("completedAt");
    if map["status"] == "Completed" {
        let completed = prior
            .and_then(|p| p.get("completedAt"))
            .cloned()
            .unwrap_or(timestamp.into());
        map.insert("completedAt".into(), completed);
    }
    if map["kind"] == "issue" && matches!(map["status"].as_str(), Some("Completed" | "Canceled")) {
        map.remove("focusDate");
        map.remove("focusTime");
    }
    save_reading(map, prior, &now);
    if let Some(rows) = map.get_mut("keyResults").and_then(Value::as_array_mut) {
        let old: std::collections::HashMap<_, _> = prior
            .and_then(|p| p["keyResults"].as_array())
            .into_iter()
            .flatten()
            .map(|r| (field(r, "id"), r))
            .collect();
        for result in rows {
            let original = old.get(field(result, "id")).copied();
            save_reading(result.as_object_mut().unwrap(), original, &now);
        }
    }
}

fn save_reading(
    map: &mut serde_json::Map<String, Value>,
    prior: Option<&Value>,
    now: &DateTime<Local>,
) {
    map.remove("history");
    let mut history = prior.and_then(|p| p.get("history")).cloned();
    if let Some(value) = map.get("value") {
        if prior.and_then(|p| p["value"].as_f64()) != value.as_f64() {
            let day = now.date_naive().to_string();
            let points = history
                .get_or_insert_with(|| json!([]))
                .as_array_mut()
                .unwrap();
            points.retain(|p| field(p, "date") != day);
            points.push(json!({"date":day,"value":value}));
        }
    }
    if let Some(history) = history {
        map.insert("history".into(), history);
    }
}
