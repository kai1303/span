use super::{agents::Role, tools::Tools, Run};
use crate::codex::{FactoryThread, FactoryTurn, Session};
use serde_json::Value;
use std::path::Path;
type Result<T> = std::result::Result<T, &'static str>;
type Updates = tokio::sync::watch::Sender<Option<Run>>;
fn binding(run: &Run, role: Role, repair: bool) -> Result<FactoryThread> {
    // Only the first Coding turn may open an implementation thread. A
    // missing ID on a later milestone must never silently lose its context.
    if run.implementation(role) {
        let mut ids = run
            .turns
            .iter()
            .filter(|t| run.implementation(t.role))
            .filter_map(|t| t.thread_id.as_deref());
        if let Some(id) = ids.next() {
            if ids.any(|other| other != id)
                || run
                    .turns
                    .iter()
                    .any(|t| !run.implementation(t.role) && t.thread_id.as_deref() == Some(id))
            {
                return Err("Conflicting implementation threads. Check the saved run.");
            }
            return Ok(FactoryThread::Resume(id.to_owned()));
        }
        if role == Role::Testing
            || repair
            || !run.repairs.is_empty()
            || run
                .turns
                .iter()
                .any(|t| run.implementation(t.role) && (t.elapsed_ms.is_some() || t.discussion))
        {
            return Err("The original implementation thread is unavailable.");
        }
        return Ok(FactoryThread::New);
    }
    Ok(if let Some(id) = run.thread_id(role, run.repairs.len()) {
        if role == Role::Review
            && run.turns.iter().any(|t| {
                matches!(t.role, Role::Coding | Role::Testing) && t.thread_id.as_deref() == Some(id)
            })
        {
            return Err("Review requires its own Codex thread.");
        }
        FactoryThread::Resume(id.to_owned())
    } else if role == Role::Coding && repair {
        let parent = run
            .repairs
            .len()
            .checked_sub(1)
            .and_then(|attempt| run.thread_id(role, attempt))
            .ok_or("The earlier Coding thread is unavailable.")?;
        FactoryThread::Resume(parent.to_owned())
    } else {
        FactoryThread::New
    })
}

// A route lookup only. UDP connect sends no traffic. Some CLI versions
// return a generic rejection even when macOS has lost its default route.
fn offline() -> bool {
    use std::io::ErrorKind;
    std::net::UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| s.connect("192.0.2.1:9"))
        .is_err_and(|e| {
            matches!(
                e.kind(),
                ErrorKind::NetworkUnreachable | ErrorKind::HostUnreachable | ErrorKind::NetworkDown
            )
        })
}

fn delay(
    error: &str,
    opened: bool,
    retry: usize,
    disconnected: bool,
) -> Option<std::time::Duration> {
    use std::time::Duration;
    if !crate::codex::retryable_start(error, opened) {
        return None;
    }
    if error == crate::codex::NETWORK || disconnected {
        // At most 180 seconds of waiting, inside the cancellable run timeout.
        [2, 4, 8, 16, 30, 30, 30, 30, 30]
            .get(retry)
            .copied()
            .map(Duration::from_secs)
    } else {
        (retry == 0).then_some(Duration::from_millis(650))
    }
}

#[test]
fn bounded_recovery_never_replays_uncertain_turns() {
    use crate::codex::{NETWORK, RATE_LIMITED};
    assert_eq!(
        (0..12)
            .filter_map(|n| delay(NETWORK, true, n, false))
            .map(|v| v.as_secs())
            .sum::<u64>(),
        180
    );
    assert!(delay(NETWORK, false, 9, true).is_none());
    assert!(delay(RATE_LIMITED, false, 0, true).is_none());
    assert!(delay("Codex stopped responding. Please try again.", true, 0, true).is_none());
}

