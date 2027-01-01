use super::{field, Outcome, Problem, Value};
use chrono::{NaiveDate, NaiveTime};

const KINDS: &[&str] = &[
    "project",
    "issue",
    "document",
    "link",
    "person",
    "candidate",
    "position",
    "meeting",
    "growth",
    "delegation",
    "risk",
    "stakeholder",
    "decision",
    "commitment",
    "objective",
    "strategy",
    "budget",
    "metric",
    "pulse",
    "report",
    "service",
    "deployment",
    "incident",
];
const REQUIRED: &[&str] = &[
    "id",
    "kind",
    "title",
    "body",
    "projectId",
    "status",
    "start",
    "target",
    "team",
    "updated",
    "pinned",
];

fn valid_id(value: &Value) -> bool {
    value.as_str().is_some_and(|s| {
        (1..=100).contains(&s.len())
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    })
}

fn date(s: &str) -> bool {
    s.len() == 10 && NaiveDate::parse_from_str(s, "%Y-%m-%d").is_ok_and(|d| d.to_string() == s)
}

fn days_off(value: &Value) -> bool {
    let Some(ranges) = value.as_array() else {
        return false;
    };
    ranges.iter().all(|range| {
        let start = field(range, "start");
        let end = field(range, "end");
        range.as_object().is_some_and(|m| m.len() == 2) && date(start) && date(end) && start <= end
    }) && ranges
        .windows(2)
        .all(|pair| field(&pair[0], "end") < field(&pair[1], "start"))
}

fn history(value: &Value) -> bool {
    value.as_array().is_some_and(|points| {
        points.iter().all(|p| {
            date(field(p, "date"))
                && p["value"].is_number()
                && p.as_object().is_some_and(|map| map.len() == 2)
        })
    })
}

fn key_results(value: &Value) -> bool {
    let mut ids = std::collections::HashSet::new();
    value.as_array().is_some_and(|rows| {
        rows.iter().all(|row| {
            ["id", "title", "baseline", "value", "goal"]
                .iter()
                .all(|key| row.get(key).is_some())
                && row.as_object().is_some_and(|fields| {
                    fields.iter().all(|(key, value)| {
                        matches!(
                            key.as_str(),
                            "id" | "title" | "baseline" | "value" | "goal" | "unit" | "history"
                        ) && valid(key, value)
                    })
                })
                && ids.insert(field(row, "id"))
                && row["goal"].as_f64() != row["baseline"].as_f64()
        })
    })
}

fn attachments(value: &Value) -> bool {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let mut total = 0;
    value.as_array().is_some_and(|files| {
        files.len() <= 10
            && files.iter().all(|file| {
                let Some(size) = file["size"].as_u64().filter(|n| *n <= 1_048_576) else {
                    return false;
                };
                total += size;
                total <= 1_048_576
                    && file.as_object().is_some_and(|map| map.len() == 3)
                    && file["name"].as_str().is_some_and(|s| {
                        !s.trim().is_empty() && s.len() <= 1024 && !s.contains(['/', '\\', '\0'])
                    })
                    && file["base64"].as_str().is_some_and(|s| {
                        s.len() == 4 * (size as usize).div_ceil(3)
                            && STANDARD
                                .decode(s)
                                .is_ok_and(|bytes| bytes.len() == size as usize)
                    })
            })
    })
}

fn reactions(value: &Value) -> bool {
    value.as_array().is_some_and(|a| {
        a.len() <= 50
            && a.iter().all(|v| {
                v.as_str()
                    .is_some_and(|s| !s.trim().is_empty() && s.len() <= 64)
            })
    })
}

fn comments(value: &Value) -> bool {
    let Some(rows) = value.as_array().filter(|a| a.len() <= 1000) else {
        return false;
    };
    let mut roots = std::collections::HashSet::new();
    rows.iter().all(|v| {
        let Some(obj) = v.as_object() else {
            return false;
        };
        if !valid_id(&v["id"])
            || !v["at"].as_u64().is_some_and(|n| n <= 8640000000000000)
            || !v["body"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty() && s.encode_utf16().count() <= 10000)
            || !obj.iter().all(|(k, x)| match k.as_str() {
                "id" | "at" | "body" => true,
                "replyTo" => x
                    .as_str()
                    .is_some_and(|id| roots.contains(id) && id != field(v, "id")),
                "reactions" => reactions(x),
                "attachments" => attachments(x),
                _ => false,
            })
        {
            return false;
        }
        if !obj.contains_key("replyTo") {
            roots.insert(field(v, "id"));
        }
        true
    })
}

