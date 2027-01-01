use super::{transport::Transport, Result, INTERRUPTED};
use serde_json::{json, Value};
use tokio::sync::{mpsc, oneshot};
use tokio::time::{timeout, Duration};

// Commands can have separate process groups. Let Codex stop the active turn before
// closing stdio, including when Axum drops the body halfway through an await.
pub enum Event {
    Protocol(Value),
    Activity(Value),
}

type SteeringMessage = (String, oneshot::Sender<bool>);
#[derive(Clone, Debug)]
pub(crate) struct Steering(mpsc::Sender<SteeringMessage>);

impl serde::Serialize for Steering {
    fn serialize<S: serde::Serializer>(
        &self,
        serializer: S,
    ) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_bool(!self.0.is_closed())
    }
}

impl Steering {
    pub(crate) fn relay() -> (Self, mpsc::Receiver<SteeringMessage>) {
        let (tx, rx) = mpsc::channel(4);
        (Self(tx), rx)
    }

    pub async fn send(&self, message: String) -> Result<()> {
        let (reply, received) = oneshot::channel();
        self.0
            .try_send((message, reply))
            .map_err(|_| "This turn is no longer accepting input.")?;
        match timeout(Duration::from_secs(45), received).await {
            Ok(Ok(true)) => Ok(()),
            Ok(Ok(false)) => {
                Err("Codex declined the input. Check the current turn before retrying.")
            }
            _ => Err("Could not confirm steering. Check the conversation before sending again."),
        }
    }
}

// Resume intentionally excludes transcript history. While holding the CLI
// thread guard, consume the last observed completion before starting another
// turn. A dropped start, interruption, restart or eviction loses the hint,
// never the persisted receipt. The owning run must independently match its ID.
#[derive(Default)]
pub(super) struct Completions(std::collections::HashMap<String, String>);

static COMPLETIONS: std::sync::LazyLock<std::sync::Mutex<Completions>> =
    std::sync::LazyLock::new(Default::default);

impl Completions {
    pub(super) fn take(&mut self, thread: &str, previous: Option<String>) -> Option<String> {
        let local = self.0.remove(thread);
        match (local, previous) {
            (Some(a), Some(b)) if a != b => None,
            (local, server) => server.or(local),
        }
    }

    pub(super) fn remember(&mut self, thread: &str, turn: &str) {
        if self.0.len() >= 512 {
            self.0.clear();
        }
        self.0.insert(thread.into(), turn.into());
    }
}

pub(super) fn total(event: &Value, thread: &str, turn: &str) -> Option<u64> {
    let params = &event["params"];
    if event.get("id").is_none()
        && event["method"] == "thread/tokenUsage/updated"
        && params["threadId"] == thread
        && params["turnId"] == turn
    {
        // "last" describes one model call, not necessarily this App Server turn.
        return params["tokenUsage"]["total"]["totalTokens"].as_u64();
    }
    None
}

pub struct Turn {
    tracker: Option<crate::factory::usage::Tracker>,
    baseline: Option<u64>,
    steering: Option<mpsc::Receiver<SteeringMessage>>,
    receipt: Option<SteeringMessage>,
    cli: Option<Transport>,
    guard: Option<super::ThreadGuard>,
    pending_tool: Option<Value>,
    thread: String,
    pub(super) model: String,
    effort: Option<String>,
    id: String,
}

impl Turn {
    pub fn new(
        cli: Transport,
        thread: String,
        model: String,
        effort: Option<String>,
        guard: Option<super::ThreadGuard>,
    ) -> Self {
        Self {
            tracker: None,
            baseline: None,
            cli: Some(cli),
            guard,
            steering: None,
            receipt: None,
            pending_tool: None,
            thread,
            model,
            effort,
            id: String::new(),
        }
    }
    pub(super) fn track(
        &mut self,
        tracker: crate::factory::usage::Tracker,
        binding: &super::FactoryThread,
        previous: Option<String>,
    ) {
        let prior = COMPLETIONS.lock().unwrap().take(&self.thread, previous);
        self.baseline = match binding {
            super::FactoryThread::New => Some(0),
            super::FactoryThread::Resume(_) => {
                prior.and_then(|id| tracker.previous(&self.thread, &id))
            }
            super::FactoryThread::Fork(_) => None,
        };
        self.tracker = Some(tracker);
    }

    pub fn steering(&mut self) -> (String, Steering) {
        let (tx, rx) = mpsc::channel(1);
        self.steering = Some(rx);
        (self.thread.clone(), Steering(tx))
    }

