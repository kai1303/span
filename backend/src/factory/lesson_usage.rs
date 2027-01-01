// Keep attribution separate from the lesson. Reuse must never change the
// original briefing fingerprint or feed later agents other tasks' reports.
use super::{
    agents::Role,
    knowledge::lesson_source,
    knowledge_trace::fingerprint,
    lesson_outcome::Outcome,
    lesson_policy,
    lessons::{observation, repository, Saved},
    Run, Stage,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Usage {
    pub session: String,
    pub ticket: String,
    #[serde(default)]
    recorded_at: i64,
    pub source: String,
    reports: Vec<Report>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outcome: Option<Outcome>,
}

#[derive(Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Report {
    role: Role,
    test_plan: bool,
    attempt: usize,
    action: Option<String>,
}

// Freeze results with a successful approval. Other traces are projected live
// and compacted on eviction. Never overwrite an assessment after reload.
pub(super) fn collect(lessons: &mut [Saved], runs: &[Run], items: &[Value]) {
    if lessons.is_empty() {
        return;
    }
    let tasks: BTreeMap<_, _> = items
        .iter()
        .filter(|r| r["kind"] == "issue")
        .filter_map(|r| Some((r["id"].as_str()?, r)))
        .collect();
    for run in runs.iter().rev() {
        if matches!(run.stage, Stage::Discarded | Stage::Cancelled) {
            continue;
        }
        let cited = run.cited_sources();
        if cited.is_empty() {
            continue;
        }
        let key = repository(&run.path, run.github.as_ref());
        for saved in lessons.iter_mut() {
            let l = &saved.data;
            if saved.repository != key
                || l.ticket == run.task
                || l.session == run.id
                || saved.uses.iter().any(|u| u.session == run.id)
            {
                continue;
            }
            let Some(task) = tasks.get(l.ticket.as_str()) else {
                continue;
            };
            let source = fingerprint(&run.id, &lesson_source(l, task));
            let Some(actions) = cited.get(source.as_str()) else {
                continue;
            };
            let mut reports = Vec::new();
            for (turn, action) in actions {
                let report = Report {
                    role: turn.role,
                    test_plan: turn.test_plan,
                    attempt: turn.attempt,
                    action: observation(action),
                };
                if !reports.contains(&report) {
                    reports.push(report);
                }
            }
            // An older retained run may be projected after a newer one was
            // frozen. Keep newest approvals first across restarts and eviction.
            let recorded_at = run.delivered_at.unwrap_or(run.created);
            let index = saved.uses.partition_point(|u| u.recorded_at > recorded_at);
            saved.uses.insert(
                index,
                Usage {
                    recorded_at,
                    session: run.id.clone(),
                    ticket: run.task.clone(),
                    outcome: Some(Outcome::new(run, &source)),
                    source,
                    reports,
                },
            );
            saved.uses.truncate(128);
        }
    }
}

// The panel joins these only after rebuilding the currently visible source
// and matching the exact fingerprint and action in that briefing.
pub(super) fn for_run<'a>(lessons: &'a [Saved], run: &Run) -> BTreeMap<&'a str, &'a Outcome> {
    let key = repository(&run.path, run.github.as_ref());
    lessons
        .iter()
        .filter(|s| s.repository == key)
        .flat_map(|s| &s.uses)
        .filter(|u| u.session == run.id && u.ticket == run.task)
        .filter_map(|u| Some((u.source.as_str(), u.outcome.as_ref()?)))
        .collect()
}

pub(super) fn project(
    lessons: &[Saved],
    items: &[Value],
    visible: impl Fn(&str) -> bool,
) -> BTreeMap<String, Value> {
    let tasks: BTreeMap<_, _> = items
        .iter()
        .filter_map(|r| Some((r["id"].as_str()?, r)))
        .filter(|(id, _)| visible(id))
        .collect();
    let mut reviews = lesson_policy::saved_reviews(lessons, &tasks);
    let mut result = BTreeMap::new();
    for saved in lessons.iter().filter(|s| !s.uses.is_empty()) {
        let l = &saved.data;
        let Some(task) = tasks.get(l.ticket.as_str()) else {
            continue;
        };
        let current = lesson_source(l, task);
        let uses: Vec<_> = saved
            .uses
            .iter()
            .filter(|u| visible(&u.ticket) && u.source == fingerprint(&u.session, &current))
            .map(|u| json!({"ticket":u.ticket, "session":u.session, "reports":u.reports,"outcome":u.outcome}))
            .collect();
        if !uses.is_empty() {
            let mut details = json!(reviews.remove(&l.session).unwrap_or_default());
            details["uses"] = json!(uses);
            result.insert(l.session.clone(), details);
        }
    }
    result
}
