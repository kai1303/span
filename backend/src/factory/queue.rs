use super::*;
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, path::Path};

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(try_from = "usize")]
pub struct Limit(usize);

impl Default for Limit {
    fn default() -> Self {
        Self(4)
    }
}

impl TryFrom<usize> for Limit {
    type Error = &'static str;

    fn try_from(value: usize) -> Result<Self, Self::Error> {
        if (1..=10).contains(&value) {
            Ok(Self(value))
        } else {
            Err("Choose a parallel run limit from 1 to 10.")
        }
    }
}

impl From<Limit> for usize {
    fn from(limit: Limit) -> Self {
        limit.0
    }
}

// No worker state, credentials or generated prompts in the FIFO. The id follows
// the submission into history, including when its selection becomes invalid.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Waiting {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    factory_profile: Option<super::profiles::Applied>,

    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    shared_implementation: bool,
    // Only new threads have the in-turn verification tool in their catalog.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    continuous_implementation: bool,
    pub(super) id: String,
    pub(super) task: String,
    path: String,
    github: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    local_identity: Option<String>,
    title: String,
    description: String,
    fingerprint: String,
    check: Check,
    spec_kit: Option<spec_kit::Dossier>,
    pub(super) triage_chat: Option<String>,
    pub(super) profiles: agents::Profiles,
    #[serde(default, skip_serializing_if = "usage::Ledger::empty")]
    pub(super) usage: usage::Ledger,
    created: i64,
}

fn fingerprint(prompt: &serde_json::Value) -> String {
    format!("{:x}", Sha256::digest(prompt.to_string()))
}

impl Board {
    // A local checkout with the same origin is not the managed destination.
    // Reserve each distinct selector until that exact path is registered.
    pub(super) fn room_for(&self, role: Role, path: &str) -> bool {
        let selectors: BTreeSet<_> = self
            .runs
            .iter()
            .filter(|r| r.stage.active())
            .map(|r| r.path.as_str())
            .chain(self.queue.iter().map(|q| q.path.as_str()))
            .chain(std::iter::once(path))
            .filter_map(|p| p.strip_prefix("github:"))
            .collect();
        let registered = self.repositories.len() + if path.starts_with("github:") { 0 } else { 1 };
        if registered + selectors.len() <= REPOSITORY_LIMIT {
            return true;
        }
        let reserved = selectors
            .into_iter()
            .filter(|slug| {
                !checkout::managed_path(role, slug).is_some_and(|target| {
                    target.as_path() == Path::new(path)
                        || self
                            .repositories
                            .iter()
                            .any(|p| target.as_path() == Path::new(p))
                })
            })
            .count();
        registered + reserved <= REPOSITORY_LIMIT
    }

