use super::request;
use crate::{
    agent,
    agents::{Agent, Session},
    codex::files,
    model::{Outcome, Problem, Space},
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

static SLOTS: Semaphore = Semaphore::const_new(2);
const TIMEOUT: &str = "The selected agent timed out. Please try again.";

pub(super) async fn create(request: Request, space: Space) -> Outcome<Response> {
    let mut body = request::limited_json(request, 4_000_000).await?;
    let agent: Agent = body
        .as_object_mut()
        .unwrap()
        .remove("agent")
        .map(serde_json::from_value)
        .transpose()
        .map_err(|_| Problem::invalid("Choose a supported agent."))?
        .unwrap_or_default();
    if agent != Agent::Codex && body.get("toolFiles").is_some() {
        return Err(Problem::invalid("Tools are available only with Codex."));
    }
    let input = body
        .as_object_mut()
        .unwrap()
        .remove("toolFiles")
        .map(files::inputs)
        .transpose()?;
    if body.to_string().len() > 65536 {
        return Err(Problem(413, "Question is too large.".into()));
    }
    let payload = agent::prompt(body)?;
    let seconds = if input.is_some() { 240 } else { 90 };
    let name = match space {
        Space::Example => "example",
        Space::Personal => "personal",
    };
    let permit = SLOTS
        .try_acquire()
        .map_err(|_| Problem(429, "Agent is busy. Try again shortly.".into()))?;
    let stream = async_stream::stream! {
        let _permit = permit;
        let deadline=Instant::now()+Duration::from_secs(seconds);
        yield Ok::<_, Infallible>(line(json!({"status":"started"})));
        let mut session = match timeout_at(deadline,Session::start(agent,payload,input,name)).await.unwrap_or(Err(TIMEOUT)) {
            Ok(session) => session,
            Err(reason) => {
                yield Ok(line(json!({"error":reason})));
                return;
            }
        };
        loop {
            match timeout_at(deadline,session.next_event()).await.unwrap_or(Err(TIMEOUT)) {
                Ok(Some(event))=>yield Ok(line(event)),
                Ok(None)=>{
                    yield Ok(line(json!({"done":true})));
                    break;
                }
                Err(reason)=>{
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
                let result = create(req, Space::Personal).await;
                if id == "/bin/sh" || tools && id != "codex" {
                    assert!(matches!(result, Err(Problem(422, _))));
                } else {
                    assert!(result.is_ok());
                }
            }
        }
    }
}
