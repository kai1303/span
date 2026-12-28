use super::{unavailable, Store};
use crate::model::{Outcome, Space};
use serde::Deserialize;
use std::collections::BTreeMap;

#[derive(Deserialize)]
struct Change {
    id: String,
    status: String,
    at: i64,
    deleted: u8,
}
type Histories = BTreeMap<String, Vec<(i64, String)>>;

// Keep the current lifetime only. An edit that leaves status alone never resets age.
fn decode(bytes: &[u8]) -> Outcome<Histories> {
    let mut histories = Histories::new();
    for raw in serde_json::Deserializer::from_slice(bytes).into_iter::<Change>() {
        let change = raw.map_err(|_| unavailable())?;
        if change.deleted != 0 {
            histories.remove(&change.id);
            continue;
        }
        let events = histories.entry(change.id).or_default();
        if events.last().is_none_or(|event| event.1 != change.status) {
            events.push((change.at, change.status));
        }
    }
    Ok(histories)
}

impl Store {
    pub async fn task_transitions(&self, space: Space, revision: u64) -> Outcome<Histories> {
        let table = self.table(space);
        let sql=format!("SELECT id, status, toUnixTimestamp64Milli(recorded_at) AS at, deleted
            FROM {table} WHERE revision <= {revision} AND (kind = 'issue' OR deleted = 1)
            ORDER BY id, revision SETTINGS output_format_json_quote_64bit_integers=0 FORMAT JSONEachRow");
        decode(&self.client.query(&sql, vec![]).await?)
    }
}

#[test]
fn transitions_ignore_edits_and_earlier_lifetimes() {
    let result = decode(
        br#"{"id":"a","status":"Completed","at":1,"deleted":0}
{"id":"a","status":"","at":2,"deleted":1}
{"id":"a","status":"Backlog","at":3,"deleted":0}
{"id":"a","status":"In Progress","at":4,"deleted":0}
{"id":"a","status":"In Progress","at":5,"deleted":0}"#,
    )
    .unwrap();
    assert_eq!(
        result["a"],
        vec![(3, "Backlog".to_string()), (4, "In Progress".to_string())]
    );
}
