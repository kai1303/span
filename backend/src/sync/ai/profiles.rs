// Profiles are instruction templates, never grants. Workflows snapshot them on explicit selection.
use super::{Agent, Outcome, Problem};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Profile {
    pub name: String,
    pub agent: Agent,
    pub instructions: String,
}

impl Profile {
    pub(super) fn validate(&self) -> Outcome<()> {
        if self.name.trim().is_empty()
            || self.name.chars().any(char::is_control)
            || self.name.chars().count() > 70
            || self.instructions.trim().is_empty()
            || self.instructions.chars().count() > 800
        {
            return Err(Problem::invalid("Check the agent name and instructions."));
        }
        Ok(())
    }
}

pub(super) fn change(
    profiles: &mut BTreeMap<String, Profile>,
    id: Option<String>,
    profile: Option<Profile>,
) -> Outcome<String> {
    if let Some(key) = &id {
        if !profiles.contains_key(key) {
            return Err(Problem(404, "Agent profile not found.".into()));
        }
    } else if profiles.len() >= 32 {
        return Err(Problem::invalid("Keep up to 32 agent profiles."));
    }
    let key = id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    if let Some(mut p) = profile {
        p.validate()?;
        p.name = p.name.trim().to_owned();
        p.instructions = p.instructions.trim().to_owned();
        if profiles.iter().any(|(other, saved)| {
            other != &key && saved.name.to_lowercase() == p.name.to_lowercase()
        }) {
            return Err(Problem(409, "Choose a different agent name.".into()));
        }
        profiles.insert(key.clone(), p);
    } else {
        profiles.remove(&key);
    }
    Ok(key)
}

// Private testing data lives in its own stream row. It never becomes a workflow template.
#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum Update {
    Editor { profile: Profile, studio: Studio },
    Template(Profile),
}