    pub(super) fn enqueue(
        &mut self,
        create: Create,
        source: Option<Source>,
        workspace: &Workspace,
    ) -> Outcome<()> {
        let github = if let Some(source) = source {
            if create.path != format!("github:{}", source.slug) || self.has_checkout(&source.slug) {
                return Err(Problem(
                    409,
                    "Repository changed. Refresh the factory.".into(),
                ));
            }
            if !self.room_for(source.role, &create.path) {
                return Err(Problem::invalid("Up to 32 repositories are supported."));
            }
            Some(source.slug)
        } else {
            if !self.repositories.contains(&create.path) {
                return Err(Problem::invalid(
                    "Add this checkout in Integrations → Repositories first.",
                ));
            }
            self.origins.get(&create.path).cloned()
        };
        if let Some(chat) = &create.triage_chat {
            if !create.spec_kit || !valid_chat(chat) {
                return Err(Problem::invalid("Invalid intake conversation."));
            }
            if self
                .runs
                .iter()
                .any(|r| r.triage_chat.as_ref() == Some(chat) && r.stage != Stage::Discarded)
                || self
                    .queue
                    .iter()
                    .any(|q| q.triage_chat.as_ref() == Some(chat))
            {
                return Err(Problem(
                    409,
                    "This conversation already has a specification. Revise it or start a new chat."
                        .into(),
                ));
            }
        }
        let prompt = ticket(workspace, &create.task)?;
        let spec_kit = if create.spec_kit {
            let mut kit = spec_kit::Dossier::new(prompt.clone(), &create.intake)?;
            kit.design_agreed = create.design_agreed;
            Some(kit)
        } else if create.intake.is_empty() && !create.design_agreed {
            None
        } else {
            return Err(Problem::invalid("Intake requires a specification."));
        };
        let local_identity = if github.is_none() {
            git::local_identity(&create.path)
        } else {
            None
        };
        let mut profiles = agents::submission_profiles(&self.profiles);
        let requested = create.factory_profile.or_else(|| {
            create
                .intake_selection
                .as_ref()
                .and_then(|s| s.factory_profile)
        });
        let mut applied = self.factory_profiles.resolve(&create.path, requested);
        // A chat starts before its repository is known. An inherited workspace
        // preset must not replace a repository's own Custom Intake settings.
        let inherited_preset = requested.is_none()
            && self.factory_profiles.resolve("", None).name != super::profiles::Name::Custom;
        if let Some(selection) = create.intake_selection.filter(|_| !inherited_preset) {
            selection.apply(&mut profiles)?;
        }
        self.factory_profiles.configure(&applied, &mut profiles);
        let shared = profiles::shared(&profiles);
        let id = Uuid::new_v4();
        self.factory_profiles.route(
            &mut applied,
            &profiles,
            github.as_deref().unwrap_or(&create.path),
            create.check,
            create.spec_kit,
            id,
        );
        self.queue.push_back(Waiting {
            factory_profile: Some(applied),
            shared_implementation: shared,
            continuous_implementation: shared,
            id: id.to_string(),
            task: create.task,
            path: create.path,
            github,
            local_identity,
            title: prompt["title"].as_str().unwrap_or_default().to_owned(),
            description: transcript::clean(prompt["description"].as_str().unwrap_or_default()),
            fingerprint: fingerprint(&prompt),
            check: create.check,
            spec_kit,
            triage_chat: create.triage_chat,
            profiles,
            usage: Default::default(),
            created: chrono::Utc::now().timestamp_millis(),
        });
        Ok(())
    }

    pub(super) fn cancel_waiting(&mut self, id: &str) -> Outcome<()> {
        let index = self
            .queue
            .iter()
            .position(|q| q.id == id)
            .ok_or_else(missing)?;
        self.queue.remove(index);
        Ok(())
    }
}

impl Waiting {
    fn validate(
        &self,
        board: &Board,
        workspace: &Workspace,
        sources: &[Source],
    ) -> Outcome<(serde_json::Value, Option<Source>)> {
        let prompt = ticket(workspace, &self.task)?;
        // Compare even the portions omitted from the stored direct description.
        if self.fingerprint != fingerprint(&prompt) {
            return Err(Problem::invalid(
                "The queued ticket changed. Submit it again.",
            ));
        }
        let remote = if let Some(slug) = self.path.strip_prefix("github:") {
            let source = sources
                .iter()
                .find(|s| s.slug == slug && self.github.as_deref() == Some(slug))
                .ok_or_else(|| Problem::invalid("GitHub repository no longer selected."))?;
            if !board.room_for(source.role, &self.path) {
                return Err(Problem::invalid("No room for the queued GitHub checkout."));
            }
            Some(source.clone())
        } else {
            if !board.repositories.contains(&self.path)
                || board.origins.get(&self.path) != self.github.as_ref()
                || !Path::new(&self.path).join(".git").exists()
            {
                return Err(Problem::invalid(
                    "The queued checkout is no longer available.",
                ));
            }
            // Registration is a snapshot, not proof of what occupies this path now.
            let matches = match &self.github {
                Some(slug) => git::github_origin(&self.path).as_ref() == Some(slug),
                None => {
                    self.local_identity.is_some()
                        && git::local_identity(&self.path) == self.local_identity
                }
            };
            if !matches {
                return Err(Problem::invalid(
                    "The queued checkout changed. Submit it again.",
                ));
            }
            None
        };
        let prompt = match &self.spec_kit {
            Some(kit) => kit.proposal(self.check),
            None => prompt,
        };
        Ok((prompt, remote))
    }
}

