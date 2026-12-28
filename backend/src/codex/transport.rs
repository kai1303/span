use super::{files, policy, Result, INTERRUPTED};
use serde_json::{json, Value};
use std::os::unix::fs::PermissionsExt;
use std::{env, process::Stdio};
use tempfile::TempDir;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdin, ChildStdout, Command},
};

// Each response owns a single stdio session. Canceling the HTTP stream drops this process.
pub struct Transport {
    child: Child,
    input: ChildStdin,
    output: Lines<BufReader<ChildStdout>>,
    pub directory: TempDir,
}

impl Transport {
    pub fn spawn(input: Option<&files::Files>) -> Result<Self> {
        let directory = tempfile::Builder::new()
            .permissions(std::fs::Permissions::from_mode(0o700))
            .tempdir()
            .map_err(|_| INTERRUPTED)?;
        if let Some(files) = input {
            files::write(directory.path(), files).map_err(|_| files::INVALID)?;
        }
        let mut command = Command::new("codex");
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
        policy::configure(&mut command, input.is_some());
        let mut child = command.spawn().map_err(|_| {
            "Cannot start Codex. Install the Codex CLI on the API machine and check PATH."
        })?;
        Ok(Self {
            input: child.stdin.take().ok_or(INTERRUPTED)?,
            output: BufReader::new(child.stdout.take().ok_or(INTERRUPTED)?).lines(),
            child,
            directory,
        })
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
            return Err("Codex requested an action outside this session’s permissions.");
        }
        Ok(event)
    }

    pub async fn request(&mut self, id: u32, method: &str, params: Value) -> Result<Value> {
        self.send(json!({"id":id,"method":method,"params":params}))
            .await?;
        loop {
            let mut event = self.next().await?;
            if event["id"] == id {
                return event.get_mut("result").map(Value::take).ok_or(
                    "Codex could not start the session. Check your CLI version and sign-in.",
                );
            }
        }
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
