// Gap rules and source-local matching. The only hints sent to extraction are
// category names. Workspace records, candidate answers and search terms stay local.
use super::knowledge_input::{EXCERPT, STRIDE};
use crate::domain::activity::reportable_records;
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

pub(super) type Checked = BTreeMap<String, BTreeSet<String>>;
#[derive(Serialize)]
pub(super) struct Gap {
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    record: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    claim: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    concept: Option<(String, String)>,
    #[serde(skip)]
    term: String,
    #[serde(skip)]
    other: Option<String>,
    #[serde(skip)]
    exclude: Option<String>,
}

fn active(row: &Value) -> bool {
    !matches!(row["status"].as_str(), Some("Completed" | "Canceled"))
}

pub(super) fn gaps(items: &[Value], links: &[Value]) -> Vec<Gap> {
    let allowed = reportable_records(items, super::ontology::KINDS);
    let rows: HashMap<_, _> = items
        .iter()
        .filter_map(|r| {
            let id = r["id"].as_str()?;
            (r["kind"] == "person" || allowed.contains(id)).then_some((id, r))
        })
        .collect();
    let mut covered = HashSet::new();
    for (&id, row) in &rows {
        if row["owner"].as_str().is_some_and(|v| rows.contains_key(v)) {
            covered.insert((id, "owner"));
        }
        if row["service"]["dependencies"]
            .as_array()
            .is_some_and(|deps| {
                deps.iter().any(|d| {
                    d.as_str().is_some_and(|k| {
                        rows.get(k)
                            .is_some_and(|r| r["kind"] == "service" && active(r))
                    })
                })
            })
        {
            covered.insert((id, "dependency"));
        }
        if let Some(project) = row["projectId"].as_str() {
            if row["kind"] == "risk" && row["category"] == "Dependency" && active(row) {
                covered.insert((project, "dependency"));
            }
            if row["kind"] == "decision" && row["status"] != "Canceled" {
                covered.insert((project, "decision"));
            }
        }
    }
    let mut evidence = vec![];
    let mut assets = BTreeMap::new();
    let mut maintained = HashSet::new();
    let mut seen = HashSet::new();
    for link in links {
        let from = link["subjectId"].as_str();
        let to = link["objectId"].as_str();
        if link["conflict"] == true
            || link["temporalStatus"]
                .as_str()
                .is_some_and(|v| v != "current")
            || [from, to]
                .into_iter()
                .flatten()
                .any(|id| !rows.contains_key(id))
        {
            continue;
        }
        if link["approved"] == true {
            let predicate = link["definition"]["builtin"]
                .as_str()
                .or_else(|| link["relation"].as_str());
            // Graph-only entities have no workspace ID. Follow canonical names
            // within a type, never merge a service and an API with the same label.
            for (side, endpoint, name, canonical) in [
                ("from", "subjectId", "subject", "canonicalSubject"),
                ("to", "objectId", "object", "canonicalObject"),
            ] {
                if link[endpoint].is_string() || (side == "to" && predicate == Some("alsoKnownAs"))
                {
                    continue;
                }
                let Some(kind @ ("api" | "component" | "repository" | "database")) =
                    link["pattern"][side].as_str()
                else {
                    continue;
                };
                let Some(label) = link[canonical].as_str().or_else(|| link[name].as_str()) else {
                    continue;
                };
                let key = (
                    kind,
                    label
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ")
                        .to_lowercase(),
                );
                assets.insert(key.clone(), label);
                if side == "to" && matches!(predicate, Some("maintains" | "responsibleFor")) {
                    maintained.insert(key);
                }
            }
            if predicate == Some("decided") {
                if let Some(id) = to {
                    covered.insert((id, "evidence"));
                }
            }
            let hit = match predicate {
                Some("ownedBy") => from.map(|id| (id, "owner")),
                Some("maintains" | "responsibleFor") => to.map(|id| (id, "owner")),
                Some("calls" | "dependsOn" | "blockedBy") => from.map(|id| (id, "dependency")),
                Some("decided") => from.map(|id| (id, "decision")),
                _ => None,
            };
            if let Some(hit) = hit {
                covered.insert(hit);
            }
        }
        if link["confidence"]["providers"] != 1 {
            continue;
        }
        let (Some(subject), Some(object), Some(id)) = (
            link["subject"].as_str(),
            link["object"].as_str(),
            link["id"].as_str(),
        ) else {
            continue;
        };
        let term = subject.to_lowercase();
        let other = object.to_lowercase();
        if seen.insert((
            term.clone(),
            other.clone(),
            &link["relation"],
            &link["pattern"],
            &link["validFrom"],
            &link["validUntil"],
        )) {
            evidence.push(Gap {
                kind: "corroboration",
                claim: Some(id.to_owned()),
                concept: None,
                record: None,
                term,
                other: Some(other),
                exclude: link["app"].as_str().map(str::to_owned),
            });
        }
    }
    let mut gaps = Vec::new();
    for row in items {
        let (Some(id), Some(title)) = (row["id"].as_str(), row["title"].as_str()) else {
            continue;
        };
        if !allowed.contains(id)
            || row["status"] == "Canceled"
            || (!active(row) && row["kind"] != "decision")
            || title.trim().is_empty()
        {
            continue;
        }
        let kinds: &[&str] = match row["kind"].as_str() {
            Some("project") => &["owner", "dependency", "decision"],
            Some("service") => &["owner", "dependency"],
            Some("commitment") => &["owner"],
            Some("decision")
                if row["rationale"]
                    .as_str()
                    .is_none_or(|s| s.trim().is_empty())
                    && !row["sourceId"]
                        .as_str()
                        .is_some_and(|s| rows.contains_key(s)) =>
            {
                &["evidence"]
            }
            _ => continue,
        };
        for &kind in kinds {
            if !covered.contains(&(id, kind)) {
                gaps.push(Gap {
                    kind,
                    record: Some(id.to_owned()),
                    claim: None,
                    concept: None,
                    term: title.trim().to_lowercase(),
                    other: None,
                    exclude: None,
                });
            }
        }
    }
    for (key, label) in assets {
        if !maintained.contains(&key) {
            gaps.push(Gap {
                kind: "owner",
                record: None,
                claim: None,
                concept: Some((key.0.to_owned(), label.to_owned())),
                term: key.1,
                other: None,
                exclude: None,
            });
        }
    }
    gaps.extend(evidence);
    gaps
}

