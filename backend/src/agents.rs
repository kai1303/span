// Only these agents can receive Workspace input. Clients never supply a command or environment.
use crate::agent_cli::Cli;
use crate::codex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{env, os::unix::fs::PermissionsExt, path::PathBuf};

#[derive(Default, Clone, Copy, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Agent {
    #[default]
    Codex,
    Claude,
    Gemini,
    Opencode,
}
pub type Result<T> = std::result::Result<T, &'static str>;
impl Agent {
    pub const ALL: [Self; 4] = [Self::Codex, Self::Claude, Self::Gemini, Self::Opencode];
    pub fn reviewing(self) -> &'static str {
        match self {
            Self::Codex => "Reviewing with Codex",
            Self::Claude => "Reviewing with Claude Code",
            Self::Gemini => "Reviewing with Gemini CLI",
            Self::Opencode => "Reviewing with OpenCode",
        }
    }
    pub fn unavailable(self) -> &'static str {
        match self {
            Self::Codex=>"Install Codex and run codex login.",
            Self::Claude=>"Claude Code could not answer. Check claude auth login and your usage limit.",
            Self::Gemini=>"Gemini CLI could not answer. Sign in with gemini or configure GEMINI_API_KEY.",
            Self::Opencode=>"OpenCode could not answer. Check OpenAI access with opencode auth list and the selected model.",
        }
    }
    pub fn executable(self) -> Option<PathBuf> {
        let usable = |p: &PathBuf| {
            p.is_absolute()
                && p.metadata()
                    .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
        };
        if self == Self::Opencode && cfg!(all(target_os = "macos", target_arch = "aarch64")) {
            let bundled = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../node_modules/opencode-darwin-arm64/bin/opencode");
            if usable(&bundled) {
                return Some(bundled);
            }
        }
        let cmd = match self {
            Self::Codex => "codex",
            Self::Claude => "claude",
            Self::Gemini => "gemini",
            Self::Opencode => "opencode",
        };
        env::split_paths(&env::var_os("PATH")?)
            .map(|p| p.join(cmd))
            .find(usable)
    }
    pub fn catalog() -> Value {
        Value::Array(
            Self::ALL
                .into_iter()
                .map(
                    |a| json!({"id":a,"installed":a.executable().is_some(),"tools":a==Self::Codex}),
                )
                .collect(),
        )
    }
}

// The existing Codex adapter remains the only adapter with a verified file sandbox.
pub enum Session {
    Codex(Box<codex::Session>),
    ReadOnly(Box<Cli>),
}
impl Session {
    pub async fn start(
        agent: Agent,
        prompt: Value,
        input: Option<codex::files::Files>,
        space: &'static str,
        mcp: bool,
    ) -> Result<Self> {
        if agent == Agent::Codex {
            return Ok(Self::Codex(Box::new(
                codex::Session::start(prompt, input, space, mcp).await?,
            )));
        }
        if input.is_some() || mcp {
            return Err("Only Codex supports Tools. Turn off Tools before switching agents.");
        }
        Ok(Self::ReadOnly(Box::new(Cli::start(agent, prompt).await?)))
    }
    pub async fn next_event(&mut self) -> Result<Option<Value>> {
        match self {
            Self::Codex(s) => s.next_event().await,
            Self::ReadOnly(s) => s.next().await,
        }
    }
}