impl From<Waiting> for Run {
    fn from(q: Waiting) -> Self {
        Self {
            factory_profile: q.factory_profile,
            shared_implementation: q.shared_implementation,
            continuous_implementation: q.continuous_implementation,
            triage_chat: q.triage_chat,
            id: q.id,
            github: q.github,
            path: q.path,
            task: q.task,
            title: q.title,
            direct_description: q.spec_kit.is_none().then_some(q.description),
            protected_paths: Default::default(),
            repair_paused: false,
            review_block: None,
            created: q.created,
            timing: Some(Default::default()),
            stage: if q.spec_kit.is_some() {
                Stage::Planning
            } else {
                Stage::Preparing
            },
            spec_kit: q.spec_kit,
            check: q.check,
            base: String::new(),
            tree: String::new(),
            patch: String::new(),
            summary: String::new(),
            events: vec![],
            turns: vec![],
            usage: q.usage,
            profiles: q.profiles,
            repairs: vec![],
            stopped_at: None,
            checks: String::new(),
            verification: None,
            error: String::new(),
            branch: String::new(),
            base_branch: None,
            feature_head: None,
            worker_key: None,
            remote_job: None,
            pull_request: None,
            commit: None,
            delivered_at: None,
            knowledge: None,
            recording_plan: None,
            reads: vec![],
            observation: None,
            assessments: Default::default(),
        }
    }
}

pub(super) type Job = (Run, Option<serde_json::Value>, Option<Source>);

impl Live {
    pub(super) fn can_fill(&self, board: &Board) -> bool {
        !board.queue.is_empty()
            && self.jobs.len() < board.run_limit.0
            && (board.runs.len() < 12 || self.eviction(board).is_ok())
    }

    pub(super) async fn promote(
        &self,
        board: &mut Board,
        workspace: &Workspace,
        runtime: &Runtime,
    ) -> Outcome<Vec<Job>> {
        if !self.can_fill(board) {
            return Ok(vec![]);
        }
        let sources = if !runtime.store.isolated()
            && board.queue.iter().any(|q| q.path.starts_with("github:"))
        {
            runtime.github.sources().await?
        } else {
            vec![]
        };
        Ok(self.fill(board, workspace, &sources))
    }

    // Called under the role lock. Reserve all new rows in the same checkpoint
    // before publishing streams or launching any worker.
    pub(super) fn fill(
        &self,
        board: &mut Board,
        workspace: &Workspace,
        sources: &[Source],
    ) -> Vec<Job> {
        let mut jobs = vec![];
        while self.jobs.len() + jobs.len() < board.run_limit.0 && !board.queue.is_empty() {
            if board.runs.len() >= 12 {
                let Ok(index) = self.eviction(board) else {
                    break;
                };
                let expired = board.runs.remove(index);
                board.archive_metrics(&expired);
                lesson_usage::collect(&mut board.lessons, &[expired], &workspace.items);
            }
            let queued = board.queue.pop_front().unwrap();
            let promoted =
                metrics::Timing::promoted(queued.created, chrono::Utc::now().timestamp_millis());
            let input = queued.validate(board, workspace, sources);
            let mut run = Run::from(queued);
            run.timing = Some(promoted);
            match input {
                Ok((prompt, source)) => jobs.push((run.clone(), Some(prompt), source)),
                Err(problem) => {
                    run.stage = Stage::Failed;
                    run.error = problem.1;
                }
            }
            board.runs.insert(0, run);
        }
        jobs
    }
}
