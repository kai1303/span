// Only the approved edits cross the write boundary. Never accept arbitrary record patches.
use super::{actions::Action, activity::reportable_records, change, field};
use crate::model::{Outcome, Problem, Workspace};
use chrono::Local;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashSet};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Scenario {
    project: String,
    target: String,
    day: String,
    defer: Vec<String>,
    include: Vec<String>,
    add: Vec<String>,
    remove: Vec<String>,
    evidence: BTreeSet<(String, String)>,
}
fn open(row: &Value) -> bool {
    !matches!(field(row, "status"), "Completed" | "Canceled")
}
fn stale() -> Problem {
    Problem(
        409,
        "Delivery evidence changed. Reopen the simulation.".into(),
    )
}
fn row<'a>(data: &'a Workspace, id: &str) -> Outcome<&'a Value> {
    data.items.iter().find(|r| r["id"] == id).ok_or_else(stale)
}
fn edges(data: &Workspace, claims: &Value, day: &str) -> BTreeSet<(String, String)> {
    let visible = reportable_records(&data.items, &["project", "commitment"]);
    claims
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|c| {
            let id = field(c, "subjectId");
            let parent = field(c, "objectId");
            let until = field(c, "validUntil");
            if !visible.contains(id)
                || !visible.contains(parent)
                || c["approved"] != true
                || c["conflict"] == true
                || c["superseded"] == true
                || !matches!(field(c, "temporalStatus"), "" | "current")
                || field(c, "validFrom") > day
                || (!until.is_empty() && until <= day)
                || !matches!(field(c, "relation"), "dependsOn" | "blockedBy")
            {
                return None;
            }
            let upstream = row(data, parent).ok()?;
            (upstream["kind"] == "project" && open(upstream) && open(row(data, id).ok()?))
                .then(|| (id.to_owned(), parent.to_owned()))
        })
        .collect()
}
fn fingerprint(data: &Workspace, project: &str, undo: &Value) -> Outcome<String> {
    let mut rows = vec![row(data, project)?];
    for patch in undo.as_array().ok_or_else(stale)? {
        rows.push(row(data, field(patch, "id"))?);
    }
    Ok(super::actions::fingerprint(&json!(rows)))
}
fn patch(data: &mut Workspace, undo: &mut Vec<Value>, id: &str, fields: Value) -> Outcome<()> {
    let old = row(data, id)?;
    let kind = field(old, "kind").to_owned();
    let mut restore = json!({});
    for name in fields.as_object().unwrap().keys() {
        restore[name] = old[name].clone();
    }
    change(data, &kind, Some(id), "PATCH", fields)?;
    undo.push(json!({"id":id,"patch":restore,"updated":data.items[0]["updated"]}));
    Ok(())
}