pub(super) struct Focus {
    needs: Vec<Gap>,
    checked: Checked,
}

impl Focus {
    pub fn new(needs: Vec<Gap>, checked: Checked) -> Self {
        Self { needs, checked }
    }
    pub fn empty(&self) -> bool {
        self.needs.is_empty()
    }

    fn matches(&self, app: &str, body: &str) -> BTreeSet<(&'static str, String)> {
        let text = body.to_lowercase();
        let contains = |term: &str| {
            text.match_indices(term).any(|(i, _)| {
                !text[..i].ends_with(char::is_alphanumeric)
                    && !text[i + term.len()..].starts_with(char::is_alphanumeric)
            })
        };
        let mut matched = BTreeSet::new();
        for g in &self.needs {
            if g.exclude.as_deref() == Some(app)
                || !contains(&g.term)
                || g.other.as_ref().is_some_and(|s| !contains(s))
            {
                continue;
            }
            // Remember each question separately. Closing one gap must not cause
            // another model call for every still-open gap in the same window.
            let hash =
                Sha256::digest(serde_json::to_vec(&(g.kind, &g.term, &g.other, body)).unwrap());
            matched.insert((g.kind, format!("{hash:x}")));
            if matched.len() >= 64 {
                break;
            }
        }
        matched
    }

    // Scan inside the authorized MCP read. Only return one previously unchecked
    // matching window per revision per pass, even for a long transcript.
    pub fn window(&self, app: &str, revision: &str, text: &str) -> String {
        let prior = self.checked.get(revision);
        if prior.is_some_and(|p| p.len() >= 64) {
            return String::new();
        }
        let mut tail = text;
        while !tail.is_empty() {
            let body = tail
                .split_at(tail.char_indices().nth(EXCERPT).map_or(tail.len(), |p| p.0))
                .0;
            if self
                .matches(app, body)
                .iter()
                .any(|(_, key)| !prior.is_some_and(|p| p.contains(key)))
            {
                return body.to_owned();
            }
            if body.len() == tail.len() {
                break;
            }
            tail = &tail[tail.char_indices().nth(STRIDE).unwrap().0..];
        }
        String::new()
    }

