use crate::{
    agent_skills::Selection,
    agents::{Agent, ChatOptions},
    model::{Outcome, Problem},
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Role {
    Intake,
    Coding,
    Testing,
    Review,
    Delivery,
}
pub(super) type Profiles = BTreeMap<Role, Profile>;

#[derive(Clone, Default, Debug, PartialEq, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Profile {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<Agent>,
    pub instructions: String,
    pub model: String,
    #[serde(
        skip_serializing_if = "String::is_empty",
        deserialize_with = "preference"
    )]
    pub effort: String,
    pub skill: Option<Selection>,
    pub disabled: Vec<String>,
}
// An explicit empty selection means Default, unlike an omitted legacy field.
fn preference<'de, D: serde::Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    let effort = String::deserialize(d)?;
    Ok(if effort.is_empty() {
        "default".into()
    } else {
        effort
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Update {
    #[serde(default, rename = "routingApproval")]
    routing: Option<super::routing::Approval>,
    #[serde(default, rename = "factoryProfiles")]
    pub(super) settings: Option<super::profiles::Settings>,
    #[serde(skip)]
    pub(crate) available: Vec<String>,
    #[serde(default)]
    changes: Profiles,
}
impl Update {
    pub(crate) fn github_overrides(&self) -> bool {
        self.settings
            .as_ref()
            .is_some_and(|s| s.repositories.keys().any(|k| k.starts_with("github:")))
    }
    pub(super) fn save(mut self, board: &mut super::Board) -> Outcome<()> {
        if let Some(approval) = self.routing.take() {
            if self.settings.is_some() || !self.changes.is_empty() {
                return Err(Problem::invalid(
                    "Approve routing separately from profile changes.",
                ));
            }
            return approval.save(board);
        }
        if let Some(mut settings) = self.settings.take() {
            if !settings.routing.is_empty() && settings.routing != board.factory_profiles.routing {
                return Err(Problem::invalid(
                    "Use the routing approval in Metrics to change recommendations.",
                ));
            }
            settings.routing.clone_from(&board.factory_profiles.routing);
            settings.validate(board, &self.available)?;
            if !self.changes.is_empty() {
                self.apply(&mut board.profiles)?;
            }
            board.factory_profiles = settings;
            return Ok(());
        }
        self.apply(&mut board.profiles)
    }
    pub(super) fn apply(self, profiles: &mut Profiles) -> Outcome<()> {
        if self.changes.is_empty() {
            return Err(Problem::invalid("Select an agent to update."));
        }
        for (role, profile) in &self.changes {
            if profile.instructions.len() > 2000
                || profile.instructions.contains('\0')
                || (profile.claude() && *role != Role::Review)
                || !profile.valid_selection()
                || profile
                    .skill
                    .as_ref()
                    .is_some_and(|s| s.agent != Agent::Codex || !s.valid())
                || profile.disabled.len() > 8
                || profile
                    .disabled
                    .iter()
                    .any(|v| !role.optional().contains(&v.as_str()))
            {
                return Err(Problem::invalid(
                    "Check the instructions, model, effort, skill and tools for this agent.",
                ));
            }
        }
        profiles.extend(self.changes);
        Ok(())
    }
}
impl Role {
    pub fn optional(self) -> &'static [&'static str] {
        match self {
            Self::Intake => &["source", "get_session", "get_spec"],
            Self::Coding => &["source", "get_session", "get_spec", "get_artifact"],
            Self::Testing => &[
                "source",
                "get_session",
                "get_spec",
                "get_artifact",
                "request_changes",
                "run_playwright",
            ],
            Self::Review => &[
                "source",
                "get_session",
                "get_spec",
                "get_artifact",
                "request_changes",
            ],
            Self::Delivery => &["get_session", "get_spec", "get_artifact"],
        }
    }
}
// Snapshot defaults only at submission, never when reading a saved run.
pub(super) fn new_profiles(saved: &Profiles) -> Profiles {
    use Role::*;
    let mut profiles = saved.clone();
    for role in [Intake, Coding, Testing, Review, Delivery] {
        let profile = profiles.entry(role).or_default();
        if profile.effort.is_empty() && !profile.claude() {
            profile.effort = "auto".into();
        }
    }
    profiles
}

pub(super) const IMPLEMENTATION_MODEL: &str = "gpt-6.3-astra";
pub(super) const IMPLEMENTATION_EFFORT: &str = "high";

// A run owns its implementation model. Phase-specific skills, instructions
// and permission toggles remain separate. Never rewrite historical profiles.
pub(super) fn implementation_profiles(saved: &Profiles) -> Profiles {
    let mut profiles = new_profiles(saved);
    for role in [Role::Coding, Role::Testing] {
        let p = profiles.entry(role).or_default();
        p.provider = None;
        p.model = IMPLEMENTATION_MODEL.into();
        p.effort = IMPLEMENTATION_EFFORT.into();
    }
    profiles
}

// Only newly submitted work takes the new default. A missing provider on
// a previously queued or active run still means the original Codex reviewer.
pub(super) fn submission_profiles(saved: &Profiles) -> Profiles {
    let mut profiles = implementation_profiles(saved);
    let review = profiles.entry(Role::Review).or_default();
    if review.provider.is_none() {
        review.provider = Some(Agent::Claude);
        review.model = "opus".into();
        review.effort.clear();
        review.skill = None;
    }
    profiles
}

impl super::Run {
    pub(super) fn implementation(&self, role: Role) -> bool {
        self.shared_implementation && matches!(role, Role::Coding | Role::Testing)
    }
}

impl Profile {
    pub(super) fn claude(&self) -> bool {
        self.provider == Some(Agent::Claude)
    }
    pub(super) fn valid_selection(&self) -> bool {
        if self.claude() {
            return self.skill.is_none()
                && matches!(self.effort.as_str(), "" | "default")
                && crate::agent_models::valid(Agent::Claude, &self.model);
        }
        if self.provider.unwrap_or_default() != Agent::Codex {
            return false;
        }
        (self.model.is_empty() || crate::agent_models::valid(Agent::Codex, &self.model))
            && (self.effort.is_empty() || crate::agent_models::valid_effort(&self.effort))
    }
    // An omitted selection inherits the stage profile. Empty strings explicitly restore Codex defaults.
    pub(super) fn select(&mut self, model: Option<String>, effort: Option<String>) -> Outcome<()> {
        if let Some(model) = model {
            if self.model != model && self.effort != "auto" {
                self.effort.clear();
            }
            self.model = model;
        }
        if let Some(effort) = effort {
            self.effort = if effort.is_empty() {
                "default".into()
            } else {
                effort
            };
        }
        if !self.valid_selection() {
            return Err(Problem::invalid(
                "Choose a valid Codex model and reasoning effort.",
            ));
        }
        Ok(())
    }
    pub fn enabled(&self, tool: &str) -> bool {
        !self.disabled.iter().any(|s| s == tool)
    }
    pub fn options(&self) -> ChatOptions {
        ChatOptions {
            model: (!self.model.is_empty()).then(|| self.model.clone()),
            effort: (!matches!(self.effort.as_str(), "" | "auto" | "default"))
                .then(|| self.effort.clone()),
            skill: self.skill.clone(),
        }
    }
}

#[test]
fn reviewer_is_pinned_at_submission_and_implementation_never_switches() {
    use Role::*;
    let mut settings = Profiles::new();
    let old = settings.entry(Review).or_default();
    old.model = "gpt-5.6-luna".into();
    old.effort = "high".into();
    old.disabled.push("request_changes".into());
    old.instructions = "Check boundaries.".into();
    let run = submission_profiles(&settings);
    assert!(run[&Review].claude());
    assert_eq!(run[&Review].model, "opus");
    assert!(run[&Review].valid_selection());
    assert!(!run[&Review].enabled("request_changes"));
    assert_eq!(run[&Review].instructions, "Check boundaries.");
    assert!(!settings[&Review].claude());
    assert_eq!(settings[&Review].model, "gpt-5.6-luna");
    for role in [Coding, Testing] {
        assert!(!run[&role].claude());
        assert_eq!(run[&role].model, IMPLEMENTATION_MODEL);
        assert_eq!(run[&role].effort, "high");
    }
    for role in [Intake, Delivery] {
        assert!(!run[&role].claude());
    }
    let update = |value| serde_json::from_value::<Update>(value).unwrap();
    for role in ["intake", "coding", "testing", "delivery"] {
        assert!(update(
            serde_json::json!({"changes":{(role):{"provider":"claude","model":"opus"}}})
        )
        .apply(&mut settings)
        .is_err());
    }
    for invalid in [
        serde_json::json!({"provider":"claude","model":"--help"}),
        serde_json::json!({"provider":"claude","model":"opus","effort":"high"}),
        serde_json::json!({"provider":"gemini","model":"auto"}),
        serde_json::json!({"provider":"claude","model":"gpt-6.3-astra"}),
    ] {
        assert!(update(serde_json::json!({"changes":{"review":invalid}}))
            .apply(&mut settings)
            .is_err());
    }
    update(serde_json::json!({"changes":{"review":{"provider":"claude","model":"sonnet"}}}))
        .apply(&mut settings)
        .unwrap();
    assert_eq!(submission_profiles(&settings)[&Review].model, "sonnet");
    update(serde_json::json!({"changes":{"review":{"provider":"codex","model":"gpt-5.6-luna"}}}))
        .apply(&mut settings)
        .unwrap();
    assert!(!submission_profiles(&settings)[&Review].claude());
    assert_eq!(run[&Review].model, "opus");
}
