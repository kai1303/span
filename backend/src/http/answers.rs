use super::request;
use crate::{
    agent,
    agents::{Agent, Session},
    codex::files,
    model::{Outcome, Problem, Space},
    store::Role,
};
use axum::{
    body::Body,
    extract::Request,
    http::header,
    response::{IntoResponse, Response},
};
use serde_json::{json, Value};
use std::{convert::Infallible, time::Duration};
use tokio::{
    sync::Semaphore,
    time::{timeout_at, Instant},
};

// Only real answer text resets the idle window. Explicit server-scheduled
// cooldowns are separate from active time, including the CLI's internal retries.
struct AnswerBudget {
    total: Instant,
    next: Instant,
    graph: bool,
}
impl AnswerBudget {
    fn new(now: Instant, tools: bool, graph: bool) -> Self {
        let total = now + Duration::from_secs(if tools { 240 } else { 90 });
        Self {
            total,
            next: if graph {
                now + Duration::from_secs(25)
            } else {
                total
            },
            graph,
        }
    }

    fn pause_for_retry(&mut self, now: Instant, delay: Duration) -> Instant {
        let resume = now + delay;
        self.total += delay;
        self.next = if self.graph {
            self.total.min(resume + Duration::from_secs(25))
        } else {
            self.total
        };
        resume
    }

    fn observe(&mut self, event: &Value, now: Instant) {
        if self.graph && event["text"].as_str().is_some_and(|t| !t.trim().is_empty()) {
            self.next = self.total.min(now + Duration::from_secs(25));
        }
    }
}

pub(super) static SLOTS: Semaphore = Semaphore::const_new(2);
// A parked question still owns a CLI process. Bound these independently of active work.
static WAITING: Semaphore = Semaphore::const_new(4);
const TIMEOUT: &str = "The selected agent timed out. Please try again.";

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Triage {
    #[serde(rename = "factoryProfile")]
    factory_profile: Option<crate::factory::profiles::Name>,
    chat: String,
    run: Option<String>,
}

