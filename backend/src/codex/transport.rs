use super::{files, policy, Result, INTERRUPTED};
use serde_json::{json, Value};
use std::os::unix::fs::PermissionsExt;
use std::{env, process::Stdio};
use tempfile::TempDir;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdin, ChildStdout, Command},
};

const DENIED: &str = "Codex requested an action outside this session’s permissions.";
pub(super) const REJECTED: &str =
    "Codex could not start the session. Check your CLI version and sign-in.";

// Classify locally. RPC diagnostics can contain paths, prompts or credentials.
fn rejection(error: &Value) -> &'static str {
    let message = error["message"]
        .as_str()
        .unwrap_or_default()
        .to_ascii_lowercase();
    let mentions = |patterns: &[&str]| patterns.iter().any(|s| message.contains(s));
    if error["code"] == 401
        || mentions(&[
            "unauthorized",
            "authentication failed",
            "sign-in required",
            "not logged in",
            "authentication required",
            "not authenticated",
            "sign in",
            "invalid api key",
        ])
    {
        super::LOGIN
    } else if error["code"] == 429 || mentions(&["rate limit", "too many requests"]) {
        super::RATE_LIMITED
    } else if error["code"] == 403 || mentions(&["forbidden", "permission denied"]) {
        DENIED
    } else if mentions(&[
        "network is unreachable",
        "network connection lost",
        "network connection was interrupted",
        "internet connection appears to be offline",
        "network changed",
        "network connection was lost",
        "network is down",
        "connection reset",
        "connection timed out",
        "failed to lookup address",
        "dns error",
        "error sending request",
        "err_internet_disconnected",
        "err_network_changed",
    ]) {
        super::NETWORK
    } else {
        REJECTED
    }
}

#[test]
fn startup_errors_are_sanitized_and_classified() {
    assert_eq!(
        rejection(&json!({"message":"DNS error for private.host"})),
        super::NETWORK
    );
    assert_eq!(
        rejection(&json!({"code":401,"message":"error sending request"})),
        super::LOGIN
    );
    assert_eq!(rejection(&json!({"code":429})), super::RATE_LIMITED);
    assert_eq!(rejection(&json!({"message":"permission denied"})), DENIED);
    assert_eq!(rejection(&json!({"message":"private data"})), REJECTED);
}

// Each response owns a single stdio session. Canceling the HTTP stream drops this process.
pub struct Transport {
    child: Child,
    input: ChildStdin,
    output: Lines<BufReader<ChildStdout>>,
    pub directory: TempDir,
    pub(super) previous_turn: Option<String>,
    pub(super) opening: Option<super::WorkerOpening>,
}

impl Transport {
    pub fn spawn(input: Option<&files::Files>, tools: bool) -> Result<Self> {
        let directory = tempfile::Builder::new()
            .permissions(std::fs::Permissions::from_mode(0o700))
            .tempdir()
            .map_err(|_| INTERRUPTED)?;
        if let Some(files) = input {
            files::write(directory.path(), files).map_err(|_| files::INVALID)?;
        }
        let program = crate::agents::Agent::Codex
            .executable()
            .ok_or("Install Codex desktop or the Codex CLI.")?;
        let mut command = Command::new(program);
        command.process_group(0);
        command
            .args(["app-server", "--stdio"])
            .current_dir(directory.path())
            .env_clear()
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        for key in ["HOME", "PATH", "TMPDIR", "CODEX_HOME", "USER", "LANG"] {
            if let Some(value) = env::var_os(key) {
                command.env(key, value);
            }
        }
        for feature in [
            "apps",
            "plugins",
            "memories",
            "hooks",
            "multi_agent",
            "browser_use",
            "computer_use",
            "image_generation",
            "unified_exec",
            "shell_snapshot",
            "skill_search",
            "js_repl",
            "code_mode",
        ] {
            command.arg("-c").arg(format!("features.{feature}=false"));
        }
        for flag in [
            r#"web_search="disabled""#,
            "project_doc_max_bytes=0",
            r#"history.persistence="none""#,
            r#"model_provider="openai""#,
            r#"approval_policy="never""#,
        ] {
            command.arg("-c").arg(flag);
        }
        policy::configure(&mut command, tools);
        let mut child = command.spawn().map_err(|_| {
            "Cannot start Codex. Install the Codex CLI on the API machine and check PATH."
        })?;
        Ok(Self {
            input: child.stdin.take().ok_or(INTERRUPTED)?,
            output: BufReader::new(child.stdout.take().ok_or(INTERRUPTED)?).lines(),
            child,
            directory,
            previous_turn: None,
            opening: None,
        })
    }

