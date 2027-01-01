mod activity;
mod cleanup;
mod events;
pub(crate) mod files;
pub(crate) mod images;
mod lifecycle;
pub(crate) mod models;
mod policy;
pub(crate) use policy::{FILESYSTEM as WORKSPACE_POLICY, PROFILE as WORKSPACE_PROFILE};
mod publish;
mod running;
pub(crate) mod skills;
mod snapshot;
mod transport;

use crate::agent::instructions;
use events::Answer;
pub(crate) use lifecycle::{archive_workers, valid_worker_id};
use serde_json::{json, Map, Value};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use transport::Transport;

pub(crate) const CODING_COMPACT_TOKENS: u64 = 80_000;

type Result<T> = std::result::Result<T, &'static str>;
pub(crate) const NETWORK: &str = "Codex could not connect. Check your network and retry.";
const INTERRUPTED: &str = "Codex stopped responding. Please try again.";
pub(crate) const RATE_LIMITED: &str = "Codex is rate limited. Wait a minute before trying again.";
const LOGIN: &str = "Sign in with ChatGPT using codex login, then retry.";
const UNAVAILABLE: &str = "No default model is available for this Codex account.";
const UNSAFE_SESSION: &str = "Codex could not verify the restricted session. No commands were run.";

// Only a rejected RPC or a transport loss before a verified worker opens
// can be retried. A lost turn/start acknowledgement may mean work already ran.
pub(crate) fn retryable_start(error: &str, opened: bool) -> bool {
    error == NETWORK || error == transport::REJECTED || (!opened && error == INTERRUPTED)
}

#[test]
fn retry_only_pre_turn_interruptions_or_explicit_rejections() {
    assert!(retryable_start(transport::REJECTED, true));
    assert!(retryable_start(INTERRUPTED, false));
    assert!(!retryable_start(INTERRUPTED, true));
    assert!(!retryable_start(UNSAFE_SESSION, false));
    assert!(!retryable_start("Sign-in required", false));
}

// Two app-server processes must never append to the same rollout concurrently.
#[derive(Default)]
struct ThreadLock {
    writer: Arc<tokio::sync::Mutex<()>>,
    interrupting: AtomicBool,
}

pub(crate) struct ThreadGuard {
    _writer: tokio::sync::OwnedMutexGuard<()>,
    lock: Arc<ThreadLock>,
}

impl ThreadGuard {
    fn mark_interrupting(&self) {
        self.lock.interrupting.store(true, Ordering::Release);
    }
}

async fn thread_lock(id: &str) -> Arc<ThreadLock> {
    use std::{
        collections::HashMap,
        sync::{LazyLock, Weak},
    };
    use tokio::sync::Mutex;
    static LOCKS: LazyLock<Mutex<HashMap<String, Weak<ThreadLock>>>> =
        LazyLock::new(Default::default);
    let mut locks = LOCKS.lock().await;
    locks.retain(|_, lock| lock.strong_count() > 0);
    locks.get(id).and_then(Weak::upgrade).unwrap_or_else(|| {
        let lock = Arc::new(ThreadLock::default());
        locks.insert(id.to_owned(), Arc::downgrade(&lock));
        lock
    })
}

// Pipeline work waits for an in-flight chat. Interactive requests can retry immediately.
pub(crate) async fn reserve_thread(id: &str, interactive: bool) -> Result<ThreadGuard> {
    acquire(thread_lock(id).await, interactive).await
}

async fn acquire(lock: Arc<ThreadLock>, interactive: bool) -> Result<ThreadGuard> {
    let writer = lock.writer.clone();
    let writer = if interactive {
        writer
            .try_lock_owned()
            .map_err(|_| "This Codex thread is busy. Wait for the current turn to finish.")?
    } else {
        writer.lock_owned().await
    };
    lock.interrupting.store(false, Ordering::Release);
    Ok(ThreadGuard {
        lock,
        _writer: writer,
    })
}