pub(super) async fn start(
    run: &mut Run,
    changes: &Updates,
    role: Role,
    root: &Path,
    prompt: Value,
    factory_skill: Option<(&'static str, &Path)>,
) -> Result<Session> {
    if let Some(choice) = run.recommended(role) {
        use super::routing::Fallback;
        let reason = if let Some(reason) = run.fallback_reason(role, prompt["failed"] == true) {
            reason
        } else {
            let result = recover_start(run, changes, role, || {
                start_once(
                    run,
                    role,
                    root,
                    prompt.clone(),
                    factory_skill,
                    Some(&choice),
                )
            })
            .await;
            // These failures come from catalog resolution, before a turn can run.
            // Never replay an interrupted, cancelled or possibly mutating turn.
            match result {
                Err(crate::agent_models::MISSING) => Fallback::ModelUnavailable,
                Err(crate::codex::models::UNSUPPORTED_EFFORT) => Fallback::EffortUnavailable,
                other => return other,
            }
        };
        run.fallback(role, reason);
        changes.send_replace(Some(run.clone()));
    }
    recover_start(run, changes, role, || {
        start_once(run, role, root, prompt.clone(), factory_skill, None)
    })
    .await
}

async fn recover_start<T, F: std::future::Future<Output = Result<T>>>(
    run: &Run,
    changes: &Updates,
    role: Role,
    mut open: impl FnMut() -> F,
) -> Result<T> {
    let mut retry = 0;
    let mut waiting = false;
    let result = loop {
        let error = match open().await {
            Ok(session) => break Ok(session),
            Err(error) => error,
        };
        let opened = run
            .turns
            .iter()
            .rev()
            .find(|t| t.role == role && t.elapsed_ms.is_none())
            .is_some_and(|t| t.opening.get().is_some());
        let disconnected = error == crate::codex::NETWORK
            || (crate::codex::retryable_start(error, opened) && offline());
        let Some(backoff) = delay(error, opened, retry, disconnected) else {
            break Err(if disconnected {
                crate::codex::NETWORK
            } else {
                error
            });
        };
        if disconnected && !waiting {
            let mut snapshot = run.clone();
            snapshot.event("Waiting for connection…");
            changes.send_replace(Some(snapshot));
            waiting = true;
        }
        retry += 1;
        tokio::time::sleep(backoff).await;
    };
    if waiting {
        changes.send_replace(Some(run.clone()));
    }
    result
}

#[tokio::test]
async fn transient_network_rejection_recovers_in_place() {
    let mut run = super::tests::run(String::new());
    run.stage = super::Stage::Verifying;
    run.begin(Role::Review, "Review");
    let (updates, mut rx) = tokio::sync::watch::channel(None);
    let mut attempts = 0;
    let work = recover_start(&run, &updates, Role::Review, || {
        attempts += 1;
        std::future::ready(if attempts == 1 {
            Err(crate::codex::NETWORK)
        } else {
            Ok("ready")
        })
    });
    let observe = async {
        rx.changed().await.unwrap();
        let waiting = rx.borrow_and_update().clone().unwrap();
        assert_eq!(waiting.events.last().unwrap(), "Waiting for connection…");
        rx.changed().await.unwrap();
        let restored = rx.borrow();
        let restored = restored.as_ref().unwrap();
        assert_eq!(restored.events, run.events);
        assert_eq!(restored.turns.len(), 1);
    };
    let (result, ()) = tokio::join!(work, observe);
    assert_eq!(result.unwrap(), "ready");
    assert_eq!(attempts, 2);
}

// Keep the full pinned scope on every execution. Omit duplicates from the
// transport only, never from the saved transcript or permission checks.
fn prepare_input(run: &Run, role: Role, prompt: &mut Value, instructions: &mut String) {
    let coding = role == Role::Coding;
    let continuing = coding && prompt["phase"] == "continue";
    let repair = coding && prompt["phase"] == "repair";
    if matches!(role, Role::Coding | Role::Testing | Role::Review) {
        let mut scope = super::repair::scope(run);
        if continuing
            && run.turns.last().is_some_and(|t| {
                t.role == Role::Coding
                    && t.user_message
                    && !t.discussion
                    && t.input == prompt["question"]
                    && !t.activity.iter().any(|e| e["userInput"].is_string())
            })
        {
            if let Some(requests) = scope["codingRequests"].as_array_mut() {
                if requests.last() == prompt.get("question") {
                    requests.pop();
                }
            }
        }
        let included = prompt["description"]
            .as_str()
            .zip(scope["description"].as_str())
            .is_some_and(|(body, full)| {
                full == body || full.strip_prefix(body).is_some_and(|s| s.starts_with('\n'))
            });
        if let Some(fields) = prompt.as_object_mut() {
            if included {
                fields.remove("description");
            }
            for key in ["ticket", "title"] {
                if fields.get(key) == scope.get(key) {
                    fields.remove(key);
                }
            }
        }
        prompt["scope"] = scope;
    }
    // Intake needs selection reasons. Testing already has current results.
    // A resumed Coding thread keeps its initial instructions and check list.
    if let Some(v) = &run.verification {
        if role == Role::Intake {
            prompt["intakeChecks"] = serde_json::json!(v.plan);
        } else if coding && !continuing && !repair {
            prompt["intakeChecks"] = serde_json::json!(v
                .plan
                .iter()
                .filter(|p| p.required)
                .map(|p| p.id)
                .collect::<Vec<_>>());
        }
    }
    if let Some(brief) = run
        .knowledge
        .as_ref()
        .filter(|_| !repair && !(role == Role::Testing && run.shared_implementation))
    {
        instructions.push('\n');
        instructions.push_str(super::prompts::KNOWLEDGE);
        prompt["knowledge"] = brief.clone();
    }
}

async fn start_once(
    run: &Run,
    role: Role,
    root: &Path,
    prompt: Value,
    factory_skill: Option<(&'static str, &Path)>,
    recommended: Option<&super::agents::Profile>,
) -> Result<Session> {
    if role == Role::Delivery {
        return Err("Delivery uses the approved evidence directly.");
    }
    let visit = run
        .turns
        .iter()
        .rev()
        .find(|t| t.role == role && t.attempt == run.repairs.len() && t.elapsed_ms.is_none())
        .ok_or("Missing agent turn.")?;
    let profile = recommended
        .or_else(|| run.profiles.get(&role))
        .cloned()
        .unwrap_or_default();
    let thread = match visit.opening.get() {
        Some(id) => FactoryThread::Resume(id.clone()),
        None => binding(run, role, prompt["phase"] == "repair")?,
    };
    let mut tools = Tools::new(run, role, &profile, root);
    let continuous = run.continuous_implementation && role == Role::Coding;
    if continuous && (!run.shared_implementation || !super::profiles::shared(&run.profiles)) {
        return Err("A shared turn requires matching Coding and Testing models and efforts.");
    }
    if continuous {
        tools.enable_checks();
        tools.testing_skill = run
            .profiles
            .get(&Role::Testing)
            .and_then(|p| p.skill.clone());
    }
    let catalog = if run.implementation(role) && matches!(thread, FactoryThread::New) {
        Some(tools.implementation_catalog(run, root))
    } else {
        None
    };
    // Legacy Testing threads also submit one structured verdict.
    if role == Role::Testing && !run.implementation(role) {
        tools
            .definitions
            .retain(|tool| tool["name"] != "request_changes");
    }
    // A Review has one structured decision. Never require a second tool
    // call that could conflict with it or truncate a multi-file finding.
    if role == Role::Review {
        tools.definitions.retain(|tool| {
            !matches!(
                tool["name"].as_str(),
                Some("handoff" | "request_changes" | "request_human_input")
            )
        });
    }
    tools.adaptive = super::effort::diagnosing(tools.adaptive, role, prompt["failed"] == true);
    if role == Role::Coding
        && tools.adaptive.is_some()
        && prompt["phase"] == "repair"
        && super::coding::compiler_fix(run)
    {
        tools.adaptive = Some("medium");
    }
    let (mut instructions, mut schema) =
        super::prompts::stage(role, run.spec_kit.is_some(), &profile);
    if role == Role::Coding && super::remote::on_worker() {
        let method = super::edit_probe::preflight().await?;
        instructions.push_str(method.guidance(profile.enabled("source"))?);
    }
    if role == Role::Review && !run.protected_paths.is_empty() {
        super::repair::protected_contract(
            &mut instructions,
            schema.as_mut().ok_or("Missing Review contract.")?,
        );
    }
    if role == Role::Intake && run.spec_kit.is_some() {
        let (name, _) = factory_skill.ok_or("Missing native Intake skill.")?;
        let kit = &prompt["specKit"];
        let mode = super::intake::Mode::select(kit);
        let (instruction, contract) = mode.contract();
        tools.spec = if mode == super::intake::Mode::Breakdown {
            kit["design"].clone()
        } else {
            kit["previous"]["documents"].clone()
        };
        instructions.push_str(&format!("\n\nApply ${name}. {instruction}"));
        if mode != super::intake::Mode::Discussion && run.check == super::Check::Auto {
            instructions.push_str("\nExisting test suites, test scripts, lockfiles, tool configuration and Cargo manifests are frozen. Add coverage in NEW discoverable files or inline in editable production modules. Keep verification separate.");
        }
        schema = Some(contract);
    }
    if role == Role::Coding
        && factory_skill.is_none()
        && (run.spec_kit.is_some() || prompt["phase"] == "continue")
    {
        instructions = super::prompts::coding_continuation(&profile);
    }
    if role == Role::Coding && run.check == super::Check::Auto {
        instructions.push_str("\nVerification freezes ALL existing files in tests/, test/ and __tests__/, tests.rs, *_tests.rs, *.test.* and *.spec.* including browser helpers. See pinnedSuites for examples mentioned in the plan. Treat them as references only even when tasks mention extending coverage there. Add a NEW discovered suite or new inline Rust tests in production modules. Preserve all existing assertions, scripts, manifests, configuration and lockfiles.");
    }
    if role == Role::Review || (role == Role::Testing && prompt.get("patch").is_some()) {
        instructions.push_str("\nUse the supplied patch and checks first. For unresolved details, target specific changed lines using read_file startLine and endLine. Follow nextLine for truncated files. Reuse prior results and avoid duplicate full-file reads.");
    }
    if continuous {
        super::prompts::continuous(&mut instructions, run.profiles.get(&Role::Testing));
    } else if run.implementation(role) {
        instructions.push_str(if role == Role::Testing {
            "\nYou are continuing the same implementation thread in read-only Testing. Reuse the implementation context and check the runner results first. Use narrow read_file ranges on the current snapshot for any gaps. Only the current snapshot, runner results and new recording are evidence. Do not edit or use shell commands. Return the requested verdict. Span resumes this thread for permitted repairs and sends checked results to a separate reviewer."
        } else {
            "\nThis is the writable Coding phase of one implementation thread. Reuse prior work and address current runner feedback directly. Finish this turn to let Span run the checks. Browser tools in this thread are reserved for read-only Testing. Never call run_playwright here."
        });
    }
    instructions.push_str(&format!("\n{}", tools.budget.guidance()));
    let mut prompt = prompt;
    if role == Role::Coding && profile.enabled("source") && matches!(thread, FactoryThread::New) {
        let documents = &tools.spec["documents"];
        if factory_skill.is_some() && prompt["specKit"]["phase"] == "implement" {
            if let Some(files) = super::coding::opening_files(documents) {
                prompt["specKit"]["files"] = files;
            }
        }
        super::intake_map::attach(run, root, documents, &mut prompt).await;
        tools.budget.seed_opening(&prompt);
    }
    prepare_input(run, role, &mut prompt, &mut instructions);
    Session::factory(
        prompt,
        FactoryTurn {
            thread,
            name: run.worker_name(role, run.repairs.len()),
            opening: visit.opening.get().is_none().then(|| visit.opening.clone()),
            catalog,
            root: Some(root),
            instructions,
            factory_skill,
            schema,
            tools,
            options: profile.options(),
            writable: role == Role::Coding,
        },
    )
    .await
}
// A saved thread normally answers first without a checkout. An explicit
// same-candidate recording retry has a deterministic handoff below.
pub(super) async fn discuss(run: &mut Run, changes: &Updates, prompt: &Value) -> Result<bool> {
    let testing = prompt["phase"] == "retest";
    // Only the explicit retry command can skip the discussion. Rebuild the
    // candidate, run the browser matrix and require a fresh Review as usual.
    if testing && run.recording_retry_plan().is_some() {
        return handoff(
            run,
            changes,
            true,
            "Retrying the saved browser steps on the same candidate.",
        );
    }
    let role = if testing { Role::Testing } else { Role::Coding };
    let profile = run.profiles.get(&role).cloned().unwrap_or_default();
    let thread = if run.implementation(role) {
        binding(run, role, false)?
    } else {
        match run.thread_id(role, run.repairs.len()) {
            Some(id) => FactoryThread::Resume(id.to_owned()),
            None if testing => FactoryThread::New,
            None => return Err("Missing conversation thread."),
        }
    };
    // The first discussion of an automated check can start a new thread.
    // Codex persists its catalog, while Tools::discussion still denies execution
    // until a separate handoff opens the verified checkout.
    let catalog = (testing && matches!(thread, FactoryThread::New))
        .then(|| Tools::new(run, role, &profile, Path::new("")).definitions);
    let mut session = Session::factory(
        serde_json::json!({"phase":"discussion","question":prompt["question"],"currentStage":run.stage,
            "scope":super::repair::scope(run)}),
        FactoryTurn {
            thread,
            name: run.worker_name(role, run.repairs.len()),
            opening: None,
            catalog,
            root: None,
            instructions: if testing { super::prompts::testing_discussion(&profile) } else { super::prompts::coding_discussion(&profile) },
            factory_skill: None,
            schema: None,
            writable: false,
            options: profile.options(),
            tools: Tools::discussion(run, role, &profile),
        },
    ).await?;
    let reply = output(&mut session, run, changes, false).await?;
    let decision = session
        .factory_tools
        .as_mut()
        .and_then(|tools| tools.decision.take());
    if !matches!(decision, Some((name, _)) if name == "handoff") {
        run.finish_turn(&reply);
        return Ok(false);
    }
    handoff(run, changes, testing, &reply)
}

pub(super) fn handoff(
    run: &mut Run,
    changes: &Updates,
    testing: bool,
    reply: &str,
) -> Result<bool> {
    let turn = run.turns.last_mut().ok_or("Missing conversation turn.")?;
    turn.discussion = false;
    turn.preview.clear();
    turn.steering = None;
    run.record(
        serde_json::json!({"commentary":{"id":"discussion-handoff","text":reply,"status":"complete"}}),
    );
    run.stage = if testing {
        super::Stage::Checking
    } else {
        super::Stage::Coding
    };
    run.stopped_at = None;
    run.error.clear();
    changes.send_replace(Some(run.clone()));
    Ok(true)
}

pub(super) async fn output(
    session: &mut Session,
    run: &mut Run,
    changes: &Updates,
    coding: bool,
) -> Result<String> {
    stream(session, run, changes, coding, None).await
}

pub(super) async fn stream(
    session: &mut Session,
    run: &mut Run,
    changes: &Updates,
    coding: bool,
    mut flow: Option<&mut super::implementation::Flow<'_>>,
) -> Result<String> {
    let mut index = run
        .turns
        .len()
        .checked_sub(1)
        .ok_or("Missing agent turn.")?;
    let initial = index;
    let discussion;
    let mut activity_prefix = String::new();
    {
        discussion = run.turns[index].discussion;
        if discussion {
            activity_prefix = "discussion-".into();
        } else if run.turns[index].role == Role::Intake && run.spec_kit.is_some() {
            // Keep Intake tool IDs separate from discussion activity.
            activity_prefix = format!("intake-{}-", run.turns[index].activity.len());
            run.turns[index].preview.clear();
        }
        let (id, steering) = session.factory_channel();
        if !discussion {
            run.received(index);
            run.turns[index].steering = Some(steering);
        }
        run.turns[index].automated = false;
        run.turns[index].thread_id = Some(id);
        run.turns[index].verified_worker = true;
        changes.send_replace(Some(run.clone()));
    }
    let mut output = String::new();
    // Coalesce only presentation updates, never cancel an in-flight App Server read.
    let mut next_publish = tokio::time::Instant::now();
    let mut dirty = false;
    loop {
        let event = {
            let next = session.next_event();
            tokio::pin!(next);
            tokio::select! {
                biased;
                _ = tokio::time::sleep_until(next_publish), if dirty => {
                    run.preview_at(index, &output);
                    changes.send_replace(Some(run.clone()));
                    dirty = false;
                    next_publish = tokio::time::Instant::now() + std::time::Duration::from_millis(80);
                    next.await?
                }
                result = &mut next => result?,
            }
        };
        let Some(event) = event else { break };
        if let Some(summary) = session.pending_checks().map(str::to_owned) {
            // This request has passed the CLI thread/turn and tool-schema checks.
            // Wait for the runner before allowing the next model action.
            let flow = flow
                .as_deref_mut()
                .ok_or("Unexpected verification request.")?;
            let mut activity = event;
            activity["tool"]["arguments"] = serde_json::json!("{}");
            run.record_at(index, activity.clone());
            changes.send_replace(Some(run.clone()));
            let result = flow.check(run, session, summary).await?;
            activity["tool"]["status"] = serde_json::json!("completed");
            let passed = result["status"] == "passed";
            activity["tool"]["outcome"] =
                serde_json::json!(if passed { "success" } else { "failed" });
            activity["tool"]["result"] = serde_json::json!(if passed {
                "Factory checks passed"
            } else {
                "See verification feedback"
            });
            run.record_at(index, activity);
            index = run.turns.len() - 1;
            output.clear();
            changes.send_replace(Some(run.clone()));
            session.reply_checks(result).await?;
            continue;
        }
        if let Some(flow) = flow.as_deref_mut().filter(|_| {
            event["tool"]["name"] == "run_playwright" && event["tool"]["status"] == "completed"
        }) {
            run.record_at(index, event);
            flow.recorded(run, session)?;
            index = run.turns.len() - 1;
            changes.send_replace(Some(run.clone()));
            continue;
        }
        // Save accepted reports immediately, even if the agent is interrupted later.
        if event["tool"]["name"] == "record_knowledge_use" && event["tool"]["outcome"] == "success"
        {
            if let Some(tools) = &session.factory_tools {
                run.reported(index, tools.reports.actions.clone());
            }
        }
        if let Some(text) = event["text"].as_str() {
            if event["replace"] == true {
                output.clear();
                run.turns[index].preview.clear();
            }
            if output.len() + text.len() > 48 * 1024 {
                return Err("Agent response exceeded 48 KiB. Narrow the task.");
            }
            output.push_str(text);
            dirty = true;
            continue;
        }
        if coding {
            if event["commentary"]["status"] == "complete" {
                if let Some(text) = event["commentary"]["text"].as_str() {
                    run.event(&super::transcript::clean(text))
                }
            } else if let Some(name) = event["tool"]["name"].as_str() {
                let what = match name {
                    "shell" => "Command",
                    "fileChange" => "File edit",
                    _ => name,
                };
                run.event(&format!(
                    "{} · {}",
                    what,
                    event["tool"]["status"].as_str().unwrap_or("started")
                ))
            }
        }
        let incremental =
            event["toolDelta"].is_object() || event["commentary"]["status"] == "streaming";
        // Two App Server turns share one chat message on an edit. Their local
        // tool IDs can overlap, so keep the read-only activity distinct.
        let mut event = event;
        if !activity_prefix.is_empty() {
            for key in ["tool", "toolDelta", "commentary"] {
                if let Some(id) = event[key]["id"].as_str() {
                    event[key]["id"] = serde_json::json!(format!("{activity_prefix}{id}"));
                }
            }
        }
        if run.record_at(index, event) {
            if incremental {
                dirty = true;
            } else {
                run.preview_at(index, &output);
                changes.send_replace(Some(run.clone()));
                dirty = false;
            }
        }
    }
    if let (Some(turn), Some(tools)) = (run.turns.get_mut(initial), session.factory_tools.as_ref())
    {
        turn.thread_tokens = tools.thread_tokens;
    }
    if output.trim().is_empty() {
        return Err("Codex returned an empty response.");
    }
    if discussion {
        return Ok(output);
    }
    if let Some((name, note)) = session
        .factory_tools
        .as_mut()
        .and_then(|t| t.decision.take())
    {
        if name == "request_human_input" {
            run.finish_at(index, &note);
            run.block_review(index);
            return Err(super::repair::INPUT);
        }
        if name == "request_changes" {
            let parsed: Value =
                serde_json::from_str(&output).map_err(|_| "Invalid change request.")?;
            if parsed["verdict"] != "repair" {
                return Err("Inconsistent change request. Review the agent report.");
            }
        }
        if name == "handoff" {
            run.event(&format!("Handoff · {note}"))
        }
    }
    if flow.is_some() {
        return Ok(output);
    }
    let browser_status = session
        .factory_tools
        .as_ref()
        .and_then(|t| t.browser_result);
    if run.stage == super::Stage::Checking
        && browser_status.is_none()
        && super::browser::required(&run.patch)
        && serde_json::from_str::<Value>(&output).is_ok_and(|v| v["verdict"] == "pass")
    {
        return Err(
            "UI verification needs a recording. Ask Testing to rerun the flow on a static preview.",
        );
    }
    if let Some(status) = browser_status {
        let answer: Value =
            serde_json::from_str(&output).map_err(|_| "Missing browser verdict.")?;
        if !super::browser::allows(status, &answer) {
            return Err(
                "Browser check did not pass. Inspect the Testing tool result and recording.",
            );
        }
    }
    Ok(output)
}
pub(super) fn attach_recordings(run: &mut Run, tools: &mut Tools) {
    for (i, data) in tools.recordings.drain(..).enumerate() {
        run.record(serde_json::json!({"tool":{
            "id":format!("span-recording-{i}"),"name":"run_playwright",
            "status":"completed","outcome":"success","arguments":"{}","result":data.to_string()
        }}));
    }
}

pub(super) async fn record_browser(
    run: &mut Run,
    changes: &Updates,
    root: &Path,
    preview: Option<std::path::PathBuf>,
    plan: Value,
) -> Result<()> {
    let profile = run
        .profiles
        .get(&Role::Testing)
        .cloned()
        .unwrap_or_default();
    let mut tools = Tools::new(run, Role::Testing, &profile, root);
    tools.preview = preview;
    run.recording_plan = run
        .verification
        .as_ref()
        .filter(|_| super::browser::replayable(&plan))
        .map(|v| super::browser::Replay {
            tree: run.tree.clone(),
            generation: v.generation,
            args: plan.clone(),
        });
    let call = serde_json::json!({"tool":"run_playwright","arguments":plan});
    let start = std::time::Instant::now();
    let mut pending = tools.begin(&call)?;
    pending["tool"]["id"] = serde_json::json!("span-recording-primary");
    run.record(pending);
    changes.send_replace(Some(run.clone()));
    let (_, mut event) = tools.call(&call).await?;
    event["tool"]["id"] = serde_json::json!("span-recording-primary");
    run.record(event);
    attach_recordings(run, &mut tools);
    if run.check == super::Check::Auto {
        run.recording_result(start, tools.browser_result)?;
    }
    if tools.browser_result == Some("passed") {
        run.recording_plan = None;
    } else {
        return Err("Browser verification failed. Inspect the steps. Send “Retry recording” on its own line to reuse eligible checks, or request a full rerun.");
    }
    Ok(())
}

pub(super) async fn testing(
    run: &mut Run,
    changes: &Updates,
    root: &Path,
    preview: Option<std::path::PathBuf>,
    mut task: Value,
) -> Result<String> {
    let required = run.check == super::Check::Auto && run.browser_required();
    if run.browser_required()
        && run
            .profiles
            .get(&Role::Testing)
            .is_some_and(|p| !p.enabled("run_playwright"))
    {
        if required {
            run.recording_result(std::time::Instant::now(), None)?;
        }
        return Err("Enable browser recording for Testing to verify this UI change.");
    }
    if required {
        task["recording"] = serde_json::json!(
            "Use run_playwright once. Span replays the same flow on desktop and mobile, dark and light."
        );
    }
    let start_time = std::time::Instant::now();
    let mut session = start(run, changes, Role::Testing, root, task, None).await?;
    // Preserve a retryable automated visit if agent startup fails.
    run.turns
        .last_mut()
        .ok_or("Missing Testing turn.")?
        .automated = false;
    if let Some(tools) = &mut session.factory_tools {
        tools.preview = preview;
    }
    let result = output(&mut session, run, changes, false).await;
    if required {
        let status = session.factory_tools.as_mut().and_then(|tools| {
            attach_recordings(run, tools);
            run.recording_plan = if tools.browser_result == Some("passed") {
                None
            } else {
                tools
                    .replay_args
                    .take()
                    .zip(run.verification.as_ref())
                    .map(|(args, v)| super::browser::Replay {
                        tree: run.tree.clone(),
                        generation: v.generation,
                        args,
                    })
            };
            tools.browser_result
        });
        run.recording_result(start_time, status)?;
    }
    result
}

pub(super) async fn report(
    run: &mut Run,
    changes: &Updates,
    root: &Path,
    prompt: Value,
) -> Result<String> {
    let role = run.turns.last().ok_or("Missing agent role.")?.role;
    let mut session = start(run, changes, role, root, prompt, None).await?;
    output(&mut session, run, changes, false).await
}

#[test]
fn repairs_resume_coding_and_keep_review_independent() {
    let mut run = super::tests::run(String::new());
    run.begin(Role::Coding, "implement");
    run.turns[0].thread_id = Some("coding".into());
    run.finish_turn("done");
    super::repair::next(&mut run, "repair".into()).unwrap();
    assert!(
        matches!(binding(&run, Role::Coding, true), Ok(FactoryThread::Resume(id)) if id == "coding")
    );
    assert!(matches!(
        binding(&run, Role::Review, false),
        Ok(FactoryThread::New)
    ));
    run.turns[0].thread_id = None;
    assert!(binding(&run, Role::Coding, true).is_err());
}

#[test]
fn worker_input_keeps_user_constraints_once_and_conditions_the_briefing() {
    use serde_json::json;
    let mut run = super::tests::run(String::new());
    run.base = "base".into();
    run.check = super::Check::Auto;
    run.pin(&super::verification::Signals::default()).unwrap();
    run.direct_description = Some("Keep the API stable.".into());
    run.protected_paths.insert("api.rs".into());
    let mut instructions = String::new();
    let mut first =
        json!({"title":run.title,"ticket":run.task,"description":"Keep the API stable."});
    prepare_input(&run, Role::Coding, &mut first, &mut instructions);
    assert_eq!(first["scope"]["title"], run.title);
    assert_eq!(first["scope"]["description"], "Keep the API stable.");
    for name in ["ticket", "title", "description"] {
        assert!(first.get(name).is_none());
    }
    assert!(first["intakeChecks"]
        .as_array()
        .unwrap()
        .iter()
        .all(Value::is_string));
    assert!(instructions.is_empty());
    run.knowledge = Some(json!({"ref":"example"}));
    run.begin(Role::Coding, "Do not rename the fields");
    run.turns[0].user_message = true;
    run.finish_turn("kept");
    let q = "/edit Fix the label";
    run.begin(Role::Coding, q);
    run.turns[1].user_message = true;
    let mut edit = json!({"phase":"continue","question":q});
    prepare_input(&run, Role::Coding, &mut edit, &mut instructions);
    assert_eq!(
        edit["scope"]["codingRequests"],
        json!(["Do not rename the fields"])
    );
    assert_eq!(edit["question"], q);
    assert_eq!(edit["scope"]["protectedPaths"], json!(["api.rs"]));
    assert_eq!(edit["knowledge"]["ref"], "example");
    assert!(instructions.contains("record_knowledge_use"));
    let mut repair = json!({"phase":"repair"});
    let mut empty = String::new();
    prepare_input(&run, Role::Coding, &mut repair, &mut empty);
    assert!(empty.is_empty());
    assert!(repair.get("intakeChecks").is_none() && repair.get("knowledge").is_none());
    assert_eq!(
        repair["scope"]["codingRequests"],
        json!(["Do not rename the fields", q])
    );
    assert_eq!(run.turns[1].input, q);
}

#[cfg(test)]
#[path = "implementation_tests.rs"]
mod implementation_tests;