pub(super) async fn create(
    request: Request,
    store: crate::store::Store,
    space: Space,
) -> Outcome<Response> {
    let role = store.role;
    let runtime = request
        .extensions()
        .get::<crate::factory::Runtime>()
        .cloned();
    let factories = request
        .extensions()
        .get::<crate::factory::Factories>()
        .cloned();
    let mut body = request::limited_json(request, 4_000_000).await?;
    let agent: Agent = body
        .as_object_mut()
        .unwrap()
        .remove("agent")
        .map(serde_json::from_value)
        .transpose()
        .map_err(|_| Problem::invalid("Choose a supported agent."))?
        .unwrap_or_default();
    let intake = body.get("triage").is_some_and(Value::is_object);
    let mut model = match body.as_object_mut().unwrap().remove("model") {
        None => None,
        Some(Value::String(id)) if intake && id.is_empty() => Some(id),
        Some(Value::String(id)) if crate::agent_models::valid(agent, &id) => Some(id),
        _ => return Err(Problem::invalid("Choose a valid model for this agent.")),
    };
    let mut effort = match body.as_object_mut().unwrap().remove("effort") {
        None => None,
        Some(Value::String(level)) if intake && level.is_empty() => Some(level),
        Some(Value::String(level))
            if agent == Agent::Codex && crate::agent_models::valid_effort(&level) =>
        {
            Some(level)
        }
        _ => return Err(Problem::invalid("Choose a valid Codex reasoning effort.")),
    };
    let skill = body
        .as_object_mut()
        .unwrap()
        .remove("skill")
        .map(serde_json::from_value::<crate::agent_skills::Selection>)
        .transpose()
        .map_err(|_| Problem::invalid("Invalid skill."))?;
    if skill
        .as_ref()
        .is_some_and(|s| space != Space::Personal || s.agent != agent || !s.valid())
    {
        return Err(Problem::invalid(
            "Choose an installed skill for the selected agent in your personal workspace.",
        ));
    }
    if agent != Agent::Codex && body.get("toolFiles").is_some() {
        return Err(Problem::invalid("Tools are available only with Codex."));
    }
    let mcp = match body.as_object_mut().unwrap().remove("spanMcp") {
        None | Some(Value::Bool(false)) => false,
        Some(Value::Bool(true)) if agent == Agent::Codex && body.get("toolFiles").is_none() => true,
        _ => {
            return Err(Problem::invalid(
                "Span MCP requires Codex with file Tools off.",
            ))
        }
    };
    let input = body
        .as_object_mut()
        .unwrap()
        .remove("toolFiles")
        .map(files::inputs)
        .transpose()?;
    let images = body.as_object_mut().unwrap().remove("images");
    if images.is_some() && agent != Agent::Codex {
        return Err(Problem::invalid("Screenshots require Codex."));
    }
    let images = images.map(crate::codex::images::inputs).transpose()?;
    if body.to_string().len() > 65536 {
        return Err(Problem(413, "Question is too large.".into()));
    }
    let triage = body
        .as_object_mut()
        .unwrap()
        .remove("triage")
        .map(serde_json::from_value::<Triage>)
        .transpose()
        .map_err(|_| Problem::invalid("Invalid Intake conversation."))?;
    let mut payload = agent::prompt(body)?;
    let graph = agent == Agent::Codex && input.is_none() && !mcp && agent::knowledge_chat(&payload);
    let name = match (role, space) {
        (Role::Manager, Space::Example) => "example",
        (Role::Manager, Space::Personal) => "personal",
        (Role::Contributor, Space::Example) => "ic-example",
        (Role::Contributor, Space::Personal) => "ic",
    };
    let factory =
        mcp && space == Space::Personal && payload["context"]["page"] == "Software factory";
    let mut usage = None;
    if let Some(t) = &triage {
        if !factory || !crate::factory::valid_chat(&t.chat) {
            return Err(Problem::invalid(
                "Intake requires a personal Codex Factory chat.",
            ));
        }
        let owner = factories
            .ok_or(Problem(500, "Factory unavailable.".into()))?
            .get(role);
        let view = owner.read(&store).await?;
        let context = view.triage_context(&t.chat, t.run.as_deref())?;
        let id = context.as_ref().and_then(|data| data["session"].as_str());
        (model, effort) = view.intake_selection(id, &t.chat, model, effort, t.factory_profile)?;
        let runtime = runtime.ok_or(Problem(500, "Factory unavailable.".into()))?;
        usage = Some(view.discussion(owner, runtime, id, Some(&t.chat)));
        if let Some(data) = context {
            payload["intake"] = data;
        }
    }
    let permit = SLOTS
        .try_acquire()
        .map_err(|_| Problem(429, "Agent is busy. Try again shortly.".into()))?;
    let stream = async_stream::stream! {
        let mut active = permit;
        let mut budget = AnswerBudget::new(Instant::now(),input.is_some() || factory,graph);
        yield Ok::<_, Infallible>(line(json!({"status":"started"})));
        let tracker = usage.as_ref().map(|u| u.intake());
        let start = async {
            let options = crate::agents::ChatOptions{skill,model,effort};
            if let Some(t) = triage {
                return crate::codex::Session::triage(&store,&t.chat,t.factory_profile,tracker,payload,name,images.unwrap_or_default(),options)
                    .await.map(|s|Session::Codex(Box::new(s)));
            }
            Session::start(agent,payload,input,name,mcp,images.unwrap_or_default(),options).await
        };
        let mut session = match timeout_at(budget.next,start).await.unwrap_or(Err(TIMEOUT)) {
            Ok(session) => session,
            Err(reason) => {
                if let Some(u) = &mut usage { u.finish().await; }
                yield Ok(line(json!({"error":reason})));
                return;
            }
        };
        let mut reviews=if let Session::Codex(cli) = &mut session {
            cli.enable_chat_retries();
            cli.take_reviews()
        }else{None};
        loop {
            // Keep the in-flight MCP request alive while its review is on screen.
            let event={
                let next=timeout_at(budget.next,session.next_event());
                tokio::pin!(next);
                let mut _pending=None;
                loop {
                    let review=tokio::select!{
                        value=&mut next=>break value.unwrap_or(Err(TIMEOUT)),
                        Some(review)=async{reviews.as_mut()?.recv().await}, if reviews.is_some()=>review,
                    };
                    let (guard,event)=super::factory_review::register(name,role,review);
                    _pending=Some(guard);
                    yield Ok(line(event));
                }
            };
            match event {
                Ok(Some(event))=>{
                    if let Session::Codex(cli) = &mut session {
                        if let Some(delay) = cli.take_chat_wait() {
                            let Ok(waiting) = WAITING.try_acquire() else {
                                if let Some(u) = &mut usage { u.finish().await; }
                                yield Ok(line(json!({"error":"Codex retry queue is full. Try again later."})));
                                break;
                            };
                            drop(active);
                            let resume = budget.pause_for_retry(Instant::now(), delay);
                            yield Ok(line(event));
                            // Dropping the stream cancels the timer and the pending turn together.
                            tokio::time::sleep_until(resume).await;
                            let Ok(Ok(slot)) = timeout_at(budget.next, SLOTS.acquire()).await else {
                                if let Some(u) = &mut usage { u.finish().await; }
                                yield Ok(line(json!({"error":TIMEOUT})));
                                break;
                            };
                            active = slot;
                            drop(waiting);
                            continue;
                        }
                    }
                    budget.observe(&event,Instant::now());
                    yield Ok(line(event));
                }
                Ok(None)=>{
                    if let Some(u) = &mut usage { u.finish().await; }
                    yield Ok(line(json!({"done":true})));
                    break;
                }
                Err(reason)=>{
                    if let Some(u) = &mut usage { u.finish().await; }
                    yield Ok(line(json!({"error":reason})));
                    break;
                }
            }
        }
    };
    Ok((
        [(header::CONTENT_TYPE, "application/x-ndjson")],
        Body::from_stream(stream),
    )
        .into_response())
}