    pub async fn initialize(&mut self) -> Result<()> {
        self.request(1,"initialize",json!({
            "clientInfo":{"name":"workspace_agent","title":"Workspace Agent","version":env!("CARGO_PKG_VERSION")},
            "capabilities":{"experimentalApi":true}
        })).await?;
        self.send(json!({"method":"initialized","params":{}}))
            .await?;
        Ok(())
    }

    pub async fn stop_commands(&self) {
        if let Some(pid) = self.child.id() {
            let _ = tokio::task::spawn_blocking(move || super::cleanup::stop_commands(pid)).await;
        }
    }

    pub async fn send(&mut self, event: Value) -> Result<()> {
        let mut data = event.to_string();
        data.push('\n');
        self.input
            .write_all(data.as_bytes())
            .await
            .map_err(|_| INTERRUPTED)
    }

    pub(super) async fn receive(&mut self) -> Result<Value> {
        let line = self
            .output
            .next_line()
            .await
            .map_err(|_| INTERRUPTED)?
            .ok_or(INTERRUPTED)?;
        let event: Value = serde_json::from_str(&line).map_err(|_| INTERRUPTED)?;
        Ok(event)
    }

    pub async fn next(&mut self) -> Result<Value> {
        let event = self.receive().await?;
        if event.get("method").is_some() && event.get("id").is_some() {
            return Err(DENIED);
        }
        Ok(event)
    }

    pub async fn request(&mut self, id: u32, method: &str, params: Value) -> Result<Value> {
        self.send(json!({"id":id,"method":method,"params":params}))
            .await?;
        loop {
            let mut event = self.next().await?;
            if event["id"] == id {
                if event.get("error").is_some() {
                    return Err(rejection(&event["error"]));
                }
                return event.get_mut("result").map(Value::take).ok_or(INTERRUPTED);
            }
        }
    }

    // Use distinct request IDs: a late reply must never satisfy a subsequent request.
    pub(super) async fn lifecycle(
        &mut self,
        id: u32,
        method: &'static str,
        params: Value,
    ) -> Result<Option<Value>> {
        use tokio::time::{timeout, Duration};
        match timeout(Duration::from_secs(2), self.request(id, method, params)).await {
            Ok(Ok(reply)) => return Ok(Some(reply)),
            Ok(Err(DENIED)) => return Err(DENIED),
            Ok(Err(_)) => eprintln!("Factory: Codex {method} unavailable"),
            Err(_) => eprintln!("Factory: Codex {method} timed out"),
        }
        Ok(None)
    }
}

// Stop the app-server and its child commands when the client disconnects.
impl Drop for Transport {
    fn drop(&mut self) {
        use rustix::process::{kill_process_group, Pid, Signal};
        if let Some(pid) = self.child.id().and_then(|id| Pid::from_raw(id as i32)) {
            let _ = kill_process_group(pid, Signal::KILL);
        }
    }
}

#[cfg(test)]
impl Transport {
    // One canned reply per request; null simulates a missing reply or notification.
    pub(super) fn fake(replies: &[Value]) -> Self {
        let directory = tempfile::tempdir().unwrap();
        let mut data = String::new();
        for reply in replies {
            if !reply.is_null() {
                data.push_str(&reply.to_string());
            }
            data.push('\n');
        }
        std::fs::write(directory.path().join("replies"), data).unwrap();
        let mut child = Command::new("/bin/sh")
            .arg("-c")
            .arg(
                r#"while IFS= read -r request; do
                    printf '%s\n' "$request" >> requests
                    IFS= read -r reply <&3 || exit
                    if [ -n "$reply" ]; then printf '%s\n' "$reply"; fi
                done 3<replies"#,
            )
            .env_clear()
            .current_dir(directory.path())
            .process_group(0)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        Self {
            input: child.stdin.take().unwrap(),
            output: BufReader::new(child.stdout.take().unwrap()).lines(),
            child,
            directory,
            previous_turn: None,
            opening: None,
        }
    }

    pub(super) fn requests(&self) -> Vec<Value> {
        std::fs::read_to_string(self.directory.path().join("requests"))
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }
}