    pub fn hints(
        &self,
        app: &str,
        revision: &str,
        body: &str,
        checked: &mut Checked,
    ) -> Vec<&'static str> {
        let mut kinds = BTreeSet::new();
        for (kind, key) in self.matches(app, body) {
            kinds.insert(kind);
            let prior = checked.entry(revision.to_owned()).or_default();
            if prior.len() < 64 {
                prior.insert(key);
            }
        }
        kinds.into_iter().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn gaps_respect_saved_links_visibility_and_current_evidence() {
        let rows = vec![
            json!({"id":"p","kind":"project","title":"Checkout"}),
            json!({"id":"s","kind":"service","title":"Ledger","owner":"jen"}),
            json!({"id":"d","kind":"decision","projectId":"p","status":"Completed"}),
            json!({"id":"jen","kind":"person","title":"Jen"}),
            json!({"id":"private","kind":"growth"}),
            json!({"id":"hidden","kind":"project","title":"Private plan","sourceId":"private"}),
            json!({"id":"closed","kind":"project","title":"Done","status":"Completed"}),
        ];
        let mut links = vec![
            json!({"id":"a","relation":"ownedBy","subjectId":"p","objectId":"jen","approved":true}),
            json!({"id":"b","relation":"dependsOn","subjectId":"p","objectId":"s","approved":true}),
        ];
        assert_eq!(
            json!(gaps(&rows, &links)),
            json!([{"kind":"dependency","record":"s"}])
        );
        links[0]["conflict"] = json!(true);
        links[1]["temporalStatus"] = json!("past");
        let open = gaps(&rows, &links);
        assert_eq!(open.len(), 3);
        assert!(!json!(&open).to_string().contains("hidden"));
        let f = Focus::new(open, Checked::new());
        assert!(f
            .window("documents", "rev", "Private plan and precheckout")
            .is_empty());
        let body = format!("{} Checkout depends on Ledger.", "字".repeat(2800));
        let window = f.window("googlemeet", "rev", &body);
        assert!(window.contains("Checkout"));
        assert!(window.chars().count() <= EXCERPT);
        let mut checked = Checked::new();
        assert_eq!(
            f.hints("googlemeet", "rev", &window, &mut checked),
            vec!["dependency", "owner"]
        );
        links[0]["conflict"] = json!(false);
        let again = Focus::new(gaps(&rows, &links), checked);
        assert!(again.window("googlemeet", "rev", &body).is_empty());
        assert!(!again.window("googlemeet", "new-rev", &body).is_empty());
    }
    #[test]
    fn graph_only_owners_and_documented_decisions_close_their_own_gaps() {
        let rows = vec![json!({"id":"d","kind":"decision","title":"Ship","status":"Completed"})];
        let asset = json!({"approved":true,"pattern":{"from":"repository","to":"api"},"subject":"Checkout","object":"Billing","canonicalObject":"Billing API"});
        let maintainer = json!({"approved":true,"definition":{"builtin":"maintains"},"pattern":{"from":"team","to":"api"},"subject":"Payments","object":"Billing API"});
        let proof = json!({"approved":true,"relation":"decided","objectId":"d"});
        let open = gaps(&rows, std::slice::from_ref(&asset));
        assert_eq!(open.len(), 3);
        assert_eq!(open[0].kind, "evidence");
        let next = gaps(&rows, &[asset, maintainer, proof]);
        assert_eq!(
            json!(next),
            json!([{"kind":"owner","concept":["repository","Checkout"]}])
        );
    }
    #[test]
    fn corroboration_requires_both_terms_in_a_different_app() {
        let single = json!({"id":"fact","app":"slack","subject":"Checkout","object":"Ledger","confidence":{"providers":1}});
        let focus = Focus::new(gaps(&[], &[single]), Checked::new());
        assert!(focus
            .window("slack", "next", "Checkout uses Ledger.")
            .is_empty());
        assert!(focus
            .window("googlemeet", "next", "Checkout uses Stripe.")
            .is_empty());
        assert_eq!(
            focus.window("documents", "next", "Checkout uses Ledger."),
            "Checkout uses Ledger."
        );
    }
}
