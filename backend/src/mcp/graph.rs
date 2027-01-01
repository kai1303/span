// Build from the bound workspace, never from a browser-supplied projection.
// Ordinals are local to this digest. Only stable public nodes leave this module.
use super::entities::{relations, route, KINDS};
use crate::{search::Knowledge, sync::ai::graph_domains};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;

pub(super) fn domain_name(s: &str) -> Option<&'static str> {
    ["People", "Delivery", "Operations", "Strategy"]
        .into_iter()
        .chain(graph_domains(false).keys().map(String::as_str))
        .find(|k| k.eq_ignore_ascii_case(s))
}

fn category(kind: &str, contributor: bool) -> (&'static str, &'static str) {
    match kind {
        "service" if !contributor => ("Architecture", "Services"),
        "deployment" if !contributor => ("CI/CD", "Deployments"),
        "meeting" if !contributor => ("Communication", "Meetings"),
        "service" => ("Operations", "Services"),
        "incident" => ("Operations", "Incidents"),
        "deployment" => ("Operations", "Deployments"),
        "stakeholder" => ("People", "Partners"),
        "meeting" => ("People", "Meetings"),
        "objective" => ("Strategy", "Objectives"),
        "strategy" => ("Strategy", "Initiatives"),
        "budget" => ("Strategy", "Budget"),
        "metric" => ("Strategy", "Metrics"),
        "issue" => ("Delivery", "Tasks"),
        "project" => ("Delivery", "Projects"),
        "risk" => ("Delivery", "Risks"),
        "document" => ("Delivery", "Documents"),
        "link" => ("Delivery", "Links"),
        "decision" => ("Delivery", "Decisions"),
        _ => ("Delivery", "Commitments"),
    }
}

fn labels(relation: &str) -> (&'static str, &'static str) {
    match relation {
        "inProject" => ("Project", "Includes"),
        "supports" => ("Objective", "Supported by"),
        "ownedBy" => ("Owner", "Owns"),
        "hasParticipant" => ("Participant", "Participates in"),
        "sourcedFrom" => ("Source", "Source for"),
        "dependsOn" => ("Depends on", "Required by"),
        "deployedTo" => ("Deployed to", "Deployment"),
        "affects" => ("Affected service", "Incident"),
        "causedBy" => ("Caused by", "Caused"),
        "fixes" => ("Fixes", "Fixed by"),
        "blockedBy" => ("Blocked by", "Blocks"),
        "committedTo" => ("Committed to", "Commitment from"),
        "proposed" => ("Proposed", "Proposed by"),
        "decided" => ("Decided", "Decided by"),
        _ => ("Related to", "Related to"),
    }
}

fn field<'a>(r: &'a Value, key: &str) -> &'a str {
    r[key].as_str().unwrap_or_default()
}
#[derive(Default)]
pub(super) struct Graph {
    pub ids: Vec<String>,
    pub rows: Vec<(String, Vec<String>, Vec<String>, Vec<String>)>,
    by_id: HashMap<String, usize>,
    digest: std::sync::OnceLock<String>,
}

impl Graph {
    fn add(&mut self, id: String, title: &str, kind: &str, domain: &str, branch: &str) -> usize {
        if let Some(i) = self.by_id.get(&id) {
            return *i;
        }
        let i = self.rows.len();
        self.by_id.insert(id.clone(), i);
        self.ids.push(id);
        self.rows.push((
            title.into(),
            vec![],
            vec![],
            vec![kind.into(), domain.into(), branch.into()],
        ));
        i
    }

    fn connect(&mut self, from: usize, to: usize, (outgoing, incoming): (&str, &str)) {
        if from == to {
            return;
        }
        let out = format!("{outgoing} {}", self.rows[to].0);
        let back = format!("{incoming} {}", self.rows[from].0);
        self.rows[from].2.push(out);
        self.rows[to].2.push(back);
    }

    pub fn build(records: &[Value], claims: &[Value], contributor: bool) -> Self {
        let mut graph = Self::default();
        for row in records {
            let (group, branch) = category(field(row, "kind"), contributor);
            graph.add(
                field(row, "id").into(),
                field(row, "title"),
                route(row).0,
                group,
                branch,
            );
        }
        for (i, row) in records.iter().enumerate() {
            relations(row, |rel, target| {
                if let Some(&j) = graph.by_id.get(target.as_str().unwrap_or_default()) {
                    if matches!(rel, "inProject" | "affects" | "deployedTo") {
                        graph.rows[i].3[2] = graph.rows[j].0.clone()
                    }
                    graph.connect(i, j, labels(rel))
                }
            })
        }
        for claim in claims {
            graph.claim(claim, records, contributor);
        }
        graph
    }