#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Studio {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    links: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    skill: Option<crate::agent_skills::Selection>,
    knowledge: String,
    memory: String,
    history: Vec<Run>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    scenarios: Vec<Scenario>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    versions: Vec<Version>,
    #[serde(skip_serializing_if = "Option::is_none")]
    permissions: Option<Permissions>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    prices: BTreeMap<String, Price>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Permissions {
    knowledge: bool,
    memory: bool,
    workspace: bool,
    delegation: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Price {
    input: f64,
    output: f64,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Version {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    links: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    skill: Option<crate::agent_skills::Selection>,
    number: u32,
    at: u64,
    profile: Profile,
    knowledge: String,
    memory: String,
    scenarios: Vec<Scenario>,
    permissions: Permissions,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Scenario {
    name: String,
    input: String,
    expected: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ScenarioSnapshot {
    name: String,
    expected: String,
}

fn valid_check(name: &str, expected: &str) -> bool {
    !name.trim().is_empty()
        && name.chars().count() <= 70
        && !name.chars().any(char::is_control)
        && expected.chars().count() <= 200
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Run {
    number: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    parent: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    delegate: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    elapsed: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    scenario: Option<ScenarioSnapshot>,
    request: Request,
    input: String,
    output: String,
    status: Status,
    error: String,
}

#[derive(Deserialize, Serialize)]
enum Status {
    Completed,
    Stopped,
    Failed,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Request {
    #[serde(skip_serializing_if = "Option::is_none")]
    skill: Option<crate::agent_skills::Selection>,
    agent: Agent,
    question: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    quote: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    span_mcp: Option<bool>,
}

fn check_links(links: &[String]) -> Outcome<()> {
    let mut unique = std::collections::BTreeSet::new();
    if links.len() > 4
        || links.iter().any(|id| {
            id.len() > 512
                || id.chars().any(char::is_control)
                || !id.split_once(':').is_some_and(|(kind, key)| {
                    matches!(kind, "document" | "issue" | "claim" | "repo")
                        && !key.trim().is_empty()
                })
                || !unique.insert(id)
        })
    {
        return Err(Problem::invalid(
            "Choose up to four different knowledge sources.",
        ));
    }
    Ok(())
}
impl Studio {
    fn validate_scenarios(scenarios: &[Scenario]) -> Outcome<()> {
        let mut names = std::collections::BTreeSet::new();
        if scenarios.len() > 10
            || scenarios.iter().any(|case| {
                !valid_check(&case.name, &case.expected)
                    || !names.insert(case.name.trim().to_lowercase())
                    || case.input.trim().is_empty()
                    || case.input.chars().count() > 4000
            })
        {
            return Err(Problem::invalid(
                "Use up to 10 uniquely named scenarios with sample input.",
            ));
        }
        Ok(())
    }

    fn validate(&self) -> Outcome<()> {
        check_links(&self.links)?;
        Self::validate_scenarios(&self.scenarios)?;
        if self.versions.len() > 5
            || self.versions.windows(2).any(|p| p[0].number <= p[1].number)
            || self.prices.iter().any(|(agent, price)| {
                !matches!(agent.as_str(), "codex" | "claude" | "gemini" | "opencode")
                    || [price.input, price.output]
                        .iter()
                        .any(|p| !(0.0..=1_000_000.0).contains(p))
            })
        {
            return Err(Problem::invalid(
                "Check the saved versions and provider prices.",
            ));
        }
        for version in &self.versions {
            version.profile.validate()?;
            check_links(&version.links)?;
            if version
                .skill
                .as_ref()
                .is_some_and(|s| !s.valid() || s.agent != version.profile.agent)
            {
                return Err(Problem::invalid("Check the saved skill."));
            }
            Self::validate_scenarios(&version.scenarios)?;
            if version.number == 0
                || version.at > 8_640_000_000_000_000
                || version.memory.chars().count() > 2000
                || version.knowledge.chars().count() > 4000
            {
                return Err(Problem::invalid("Invalid profile version."));
            }
        }
        if self.knowledge.chars().count() > 4000
            || self.memory.chars().count() > 2000
            || self.history.len() > 10
            || self
                .history
                .windows(2)
                .any(|pair| pair[0].number <= pair[1].number)
            || self.history.iter().any(|run| {
                let request = &run.request;
                run.number == 0
                    || request.skill.as_ref().is_some_and(|s| {
                        !s.valid() || s.agent != request.agent || run.delegate.is_some()
                    })
                    || run.at.is_some_and(|at| at > 8_640_000_000_000_000)
                    || run
                        .parent
                        .is_some_and(|n| n == 0 || n >= run.number || run.scenario.is_some())
                    || run.delegate.as_ref().is_some_and(|name| {
                        !valid_check(name, "")
                            || run.parent.is_none()
                            || request.span_mcp == Some(true)
                    })
                    || run.scenario.as_ref().is_some_and(|case| {
                        !valid_check(&case.name, &case.expected) || request.span_mcp == Some(true)
                    })
                    || run.input.chars().count() > 4000
                    || run.output.chars().count() > 32000
                    || run.error.chars().count() > 2000
                    || request.question.chars().count() > 12000
                    || request
                        .quote
                        .as_ref()
                        .is_some_and(|q| q.chars().count() > 4000)
                    || (request.span_mcp == Some(true) && request.agent != Agent::Codex)
            })
        {
            return Err(Problem::invalid(
                "Check the agent context and last 10 tests.",
            ));
        }
        Ok(())
    }
}

impl super::Service {
    pub async fn profile(&self, store: &super::Store, id: &str) -> Outcome<serde_json::Value> {
        let (version, ledger) = super::ledger(store).await?;
        let profile = ledger
            .profiles
            .get(id)
            .ok_or(Problem(404, "Agent profile not found.".into()))?;
        let studio = store
            .stream_value::<Studio>(super::STREAM, &format!("studio/{id}"))
            .await?
            .unwrap_or_default();
        Ok(serde_json::json!({ "profile":profile, "studio":studio, "version":version }))
    }
}

pub(super) async fn save(
    store: &super::Store,
    version: u64,
    ledger: &mut super::Ledger,
    id: Option<String>,
    update: Option<Update>,
) -> Outcome<String> {
    let (profile, studio) = match update {
        Some(Update::Editor { profile, studio }) => {
            studio.validate()?;
            if studio
                .skill
                .as_ref()
                .is_some_and(|s| !s.valid() || s.agent != profile.agent)
            {
                return Err(Problem::invalid("Choose a skill for this provider."));
            }
            (Some(profile), Some(studio))
        }
        Some(Update::Template(p)) => (Some(p), None),
        None => (None, None),
    };
    let deleting = profile.is_none();
    let id = change(&mut ledger.profiles, id, profile)?;
    // Commit the head and just this profile's private row in the same ClickHouse block.
    let key = format!("studio/{id}");
    let mut before = BTreeMap::new();
    let mut after = BTreeMap::new();
    if deleting {
        before.insert(key, String::new());
    } else if let Some(data) = studio {
        after.insert(
            key,
            serde_json::to_string(&data).map_err(|_| Problem::invalid("Invalid test data."))?,
        );
    }
    store
        .commit_stream(super::STREAM, version, ledger, &before, &after)
        .await?;
    Ok(id)
}
