use super::{request, tagged, write, Api};
use crate::{
    model::{Outcome, Problem, Space},
    sync::Action,
};
use axum::{
    extract::Request,
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};

pub(super) async fn execute(api: &Api, path: &str, request: Request) -> Outcome<Response> {
    if request.uri().query().is_some() {
        return Err(Problem(400, "Unexpected query.".into()));
    }
    let method = request.method().clone();
    if !matches!(path, "" | "/events" | "/authorizations" | "/runs") {
        return Err(Problem(404, "Unknown integration resource.".into()));
    }
    if method == "GET" && matches!(path, "" | "/events") {
        let data = if path == "/events" {
            api.calendar.events().await?
        } else {
            api.calendar.status().await?
        };
        let snapshot = api.snapshots.load(&api.store, Space::Personal).await?;
        return Ok(tagged(Json(data).into_response(), snapshot.revision));
    }
    let op = match (method.as_str(), path) {
        ("POST", "/authorizations") => 0,
        ("PUT", "") => 1,
        ("POST", "/runs") => 2,
        ("DELETE", "") => 3,
        _ => return Err(Problem(405, "Unsupported method.".into())),
    };
    let tag = request::require_revision(request.headers())?;
    let version = request
        .headers()
        .get("x-connection-version")
        .and_then(|v| v.to_str().ok()?.parse::<u64>().ok())
        .ok_or_else(|| Problem(428, "Send X-Connection-Version.".into()))?;
    let action = if op == 3 {
        Action::Disconnect
    } else {
        let value = request::limited_json(request, 16384).await?;
        if op == 1 {
            Action::Configure(
                serde_json::from_value(value)
                    .map_err(|_| Problem::invalid("Expected selected and paused."))?,
            )
        } else if value != serde_json::json!({}) {
            return Err(Problem::invalid("Expected an empty object."));
        } else if op == 0 {
            Action::Connect
        } else {
            Action::Run
        }
    };
    let _guard = api.writer.lock().await;
    let revision = api
        .snapshots
        .load(&api.store, Space::Personal)
        .await?
        .revision;
    write::check_revision(&tag, revision)?;
    let response = api.calendar.command(version, action).await?;
    Ok(tagged(
        (
            if op == 3 {
                StatusCode::OK
            } else {
                StatusCode::ACCEPTED
            },
            Json(response),
        )
            .into_response(),
        revision,
    ))
}