    fn claim(&mut self, c: &Value, records: &[Value], contributor: bool) -> Option<(usize, usize)> {
        if c["approved"] != true
            || c["conflict"] == true
            || !matches!(field(c, "temporalStatus"), "" | "current")
        {
            return None;
        }
        let relation = field(c, "relation");
        let custom = relation == "custom";
        if custom && c["definition"]["status"] != "certified" {
            return None;
        }
        let source = match field(c, "app") {
            "documents" => {
                let id = field(c, "url").strip_prefix("#/documents/")?;
                let i = *self.by_id.get(id)?;
                if records.get(i)?["kind"] != "document" {
                    return None;
                }
                Some(i)
            }
            "slack" | "googlemeet" | "notion" | "confluence" => None,
            _ => return None,
        };
        // Check both ends before inserting even one concept. A missing bound
        // record must never be resurrected as a concept by name.
        let mut ends = [None, None];
        let mut types = [""; 2];
        for (index, key, side) in [(0, "subjectId", "from"), (1, "objectId", "to")] {
            let kind = field(&c["pattern"], side);
            types[index] = kind;
            if let Some(id) = c[key].as_str() {
                let i = *self.by_id.get(id)?;
                let row = records.get(i)?;
                if custom && row["kind"] != kind {
                    return None;
                }
                ends[index] = Some(i);
                if index == 0 && matches!(relation, "ownedBy" | "supports") {
                    let saved = field(
                        row,
                        if relation == "ownedBy" {
                            "owner"
                        } else {
                            "objectiveId"
                        },
                    );
                    if !saved.is_empty() && c["objectId"] != saved {
                        return None;
                    }
                }
            } else if !custom
                || kind.is_empty()
                || KINDS.contains(&kind)
                || matches!(
                    kind,
                    "person"
                        | "candidate"
                        | "position"
                        | "growth"
                        | "report"
                        | "delegation"
                        | "pulse"
                        | "message"
                        | "transcript"
                )
            {
                return None;
            }
        }
        let group = ends
            .iter()
            .flatten()
            .next()
            .map(|i| self.rows[*i].3[1].clone())
            .unwrap_or_else(|| "Knowledge".into());
        for (i, key, canonical) in [
            (0, "subject", "canonicalSubject"),
            (1, "object", "canonicalObject"),
        ] {
            if ends[i].is_some() {
                continue;
            }
            let kind = types[i];
            let name = field(c, key);
            let label = c[canonical].as_str().unwrap_or(name);
            let domain = graph_domains(contributor)
                .iter()
                .find(|(_, list)| list.iter().any(|k| k == kind))
                .map(|(k, _)| k.as_str())
                .unwrap_or(&group);
            let id = format!(
                "concept:{}",
                json!([
                    kind,
                    label
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ")
                        .to_lowercase()
                ])
            );
            let j = self.add(id, label, kind, domain, kind);
            if name != label {
                self.rows[j].1.push(name.into())
            }
            ends[i] = Some(j)
        }
        let (a, b) = (ends[0]?, ends[1]?);
        let (verb, _) = labels(relation);
        let verb = c["pattern"]["verb"].as_str().unwrap_or(verb);
        if custom {
            self.connect(a, b, (verb, &format!("← {verb}")))
        } else {
            self.connect(a, b, labels(relation))
        }
        let assertion = match relation {
            "ownedBy" => "owned by",
            "supports" => "supports",
            "dependsOn" => "depends on",
            "blockedBy" => "blocked by",
            "committedTo" => "committed to",
            "proposed" => "proposed",
            "decided" => "decided",
            _ => verb,
        };
        let title = format!("{} {assertion} {}", field(c, "subject"), field(c, "object"));
        let origin = match field(c, "app") {
            "slack" => "Slack",
            "googlemeet" => "Google Meet",
            "notion" => "Notion",
            "confluence" => "Confluence Cloud",
            _ => "Span documents",
        };
        let group = if matches!(field(c, "app"), "slack" | "googlemeet") {
            "Communication".to_owned()
        } else {
            self.rows[a].3[1].clone()
        };
        let evidence = self.add(
            format!("evidence:{}", c["id"].as_str()?),
            &title,
            origin,
            &group,
            origin,
        );
        // Only approved document quotations may become excerpts. External
        // messages contribute the reviewed assertion, never raw message text.
        if let Some(doc) = source {
            self.rows[evidence].2.push(field(c, "quote").into());
            self.connect(evidence, doc, ("Mentions", "Evidence"));
        }
        for i in [a, b] {
            self.connect(evidence, i, ("Mentions", "Evidence"));
            self.rows[i].1.extend(
                c["definition"]["aliases"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .map(str::to_owned),
            );
        }
        Some((a, b))
    }

    pub fn projection(&self) -> Knowledge {
        let digest = self
            .digest
            .get_or_init(|| {
                format!(
                    "{:x}",
                    Sha256::digest(serde_json::to_vec(&self.rows).unwrap())
                )
            })
            .clone();
        Knowledge { digest, rows: None }
    }
}

// Use the same approval, source and endpoint checks as Knowledge search. Only
// expose validated assertions touching the selected roots, never evidence excerpts.
pub(crate) fn reviewed_links(
    records: &[Value],
    claims: &[Value],
    contributor: bool,
    roots: &std::collections::BTreeSet<&str>,
) -> Vec<[String; 4]> {
    let mut graph = Graph::build(records, &[], contributor);
    let mut edges = Vec::new();
    for claim in claims {
        let Some((a, b)) = graph.claim(claim, records, contributor) else {
            continue;
        };
        let relevant = |i: usize| roots.contains(graph.ids[i].as_str());
        if !relevant(a) && !relevant(b) {
            continue;
        }
        let relation = claim["pattern"]["verb"]
            .as_str()
            .unwrap_or(field(claim, "relation"));
        edges.push([
            field(claim, "id").to_owned(),
            graph.rows[a].0.clone(),
            relation.to_owned(),
            graph.rows[b].0.clone(),
        ]);
        if edges.len() == 10 {
            break;
        }
    }
    edges
}

#[test]
fn reviewed_evidence_is_current_public_and_bounded_to_its_source() {
    let rows = [
        json!({"id":"p","kind":"project","title":"Migration","owner":"s"}),
        json!({"id":"s","kind":"stakeholder","title":"Partner"}),
        json!({"id":"d","kind":"document","title":"Plan"}),
    ];
    let public = json!({"id":"a","approved":true,"app":"documents","url":"#/documents/d","relation":"dependsOn","subjectId":"p","objectId":"s","subject":"Migration","object":"Partner","quote":"Migration relies on Partner."});
    let mut claims = vec![public.clone()];
    for change in [
        json!({"approved":false}),
        json!({"conflict":true}),
        json!({"temporalStatus":"past"}),
        json!({"url":"#/documents/missing"}),
        json!({"subjectId":"hidden"}),
        json!({"objectId":"hidden"}),
        json!({"relation":"ownedBy","objectId":"p"}),
    ] {
        let mut bad = public.clone();
        bad["quote"] = json!("secret");
        bad["id"] = json!("bad");
        bad.as_object_mut()
            .unwrap()
            .extend(change.as_object().unwrap().clone());
        claims.push(bad);
    }
    let mut remote = public;
    remote["app"] = json!("slack");
    remote["url"] = json!("secret");
    remote["quote"] = json!("secret");
    remote["id"] = json!("b");
    claims.push(remote);
    let graph = Graph::build(&rows, &claims, false);
    assert_eq!(graph.ids.len(), 5);
    assert!(graph.rows[1].2.contains(&"Owns Migration".into()));
    let json = serde_json::to_string(&graph.rows).unwrap();
    assert!(json.contains("Migration relies on Partner."));
    assert!(!json.contains("secret"));
    assert_ne!(
        graph.projection().digest,
        Graph::build(&rows, &[], false).projection().digest
    );
}

#[test]
fn reviewed_pages_are_evidence_not_communication_records() {
    let rows = [
        json!({"id":"p","kind":"project","title":"Migration"}),
        json!({"id":"s","kind":"service","title":"Ledger"}),
    ];
    for (id, name) in [("notion", "Notion"), ("confluence", "Confluence Cloud")] {
        let claim = json!({
            "app":id,"id":"spec","approved":true,"relation":"dependsOn",
            "subjectId":"p","objectId":"s","subject":"Migration","object":"Ledger",
            "url":"private-link","quote":"private-text"
        });
        let graph = Graph::build(&rows, &[claim], false);
        assert_eq!(graph.ids.len(), 3);
        let data = serde_json::to_string(&graph.rows).unwrap();
        assert!(data.contains(name));
        assert!(!data.contains("Communication") && !data.contains("private-"));
    }
}

#[test]
fn only_certified_concepts_with_visible_endpoints_are_indexed() {
    let rows = [json!({"id":"s","kind":"service","title":"Ledger"})];
    let mut custom = json!({"id":"a","app":"slack","approved":true,"subject":"Checkout","relation":"custom","object":"Ledger","objectId":"s",
    "pattern":{"from":"api","to":"service","verb":"depends on"},"definition":{"status":"certified","aliases":["uses"]}});
    let graph = Graph::build(&rows, &[custom.clone()], false);
    assert_eq!(graph.rows[1].3[1], "Architecture");
    assert!(graph.rows[1].1.contains(&"uses".into()));
    custom["definition"]["status"] = json!("pending");
    assert_eq!(Graph::build(&rows, &[custom.clone()], false).ids.len(), 1);
    custom["definition"]["status"] = json!("certified");
    custom["objectId"] = json!("hidden");
    assert_eq!(Graph::build(&rows, &[custom], false).ids.len(), 1);
}