pub struct Session {
    cli: running::Turn,
    answer: Answer,
    retry: Option<Retry>,
    input: Option<files::Files>,
    tools: bool,
    root: std::path::PathBuf,
    space: &'static str,
    mcp: Option<crate::mcp::Chat>,
    pub(crate) factory_tools: Option<crate::factory::tools::Tools>,
}

// The CLI handles transient errors. Only an explicit provider rejection reaches this policy.
// Keep a retryable input only until the first output or tool call.
struct Retry {
    prompt: Value,
    backoff: &'static [u64],
    attempts: usize,
    wait: Option<tokio::time::Duration>,
}

impl Retry {
    const CHAT: &'static [u64] = &[8, 60, 90];

    fn new(prompt: Value, graph: bool) -> Self {
        Self {
            prompt,
            backoff: if graph { &[8] } else { &[8, 18, 34] },
            attempts: 0,
            wait: None,
        }
    }

    fn schedule(&mut self) -> Option<Value> {
        let seconds = *self.backoff.get(self.attempts)?;
        self.attempts += 1;
        self.wait = Some(tokio::time::Duration::from_secs(seconds));
        Some(json!({"status":"retrying","retryAfterSeconds":seconds,
            "attempt":self.attempts, "limit":self.backoff.len()}))
    }
}

pub(crate) enum FactoryThread {
    New,
    Resume(String),
    Fork(String),
}

pub(crate) use running::Steering;

// The transcript owns the receipt even if the opening future is dropped.
pub(crate) type WorkerOpening = Arc<std::sync::OnceLock<String>>;

pub(crate) struct FactoryTurn<'a> {
    pub thread: FactoryThread,
    pub name: String,
    pub opening: Option<WorkerOpening>,
    // App Server restores the original tool catalog on resume. The adapter
    // independently enforces the narrower permissions of the current phase.
    pub catalog: Option<Vec<Value>>,
    pub root: Option<&'a std::path::Path>,
    pub instructions: String,
    pub writable: bool,
    pub options: crate::agents::ChatOptions,
    pub tools: crate::factory::tools::Tools,
    pub factory_skill: Option<(&'static str, &'a std::path::Path)>,
    pub schema: Option<Value>,
}

impl Session {
    pub async fn start(
        prompt: Value,
        input: Option<files::Files>,
        space: &'static str,
        enable_mcp: bool,
        images: Vec<Value>,
        options: crate::agents::ChatOptions,
    ) -> Result<Self> {
        Self::open(
            prompt, input, space, enable_mcp, images, None, None, options,
        )
        .await
    }

    pub(crate) async fn factory(prompt: Value, mut turn: FactoryTurn<'_>) -> Result<Self> {
        let options = std::mem::take(&mut turn.options);
        Self::open(
            prompt,
            None,
            "factory",
            false,
            vec![],
            Some(turn),
            None,
            options,
        )
        .await
    }

    // A discussion has the reviewed Factory MCP tools. It never inherits a worker's checkout or permissions.
    pub(crate) async fn triage(
        store: &crate::store::Store,
        chat: &str,
        profile: Option<crate::factory::profiles::Name>,
        tracker: Option<crate::factory::usage::Tracker>,
        mut prompt: Value,
        space: &'static str,
        images: Vec<Value>,
        options: crate::agents::ChatOptions,
    ) -> Result<Self> {
        let key = format!("factory/triage-chat-v1/{chat}");
        let _guard = reserve_thread(&key, true).await?;
        let (version, saved, _) = store
            .stream::<String>(&key)
            .await
            .map_err(|_| "Could not load the Intake conversation.")?;
        let binding = if version == 0 {
            FactoryThread::New
        } else {
            // The native thread already contains the prior messages and tool results.
            prompt
                .as_object_mut()
                .ok_or(UNSAFE_SESSION)?
                .remove("history");
            FactoryThread::Resume(saved)
        };
        let mut session = Self::open(
            prompt,
            None,
            space,
            true,
            images,
            None,
            Some((chat, binding, tracker, profile)),
            options,
        )
        .await?;
        if version == 0 {
            let (id, _) = session.factory_channel();
            store
                .commit_stream(&key, version, &id, &Default::default(), &Default::default())
                .await
                .map_err(|_| "Could not save the Intake conversation.")?;
        }
        Ok(session)
    }

