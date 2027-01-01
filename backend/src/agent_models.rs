// Chat model discovery returns public display metadata only. Selection is scoped
// to an agent, never a command, provider override, or part of the prompt.
use crate::agents::{Agent, Result};
use serde::Serialize;
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};

pub const OPENAI_DEFAULT: &str = "openai/gpt-5.4";
pub const MISSING: &str = "This model is unavailable. Choose another model or Default.";
const FAILED: &str = "Could not load models. Retry or use Default.";

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    pub id: String,
    pub label: String,
    pub default: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub efforts: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_effort: Option<String>,
}

// App Server can add new levels. The live model's list is authoritative at turn start.
pub fn valid_effort(value: &str) -> bool {
    (1..=32).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
}

fn aliases(agent: Agent) -> &'static [(&'static str, &'static str)] {
    match agent {
        Agent::Claude => &[("sonnet", "Sonnet"), ("opus", "Opus"), ("haiku", "Haiku")],
        Agent::Gemini => &[
            ("pro", "Pro"),
            ("flash", "Flash"),
            ("flash-lite", "Flash Lite"),
        ],
        _ => &[],
    }
}

pub fn valid(agent: Agent, id: &str) -> bool {
    let slug = |s: &str| {
        s.len() <= 100
            && s.starts_with(|c: char| c.is_ascii_alphanumeric())
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"-._".contains(&c))
    };
    match agent {
        Agent::Codex => slug(id),
        Agent::Opencode => id.strip_prefix("openai/").is_some_and(|name| {
            slug(name)
                && (name.starts_with("gpt-")
                    || name.starts_with('o')
                        && name.as_bytes().get(1).is_some_and(u8::is_ascii_digit))
                && !name.starts_with("gpt-image-")
                && !name.starts_with("gpt-realtime-")
        }),
        _ => aliases(agent).iter().any(|(key, _)| *key == id),
    }
}

async fn discover(agent: Agent) -> Result<Vec<Model>> {
    let items = match agent {
        Agent::Codex => crate::codex::models::catalog().await?,
        Agent::Opencode => crate::agent_cli::openai_models()
            .await?
            .lines()
            .map(str::trim)
            .filter(|id| valid(agent, id))
            .map(|id| Model {
                id: id.into(),
                label: id.trim_start_matches("openai/").replacen("gpt-", "GPT-", 1),
                default: id == OPENAI_DEFAULT,
                ..Model::default()
            })
            .collect(),
        _ => unreachable!(),
    };
    if items.is_empty() {
        return Err(FAILED);
    }
    Ok(items)
}

// Coalesce CLI startup across chat windows. While pending the REST resource
// returns 202, and the existing default remains usable without waiting.
enum State {
    Loading,
    Ready(Instant, Result<Vec<Model>>),
}
pub fn catalog(agent: Agent) -> Result<Option<Vec<Model>>> {
    static CODEX: Mutex<Option<State>> = Mutex::new(None);
    static OPENCODE: Mutex<Option<State>> = Mutex::new(None);
    let cache = match agent {
        Agent::Codex => &CODEX,
        Agent::Opencode => &OPENCODE,
        _ => {
            return Ok(Some(
                aliases(agent)
                    .iter()
                    .map(|&(id, label)| Model {
                        id: id.into(),
                        label: label.into(),
                        default: false,
                        ..Model::default()
                    })
                    .collect(),
            ))
        }
    };
    let mut state = cache.lock().unwrap();
    match state.as_ref() {
        Some(State::Loading) => return Ok(None),
        Some(State::Ready(at, result))
            if at.elapsed() < Duration::from_secs(if result.is_ok() { 300 } else { 2 }) =>
        {
            return result.clone().map(Some)
        }
        _ => {}
    }
    *state = Some(State::Loading);
    tokio::spawn(async move {
        let result = tokio::time::timeout(Duration::from_secs(8), discover(agent))
            .await
            .unwrap_or(Err(FAILED))
            .map_err(|_| FAILED);
        *cache.lock().unwrap() = Some(State::Ready(Instant::now(), result));
    });
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scopes_cli_arguments_to_the_agent() {
        for agent in Agent::ALL {
            for id in ["", "--help", "a b", "x\ny", "../../other", "anthropic/opus"] {
                assert!(!valid(agent, id));
            }
        }
        assert!(valid(Agent::Claude, "sonnet"));
        assert!(!valid(Agent::Gemini, "sonnet"));
        assert!(valid(Agent::Gemini, "flash-lite"));
        assert!(valid(Agent::Opencode, OPENAI_DEFAULT));
        assert!(!valid(Agent::Opencode, "openai/gpt-image-2"));
        assert!(!valid(Agent::Opencode, "openai/text-embedding-3-small"));
        assert!(!valid(Agent::Codex, OPENAI_DEFAULT));
    }
}
