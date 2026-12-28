use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::BTreeSet;

pub const LIMIT: usize = 100;

pub struct Version {
    pub revision: u64,
    pub at: i64,
    pub record: Map<String, Value>,
}

#[derive(Serialize)]
pub struct Activity {
    revision: u64,
    at: i64,
    fields: Vec<String>,
    created: bool,
}

impl Version {
    pub fn activity(&self, prior: Option<&Self>) -> Option<Activity> {
        let mut fields = Vec::new();
        if let Some(before) = prior {
            let keys: BTreeSet<_> = self.record.keys().chain(before.record.keys()).collect();
            for key in keys {
                if matches!(
                    key.as_str(),
                    "updated" | "history" | "completedAt" | "comments" | "watching" | "reactions"
                ) {
                    continue;
                }
                if self.record.get(key) != before.record.get(key) {
                    fields.push(key.clone());
                }
            }
            if fields.is_empty() {
                return None;
            }
        }
        Some(Activity {
            revision: self.revision,
            at: self.at,
            fields,
            created: prior.is_none(),
        })
    }
}

#[test]
fn compares_added_changed_and_removed_fields_without_housekeeping() {
    use serde_json::json;
    let version = |record: Value| Version {
        revision: 10,
        at: 123,
        record: record.as_object().unwrap().clone(),
    };
    let initial = version(json!({"title":"a","priority":"low"}));
    let comment = version(
        json!({"title":"a","priority":"low","updated":1,"history":[],"completedAt":2,"comments":[{}]}),
    );
    let edited = version(json!({"title":"b","labels":["fix"]}));
    assert!(initial.activity(None).unwrap().created);
    assert!(comment.activity(Some(&initial)).is_none());
    let event = edited.activity(Some(&comment)).unwrap();
    assert!(!event.created);
    assert_eq!(event.fields, ["labels", "priority", "title"]);
}

// Only report status history for current tasks whose source chain is reportable.
pub fn reportable_tasks(rows: &[Value]) -> BTreeSet<&str> {
    reportable_records(rows, &["issue"])
}

pub fn reportable_records<'a>(rows: &'a [Value], kinds: &[&str]) -> BTreeSet<&'a str> {
    use super::field;
    use std::collections::{HashMap, HashSet};
    let by_id: HashMap<_, _> = rows.iter().map(|r| (field(r, "id"), r)).collect();
    rows.iter()
        .filter(|r| kinds.contains(&field(r, "kind")))
        .filter_map(|row| {
            let mut seen = HashSet::new();
            let mut current = row;
            loop {
                let kind = field(current, "kind");
                if matches!(
                    kind,
                    "growth"
                        | "pulse"
                        | "person"
                        | "report"
                        | "delegation"
                        | "candidate"
                        | "position"
                ) || (kind == "meeting" && current["category"] == "1:1")
                {
                    return None;
                }
                let id = field(current, "sourceId");
                if id.is_empty() {
                    return Some(field(row, "id"));
                }
                if !seen.insert(id) {
                    return None;
                }
                current = by_id.get(id)?;
            }
        })
        .collect()
}
#[test]
fn task_history_excludes_confidential_and_orphaned_sources() {
    use serde_json::json;
    let rows = [
        json!({"kind":"meeting","id":"m","category":"1:1"}),
        json!({"kind":"issue","id":"a","sourceId":"m"}),
        json!({"kind":"issue","id":"b","sourceId":"a"}),
        json!({"kind":"issue","id":"c","sourceId":"missing"}),
        json!({"kind":"issue","id":"d"}),
    ];
    assert_eq!(reportable_tasks(&rows), BTreeSet::from(["d"]));
}
