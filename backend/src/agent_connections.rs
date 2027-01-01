// Local setup only. Never send a prompt or expose credentials or CLI output to the browser.
use crate::agents::Agent;
use serde_json::{json, Value};
use std::{
    env,
    path::{Path, PathBuf},
    process::Stdio,
    sync::Mutex,
    time::{Duration, Instant},
};
use tokio::{fs, process::Command, time::timeout};

fn configured(key: &str) -> bool {
    env::var(key).is_ok_and(|value| !value.trim().is_empty())
}

fn credentials(agent: Agent, auth: &Value) -> bool {
    let has = |value: &Value, key: &str| value[key].as_str().is_some_and(|s| !s.trim().is_empty());
    match agent {
        Agent::Claude => auth["loggedIn"] == true,
        Agent::Gemini => has(auth, "refresh_token") || has(auth, "access_token"),
        Agent::Opencode => {
            let openai = &auth["openai"];
            match openai["type"].as_str() {
                Some("api") => has(openai, "key"),
                Some("oauth") => has(openai, "access") || has(openai, "refresh"),
                _ => false,
            }
        }
        Agent::Codex => false, // Codex reports sign-in as plain text.
    }
}

async fn file_auth(agent: Agent, path: PathBuf) -> bool {
    if !fs::metadata(&path)
        .await
        .is_ok_and(|m| m.is_file() && m.len() <= 1_048_576)
    {
        return false;
    }
    let Ok(bytes) = fs::read(path).await else {
        return false;
    };
    serde_json::from_slice(&bytes).is_ok_and(|auth| credentials(agent, &auth))
}

async fn signed_in(agent: Agent, program: PathBuf) -> bool {
    let mut command = Command::new(program);
    command
        .env_clear()
        .current_dir(env::temp_dir())
        .stdin(Stdio::null())
        .kill_on_drop(true);
    for key in [
        "HOME",
        "USER",
        "PATH",
        "LANG",
        "TMPDIR",
        "CLAUDE_CONFIG_DIR",
        "CODEX_HOME",
    ] {
        if let Some(value) = env::var_os(key) {
            command.env(key, value);
        }
    }
    match agent {
        Agent::Claude => command
            .env("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1")
            .args(["auth", "status", "--json"]),
        Agent::Codex => command.args(["login", "status"]),
        _ => return false,
    };
    let Ok(Ok(output)) = timeout(Duration::from_secs(4), command.output()).await else {
        return false;
    };
    if !output.status.success() {
        return false;
    }
    if agent == Agent::Codex {
        return [&output.stderr, &output.stdout]
            .into_iter()
            .any(|text| String::from_utf8_lossy(text).contains("Logged in using ChatGPT"));
    }
    serde_json::from_slice(&output.stdout).is_ok_and(|auth| credentials(agent, &auth))
}

// Share a single in-flight status check across both workspaces. CLI startup can
// take a second, so report pending while the other agents are available.
fn cli_status(agent: Agent, program: PathBuf) -> Option<bool> {
    type Check = Mutex<Option<(Instant, Option<bool>)>>;
    static CODEX: Check = Mutex::new(None);
    static CLAUDE: Check = Mutex::new(None);
    let cache = if agent == Agent::Codex {
        &CODEX
    } else {
        &CLAUDE
    };
    let mut state = cache.lock().unwrap();
    if let Some((at, result)) = *state {
        if at.elapsed() < Duration::from_secs(15) {
            return result;
        }
    }
    *state = Some((Instant::now(), None));
    tokio::spawn(async move {
        let result = signed_in(agent, program).await;
        *cache.lock().unwrap() = Some((Instant::now(), Some(result)));
    });
    None
}

async fn connected(agent: Agent, program: PathBuf, home: &Path) -> Option<bool> {
    let folder = |key: &str, default: &str| {
        env::var_os(key)
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(default))
    };
    match agent {
        Agent::Claude
            if configured("ANTHROPIC_API_KEY") || configured("CLAUDE_CODE_OAUTH_TOKEN") =>
        {
            Some(true)
        }
        Agent::Codex | Agent::Claude => cli_status(agent, program),
        Agent::Gemini => Some(
            configured("GEMINI_API_KEY")
                || file_auth(
                    agent,
                    folder("GEMINI_CLI_HOME", "").join(".gemini/oauth_creds.json"),
                )
                .await,
        ),
        Agent::Opencode => Some(
            configured("OPENAI_API_KEY")
                || file_auth(
                    agent,
                    folder("XDG_DATA_HOME", ".local/share").join("opencode/auth.json"),
                )
                .await,
        ),
    }
}

pub async fn catalog() -> Value {
    let home = env::var_os("HOME").map(PathBuf::from);
    let mut agents = Vec::new();
    for agent in Agent::ALL {
        let program = agent.executable();
        let installed = program.is_some();
        let status = match (program, home.as_deref()) {
            (Some(program), Some(home)) => connected(agent, program, home).await,
            _ => Some(false),
        };
        agents.push(json!({
            "id": agent, "installed": installed, "connected": status == Some(true),
            "checking": status.is_none(), "tools": agent == Agent::Codex,
        }));
    }
    Value::Array(agents)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credentials_match_the_provider_used_by_chat() {
        for agent in Agent::ALL {
            assert!(!credentials(agent, &Value::Null));
            assert!(!credentials(agent, &json!({})));
        }
        assert!(credentials(Agent::Claude, &json!({"loggedIn":true})));
        assert!(!credentials(Agent::Claude, &json!({"loggedIn":false})));
        assert!(credentials(
            Agent::Gemini,
            &json!({"refresh_token":"sample"})
        ));
        assert!(!credentials(Agent::Gemini, &json!({"refresh_token":" "})));
        let api = json!({"type":"api","key":"sample"});
        assert!(!credentials(Agent::Opencode, &json!({"anthropic":api})));
        assert!(credentials(Agent::Opencode, &json!({"openai":api})));
        assert!(credentials(
            Agent::Opencode,
            &json!({"openai":{"type":"oauth","refresh":"sample"}})
        ));
    }
}
