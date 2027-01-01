mod agents;
mod autonomous;
mod browser;
mod budget;
mod checkout;
mod checks;
mod claude_review;
mod coding;
mod coding_reads;
mod coding_start;
mod dispatch;
mod edit;
mod edit_probe;
pub(crate) mod effort;
mod followup;
mod git;
mod publication;
pub use publication::Target;
mod implementation;
mod intake;
mod intake_acceptance;
mod intake_discovery;
mod intake_map;
pub(crate) use git::{git as git_command, github_origin, inspect as inspect_repository};
mod knowledge;
mod knowledge_trace;
mod lesson_outcome;
mod lesson_policy;
mod lesson_usage;
mod lessons;
mod metrics;
mod native;
mod preview;
pub(crate) mod profiles;
mod prompts;
mod provision;
mod queue;
pub(crate) use agents::Update as AgentUpdate;
pub use queue::Limit;
pub(crate) mod remote;
pub(crate) mod remote_bench;
mod remote_git;
mod remote_limits;
pub(crate) mod remote_session;
mod remote_wire;
mod repair;
mod repositories;
mod review;
mod routing;
mod scheduling;
mod signals;
mod spec_kit;
mod threads;
pub(crate) mod tools;
mod transcript;
pub(crate) mod usage;
mod verification;
mod worker;

use crate::{
    model::{Outcome, Problem, Workspace},
    store::{Role, Store},
    sync::github::Source,
};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::Arc};
use tokio::sync::{watch, Mutex};
use uuid::Uuid;

const STREAM: &str = "factory/local-v1";
const REPOSITORY_LIMIT: usize = 32;
const INTERRUPTED_DISCUSSION: &str = "Conversation interrupted. The checked patch is unchanged.";

// The role's existing services and writer are shared by HTTP, restart and
// worker completions. Always take the workspace writer before the Factory lock.
#[derive(Clone)]
pub struct Runtime {
    pub store: Store,
    pub snapshots: Arc<crate::store::Snapshots>,
    pub writer: Arc<Mutex<()>>,
    pub ai: crate::sync::ai::Service,
    pub github: crate::sync::github::Service,
}

