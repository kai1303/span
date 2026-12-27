use crate::{
    agent::instructions,
    agents::{Agent, Result},
};
use serde_json::{json, Value};
use std::{
    env, fs,
    os::unix::fs::symlink,
    path::{Path, PathBuf},
    process::Stdio,
};
use tempfile::TempDir;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdout, Command},
};

const FAILED: &str = "The selected agent stopped responding. Check its connection and try again.";
const BLOCKED: &str =
    "This agent requested a tool during a read-only session. The request was stopped.";
const LIMIT: usize = 2_000_000;

fn inherit(cmd: &mut Command, keys: &[&str]) {
    for key in keys {
        if let Some(value) = env::var_os(key) {
            cmd.env(key, value);
        }
    }
}
fn link_auth(from: PathBuf, to: &Path) -> Result<()> {
    if from.is_file() {
        fs::create_dir_all(to.parent().ok_or(FAILED)?).map_err(|_| FAILED)?;
        symlink(from, to).map_err(|_| FAILED)?;
    }
    Ok(())
}
fn configure(agent: Agent, cmd: &mut Command, root: &Path) -> Result<()> {
    let home = PathBuf::from(env::var_os("HOME").ok_or(FAILED)?);
    let cwd = root.join("turn");
    fs::create_dir(&cwd).map_err(|_| FAILED)?;
    cmd.env_clear()
        .current_dir(&cwd)
        .env("HOME", root)
        .env("TMPDIR", root)
        .env("NO_COLOR", "1")
        .env("XDG_CONFIG_HOME", root.join("config"))
        .env("XDG_CACHE_HOME", root.join("cache"))
        .env("XDG_DATA_HOME", root.join("data"))
        .env("XDG_STATE_HOME", root.join("state"));
    inherit(cmd, &["PATH", "USER", "LANG"]);
    match agent {
        Agent::Claude => {
            // Preserve CLI/Keychain sign-in, with user settings, plugins, hooks and tools disabled.
            cmd.env("HOME",home).env("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC","1")
              .args(["--print","--verbose","--output-format","stream-json","--include-partial-messages",
              "--no-session-persistence","--disable-slash-commands","--setting-sources","","--strict-mcp-config",
              "--mcp-config",r#"{"mcpServers":{}}"#,"--tools","","--settings",
              r#"{"disableAllHooks":true,"autoMemoryEnabled":false,"permissions":{"defaultMode":"dontAsk"}}"#]);
            inherit(
                cmd,
                &[
                    "ANTHROPIC_API_KEY",
                    "CLAUDE_CODE_OAUTH_TOKEN",
                    "CLAUDE_CONFIG_DIR",
                ],
            );
        }
        Agent::Gemini => {
            let credentials = env::var_os("GEMINI_CLI_HOME")
                .map(PathBuf::from)
                .unwrap_or(home)
                .join(".gemini");
            let dir = root.join(".gemini");
            fs::create_dir(&dir).map_err(|_| FAILED)?;
            let use_key = env::var_os("GEMINI_API_KEY").is_some();
            if !use_key {
                for file in ["oauth_creds.json", "google_accounts.json"] {
                    link_auth(credentials.join(file), &dir.join(file))?;
                }
            }
            let settings = json!({"security":{"auth":{"selectedType":if use_key {"gemini-api-key"} else {"oauth-personal"}}},
              "hooksConfig":{"enabled":false},"tools":{"core":[]},"telemetry":{"enabled":false},"general":{"sessionRetention":{"enabled":false}}});
            fs::write(dir.join("settings.json"), settings.to_string()).map_err(|_| FAILED)?;
            let policy = root.join("readonly.toml");
            fs::write(
                &policy,
                "[[rule]]\ntoolName = \"*\"\ndecision = \"deny\"\npriority = 999\n",
            )
            .map_err(|_| FAILED)?;
            cmd.env("GEMINI_CLI_HOME", root)
                .env("GEMINI_CLI_NO_RELAUNCH", "true")
                .arg("--admin-policy")
                .arg(policy)
                .args([
                    "--extensions",
                    "none",
                    "--allowed-mcp-server-names",
                    "workspace-disabled",
                    "--output-format",
                    "stream-json",
                    "--prompt",
                    "Answer the supplied JSON request using only its contents.",
                ]);
            inherit(cmd, &["GEMINI_API_KEY", "GOOGLE_CLOUD_PROJECT"]);
        }
        Agent::Opencode => {
            let data = env::var_os("XDG_DATA_HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|| home.join(".local/share"));
            link_auth(
                data.join("opencode/auth.json"),
                &root.join("data/opencode/auth.json"),
            )?;
            let config = json!({"permission":{"*":"deny"},"share":"disabled","autoupdate":false,
                "enabled_providers":["openai"],"agent":{"workspace":{"mode":"primary","permission":{"*":"deny"}}}});
            cmd.env("OPENCODE_CONFIG_CONTENT", config.to_string())
                .env("OPENCODE_DISABLE_PROJECT_CONFIG", "1")
                .env("OPENCODE_DISABLE_CLAUDE_CODE", "1")
                .env("OPENCODE_DISABLE_EXTERNAL_SKILLS", "1")
                .env("OPENCODE_DISABLE_AUTOUPDATE", "1")
                .env("OPENCODE_DISABLE_MODELS_FETCH", "1")
                .args([
                    "run",
                    "--pure",
                    "--format",
                    "json",
                    "--agent",
                    "workspace",
                    "--title",
                    "Workspace",
                    "--model",
                    "openai/gpt-5.4",
                ]);
            inherit(cmd, &["OPENAI_API_KEY"]);
        }
        Agent::Codex => return Err(FAILED),
    }
    Ok(())
}

pub struct Cli {
    child: Child,
    lines: Lines<BufReader<ChildStdout>>,
    _root: TempDir,
    agent: Agent,
    emitted: bool,
    complete: bool,
    bytes: usize,
}
impl Cli {
    pub async fn start(agent: Agent, prompt: Value) -> Result<Self> {
        let executable = agent.executable().ok_or(agent.unavailable())?;
        Self::spawn(agent, prompt, executable).await
    }
    async fn spawn(agent: Agent, prompt: Value, executable: PathBuf) -> Result<Self> {
        let root = tempfile::Builder::new()
            .permissions(std::os::unix::fs::PermissionsExt::from_mode(0o700))
            .tempdir()
            .map_err(|_| FAILED)?;
        let mut cmd = Command::new(executable);
        configure(agent, &mut cmd, root.path())?;
        let mut child = cmd
            .process_group(0)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|_| agent.unavailable())?;
        let lines = BufReader::new(child.stdout.take().ok_or(FAILED)?).lines();
        let mut input = child.stdin.take().ok_or(FAILED)?;
        let request = json!({"instructions":instructions(false),"request":prompt}).to_string();
        input
            .write_all(request.as_bytes())
            .await
            .map_err(|_| agent.unavailable())?;
        drop(input);
        Ok(Self {
            child,
            lines,
            _root: root,
            agent,
            emitted: false,
            complete: false,
            bytes: 0,
        })
    }
    pub async fn next(&mut self) -> Result<Option<Value>> {
        while let Some(line) = self.lines.next_line().await.map_err(|_| FAILED)? {
            self.bytes += line.len();
            if self.bytes > LIMIT {
                return Err(FAILED);
            }
            let Ok(event) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if let Some(text) = decode(self.agent, &event, self.emitted, &mut self.complete)? {
                if text.is_empty() {
                    continue;
                }
                self.emitted |= !text.trim().is_empty();
                return Ok(Some(json!({"text":text})));
            }
        }
        if !self.child.wait().await.map_err(|_| FAILED)?.success()
            || !self.emitted
            || !self.complete
        {
            return Err(self.agent.unavailable());
        }
        Ok(None)
    }
}

// Whitelist public response fields. Never pass through raw events, thinking, tool output or stderr.
fn decode(agent: Agent, v: &Value, emitted: bool, complete: &mut bool) -> Result<Option<String>> {
    let kind = v["type"].as_str().unwrap_or_default();
    if matches!(kind, "tool_use" | "tool_result")
        || v.pointer("/event/content_block/type")
            .is_some_and(|s| s == "tool_use")
    {
        return Err(BLOCKED);
    }
    if kind == "error" || v["is_error"] == true || v["status"] == "error" {
        return Err(agent.unavailable());
    }
    let text = match (agent, kind) {
        (Agent::Claude, "stream_event") if v["event"]["delta"]["type"] == "text_delta" => {
            v["event"]["delta"]["text"].as_str()
        }
        (Agent::Claude, "result") if v["subtype"] == "success" => {
            *complete = true;
            if emitted {
                None
            } else {
                v["result"].as_str()
            }
        }
        (Agent::Gemini, "message") if v["role"] == "assistant" => v["content"].as_str(),
        (Agent::Gemini, "result") if v["status"] == "success" => {
            *complete = true;
            None
        }
        (Agent::Opencode, "text") if v["part"]["type"] == "text" => v["part"]["text"].as_str(),
        (Agent::Opencode, "step_finish") if v["part"]["reason"] == "stop" => {
            *complete = true;
            None
        }
        _ => None,
    };
    Ok(text.map(str::to_owned))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn only_public_answer_events_are_forwarded() {
        for agent in Agent::ALL {
            let mut done = false;
            for kind in [
                "reasoning",
                "thinking",
                "system",
                "assistant",
                "tool_result_metadata",
            ] {
                assert!(decode(
                    agent,
                    &json!({"type":kind,"text":"private","part":{"text":"private"}}),
                    false,
                    &mut done
                )
                .unwrap()
                .is_none());
            }
            assert_eq!(
                decode(agent, &json!({"type":"tool_use"}), false, &mut done),
                Err(BLOCKED)
            );
            assert_eq!(
                decode(
                    agent,
                    &json!({"type":"error","message":"sensitive"}),
                    false,
                    &mut done
                ),
                Err(agent.unavailable())
            );
        }
    }

    #[tokio::test]
    async fn synthetic_cli_streams_receive_requests_on_stdin_and_clean_up() {
        let folder = tempfile::tempdir().unwrap();
        let exe = folder.path().join("fixture");
        for (agent, events) in [
            (
                Agent::Claude,
                vec![
                    json!({"type":"stream_event","event":{"delta":{"type":"thinking_delta","thinking":"private"}}}),
                    json!({"type":"stream_event","event":{"delta":{"type":"text_delta","text":"OK"}}}),
                    json!({"type":"result","subtype":"success","result":"OK"}),
                ],
            ),
            (
                Agent::Gemini,
                vec![
                    json!({"type":"message","role":"user","content":"private"}),
                    json!({"type":"message","role":"assistant","content":"OK"}),
                    json!({"type":"result","status":"success"}),
                ],
            ),
            (
                Agent::Opencode,
                vec![
                    json!({"type":"reasoning","part":{"type":"reasoning","text":"private"}}),
                    json!({"type":"text","part":{"type":"text","text":"OK"}}),
                    json!({"type":"step_finish","part":{"reason":"stop"}}),
                ],
            ),
        ] {
            let response = events
                .iter()
                .map(Value::to_string)
                .collect::<Vec<_>>()
                .join("\n");
            let script = format!(
                r#"#!/bin/sh
case "$*" in *fixture-question*) exit 2;; esac
grep -q fixture-question || exit 3
cat <<'END'
{response}
END
"#
            );
            fs::write(&exe, script).unwrap();
            fs::set_permissions(&exe, fs::Permissions::from_mode(0o700)).unwrap();
            let mut session =
                Cli::spawn(agent, json!({"question":"fixture-question"}), exe.clone())
                    .await
                    .unwrap();
            let root = session._root.path().to_owned();
            assert_eq!(session.next().await.unwrap(), Some(json!({"text":"OK"})));
            assert!(session.next().await.unwrap().is_none());
            drop(session);
            assert!(!root.exists());
        }
    }
}
