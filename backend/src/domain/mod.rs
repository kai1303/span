pub mod actions;
pub mod activity;
mod hiring;
pub mod impact;
mod lifecycle;
mod links;
pub mod notifications;
mod offboarding;
mod onboarding;
mod operations;
pub mod ownership;
mod policies;
pub mod provisioning;
pub mod scenario;
mod schema;
pub mod search;
pub(crate) mod skills;

use crate::model::{Outcome, Problem, Workspace};
use chrono::Local;
use links::Links;
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;

fn field<'a>(row: &'a Value, key: &str) -> &'a str {
    row[key].as_str().unwrap_or_default()
}

pub fn change(
    data: &mut Workspace,
    kind: &str,
    id: Option<&str>,
    method: &str,
    input: Value,
) -> Outcome<()> {
    let position = id
        .map(|id| {
            data.items
                .iter()
                .position(|r| r["id"] == id && r["kind"] == kind)
                .ok_or_else(|| Problem(404, "Record not found.".into()))
        })
        .transpose()?;
    let prior = position.map(|i| &data.items[i]);
    let mut row = match (method, position) {
        ("DELETE", Some(i)) => {
            if data
                .items
                .iter()
                .any(|r| r["offboarding"]["owner"] == data.items[i]["id"])
            {
                return Err(Problem::invalid("This person owns an offboarding plan. Keep their profile for the departure history."));
            }
            if data.items[i].get("offboarding").is_some()
                && data.items[i]["offboarding"]["completed"] == ""
            {
                return Err(Problem::invalid(
                    "Complete or cancel offboarding before deleting this profile.",
                ));
            }
            hiring::allow_delete(&data.items, &data.items[i])?;
            operations::allow_delete(&data.items, field(&data.items[i], "id"))?;
            let removed = data.items.remove(i);
            data.notification_reads.remove(field(&removed, "id"));
            for row in &mut data.items {
                links::unlink(row, field(&removed, "id"))
            }
            return Ok(());
        }
        ("PATCH", Some(i)) => data.items[i].clone(),
        ("POST", None) | ("PUT", Some(_)) => lifecycle::draft(kind, id),
        _ => return Err(Problem(405, "Unsupported method.".into())),
    };
    let Value::Object(fields) = input else {
        return Err(Problem(400, "Expected a JSON object.".into()));
    };
    row.as_object_mut().unwrap().extend(fields);
    schema::normalize(&mut row)?;
    if row["kind"] != kind || id.is_some_and(|id| row["id"] != id) {
        return Err(Problem(
            409,
            "The identifier and resource type cannot change.".into(),
        ));
    }
    onboarding::check_change(&row, prior)?;
    offboarding::check_change(&row, prior)?;
    let member = hiring::handoff(&mut row, prior, &data.items)?;
    let existing = data
        .items
        .iter()
        .filter(|r| !id.is_some_and(|id| r["id"] == id));
    let index = Links::build(existing.chain([&row]).chain(member.iter()))?;
    policies::check(&row)?;
    if let Some(team) = index.check(&row)? {
        row["team"] = team.into()
    }
    lifecycle::stamp(&mut row, prior, Local::now());
    if let Some(i) = position {
        data.items.remove(i);
    }
    if kind == "project" {
        for child in &mut data.items {
            if child["projectId"] == row["id"] {
                child["team"] = row["team"].clone()
            }
        }
    }
    if matches!(kind, "meeting" | "growth") {
        skills::remove_unrelated(&mut data.items, &row);
    }
    if let Some(person) = member {
        data.items.push(person);
    }
    data.items.insert(0, row);
    Ok(())
}

#[derive(Deserialize)]
struct Transfer {
    items: Vec<Value>,
    descriptions: BTreeMap<String, String>,
}

pub fn import_all(data: &mut Workspace, input: Value) -> Outcome<usize> {
    let Transfer {
        mut items,
        mut descriptions,
    } = serde_json::from_value(input)
        .map_err(|_| Problem::invalid("Expected records and descriptions."))?;
    let count = items.len();
    if count > 5000 {
        return Err(Problem::invalid("Import at most 5000 records."));
    }
    for row in &mut items {
        schema::normalize(row)?;
    }
    let index = Links::build(data.items.iter().chain(&items))?;
    for row in &items {
        policies::check(row)?;
        index.check(row)?;
    }
    descriptions.append(&mut data.descriptions);
    data.descriptions = descriptions;
    data.items.extend(items);
    Ok(count)
}

#[cfg(test)]
mod tests;