#[derive(Clone, Default)]
pub struct Factories {
    manager: Factory,
    contributor: Factory,
}
impl Factories {
    pub fn get(&self, role: Role) -> Factory {
        match role {
            Role::Manager => self.manager.clone(),
            Role::Contributor => self.contributor.clone(),
        }
    }
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Check {
    Patch,
    Node,
    Npm,
    Auto,
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Stage {
    Planning,
    SpecReview,
    Preparing,
    Coding,
    Checking,
    Verifying,
    Review,
    Failed,
    Cancelled,
    Approving,
    Approved,
    Discarded,
}
impl Stage {
    fn active(self) -> bool {
        matches!(
            self,
            Self::Planning
                | Self::Verifying
                | Self::Preparing
                | Self::Coding
                | Self::Checking
                | Self::Approving
        )
    }
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    factory_profile: Option<profiles::Applied>,

    // Absent for pre-v36 jobs. Their tools and threads are already bound.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    shared_implementation: bool,
    // Only new threads have the in-turn verification tool in their catalog.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    continuous_implementation: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    timing: Option<metrics::Timing>,
    id: String,
    // Span chat id only. The App Server thread is resolved privately per workspace.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    triage_chat: Option<String>,
    task: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    github: Option<String>,
    title: String,
    // Direct runs have no Spec Kit dossier. Pin their original scope across follow-ups.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    direct_description: Option<String>,
    #[serde(default, skip_serializing_if = "std::collections::BTreeSet::is_empty")]
    protected_paths: std::collections::BTreeSet<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    repair_paused: bool,
    // Index into the append-only, sanitized transcript, not a copy of model output.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    review_block: Option<usize>,
    path: String,
    created: i64,
    check: Check,
    stage: Stage,
    base: String,
    tree: String,
    patch: String,
    summary: String,
    checks: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    verification: Option<verification::Verification>,
    events: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    turns: Vec<transcript::Turn>,
    #[serde(default, skip_serializing_if = "usage::Ledger::empty")]
    usage: usage::Ledger,
    #[serde(default, skip_serializing_if = "agents::Profiles::is_empty")]
    profiles: agents::Profiles,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    repairs: Vec<repair::Attempt>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    stopped_at: Option<Stage>,
    error: String,
    branch: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    base_branch: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    feature_head: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    worker_key: Option<String>,
    // Stored only in the private ClickHouse envelope, never sent to agents or clients.
    #[serde(skip)]
    remote_job: Option<remote::Lease>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pull_request: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    commit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    delivered_at: Option<i64>,
    // Rebuild at each job boundary. Never retain the workspace briefing in Factory history.
    #[serde(skip)]
    knowledge: Option<serde_json::Value>,
    // Private retry input. Never serialized in the board, chat or Metrics.
    #[serde(skip)]
    recording_plan: Option<browser::Replay>,
    #[serde(skip)]
    reads: Vec<knowledge_trace::Read>,
    #[serde(skip)]
    observation: Option<String>,
    #[serde(skip)]
    assessments: std::collections::BTreeMap<String, lesson_outcome::Assessment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    spec_kit: Option<spec_kit::Dossier>,
}
impl Run {
    fn pending_review(&self) -> bool {
        matches!(self.stage, Stage::Review | Stage::SpecReview) || self.awaiting_input()
    }

    // A failed build may need a source correction. Keep this limited to
    // an explicit follow-up on the latest candidate, never a status change.
    fn blocked_candidate(&self) -> bool {
        self.stage == Stage::Failed
            && self.stopped_at == Some(Stage::Checking)
            && self.check == Check::Auto
            && self
                .turns
                .iter()
                .rev()
                .find(|t| t.role == agents::Role::Testing && !t.discussion && !t.test_plan)
                .and_then(|t| t.evidence.as_ref())
                .is_some_and(|e| {
                    e.tree == self.tree
                        && self
                            .verification
                            .as_ref()
                            .is_some_and(|v| v.generation == e.generation)
                        && e.results.iter().any(|r| {
                            r.tree == e.tree
                                && r.generation == e.generation
                                && match r.id {
                                    verification::Id::Integrity => r.status == "blocked",
                                    verification::Id::Backend
                                    | verification::Id::Cargo
                                    | verification::Id::Build
                                    | verification::Id::Typecheck => matches!(
                                        r.status.as_str(),
                                        "blocked" | "failed" | "timeout"
                                    ),
                                    _ => false,
                                }
                        })
                })
    }

    // Before v35, an agent startup failure could clear the automated
    // flag before a thread existed. Only retry the latest pinned recording.
    fn interrupted_recording(&self, t: &transcript::Turn) -> bool {
        self.check == Check::Auto
            && self.stage == Stage::Failed
            && self.stopped_at == Some(Stage::Checking)
            && t.recording_required
            && !t.discussion
            && !t.test_plan
            && t.evidence.as_ref().is_some_and(|e| {
                e.tree == self.tree
                    && self
                        .verification
                        .as_ref()
                        .is_some_and(|v| v.generation == e.generation)
                    && e.results.iter().any(|r| {
                        r.id == verification::Id::Browser
                            && r.tree == e.tree
                            && r.generation == e.generation
                            && r.status == "blocked"
                    })
            })
    }

    fn can_continue(&self, role: agents::Role, attempt: usize) -> bool {
        if self.repairs.len() != attempt
            || (self.thread_id(role, attempt).is_none()
                && !(role == agents::Role::Testing
                    && self
                        .turns
                        .iter()
                        .rev()
                        .find(|t| {
                            t.role == role && t.attempt == attempt && !t.discussion && !t.test_plan
                        })
                        .is_some_and(|t| t.automated || self.interrupted_recording(t))))
            || self.patch.is_empty()
            || self.tree.is_empty()
        {
            return false;
        }
        if self.review_block.is_some() {
            return role == agents::Role::Coding && self.awaiting_input();
        }
        match role {
            agents::Role::Coding => {
                (self.stage == Stage::Review && !self.checks.is_empty())
                    || (self.stage == Stage::Failed && self.repair_paused)
                    || self.blocked_candidate()
            }
            agents::Role::Testing => {
                self.stage == Stage::Review
                    || (self.stage == Stage::Failed && self.stopped_at == Some(Stage::Checking))
            }
            _ => false,
        }
    }

    fn can_approve(&self) -> bool {
        self.stage == Stage::Review && self.approval_evidence()
    }

    fn approval_evidence(&self) -> bool {
        self.review_block.is_none()
            && !self.repair_paused
            && !self.patch.is_empty()
            && !self.tree.is_empty()
            && !self.checks.is_empty()
            && self.verified()
            && self
                .spec_kit
                .as_ref()
                .is_none_or(|k| k.approved.is_some() && !k.review.trim().is_empty())
    }

    fn event(&mut self, text: &str) {
        let text: String = text.chars().take(280).collect();
        if self.events.last() != Some(&text) {
            if self.events.len() >= 40 {
                self.events.remove(0);
            }
            self.events.push(text)
        }
    }
}

#[derive(Default, Clone, Serialize, Deserialize)]
struct Board {
    #[serde(default, rename = "factoryProfiles")]
    factory_profiles: profiles::Settings,
    #[serde(skip)]
    metric_history: Vec<metrics::Snapshot>,
    #[serde(skip)]
    lessons: Vec<lessons::Saved>,
    repositories: Vec<String>,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    origins: std::collections::BTreeMap<String, String>,
    #[serde(default, rename = "runLimit")]
    run_limit: Limit,
    #[serde(default)]
    queue: std::collections::VecDeque<queue::Waiting>,
    runs: Vec<Run>,
    #[serde(default)]
    profiles: agents::Profiles,
}
#[derive(Serialize)]
pub struct View {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub available: Vec<String>,
    version: u64,
    #[serde(flatten)]
    board: Board,
}

struct Active {
    cancel: watch::Sender<bool>,
    changes: watch::Sender<Option<Run>>,
}
#[derive(Default, Clone)]
pub struct Factory(Arc<Mutex<Live>>);

#[derive(Default)]
struct Live {
    jobs: BTreeMap<String, Active>,
    metrics: Option<metrics::IdleMetrics>,
}

impl Live {
    fn check(&self, board: &Board, action: &Action) -> Outcome<()> {
        let task = match action {
            Action::Settings(_) | Action::Register(..) | Action::Remove(_) => {
                return if self.jobs.is_empty() {
                    Ok(())
                } else {
                    Err(Problem(409, "Wait for active runs to finish first.".into()))
                };
            }
            Action::Cancel(_) | Action::CancelWaiting(_) | Action::Limit(_) => return Ok(()),
            Action::Start(create, _) => &create.task,
            Action::Continue(id, _)
            | Action::RetryReview(id, _, _)
            | Action::Approve(id, _)
            | Action::Specification(id, _, _)
            | Action::Discard(id) => {
                if self.jobs.contains_key(id) {
                    return Err(Problem(409, "This run is already active.".into()));
                }
                if matches!(action, Action::Discard(_)) {
                    return Ok(());
                }
                let row = board
                    .runs
                    .iter()
                    .find(|r| &r.id == id)
                    .ok_or_else(missing)?;
                &row.task
            }
        };
        if board
            .runs
            .iter()
            .any(|r| &r.task == task && self.jobs.contains_key(&r.id))
        {
            return Err(Problem(409, "This task already has an active run.".into()));
        }
        if board.queue.iter().any(|q| &q.task == task) {
            return Err(Problem(409, "This task is already queued.".into()));
        }
        // Resuming a review doesn't require a history row. Allow it to
        // unblock a queue held up solely by protected history.
        if !matches!(action, Action::Start(..))
            && (self.jobs.len() >= usize::from(board.run_limit) || self.can_fill(board))
        {
            return Err(Problem(409, "Wait for a free run slot.".into()));
        }
        Ok(())
    }

    fn start(&mut self, run: &Run) -> (watch::Receiver<bool>, watch::Sender<Option<Run>>) {
        let (cancel, rx) = watch::channel(false);
        let (changes, _) = watch::channel(Some(run.clone()));
        self.jobs.insert(
            run.id.clone(),
            Active {
                cancel,
                changes: changes.clone(),
            },
        );
        (rx, changes)
    }

    fn cancel(&self, id: &str) -> Outcome<()> {
        let active = self.jobs.get(id).ok_or_else(missing)?;
        if active
            .changes
            .borrow()
            .as_ref()
            .is_some_and(|r| r.stage == Stage::Approving)
        {
            return Err(Problem(409, "Branch creation has already started.".into()));
        }
        active.cancel.send_replace(true);
        Ok(())
    }

    fn finish(&mut self, id: &str) {
        if let Some(active) = self.jobs.remove(id) {
            active.changes.send_replace(None);
        }
    }

    fn eviction(&self, board: &Board) -> Outcome<usize> {
        board
            .runs
            .iter()
            .rposition(|r| {
                !self.jobs.contains_key(&r.id) && !r.stage.active() && !r.pending_review()
            })
            .ok_or_else(|| Problem(409, "Review pending runs first.".into()))
    }

    // Only responses get transient worker state. Persisting a sibling's partial
    // patch or discussion would corrupt the restart checkpoint.
    fn overlay(&self, board: &mut Board) {
        // Triage addresses repositories by (version, position). Show each live
        // path on its run, but publish registrations only with a versioned save.
        for (id, active) in &self.jobs {
            if let Some(live) = active.changes.borrow().as_ref() {
                if let Some(row) = board.runs.iter_mut().find(|r| &r.id == id) {
                    live.usage.merge_discussions(&row.usage);
                    *row = live.clone();
                }
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Registration {
    pub path: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Create {
    #[serde(default, rename = "factoryProfile")]
    factory_profile: Option<profiles::Name>,
    #[serde(default, rename = "intakeSelection")]
    intake_selection: Option<effort::Selection>,
    #[serde(default, rename = "triageChat")]
    triage_chat: Option<String>,
    pub path: String,
    task: String,
    check: Check,
    #[serde(default, rename = "specKit")]
    spec_kit: bool,
    #[serde(default, rename = "designAgreed")]
    design_agreed: bool,
    #[serde(default)]
    intake: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Continuation {
    role: Option<agents::Role>,
    attempt: usize,
    question: String,
    model: Option<String>,
    effort: Option<String>,
}

pub enum Action {
    RetryReview(String, String, usize),
    Continue(String, Continuation),
    Settings(agents::Update),
    Register(String, Option<String>),
    Remove(String),
    Start(Create, Option<Source>),
    Specification(String, spec_kit::SpecDecision, Option<effort::Selection>),
    Approve(String, Option<(Target, Source)>),
    Discard(String),
    Cancel(String),
    CancelWaiting(String),
    Limit(Limit),
}

impl Factory {
    pub async fn events(&self, id: &str) -> Outcome<watch::Receiver<Option<Run>>> {
        let guard = self.0.lock().await;
        Ok(guard.jobs.get(id).ok_or_else(missing)?.changes.subscribe())
    }

    pub async fn read(&self, store: &Store) -> Outcome<View> {
        let guard = self.0.lock().await;
        let mut view = load(store).await?;
        guard.recover(&mut view.board);
        guard.overlay(&mut view.board);
        Ok(view)
    }

    pub async fn change(
        &self,
        runtime: &Runtime,
        version: u64,
        action: Action,
        workspace: &Workspace,
    ) -> Outcome<View> {
        let store = &runtime.store;
        let mut guard = self.0.lock().await;
        let mut view = load(store).await?;
        if version != view.version {
            return Err(Problem(
                412,
                "Factory changed. Refresh before retrying.".into(),
            ));
        }
        let board = &mut view.board;
        guard.recover(board);
        guard.check(board, &action)?;
        if let Action::Cancel(id) = action {
            if let Some(job) = board
                .runs
                .iter_mut()
                .find(|r| r.id == id)
                .and_then(|r| r.remote_job.as_mut())
            {
                job.stopping = true;
                save(store, &mut view).await?;
                guard.cancel(&id)?;
                guard.overlay(&mut view.board);
                return Ok(view);
            }
            guard.cancel(&id)?;
            guard.overlay(board);
            return Ok(view);
        }
        let mut job = None;
        let mut archive = Default::default();
        let mut cleanup = None;
        let mut publisher = None;
        match action {
            Action::Limit(limit) => board.run_limit = limit,
            Action::CancelWaiting(id) => board.cancel_waiting(&id)?,
            Action::Settings(update) => update.save(board)?,
            Action::Register(path, github) => {
                if board.repositories.contains(&path) {
                    return Err(Problem(409, "Repository already registered.".into()));
                }
                if !board.room_for(runtime.store.role, &path) {
                    return Err(Problem::invalid("Up to 32 repositories are supported."));
                }
                if let Some(slug) = github {
                    board.origins.insert(path.clone(), slug);
                }
                board.repositories.push(path);
            }
            Action::Remove(path) => {
                if board
                    .runs
                    .iter()
                    .any(|r| r.path == path && r.pending_review())
                {
                    return Err(Problem(
                        409,
                        "Review or discard pending changes first.".into(),
                    ));
                }
                let index = board
                    .repositories
                    .iter()
                    .position(|p| p == &path)
                    .ok_or_else(missing)?;
                board.repositories.remove(index);
                board.origins.remove(&path);
                board.factory_profiles.repositories.remove(&path);
            }
            Action::Start(create, source) => {
                // A sibling can select a verified checkout before its first job completes.
                if source.is_none() && !board.repositories.contains(&create.path) {
                    for (id, active) in &guard.jobs {
                        if board
                            .runs
                            .iter()
                            .any(|r| &r.id == id && r.path.starts_with("github:"))
                        {
                            if let Some(live) = active.changes.borrow().as_ref() {
                                if live.path == create.path {
                                    board.register_checkout(live);
                                }
                            }
                        }
                    }
                }
                board.enqueue(create, source, workspace)?;
            }
            Action::RetryReview(id, tree, attempt) => {
                let run = board
                    .runs
                    .iter_mut()
                    .find(|r| r.id == id)
                    .ok_or_else(missing)?;
                if !run.retry_review(&tree, attempt) {
                    return Err(Problem(
                        409,
                        "Review cannot reuse these checks. Reopen the latest run.".into(),
                    ));
                }
                job = Some((
                    run.clone(),
                    Some(serde_json::json!({"phase":"retry_review"})),
                ));
            }
            Action::Continue(id, message) => {
                let run = board
                    .runs
                    .iter_mut()
                    .find(|r| r.id == id)
                    .ok_or_else(missing)?;
                let question = message.question.trim();
                if question.is_empty() || question.chars().count() > 12000 {
                    return Err(Problem::invalid("Enter a message up to 12,000 characters."));
                }
                use agents::Role;
                let role = message.role.unwrap_or(Role::Coding);
                if !run.can_continue(role, message.attempt) {
                    return Err(Problem(
                        409,
                        "Open the latest checked Coding or Testing session.".into(),
                    ));
                }
                if !run.implementation(role)
                    && (message.model.is_some() || message.effort.is_some())
                {
                    run.profiles
                        .entry(role)
                        .or_default()
                        .select(message.model, message.effort)?;
                }
                if role == Role::Coding && run.blocked_candidate() {
                    // Use the manual repair path. Unchanged or failed edits
                    // remain blocked until new checks and Review pass.
                    run.repair_paused = true;
                }
                run.begin(role, question);
                let turn = run.turns.last_mut().unwrap();
                turn.discussion = true;
                turn.user_message = true;
                let phase = if role == Role::Testing {
                    "retest"
                } else {
                    "continue"
                };
                job = Some((
                    run.clone(),
                    Some(serde_json::json!({"phase":phase,"question":question})),
                ));
            }
            Action::Specification(id, decision, selection) => {
                let run = board
                    .runs
                    .iter_mut()
                    .find(|r| r.id == id)
                    .ok_or_else(missing)?;
                let current = ticket(workspace, &run.task)?;
                let prompt = spec_kit::decide(run, decision, &current)?;
                if let Some(selection) = selection {
                    selection.apply(&mut run.profiles)?;
                }
                job = Some((run.clone(), Some(prompt)));
            }
            Action::Approve(id, publication) => {
                let r = board
                    .runs
                    .iter_mut()
                    .find(|r| r.id == id)
                    .ok_or_else(missing)?;
                if r.check == Check::Auto && r.stage == Stage::Review && !r.verified() {
                    return Err(Problem(409, verification::STALE.into()));
                }
                if !r.can_approve() {
                    return Err(Problem(409, "Only checked changes can be approved.".into()));
                }
                if let Some((target, source)) = publication {
                    if store.isolated()
                        || source.role != store.role
                        || source.slug != target.github
                        || !target.matches(r)
                    {
                        return Err(Problem(
                            409,
                            "The PR destination or checked commit changed. Refresh Review.".into(),
                        ));
                    }
                    publisher = Some(source);
                }
                r.stage = Stage::Approving;
                r.error.clear();
                job = Some((r.clone(), None));
            }
            Action::Discard(id) => {
                let index = board
                    .runs
                    .iter()
                    .position(|r| r.id == id)
                    .ok_or_else(missing)?;
                let r = &mut board.runs[index];
                if !matches!(
                    r.stage,
                    Stage::SpecReview | Stage::Review | Stage::Failed | Stage::Cancelled
                ) {
                    return Err(Problem(409, "This run cannot be discarded.".into()));
                }
                if r.feature_head.is_some() {
                    cleanup = Some(r.clone());
                }
                r.stage = Stage::Discarded;
                archive = guard.archive_candidates(board, &board.runs[index]);
                let r = &mut board.runs[index];
                r.spec_kit = None;
                r.direct_description = None;
                r.protected_paths.clear();
                r.repair_paused = false;
                r.review_block = None;
                r.patch.clear();
                r.summary.clear();
                r.events.clear();
                r.turns.clear();
                r.usage = Default::default();
                r.reads.clear();
                r.profiles.clear();
                r.repairs.clear();
                r.checks.clear();
                r.verification = None;
                r.error.clear();
            }
            Action::Cancel(_) => unreachable!(),
        }
        let jobs = if let Some((mut run, prompt)) = job {
            if let Some(timing) = run.timing.as_mut() {
                timing.resume(chrono::Utc::now().timestamp_millis());
                if let Some(stored) = board.runs.iter_mut().find(|r| r.id == run.id) {
                    stored.timing = run.timing.clone();
                }
            }
            vec![(run, prompt, None)]
        } else {
            guard.promote(board, workspace, runtime).await?
        };
        save(store, &mut view).await?;
        if let Some(row) = cleanup {
            tokio::task::spawn_blocking(move || git::cleanup(&row));
        }
        crate::codex::archive_workers(archive);
        for job in jobs {
            self.launch(runtime, &mut guard, &view.board, job, publisher.take());
        }
        guard.overlay(&mut view.board);
        Ok(view)
    }

    fn launch(
        &self,
        runtime: &Runtime,
        guard: &mut Live,
        board: &Board,
        job: queue::Job,
        publisher: Option<Source>,
    ) {
        let (mut run, prompt, remote) = job;
        let history = knowledge::history(&run, board);
        let (mut rx, changes) = guard.start(&run);
        let factory = self.clone();
        let runtime = runtime.clone();
        tokio::spawn(async move {
            let materialize = remote.is_some();
            let execute = match &prompt {
                Some(input) if matches!(input["phase"].as_str(), Some("continue" | "retest")) => {
                    worker::discuss(&mut run, input, &changes, &mut rx).await
                }
                _ => true,
            };
            let result = if execute {
                if run.remote_job.is_none() && prompt.is_some() && run.knowledge.is_none() {
                    knowledge::prepare(&mut run, &runtime.store, &runtime.ai, history).await;
                }
                changes.send_replace(Some(run.clone()));
                worker::execute(
                    run,
                    prompt,
                    rx,
                    &changes,
                    remote,
                    publisher,
                    Some((&factory, &runtime)),
                )
                .await
            } else {
                run
            };
            factory.settle(&runtime, Some((result, materialize))).await;
        });
    }

    // Persist only this worker's verified candidate, without settling it,
    // closing timing, promoting queued work or persisting sibling overlays.
    async fn save_testing(
        &self,
        runtime: &Runtime,
        run: &Run,
        changes: &watch::Sender<Option<Run>>,
    ) -> Result<(), &'static str> {
        let _writer = runtime.writer.lock().await;
        let guard = self.0.lock().await;
        if !guard
            .jobs
            .get(&run.id)
            .is_some_and(|active| active.changes.same_channel(changes) && !*active.cancel.borrow())
        {
            return Err("This worker is no longer active.");
        }
        for _ in 0..3 {
            let Ok(mut latest) = load(&runtime.store).await else {
                continue;
            };
            latest.board.save_testing(run)?;
            if save(&runtime.store, &mut latest).await.is_ok() {
                // Publish the transition only once its new board version can be read.
                changes.send_replace(Some(run.clone()));
                return Ok(());
            }
        }
        Err("Could not save the verified candidate. Retry Review once storage is available.")
    }

    // Commit the destination and attachment identity BEFORE uploading any work.
    async fn save_remote(
        &self,
        runtime: &Runtime,
        run: &Run,
        changes: &worker::Updates,
    ) -> Result<(), &'static str> {
        let _writer = runtime.writer.lock().await;
        let guard = self.0.lock().await;
        let fail = "Could not save remote session identity.";
        if !guard
            .jobs
            .get(&run.id)
            .is_some_and(|job| job.changes.same_channel(changes) && !*job.cancel.borrow())
        {
            return Err(fail);
        }
        let mut latest = load(&runtime.store).await.map_err(|_| fail)?;
        let row = latest
            .board
            .runs
            .iter_mut()
            .find(|r| r.id == run.id && r.task == run.task && r.remote_job.is_none())
            .ok_or(fail)?;
        *row = run.clone();
        save(&runtime.store, &mut latest).await.map_err(|_| fail)?;
        changes.send_replace(Some(run.clone()));
        Ok(())
    }

    pub async fn restart(&self, runtime: &Runtime) {
        {
            let _writer = runtime.writer.lock().await;
            let mut guard = self.0.lock().await;
            if let Ok(view) = load(&runtime.store).await {
                for run in &view.board.runs {
                    if run.remote_job.is_some() && !guard.jobs.contains_key(&run.id) {
                        self.launch(
                            runtime,
                            &mut guard,
                            &view.board,
                            (
                                run.clone(),
                                Some(serde_json::json!({"phase":"attach"})),
                                None,
                            ),
                            None,
                        );
                    }
                }
            }
        }
        self.settle(runtime, None).await;
    }

    // Serialize the final checkpoint and all promotions with submissions.
    // A restart can only launch entries still in the FIFO, never a saved run.
    async fn settle(&self, runtime: &Runtime, result: Option<(Run, bool)>) {
        let _writer = runtime.writer.lock().await;
        let mut guard = self.0.lock().await;
        if let Some((run, _)) = &result {
            guard.finish(&run.id);
        }
        for _ in 0..3 {
            let Ok(mut latest) = load(&runtime.store).await else {
                continue;
            };
            let board = &mut latest.board;
            guard.recover(board);
            let snapshot = if !board.queue.is_empty()
                || result
                    .as_ref()
                    .is_some_and(|(r, _)| r.stage == Stage::Approved)
            {
                let Ok(snapshot) = runtime
                    .snapshots
                    .load(&runtime.store, crate::model::Space::Personal)
                    .await
                else {
                    continue;
                };
                Some(snapshot)
            } else {
                None
            };
            if let Some((run, materialize)) = &result {
                if !board.complete(
                    run.clone(),
                    *materialize,
                    snapshot.as_ref().map(|w| &w.data),
                ) {
                    return;
                }
            } else if !guard.can_fill(board) {
                return;
            }
            // Promotion can evict this row. Only the just-settled job is eligible.
            let archive = result
                .as_ref()
                .map(|(run, _)| guard.archive_candidates(board, run))
                .unwrap_or_default();
            let jobs = if let Some(snapshot) = snapshot {
                let Ok(jobs) = guard.promote(board, &snapshot.data, runtime).await else {
                    continue;
                };
                jobs
            } else {
                vec![]
            };
            if save(&runtime.store, &mut latest).await.is_ok() {
                if let Some((run, _)) = &result {
                    remote::release(run);
                }
                crate::codex::archive_workers(archive);
                for job in jobs {
                    self.launch(runtime, &mut guard, &latest.board, job, None);
                }
                return;
            }
        }
    }
}

impl Board {
    // Each retry starts from a fresh snapshot, including any sibling completion.
    fn save_testing(&mut self, run: &Run) -> Result<(), &'static str> {
        if run.stage != Stage::Verifying
            || run.tree.is_empty()
            || run.tested_candidate().and_then(|t| t.checked_tree.as_ref()) != Some(&run.tree)
        {
            return Err(verification::STALE);
        }
        let row = self
            .runs
            .iter_mut()
            .find(|r| r.id == run.id && r.task == run.task)
            .ok_or("The active task is unavailable.")?;
        let materialize = row.path != run.path;
        run.usage.merge_discussions(&row.usage);
        *row = run.clone();
        if materialize {
            self.register_checkout(run);
        }
        Ok(())
    }

    fn complete(&mut self, mut run: Run, materialize: bool, workspace: Option<&Workspace>) -> bool {
        let Some(index) = self.runs.iter().position(|r| r.id == run.id) else {
            return false;
        };
        if run.stage == Stage::Approved {
            if workspace.is_some_and(|w| self.remember(&run, &w.items)) {
                run.event("Saved a lesson in Knowledge for future tasks in this repository.");
            } else {
                run.event("No lesson saved. This task was unavailable to Knowledge.");
            }
        }
        if materialize {
            self.register_checkout(&run);
        }
        if let Some(timing) = run.timing.as_mut() {
            timing.finish(chrono::Utc::now().timestamp_millis());
        }
        if run.pending_review() && !run.stage.active() {
            if let Some(timing) = run.timing.as_mut() {
                timing.pause(chrono::Utc::now().timestamp_millis());
            }
        }
        run.usage.merge_discussions(&self.runs[index].usage);
        run.remote_job = None;
        self.runs[index] = run;
        true
    }
}

pub async fn register(path: String) -> Outcome<Action> {
    tokio::task::spawn_blocking(move || {
        git::repository(&path).map(|root| {
            let github = git::github_origin(&root);
            Action::Register(root, github)
        })
    })
    .await
    .map_err(|_| Problem::invalid("Repository check failed."))?
    .map_err(Problem::invalid)
}

fn ticket(workspace: &Workspace, id: &str) -> Outcome<serde_json::Value> {
    let task = workspace
        .items
        .iter()
        .find(|r| {
            r["id"] == id
                && r["kind"] == "issue"
                && r["status"] != "Completed"
                && r["status"] != "Canceled"
        })
        .ok_or_else(|| Problem::invalid("Choose an open task in this workspace."))?;
    let prompt = serde_json::json!({"ticket":id,"title":task["title"].as_str().unwrap_or_default(),"description":task["body"].as_str().unwrap_or_default()});
    if prompt.to_string().len() > 64 * 1024 {
        return Err(Problem::invalid("Shorten the task description to 64 KiB."));
    }
    Ok(prompt)
}

pub(crate) fn valid_chat(id: &str) -> bool {
    Uuid::parse_str(id).is_ok_and(|u| u.to_string() == id && matches!(u.get_version_num(), 4 | 8))
}

fn missing() -> Problem {
    Problem(404, "Unknown factory resource.".into())
}
#[cfg(test)]
fn recover(board: &mut Board) {
    Live::default().recover(board);
}

impl Live {
    fn recover(&self, board: &mut Board) {
        for row in &mut board.runs {
            if self.jobs.contains_key(&row.id) || row.remote_job.is_some() {
                continue;
            }
            // Older runs stopped before marking the last candidate editable.
            if row.stage == Stage::Failed && row.error == repair::EXHAUSTED {
                row.repair_paused = true;
            }
            row.recover_review_block();
            if matches!(row.stage, Stage::Review | Stage::Failed) {
                // A restart during a conversation leaves the saved patch intact.
                row.finish_pending(INTERRUPTED_DISCUSSION);
            } else if row.stage.active() {
                row.stopped_at = Some(row.stage);
                row.stage = if row.stage == Stage::Approving {
                    Stage::Review
                } else {
                    Stage::Failed
                };
                row.finish_pending("Run interrupted.");
                row.error = if row.stopped_at == Some(Stage::Verifying)
                    && row.tested_candidate().is_some()
                {
                    "Review was interrupted. Retry Review to reuse the saved Testing results."
                } else {
                    "Run interrupted. Check the feature branch and any open PR before retrying."
                }
                .into();
            }
        }
    }
}
async fn load(store: &Store) -> Outcome<View> {
    let (version, board) = store.latest_head::<knowledge_trace::Stored>(STREAM).await?;
    let board = board.restore();
    Ok(View {
        version,
        board,
        available: vec![],
    })
}
async fn save(store: &Store, view: &mut View) -> Outcome<()> {
    store
        .commit_stream(
            STREAM,
            view.version,
            &knowledge_trace::storage(&view.board),
            &Default::default(),
            &Default::default(),
        )
        .await?;
    view.version += 1;
    Ok(())
}

#[cfg(test)]
mod tests;