    async fn open(
        mut prompt: Value,
        input: Option<files::Files>,
        space: &'static str,
        enable_mcp: bool,
        images: Vec<Value>,
        mut checkout: Option<FactoryTurn<'_>>,
        mut triage: Option<(
            &str,
            FactoryThread,
            Option<crate::factory::usage::Tracker>,
            Option<crate::factory::profiles::Name>,
        )>,
        options: crate::agents::ChatOptions,
    ) -> Result<Self> {
        let tools = input.is_some() || checkout.as_ref().is_some_and(|t| t.writable);
        if tools && enable_mcp {
            return Err(UNSAFE_SESSION);
        }
        let investigation = enable_mcp
            && triage.is_none()
            && checkout.is_none()
            && prompt["context"]["graphTrace"]["issueInvestigation"].is_object()
            && prompt["context"]["graphTrace"]["mode"] == "Issue investigation";
        let mut selection = crate::factory::effort::Selection::from(&options);
        selection.factory_profile = triage.as_ref().and_then(|t| t.3);
        let mut mcp = if enable_mcp {
            Some(
                crate::mcp::Chat::open(
                    space,
                    prompt["context"]["page"] == "Software factory",
                    triage.as_ref().map(|(id, ..)| (*id, &selection)),
                )
                .await?,
            )
        } else {
            None
        };
        let tracker = checkout
            .as_mut()
            .and_then(|t| t.tools.tracker.take())
            .or_else(|| triage.as_mut().and_then(|t| t.2.take()));
        let binding = checkout
            .as_ref()
            .map(|t| &t.thread)
            .or_else(|| triage.as_ref().map(|(_, binding, ..)| binding));
        let guard = match binding {
            Some(FactoryThread::Resume(id) | FactoryThread::Fork(id)) => {
                Some(reserve_thread(id, triage.is_some() || prompt["phase"] == "followup").await?)
            }
            _ => None,
        };
        let mut cli = Transport::spawn(input.as_ref(), tools)?;
        let root = checkout
            .as_ref()
            .and_then(|turn| turn.root)
            .unwrap_or(cli.directory.path())
            .canonicalize()
            .map_err(|_| INTERRUPTED)?;
        if let Some(files) = &input {
            prompt["chatFiles"] = json!(files.keys().collect::<Vec<_>>());
        }
        cli.initialize().await?;
        let catalog = models::list(&mut cli).await?;
        let selected_model = options.model.as_deref();
        let adaptive = checkout
            .as_ref()
            .and_then(|turn| turn.tools.adaptive)
            .or_else(|| {
                (options.effort.as_deref() == Some("auto")
                    && (triage.is_some() || prompt["context"]["page"] == "Software factory"))
                    .then_some("medium")
            });
        let (model, effort) = match adaptive {
            Some(level) => models::adaptive(&catalog, selected_model, level)?,
            None => models::resolve(&catalog, selected_model, options.effort.as_deref())?,
        };
        let skill = options.skill;
        let servers = disabled_servers(&cli.request(4, "config/read", json!({})).await?);
        let factory_skill = checkout.as_ref().and_then(|turn| turn.factory_skill);
        let skills = cli
            .request(
                8,
                "skills/list",
                json!({"cwds":[root],"forceReload":factory_skill.is_some() || skill.is_some()}),
            )
            .await?;
        let selected = skill
            .as_ref()
            .map(|s| skills::resolve(&skills, s))
            .transpose()?;
        let testing = checkout
            .as_ref()
            .and_then(|turn| turn.tools.testing_skill.as_ref())
            .filter(|s| Some(*s) != skill.as_ref());
        let testing_path = testing.map(|s| skills::resolve(&skills, s)).transpose()?;
        let mut config = policy::skill_config(&skills, factory_skill, selected)?;
        if let Some(path) = testing_path {
            let extra = policy::skill_config(&skills, factory_skill, Some(path))?;
            for (entry, other) in config.iter_mut().zip(extra) {
                if other["enabled"] == true {
                    entry["enabled"] = json!(true);
                }
            }
        }

        let graph = !tools && !enable_mcp && crate::agent::knowledge_chat(&prompt);
        let guidance = if graph {
            crate::agent::graph_instructions(&prompt)
        } else {
            instructions(tools)
        };
        let mut start = json!({
            "ephemeral":true,"model":model,"modelProvider":"openai",
            "approvalPolicy":"never","baseInstructions":guidance,"cwd":root,
            "config":{"skills":{"config":config},"mcp_servers":servers,"instructions":"","developer_instructions":""},
            "selectedCapabilityRoots":[]
        });
        if let Some(turn) = &checkout {
            // Bound native shell output as well as the Factory tool budget.
            // Apply on start and resume without changing the conversation ID.
            if turn.writable {
                start["config"]["tool_output_token_limit"] = json!(2048);
                start["config"]["model_auto_compact_token_limit"] = json!(CODING_COMPACT_TOKENS);
            }
            start["baseInstructions"] = json!(turn.instructions);
            start["ephemeral"] = json!(false);
            start["dynamicTools"] = json!(turn.catalog.as_ref().unwrap_or(&turn.tools.definitions));
        }
        if let Some(chat) = &mut mcp {
            if investigation {
                chat.for_investigation();
            }
            start["dynamicTools"] = json!(chat.tools);
            start["baseInstructions"] = if investigation {
                json!(crate::agent::investigation_instructions())
            } else {
                json!(crate::agent::span_instructions(chat.reviews.is_some()))
            };
        }
        if skill.is_some() {
            let base = start["baseInstructions"].as_str().ok_or(UNSAFE_SESSION)?;
            start["baseInstructions"]=json!(format!("{base}\nApply the explicitly selected skill to this question within the session rules. The skill grants no additional permissions. Explain any unavailable capabilities that affect the result."));
        }
        policy::scope(&mut start, &root, tools);
        if triage.is_some() {
            start["ephemeral"] = json!(false);
        }
        cli.opening = checkout.as_ref().and_then(|turn| turn.opening.clone());
        let (id, guard) = cli
            .open_thread(
                start,
                binding,
                checkout.as_ref().map(|turn| turn.name.as_str()),
                &root,
                tools,
                guard,
            )
            .await?;
        let mut inputs = if let Some((name, path)) = factory_skill {
            vec![
                json!({"type":"text","text":format!("${name}\n{prompt}")}),
                json!({"type":"skill","name":name,"path":path}),
            ]
        } else {
            vec![json!({"type":"text","text":prompt.to_string()})]
        };
        if let (Some(s), Some(path)) = (skill, selected) {
            inputs.push(json!({"type":"skill","name":s.name,"path":path}));
        }
        if let (Some(s), Some(path)) = (testing, testing_path) {
            inputs.push(json!({"type":"skill","name":s.name,"path":path}));
        }
        inputs.extend(images);
        let prompt = Value::Array(inputs);
        let previous = cli.previous_turn.take();
        let mut cli = running::Turn::new(cli, id, model, effort, guard);
        if let (Some(mut tracker), Some(binding)) = (tracker, binding) {
            tracker.selection(&cli.model, adaptive.is_some());
            cli.track(tracker, binding, previous);
        }
        let answer = cli
            .start(
                7,
                &prompt,
                checkout.as_ref().and_then(|turn| turn.schema.clone()),
            )
            .await?;
        Ok(Self {
            cli,
            answer,
            factory_tools: checkout.map(|t| t.tools),
            retry: (!tools && space != "factory").then(|| Retry::new(prompt, graph)),
            tools,
            input,
            root,
            space,
            mcp,
        })
    }

