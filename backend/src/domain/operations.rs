use super::{field, Outcome, Problem, Value};
use std::collections::{HashMap, HashSet};

const TYPES: [&str; 3] = ["service", "deployment", "incident"];
fn require(condition: bool, message: &str) -> Outcome<()> {
    if condition {
        Ok(())
    } else {
        Err(Problem::invalid(message))
    }
}
fn timestamp(v: &Value) -> bool {
    v.as_i64()
        .is_some_and(|n| (1..=253402300799999).contains(&n))
}
fn valid_link(v: &Value) -> bool {
    v.as_str().is_some_and(|s| {
        s.is_empty()
            || (s.len() <= 4096
                && url::Url::parse(s).is_ok_and(|u| {
                    matches!(u.scheme(), "https" | "http")
                        && u.has_host()
                        && u.username().is_empty()
                        && u.password().is_none()
                }))
    })
}
pub fn normalize(row: &mut Value) -> Outcome<()> {
    let kind = field(row, "kind");
    for key in TYPES {
        require(
            (key == kind) == row.get(key).is_some(),
            "Use the matching service, deployment or incident details.",
        )?;
    }
    if !TYPES.contains(&kind) {
        return Ok(());
    }
    let x = &row[kind];
    let keys = match kind {
        "service" => &["teamName", "tier", "repository", "runbook", "dependencies"][..],
        "deployment" => &[
            "serviceId",
            "environment",
            "at",
            "url",
            "revision",
            "committedAt",
            "outcome",
            "recoveredAt",
            "fixes",
        ][..],
        _ => &[
            "serviceId",
            "environment",
            "at",
            "url",
            "severity",
            "resolvedAt",
            "causedBy",
        ][..],
    };
    let valid = x.as_object().is_some_and(|map| {
        map.iter().all(|(k, v)| {
            keys.contains(&k.as_str())
                && match k.as_str() {
                    "repository" | "runbook" | "url" => valid_link(v),
                    "dependencies" => v
                        .as_array()
                        .is_some_and(|a| a.len() <= 100 && a.iter().all(Value::is_string)),
                    "at" | "committedAt" | "resolvedAt" | "recoveredAt" => timestamp(v),
                    _ => v
                        .as_str()
                        .is_some_and(|s| !s.trim().is_empty() && s.len() <= 256),
                }
        })
    });
    require(
        valid,
        "Check the operation fields, timestamps and HTTP links.",
    )?;
    let state = if kind == "service" {
        require(
            !field(x, "teamName").trim().is_empty()
                && matches!(field(x, "tier"), "Critical" | "Standard" | "Internal"),
            "Enter a team and a service tier.",
        )?;
        "In Progress"
    } else {
        let at = x["at"].as_i64().unwrap_or(0);
        require(
            at > 0
                && matches!(
                    field(x, "environment"),
                    "Production" | "Staging" | "Development"
                ),
            "Choose an environment and event time.",
        )?;
        if kind == "deployment" {
            require(
                !x["committedAt"].as_i64().is_some_and(|n| n > at),
                "Commit time cannot follow deployment.",
            )?;
            let outcome = field(x, "outcome");
            require(
                matches!(
                    outcome,
                    "Deployed" | "Intervention required" | "Rolled back" | "Pipeline failed"
                ),
                "Choose a deployment outcome.",
            )?;
            if let Some(end) = x["recoveredAt"].as_i64() {
                require(
                    end >= at && matches!(outcome, "Intervention required" | "Rolled back"),
                    "Set recovery after a failed deployment.",
                )?;
            }
            require(
                outcome != "Pipeline failed" || x.get("fixes").is_none(),
                "A failed pipeline cannot remediate an incident.",
            )?;
            if outcome == "Pipeline failed" {
                "Canceled"
            } else if outcome == "Intervention required" && x["recoveredAt"].is_null() {
                "In Progress"
            } else {
                "Completed"
            }
        } else {
            require(
                matches!(field(x, "severity"), "SEV1" | "SEV2" | "SEV3" | "SEV4"),
                "Select an incident severity.",
            )?;
            if let Some(end) = x["resolvedAt"].as_i64() {
                require(end >= at, "Resolution cannot precede the incident.")?;
                "Completed"
            } else {
                "In Progress"
            }
        }
    };
    row["status"] = state.into();
    Ok(())
}
fn dependencies(row: &Value) -> impl Iterator<Item = &str> {
    row["service"]["dependencies"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
}
// Validate both ends on replacements and forward references in bulk imports.
pub fn links(records: &HashMap<&str, &Value>) -> Outcome<()> {
    for (&id, &row) in records {
        let kind = field(row, "kind");
        if !TYPES.contains(&kind) {
            continue;
        }
        let mut seen = HashSet::new();
        for dep in dependencies(row) {
            require(
                dep != id
                    && seen.insert(dep)
                    && records.get(dep).is_some_and(|r| r["kind"] == "service"),
                "Choose distinct service dependencies.",
            )?;
        }
        if kind == "service" {
            continue;
        }
        let x = &row[kind];
        require(
            records
                .get(field(x, "serviceId"))
                .is_some_and(|r| r["kind"] == "service"),
            "Select an existing service.",
        )?;
        let (key, target) = if kind == "incident" {
            ("causedBy", "deployment")
        } else {
            ("fixes", "incident")
        };
        if let Some(other) = x[key].as_str() {
            let r = records
                .get(other)
                .filter(|r| r["kind"] == target)
                .ok_or_else(|| Problem::invalid("Select a related event."))?;
            let y = &r[target];
            require(
                x["serviceId"] == y["serviceId"] && x["environment"] == y["environment"],
                "Related events must share a service and environment.",
            )?;
            require(
                y["at"].as_i64() <= x["at"].as_i64(),
                "The linked event must occur first.",
            )?;
            require(
                y["outcome"] != "Pipeline failed" && y["causedBy"] != id && y["fixes"] != id,
                "Check the triggering deployment and remediation.",
            )?;
        }
    }
    Ok(())
}
pub fn allow_delete(items: &[Value], id: &str) -> Outcome<()> {
    if items.iter().any(|r| {
        dependencies(r).any(|d| d == id)
            || r["deployment"]["serviceId"] == id
            || r["incident"]["serviceId"] == id
            || r["deployment"]["fixes"] == id
            || r["incident"]["causedBy"] == id
    }) {
        return Err(Problem(
            409,
            "Remove the linked service dependencies, deployments or incident references first."
                .into(),
        ));
    }
    Ok(())
}
