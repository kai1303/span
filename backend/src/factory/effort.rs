use super::{
    agents::{Profile, Role},
    Run, Stage,
};

pub(super) fn target(run: &Run, role: Role, profile: &Profile) -> Option<&'static str> {
    if profile.effort != "auto" {
        return None;
    }
    Some(match role {
        Role::Intake => "medium",
        Role::Coding
            if run.turns.last().is_some_and(|t| {
                t.role == Role::Coding && t.discussion && t.elapsed_ms.is_none()
            }) =>
        {
            "medium"
        }
        Role::Coding | Role::Review => "high",
        Role::Testing if run.stage == Stage::Failed || run.repair_paused => "high",
        Role::Testing | Role::Delivery => "low",
    })
}

// Carry the user's preference into native planning before resolving Auto for the chat.
#[derive(Clone, serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct Selection {
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        rename = "factoryProfile"
    )]
    pub(crate) factory_profile: Option<super::profiles::Name>,
    model: String,
    effort: String,
}

impl From<&crate::agents::ChatOptions> for Selection {
    fn from(options: &crate::agents::ChatOptions) -> Self {
        Self {
            factory_profile: None,
            model: options.model.clone().unwrap_or_default(),
            effort: options.effort.clone().unwrap_or_default(),
        }
    }
}

impl Selection {
    pub(super) fn apply(self, profiles: &mut super::agents::Profiles) -> crate::model::Outcome<()> {
        profiles
            .entry(Role::Intake)
            .or_default()
            .select(Some(self.model), Some(self.effort))
    }
}

pub(super) fn diagnosing(
    target: Option<&'static str>,
    role: Role,
    failed: bool,
) -> Option<&'static str> {
    if role == Role::Testing && failed {
        target.map(|_| "high")
    } else {
        target
    }
}