    // Only the interactive read-only endpoint can park a session outside its active budget.
    pub(crate) fn take_reviews(
        &mut self,
    ) -> Option<tokio::sync::mpsc::UnboundedReceiver<crate::mcp::Review>> {
        self.mcp.as_mut()?.reviews.take()
    }
    pub(crate) fn enable_chat_retries(&mut self) {
        if let Some(retry) = &mut self.retry {
            if self.mcp.is_none() {
                retry.backoff = Retry::CHAT;
            }
        }
    }

    pub(crate) fn take_chat_wait(&mut self) -> Option<tokio::time::Duration> {
        let retry = self.retry.as_mut()?;
        if retry.backoff != Retry::CHAT {
            return None;
        }
        // Leave the pending turn in place. HTTP takes responsibility for its delay.
        retry.wait.as_mut().map(std::mem::take)
    }

    pub(crate) fn pending_checks(&self) -> Option<&str> {
        self.cli.checks()
    }
    pub(crate) async fn reply_checks(&mut self, result: Value) -> Result<()> {
        self.cli.reply_checks(result).await
    }
    pub(crate) fn factory_channel(&mut self) -> (String, Steering) {
        self.cli.steering()
    }

    pub async fn next_event(&mut self) -> Result<Option<Value>> {
        if let Some(retry) = &mut self.retry {
            if let Some(wait) = retry.wait.take() {
                if !wait.is_zero() {
                    tokio::time::sleep(wait).await;
                }
                self.answer = self
                    .cli
                    .start(9 + retry.attempts as u32, &retry.prompt, None)
                    .await?;
                return Ok(Some(json!({"status":"working"})));
            }
        }
        while !self.answer.done {
            let event = match self
                .cli
                .next(self.mcp.as_mut(), self.factory_tools.as_mut())
                .await?
            {
                running::Event::Protocol(event) => event,
                running::Event::Activity(activity) => {
                    self.retry = None;
                    return Ok(Some(activity));
                }
            };
            if let Some(progress) = self.answer.commentary(&event) {
                return Ok(Some(progress));
            }
            if self.tools || self.factory_tools.is_some() {
                if let Some(activity) = self.answer.tool_event(&event, &self.root) {
                    return Ok(Some(activity));
                }
            }
            let status = self.answer.activity(&event);
            match self.answer.consume(&event) {
                Err(RATE_LIMITED) => {
                    let event = self
                        .retry
                        .as_mut()
                        .and_then(Retry::schedule)
                        .ok_or(RATE_LIMITED)?;
                    self.cli.finish();
                    return Ok(Some(event));
                }
                Err(reason) => return Err(reason),
                Ok(Some(text)) => {
                    self.retry = None;
                    return Ok(Some(if self.answer.replace {
                        json!({"text":text, "replace":true})
                    } else {
                        json!({"text":text})
                    }));
                }
                Ok(None) => {}
            }
            if let Some(status) = status {
                return Ok(Some(json!({"status":status})));
            }
        }
        self.cli.finish();
        if let Some(input) = self.input.take() {
            let root = self.root.clone();
            let space = self.space;
            let output = tokio::task::spawn_blocking(move || publish::finish(&root, &input, space))
                .await
                .map_err(|_| INTERRUPTED)??;
            return Ok(Some(json!({"outputs":output})));
        }
        Ok(None)
    }
}

