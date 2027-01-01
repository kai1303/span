//! Read projections only. Never expose raw workspace rows, credentials, private
//! source chains or the names of records outside the public index.
use crate::model::Snapshot;
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap};

pub const KINDS: &[&str] = &[
    "issue",
    "project",
    "document",
    "link",
    "meeting",
    "risk",
    "stakeholder",
    "decision",
    "commitment",
    "objective",
    "strategy",
    "budget",
    "metric",
    "service",
    "deployment",
    "incident",
];

pub fn route(row: &Value) -> (&str, &str) {
    match row["kind"].as_str().unwrap_or_default() {
        "issue" => ("task", "tasks"),
        "project" => ("project", "projects"),
        "document" => ("document", "documents"),
        "link" => ("link", "documents"),
        "meeting" => ("meeting", "calendar"),
        "risk" => ("risk", "risks"),
        "stakeholder" => ("stakeholder", "stakeholders"),
        "decision" => ("decision", "decisions"),
        "commitment" => ("commitment", "commitments"),
        "objective" => ("objective", "objectives"),
        "strategy" => ("initiative", "strategy"),
        "budget" => ("budget", "budget"),
        "metric" => ("metric", "metrics"),
        "service" => ("service", "services"),
        "deployment" => ("deployment", "deployments"),
        "incident" => ("incident", "incidents"),
        _ => unreachable!("not a visible Span entity"),
    }
}

pub fn fields(row: &Value, detail: bool) -> Value {
    let (kind, path) = route(row);
    let id = row["id"].as_str().unwrap_or_default();
    let mut out = json!({"id":id,"href":format!("#/{path}/{id}"),"kind":kind});
    let copy = |out: &mut Value, src: &Value, keys: &[&str]| {
        for &key in keys {
            if let Some(s) = src[key].as_str().filter(|s| !s.is_empty()) {
                out[key] = json!(s.chars().take(500).collect::<String>());
            } else if src[key].is_number() {
                out[key] = src[key].clone();
            }
        }
    };
    copy(
        &mut out,
        row,
        &[
            "title",
            "status",
            "priority",
            "target",
            "health",
            "projectId",
        ],
    );
    if !detail {
        return out;
    }
    copy(
        &mut out,
        row,
        &[
            "start",
            "time",
            "minutes",
            "category",
            "role",
            "cadence",
            "value",
            "unit",
            "goal",
            "baseline",
            "rationale",
            "effortDays",
            "actualCost",
            "actualBenefit",
        ],
    );
    match kind {
        "service" => copy(&mut out, &row["service"], &["teamName", "tier"]),
        "deployment" => copy(
            &mut out,
            &row["deployment"],
            &["environment", "outcome", "at", "recoveredAt", "revision"],
        ),
        "incident" => copy(
            &mut out,
            &row["incident"],
            &["environment", "severity", "at", "resolvedAt"],
        ),
        _ => (),
    }
    if kind != "link" {
        let body = row["body"].as_str().unwrap_or_default();
        let excerpt: String = body.chars().take(2000).collect();
        out["truncated"] = json!(body.len() > excerpt.len());
        out["description"] = json!(excerpt);
    }
    out
}

// Preserve the assertion direction even when the requested node is its target.
pub fn neighbors(snapshot: &Snapshot, visible: &BTreeSet<&str>, id: &str) -> Value {
    let rows: HashMap<_, _> = snapshot
        .data
        .items
        .iter()
        .filter_map(|r| {
            let key = r["id"].as_str()?;
            visible.contains(key).then_some((key, r))
        })
        .collect();
    let mut links = vec![];
    let mut seen = BTreeSet::new();
    for r in &snapshot.data.items {
        let Some(from) = r["id"].as_str().filter(|k| visible.contains(k)) else {
            continue;
        };
        let mut link = |relation: &str, target: &Value| {
            let Some(to) = target.as_str() else { return };
            if (from != id && to != id)
                || from == to
                || !rows.contains_key(to)
                || !seen.insert((from.to_owned(), relation.to_owned(), to.to_owned()))
            {
                return;
            }
            if links.len() >= 24 {
                return;
            }
            let other = rows[if from == id { to } else { from }];
            let (kind, path) = route(other);
            let key = other["id"].as_str().unwrap();
            links.push(json!({"from":from,"relation":relation,"to":to,"neighbor":{"kind":kind,"id":key,"href":format!("#/{path}/{key}"),"title":other["title"].as_str().unwrap_or_default().chars().take(120).collect::<String>()}}))
        };
        relations(r, &mut link);
    }
    json!({"links":links,"total":seen.len(),"partial":seen.len()>links.len()})
}

pub(super) fn relations(r: &Value, mut link: impl FnMut(&'static str, &Value)) {
    link("inProject", &r["projectId"]);
    link("supports", &r["objectiveId"]);
    link("ownedBy", &r["owner"]);
    link(
        if r["kind"] == "risk" && r["category"] == "Dependency" {
            "dependsOn"
        } else {
            "sourcedFrom"
        },
        &r["sourceId"],
    );
    for p in r["people"].as_array().into_iter().flatten() {
        link("hasParticipant", p)
    }
    for dep in r["service"]["dependencies"]
        .as_array()
        .into_iter()
        .flatten()
    {
        link("dependsOn", dep)
    }
    link("deployedTo", &r["deployment"]["serviceId"]);
    link("fixes", &r["deployment"]["fixes"]);
    link("affects", &r["incident"]["serviceId"]);
    link("causedBy", &r["incident"]["causedBy"]);
}
