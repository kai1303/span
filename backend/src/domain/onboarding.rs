use super::{field, schema::valid, Outcome, Problem, Value};
use serde_json::json;

pub(super) fn for_hire(position: &Value) -> Value {
    if let Some(plan) = position.get("onboarding") {
        return plan.clone();
    }
    let stages: Vec<Vec<(&str, i32)>> = serde_json::from_str(include_str!(
        "../../../src/domains/people/onboarding/defaults.json"
    ))
    .expect("valid onboarding defaults");
    let mut lists = Vec::new();
    for (stage, tasks) in stages.into_iter().enumerate() {
        let mut list = Vec::new();
        for (title, offset) in tasks {
            let mut task = json!({"title":title, "owner":"", "offset":offset, "done":false});
            if stage == 1 {
                task["access"] = json!({"level":"","status":"Pending","note":"","date":""});
            }
            list.push(task);
        }
        lists.push(list);
    }
    json!({"stage":0,"start":"","review":"","lists":lists})
}

fn valid_access(task: &Value, template: bool) -> bool {
    let a = &task["access"];
    let state = field(a, "status");
    let closed = matches!(state, "Verified" | "Not required");
    a.as_object()
        .is_some_and(|m| m.len() == 4 + usize::from(m.contains_key("binding")))
        && super::provisioning::valid_binding(a, template)
        && matches!(
            state,
            "Pending" | "Requested" | "Granted" | "Verified" | "Not required"
        )
        && (!template || state == "Pending")
        && a["level"]
            .as_str()
            .is_some_and(|s| s.encode_utf16().count() <= 160)
        && a["note"]
            .as_str()
            .is_some_and(|s| s.encode_utf16().count() <= 300)
        && valid("start", &a["date"])
        && (a["date"] != "") == closed
        && task["done"] == closed
        && (state == "Pending"
            || (task["owner"] != ""
                && !field(
                    a,
                    if state == "Not required" {
                        "note"
                    } else {
                        "level"
                    },
                )
                .trim()
                .is_empty()))
}

// List corrections are separate from advancing to First day.
pub(super) fn check_change(row: &Value, prior: Option<&Value>) -> Outcome<()> {
    if row["kind"] != "person" {
        return Ok(());
    }
    let Some(old) = prior.and_then(|p| p.get("onboarding")) else {
        return Ok(());
    };
    let plan = &row["onboarding"];
    let before = old["stage"].as_u64().unwrap_or_default();
    let Some(next) = plan["stage"].as_u64() else {
        return Err(Problem::invalid("Keep the onboarding plan linked."));
    };
    if next < before || next > before + 1 {
        return Err(Problem::invalid("Move one onboarding stage at a time."));
    }
    let access = &plan["lists"][1];
    if before == 1 && next == 2 {
        let rows = access.as_array().unwrap();
        if old["lists"][1].as_array().is_some_and(|items| {
            items
                .iter()
                .any(|item| !rows.iter().any(|r| r["title"] == item["title"]))
        }) {
            return Err(Problem::invalid(
                "Save system changes before moving to First day.",
            ));
        }
        if rows
            .iter()
            .any(|t| t["done"] != true || !valid_access(t, false))
        {
            return Err(Problem::invalid(
                "Verify each system with an owner before moving to First day.",
            ));
        }
    }
    Ok(())
}

pub(super) fn valid_plan(plan: &Value, kind: &str) -> bool {
    let Some(stage @ 0..=6) = plan["stage"].as_u64() else {
        return false;
    };
    let Some(lists) = plan["lists"].as_array() else {
        return false;
    };
    let template = kind == "position";

    matches!(kind, "person" | "position")
        && plan.as_object().is_some_and(|m| m.len() == 4)
        && valid("start", &plan["start"])
        && valid("start", &plan["review"])
        && (stage == 0 || plan["start"] != "")
        && (plan["review"] == ""
            || (plan["start"] != "" && field(plan, "review") > field(plan, "start")))
        && (!template || (stage == 0 && plan["start"] == ""))
        && lists.len() == 6
        && lists.iter().enumerate().all(|(i, list)| {
            if i == 1 {
                return valid_list(list, true, template, false);
            }
            valid_list(list, false, template, i < stage as usize)
        })
}

pub(super) fn valid_systems(list: &Value) -> bool {
    valid_list(list, true, false, false)
}

fn valid_list(list: &Value, systems: bool, template: bool, completed: bool) -> bool {
    let mut titles = std::collections::HashSet::new();
    list.as_array().is_some_and(|tasks| {
        tasks.len() <= 20
            && (!tasks.is_empty() || (systems && !template))
            && tasks.iter().all(|t| {
                t.as_object()
                    .is_some_and(|m| m.len() == 4 + usize::from(systems))
                    && (if systems {
                        titles.insert(field(t, "title").trim().to_lowercase())
                            && valid_access(t, template)
                    } else {
                        t.get("access").is_none()
                    })
                    && t["title"]
                        .as_str()
                        .is_some_and(|v| !v.trim().is_empty() && v.encode_utf16().count() <= 160)
                    && valid("projectId", &t["owner"])
                    && matches!(t["offset"].as_i64(), Some(-365..=730))
                    && t["done"].is_boolean()
                    && (!completed || t["done"] == true)
                    && (!template || t["done"] == false)
            })
    })
}

