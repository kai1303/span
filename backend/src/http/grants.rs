use super::{request, tagged, write, Api};
use crate::{
    domain::provisioning::Grant,
    model::{Outcome, Problem, Space},
    store::Store,
    sync::grants,
};
use axum::{
    extract::Request,
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Command {
    version: u64,
    grant: Grant,
    person: String,
    action: Action,
}
#[derive(Clone, Copy, Serialize, Deserialize, PartialEq)]
enum Action {
    Check,
    Grant,
    ReviewRemoval,
    Revoke,
}
#[derive(Clone, Serialize, Deserialize)]
struct Job {
    grant: Grant,
    action: Action,
    at: i64,
    result: String,
    message: String,
}
impl Job {
    fn active(&self) -> bool {
        self.result == "Running" && Utc::now().timestamp_millis() - self.at < 90000
    }
}
async fn persist(store: &Store, stream: &str, v: u64, jobs: &[Job]) -> Outcome<()> {
    store
        .commit_stream(stream, v, &jobs, &Default::default(), &Default::default())
        .await
}
async fn finish(api: Api, stream: String, version: u64, mut jobs: Vec<Job>) -> Outcome<()> {
    let job = &mut jobs[0];
    let result = if api.store.isolated() {
        Err("External access is disabled in isolated workspaces.")
    } else {
        grants::submit(
            &job.grant,
            job.action != Action::Grant,
            job.action == Action::Revoke,
        )
        .await
    };
    match result {
        Ok(state) => job.result = state.into(),
        Err(message) => {
            job.result = "Review".into();
            job.message = message.into();
        }
    }
    let _guard = api.writer.lock().await;
    let (current, _, _) = api.store.stream::<Vec<Job>>(&stream).await?;
    if current == version {
        persist(&api.store, &stream, version, &jobs).await?;
    }
    Ok(())
}
pub(super) async fn execute(api: &Api, id: &str, req: Request) -> Outcome<Response> {
    if req.uri().query().is_some()
        || id.is_empty()
        || id.len() > 100
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    {
        return Err(Problem(404, "Unknown access resource.".into()));
    }
    let command: Option<(String, Command)> = match req.method().as_str() {
        "GET" => None,
        "POST" => Some((
            request::require_revision(req.headers())?,
            serde_json::from_value(request::limited_json(req, 4096).await?)
                .map_err(|_| Problem::invalid("Review the access request."))?,
        )),
        _ => return Err(Problem(405, "Unsupported method.".into())),
    };
    let stream = format!("access/v1/{id}");
    let _guard = api.writer.lock().await;
    let snapshot = api.snapshots.load(&api.store, Space::Personal).await?;
    let person = snapshot
        .data
        .items
        .iter()
        .find(|r| r["kind"] == "person" && r["id"] == id)
        .ok_or(Problem(404, "Team member not found.".into()))?;
    let (version, mut jobs, _) = api.store.stream::<Vec<Job>>(&stream).await?;
    let Some((tag, command)) = command else {
        if let Some(job) = jobs
            .first_mut()
            .filter(|job| job.result == "Running" && !job.active())
        {
            job.result = "Review".into();
            job.message = "The request timed out. Check membership before granting again.".into();
        }
        return Ok(tagged(
            Json(json!({"version":version,"jobs":jobs})).into_response(),
            snapshot.revision,
        ));
    };
    write::check_revision(&tag, snapshot.revision)?;
    if command.version != version
        || person["title"] != command.person
        || jobs.first().is_some_and(Job::active)
    {
        return Err(Problem(
            409,
            "The request changed or is running. Reopen Access.".into(),
        ));
    }
    let check = command.action == Action::Check;
    let removing = matches!(command.action, Action::ReviewRemoval | Action::Revoke);
    command.grant.validate(person, check, removing)?;
    if command.action == Action::Revoke
        && !recent_check(&jobs, &command.grant, Utc::now().timestamp_millis(), true)
    {
        return Err(Problem(
            409,
            "Check the active membership before removing access.".into(),
        ));
    }
    if command.action == Action::Grant
        && !recent_check(&jobs, &command.grant, Utc::now().timestamp_millis(), false)
    {
        return Err(Problem(
            409,
            "Check current membership before granting access.".into(),
        ));
    }
    jobs.insert(
        0,
        Job {
            grant: command.grant,
            action: command.action,
            at: Utc::now().timestamp_millis(),
            result: "Running".into(),
            message: String::new(),
        },
    );
    jobs.truncate(100);
    persist(&api.store, &stream, version, &jobs).await?;
    let worker = api.clone();
    tokio::spawn(async move {
        if finish(worker, stream, version + 1, jobs).await.is_err() {
            eprintln!("Could not record the access result. Check membership before retrying.")
        }
    });
    Ok(tagged(
        (StatusCode::ACCEPTED, Json(json!({"version":version+1}))).into_response(),
        snapshot.revision,
    ))
}

fn recent_check(jobs: &[Job], grant: &Grant, now: i64, removing: bool) -> bool {
    let (action, state) = if removing {
        (Action::ReviewRemoval, "Granted")
    } else {
        (Action::Check, "Absent")
    };
    jobs.iter()
        .find(|j| j.grant.binding == grant.binding)
        .is_some_and(|j| {
            j.action == action
                && j.result == state
                && &j.grant == grant
                && (0..300000).contains(&now.saturating_sub(j.at))
        })
}

#[test]
fn approve_only_a_recent_matching_check_once() {
    let grant:Grant=serde_json::from_value(json!({"system":"GitHub","level":"Member","owner":"manager","binding":{"provider":"GitHub","account":"employee","target":"example/team"}})).unwrap();
    let mut jobs = vec![Job {
        grant: grant.clone(),
        action: Action::Check,
        result: "Absent".into(),
        at: 10,
        message: String::new(),
    }];
    assert!(recent_check(&jobs, &grant, 11, false));
    assert!(!recent_check(&jobs, &grant, 300010, false));
    let mut changed = grant.clone();
    changed.binding.account = "other".into();
    assert!(!recent_check(&jobs, &changed, 11, false));
    jobs.insert(
        0,
        Job {
            grant: grant.clone(),
            action: Action::Grant,
            result: "Review".into(),
            at: 11,
            message: String::new(),
        },
    );
    assert!(!recent_check(&jobs, &grant, 12, false));
}

// A normal profile update must not be able to substitute for the provider's result.
pub(super) async fn check_departure(
    store: &Store,
    prior: &serde_json::Value,
    row: &serde_json::Value,
) -> Outcome<()> {
    let prev = &prior["offboarding"];
    let plan = &row["offboarding"];
    if prev == plan
        && prior["systemAccess"] == row["systemAccess"]
        && prior["onboarding"]["lists"][1] == row["onboarding"]["lists"][1]
    {
        return Ok(());
    }
    let id = prior["id"]
        .as_str()
        .ok_or_else(|| Problem::invalid("Missing person."))?;
    let (_, jobs, _) = store.stream::<Vec<Job>>(&format!("access/v1/{id}")).await?;
    if jobs.first().is_some_and(Job::active) {
        return Err(Problem(
            409,
            "Wait for the membership check to finish.".into(),
        ));
    }
    verify_removals(prior, row, &jobs)
}
fn verify_removals(
    prior: &serde_json::Value,
    row: &serde_json::Value,
    jobs: &[Job],
) -> Outcome<()> {
    let previous = prior["offboarding"]["removals"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    let records = row["offboarding"]["removals"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    if !records.starts_with(previous) {
        return Err(Problem::invalid("Keep the existing removal history."));
    }
    let systems = row
        .get("systemAccess")
        .unwrap_or(&row["onboarding"]["lists"][1]);
    for r in &records[previous.len()..] {
        let Some(task) = systems
            .as_array()
            .and_then(|ts| ts.iter().find(|t| t["title"] == r["system"]))
        else {
            return Err(Problem::invalid("Unknown system."));
        };
        let binding = &task["access"]["binding"];
        if binding["account"].as_str().is_none_or(str::is_empty) {
            continue;
        }
        let checked = jobs
            .iter()
            .find(|j| j.grant.system == r["system"] && json!(j.grant.binding) == *binding)
            .is_some_and(|j| {
                let confirmed = match j.action {
                    Action::Revoke => j.result == "Removed" && r["outcome"] == "Removed",
                    Action::ReviewRemoval => j.result == "Absent" && r["outcome"] == "No access",
                    _ => false,
                };
                confirmed
                    && j.grant.validate(prior, false, true).is_ok()
                    && (0..300000).contains(&Utc::now().timestamp_millis().saturating_sub(j.at))
            });
        if !checked {
            return Err(Problem::invalid(
                "Check this connected system and confirm removal with the provider first.",
            ));
        }
    }
    Ok(())
}
#[test]
fn require_separate_approval_and_matching_removal_confirmation() {
    let grant:Grant=serde_json::from_value(json!({"system":"GitHub","level":"Member","owner":"manager","binding":{"provider":"GitHub","account":"employee","target":"example/team"}})).unwrap();
    let prior = json!({"systemAccess":[{"title":"GitHub","owner":"manager","access":{"level":"Member","status":"Verified","binding":grant.binding}}],"offboarding":{"completed":"","removals":[]}});
    let mut row = prior.clone();
    row["offboarding"]["removals"] = json!([{"system":"GitHub","outcome":"Removed"}]);
    let at = Utc::now().timestamp_millis();
    let mut jobs = vec![Job {
        grant: grant.clone(),
        action: Action::ReviewRemoval,
        at,
        result: "Granted".into(),
        message: String::new(),
    }];
    assert!(recent_check(&jobs, &grant, at, true));
    assert!(!recent_check(&jobs, &grant, at, false));
    assert!(verify_removals(&prior, &row, &jobs).is_err());
    let mut other = grant.clone();
    other.binding.target = "example/different".into();
    assert!(!recent_check(&jobs, &other, at, true));
    jobs.insert(
        0,
        Job {
            grant: grant.clone(),
            action: Action::Revoke,
            at,
            result: "Removed".into(),
            message: String::new(),
        },
    );
    assert!(verify_removals(&prior, &row, &jobs).is_ok());
    assert!(!recent_check(&jobs, &grant, at, true));
    assert!(grant.validate(&row, false, true).is_err());
    assert!(grant.validate(&prior, false, false).is_err());
}
