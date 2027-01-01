//! The review is scoped to a single pending tool call. Never send its token to Codex.
use super::request;
use crate::{
    mcp::Review,
    model::{Outcome, Problem},
    store::Role,
};
use axum::{
    extract::Request,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use tokio::sync::oneshot;

type Decisions = HashMap<String, (Role, oneshot::Sender<bool>)>;
static PENDING: LazyLock<Mutex<Decisions>> = LazyLock::new(Mutex::default);
pub(super) struct Pending(String);
impl Drop for Pending {
    fn drop(&mut self) {
        PENDING.lock().unwrap().remove(&self.0);
    }
}

pub(super) fn register(workspace: &str, role: Role, review: Review) -> (Pending, Value) {
    let token = uuid::Uuid::new_v4().to_string();
    PENDING
        .lock()
        .unwrap()
        .insert(token.clone(), (role, review.decision));
    let event =
        json!({"factoryReview":{"token":token,"workspace":workspace,"details":review.details}});
    (Pending(token), event)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Decision {
    token: String,
    approve: bool,
}

pub(super) async fn decide(role: Role, req: Request) -> Outcome<Response> {
    let input: Decision = serde_json::from_value(request::limited_json(req, 256).await?)
        .map_err(|_| Problem::invalid("Invalid factory decision."))?;
    let stale = || Problem(409, "This review is no longer active.".into());
    let mut pending = PENDING.lock().unwrap();
    if !pending
        .get(&input.token)
        .is_some_and(|(owner, _)| *owner == role)
    {
        return Err(stale());
    }
    let (_, sender) = pending.remove(&input.token).ok_or_else(stale)?;
    sender.send(input.approve).map_err(|_| stale())?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;

    #[tokio::test]
    async fn decisions_require_the_original_workspace_and_a_live_call() {
        for interrupted in [true, false] {
            let (decision, wait) = oneshot::channel();
            let (guard, event) = register(
                "ic",
                Role::Contributor,
                Review {
                    details: json!({}),
                    decision,
                },
            );
            let request = || {
                axum::http::Request::post("/tool-decisions")
                    .header("Content-Type", "application/json")
                    .body(Body::from(
                        json!({"token":event["factoryReview"]["token"],"approve":true}).to_string(),
                    ))
                    .unwrap()
            };
            assert!(matches!(
                decide(Role::Manager, request()).await,
                Err(Problem(409, _))
            ));
            if interrupted {
                drop(guard);
                assert!(wait.await.is_err());
            } else {
                assert!(decide(Role::Contributor, request()).await.is_ok());
                assert!(wait.await.unwrap());
            }
            assert!(matches!(
                decide(Role::Contributor, request()).await,
                Err(Problem(409, _))
            ));
        }
    }
}
