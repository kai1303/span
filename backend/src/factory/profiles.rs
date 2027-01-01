// A submission resolves once, before it enters the queue. Workers receive the
// resolved settings, never the repository policy or the workspace defaults.
use super::{
    agents::{self, Profiles, Role},
    Board, Run,
};
use crate::{
    agents::Agent,
    model::{Outcome, Problem},
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Name {
    #[default]
    Custom,
    Fast,
    Balanced,
    Quality,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Worker {
    #[default]
    Auto,
    Local,
    Remote,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Level {
    Medium,
    #[default]
    High,
}
impl Level {
    pub(super) fn label(self) -> &'static str {
        match self {
            Self::Medium => "medium",
            Self::High => agents::IMPLEMENTATION_EFFORT,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Source {
    Workspace,
    Repository,
    Task,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Applied {
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub(super) assignments: BTreeMap<Role, super::routing::Assignment>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub(super) routing: BTreeMap<Role, super::routing::Switch>,
    pub(super) name: Name,
    source: Source,
    pub(super) worker: Worker,
    pub(super) repairs: usize,
    pub(super) effort: String,
}

// Only the model selection varies by preset. Keep permissions, instructions
// and skills on the agent and out of the metrics archive.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct StageModel {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    provider: Option<Agent>,
    model: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    effort: String,
}

impl From<&agents::Profile> for StageModel {
    fn from(p: &agents::Profile) -> Self {
        Self {
            provider: p.provider,
            model: p.model.clone(),
            effort: p.effort.clone(),
        }
    }
}
impl StageModel {
    fn apply(&self, p: &mut agents::Profile) {
        p.provider = self.provider;
        p.model.clone_from(&self.model);
        p.effort.clone_from(&self.effort);
        if p.claude() {
            p.skill = None;
        } else if p.effort.is_empty() {
            p.effort = "default".into();
        }
    }
}
pub(super) type StageModels = BTreeMap<Role, StageModel>;

pub(super) fn shared(profiles: &Profiles) -> bool {
    let (Some(coding), Some(testing)) = (profiles.get(&Role::Coding), profiles.get(&Role::Testing))
    else {
        return false;
    };
    !coding.claude()
        && !testing.claude()
        && coding.model == testing.model
        && coding.effort == testing.effort
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Settings {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(super) routing: Vec<super::routing::Rule>,
    workspace: Name,
    pub(super) repositories: BTreeMap<String, Name>,
    workers: BTreeMap<Name, Worker>,
    models: BTreeMap<Name, StageModels>,
    custom_effort: Level,
    custom_repairs: usize,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            workspace: Name::Custom,
            routing: vec![],
            repositories: Default::default(),
            workers: Default::default(),
            models: Default::default(),
            custom_effort: Level::High,
            custom_repairs: 3,
        }
    }
}
impl Settings {
    pub(super) fn validate(&self, board: &Board, available: &[String]) -> Outcome<()> {
        for (name, models) in &self.models {
            for (role, choice) in models {
                let mut p = agents::Profile::default();
                choice.apply(&mut p);
                let implementation = matches!(role, Role::Coding | Role::Testing);
                if !p.valid_selection()
                    || (p.claude() && *role != Role::Review)
                    || (implementation && (p.model.is_empty() || p.effort == "auto"))
                    || (*name == Name::Custom && !implementation)
                {
                    return Err(Problem::invalid("Choose a supported model and effort for each stage. Claude Code is available for Review only."));
                }
            }
        }
        if !(1..=3).contains(&self.custom_repairs)
            || self.repositories.len() > 64
            || self.repositories.keys().any(|key| {
                !board.repositories.contains(key)
                    && !key
                        .strip_prefix("github:")
                        .is_some_and(|s| available.iter().any(|v| v == s))
            })
        {
            return Err(Problem::invalid(
                "Select an available repository and one to three repairs.",
            ));
        }
        Ok(())
    }
    pub(super) fn resolve(&self, path: &str, task: Option<Name>) -> Applied {
        let (name, source) = if let Some(n) = task {
            (n, Source::Task)
        } else if let Some(n) = self.repositories.get(path) {
            (*n, Source::Repository)
        } else {
            (self.workspace, Source::Workspace)
        };
        let (effort, repairs) = match name {
            Name::Fast => (Level::Medium, 1),
            Name::Balanced => (Level::High, 2),
            Name::Quality => (Level::High, 3),
            Name::Custom => (self.custom_effort, self.custom_repairs),
        };
        let worker = self
            .workers
            .get(&name)
            .copied()
            .unwrap_or(if name == Name::Fast {
                Worker::Local
            } else {
                Worker::Auto
            });
        Applied {
            assignments: Default::default(),
            routing: Default::default(),
            name,
            source,
            worker,
            repairs,
            effort: self
                .models
                .get(&name)
                .and_then(|models| models.get(&Role::Coding))
                .map_or_else(
                    || effort.label().to_owned(),
                    |p| {
                        if p.effort.is_empty() {
                            "default".into()
                        } else {
                            p.effort.clone()
                        }
                    },
                ),
        }
    }
}

impl Settings {
    pub(super) fn intake(&self, name: Name, p: &mut agents::Profile) {
        if let Some(choice) = self.models.get(&name).and_then(|m| m.get(&Role::Intake)) {
            choice.apply(p);
        } else if name != Name::Custom {
            let quality = name == Name::Quality;
            p.model = if quality {
                agents::IMPLEMENTATION_MODEL
            } else {
                "gpt-5.6-luna"
            }
            .into();
            p.effort = if quality { "high" } else { "medium" }.into();
        }
    }

    pub(super) fn configure(&self, applied: &Applied, profiles: &mut Profiles) {
        use Role::*;
        let name = applied.name;
        let choice = |role| self.models.get(&name).and_then(|m| m.get(&role));
        self.intake(name, profiles.entry(Intake).or_default());
        let coding = profiles.entry(Coding).or_default();
        if let Some(model) = choice(Coding) {
            model.apply(coding);
        }
        coding.effort.clone_from(&applied.effort);
        let inherited = StageModel::from(&*coding);
        choice(Testing)
            .unwrap_or(&inherited)
            .apply(profiles.entry(Testing).or_default());
        if let Some(model) = choice(Delivery) {
            model.apply(profiles.entry(Delivery).or_default());
        }
        let p = profiles.entry(Review).or_default();
        if let Some(model) = choice(Review) {
            model.apply(p);
        } else if name == Name::Fast {
            p.provider = Some(Agent::Codex);
            p.model = "gpt-5.6-luna".into();
            p.effort = "high".into();
        } else if name != Name::Custom {
            p.provider = Some(Agent::Claude);
            p.model = if name == Name::Balanced {
                "sonnet"
            } else {
                "opus"
            }
            .into();
            p.skill = None;
            p.effort.clear();
        }
    }
}
impl Run {
    pub(super) fn repair_limit(&self) -> usize {
        self.factory_profile.as_ref().map_or(3, |p| p.repairs)
    }
}
