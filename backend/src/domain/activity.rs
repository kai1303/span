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