// Called on the private snapshot clone inside the workspace writer lock.
pub fn apply(
    data: &mut Workspace,
    revision: u64,
    input: Value,
    claims: &Value,
    example: bool,
) -> Outcome<()> {
    let plan: Scenario = serde_json::from_value(input)
        .map_err(|_| Problem::invalid("Invalid delivery scenario."))?;
    let today = data
        .items
        .iter()
        .find(|r| example && r["id"] == "stand")
        .map(|r| field(r, "start"))
        .filter(|day| !day.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| Local::now().date_naive().to_string());
    if today != plan.day || edges(data, claims, &today) != plan.evidence {
        return Err(stale());
    }
    let p = &plan.project;
    let project = row(data, p)?;
    let visible: HashSet<String> = reportable_records(&data.items, &["project", "risk", "issue"])
        .into_iter()
        .map(str::to_owned)
        .collect();
    if project["kind"] != "project" || !open(project) || !visible.contains(p) {
        return Err(stale());
    }
    let changed = project["target"] != plan.target;
    let count = usize::from(changed)
        + plan.defer.len()
        + plan.include.len()
        + plan.add.len()
        + plan.remove.len();
    if !(1..=25).contains(&count) {
        return Err(Problem::invalid("Choose between 1 and 25 changes."));
    }
    let mut seen = HashSet::new();
    for id in plan
        .defer
        .iter()
        .chain(&plan.include)
        .chain(&plan.remove)
        .chain(&plan.add)
    {
        if !visible.contains(id) || !seen.insert(id) || !open(row(data, id)?) {
            return Err(stale());
        }
    }
    let mut undo = vec![];
    let mut summary = vec![];
    if changed {
        if plan.target < today {
            return Err(Problem::invalid("Choose a future or current deadline."));
        }
        summary.push(format!(
            "Deadline {} → {}",
            field(project, "target"),
            plan.target
        ));
        patch(data, &mut undo, p, json!({"target":plan.target}))?;
    }
    for id in plan.defer.iter().chain(&plan.include) {
        let task = row(data, id)?;
        let backlog = task["status"] == "Backlog" && task["target"] == "";
        if task["kind"] != "issue"
            || task["projectId"] != *p
            || backlog != plan.include.contains(id)
            || (backlog && !plan.target.is_empty() && field(task, "start") > plan.target.as_str())
        {
            return Err(stale());
        }
        patch(
            data,
            &mut undo,
            id,
            if backlog {
                json!({"status":"Planned"})
            } else {
                json!({"status":"Backlog","start":"","target":""})
            },
        )?;
    }
    let mut parents = plan.evidence;
    for r in &data.items {
        if open(r)
            && r["kind"] == "risk"
            && r["category"] == "Dependency"
            && !plan.remove.iter().any(|id| r["id"] == *id)
        {
            parents.insert((field(r, "projectId").into(), field(r, "sourceId").into()));
        }
    }
    for id in &plan.remove {
        let risk = row(data, id)?;
        if risk["kind"] != "risk"
            || risk["projectId"] != *p
            || risk["category"] != "Dependency"
            || field(risk, "sourceId").is_empty()
        {
            return Err(stale());
        }
        patch(data, &mut undo, id, json!({"status":"Canceled"}))?;
    }
    for id in &plan.add {
        let upstream = row(data, id)?;
        if upstream["kind"] != "project" || parents.contains(&(p.clone(), id.clone())) {
            return Err(stale());
        }
        let mut stack = vec![id];
        let mut checked = HashSet::new();
        while let Some(next) = stack.pop() {
            if next == p {
                return Err(Problem::invalid("This dependency creates a cycle."));
            }
            if checked.insert(next) {
                stack.extend(
                    parents
                        .iter()
                        .filter_map(|(from, to)| (from == next).then_some(to)),
                )
            }
        }
        let title = format!(
            "Depends on {}",
            field(upstream, "title")
                .chars()
                .take(470)
                .collect::<String>()
        );
        change(
            data,
            "risk",
            None,
            "POST",
            json!({"title":title,"projectId":p,"sourceId":id,"category":"Dependency","status":"In Progress","health":"Medium"}),
        )?;
        undo.push(json!({"id":data.items[0]["id"],"updated":data.items[0]["updated"]}));
    }
    for (label, n) in [
        ("Deferred", plan.defer.len()),
        ("Planned", plan.include.len()),
        ("Dependencies added", plan.add.len()),
        ("Dependencies canceled", plan.remove.len()),
    ] {
        if n > 0 {
            summary.push(format!("{label} {n}"))
        }
    }
    let before = Value::Array(undo);
    let hash = super::actions::fingerprint(&json!(["briefing", format!("Risk:{p}"), null]));
    data.actions.push(Action {
        id: revision,
        at: Local::now().timestamp_millis(),
        key: format!("Risk/{}", &hash[..32]),
        record: p.clone(),
        field: "scenario".into(),
        fingerprint: fingerprint(data, p, &before)?,
        before,
        after: json!(summary.join(" · ")),
        updated: row(data, p)?["updated"].clone(),
        completed: Value::Null,
        undone: None,
    });
    Ok(())
}

pub fn undo(data: &mut Workspace, entry: &Action) -> Outcome<()> {
    if fingerprint(data, &entry.record, &entry.before)? != entry.fingerprint {
        return Err(Problem(
            409,
            "A scenario record changed. Undo is unavailable.".into(),
        ));
    }
    for edit in entry.before.as_array().ok_or_else(stale)?.iter().rev() {
        let id = field(edit, "id");
        let kind = field(row(data, id)?, "kind").to_owned();
        if let Some(fields) = edit.get("patch") {
            change(data, &kind, Some(id), "PATCH", fields.clone())?;
        } else {
            let mut others = data.items.clone();
            others.retain(|r| r["id"] != id);
            change(data, &kind, Some(id), "DELETE", Value::Null)?;
            if others != data.items {
                return Err(stale());
            }
        }
    }
    Ok(())
}

#[test]
fn graph_changes_and_cross_source_cycles_block_scenario_approval() {
    let mut data = Workspace::default();
    for id in ["a", "b"] {
        change(
            &mut data,
            "project",
            None,
            "POST",
            json!({"id":id,"title":id}),
        )
        .unwrap();
    }
    let claims = json!([{"subjectId":"b","relation":"dependsOn","objectId":"a","approved":true}]);
    let mut plan = json!({"project":"a","target":"","day":Local::now().date_naive().to_string(),"add":["b"],"defer":[],"include":[],"remove":[],"evidence":[]});
    assert_eq!(
        apply(&mut data, 1, plan.clone(), &claims, false)
            .unwrap_err()
            .0,
        409
    );
    plan["evidence"] = json!([["b", "a"]]);
    assert_eq!(
        apply(&mut data, 1, plan.clone(), &claims, false)
            .unwrap_err()
            .0,
        422
    );
    assert!(data.actions.is_empty());
    assert_eq!(data.items.len(), 2);
    plan["evidence"] = json!([]);
    apply(&mut data, 1, plan, &json!([]), false).unwrap();
    assert_eq!(data.items.len(), 3);
    super::actions::undo(&mut data, &json!({"id":1})).unwrap();
    assert_eq!(data.items.len(), 2);
}