fn capacity_plan(plan: &Value) -> bool {
    fn hours(value: &Value) -> bool {
        value.as_f64().is_some_and(|n| (0.0..=10000.).contains(&n))
    }
    fn entries(value: &Value, team: bool) -> bool {
        let mut ids = std::collections::HashSet::new();
        value.as_array().is_some_and(|rows| {
            rows.len() <= 5000
                && rows.iter().all(|row| {
                    if !valid_id(&row["id"]) || !ids.insert(field(row, "id")) {
                        return false;
                    }
                    if team {
                        return row.as_object().is_some_and(|m| m.len() == 2)
                            && hours(&row["support"]);
                    }
                    matches!(field(row, "mode"), "assisted" | "delegated")
                        && ["owner", "reviewer"]
                            .iter()
                            .all(|key| row[key] == "" || valid_id(&row[key]))
                        && row.as_object().is_some_and(|m| {
                            m.iter().all(|(key, v)| match key.as_str() {
                                "id" | "owner" | "reviewer" | "mode" => true,
                                "build" | "review" | "prep" | "verify" | "runtime" => hours(v),
                                _ => false,
                            })
                        })
                })
        })
    }
    plan.as_object().is_some_and(|m| m.len() == 5)
        && date(field(plan, "start"))
        && matches!(plan["weeks"].as_u64(), Some(1 | 2 | 4))
        && plan["buffer"]
            .as_f64()
            .is_some_and(|n| (0.0..=100.).contains(&n))
        && entries(&plan["team"], true)
        && entries(&plan["work"], false)
}

pub(super) fn valid(key: &str, value: &Value) -> bool {
    let string = value.as_str();
    match key {
        "id" => valid_id(value),
        "kind" => string.is_some_and(|s| KINDS.contains(&s)),
        "status" => matches!(
            string,
            Some("Backlog" | "Planned" | "In Progress" | "Completed" | "Canceled")
        ),
        "title" => string.is_some_and(|s| (1..=500).contains(&s.trim().encode_utf16().count())),
        "body" => string.is_some_and(|s| s.encode_utf16().count() <= 500_000),
        "projectId" => value == "" || valid_id(value),
        "start" | "target" | "focusDate" => string.is_some_and(|s| s.is_empty() || date(s)),
        "candidate" | "position" | "service" | "deployment" | "incident" => value.is_object(),
        "team" | "pinned" => value.is_boolean(),
        "updated" | "completedAt" | "baseline" | "value" | "goal" => value.is_number(),
        "minutes" => value
            .as_f64()
            .is_some_and(|n| n.fract() == 0. && (1.0..=1440.).contains(&n)),
        "time" | "focusTime" => string.is_some_and(|s| {
            s.len() == 5
                && NaiveTime::parse_from_str(s, "%H:%M")
                    .is_ok_and(|t| t.format("%H:%M").to_string() == s)
        }),
        "location" => string.is_some_and(|s| s.encode_utf16().count() <= 500),
        "joinUrl" => string.is_some_and(|s| {
            s.len() <= 4096
                && url::Url::parse(s).is_ok_and(|u| {
                    u.scheme() == "https"
                        && u.has_host()
                        && u.username().is_empty()
                        && u.password().is_none()
                })
        }),
        "standupThrough" => value
            .as_u64()
            .is_some_and(|v| (1..=253402300799999).contains(&v)),
        "checkpoint" => {
            value.as_object().is_some_and(|m| m.len() == 2)
                && valid("standupThrough", &value["at"])
                && value["note"]
                    .as_str()
                    .is_some_and(|s| s.encode_utf16().count() <= 1000)
        }
        "summary" => string.is_some_and(|s| s.encode_utf16().count() <= 4096),
        "projectIcon" => string.is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 40),
        "projectColor" => string.is_some_and(|s| {
            s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|c| c.is_ascii_hexdigit())
        }),
        "priority" => matches!(string, Some("Urgent" | "High" | "Medium" | "Low")),
        "labels" => value.as_array().is_some_and(|a| {
            a.len() <= 50
                && a.iter().all(|v| {
                    v.as_str()
                        .is_some_and(|s| !s.trim().is_empty() && s.encode_utf16().count() <= 100)
                })
        }),
        "attachments" => attachments(value),
        "watching" => value.is_boolean(),
        "reactions" => reactions(value),
        "comments" => comments(value),
        "people" => value.as_array().is_some_and(|ids| ids.iter().all(valid_id)),
        "power" | "interest" => matches!(string, Some("High" | "Low")),
        "objectiveId" | "sourceId" | "role" | "cadence" | "communication" | "rationale"
        | "owner" | "category" | "health" | "unit" => {
            string.is_some_and(|s| s.encode_utf16().count() <= 4096)
        }
        "effortDays" | "actualCost" => value.as_f64().is_some_and(|n| n > 0.),
        "actualBenefit" => value.as_f64().is_some_and(|n| n >= 0.),
        "githubId" => string.is_some_and(|s| {
            s.len() <= 128
                && s.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"+/=_-".contains(&c))
        }),
        "daysOff" => days_off(value),
        "execution" => matches!(string, Some("Human-led" | "AI-assisted" | "Agent-led")),
        "autonomy" => matches!(
            string,
            Some("Retained" | "Approval required" | "Review required" | "Independent")
        ),
        "nextStep" => matches!(
            string,
            Some("Needs my input" | "Ready for more" | "Consider automation" | "Ready to delegate")
        ),
        "systemAccess" => super::onboarding::valid_systems(value),
        "onboarding" | "offboarding" => value.is_object(),
        "capacityPlan" => capacity_plan(value),
        "skillReviews" => super::skills::valid(value),
        "history" => history(value),
        "resultTitle" => valid("title", value),
        "keyResults" => key_results(value),
        _ => false,
    }
}