pub(super) fn owners(row: &Value) -> impl Iterator<Item = &str> {
    row["onboarding"]["lists"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|list| list.as_array().into_iter().flatten())
        .chain(row["systemAccess"].as_array().into_iter().flatten())
        .map(|task| field(task, "owner"))
        .filter(|id| !id.is_empty())
}

pub(super) fn unlink(row: &mut Value, id: &str) {
    let Some(record) = row.as_object_mut() else {
        return;
    };
    for (key, value) in record {
        if key == "onboarding" {
            if let Some(lists) = value["lists"].as_array_mut() {
                for task in lists.iter_mut().filter_map(Value::as_array_mut).flatten() {
                    clear_owner(task, id);
                }
            }
        } else if key == "systemAccess" {
            for task in value.as_array_mut().into_iter().flatten() {
                clear_owner(task, id);
            }
        }
    }
}

fn clear_owner(task: &mut Value, id: &str) {
    if task["owner"] == id {
        task["owner"] = "".into();
        if task.get("access").is_some() {
            task["access"]["status"] = "Pending".into();
            task["access"]["date"] = "".into();
            task["done"] = false.into();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn edit_and_remove_systems_separately_from_advancing() {
        let mut person = json!({"kind":"person","onboarding":for_hire(&json!({}))});
        person["onboarding"]["stage"] = json!(1);
        person["onboarding"]["start"] = json!("2026-01-01");
        for task in person["onboarding"]["lists"][0].as_array_mut().unwrap() {
            task["done"] = true.into();
        }
        let mut changed = person.clone();
        changed["onboarding"]["lists"][1][0]["title"] = "Email".into();
        assert!(check_change(&changed, Some(&person)).is_ok());
        changed["onboarding"]["lists"][1] = json!([]);
        assert!(valid_plan(&changed["onboarding"], "person"));
        assert!(check_change(&changed, Some(&person)).is_ok());
        let mut next = changed.clone();
        next["onboarding"]["stage"] = 2.into();
        assert!(check_change(&next, Some(&person)).is_err());
        assert!(check_change(&next, Some(&changed)).is_ok());
        changed["onboarding"]["lists"][0] = json!([]);
        assert!(!valid_plan(&changed["onboarding"], "person"));
    }

    #[test]
    fn first_day_requires_explicit_verification() {
        let mut prior = json!({"kind":"person","onboarding":for_hire(&json!({}))});
        prior["onboarding"]["stage"] = json!(1);
        prior["onboarding"]["start"] = json!("2026-01-01");
        for task in prior["onboarding"]["lists"][0].as_array_mut().unwrap() {
            task["done"] = true.into();
        }
        let mut next = prior.clone();
        next["onboarding"]["stage"] = 2.into();
        assert!(check_change(&next, Some(&prior)).is_err());
        for task in next["onboarding"]["lists"][1].as_array_mut().unwrap() {
            task["owner"] = "manager".into();
            task["access"] =
                json!({"level":"Member","note":"","status":"Verified","date":"2026-01-01"});
            task["done"] = true.into();
        }
        assert!(valid_plan(&next["onboarding"], "person"));
        assert!(check_change(&next, Some(&prior)).is_ok());
        let mut member = json!({"systemAccess":next["onboarding"]["lists"][1]});
        assert!(valid_systems(&member["systemAccess"]));
        unlink(&mut member, "manager");
        assert_eq!(member["systemAccess"][0]["access"]["status"], "Pending");
        assert!(valid_systems(&member["systemAccess"]));
        next["onboarding"]["lists"][1][0]["access"]["status"] = "Not required".into();
        assert!(!valid_plan(&next["onboarding"], "person"));
        next["onboarding"]["lists"][1][0]["access"]["note"] = "No duties in this system".into();
        assert!(valid_plan(&next["onboarding"], "person"));
    }
    #[test]
    fn require_a_complete_plan_and_explicit_progress() {
        let mut plan = for_hire(&json!({}));
        assert!(valid_plan(&plan, "position"));
        assert!(valid_plan(&plan, "person"));
        assert!(!valid_plan(&plan, "candidate"));
        plan["lists"][0][0]["owner"] = json!("mentor");
        let mut person = json!({"onboarding":plan});
        assert_eq!(owners(&person).next(), Some("mentor"));
        unlink(&mut person, "mentor");
        assert!(owners(&person).next().is_none());
        plan["start"] = json!("2026-01-01");
        plan["stage"] = json!(1);
        assert!(!valid_plan(&plan, "person"));
        for t in plan["lists"][0].as_array_mut().unwrap() {
            t["done"] = json!(true);
        }
        assert!(valid_plan(&plan, "person"));
        assert!(!valid_plan(&plan, "position"));
        plan["stage"] = json!(6);
        assert!(!valid_plan(&plan, "person"));
    }
}