fn line(event: Value) -> String {
    format!("{event}\n")
}

#[cfg(test)]
mod agent_tests {
    use super::*;
    #[test]
    fn only_real_text_extends_the_graph_idle_budget() {
        let start = Instant::now();
        let at = |s| start + Duration::from_secs(s);
        let mut b = AnswerBudget::new(start, false, true);
        for e in [
            json!({"status":"thinking"}),
            json!({"status":"retrying"}),
            json!({"text":" "}),
        ] {
            b.observe(&e, at(20));
            assert_eq!(b.next, at(25));
        }
        for s in [20, 40, 60, 80] {
            b.observe(&json!({"text":"answer"}), at(s));
            assert_eq!(b.next, at((s + 25).min(90)));
        }
        assert_eq!(AnswerBudget::new(start, false, false).next, at(90));
        assert_eq!(AnswerBudget::new(start, true, false).next, at(240));
    }
    #[test]
    fn chat_cooldown_excludes_only_the_scheduled_delay_from_active_time() {
        let start = Instant::now();
        let at = |s| start + Duration::from_secs(s);
        let mut b = AnswerBudget::new(start, false, true);
        assert_eq!(b.pause_for_retry(at(22), Duration::from_secs(8)), at(30));
        assert_eq!(b.next, at(55));
        assert_eq!(b.pause_for_retry(at(54), Duration::from_secs(60)), at(114));
        assert_eq!(b.next, at(139));
        assert_eq!(b.pause_for_retry(at(138), Duration::from_secs(90)), at(228));
        assert_eq!(b.next, at(248));
        b.observe(&json!({"text":"answer"}), at(243));
        assert_eq!(b.next, at(248));
        let mut ordinary = AnswerBudget::new(start, false, false);
        ordinary.pause_for_retry(at(70), Duration::from_secs(8));
        assert_eq!(ordinary.next, at(98));
    }

    #[tokio::test]
    async fn span_mcp_requires_a_separate_codex_turn() {
        for input in [
            json!({"question":"test","spanMcp":true,"agent":"claude"}),
            json!({"question":"test","spanMcp":true,"triage":{"chat":uuid::Uuid::new_v4().to_string()}}),
            json!({"question":"test","triage":{"chat":"native-thread"}}),
            json!({"question":"test","spanMcp":true,"toolFiles":[]}),
            json!({"question":"test","spanMcp":{"workspace":"personal"}}),
        ] {
            let request = Request::builder()
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(input.to_string()))
                .unwrap();
            assert!(matches!(
                create(
                    request,
                    crate::store::Store::disconnected(Role::Contributor),
                    Space::Example
                )
                .await,
                Err(Problem(422, _))
            ));
        }
    }

    #[tokio::test]
    async fn refuses_indirect_images_and_invalid_quotes_before_dispatch() {
        for input in [
            json!({"question":"test","images":["https://example.org/demo.png"]}),
            json!({"question":"test","agent":"claude","images":["data:image/png;base64,iVBORw0KGgoA"]}),
            json!({"question":"test","imageInputs":[{"type":"localImage","path":"test"}]}),
            json!({"question":"test","quote":"a".repeat(4001)}),
        ] {
            let req = Request::builder()
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(input.to_string()))
                .unwrap();
            assert!(matches!(
                create(
                    req,
                    crate::store::Store::disconnected(Role::Contributor),
                    Space::Example
                )
                .await,
                Err(Problem(422, _))
            ));
        }
    }

    #[tokio::test]
    async fn validates_dispatch_before_opening_a_stream() {
        for id in ["codex", "claude", "gemini", "opencode", "/bin/sh"] {
            for tools in [false, true] {
                let mut input = json!({"question":"test","agent":id});
                if tools {
                    input["toolFiles"] = json!([]);
                }
                let req = Request::builder()
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(input.to_string()))
                    .unwrap();
                // Drop before polling, so this dispatch test never starts a real CLI.
                let result = create(
                    req,
                    crate::store::Store::disconnected(Role::Manager),
                    Space::Personal,
                )
                .await;
                if id == "/bin/sh" || tools && id != "codex" {
                    assert!(matches!(result, Err(Problem(422, _))));
                } else {
                    assert!(result.is_ok());
                }
            }
        }
    }
}