pub fn normalize(row: &mut Value) -> Outcome<()> {
    let map = row
        .as_object_mut()
        .ok_or_else(|| Problem::invalid("Expected a record."))?;
    for key in REQUIRED {
        if !map.contains_key(*key) {
            return Err(Problem::invalid(format!("Missing {key}.")));
        }
    }
    for (key, value) in map.iter() {
        if (matches!(key.as_str(), "location" | "joinUrl") && map["kind"] != "meeting")
            || (matches!(key.as_str(), "keyResults" | "resultTitle") && map["kind"] != "objective")
            || (matches!(key.as_str(), "summary" | "projectColor" | "projectIcon")
                && map["kind"] != "project")
            || (matches!(key.as_str(), "effortDays" | "actualCost" | "actualBenefit")
                && map["kind"] != "strategy")
            || (matches!(key.as_str(), "attachments" | "watching" | "reactions")
                && map["kind"] != "issue")
            || (matches!(key.as_str(), "daysOff" | "skillReviews" | "githubId")
                && map["kind"] != "person")
            || (matches!(key.as_str(), "autonomy" | "execution" | "nextStep")
                && map["kind"] != "delegation")
            || (key == "systemAccess"
                && (map["kind"] != "person" || map.contains_key("onboarding")))
            || (key == "onboarding"
                && !super::onboarding::valid_plan(value, map["kind"].as_str().unwrap_or_default()))
            || (key == "checkpoint" && map["kind"] != "issue")
            || (key == "standupThrough" && map["kind"] != "document")
            || (key == "capacityPlan" && map["kind"] != "report")
            || (key == "comments"
                && map["kind"] != "issue"
                && value.as_array().is_some_and(|a| {
                    a.iter()
                        .any(|c| c.as_object().is_some_and(|o| o.len() != 3))
                }))
            || !valid(key, value)
        {
            return Err(Problem::invalid(format!("Invalid record field: {key}.")));
        }
    }
    super::offboarding::validate(row)?;
    super::hiring::validate(row)?;
    super::operations::normalize(row)?;
    row["title"] = field(row, "title").trim().into();
    Ok(())
}
