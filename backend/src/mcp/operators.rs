// Keep the grammar and calendar semantics aligned with workspace/search/operators.ts.
// Only resolve names from the MCP-visible snapshot.
use super::{dates, entities::KINDS, search::Find, Result};
use crate::search::Filters;
use regex::Regex;
use serde_json::Value;
use std::{collections::HashSet, sync::LazyLock};

pub(super) struct Terms {
    pub text: String,
    pub records: Filters,
    pub graph: Filters,
}

fn kind(value: &str) -> Result<&'static str> {
    let lower = value.to_lowercase();
    let singular = lower.strip_suffix('s').unwrap_or(&lower);
    match singular {
        "task" => Ok("issue"),
        "initiative" => Ok("strategy"),
        "risk or dependency" => Ok("risk"),
        "budget item" => Ok("budget"),
        _ => KINDS
            .iter()
            .copied()
            .find(|k| *k == singular)
            .ok_or("Choose a public Span record type."),
    }
}

fn resolve(rows: &[Value], field: &str, value: &str) -> Result<String> {
    let mut options = Vec::new();
    for row in rows {
        if field == "label" {
            for label in row["labels"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
            {
                options.push((label, label));
            }
        } else if row["kind"] == field {
            options.push((
                row["id"].as_str().unwrap_or_default(),
                row["title"].as_str().unwrap_or_default(),
            ));
        }
    }
    if options.iter().any(|(id, _)| *id == value) {
        return Ok(value.to_owned());
    }
    let lower = value.to_lowercase();
    for prefix in [false, true] {
        let matches: HashSet<_> = options
            .iter()
            .filter(|(id, title)| {
                if prefix {
                    title.to_lowercase().starts_with(&format!("{lower} "))
                } else {
                    title.to_lowercase() == lower || id.to_lowercase() == lower
                }
            })
            .map(|(id, _)| *id)
            .collect();
        if matches.len() > 1 {
            return Err("Ambiguous filter. Use an exact name or public ID.");
        }
        if let Some(id) = matches.into_iter().next() {
            return Ok(id.to_owned());
        }
    }
    Err("Unknown public project, stakeholder or label.")
}

fn merge(field: &mut String, value: &str) -> Result<()> {
    if !field.is_empty() && field != value {
        return Err("Conflicting search filters.");
    }
    *field = value.to_owned();
    Ok(())
}

pub(super) fn parse(input: &Find, rows: &[Value]) -> Result<Terms> {
    static TOKEN: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r#"(?:[^\s"]+|"(?:\\.|[^"\\])*(?:"|$))+"#).unwrap());
    let raw = input
        .query
        .as_deref()
        .unwrap_or_default()
        .replace(['“', '”'], "\"");
    let mut words = vec![];
    let mut f = Filters::default();
    let mut kb = Filters::default();
    if let Some(k) = &input.kind {
        merge(&mut f.kind, kind(k)?)?
    }
    if let Some(p) = &input.project_id {
        merge(&mut f.kind, "issue")?;
        merge(&mut f.project, p)?;
    }
    if let Some(s) = &input.status {
        merge(&mut f.status, s)?
    }
    let today = chrono::Local::now().date_naive();
    let mut seen = HashSet::new();
    let mut flags = Vec::new();
    for token in TOKEN.find_iter(&raw).map(|m| m.as_str()) {
        let Some((op, arg)) = token.split_once(':') else {
            words.push(token);
            continue;
        };
        let op = op.to_ascii_lowercase();
        if !matches!(
            op.as_str(),
            "type"
                | "is"
                | "project"
                | "person"
                | "label"
                | "assignee"
                | "priority"
                | "status"
                | "updated"
                | "before"
                | "after"
                | "domain"
        ) {
            words.push(token);
            continue;
        }
        if op != "is" && !seen.insert(op.clone()) {
            return Err("Use each search operator only once, except is.");
        }
        if input.knowledge_only() && !matches!(op.as_str(), "type" | "domain") {
            return Err("Knowledge accepts type and domain operators.");
        }
        let unquoted;
        let value = if let Some(quoted) = arg.strip_prefix('"') {
            unquoted = quoted
                .strip_suffix('"')
                .ok_or("Close the quotes around the filter value.")?
                .replace("\\\"", "\"")
                .replace("\\\\", "\\");
            unquoted.trim()
        } else {
            arg
        };
        if value.is_empty() {
            return Err("Provide a value for each search operator.");
        }
        let lower = value.to_lowercase();
        match op.as_str() {
            "type" => {
                if !input.knowledge_only() {
                    merge(&mut f.kind, kind(value)?)?
                }
                kb.node_type = match kind(value) {
                    Ok("issue") => "task".into(),
                    Ok("strategy") => "initiative".into(),
                    Ok(k) => k.into(),
                    Err(_) => lower,
                };
            }
            "domain" if !input.with_graph() => {
                return Err("Choose knowledge or all to filter by domain.")
            }
            "domain" => {
                kb.domain = super::graph::domain_name(&lower)
                    .ok_or("Unknown Knowledge domain.")?
                    .into()
            }
            "is" if matches!(lower.as_str(), "open" | "closed" | "pinned" | "unassigned") => {
                flags.push(lower)
            }
            "is" => return Err("Use is:open, is:closed, is:pinned or is:unassigned."),
            "priority" => {
                f.priority = ["Urgent", "High", "Medium", "Low"]
                    .into_iter()
                    .find(|p| p.eq_ignore_ascii_case(value))
                    .ok_or("Unknown priority.")?
                    .into()
            }
            "project" => merge(&mut f.project, &resolve(rows, "project", value)?)?,
            "label" => f.label = resolve(rows, "label", value)?,
            "person" => f.person = resolve(rows, "stakeholder", value)?,
            "assignee" => match lower.as_str() {
                "me" => flags.push("personal".into()),
                "none" => flags.push("unassigned".into()),
                _ => f.assignee = resolve(rows, "stakeholder", value)?,
            },
            "status" => {
                let name = value.replace('-', " ");
                let s = ["Backlog", "Planned", "In Progress", "Completed", "Canceled"]
                    .into_iter()
                    .find(|s| s.eq_ignore_ascii_case(&name))
                    .ok_or("Unknown status.")?;
                merge(&mut f.status, s)?;
            }
            "updated" | "before" | "after" => {
                if seen.contains("updated") && (seen.contains("before") || seen.contains("after")) {
                    return Err("Use updated alone or combine after and before.");
                }
                let (start, end) = dates::range(value, today, op == "updated")?;
                if op == "updated" {
                    f.after = Some(start);
                    f.before = Some(end)
                } else if op == "after" {
                    f.after = Some(start)
                } else {
                    f.before = Some(start)
                }
            }
            _ => unreachable!(),
        }
    }
    flags.sort();
    flags.dedup();
    if flags.iter().any(|s| s == "open") && flags.iter().any(|s| s == "closed") {
        return Err("Choose either open or closed.");
    }
    f.flags = flags;
    Ok(Terms {
        text: words.join(" "),
        records: f,
        graph: kb,
    })
}