    pub async fn start(
        &mut self,
        request: u32,
        prompt: &Value,
        schema: Option<Value>,
    ) -> Result<super::Answer> {
        let mut params = json!({
            "threadId":self.thread,"model":self.model,"input":prompt
        });
        if let Some(effort) = &self.effort {
            params["effort"] = json!(effort);
        }
        if let Some(schema) = schema {
            params["outputSchema"] = schema;
        }
        let turn = self
            .cli
            .as_mut()
            .ok_or(INTERRUPTED)?
            .request(request, "turn/start", params)
            .await?;
        self.id = turn["turn"]["id"].as_str().ok_or(INTERRUPTED)?.to_owned();
        if let Some(tracker) = &mut self.tracker {
            if !super::valid_worker_id(&self.id) || !super::valid_worker_id(&self.thread) {
                return Err(INTERRUPTED);
            }
            tracker.start(
                &self.thread,
                &self.id,
                self.effort.as_deref(),
                self.baseline.take(),
            );
        }
        Ok(super::Answer::new(&self.id))
    }
    pub async fn next(
        &mut self,
        mcp: Option<&mut crate::mcp::Chat>,
        factory: Option<&mut crate::factory::tools::Tools>,
    ) -> Result<Event> {
        let cli = self.cli.as_mut().ok_or(INTERRUPTED)?;
        if mcp.is_none() && factory.is_none() {
            return cli.next().await.map(Event::Protocol);
        }
        if let Some(event) = self.pending_tool.take() {
            let (result, activity) = match (mcp, factory) {
                (Some(chat), None) => chat.call(&event["params"]).await?,
                (None, Some(tools)) => tools.call(&event["params"]).await?,
                _ => return Err(super::UNSAFE_SESSION),
            };
            cli.send(json!({"id":event["id"],"result":result})).await?;
            return Ok(Event::Activity(activity));
        }
        // Only race cancellation-safe line reads. Never discard an interleaved
        // tool request or assistant delta while waiting for the steer receipt.
        let event = loop {
            let event = if let Some(rx) = self.steering.as_mut().filter(|_| self.receipt.is_none())
            {
                tokio::select! {
                    event = cli.receive() => event?,
                    message = rx.recv() => {
                        let Some((text, receipt)) = message else {
                            self.steering = None;
                            continue;
                        };
                        if receipt.is_closed() { continue; }
                        cli.send(json!({"id":99,"method":"turn/steer","params":{
                            "threadId":self.thread, "expectedTurnId":self.id,
                            "input":[{"type":"text","text":text}]
                        }})).await?;
                        self.receipt = Some((text,receipt));
                        continue;
                    }
                }
            } else {
                cli.receive().await?
            };
            if event["id"] == 99 && event.get("method").is_none() {
                if let Some((text, reply)) = self.receipt.take() {
                    let accepted = event["result"]["turnId"] == self.id;
                    let _ = reply.send(accepted);
                    if accepted {
                        return Ok(Event::Activity(json!({"userInput":text})));
                    }
                }
                continue;
            }
            break event;
        };
        if event.get("id").is_none() || event.get("method").is_none() {
            let count = total(&event, &self.thread, &self.id);
            if let Some(tools) = factory {
                if let Some(count) = count {
                    tools.thread_tokens = Some(count);
                }
                let params = &event["params"];
                if event.get("id").is_none()
                    && params["threadId"] == self.thread
                    && params["turnId"] == self.id
                {
                    match event["method"].as_str() {
                        Some("thread/tokenUsage/updated") => {
                            tools.observe_context(&params["tokenUsage"]["last"])
                        }
                        Some("thread/compacted") => tools.context_compacted(),
                        Some("item/completed") if params["item"]["type"] == "contextCompaction" => {
                            tools.context_compacted()
                        }
                        _ => {}
                    }
                }
            }
            if let Some(count) = count {
                if let Some(tracker) = &mut self.tracker {
                    tracker.update(count);
                    tracker.details(&event["params"]["tokenUsage"]["total"]);
                }
            }
            let params = &event["params"];
            if event.get("id").is_none()
                && event["method"] == "turn/completed"
                && params["threadId"] == self.thread
                && params["turn"]["id"] == self.id
                && params["turn"]["status"] == "completed"
            {
                if let Some(tracker) = &self.tracker {
                    tracker.complete();
                    COMPLETIONS.lock().unwrap().remember(&self.thread, &self.id);
                }
            }
            return Ok(Event::Protocol(event));
        }
        let params = &event["params"];
        if event["method"] != "item/tool/call"
            || params["threadId"] != self.thread
            || params["turnId"] != self.id
        {
            return Err(super::UNSAFE_SESSION);
        }
        let activity = match (mcp, factory) {
            (Some(chat), None) => chat.begin(params)?,
            (None, Some(tools)) => {
                if tools.unavailable(params) {
                    let result = tools.rejection(
                        params,
                        "This tool is unavailable during this turn. Use only the permitted tools.",
                    );
                    cli.send(json!({"id":event["id"],"result":result})).await?;
                    return Ok(Event::Activity(json!({"status":"working"})));
                }
                // An invalid request has not executed. Let this same turn fix it.
                if let Some(error) = tools.correction_for(params) {
                    cli.send(json!({"id":event["id"],"result":tools.rejection(params,error)}))
                        .await?;
                    return Ok(Event::Activity(json!({"status":"working"})));
                }
                tools.begin(params)?
            }
            _ => return Err(super::UNSAFE_SESSION),
        };
        self.pending_tool = Some(event);
        Ok(Event::Activity(activity))
    }
    // Only expose the summary of a validated call on this thread and turn.
    // The worker owns the checkout and runs the checks before we acknowledge it.
    pub(super) fn checks(&self) -> Option<&str> {
        let p = &self.pending_tool.as_ref()?["params"];
        (p["tool"] == "run_checks")
            .then(|| p["arguments"]["summary"].as_str())
            .flatten()
    }

    pub(super) async fn reply_checks(&mut self, result: Value) -> Result<()> {
        self.checks().ok_or(super::UNSAFE_SESSION)?;
        let call = self.pending_tool.take().ok_or(INTERRUPTED)?;
        self.cli.as_mut().ok_or(INTERRUPTED)?.send(json!({
            "id":call["id"],"result":{"success":true,"contentItems":[{"type":"inputText","text":result.to_string()}]}
        })).await
    }

    pub fn finish(&mut self) {
        self.id.clear();
        self.steering = None;
        self.receipt = None;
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
        let guard = self.guard.take();
        if let Some(guard) = &guard {
            guard.mark_interrupting();
        }
        runtime.spawn(async move {
            // Keep cleanup and explicit reuse out until the interrupted writer stops.
            let _guard = guard;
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
            drop(cli);
        });
    }
}
