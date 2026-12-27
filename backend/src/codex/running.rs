use super::{transport::Transport, Result, INTERRUPTED};
use serde_json::{json, Value};
use tokio::time::{timeout, Duration};

// Commands can have separate process groups. Let Codex stop the active turn before
// closing stdio, including when Axum drops the body halfway through an await.
pub struct Turn {
    cli: Option<Transport>,
    thread: String,
    id: String,
}

impl Turn {
    pub fn new(cli: Transport, thread: &str, id: &str) -> Self {
        Self {
            cli: Some(cli),
            thread: thread.into(),
            id: id.into(),
        }
    }
    pub async fn next(&mut self) -> Result<Value> {
        self.cli.as_mut().ok_or(INTERRUPTED)?.next().await
    }
    pub fn finish(&mut self) {
        self.id.clear();
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        if self.id.is_empty() {
            return;
        }
        let Some(mut cli) = self.cli.take() else {
            return;
        };
        let Ok(runtime) = tokio::runtime::Handle::try_current() else {
            return;
        };
        let id = std::mem::take(&mut self.id);
        let thread = std::mem::take(&mut self.thread);
        runtime.spawn(async move {
            cli.stop_commands().await;
            let _ = timeout(Duration::from_secs(3), async {
                let params = json!({"threadId":thread,"turnId":id});
                cli.send(json!({"id":9,"method":"turn/interrupt","params":params}))
                    .await?;
                loop {
                    let event = cli.next().await?;
                    if event["method"] == "turn/completed" && event["params"]["turn"]["id"] == id {
                        return Ok::<(), &'static str>(());
                    }
                }
            })
            .await;
        });
    }
}
