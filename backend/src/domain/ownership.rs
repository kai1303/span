// Retain only the latest actual handoff in the current lifetime of a work record.
// Source changes reset the baseline so declassifying a record cannot expose earlier assignments.
use super::{activity::reportable_records, field};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

#[derive(Deserialize)]
pub struct Assignment {
    id: String,
    owner: String,
    source: String,
    at: i64,
    deleted: u8,
}

#[derive(Serialize)]
pub struct Handoff {
    id: String,
    at: i64,
    before: String,
    after: String,
}

#[derive(Default)]
pub struct History {
    latest: BTreeMap<String, Handoff>,
    previous: Option<Assignment>,
}

impl History {
    // The store supplies rows in ID, revision order, including tombstones.
    pub fn push(&mut self, change: Assignment) {
        if change.deleted != 0 {
            self.latest.remove(&change.id);
            self.previous = None;
            return;
        }
        if let Some(old) = self.previous.take().filter(|old| old.id == change.id) {
            let new = &change;
            if old.source != new.source {
                self.latest.remove(&new.id);
            } else if old.owner != new.owner {
                self.latest.insert(
                    new.id.clone(),
                    Handoff {
                        id: new.id.clone(),
                        at: new.at,
                        before: old.owner,
                        after: new.owner.clone(),
                    },
                );
            }
        }
        self.previous = Some(change);
    }
}

pub fn visible(rows: &[Value], history: History) -> Vec<Handoff> {
    let allowed = reportable_records(
        rows,
        &[
            "project",
            "service",
            "issue",
            "risk",
            "decision",
            "commitment",
            "incident",
            "strategy",
            "objective",
        ],
    );
    let stakeholders = reportable_records(rows, &["stakeholder"]);
    let people: HashSet<_> = rows
        .iter()
        .filter(|r| r["kind"] == "person")
        .map(|r| field(r, "id"))
        .collect();
    let known = |id: &str| id.is_empty() || people.contains(id) || stakeholders.contains(id);
    history
        .latest
        .into_values()
        .filter(|h| allowed.contains(h.id.as_str()) && known(&h.before) && known(&h.after))
        .collect()
}

#[test]
fn handoff_survives_ordinary_edits_but_not_recreation_or_private_sources() {
    use serde_json::json;
    let rows = [
        json!({"kind":"person","id":"a"}),
        json!({"kind":"person","id":"b"}),
        json!({"kind":"project","id":"p"}),
        json!({"kind":"project","id":"q"}),
        json!({"kind":"issue","id":"i","sourceId":"secret"}),
        json!({"kind":"growth","id":"secret"}),
        json!({"kind":"project","id":"s"}),
    ];
    let mut h = History::default();
    for id in ["i", "p", "q", "s"] {
        for (at, owner) in ["a", "b", "b"].into_iter().enumerate() {
            h.push(Assignment {
                id: id.into(),
                owner: owner.into(),
                at: at as i64,
                source: String::new(),
                deleted: 0,
            });
        }
        if id == "q" || id == "s" {
            h.push(Assignment {
                id: id.into(),
                owner: String::new(),
                at: 3,
                source: "changed".into(),
                deleted: u8::from(id == "q"),
            });
            h.push(Assignment {
                id: id.into(),
                owner: "b".into(),
                at: 4,
                source: String::new(),
                deleted: 0,
            });
        }
    }
    let changes = visible(&rows, h);
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].id, "p");
    assert_eq!(changes[0].at, 1);
}