impl Transport {
    async fn open_thread(
        &mut self,
        mut start: Value,
        binding: Option<&FactoryThread>,
        name: Option<&str>,
        root: &std::path::Path,
        tools: bool,
        mut guard: Option<ThreadGuard>,
    ) -> Result<(String, Option<ThreadGuard>)> {
        let method = match binding {
            Some(FactoryThread::Resume(id) | FactoryThread::Fork(id)) => {
                if name.is_some() && (!valid_worker_id(id) || guard.is_none()) {
                    return Err(UNSAFE_SESSION);
                }
                let resume = matches!(binding, Some(FactoryThread::Resume(_)));
                let fields = start.as_object_mut().ok_or(UNSAFE_SESSION)?;
                for k in [
                    "dynamicTools",
                    "selectedCapabilityRoots",
                    "environments",
                    "ephemeral",
                ] {
                    fields.remove(k);
                }
                start["threadId"] = json!(id);
                start["excludeTurns"] = json!(true);
                if resume {
                    "thread/resume"
                } else {
                    "thread/fork"
                }
            }
            _ => "thread/start",
        };
        let opened = match binding {
            Some(FactoryThread::Resume(id) | FactoryThread::Fork(id)) if name.is_some() => {
                self.reopen_worker(method, start, id).await
            }
            _ => self.request(5, method, start).await,
        };
        let thread = opened.map_err(|error| {
            if method == "thread/start" || matches!(error, NETWORK | LOGIN | RATE_LIMITED) {
                error
            } else {
                "Codex could not reopen this thread. Check the original Codex profile and history."
            }
        })?;
        policy::verify(&thread, root, tools)?;
        let id = thread["thread"]["id"].as_str().ok_or(INTERRUPTED)?;
        if id.is_empty()
            || id.len() > 160
            || (name.is_some() && (!valid_worker_id(id) || thread["thread"]["ephemeral"] == true))
            || matches!(binding, Some(FactoryThread::Resume(expected)) if id != expected)
            || matches!(binding, Some(FactoryThread::Fork(parent)) if id == parent)
        {
            return Err(UNSAFE_SESSION);
        }
        if let Some(FactoryThread::Fork(parent)) = binding {
            let source = &thread["thread"]["forkedFromId"];
            if !source.is_null() && source.as_str() != Some(parent.as_str()) {
                return Err(UNSAFE_SESSION);
            }
        }
        if binding.is_some() && !matches!(binding, Some(FactoryThread::Resume(_))) {
            guard = Some(reserve_thread(id, true).await?);
        }
        let status = self
            .request(
                6,
                "mcpServerStatus/list",
                json!({"threadId":id,"detail":"toolsAndAuthOnly","limit":100}),
            )
            .await?;
        check_tools(&status)?;
        if let Some(name) = name {
            if let Some(opening) = self.opening.take() {
                opening.set(id.to_owned()).map_err(|_| UNSAFE_SESSION)?;
            }
            self.name_worker(id, name).await?;
            self.group_worker(&thread["thread"], id).await?;
        }
        // A saved snapshot alone cannot rule out intervening turns. Never carry
        // a parent's counter into a fork, or infer zero from absent history.
        self.previous_turn = thread["thread"]["turns"]
            .as_array()
            .and_then(|turns| turns.last())
            .filter(|_| matches!(binding, Some(FactoryThread::Resume(_))))
            .and_then(|turn| turn["id"].as_str())
            .map(str::to_owned);
        Ok((id.to_owned(), guard))
    }
}

// An empty override would merge with the user's configured MCP servers. Disable each by name.
fn disabled_servers(config: &Value) -> Map<String, Value> {
    config["config"]["mcp_servers"]
        .as_object()
        .into_iter()
        .flat_map(|m| m.keys())
        .map(|name| (name.clone(), json!({"enabled":false})))
        .collect()
}

fn check_tools(status: &Value) -> Result<()> {
    if !status["nextCursor"].is_null()
        || !status["data"].as_array().is_some_and(|rows| {
            rows.iter()
                .all(|row| row["tools"].as_object().is_some_and(Map::is_empty))
        })
    {
        return Err(UNSAFE_SESSION);
    }
    Ok(())
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod tool_tests;
