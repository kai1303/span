// Numeric history survives transcript eviction. Keep source text, file paths,
// credentials and native thread identifiers out of the metrics resource.
use super::{agents::Role, usage, verification::Id, Board, Check, Run, Stage, View};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Timing {
    queue_ms: Option<i64>,
    wait_ms: i64,
    waiting_since: Option<i64>,
    settled: Option<i64>,
}
impl Timing {
    pub(super) fn promoted(created: i64, at: i64) -> Self {
        Self {
            queue_ms: Some(at.saturating_sub(created).max(0)),
            ..Self::default()
        }
    }
    pub(super) fn pause(&mut self, at: i64) {
        self.waiting_since.get_or_insert(at);
    }
    pub(super) fn resume(&mut self, at: i64) {
        if let Some(start) = self.waiting_since.take() {
            self.wait_ms = self.wait_ms.saturating_add(at.saturating_sub(start).max(0));
        }
        self.settled = None;
    }
    pub(super) fn finish(&mut self, at: i64) {
        self.settled = Some(at);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckMetric {
    id: Id,
    elapsed_ms: u64,
    passed: bool,
    #[serde(flatten)]
    execution: super::scheduling::Execution,
}

// Only closed categories leave the worker. Do not include model messages,
// check output, selectors or excerpts from a conversation in these metrics.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Issue {
    Failed(Id),
    Blocked(Id),
    Timeout(Id),
    Cancelled(Id),
    Input,
    Startup,
    Remote,
    BrowserPlan,
    Interrupted,
}

fn issue(run: &Run, index: usize) -> Option<Issue> {
    let turn = &run.turns[index];
    if turn.elapsed_ms.is_none() {
        return None;
    }
    if run.review_block == Some(index)
        || turn.activity.iter().any(|event| {
            event["tool"]["name"] == "request_human_input" && event["tool"]["outcome"] == "success"
        })
    {
        return Some(Issue::Input);
    }
    if let Some(e) = turn
        .evidence
        .as_ref()
        .filter(|_| turn.role == Role::Testing && !turn.discussion && !turn.test_plan)
    {
        for check in &e.results {
            if check.tree != e.tree
                || check.generation != e.generation
                || !e.plan.iter().any(|p| p.id == check.id && p.required)
            {
                continue;
            }
            return Some(match check.status.as_str() {
                "failed" => Issue::Failed(check.id),
                "blocked" => Issue::Blocked(check.id),
                "timeout" => Issue::Timeout(check.id),
                "cancelled" => Issue::Cancelled(check.id),
                _ => continue,
            });
        }
    }
    match turn.output.as_str() {
        super::remote::FAILED => Some(Issue::Remote),
        super::browser::INVALID => Some(Issue::BrowserPlan),
        "Codex could not start the session. Check your CLI version and sign-in." => {
            Some(Issue::Startup)
        }
        "Conversation interrupted. The checked patch is unchanged." => Some(Issue::Interrupted),
        _ => None,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Visit {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    routing_reason: Option<super::routing::Fallback>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    issue: Option<Issue>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    follow_up: bool,
    role: Role,
    attempt: usize,
    started: Option<i64>,
    elapsed_ms: Option<i64>,
    automated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    implementation_visit: Option<usize>,
    discussion: bool,
    test_plan: bool,
    passed: Option<bool>,
    recording: Option<bool>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    checks: Vec<CheckMetric>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    intake_steps_avoided: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Snapshot {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    factory_profile: Option<super::profiles::Applied>,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    stage_models: super::profiles::StageModels,

    id: String,
    repository: String,
    label: String,
    created: i64,
    stage: Stage,
    check: Option<Check>,
    spec_kit: Option<bool>,
    delivered_at: Option<i64>,
    pr: Option<u64>,
    timing: Option<Timing>,
    repairs: Vec<Stage>,
    turns: Vec<Visit>,
    usage: Vec<usage::Usage>,
}

impl From<&Run> for Snapshot {
    fn from(run: &Run) -> Self {
        let repo = run.github.as_deref().unwrap_or(&run.path);
        let turns = run
            .turns
            .iter()
            .enumerate()
            .map(|(index, t)| {
                let evidence = t.evidence.as_ref();
                let required = evidence
                    .is_some_and(|e| e.plan.iter().any(|p| p.id == Id::Browser && p.required));
                let result = |id| {
                    evidence.and_then(|e| {
                        e.results.iter().find(|r| {
                            r.id == id && r.tree == e.tree && r.generation == e.generation
                        })
                    })
                };
                let failed =
                    evidence.is_some_and(|e| e.results.iter().any(|r| r.status == "failed"));
                let verdict = if t.test_plan
                    || t.discussion
                    || t.elapsed_ms.is_none()
                    || !matches!(t.role, Role::Review | Role::Testing)
                {
                    None
                } else if t.passed_generation.is_some() || t.checked {
                    Some(true)
                } else if failed
                    || run.repairs.get(t.attempt).is_some_and(|a| {
                        matches!(
                            (a.from, t.role),
                            (Stage::Checking, Role::Testing) | (Stage::Verifying, Role::Review)
                        )
                    })
                {
                    Some(false)
                } else {
                    None
                };
                let suite = run.check != Check::Patch
                    && (run.check != Check::Auto
                        || evidence.is_some_and(|e| {
                            e.plan.iter().any(|p| {
                                p.required
                                    && matches!(
                                        p.id,
                                        Id::Node
                                            | Id::Npm
                                            | Id::Cargo
                                            | Id::Backend
                                            | Id::Design
                                            | Id::Browser
                                    )
                            })
                        }));
                let recording = if t.elapsed_ms.is_none()
                    || t.discussion
                    || t.test_plan
                    || t.role != Role::Testing
                {
                    None
                } else if required {
                    Some(result(Id::Browser).is_some_and(|r| r.status == "passed"))
                } else if t.recording_required {
                    Some(t.activity.iter().any(|a| {
                        a["tool"]["name"] == "run_playwright"
                            && a["tool"]["status"] == "completed"
                            && a["tool"]["outcome"] == "success"
                    }))
                } else {
                    None
                };
                Visit {
                    routing_reason: t.routing_reason,
                    issue: issue(run, index),
                    follow_up: t.user_message,
                    role: t.role,
                    attempt: t.attempt,
                    started: Some(t.started),
                    elapsed_ms: t.elapsed_ms,
                    automated: t.automated,
                    implementation_visit: t.implementation_visit,
                    discussion: t.discussion,
                    test_plan: t.test_plan,
                    passed: if t.role == Role::Testing && !suite {
                        None
                    } else {
                        verdict
                    },
                    recording,
                    intake_steps_avoided: t.intake_steps_avoided.filter(|_| {
                        t.role == Role::Intake && t.elapsed_ms.is_some() && !t.discussion
                    }),
                    checks: evidence
                        .filter(|_| t.role == Role::Testing && !t.discussion && !t.test_plan)
                        .map(|e| {
                            e.results
                                .iter()
                                .filter_map(|r| {
                                    if r.tree != e.tree
                                        || r.generation != e.generation
                                        || !matches!(
                                            r.status.as_str(),
                                            "passed"
                                                | "failed"
                                                | "blocked"
                                                | "timeout"
                                                | "cancelled"
                                        )
                                        || matches!(
                                            r.id,
                                            Id::Git | Id::Integrity | Id::Browser | Id::Latency
                                        )
                                    {
                                        return None;
                                    }
                                    let execution = r.execution.clone()?;
                                    if let Some(source) = execution.covered_by {
                                        if !super::scheduling::valid_source(r.id, source)
                                            || r.status != "passed"
                                            || !result(source).is_some_and(|src| {
                                                src.status == "passed" && src.execution.is_some()
                                            })
                                        {
                                            return None;
                                        }
                                    }
                                    Some(CheckMetric {
                                        id: r.id,
                                        elapsed_ms: r.elapsed_ms,
                                        passed: r.status == "passed",
                                        execution,
                                    })
                                })
                                .collect()
                        })
                        .unwrap_or_default(),
                }
            })
            .collect();
        Self {
            factory_profile: run.factory_profile.clone(),
            stage_models: run.profiles.iter().map(|(k, v)| (*k, v.into())).collect(),
            id: run.id.clone(),
            repository: super::routing::repository(repo),
            label: run.github.clone().unwrap_or_else(|| {
                repo.rsplit('/')
                    .next()
                    .unwrap_or("")
                    .chars()
                    .take(96)
                    .collect()
            }),
            created: run.created,
            stage: run.stage,
            check: Some(run.check),
            spec_kit: Some(run.spec_kit.is_some()),
            delivered_at: run.delivered_at,
            pr: run.pull_request,
            timing: run.timing.clone(),
            repairs: run.repairs.iter().map(|r| r.from).collect(),
            turns,
            usage: run.usage.metrics(),
        }
    }
}

const RETENTION: i64 = 180 * 86_400_000;

pub(super) struct IdleMetrics {
    revision: (String, u64),
    expires: i64,
    data: serde_json::Value,
}

impl IdleMetrics {
    fn current(&self, revision: &(String, u64), now: i64) -> bool {
        self.revision == *revision && now < self.expires
    }
}

impl super::Factory {
    pub(crate) async fn read_metrics(
        &self,
        store: &super::Store,
    ) -> super::Outcome<serde_json::Value> {
        let mut live = self.0.lock().await;
        // A worker can update a turn without committing a revision. Never
        // cache those overlays or the synthetic durations from crash recovery.
        if !live.jobs.is_empty() {
            live.metrics = None;
            let mut view = super::load(store).await?;
            live.recover(&mut view.board);
            live.overlay(&mut view.board);
            return Ok(view.metrics());
        }
        let revision = store.head_revision(super::STREAM).await?;
        let now = chrono::Utc::now().timestamp_millis();
        if let Some(cached) = live.metrics.as_ref().filter(|m| m.current(&revision, now)) {
            return Ok(cached.data.clone());
        }
        let mut view = super::load(store).await?;
        let stable =
            view.version == revision.1
                && view.board.runs.iter().all(|run| {
                    !run.stage.active() && run.turns.iter().all(|t| t.elapsed_ms.is_some())
                });
        live.recover(&mut view.board);
        let data = view.metrics();
        live.metrics = stable.then(|| IdleMetrics {
            revision,
            expires: view
                .board
                .metric_history
                .iter()
                .map(|s| s.created.saturating_add(RETENTION).saturating_add(1))
                .filter(|expires| *expires > now)
                .min()
                .unwrap_or(i64::MAX),
            data: data.clone(),
        });
        Ok(data)
    }
}

impl Board {
    pub(super) fn archive_metrics(&mut self, run: &Run) {
        let cutoff = chrono::Utc::now().timestamp_millis() - RETENTION;
        self.metric_history
            .retain(|s| s.created >= cutoff && s.id != run.id);
        if run.stage != Stage::Discarded && run.created >= cutoff {
            self.metric_history.push(Snapshot::from(run));
        }
    }
}
impl View {
    pub(crate) fn metrics(&self) -> serde_json::Value {
        let cutoff = chrono::Utc::now().timestamp_millis() - RETENTION;
        let mut rows: Vec<_> = self
            .board
            .runs
            .iter()
            .filter(|r| r.stage != Stage::Discarded)
            .map(Snapshot::from)
            .collect();
        rows.extend(
            self.board
                .metric_history
                .iter()
                .filter(|s| s.created >= cutoff)
                .cloned(),
        );
        serde_json::json!({"version":self.version,"sessions":rows})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn idle_metrics_require_same_database_revision_and_retention_window() {
        let cached = IdleMetrics {
            revision: ("a".into(), 5),
            expires: 100,
            data: serde_json::Value::Null,
        };
        assert!(cached.current(&("a".into(), 5), 99));
        assert!(!cached.current(&("b".into(), 5), 99));
        assert!(!cached.current(&("a".into(), 6), 99));
        assert!(!cached.current(&("a".into(), 5), 100));
    }
    #[test]
    fn issues_require_candidate_evidence_and_never_export_details() {
        use super::super::{tests::run, verification::Signals};
        let mut r = run("/private".into());
        r.base = "base".into();
        r.tree = "candidate".into();
        r.check = Check::Auto;
        let signals = Signals::default();
        r.pin(&signals).unwrap();
        r.begin(Role::Testing, "secret-prompt");
        r.begin_checks(signals.plan(&["form.tsx".into()], &[]))
            .unwrap();
        r.finish_turn("private-log");
        let field = |r: &Run| serde_json::to_value(Snapshot::from(r)).unwrap()["turns"][0].clone();
        let e = r.turns[0].evidence.as_mut().unwrap();
        let index = e
            .results
            .iter()
            .position(|item| item.id == Id::Browser)
            .unwrap();
        e.results[index].status = "blocked".into();
        e.results[index].detail = "private-detail".into();
        assert_eq!(field(&r)["issue"]["blocked"], "browser");
        assert!(!field(&r).to_string().contains("private"));
        r.turns[0].evidence.as_mut().unwrap().results[index].generation += 1;
        assert!(field(&r)["issue"].is_null());
        r.review_block = Some(0);
        assert_eq!(field(&r)["issue"], "input");
    }

    #[test]
    fn check_metrics_require_matching_evidence_and_exclude_runner_text() {
        use super::super::{scheduling::Execution, tests::run, verification::Signals};
        let mut row = run("fixture".into());
        row.begin(Role::Intake, "private");
        row.turns[0].intake_steps_avoided = Some(3);
        row.finish_turn("ready");
        row.tree = "tree".into();
        row.base = "base".into();
        let signals = Signals::default();
        row.pin(&signals).unwrap();
        row.begin(Role::Testing, "test");
        row.begin_checks(signals.plan(&[], &[])).unwrap();
        let results = &mut row.turns[1].evidence.as_mut().unwrap().results;
        for r in results
            .iter_mut()
            .filter(|r| matches!(r.id, Id::Build | Id::Typecheck | Id::Npm))
        {
            r.status = "passed".into();
            r.detail = "private-log".into();
            r.execution = Some(Execution {
                covered_by: (r.id == Id::Typecheck).then_some(Id::Build),
                ..Default::default()
            });
            if r.id == Id::Npm {
                r.generation += 1;
            }
        }
        let data = serde_json::to_value(Snapshot::from(&row)).unwrap();
        assert_eq!(data["turns"][0]["intakeStepsAvoided"], 3);
        assert_eq!(data["turns"][1]["checks"].as_array().unwrap().len(), 2);
        assert_eq!(data["turns"][1]["checks"][0]["coveredBy"], "build");
        assert!(!data.to_string().contains("private"));
    }
    #[test]
    fn only_checked_suites_and_reviews_receive_a_passing_verdict() {
        let mut run = super::super::tests::run("example".into());
        run.check = Check::Node;
        run.begin(Role::Testing, "check");
        run.finish_turn("looks good");
        assert_eq!(Snapshot::from(&run).turns[0].passed, None);
        run.stamp();
        assert_eq!(Snapshot::from(&run).turns[0].passed, Some(true));
        run.check = Check::Patch;
        assert_eq!(Snapshot::from(&run).turns[0].passed, None);
        run.begin(Role::Review, "review");
        run.finish_turn("looks good");
        assert_eq!(Snapshot::from(&run).turns[1].passed, None);
        run.stamp();
        assert_eq!(Snapshot::from(&run).turns[1].passed, Some(true));
        run.turns[1].discussion = true;
        assert_eq!(Snapshot::from(&run).turns[1].passed, None);
    }

    #[test]
    fn eviction_keeps_private_numeric_history_and_wait_intervals() {
        let mut row = super::super::tests::run("/private/hidden/example".into());
        row.created = chrono::Utc::now().timestamp_millis();
        row.stage = Stage::Approved;
        let mut timing = Timing::promoted(40, 65);
        assert_eq!(Timing::promoted(65, 40).queue_ms, Some(0));
        timing.pause(1);
        timing.pause(6);
        timing.resume(11);
        timing.resume(21);
        timing.pause(32);
        timing.resume(40);
        row.timing = Some(timing);
        row.begin(Role::Coding, "private-prompt");
        row.finish_turn("private-text");
        let mut board = Board::default();
        board.archive_metrics(&row);
        board.archive_metrics(&row);
        assert!(!serde_json::to_string(&board).unwrap().contains(&row.id));
        let stored = serde_json::to_value(super::super::knowledge_trace::storage(&board)).unwrap();
        let board = serde_json::from_value::<super::super::knowledge_trace::Stored>(stored)
            .unwrap()
            .restore();
        let view = View {
            version: 1,
            board,
            available: vec![],
        };
        let data = view.metrics();
        assert_eq!(data["sessions"].as_array().unwrap().len(), 1);
        assert_eq!(data["sessions"][0]["timing"]["waitMs"], 18);
        let saved = &data["sessions"][0];
        assert_eq!(saved["timing"]["queueMs"], 25);
        assert_eq!(saved["turns"][0]["started"], row.turns[0].started);
        assert!(saved["check"].is_string());
        assert!(saved["specKit"].is_boolean());
        let mut legacy = saved.clone();
        legacy.as_object_mut().unwrap().remove("check");
        legacy.as_object_mut().unwrap().remove("specKit");
        legacy["timing"].as_object_mut().unwrap().remove("queueMs");
        legacy["turns"][0]
            .as_object_mut()
            .unwrap()
            .remove("started");
        let legacy: Snapshot = serde_json::from_value(legacy).unwrap();
        assert_eq!(legacy.timing.unwrap().queue_ms, None);
        assert_eq!(legacy.turns[0].started, None);
        assert!(!data.to_string().contains("private"));
    }
}
