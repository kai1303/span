use super::{transport::Transport, Result, INTERRUPTED};
use serde_json::{json, Value};
use tokio::time::{timeout, Duration};

// Commands can have separate process groups. Let Codex stop the active turn before
// closing stdio, including when Axum drops the body halfway through an await.
pub enum Event {
    Protocol(Value),
    Tool(Value),
}

pub struct Turn {
    cli: Option<Transport>,
    pending_tool: Option<Value>,
    thread: String,
    id: String,
}

impl Turn {
    pub fn new(cli: Transport, thread: &str, id: &str) -> Self {
        Self {
            cli: Some(cli),
            pending_tool: None,
            thread: thread.into(),
            id: id.into(),
        }
    }
    pub async fn next(&mut self, mcp: Option<&mut crate::mcp::Chat>) -> Result<Event> {
        let cli = self.cli.as_mut().ok_or(INTERRUPTED)?;
        let Some(chat) = mcp else {
            return cli.next().await.map(Event::Protocol);
        };
        if let Some(event) = self.pending_tool.take() {
            let (result, activity) = chat.call(&event["params"]).await?;
            cli.send(json!({"id":event["id"],"result":result})).await?;
            return Ok(Event::Tool(activity));
        }
        let event = cli.receive().await?;
        if event.get("id").is_none() || event.get("method").is_none() {
            return Ok(Event::Protocol(event));
        }
        let params = &event["params"];
        if event["method"] != "item/tool/call"
            || params["threadId"] != self.thread
            || params["turnId"] != self.id
        {
            return Err(super::UNSAFE_SESSION);
        }
        let activity = chat.begin(params)?;
        self.pending_tool = Some(event);
        Ok(Event::Tool(activity))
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
